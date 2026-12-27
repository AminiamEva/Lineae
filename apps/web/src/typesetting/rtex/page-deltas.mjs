// LayoutUpdate is a delta even when a newer warm paragraph is already on
// screen. Keep its pages as the base of the next full layout without ever
// presenting the older revision over newer ink.
export function completePageDeltas() {
  let pages=new Map();
  let revision=-1,version=-1;
  // A successful replay of the same version can restore the canvas after
  // capture recovery. Transport sequence numbers handle packet duplicates.
  const accepts=stamp=>stamp.source_revision>revision ||
    (stamp.source_revision===revision && stamp.layout_version>=version);
  return {
    accepts,
    get revision(){return revision;},
    apply(message,visibleRevision){
      const stamp=message.versions;
      if(!Number.isSafeInteger(stamp?.source_revision)||stamp.source_revision<0||
        !Number.isSafeInteger(stamp.layout_version)||stamp.layout_version<0)
        throw Error('Invalid native layout version');
      if(!accepts(stamp))return null;
      const next=new Map(pages);
      const changed=new Set();
      for(const page of message.pages_changed??[]){
        if(!Number.isSafeInteger(page?.page)||page.page<1||page.page>message.pages_total||changed.has(page.page))
          throw Error('Invalid native layout page');
        changed.add(page.page);
        next.set(page.page,page);
      }
      for(const number of next.keys())if(number>message.pages_total)next.delete(number);
      if(next.size!==message.pages_total)
        throw Error('Native layout is missing page geometry');
      pages=next;
      revision=message.versions.source_revision;version=message.versions.layout_version;
      return revision>=visibleRevision?pages:null;
    },
    reset(){revision=-1;version=-1;pages=new Map();},
  };
}
