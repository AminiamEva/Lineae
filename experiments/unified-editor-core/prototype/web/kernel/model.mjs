// Editing authority: paragraph document model, transactions, undo/redo.
// Invariant: the model is mutated only through transactions; every
// transaction records its exact inverse.
export class DocModel {
  constructor() {
    this.paragraphs = [{ id: 1, text: '' }];
    this.nextParId = 2;
    this.undoStack = [];
    this.redoStack = [];
  }

  par(parId) {
    return this.paragraphs.find(p => p.id === parId) ?? null;
  }

  parIndex(parId) {
    return this.paragraphs.findIndex(p => p.id === parId);
  }

  textBetween(anchor, head) {
    const [from, to] = this.ordered(anchor, head);
    if (from.par === to.par) {
      return this.par(from.par).text.slice(from.off, to.off);
    }
    const parts = [];
    parts.push(this.par(from.par).text.slice(from.off));
    for (let i = this.parIndex(from.par) + 1; i < this.parIndex(to.par); i++) {
      parts.push(this.paragraphs[i].text);
    }
    parts.push(this.par(to.par).text.slice(0, to.off));
    return parts.join('\n');
  }

  ordered(a, b) {
    const ia = this.parIndex(a.par), ib = this.parIndex(b.par);
    if (ia < ib || (ia === ib && a.off <= b.off)) return [a, b];
    return [b, a];
  }

  // -- primitive mutations (transaction building blocks) --

  applyInsert(parId, off, text) {
    const p = this.par(parId);
    if (!p || off < 0 || off > p.text.length) return null;
    p.text = p.text.slice(0, off) + text + p.text.slice(off);
    return { op: 'delete', parId, from: off, to: off + text.length };
  }

  applyDelete(parId, from, to) {
    const p = this.par(parId);
    if (!p || from < 0 || to > p.text.length || from > to) return null;
    const removed = p.text.slice(from, to);
    p.text = p.text.slice(0, from) + p.text.slice(to);
    return { op: 'insert', parId, off: from, text: removed };
  }

  applySplit(parId, off) {
    const p = this.par(parId);
    const idx = this.parIndex(parId);
    if (!p || idx < 0 || off < 0 || off > p.text.length) return null;
    const tail = p.text.slice(off);
    p.text = p.text.slice(0, off);
    const newPar = { id: this.nextParId++, text: tail };
    this.paragraphs.splice(idx + 1, 0, newPar);
    return { op: 'merge', parId: newPar.id };
  }

  // Same-paragraph replace. Inverse swaps the ranges. Multi-line text is a
  // paste composite (paragraphs never hold embedded newlines).
  applyReplace(parId, from, to, text) {
    if (text.includes('\n')) {
      return this.applyPaste({ par: parId, off: from }, { par: parId, off: to }, text);
    }
    const p = this.par(parId);
    if (!p || from < 0 || to > p.text.length || from > to) return null;
    const removed = p.text.slice(from, to);
    p.text = p.text.slice(0, from) + text + p.text.slice(to);
    return { op: 'replace', parId, from, to: from + text.length, text: removed };
  }

  // Replace [fromPos, toPos) with text; cross-paragraph ranges merge the
  // boundary paragraphs. Inverse is a live "replace-range-undo" op: the
  // undo-time splits create paragraph ids that cannot be known in advance.
  // Multi-line text is a paste composite.
  applyReplaceRange(fromPos, toPos, text) {
    if (text.includes('\n')) return this.applyPaste(fromPos, toPos, text);
    const [from, to] = this.ordered(fromPos, toPos);
    if (from.par === to.par) {
      return this.applyReplace(from.par, from.off, to.off, text);
    }
    const first = this.par(from.par);
    const last = this.par(to.par);
    const idxFirst = this.parIndex(from.par);
    const idxLast = this.parIndex(to.par);
    if (!first || !last || idxFirst < 0 || idxLast <= idxFirst) return null;
    const tail = first.text.slice(from.off);
    const head = last.text.slice(0, to.off);
    const middles = this.paragraphs.slice(idxFirst + 1, idxLast).map(p => p.text);
    const restLast = last.text.slice(to.off);
    first.text = first.text.slice(0, from.off) + text + restLast;
    this.paragraphs.splice(idxFirst + 1, idxLast - idxFirst);
    return {
      op: 'replace-range-undo',
      parId: from.par,
      from: from.off,
      textLength: text.length,
      tail,
      middles,
      head,
      forward: { fromPos, toPos, text },
    };
  }

