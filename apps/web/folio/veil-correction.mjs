// One gate per document session. A clock expiring is never evidence
// that a layout is ready, and a ready layout never shortens the quiet time.
export function veilCorrection({blocked,fail,now=()=>performance.now(),
  schedule=setTimeout,clear=clearTimeout,quiet=3000}){
  let due=0,timer=null,pending=null,epoch=0;
  function pause(){
    epoch++;
    if(timer!==null)clear(timer);
    timer=null;
  }
  function reset(local=false){
    pause();
    pending=null;
    due=local?now()+quiet:0;
  }
  function activity(){
    pause();
    due=now()+quiet;
  }
  async function resume(){
    const job=pending;
    if(!job||timer!==null||blocked()||!job.current())return;
    const remaining=due-now();
    if(remaining>0){
      const ticket=epoch;
      timer=schedule(()=>{
        if(ticket!==epoch)return;
        timer=null;
        void resume();
      },remaining);
      return;
    }
    // Entering composition, changing files or accepting a newer frame
    // invalidates an asynchronous viewport preparation already in flight.
    if(job.running===epoch)return;
    const ticket=epoch;
    job.running=ticket;
    const current=()=>ticket===epoch&&pending===job&&job.current();
    try{
      if(job.prepare&&!await job.prepare(current))return;
      if(!current()||blocked()||!job.canSwap())return;
      pending=null;
      job.swap();
    }catch(error){
      if(ticket===epoch&&job.current())fail(error);
    }finally{
      if(job.running===ticket)job.running=null;
    }
  }
  return {pause,activity,reset,resume,
    offer(job){pause();pending=job;return resume();}
  };
}
