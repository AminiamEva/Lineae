import {ChangeSet} from '@codemirror/state';

// A concurrent replacement of the same source (e.g. two new numerators)
// must not silently concatenate the alternatives. Adjacent edits and two
// insertions at a boundary can be ordered by the server version.
export function rebaseSource(local, updates) {
  let remote;
  for (const change of updates) {
    if (local) {
      const spans = [];
      local.iterChangedRanges((from,to)=>spans.push({from,to}));
      let i = 0;
      change.iterChangedRanges((from,to)=>{
        while (i < spans.length && spans[i].to <= from) i++;
        if (i < spans.length && spans[i].from < to) throw new Error('overlap');
      });
      remote = remote ? remote.compose(change.map(local,true)) : change.map(local,true);
      local = local.map(change);
    } else remote = remote ? remote.compose(change) : change;
  }
  return {local,remote};
}

// Serialize writes. If the connection fails, retry exactly the same id and
// base version. New keystrokes stay separate until that write is accounted for.
export function joinDocument(token, {open, apply, catchUp, busy, stopped, connection,project,file,cursor,receive,dispose,onTick}) {
  let pending, reading, resume, version, durable, writing=false, offline=false;
  const client=project && crypto.randomUUID();
  let sequence,lastCursor,cursorTimer;
  const lifecycle=new AbortController();
  const signal=lifecycle.signal;
  async function request(data, cancel=signal) {
    const controller=new AbortController();
    const abort=()=>controller.abort();
    cancel.throwIfAborted();
    cancel.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,data.change ? 12000 : 40000);
    try{
      const response=await fetch('/collab',{method:'POST',redirect:'error',
        signal:controller.signal,headers:{Authorization:'Bearer '+token,
          ...(project ? {'X-Lineae-Project':project,'X-Lineae-File':file} : {}),
          'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!response.ok)throw Object.assign(new Error('sync'),{status:response.status});
      return await response.json();
    }finally{
      clearTimeout(timer);
      cancel.removeEventListener('abort',abort);
    }
  }
  function setOffline(value){
    if(offline===value)return;
    offline=value;
    connection?.(value);
  }
  async function exchange(data,cancel){
    let delay=400;
    while(!cancel.aborted){
      try{
        const result=await request(data,cancel);
        if(!cancel.aborted)setOffline(false);
        return result;
      }catch(error){
        if(cancel.aborted)return;
        // Only an idle read may replace an expired base. Typing cancels the
        // read and a stale writer retains its local draft for manual recovery.
        if(error.status===409 && !data.change && !data.join){
          data={join:true};
          continue;
        }
        if(error instanceof SyntaxError)throw error;
        if(error.status && ![429,502,503,504].includes(error.status))throw error;
        setOffline(true);
        await new Promise(resolve=>{
          const timer=setTimeout(done,delay);
          function done(){
            clearTimeout(timer);
            cancel.removeEventListener('abort',done);
            resolve();
          }
          cancel.addEventListener('abort',done,{once:true});
        });
        delay=Math.min(delay*2,10000);
      }
    }
  }
  function close() {
    if(signal.aborted)return;
    clearTimeout(cursorTimer);
    dispose?.();
    lifecycle.abort();
    reading?.abort();
    resume?.();
  }
  const session = {
    close,
    get version(){return version;},
    moved(){
      if(!client || cursorTimer || signal.aborted)return;
      cursorTimer=setTimeout(()=>{
        cursorTimer=null;
        if(reading && lastCursor!==JSON.stringify(cursor()))reading.abort();
      },100);
    },
    get unconfirmed(){return writing || Boolean(pending && !pending.empty);},
    get synced(){return !signal.aborted && !offline && !this.unconfirmed;},
    get saved(){return durable && this.synced;},
    history:()=>request({history:true}),
    revision:revision=>request({revision}),
    restore(revision,expected){
      if(!this.synced || expected!==version)throw new Error('stale');
      // The authority checks the version again. The regular read delivers
      // the restored revision to everyone, including this client.
      return request({version,restore:revision,id:crypto.randomUUID()});
    },
    edit(changes) {
      if (signal.aborted || changes.empty) return;
      pending = pending ? pending.compose(changes) : changes;
      reading?.abort();
    },
    resume(){if(!busy())resume?.();},
  };
  async function sync() {
    const initial=await request({join:true});
    version=initial.version;
    durable=initial.durable;
    if (signal.aborted || !open(initial,session))return close();
    while (!signal.aborted) {
      if(busy()){
        await new Promise(resolve=>{resume=resolve;});
        resume=undefined;
        continue;
      }
      const sent=pending?.empty ? undefined : pending;
      writing=Boolean(sent);
      pending=undefined;
      if(!sent)reading=new AbortController();
      const data=sent ? {version,id:crypto.randomUUID(),change:sent.toJSON()} : {version};
      if(client&&!sent){
        data.cursor=cursor();
        data.client=client;
        data.sequence=sequence;
        lastCursor=JSON.stringify(data.cursor);
      }
      const result=await exchange(data,reading?.signal??signal);
      reading=undefined;
      if(signal.aborted)return;
      if(!result)continue;
      if(result.accepted){
        if(!sent || result.version!==version+1)throw new Error('version');
      }else{
        if(busy()){
          await new Promise(resolve=>{resume=resolve;});
          resume=undefined;
        }
        if(signal.aborted)return;
        if(typeof result.source==='string'){
          if(sent || pending || result.version<version)throw new Error('stale');
          catchUp(result.source);
          version=result.version;
          continue;
        }
        if(result.version!==version+result.updates.length)throw new Error('version');
        if(sent)pending=pending ? sent.compose(pending) : sent;
        const {local,remote}=rebaseSource(pending,result.updates.map(json=>ChangeSet.fromJSON(json)));
        pending=local;
        if(remote && !remote.empty)apply(remote);
      }
      version=result.version;
      writing=false;
      onTick?.(result.tick);
      if(result.peers){
        sequence=result.sequence;
        receive(result);
      }
    }
  }
  sync().catch(error=>{
    if (!signal.aborted) {
      close();
      stopped(error.message==='overlap'?'overlap':error.status);
    }
  });
  return session;
}
