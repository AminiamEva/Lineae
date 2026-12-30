// Native computation can finish before the display can switch. A mounted
// page may be redrawn at another zoom or scrolled back into view meanwhile.
// One surface mounts the shared resource once for the whole set of pages.
export function displayLifetime(dispose){
  let mounted=false,retired=false,closed=false;
  function release(){
    if(!retired||mounted||closed)return;
    closed=true;
    dispose();
  }
  return {
    mount(){mounted=true;},
    unmount(){mounted=false;release();},
    retire(){retired=true;release();}
  };
}
