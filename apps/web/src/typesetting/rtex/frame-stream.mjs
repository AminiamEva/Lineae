import {completePageDeltas} from './page-deltas.mjs';

// rtex transmits changes relative to the preceding complete layout. Consume
// every delta in wire order, but give the painter only the newest complete
// image. Preparing fonts or a bitmap never grants permission to publish it.
export function nativeFrameStream({layout,paragraph,onError}) {
  const deltas=completePageDeltas();
  let full=null,warm=null,epoch=0,running=false;

  async function drain(lifetime) {
    while(lifetime===epoch && (full||warm)){
      const item=full??warm;
      const isLayout=item===full;
      if(isLayout)full=null;else warm=null;
      const current=()=>lifetime===epoch && !full && (isLayout || !warm);
      try{
        if(isLayout)await layout(item.message,item.pages,current);
        else await paragraph(item.message,current);
      }catch(error){if(current())onError(error,item.message.versions.source_revision);}
    }
    if(lifetime===epoch)running=false;
  }
  return {
    accept(message){
      if(message.event==='LayoutUpdate'){
        let pages;
        try{pages=deltas.apply(message,-1);}
        catch(error){onError(error,message.versions.source_revision);return;}
        if(!pages)return;
        full={message,pages};
        if(warm && warm.message.versions.source_revision<=message.versions.source_revision)warm=null;
      }else if(message.event==='ParagraphUpdate'){
        if(warm && warm.message.versions.source_revision>message.versions.source_revision)return;
        warm={message};
      }else return;
      if(!running){
        running=true;
        const lifetime=epoch;
        queueMicrotask(()=>void drain(lifetime));
      }
    },
    reset(){epoch++;running=false;full=null;warm=null;deltas.reset();}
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
