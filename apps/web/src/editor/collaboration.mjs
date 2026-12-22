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

// A single request is in flight. Only idle reads can be cancelled by typing.
// Never retry an unacknowledged write: its outcome is unknown after disconnect.
export function joinDocument(token, {open, apply, busy, stopped}) {
  let pending, reading, resume, closed = false;
  const lifecycle = new AbortController();
  async function request(data,signal=lifecycle.signal) {
    const response = await fetch('/collab',{method:'POST',signal,redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(data)});
    if (!response.ok) throw new Error('sync');
    return response.json();
  }
  function close() {
    closed = true;
    lifecycle.abort();
    reading?.abort();
    resume?.();
  }
  const session = {
    close,
    edit(changes) {
      if (closed || changes.empty) return;
      pending = pending ? pending.compose(changes) : changes;
      reading?.abort();
    },
    resume(){resume?.();},
  };
  async function sync() {
    const initial = await request({join:true});
    if (closed || !open(initial,session)) return;
    let version = initial.version;
    while (!closed) {
      if (busy()) {
        await new Promise(resolve=>{resume=resolve;});
        resume=undefined;
        continue;
      }
      const sent = pending?.empty ? undefined : pending;
      pending = undefined;
      if (!sent) reading = new AbortController();
      let result;
      try {
        result = await request({version,change:sent?.toJSON()},reading?.signal);
      } catch (error) {
        if (reading?.signal.aborted) continue;
        throw error;
      } finally {reading=undefined;}
      if (closed) return;
      if (result.accepted) {
        if (!sent || result.version !== version+1) throw new Error('version');
      } else {
        if (result.version !== version+result.updates.length) throw new Error('version');
        if (busy()) {
          await new Promise(resolve=>{resume=resolve;});
          resume=undefined;
        }
        if (closed) return;
        if (sent) pending = pending ? sent.compose(pending) : sent;
        const {local,remote} = rebaseSource(pending,result.updates.map(json=>ChangeSet.fromJSON(json)));
        pending = local;
        if (remote && !remote.empty) apply(remote);
      }
      version = result.version;
    }
  }
  sync().catch(error=>{
    if (!closed) {
      close();
      stopped(error.message==='overlap');
    }
  });
  return session;
}
