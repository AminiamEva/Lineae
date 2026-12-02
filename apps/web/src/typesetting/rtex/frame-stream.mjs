import {completePageDeltas} from './page-deltas.mjs';

// rtex transmits changes relative to the preceding complete layout. Consume
// every delta in wire order, but give the painter only the newest complete
// image. Preparing fonts or a bitmap never grants permission to publish it.
export function nativeFrameStream({layout,paragraph,onError,canPresent=()=>true}) {
  const deltas=completePageDeltas();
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
        // A font can arrive after a text edit. Keep the assembled pages for a same-source rebind.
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
        catch(error){onError(error,message.versions.source_revision);return;}
        // rtex can stamp an older background pass with the latest source revision.
        if(!pages || message.convergence?.state==='Stale')return;
        // A full layout can be the base for a later warm paragraph. Recheck
        // that paragraph after publishing the base, even if its font load
        // was already in flight when this delta arrived.
        if(active&&!active.item.pages&&!warm)warm=active.item;
        active=null;
        full={message,pages};
        if(warm && warm.message.versions.source_revision<=message.versions.source_revision)warm=null;
      }else if(message.event==='ParagraphUpdate'){
        const prior=warm??(active&&!active.item.pages?active.item:null);
        if(prior && prior.message.versions.source_revision>message.versions.source_revision)return;
        if(active&&!active.item.pages)active=null;
        warm={message};
      }else return;
      schedule();
    },
    reset(){active=null;full=null;warm=null;deltas.reset();}
  };
}

// Bootstrap polling and live IPC overlap. Sequence numbers come from the
// host stdout reader, including diagnostics. A delta may not overtake its
// predecessor even when the WebView delivers callbacks out of order.
export function nativeEventOrder(deliver,onOverflow) {
  const pending=new Map();
  let next=1;
  return {
    accept(event){
      if(!event)return;
      const n=event.lineaeSequence;
      if(!Number.isSafeInteger(n)){deliver(event);return;}
      if(n<next || pending.has(n))return;
      if(n!==next && pending.size>=256){onOverflow();return;}
      pending.set(n,event);
      while(pending.has(next)){
        const item=pending.get(next);
        pending.delete(next++);
        deliver(item);
      }
    },
    reset(){pending.clear();next=1;}
  };
}