  applyReplaceRangeUndo(data) {
    const p = this.par(data.parId);
    if (!p) return null;
    const { parId, from, textLength, tail, middles, head } = data;
    const inv = this.applyDelete(parId, from, from + textLength);
    if (!inv) return null;
    // Paragraph space has no separator characters: concatenate the segments
    // and recreate the boundaries with splits (a leading empty tail simply
    // means the first split lands at `from`).
    const segments = [tail, ...middles, head];
    const body = segments.join('');
    const inv2 = this.applyInsert(parId, from, body);
    if (!inv2) return null;
    let cursor = parId;
    let off = from + tail.length;
    for (let i = 0; i < segments.length - 1; i++) {
      const splitInv = this.applySplit(cursor, off);
      if (!splitInv) return null;
      cursor = splitInv.parId;
      off = segments[i + 1].length;
    }
    // Redo op in the ids this undo just created: re-merge from `from` to the
    // end of the last segment (which now lives in paragraph `cursor`).
    return {
      op: 'replace-range',
      fromPos: { par: parId, off: from },
      toPos: { par: cursor, off: segments[segments.length - 1].length },
      text: data.forward.text,
    };
  }

  // Paste composite: replace [fromPos, toPos) with text, splitting at '\n'
  // so no paragraph ever holds an embedded newline. One composite inverse
  // ('paste-undo') keeps undo/redo atomic; its own inverse is a plain
  // replace-range whose redo re-splits with fresh ids (the same trick as
  // replace-range-undo).
  applyPaste(fromPos, toPos, text) {
    const [from, to] = this.ordered(fromPos, toPos);
    const idxF = this.parIndex(from.par);
    const idxT = this.parIndex(to.par);
    const first = this.par(from.par);
    const last = this.par(to.par);
    if (!first || !last || idxF < 0 || idxT < idxF) return null;
    if (from.off < 0 || from.off > first.text.length) return null;
    if (to.off < 0 || to.off > last.text.length) return null;
    // Original span, as segments for the undo's re-splits.
    const segments = idxF === idxT
      ? [first.text.slice(from.off, to.off)]
      : [first.text.slice(from.off),
         ...this.paragraphs.slice(idxF + 1, idxT).map(p => p.text),
         last.text.slice(0, to.off)];
    const lines = text.split('\n');
    if (idxF === idxT) {
      if (!this.applyReplace(from.par, from.off, to.off, lines[0])) return null;
    } else {
      if (!this.applyReplaceRange(fromPos, toPos, lines[0])) return null;
    }
    let par = from.par;
    let off = from.off + lines[0].length;
    const created = [];
    for (let i = 1; i < lines.length; i++) {
      const splitInv = this.applySplit(par, off);
      if (!splitInv) return null;
      par = splitInv.parId;
      created.push(par);
      this.applyInsert(par, 0, lines[i]);
      off = lines[i].length;
    }
    return {
      op: 'paste-undo',
      parId: from.par,
      from: from.off,
      textLength: text.length,
      created,
      segments,
    };
  }

  applyPasteUndo(data) {
    const { parId, from, textLength, created, segments } = data;
    const p = this.par(parId);
    if (!p) return null;
    for (let i = created.length - 1; i >= 0; i--) {
      if (!this.applyMerge(created[i])) return null;
    }
    const delInv = this.applyDelete(parId, from, from + textLength);
    if (!delInv) return null;
    this.applyInsert(parId, from, segments.join(''));
    let cursor = parId;
    let off = from + segments[0].length;
    for (let i = 0; i < segments.length - 1; i++) {
      const splitInv = this.applySplit(cursor, off);
      if (!splitInv) return null;
      cursor = splitInv.parId;
      off = segments[i + 1].length;
    }
    return {
      op: 'paste',
      fromPos: { par: parId, off: from },
      toPos: { par: cursor, off: segments[segments.length - 1].length },
      text: delInv.text,
    };
  }

  applyMerge(parId) {
    const idx = this.parIndex(parId);
    if (idx <= 0) return null;
    const prev = this.paragraphs[idx - 1];
    const cur = this.paragraphs[idx];
    const prevLen = prev.text.length;
    prev.text = prev.text + cur.text;
    this.paragraphs.splice(idx, 1);
    return { op: 'split', parId: prev.id, off: prevLen };
  }

  // -- transactions --

