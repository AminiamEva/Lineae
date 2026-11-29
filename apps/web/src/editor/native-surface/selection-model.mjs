// Shared caret and range mechanics for geometry-backed editing adapters.
export function createSelectionModel(sameOwner, fileOf = () => undefined, canSelect=sameOwner) {
  const occurrence=stop=>(stop.formula??stop.paragraph)?.occurrence??0;
  const address = stop => stop && {offset:stop.docOffset,file:fileOf(stop),kind:stop.kind,occurrence:occurrence(stop)};
  const matches = (stop, target) => target && stop.docOffset===target.offset &&
    fileOf(stop)===target.file&&stop.kind===target.kind&&occurrence(stop)===target.occurrence;
  const restore = previous => {
    if(previous?.kind==='text'&&previous.glyph){
      const {glyph,local}=previous;
      const shifted=stops.findIndex(stop=>stop.kind==='text'&&fileOf(stop)===fileOf(previous)&&occurrence(stop)===occurrence(previous)&&
        stop.glyph?.tag===glyph.tag&&stop.glyph.char===glyph.char&&
        stop.local-stop.glyph.from16===local-glyph.from16);
      if(shifted>=0)return shifted;
    }
    return stops.findIndex(stop=>matches(stop,address(previous)));
  };
  let pendingAddress = null;
  let stops = [], index = -1, anchor = -1, pendingOffset = null, lastEdit = null;
  return {
    get stops() { return stops; },
    get index() { return index; },
    get caret() { return stops[index] ?? null; },
    get anchor() { return stops[anchor] ?? null; },
    get pendingOffset() { return pendingOffset; },
    get lastEdit() { return lastEdit; },
    setStops(next) {
      const previousHead = stops[index];
      const previousAnchor = stops[anchor];
      stops = next;
      if (!stops.length) { index = anchor = -1; return false; }
      if (pendingOffset !== null) {
        const nextIndex = stops.findIndex(stop => matches(stop,pendingAddress));
        pendingOffset = null;
        pendingAddress = null;
        if (nextIndex >= 0) { index = anchor = nextIndex; return true; }
      }
      const headIndex = restore(previousHead);
      index = headIndex >= 0 ? headIndex : Math.max(0, Math.min(index, stops.length - 1));
      const anchorIndex = restore(previousAnchor);
      anchor = anchorIndex >= 0 && canSelect(stops[anchorIndex], stops[index]) ? anchorIndex : index;
      return true;
    },
    nearest(page, x, y) {
      let best = -1, lineDistance = Infinity, distance = Infinity;
      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        if (stop.page !== page) continue;
        const vertical = Math.max(stop.top-y,y-stop.bottom,0);
        const value = (stop.x-x)**2 + ((stop.top+stop.bottom)/2-y)**2;
        if (vertical < lineDistance || vertical===lineDistance && value < distance) {
          lineDistance=vertical;distance=value;best=i;
        }
      }
      if (best < 0) return null;
      index = anchor = best;
      return stops[best];
    },
    move(delta, extend = false) {
      const own = stops.filter(stop => sameOwner(stop, stops[index]));
      if (!own.length) return null;
      const position = own.findIndex(stop => stop === stops[index]);
      const next = Math.max(0, Math.min(own.length - 1, position + delta));
      index = stops.indexOf(own[next]);
      if (!extend) anchor = index;
      return stops[index];
    },
    selectBetween(fromOffset, toOffset, fromFile, toFile = fromFile) {
      const origin=stops[index],copy=origin&&fileOf(origin)===fromFile?occurrence(origin):0;
      const from = stops.findIndex(stop => stop.docOffset === fromOffset && fileOf(stop)===fromFile&&occurrence(stop)===copy);
      const to = stops.findIndex(stop => stop.docOffset === toOffset && fileOf(stop)===toFile&&occurrence(stop)===(toFile===fromFile?copy:0));
      if (from < 0 || to < 0 || !sameOwner(stops[from], stops[to])) return false;
      anchor = from; index = to;
      return true;
    },
    selectTargets(from, to) {
      const first=stops.findIndex(stop=>matches(stop,address(from)));
      const last=stops.findIndex(stop=>matches(stop,address(to)));
      if(first<0||last<0||!canSelect(stops[first],stops[last]))return false;
      anchor=first;index=last;
      return true;
    },
    get range() {
      return [stops[Math.min(anchor, index)], stops[Math.max(anchor, index)]];
    },
    record(edit, nextOffset, target=stops[index]) {
      lastEdit = edit;
      pendingOffset = nextOffset;
      pendingAddress = {...address(target),offset:nextOffset};
      return edit;
    },
    clearPending() { pendingOffset = null; pendingAddress = null; lastEdit = null; },
    reset() { stops = []; index = anchor = -1; pendingOffset = null; pendingAddress = null; lastEdit = null; },
  };
}
