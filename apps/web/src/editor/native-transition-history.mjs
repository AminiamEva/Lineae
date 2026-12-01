// prosemirror-history reaches `depth + DEPTH_OVERFLOW` undoable events
// (defaults 100 + 20): eviction only runs when the overflow exceeds 20
// (dist/index.js `if (overflow > DEPTH_OVERFLOW)`), so the newest 120
// events are always undoable. A native edit stays undoable exactly while
// fewer than 120 events follow it, so remembering the newest 120 native
// transitions mirrors the undo plugin's window and never evicts a
// transition the editor can still undo.
const CAPACITY = 120;

export class NativeTransitionHistory {
  constructor() {
    this.entries = [];
  }
  record(transition) {
    this.entries.push(transition);
    if (this.entries.length > CAPACITY) this.entries.shift();
  }
  clear() {
    this.entries.length = 0;
  }
  get length() {
    return this.entries.length;
  }
  find(before, after, importedSource) {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const transition = this.entries[index];
      const forward = transition.before.snapshot === before && transition.before.source === importedSource;
      const previous = forward ? transition.before : transition.after;
      const next = forward ? transition.after : transition.before;
      if (previous.source !== importedSource || previous.snapshot !== before || next.snapshot !== after) continue;
      const { change } = transition;
      const patch = forward ? change : {
        from: change.from,
        to: change.from + change.insert.length,
        insert: next.source.slice(change.from, change.to),
      };
      return { patch, nextSource: next.source, forward };
    }
    return null;
  }
}
