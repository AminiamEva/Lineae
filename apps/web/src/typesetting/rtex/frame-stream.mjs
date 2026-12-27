import {completePageDeltas} from './page-deltas.mjs';

// rtex transmits changes relative to the preceding complete layout. Consume
// every delta in wire order, but give the painter only the newest complete
// image. Preparing fonts or a bitmap never grants permission to publish it.
export function nativeFrameStream({layout,paragraph,onError,canPresent=()=>true}) {
  const deltas=completePageDeltas();
  let lastWarm=-1;
  let full=null,warm=null,active=null,scheduled=false;
  const ready=item=>item && canPresent(item.message.versions.source_revision);
  const candidate=()=>ready(full)?full:ready(warm)?warm:null;
  function schedule(){
    if(scheduled||active||!candidate())return;
    scheduled=true;
    queueMicrotask(paint);
  }
  async function paint(){
    scheduled=false;
    const item=candidate();
    if(!item||active)return;
    if(item===full)full=null;else warm=null;
    const job={item};
    active=job;
    const current=()=>active===job && ready(item);
    try{
      if(item.pages)await layout(item.message,item.pages,current);
      else await paragraph(item.message,current);
    }catch(error){if(current())onError(error,item.message.versions.source_revision);}
    finally{
      if(active===job){
        active=null;
        // A DOM transaction can arrive while a font is loading. Retain the
        // assembled candidate for an undo or an identical-source rebind.
        if(!ready(item)){
          if(item.pages)full??=item;else warm??=item;
        }
        schedule();
      }
    }
  }
  return {
    resume:schedule,
    accept(message){
      if(message.event==='LayoutUpdate'){
        let pages;
        try{pages=deltas.apply(message,-1);}
        catch(error){onError(error,message.versions?.source_revision);return;}
        if(!pages)return;
        // A full layout can be the base for a later warm paragraph. Recheck
        // that paragraph after publishing the base, even if its font load
        // was already in flight when this delta arrived.
        if(active&&!active.item.pages&&!warm)warm=active.item;
        active=null;
        full={message,pages};
        if(warm && warm.message.versions.source_revision<=message.versions.source_revision)warm=null;
      }else if(message.event==='ParagraphUpdate'){
        const revision=message.versions?.source_revision;
        if(!Number.isSafeInteger(revision)||revision<=deltas.revision||revision<lastWarm)return;
        lastWarm=revision;
        if(active&&!active.item.pages)active=null;
        warm={message};
      }else return;
      schedule();
    },
    reset(){lastWarm=-1;active=null;full=null;warm=null;deltas.reset();}
  };
}

// Bootstrap polling and live IPC overlap. Sequence numbers come from the
// host stdout reader, including diagnostics. A delta may not overtake its
// predecessor even when the WebView delivers callbacks out of order.
export function nativeEventOrder(deliver,onOverflow) {
  const pending=new Map();
  let next=1,failed=false;
  return {
    accept(event){
      if(!event||failed)return;
      const n=event.lineaeSequence;
      if(n==null){deliver(event);return;}
      if(!Number.isSafeInteger(n))return;
      if(n<next || pending.has(n))return;
      if(n!==next && pending.size>=256){failed=true;pending.clear();onOverflow();return;}
      pending.set(n,event);
      while(pending.has(next)){
        const item=pending.get(next);
        pending.delete(next++);
        deliver(item);
      }
    },
    reset(){pending.clear();next=1;failed=false;}
  };
}

// A long document can exceed the WebView's single-message budget. Decode
// groups of whole pages between input turns, then publish the original
// layout atomically. Later deltas must see the same base as the TeX host.
export function nativeLayoutDelivery({session,invoke,deliver,fail}) {
  let queue=[],reading=false,failed=false,owner=null;
  function release(event,id){
    if(event.lineaePageGroups)void invoke('native_tex_release_layout',{sessionId:id,sequence:event.lineaeSequence}).catch(()=>{});
  }
  function reset(){
    for(const event of queue)release(event,owner);
    queue=[];reading=false;failed=false;owner=null;
  }
  function stop(problem,code){
    reset();failed=true;
    fail({code,message:problem?.message??String(problem)});
  }
  async function drain(pending,id){
    reading=true;
    try{
      while(pending.length && pending===queue){
        const event=pending.shift(),sizes=event.lineaePageGroups;
        if(!sizes){deliver(event);continue;}
        const args={sessionId:id,sequence:event.lineaeSequence};
        try{
          if(!Array.isArray(sizes)||!sizes.length)throw Error('Empty native layout packet');
          const pages=[];
          for(const [group,size] of sizes.entries()){
            if(!Number.isSafeInteger(size)||size<=0)throw Error('Invalid native layout group');
            const decoder=new TextDecoder('utf-8',{fatal:true}),pieces=['['];
            for(let offset=0;offset<size;){
              const bytes=new Uint8Array(await invoke('native_tex_layout_chunk',{...args,group,offset}));
              if(pending!==queue)return;
              if(id!==session())return reset();
              if(!bytes.length||bytes.length>size-offset)throw Error('Incomplete native layout group');
              offset+=bytes.length;
              pieces.push(decoder.decode(bytes,{stream:offset<size}));
            }
            pieces.push(']');
            const groupPages=JSON.parse(pieces.join(''));
            if(!groupPages.length)throw Error('Empty native layout group');
            for(const page of groupPages){
              if(!Number.isSafeInteger(page?.page)||page.page<1)throw Error('Invalid native layout page');
              pages.push(page);
            }
          }
          const {lineaePageGroups,...header}=event;
          deliver({...header,pages_changed:pages});
        }finally{
          release(event,id);
        }
      }
    }catch(problem){if(pending===queue){
        if(id!==session())reset();else stop(problem,'protocol');
      }}
    finally{if(pending===queue)reading=false;}
  }
  return {
    accept(event){
      if(reading&&owner!==session())reset();
      if(failed){release(event,session());return;}
      if(!reading&&!event.lineaePageGroups){deliver(event);return;}
      if(queue.length>=256){release(event,session());stop(Error('Native layout event queue filled'),'event_overflow');return;}
      queue.push(event);
      if(!reading){owner=session();void drain(queue,owner);}
    },
    reset
  };
}