  applyOne(op) {
    switch (op.op) {
      case 'insert': return this.applyInsert(op.parId, op.off, op.text);
      case 'delete': return this.applyDelete(op.parId, op.from, op.to);
      case 'split': return this.applySplit(op.parId, op.off);
      case 'merge': return this.applyMerge(op.parId);
      case 'replace': return this.applyReplace(op.parId, op.from, op.to, op.text);
      case 'replace-range': return this.applyReplaceRange(op.fromPos, op.toPos, op.text);
      case 'replace-range-undo': return this.applyReplaceRangeUndo(op);
      case 'paste': return this.applyPaste(op.fromPos, op.toPos, op.text);
      case 'paste-undo': return this.applyPasteUndo(op);
      default: return null;
    }
  }

  applyOps(ops) {
    const groups = [];
    for (const op of ops) {
      const inv = this.applyOne(op);
      if (!inv) {
        // roll back the partial transaction
        for (let i = groups.length - 1; i >= 0; i--) {
          const group = groups[i];
          for (let j = group.length - 1; j >= 0; j--) this.applyOne(group[j]);
        }
        return null;
      }
      groups.push(Array.isArray(inv) ? inv : [inv]);
    }
    const flat = [];
    for (let i = groups.length - 1; i >= 0; i--) flat.push(...groups[i]);
    return flat;
  }

  transact(ops, selectionAfter = null) {
    const inverse = this.applyOps(ops);
    if (!inverse) return false;
    const selectionBefore = this.selection;
    const step = { inverse, selectionAfter, selectionBefore, ops };
    if (!this.coalesceTyping(step, ops)) this.undoStack.push(step);
    this.redoStack.length = 0;
    return true;
  }

  // Continuous typing forms one undo group: a single-char insertion at the
  // caret right where the previous typing insertion ended merges into that
  // step, so undo removes the whole run (platform-standard behavior).
  // A step is a typing group iff it was created by a single-char
  // replace-range; its inverse may already span several chars.
  coalesceTyping(step, ops) {
    if (ops.length !== 1 || ops[0].op !== 'replace-range' || ops[0].text.length !== 1) return false;
    const op = ops[0];
    const prev = this.undoStack[this.undoStack.length - 1];
    if (!prev || prev.inverse.length !== 1) return false;
    const prevOps = prev.ops;
    if (!prevOps || prevOps.length !== 1
        || prevOps[0].op !== 'replace-range' || prevOps[0].text.length !== 1) return false;
    const inv = prev.inverse[0];
    // The previous step's inverse of a pure insert run is a replace-to-empty
    // ending at the insertion point.
    if (inv.op !== 'replace' || inv.text !== '') return false;
    if (inv.parId !== op.fromPos.par || inv.to !== op.fromPos.off) return false;
    const prevAfter = typeof prev.selectionAfter === 'function' ? prev.selectionAfter() : prev.selectionAfter;
    const cur = step.selectionBefore;
    if (!prevAfter || prevAfter.anchor.par !== cur.anchor.par || prevAfter.anchor.off !== cur.anchor.off
        || prevAfter.head.par !== cur.head.par || prevAfter.head.off !== cur.head.off) return false;
    inv.to += 1;
    // Redo must place the caret after the whole run; undo before it.
    prev.selectionAfter = step.selectionAfter;
    prev.undoSelection = prev.selectionBefore;
    return true;
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  // Inverse chain: every apply returns the ops that undo it, so the stacks
  // always hold "ops to apply to move in that direction" in CURRENT
  // paragraph-id space (undo-time splits create ids that redo must reuse).
  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    const inverse = this.applyOps(step.inverse);
    if (!inverse) { this.undoStack.push(step); return null; }
    this.redoStack.push({ inverse, selectionAfter: step.selectionAfter, undoSelection: step.undoSelection });
    return step.undoSelection ?? step.selectionAfter;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    const inverse = this.applyOps(step.inverse);
    if (!inverse) { this.redoStack.push(step); return null; }
    this.undoStack.push({ inverse, selectionAfter: step.selectionAfter, undoSelection: step.undoSelection });
    return step.selectionAfter;
  }

  // Selection in (parId, offset) space, normalized to [anchor, head].
  selection = { anchor: { par: 1, off: 0 }, head: { par: 1, off: 0 } };

  setSelection(anchor, head = anchor) {
    this.selection = { anchor, head };
  }

  cursor() { return this.selection.head; }
}
