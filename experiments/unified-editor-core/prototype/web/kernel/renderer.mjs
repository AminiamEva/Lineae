// Renderer: paints authoritative ink (full page display lists) and
// predictive draft ink (one paragraph, pre-confirmation) onto a single
// canvas. Draft ink is strictly per-paragraph and is discarded on every
// engine update, so it can never mask stale authoritative pixels.
import { SP_PER_PX, sp2px } from './geometry.mjs';

const PX_PER_PT = 96 / 72;
const FALLBACK_SIZE_PX = 10 * PX_PER_PT;

export class Renderer {
  constructor(canvas, hostBase) {
    this.canvas = canvas;
    this.hostBase = hostBase;
    this.ctx = canvas.getContext('2d');
    this.fonts = new Map(); // fontId -> {face, loaded, family, designSize}
    this.pages = []; // authoritative page dls
    this.pageGeom = []; // {page, x, y, w, h} page rects, px
    this.draft = null; // {paragraph, page, revision, rows, sourceRevision, minRow, maxRow}
    this.dpr = window.devicePixelRatio || 1;
  }

  registerFont(fontId, entry) {
    const key = String(fontId);
    if (this.fonts.has(key)) return this.fonts.get(key);
    const family = `lineae-f${fontId}`;
    const url = this.hostBase + 'fonts/' + encodeURIComponent(fontId) + '/';
    const face = new FontFace(family, `url("${url}")`);
    const rec = { face, family, designSize: entry.designsize ?? entry.size ?? 655360, loaded: false, promise: null };
    this.fonts.set(key, rec);
    rec.promise = face.load().then(f => {
      document.fonts.add(f);
      rec.loaded = true;
    }).catch(err => {
      console.warn('[renderer] font load failed', fontId, err);
    });
    return rec;
  }

  fontsReady() {
    return Promise.allSettled([...this.fonts.values()].map(f => f.promise));
  }

  // Measured px advance of a code point in a registered font, for local
  // line-wrap prediction of characters the engine has not typeset yet.
  // Measured at a large size and scaled down: this Chromium rounds canvas
  // text advances to integers for FontFace-loaded CFF fonts.
  measureAdvance(fontId, slot) {
    const rec = this.fonts.get(String(fontId));
    const sizePx = rec ? sp2px(rec.designSize) : FALLBACK_SIZE_PX;
    const MEASURE_PX = 256;
    const font = rec && rec.loaded ? `${MEASURE_PX}px "${rec.family}"` : `${MEASURE_PX}px serif`;
    if (!this.measureCtx) this.measureCtx = document.createElement('canvas').getContext('2d');
    this.measureCtx.font = font;
    return this.measureCtx.measureText(String.fromCodePoint(slot)).width * sizePx / MEASURE_PX;
  }

  registerFonts(dl) {
    if (!dl?.fonts) return;
    for (const [id, entry] of Object.entries(dl.fonts)) {
      this.registerFont(id, entry);
    }
  }

  setPages(pageEntries, hostBase) {
    // pageEntries: [{page, dl}] from pages_changed. Page 1 at origin;
    // following pages stacked below with a gutter.
    this.pages = [...pageEntries].sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
    for (const { dl } of this.pages) this.registerFonts(dl);
    this.pageGeom = [];
    let y = 0;
    const GUTTER = 24;
    for (const { page, dl } of this.pages) {
      const w = sp2px(dl.width ?? 0);
      const h = sp2px(dl.height ?? 0);
      const dw = sp2px(dl.page_width ?? dl.width ?? 0);
      const dh = sp2px(dl.page_height ?? dl.height ?? 0);
      this.pageGeom.push({
        page, x: 0, y, w, h,
        sheetW: Math.max(w, dw), sheetH: Math.max(h, dh),
      });
      y += Math.max(h, dh) + GUTTER;
    }
    this.fitCanvas();
  }

  setPageDl(page, dl) {
    const idx = this.pages.findIndex(p => p.page === page);
    if (idx < 0) {
      this.pages.push({ page, dl });
      this.pages.sort((a, b) => a.page - b.page);
      this.registerFonts(dl);
      this.relayoutPages();
    } else {
      this.pages[idx] = { page, dl };
      this.registerFonts(dl);
    }
  }

  relayoutPages() {
    const entries = this.pages;
    this.pages = [];
    this.setPages(entries);
  }

