// Canvas controller: layered SVG (grid/items/preview/ghost), unified zoom model.
// Reference: CircuiTikZ-Designer/src/scripts/controllers/canvasController.ts (GPL-3.0).
const SVGNS = 'http://www.w3.org/2000/svg';

export class CanvasController {
  constructor(svg) {
    this.svg = svg;
    this.layers = {};
    for (const name of ['grid', 'items', 'preview', 'ghost']) {
      const g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('class', 'tikz-layer-' + name);
      svg.append(g);
      this.layers[name] = g;
    }
    this.view = { x: 0, y: 20, k: 1 };    // single source of truth for zoom
    this.zoomPercent = 100;
    this.textwidthCm = 15;
    this.gridStepCm = 0.5;
    this.onZoomChange = null;             // slider sync callback
    svg.addEventListener('wheel', e => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e); }, { passive: false });
  }

  // 100% means exactly one textwidth fits in the canvas viewport.  This is a
  // page zoom, not the old "fraction of textwidth" export setting.
  get PX_PER_CM() { return 37.7952755906; }
  baseScale() {
    const width = this.svg.getBoundingClientRect().width;
    return width > 2 ? width / (this.textwidthCm * this.PX_PER_CM) : 1;
  }
  setTextwidthCm(v) { this.textwidthCm = v || 15; this.setZoomPercent(this.zoomPercent); }
  setGridStepCm(v) { this.gridStepCm = Math.max(.05, Number(v) || .5); this.drawGrid(); }
  emitZoom() { this.onZoomChange?.(this.zoomPercent, this.view.k); }
  setZoomPercent(percent) {
    this.zoomPercent = Math.min(400, Math.max(10, Number(percent) || 100));
    this.view.k = this.baseScale() * this.zoomPercent / 100;
    this.apply(); this.emitZoom();
  }
  zoom(f, e) {
    const before = e ? this.toWorld(e.clientX, e.clientY) : null;
    this.setZoomPercent(this.zoomPercent * f);
    if (before) {
      const after = this.toWorld(e.clientX, e.clientY);
      this.view.x += (after.x - before.x) * this.view.k;
      this.view.y += (after.y - before.y) * this.view.k;
    }
    this.apply();
  }
  setZoom(k) { this.setZoomPercent(k / this.baseScale() * 100); }

  pointIn(layer, clientX, clientY) {
    const pt = this.svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
    const m = layer.getScreenCTM(); if (!m) return { x: 0, y: 0 };
    return pt.matrixTransform(m.inverse());
  }

  // Hit tests use item coordinates. Pan deltas use the root SVG so the current
  // pan and zoom do not feed back into the drag.
  toWorld(clientX, clientY) { return this.pointIn(this.layers.items, clientX, clientY); }
  toViewport(clientX, clientY) { return this.pointIn(this.svg, clientX, clientY); }

  apply() {
    // A shared transform keeps the grid, components, and overlays aligned.
    const t = `translate(${this.view.x},${this.view.y}) scale(${this.view.k})`;
    for (const layer of Object.values(this.layers)) layer.setAttribute('transform', t);
    this.drawGrid();
  }

  fit(bounds) {
    // Center the drawing by moving the view while keeping its TikZ origin.
    const r = this.svg.getBoundingClientRect();
    this.svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    const centerX = bounds ? bounds.x + bounds.w / 2 : 0;
    const centerY = bounds ? bounds.y + bounds.h / 2 : 0;
    const fittingScale = bounds ? Math.min(
      Math.max(1, r.width - 72) / Math.max(1, bounds.w),
      Math.max(1, r.height - 72) / Math.max(1, bounds.h),
    ) : Infinity;
    this.setZoomPercent(Math.min(100, 100 * fittingScale / this.baseScale()));
    this.view.x = r.width / 2 - centerX * this.view.k;
    this.view.y = r.height / 2 - centerY * this.view.k;
    this.apply();
  }

  drawGrid() {
    const vb = this.svg.viewBox.baseVal;
    const k = this.view.k;
    const minor = this.PX_PER_CM * this.gridStepCm;
    const major = this.PX_PER_CM;
    const x0 = -this.view.x / k, y0 = -this.view.y / k;
    const x1 = x0 + vb.width / k, y1 = y0 + vb.height / k;
    let minorPath = '', majorPath = '';
    const isMajor = value => Math.abs(value / major - Math.round(value / major)) < 1e-6;
    for (let x = Math.floor(x0 / minor) * minor; x <= x1; x += minor) {
      const segment = `M${x.toFixed(2)} ${y0.toFixed(2)}V${y1.toFixed(2)}`;
      if (isMajor(x)) majorPath += segment; else minorPath += segment;
    }
    for (let y = Math.floor(y0 / minor) * minor; y <= y1; y += minor) {
      const segment = `M${x0.toFixed(2)} ${y.toFixed(2)}H${x1.toFixed(2)}`;
      if (isMajor(y)) majorPath += segment; else minorPath += segment;
    }
    this.layers.grid.innerHTML =
      `<path d="${minorPath}" fill="none" stroke="var(--lineae-paper-mark)" stroke-width="${1 / k}"/>` +
      `<path d="${majorPath}" fill="none" stroke="var(--lineae-native-ink)" stroke-opacity=".26" stroke-width="${1 / k}"/>`;
  }

  setGhost(nodes) { this.layers.ghost.replaceChildren(...nodes); }
  setPreview(nodes) { this.layers.preview.replaceChildren(...nodes); }
}
