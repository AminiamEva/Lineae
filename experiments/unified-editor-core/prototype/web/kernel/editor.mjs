// Editor controller: the kernel's single editing brain. Owns the paragraph
// model (authority), the LaTeX source mirror (fidelity), source<->model
// bounds, rtex engine coordination with monotonic version gating, warm
// draft-ink application, and caret/selection rendering.
import { DocModel } from './model.mjs';
import { Engine } from './engine.mjs';
import { Session } from './session.mjs';
import { Renderer } from './renderer.mjs';
import { InputSurface } from './input.mjs';
import { ParagraphGeometry, sp2px } from './geometry.mjs';
import { predictGeometry } from './predict.mjs';
import { escapeText, unescapeText, bodySpans, byteLen, sliceBytes, spliceBytes } from './projection.mjs';

export const DEFAULT_SOURCE = String.raw`\documentclass[10pt]{article}
\usepackage[UTF8]{ctex}
\begin{document}
The quick brown fox jumps over the lazy dog. Lineae is a lossless LaTeX editor.
\end{document}
`;

export class Editor {
  constructor({ canvas, overlay, sourcePanel, statusEl, initialSource }) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.sourcePanel = sourcePanel;
    this.statusEl = statusEl;
    this.session = new Session();
    this.engine = new Engine(this.session);
    this.renderer = new Renderer(canvas, `http://${location.host}/`);
    this.model = new DocModel();
    this.input = new InputSurface(document.body, {
      onInsert: t => this.typeText(t),
      onReplaceComposition: t => this.replaceComposition(t),
      onCancelComposition: n => this.cancelComposition(n),
      onCompositionStart: () => { this.compStart = this.model.cursor(); },
      onCompositionEnd: () => { this.compStart = null; },
      onDeleteBackward: (kind) => this.deleteBackward(kind),
      onDeleteForward: (kind) => this.deleteForward(kind),
      onEnter: () => this.splitAtCaret(),
      onMove: (dx, dy, shift, kind) => this.move(dx, dy, shift, kind),
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onCopy: () => this.copySelection(),
      onCut: () => this.cutSelection(),
      onPaste: t => this.pasteText(t),
      onSelectAll: () => this.selectAll(),
      onFocus: () => this.paintCaret(),
      onBlur: () => this.paintCaret(),
    });
    this.source = initialSource ?? DEFAULT_SOURCE;
    this.srcBounds = []; // aligned with model.paragraphs: {start, end}
    this.bodyParIds = []; // rtex par_id per model paragraph (by order)
    this.geometries = new Map(); // model par id -> ParagraphGeometry
    this.page = 1;
    this.pendingWarm = new Map(); // rtex par_id -> warm update awaiting placement
    this.compStart = null;
    this.metrics = [];
    this.ready = false;
    this.engine.subscribe(change => this.onEngineChange(change));
    this.bootPromise = this.boot();
    this.bindCanvas();
  }

  setStatus(text) {
    if (this.statusEl) this.statusEl.textContent = text;
  }

  async boot() {
    this.setStatus('connecting…');
    await new Promise((resolve, reject) => {
      if (this.session.ws.readyState === 1) return resolve();
      this.session.ws.addEventListener('open', resolve, { once: true });
      this.session.ws.addEventListener('error', () => reject(new Error('ws error')), { once: true });
    });
    this.setStatus('engine starting…');
    await this.waitReady();
    await this.engine.setDocument(this.source);
    await this.syncSpans();
    this.buildModelFromSource();
    const got = await this.requestLayoutWithPages();
    if (!got) {
      // The engine keeps its compiled state across browser sessions and
      // never resends page dls for an unchanged source; the protocol has no
      // full-state fetch, so restart the engine for a clean compile.
      this.setStatus('engine reset…');
      await this.session.send({ cmd: 'reset-engine' }, 15000).catch(() => {});
      await this.waitReady();
      await this.engine.setDocument(this.source);
      await this.syncSpans();
      this.buildModelFromSource();
      await this.requestLayoutWithPages();
    }
    this.ready = true;
    this.setStatus('ready');
  }

  waitReady(timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const off = this.engine.subscribe(change => {
        if (change.kind === 'failure') { off(); reject(new Error(change.failure ?? 'engine failure')); }
      });
      this.session.on('EngineState', (e) => {
        if (e.state === 'Ready') { off(); resolve(); }
      });
      setTimeout(() => { off(); reject(new Error('engine ready timeout')); }, timeoutMs);
    });
  }

  // Request a layout pass and resolve true once page dls are present.
  // Resolves false on timeout (the engine may have this source compiled
  // already and legitimately sends no pages_changed).
  requestLayoutWithPages(timeoutMs = 15000) {
    return new Promise(resolve => {
      if (this.engine.pages.size) return resolve(true);
      const off = this.engine.subscribe(change => {
        if (change.kind === 'layout' && this.engine.pages.size) { off(); resolve(true); }
      });
      this.engine.requestLayout().catch(() => {});
      setTimeout(() => { off(); resolve(this.engine.pages.size > 0); }, timeoutMs);
    });
  }

  async syncSpans() {
    const spans = await this.engine.refreshSpans();
    return spans;
  }

  // Rebuild the model and source bounds from the current source + spans.
  buildModelFromSource() {
    const spans = bodySpans(this.engine.spans);
    this.bodyParIds = spans.map(s => s.id);
    if (spans.length === 0) {
      // rtex reports no Body unit for an empty body; the kernel model keeps
      // one empty paragraph between preamble and trailer.
      const { start } = this.emptyBodyRegion();
      this.model.paragraphs = [{ id: 1, text: '' }];
      this.srcBounds = [{ start, end: start }];
    } else {
      this.model.paragraphs = spans.map((s, i) => ({
        id: i + 1,
        text: unescapeText(sliceBytes(this.source, s.range.start, s.range.end))
          .replace(/\n+$/, '')
          .replace(/\n/g, ' '),
      }));
      this.recomputeBounds(spans[0].range.start);
    }
    this.model.nextParId = this.model.paragraphs.length + 1;
    this.model.undoStack.length = 0;
    this.model.redoStack.length = 0;
    this.model.selection = { anchor: { par: 1, off: 0 }, head: { par: 1, off: 0 } };
    this.buildAllGeometries();
  }

  buildAllGeometries() {
    this.geometries.clear();
    const dl = this.engine.pages.get(1)?.dl;
    // Page display lists number paragraphs among TeX paragraphs, which
    // exclude empty paragraphs; count the ordinal over non-empty model
    // paragraphs only so empties can never shift later mappings.
    let k = 0;
    for (const par of this.model.paragraphs) {
      const geom = new ParagraphGeometry(par.id, par.text);
      if (par.text === '') continue;
      k++;
      if (dl && geom.buildFromPageDl(dl, k, 1) && geom.coversText()) {
        this.geometries.set(par.id, geom);
      }
    }
    // Paragraphs the page dl omits (empty paragraphs emit no lines) still
    // occupy a baseline skip and need caret/hit geometry; anchor them below
    // the nearest preceding paragraph that has real geometry.
    for (let i = 0; i < this.model.paragraphs.length; i++) {
      const par = this.model.paragraphs[i];
      if (this.geometries.has(par.id)) continue;
      let anchor = null;
      for (let j = i - 1; j >= 0; j--) {
        anchor = this.geometries.get(this.model.paragraphs[j].id);
        if (anchor) break;
      }
      const geom = new ParagraphGeometry(par.id, par.text);
      geom.buildEmpty(anchor, 'authoritative');
      this.geometries.set(par.id, geom);
    }
    this.paintCaret();
  }

  // -- source bounds maintenance --
  // start/end are UTF-8 byte offsets. Bounds are recomputed wholesale from
  // the model after every batch (recomputeBounds): engine spans include a
  // trailing '\n' per paragraph, so incremental bookkeeping drifts and is
  // not worth the fragility.

  applySourceEdit(start, end, text) {
    this.source = spliceBytes(this.source, start, end, text);
    this.updateSourcePanel();
  }

  // Exact per-paragraph bounds: bound[i] covers exactly the escaped text
  // bytes of paragraphs[i]; consecutive paragraphs are separated by '\n\n'
  // in the source. The anchor (paragraph 1's text start) never moves under
  // body edits, so it is stable across transactions.
  recomputeBounds(anchor) {
    const bounds = [];
    let pos = anchor;
    for (const p of this.model.paragraphs) {
      const len = byteLen(escapeText(p.text));
      bounds.push({ start: pos, end: pos + len });
      pos += len + 2;
    }
    this.srcBounds = bounds;
  }

  // rtex never emits a Body span for an empty document body, so a single
  // empty model paragraph is the consistent state for a blank document.
  emptyBodyRegion() {
    const all = this.engine.spans;
    let start = 0;
    for (const s of all) if (s.kind === 'Preamble') start = Math.max(start, s.range.end);
    let end = null;
    for (const s of all) if (s.kind === 'Trailer') {
      end = end == null ? s.range.start : Math.min(end, s.range.start);
    }
    return { start, end: end ?? start };
  }

  reconcileSpans() {
    const spans = bodySpans(this.engine.spans);
    if (spans.length === 0 && this.model.paragraphs.length === 1
        && this.model.paragraphs[0].text === '') {
      const start = this.srcBounds.length ? this.srcBounds[0].start : this.emptyBodyRegion().start;
      this.bodyParIds = [];
      this.srcBounds = [{ start, end: start }];
      return;
    }
    if (spans.length === 0) return; // keep local bounds until a Body appears
    // Spans computed before the engine compiled the current source are
    // stale. Revision counters lag pipelined edits, so judge by content:
    // the spans must describe exactly the current model text. TeX collapses
    // empty paragraphs — the engine reports no span and no dl line for
    // them — so alignment is over the model's non-empty paragraphs only.
    const spanText = spans.map(s =>
      unescapeText(sliceBytes(this.source, s.range.start, s.range.end))
        .replace(/\n+$/, '').replace(/\n/g, ' '));
    const modelText = this.model.paragraphs.map(p => p.text).filter(t => t !== '');
    if (spanText.length !== modelText.length
        || !spanText.every((t, i) => t === modelText[i])) return;
    const byIndex = new Array(this.model.paragraphs.length).fill(null);
    let j = 0;
    for (let i = 0; i < this.model.paragraphs.length; i++) {
      if (this.model.paragraphs[i].text !== '') byIndex[i] = spans[j++].id;
    }
    this.bodyParIds = byIndex;
    this.recomputeBounds(this.srcBounds[0]?.start ?? spans[0].range.start);
  }

  updateSourcePanel() {
    if (this.sourcePanel) this.sourcePanel.textContent = this.source;
  }

  // -- editing core --

  // Compute the source edit for a model op from pre-op state. Offsets are
  // UTF-8 byte offsets; model text is measured through escapeText + byteLen.
  sourceEditForOp(op) {
    const b = this.srcBounds;
    const idx = op.parId != null ? this.model.parIndex(op.parId) : 0;
    if (op.parId != null && idx < 0) return null;
    const prefix = off => b[idx].start + byteLen(escapeText(this.model.par(op.parId).text.slice(0, off)));
    switch (op.op) {
      case 'insert': {
        return { start: prefix(op.off), end: prefix(op.off), text: escapeText(op.text) };
      }
      case 'delete': {
        return { start: prefix(op.from), end: prefix(op.to), text: '' };
      }
      case 'replace': {
        return { start: prefix(op.from), end: prefix(op.to), text: escapeText(op.text) };
      }
      case 'split': {
        return { start: prefix(op.off), end: prefix(op.off), text: '\n\n' };
      }
      case 'merge': {
        const prevIdx = idx - 1;
        if (prevIdx < 0) return null;
        return { start: b[prevIdx].end, end: b[idx].start, text: '' };
      }
      case 'replace-range': {
        const [from, to] = this.model.ordered(op.fromPos, op.toPos);
        const iFrom = this.model.parIndex(from.par);
        const iTo = this.model.parIndex(to.par);
        if (iFrom < 0 || iTo < 0) return null;
        const start = b[iFrom].start + byteLen(escapeText(this.model.par(from.par).text.slice(0, from.off)));
        const end = b[iTo].start + byteLen(escapeText(this.model.par(to.par).text.slice(0, to.off)));
        return { start, end, text: escapeText(op.text) };
      }
      case 'paste': {
        // The composite's paragraph splits project to '\n\n' separators.
        const [from, to] = this.model.ordered(op.fromPos, op.toPos);
        const iFrom = this.model.parIndex(from.par);
        const iTo = this.model.parIndex(to.par);
        if (iFrom < 0 || iTo < 0) return null;
        const start = b[iFrom].start + byteLen(escapeText(this.model.par(from.par).text.slice(0, from.off)));
        const end = b[iTo].start + byteLen(escapeText(this.model.par(to.par).text.slice(0, to.off)));
        return { start, end, text: escapeText(op.text.split('\n').join('\n\n')) };
      }
      default:
        return null;
    }
  }

  // Apply model ops + their source edits. `ops` are already in model space
  // against the pre-call state. selectionAfter may be a value or a function
  // evaluated after the ops run (for split, which creates unknown ids).
  async transact(ops, selectionAfter) {
    const srcEdits = ops.map(op => this.sourceEditForOp(op));
    if (srcEdits.some(e => e == null)) {
      // Fallback: full rebuild (rare path, e.g. composite undo).
      const ok = this.model.transact(ops, selectionAfter);
      if (!ok) return false;
      const sel = typeof selectionAfter === 'function' ? selectionAfter() : selectionAfter;
      if (sel) this.model.setSelection(sel.anchor, sel.head);
      await this.rebuildSourceFromModel();
      return true;
    }
    const anchor = this.srcBounds[0]?.start ?? 0;
    const ok = this.model.transact(ops, selectionAfter);
    if (!ok) return false;
    this.applyMirrorEdits(srcEdits, anchor);
    const sel = typeof selectionAfter === 'function' ? selectionAfter() : selectionAfter;
    if (sel) this.model.setSelection(sel.anchor, sel.head);
    this.updateGeometriesAfterEdit(ops);
    await this.pushEditsToEngine(srcEdits);
    return true;
  }

  // Apply pre-mutation source edits to the mirror in source order, then
  // recompute exact per-paragraph bounds from the model.
  applyMirrorEdits(srcEdits, anchor) {
    const items = srcEdits.map(e => e).sort((a, b) => a.start - b.start);
    let shift = 0;
    for (const e of items) {
      this.applySourceEdit(e.start + shift, e.end + shift, e.text);
      shift += byteLen(e.text) - (e.end - e.start);
    }
    this.recomputeBounds(anchor);
  }

  async pushEditsToEngine(edits) {
    const t = { t0: performance.now(), kind: 'edit', count: edits.length };
    try {
      for (const e of edits) await this.engine.edit(e.start, e.end, e.text);
    } catch {
      // The engine rejected an edit (e.g. bad offsets): resync the engine
      // source from the authoritative model instead of diverging silently.
      t.error = true;
      t.t1 = performance.now();
      this.metrics.push(t);
      await this.rebuildSourceFromModel();
      return;
    }
    t.t1 = performance.now();
    this.metrics.push(t);
    try {
      await this.syncSpans();
      this.reconcileSpans();
    } catch { /* keep local bounds */ }
    try {
      await this.engine.requestLayout();
    } catch { /* warm layout will not arrive; next authoritative cycle repaints */ }
  }

  async rebuildSourceFromModel() {
    const b = this.srcBounds;
    if (!b.length) return;
    // Bounds cover exactly the paragraph text; the body is text + '\n\n'.
    const bodyStart = b[0].start;
    const bodyEnd = b[b.length - 1].end;
    const preamble = sliceBytes(this.source, 0, bodyStart);
    const trailer = sliceBytes(this.source, bodyEnd + 2, byteLen(this.source));
    const body = this.model.paragraphs.map(p => escapeText(p.text)).join('\n\n');
    this.source = preamble + body + '\n\n' + trailer;
    this.recomputeBounds(bodyStart);
    this.updateSourcePanel();
    try {
      await this.engine.setDocument(this.source);
      await this.syncSpans();
      this.reconcileSpans();
      await this.engine.requestLayout();
    } catch { /* engine down */ }
  }

  // Local draft relayout after a model edit, before any engine response:
  // reflow each touched paragraph with learned glyph advances so the caret
  // rides on fresh predicted rows instead of stale pre-edit stops. Warm
  // and authoritative frames replace the prediction when they arrive.
  updateGeometriesAfterEdit(ops) {
    const pars = new Set();
    for (const op of ops) {
      if (op.fromPos) { pars.add(op.fromPos.par); pars.add(op.toPos.par); }
      else if (op.parId != null) pars.add(op.parId);
      if (op.op === 'paste') {
        // The composite creates paragraphs after fromPos.par; predict them
        // too so the caret rides on fresh rows immediately after the paste.
        const idx = this.model.parIndex(op.fromPos.par);
        for (let i = idx; i < this.model.paragraphs.length; i++) {
          pars.add(this.model.paragraphs[i].id);
        }
      }
    }
    const measure = (slot, fontId) => this.renderer.measureAdvance(fontId, slot);
    for (const parId of pars) {
      const par = this.model.par(parId);
      if (!par) continue;
      const prev = this.geometries.get(parId);
      if (prev && prev.sourceText === par.text) continue;
      // Metric source: the paragraph's own pre-edit geometry when it has
      // glyphs, else the nearest neighbor with glyphs (empty paragraphs and
      // freshly created paragraphs have none of their own).
      let metrics = prev && prev.rows.some(r => r.glyphs.length) ? prev : null;
      let startY;
      if (!metrics) {
        const idx = this.model.parIndex(parId);
        for (let j = idx - 1; j >= 0 && !metrics; j--) {
          const g = this.geometries.get(this.model.paragraphs[j].id);
          if (g?.rows.some(r => r.glyphs.length)) metrics = g;
        }
        for (let j = idx + 1; j < this.model.paragraphs.length && !metrics; j++) {
          const g = this.geometries.get(this.model.paragraphs[j].id);
          if (g?.rows.some(r => r.glyphs.length)) metrics = g;
        }
        if (!metrics) continue; // nothing on the page to learn from
        const ownRow = prev?.rows[prev.rows.length - 1];
        const anchorLast = metrics.rows[metrics.rows.length - 1];
        const gap = metrics.lineGap ?? (metrics.rows.length >= 2
          ? metrics.rows[1].y - metrics.rows[0].y
          : anchorLast.h + anchorLast.d);
        startY = ownRow ? ownRow.y : anchorLast.y + gap;
      }
      const geom = predictGeometry(parId, par.text, metrics, measure, startY);
      if (!geom) continue;
      const oldRange = (prev ?? geom).yRange();
      const newRange = geom.yRange();
      const top = Math.min(oldRange.top, newRange.top) - 4;
      const bottom = Math.max(oldRange.bottom, newRange.bottom) + 4;
      this.geometries.set(parId, geom);
      this.renderer.setDraft({ rows: geom.rows, x: geom.x, sourceRevision: this.engine.sourceRevision });
      this.renderer.repaintBand(top, bottom, this.model.parIndex(parId) + 1);
    }
    this.paintCaret();
  }

  // -- user actions --

  typeText(text) {
    if (!text) return;
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    const op = { op: 'replace-range', fromPos: from, toPos: to, text };
    const after = () => {
      const pos = { par: from.par, off: from.off + text.length };
      return { anchor: pos, head: pos };
    };
    return this.transact([op], after);
  }

  // Paste: one atomic transaction, even for multi-line text. Newlines
  // become paragraph splits inside the model's paste composite; the caret
  // lands after the last pasted line.
  pasteText(text) {
    if (!text) return;
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    const lines = text.split('\n');
    const after = () => {
      const pos = lines.length === 1
        ? { par: from.par, off: from.off + lines[0].length }
        : { par: this.model.nextParId - 1, off: lines[lines.length - 1].length };
      return { anchor: pos, head: pos };
    };
    return this.transact([{ op: 'paste', fromPos: from, toPos: to, text }], after);
  }

  replaceComposition(text) {
    const head = this.model.cursor();
    const from = this.compStart ?? head;
    this.compStart ??= from;
    return this.transact([{ op: 'replace-range', fromPos: from, toPos: head, text }],
      () => {
        const pos = { par: from.par, off: from.off + text.length };
        return { anchor: pos, head: pos };
      });
  }

  cancelComposition(n) {
    const head = this.model.cursor();
    const from = this.compStart ?? head;
    this.compStart = null;
    return this.transact([{ op: 'replace-range', fromPos: from, toPos: head, text: '' }],
      { anchor: from, head: from });
  }

  deleteBackward(kind) {
    const head = this.model.cursor();
    const par = this.model.par(head.par);
    if (!par) return;
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    if (from.par !== to.par || from.off !== to.off) {
      this.transact([{ op: 'replace-range', fromPos: from, toPos: to, text: '' }],
        { anchor: from, head: from });
      return;
    }
    if (head.off === 0) {
      if (this.model.parIndex(head.par) === 0) return;
      const prevIdx = this.model.parIndex(head.par) - 1;
      const prev = this.model.paragraphs[prevIdx];
      this.transact([{ op: 'merge', parId: head.par }],
        { anchor: { par: prev.id, off: prev.text.length }, head: { par: prev.id, off: prev.text.length } });
      return;
    }
    let f = head.off - 1;
    if (kind === 'word') f = this.wordBoundaryBackward(head.par, head.off);
    this.transact([{ op: 'replace-range', fromPos: { par: head.par, off: f }, toPos: head, text: '' }],
      { anchor: { par: head.par, off: f }, head: { par: head.par, off: f } });
  }

  deleteForward(kind) {
    const head = this.model.cursor();
    const par = this.model.par(head.par);
    if (!par) return;
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    if (from.par !== to.par || from.off !== to.off) {
      this.transact([{ op: 'replace-range', fromPos: from, toPos: to, text: '' }],
        { anchor: from, head: from });
      return;
    }
    if (head.off >= par.text.length) {
      const idx = this.model.parIndex(head.par);
      if (idx >= this.model.paragraphs.length - 1) return;
      this.transact([{ op: 'merge', parId: this.model.paragraphs[idx + 1].id }],
        { anchor: head, head });
      return;
    }
    let t = head.off + 1;
    if (kind === 'word') t = this.wordBoundaryForward(head.par, head.off);
    this.transact([{ op: 'replace-range', fromPos: head, toPos: { par: head.par, off: t }, text: '' }],
      { anchor: head, head });
  }

  wordBoundaryBackward(parId, off) {
    const text = this.model.par(parId).text;
    let i = off;
    while (i > 0 && /\s/.test(text[i - 1])) i--;
    while (i > 0 && !/\s/.test(text[i - 1])) i--;
    return i;
  }

  wordBoundaryForward(parId, off) {
    const text = this.model.par(parId).text;
    let i = off;
    while (i < text.length && !/\s/.test(text[i])) i++;
    while (i < text.length && /\s/.test(text[i])) i++;
    return i;
  }

  splitAtCaret() {
    const head = this.model.cursor();
    const idx = this.model.parIndex(head.par);
    this.transact([{ op: 'split', parId: head.par, off: head.off }],
      () => {
        const newPar = this.model.paragraphs[idx + 1];
        if (!newPar) return null; // merged back by undo; keep selection
        return { anchor: { par: newPar.id, off: 0 }, head: { par: newPar.id, off: 0 } };
      });
  }

  undo() {
    if (!this.model.canUndo()) return;
    const step = this.model.undoStack[this.model.undoStack.length - 1];
    if (step.inverse.some(op => op.op === 'replace-range-undo' || op.op === 'paste-undo')) {
      const sel = this.model.undo();
      const after = typeof sel === 'function' ? sel() : sel;
      if (after) this.model.setSelection(after.anchor, after.head);
      this.rebuildSourceFromModel();
      return;
    }
    const srcEdits = step.inverse.map(op => this.sourceEditForOp(op));
    if (srcEdits.some(e => e == null)) { this.rebuildSourceFromModel(); return; }
    const anchor = this.srcBounds[0]?.start ?? 0;
    const sel = this.model.undo();
    if (!sel) return;
    const after = typeof sel === 'function' ? sel() : sel;
    if (after) this.model.setSelection(after.anchor, after.head);
    this.applyMirrorEdits(srcEdits, anchor);
    this.updateGeometriesAfterEdit(step.inverse);
    this.pushEditsToEngine(srcEdits);
  }

  redo() {
    if (!this.model.canRedo()) return;
    const step = this.model.redoStack[this.model.redoStack.length - 1];
    if (step.inverse.some(op => op.op === 'replace-range-undo')) {
      const sel = this.model.redo();
      const after = typeof sel === 'function' ? sel() : sel;
      if (after) this.model.setSelection(after.anchor, after.head);
      this.rebuildSourceFromModel();
      return;
    }
    const srcEdits = step.inverse.map(op => this.sourceEditForOp(op));
    if (srcEdits.some(e => e == null)) { this.rebuildSourceFromModel(); return; }
    const anchor = this.srcBounds[0]?.start ?? 0;
    const sel = this.model.redo();
    if (!sel) return;
    const after = typeof sel === 'function' ? sel() : sel;
    if (after) this.model.setSelection(after.anchor, after.head);
    this.applyMirrorEdits(srcEdits, anchor);
    this.updateGeometriesAfterEdit(step.inverse);
    this.pushEditsToEngine(srcEdits);
  }

  copySelection() {
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    return this.model.textBetween(from, to);
  }

  cutSelection() {
    const text = this.copySelection();
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    this.transact([{ op: 'replace-range', fromPos: from, toPos: to, text: '' }],
      { anchor: from, head: from });
    return text;
  }

  selectAll() {
    const first = this.model.paragraphs[0];
    const last = this.model.paragraphs[this.model.paragraphs.length - 1];
    this.model.setSelection({ par: first.id, off: 0 }, { par: last.id, off: last.text.length });
    this.paintCaret();
  }

  // -- caret/selection movement --

  move(dx, dy, shift, kind) {
    const head = this.model.cursor();
    let pos;
    if (kind === 'char' || kind === 'word') {
      pos = this.stepChar(head, dx > 0 ? 1 : -1, kind === 'word');
    } else if (kind === 'line') {
      pos = this.stepLine(head, dy);
    } else if (kind === 'line-start' || kind === 'line-end') {
      pos = this.stepLineEdge(head, kind);
    } else if (kind === 'document-start' || kind === 'document-end') {
      const first = this.model.paragraphs[0];
      const last = this.model.paragraphs[this.model.paragraphs.length - 1];
      pos = kind === 'document-start'
        ? { par: first.id, off: 0 }
        : { par: last.id, off: last.text.length };
    } else {
      pos = head;
    }
    if (shift) this.model.setSelection(this.model.selection.anchor, pos);
    else this.model.setSelection(pos, pos);
    this.paintCaret();
  }

  stepChar(head, dir, byWord) {
    const par = this.model.par(head.par);
    if (!par) return head;
    let off = head.off;
    if (byWord) off = dir < 0 ? this.wordBoundaryBackward(head.par, off) : this.wordBoundaryForward(head.par, off);
    else off += dir;
    if (off < 0) {
      const idx = this.model.parIndex(head.par);
      if (idx > 0) {
        const prev = this.model.paragraphs[idx - 1];
        return { par: prev.id, off: prev.text.length };
      }
      return { par: head.par, off: 0 };
    }
    if (off > par.text.length) {
      const idx = this.model.parIndex(head.par);
      if (idx < this.model.paragraphs.length - 1) {
        return { par: this.model.paragraphs[idx + 1].id, off: 0 };
      }
      return { par: head.par, off: par.text.length };
    }
    return { par: head.par, off };
  }

  stepLine(head, dy) {
    const par = this.model.par(head.par);
    if (!par) return head;
    const geom = this.geometries.get(head.par);
    // Stale geometry (text changed, layout not yet applied) must not drive
    // navigation: fall back to model-based paragraph movement.
    if (!geom || geom.sourceText !== par.text) {
      const idx = this.model.parIndex(head.par);
      if (dy < 0 && idx > 0) {
        const prev = this.model.paragraphs[idx - 1];
        return { par: prev.id, off: prev.text.length };
      }
      if (dy > 0 && idx < this.model.paragraphs.length - 1) {
        return { par: this.model.paragraphs[idx + 1].id, off: 0 };
      }
      return head;
    }
    const cur = geom.caretAt(head.off);
    if (!cur) return head;
    const rows = geom.rows;
    const idx = rows.indexOf(cur.row);
    if (dy < 0) {
      if (idx > 0) return this.offsetAtRowX(geom, rows[idx - 1], cur.x);
      const prevIdx = this.model.parIndex(head.par) - 1;
      if (prevIdx >= 0) {
        const prevPar = this.model.paragraphs[prevIdx];
        const prevGeom = this.geometries.get(prevPar.id);
        if (prevGeom?.rows.length) {
          return this.offsetAtRowX(prevGeom, prevGeom.rows[prevGeom.rows.length - 1], cur.x);
        }
      }
      return { par: head.par, off: 0 };
    }
    if (idx < rows.length - 1) return this.offsetAtRowX(geom, rows[idx + 1], cur.x);
    const nextIdx = this.model.parIndex(head.par) + 1;
    if (nextIdx < this.model.paragraphs.length) {
      const nextPar = this.model.paragraphs[nextIdx];
      const nextGeom = this.geometries.get(nextPar.id);
      if (nextGeom?.rows.length) {
        return this.offsetAtRowX(nextGeom, nextGeom.rows[0], cur.x);
      }
    }
    return { par: head.par, off: this.model.par(head.par).text.length };
  }

  offsetAtRowX(geom, row, x) {
    let best = null, bestD = Infinity;
    for (const stop of row.caretStops) {
      const d = Math.abs(x - (geom.x + stop.x));
      if (d < bestD) { bestD = d; best = { par: geom.parId, off: stop.offset }; }
    }
    return best ?? { par: geom.parId, off: 0 };
  }

  stepLineEdge(head, kind) {
    const par = this.model.par(head.par);
    if (!par) return head;
    const geom = this.geometries.get(head.par);
    if (!geom || geom.sourceText !== par.text) {
      return kind === 'line-start'
        ? { par: head.par, off: 0 }
        : { par: head.par, off: par.text.length };
    }
    const cur = geom.caretAt(head.off);
    if (!cur) return head;
    const stops = cur.row.caretStops;
    if (!stops.length) return head;
    const off = kind === 'line-start' ? stops[0].offset : stops[stops.length - 1].offset;
    return { par: head.par, off };
  }

  // -- mouse --

  bindCanvas() {
    this.dragging = false;
    this.canvas.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.input.focus();
      const pos = this.hitTest(e);
      if (!pos) return;
      if (e.shiftKey) this.model.setSelection(this.model.selection.anchor, pos);
      else this.model.setSelection(pos, pos);
      this.dragging = true;
      this.paintCaret();
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const pos = this.hitTest(e);
      if (pos) {
        this.model.setSelection(this.model.selection.anchor, pos);
        this.paintCaret();
      }
    });
    window.addEventListener('mouseup', () => { this.dragging = false; });
  }

  hitTest(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pageGeom = this.renderer.pageGeom.find(g => g.page === 1);
    if (!pageGeom) return null;
    const pageY = y - pageGeom.y;
    if (pageY < 0 || pageY > pageGeom.sheetH) return null;
    // Find the paragraph whose vertical range contains pageY, else nearest.
    let bestGeom = null, bestD = Infinity;
    for (const [, geom] of this.geometries) {
      const range = geom.yRange();
      const d = pageY < range.top ? range.top - pageY
        : pageY > range.bottom ? pageY - range.bottom
        : 0;
      if (d < bestD) { bestD = d; bestGeom = geom; }
    }
    if (!bestGeom) {
      // Empty document (no laid-out paragraph geometry): the only valid
      // caret position is the start of the first paragraph.
      const first = this.model.paragraphs[0];
      return first ? { par: first.id, off: 0 } : null;
    }
    const hit = bestGeom.hitTest(x - pageGeom.x, pageY);
    return { par: bestGeom.parId, off: hit.offset };
  }

  // -- engine events --

  onEngineChange(change) {
    if (change.kind === 'layout') this.applyAuthoritativeLayout(change);
    else if (change.kind === 'paragraph') this.applyWarmParagraph(change);
    else if (change.kind === 'stale-layout-rejected' || change.kind === 'stale-paragraph-rejected') {
      console.warn('[editor] stale frame rejected', change.versions);
    }
  }

  applyAuthoritativeLayout(e) {
    const pages = [...this.engine.pages.values()];
    if (pages.length) this.renderer.setPages(pages);
    this.renderer.setDraft(null);
    this.buildAllGeometries();
    for (const geom of this.geometries.values()) geom.revision = e.versions.source_revision;
    // The page display lists supersede every held warm update.
    this.pendingWarm.clear();
    this.renderer.paint();
    this.paintCaret();
    this.setStatus(`layout v${e.versions.layout_version} rev${e.versions.source_revision} (${e.wall_ms}ms)`);
  }

  applyWarmParagraph(e) {
    const rtexId = e.par_id;
    const modelIdx = this.bodyParIds.indexOf(rtexId);
    if (modelIdx < 0) { this.pendingWarm.set(rtexId, e); return; }
    const par = this.model.paragraphs[modelIdx];
    if (!par) return;
    const placement = this.engine.placements.get(rtexId);
    const fragment = placement?.fragments?.[0];
    const dl = e.dl;
    if (!fragment || !dl || (fragment.baselines?.length ?? 0) !== (dl.lines?.length ?? 0)) {
      this.pendingWarm.set(rtexId, e);
      return;
    }
    this.applyWarmGeometry(par.id, e, fragment);
  }

  applyWarmGeometry(parId, e, fragment) {
    const par = this.model.par(parId);
    if (!par) return;
    const cur = this.geometries.get(parId);
    // Never downgrade: authoritative rows for the current text are the
    // strongest frame there is; a warm re-emit of the same text is noise.
    if (cur?.frame === 'authoritative' && cur.sourceText === par.text) return;
    const oldGeom = cur;
    const geom = new ParagraphGeometry(parId, par.text);
    if (!geom.buildFromParagraphDl(e, fragment, fragment.page ?? 1)) return;
    if (!geom.coversText()) {
      // The warm dl was compiled from older source: its glyphs don't map
      // onto the current text. Never apply it — caret stops derived from it
      // would be garbage. The engine re-emits warm updates on later
      // compiles, so the paragraph catches up with the next valid frame.
      this.pendingWarm.set(e.par_id, e);
      return;
    }
    this.geometries.set(parId, geom);
    const oldRange = oldGeom?.yRange() ?? geom.yRange();
    const newRange = geom.yRange();
    const top = Math.min(oldRange.top, newRange.top) - 4;
    const bottom = Math.max(oldRange.bottom, newRange.bottom) + 4;
    this.renderer.setDraft({ rows: geom.rows, x: geom.x, sourceRevision: e.versions.source_revision });
    this.renderer.repaintBand(top, bottom, this.model.parIndex(parId) + 1);
    this.paintCaret();
  }

  // -- caret/selection overlay --

  paintCaret() {
    const { overlay } = this;
    const ctx = overlay.getContext('2d');
    const dpr = this.renderer.dpr;
    const w = this.renderer.canvas.width / dpr;
    const h = this.renderer.canvas.height / dpr;
    if (overlay.width !== this.renderer.canvas.width) {
      overlay.width = this.renderer.canvas.width;
      overlay.height = this.renderer.canvas.height;
      overlay.style.width = this.renderer.canvas.style.width;
      overlay.style.height = this.renderer.canvas.style.height;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pageGeom = this.renderer.pageGeom.find(g => g.page === 1);
    const pageY = pageGeom?.y ?? 0;
    const [from, to] = this.model.ordered(this.model.selection.anchor, this.model.selection.head);
    // Selection boxes first.
    if (from.par !== to.par || from.off !== to.off) {
      ctx.fillStyle = 'rgba(64, 128, 255, 0.25)';
      const fi = this.model.parIndex(from.par);
      const ti = this.model.parIndex(to.par);
      if (fi >= 0 && ti >= 0 && ti >= fi) {
        for (let i = fi; i <= ti; i++) {
          const par = this.model.paragraphs[i];
          const geom = this.geometries.get(par.id);
          if (!geom) continue;
          const a = i === fi ? from.off : 0;
          const b = i === ti ? to.off : par.text.length;
          for (const box of geom.selectionBoxes(a, b)) {
            ctx.fillRect(box.x, pageY + box.y, box.w, box.h);
          }
        }
      }
    }
    // Caret.
    if (this.input.focused || this.dragging) {
      const geom = this.geometries.get(this.model.cursor().par);
      const caret = geom?.caretAt(this.model.cursor().off);
      if (caret) {
        ctx.fillStyle = '#1a5fb4';
        ctx.fillRect(caret.x - 1, pageY + caret.y - caret.row.h, 2, caret.row.h + caret.row.d);
      }
    }
  }
}