  fitCanvas() {
    let w = 0, h = 0;
    for (const g of this.pageGeom) {
      w = Math.max(w, g.x + g.sheetW);
      h = Math.max(h, g.y + g.sheetH);
    }
    this.canvas.width = Math.max(1, Math.ceil(w * this.dpr));
    this.canvas.height = Math.max(1, Math.ceil(h * this.dpr));
    this.canvas.style.width = `${Math.ceil(w)}px`;
    this.canvas.style.height = `${Math.ceil(h)}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  paint() {
    const { ctx } = this;
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.font = `${FALLBACK_SIZE_PX}px serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    for (let pi = 0; pi < this.pages.length; pi++) {
      const entry = this.pages[pi];
      const dl = entry.dl;
      const g = this.pageGeom[pi] ?? { x: 0, y: 0 };
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, g.sheetW, g.sheetH);
      ctx.fillStyle = '#000000';
      for (const line of dl.lines ?? []) {
        for (const item of line.items ?? []) {
          if (item[0] !== 'g') continue;
          this.drawGlyph(ctx, item, sp2px(item[4]), sp2px(item[5]));
        }
      }
      ctx.restore();
    }
    ctx.restore();
    if (this.draft) this.paintDraft();
  }

  drawGlyph(ctx, item, x, y) {
    const [, fontId, charSlot, , , , , , ] = item;
    const rec = this.fonts.get(String(fontId));
    const sizePx = rec ? sp2px(rec.designSize) : FALLBACK_SIZE_PX;
    ctx.font = rec && rec.loaded ? `${sizePx}px "${rec.family}"` : `${sizePx}px serif`;
    ctx.fillText(String.fromCodePoint(charSlot), x, y);
  }

  setDraft(draft) {
    // draft: {sourceRevision, page, rows: Row[], x} | null
    this.draft = draft;
  }

  paintDraft() {
    const { ctx } = this;
    const d = this.draft;
    ctx.save();
    ctx.fillStyle = '#000000';
    for (const row of d.rows) {
      for (const g of row.glyphs) {
        const rec = this.fonts.get(String(g.fontId));
        const sizePx = rec ? sp2px(rec.designSize) : FALLBACK_SIZE_PX;
        ctx.font = rec && rec.loaded ? `${sizePx}px "${rec.family}"` : `${sizePx}px serif`;
        ctx.fillText(String.fromCodePoint(g.slot), d.x + g.x, row.y);
      }
    }
    ctx.restore();
  }

  draftBounds() {
    if (!this.draft || !this.draft.rows.length) return null;
    const rows = this.draft.rows;
    const y0 = rows[0].y - rows[0].h - rows[0].d;
    const y1 = rows[rows.length - 1].y + rows[rows.length - 1].d;
    return { y0, y1 };
  }

  // Repaint only the vertical band touched by a draft, over authoritative
  // ink. The draft paragraph's authoritative lines are excluded so the
  // draft never overlaps its own stale ink; everything else is untouched.
  repaintBand(y0, y1, excludeParId = null) {
    const { ctx } = this;
    const w = this.canvas.width / this.dpr;
    const top = Math.max(0, Math.floor(y0 - 4));
    const bottom = Math.min(this.canvas.height / this.dpr, Math.ceil(y1 + 4));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, w, bottom - top);
    ctx.clip();
    ctx.clearRect(0, top, w, bottom - top);
    for (let pi = 0; pi < this.pages.length; pi++) {
      const entry = this.pages[pi];
      const dl = entry.dl;
      const g = this.pageGeom[pi] ?? { x: 0, y: 0 };
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, g.sheetW, g.sheetH);
      ctx.fillStyle = '#000000';
      for (const line of dl.lines ?? []) {
        if (excludeParId != null && line.par === excludeParId) continue;
        const lineTop = sp2px(line.y) - sp2px(line.h) - sp2px(line.d);
        const lineBottom = sp2px(line.y) + sp2px(line.d);
        if (lineBottom + g.y < top || lineTop + g.y > bottom) continue;
        for (const item of line.items ?? []) {
          if (item[0] !== 'g') continue;
          this.drawGlyph(ctx, item, sp2px(item[4]), sp2px(item[5]));
        }
      }
      ctx.restore();
    }
    ctx.restore();
    if (this.draft) this.paintDraft();
  }
}
