// Component model for the TikZ editor.
//
// Geometry follows CircuiTikZ-Designer rather than a simple "scale one SVG to
// the mouse" model:
//   * node symbols keep their natural size and rotate around their anchor;
//   * path symbols keep their natural size, sit between two adjustable
//     reference points, and use short leads to those endpoints;
//   * every named pin in the selected symbol variant is a snap point;
//   * only the two path endpoints (and rect corners/wire vertices) are
//     adjustment points.
import { variantFor } from './symbols-meta.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const PX_PER_CM = 37.7952755906;
// Match XeLaTeX's defaults (no explicit font): Latin Modern Roman for text and
// Latin Modern Math for math, with the bundled FandolSong for Chinese.
const LATIN_TEXT_FONT = '"Latin Modern Roman","FandolSong","Songti SC",SimSun,serif';
const LATIN_MATH_FONT = '"Latin Modern Math","FandolSong","Songti SC",SimSun,"Cambria Math",math,serif';
let nextId = 1;

// Label helpers shared by path and node components, mirroring the label model
// of Circuit2TikZ/CircuiTikZ-Designer: a label is math content placed on the
// chosen side at an adjustable distance, optionally tinted.
export function labelColorModel(color) {
  if (!color) return null;
  if (/^#[0-9a-f]{6}$/i.test(color)) return `[HTML]{${color.slice(1)}}`;
  return `{${color}}`;
}

export function labelContent(value, color) {
  const math = `$${value}$`;
  return color ? `\\textcolor${labelColorModel(color)}{${math}}` : math;
}

export function roundCm(value) {
  return String(Number(Number(value).toFixed(3)));
}

export function cmToPx(value) {
  return value * PX_PER_CM;
}

// The editor's Scale field uses CircuiTikZ's default bipole length as its reference.
export const BIPOLE_LENGTH_CM = 1.4;
export const BIPOLE_LENGTH_OPTION = /^(?:\/?tikz\/circuitikz\/|\/?circuitikz\/)?bipoles\/length\s*=\s*(.*)$/s;
export function bipoleScaleOption(scale) {
  return '/tikz/circuitikz/bipoles/length=' + Number((BIPOLE_LENGTH_CM * scale).toFixed(6)) + 'cm';
}

// Options owned by the component model are emitted separately; anything else
// (e.g. /tikz/circuitikz/bipoles/length=1.12cm) must survive a round trip.
const SERIALIZED_OPTION = /^(?:scale|rotate|mirror|invert|xscale|yscale|xshift|yshift|fill|draw|text|text width|inner sep|line width|fill opacity|minimum width|minimum height|label|label distance|align|font|l|a|v|i)\b/;
export function extraOptions(component) {
  const variantOptions = new Set(component.variant?.().options || []);
  return [...new Set(component.options || [])]
    .filter(option => !variantOptions.has(option) && !SERIALIZED_OPTION.test(option));
}

// Label placement directions, mirroring CircuiTikZ-Designer's
// basicDirections (north/south/east/west + the four diagonals).
const LABEL_DIRECTIONS = {
  above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0],
  'above left': [-1, -1], 'above right': [1, -1],
  'below left': [-1, 1], 'below right': [1, 1],
  center: [0, 0],
};
const LABEL_ANGLES = {
  above: 90, 'above right': 45, right: 0, 'below right': 315,
  below: 270, 'below left': 225, left: 180, 'above left': 135,
};

export function labelDirection(position) {
  return LABEL_DIRECTIONS[position] || LABEL_DIRECTIONS.above;
}

// Render a label as math. The circuit editor canvas is SVG, so the MathML is
// placed in a foreignObject and scaled with the rest of the drawing. When
// MathLive is unavailable (Node tests), fall back to a plain text node.
function mathLabel(latex, { x, y, side = 'above', color = '#222' }) {
  const text = String(latex ?? '');
  const [dx, dy] = labelDirection(side);
  const mathml = typeof window !== 'undefined' && window.MathLive?.convertLatexToMathMl
    ? window.MathLive.convertLatexToMathMl(text)
    : null;
  if (mathml) {
    const width = 320, height = 44;
    const boxX = dx < 0 ? x - width : dx > 0 ? x : x - width / 2;
    const boxY = dy < 0 ? y - height : dy > 0 ? y : y - height / 2;
    const justify = dx < 0 ? 'flex-end' : dx > 0 ? 'flex-start' : 'center';
    const align = dy < 0 ? 'flex-end' : dy > 0 ? 'flex-start' : 'center';
    const object = svg('foreignObject', { x: boxX, y: boxY, width, height, overflow: 'visible' });
    const div = document.createElement('div');
    div.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    div.style.cssText = `display:flex;justify-content:${justify};align-items:${align};width:${width}px;height:${height}px;font-family:${LATIN_TEXT_FONT};font-size:11px;line-height:1.15;color:${color};overflow:visible;pointer-events:none;`;
    div.innerHTML = `<math xmlns="http://www.w3.org/1998/Math/MathML">${mathml}</math>`;
    const math = div.firstElementChild;
    if (math) {
      math.style.fontFamily = LATIN_MATH_FONT;
      // \text{...} should use the text font (Latin Modern Roman / FandolSong).
      for (const mtext of math.querySelectorAll('mtext')) mtext.style.fontFamily = LATIN_TEXT_FONT;
    }
    object.append(div);
    return object;
  }
  const element = svg('text', {
    x, y,
    'text-anchor': dx < 0 ? 'end' : dx > 0 ? 'start' : 'middle',
    'dominant-baseline': dy > 0 ? 'hanging' : dy < 0 ? 'auto' : 'middle',
    'font-size': 11, 'font-family': LATIN_TEXT_FONT, fill: color,
  });
  element.textContent = text;
  return element;
}

function svg(name, attrs = {}) {
  const element = document.createElementNS(SVGNS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) element.setAttribute(key, String(value));
  }
  return element;
}

function rotatePoint(x, y, degrees) {
  const r = degrees * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}

function optionWords(options) {
  return [...new Set((options || []).filter(Boolean))];
}

function variantOf(def, options) {
  return variantFor(def, options);
}

function variantStartEnd(variant) {
  const start = variant.pins.find(pin => pin.name === 'START') || variant.pins[0] || null;
  const end = variant.pins.find(pin => pin.name === 'END') || variant.pins[variant.pins.length - 1] || null;
  return { start, end };
}

function tikzColor(color) {
  if(!/^#[0-9a-f]{6}$/i.test(color))return color;
  const [r,g,b]=color.slice(1).match(/../g).map(x=>parseInt(x,16));
  return '{rgb,255:red,'+r+';green,'+g+';blue,'+b+'}';
}

// Canvas coordinates increase downwards, unlike TikZ.
function transformOptions(item) {
  const options=[];
  if(item.rotate)options.push('rotate='+(-item.rotate));
  const scale=item.scaleValue;
  if(item.mirror||item.flipY){
    if(item.mirror||scale!==1)options.push('xscale='+(item.mirror?-scale:scale));
    if(item.flipY||scale!==1)options.push('yscale='+(item.flipY?-scale:scale));
  }else if(scale!==1)options.push('scale='+scale);
  return options;
}

function paintOptions(item){
  const options=[];
  if(item.strokeColor)options.push('draw='+tikzColor(item.strokeColor));
  if(item.fillColor)options.push('fill='+tikzColor(item.fillColor));
  if(item.fillOpacity!=null)options.push('fill opacity='+item.fillOpacity);
  if(item.lineWidth!=null)options.push('line width='+item.lineWidth+'pt');
  return options;
}

export class Component {
  constructor(kind, x, y) {
    this.uid = nextId++;
    this.kind = kind;
    this.x = x;
    this.y = y;
    this.rotate = 0;
    this.selected = false;
    this.scaleValue = 1;
    this.flipY = false;
    this.strokeColor = null;
    this.fillColor = null;
    this.fillOpacity = null;
    this.lineWidth = null;
  }
  moveTo(x, y) { this.x = x; this.y = y; }
  moveBy(dx, dy) { this.moveTo(this.x + dx, this.y + dy); }
  rotateBy(d = 90) { this.rotate = (this.rotate + d) % 360; }
  terminals() { return []; }
  adjustPoints() { return []; }
  bbox() {
    return { x: this.x - 8, y: this.y - 8, w: 16, h: 16 };
  }
}

export class NodeSymbol extends Component {
  constructor(def, x, y) {
    super('node', x, y);
    this.def = def;
    this.options = [...(variantOf(def, []).options || [])];
    this.scale = { x: 1, y: 1 };
    this.mirror = false;
    this.label = '';
    this.value = '';
    this.labelPosition = 'above';
    this.labelDistance = null;
    this.labelColor = null;
  }
  variant() { return variantOf(this.def, this.options); }
  localToWorld(point) {
    const sx = (this.mirror ? -1 : 1) * this.scaleValue;
    const sy = (this.flipY ? -1 : 1) * this.scaleValue;
    const rotated = rotatePoint(point.x * sx, point.y * sy, this.rotate);
    return { x: this.x + rotated.x, y: this.y + rotated.y };
  }
  pinWorld(pin) {
    // The metadata pin coordinates are relative to the symbol midpoint; the
    // <use> is translated by -midpoint and then rotated around the anchor.
    const variant = this.variant();
    return this.localToWorld({ x: pin.x, y: pin.y });
  }
  terminals() {
    const variant = this.variant();
    const pins = variant.pins.length ? variant.pins : [{ name: 'center', x: 0, y: 0 }];
    return pins.map((pin, ti) => {
      const world = this.pinWorld(pin);
      return { dx: world.x - this.x, dy: world.y - this.y, name: pin.name, comp: this, ti };
    });
  }
  adjustPoints() { return []; }
  bbox() {
    const variant = this.variant();
    const [vx, vy, vw, vh] = variant.viewBox;
    const corners = [
      { x: vx - variant.mid[0], y: vy - variant.mid[1] },
      { x: vx + vw - variant.mid[0], y: vy - variant.mid[1] },
      { x: vx - variant.mid[0], y: vy + vh - variant.mid[1] },
      { x: vx + vw - variant.mid[0], y: vy + vh - variant.mid[1] },
    ].map(point => this.localToWorld(point));
    const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  toSvg() {
    const variant = this.variant();
    const g = svg('g', { 'data-uid': this.uid });
    g.setAttribute('transform', `translate(${this.x},${this.y})${this.rotate ? ` rotate(${this.rotate})` : ''}${this.mirror || this.flipY || this.scaleValue !== 1 ? ` scale(${this.mirror ? -this.scaleValue : this.scaleValue},${this.flipY ? -this.scaleValue : this.scaleValue})` : ''}`);
    const use = svg('use');
    use.setAttribute('href', '#' + (variant.id || this.def.id));
    use.setAttribute('transform', `translate(${-variant.mid[0]},${-variant.mid[1]})`);
    if (this.strokeColor) use.setAttribute('stroke', this.strokeColor);
    if (this.fillColor) use.setAttribute('fill', this.fillColor);
    if (this.fillOpacity != null) use.setAttribute('fill-opacity', String(this.fillOpacity));
    if (this.lineWidth) use.setAttribute('stroke-width', String(this.lineWidth));
    if (this.selected) use.setAttribute('color', 'var(--lineae-paper-ink)');
    g.append(use);
    if (this.selected) g.setAttribute('opacity', '0.88');
    if (this.label || this.value) {
      const [vx, vy, vw, vh] = variant.viewBox;
      const left = vx - variant.mid[0], right = vx + vw - variant.mid[0];
      const top = vy - variant.mid[1], bottom = vy + vh - variant.mid[1];
      const gap = 4 + cmToPx(this.labelDistance || 0);
      const position = this.labelPosition || 'above';
      const [dx, dy] = labelDirection(position);
      const x = (dx < 0 ? left : dx > 0 ? right : 0) + dx * gap;
      const y = (dy < 0 ? top : dy > 0 ? bottom : 0) + dy * gap;
      g.append(mathLabel(this.label || this.value, {
        x, y, side: position,
        color: this.labelColor || (this.selected ? 'var(--lineae-paper-ink)' : '#222'),
      }));
    }
    return g;
  }
  toTikZ(X, Y) {
    const words = optionWords([...this.def.tikz ? [this.def.tikz] : [], ...this.variant().options, ...extraOptions(this)]);
    if (this.label) {
      const angle = LABEL_ANGLES[this.labelPosition || 'above'] ?? 90;
      const custom = angle !== 90 || this.labelDistance != null || this.labelColor;
      if (!custom) {
        words.push(`label={$${this.label}$}`);
      } else {
        const options = [];
        if (this.labelDistance != null) options.push('label distance=' + roundCm(this.labelDistance) + 'cm');
        words.push(`label={${options.length ? '[' + options.join(', ') + ']' : ''}${angle}:${labelContent(this.label, this.labelColor)}}`);
      }
    }
    words.push(...transformOptions(this),...paintOptions(this));
    return `\\node[${words.join(', ')}] at (${X(this.x)},${Y(this.y)}) {};`;
  }
}


function isAmericanVoltage(def) {
  return def?.source === 'isVoltage' && /american.*voltage source|american controlled voltage source/i.test(def.tikz || '');
}

export class PathComponent extends Component {
  constructor(def, x, y) {
    super('path', x, y);
    this.def = def;
    this.options = [...(variantOf(def, []).options || [])];
    this.label = '';
    this.value = '';
    this.voltage = '';
    this.current = '';
    this.labelSide = false;
    this.labelDistance = null;
    this.labelColor = null;
    this.mirror = false;
    this.invert = false;
    const variant = this.variant();
    const { start, end } = variantStartEnd(variant);
    const distance = Math.hypot((end?.x || 0) - (start?.x || 0), (end?.y || 0) - (start?.y || 0)) || def.pinDist || 1;
    this.end = { x: x + distance, y };
    this.start = { x, y };
  }
  variant() { return variantOf(this.def, this.options); }
  get length() { return Math.hypot(this.end.x - this.start.x, this.end.y - this.start.y); }
  get angle() {
    return Math.atan2(this.start.y - this.end.y, this.end.x - this.start.x) * 180 / Math.PI;
  }
  get midpoint() { return { x: (this.start.x + this.end.x) / 2, y: (this.start.y + this.end.y) / 2 }; }
  localToWorld(point) {
    const x = (this.mirror ? -point.x : point.x) * this.scaleValue;
    const y = (this.flipY ? -point.y : point.y) * this.scaleValue;
    const rotated = rotatePoint(x, y, -this.angle);
    const mid = this.midpoint;
    return { x: mid.x + rotated.x, y: mid.y + rotated.y };
  }
  pinWorld(pin) {
    const variant = this.variant();
    return this.localToWorld({ x: pin.x, y: pin.y });
  }
  terminals() {
    const variant = this.variant();
    const { start, end } = variantStartEnd(variant);
    const points = [
      { dx: 0, dy: 0, name: start?.name || 'START', comp: this, ti: 0 },
      { dx: this.end.x - this.start.x, dy: this.end.y - this.start.y, name: end?.name || 'END', comp: this, ti: 1 },
    ];
    variant.pins.forEach((pin, index) => {
      if (pin === start || pin === end) return;
      const world = this.pinWorld(pin);
      points.push({ dx: world.x - this.start.x, dy: world.y - this.start.y, name: pin.name, comp: this, ti: index + 2 });
    });
    if (isAmericanVoltage(this.def) && !variant.pins.some(pin => pin.name === '+' || pin.name === '-')) {
      for (const [name, y] of [['+', -8], ['-', 8]]) {
        const world = this.localToWorld({ x: 0, y });
        points.push({ dx: world.x - this.start.x, dy: world.y - this.start.y, name, comp: this, ti: points.length });
      }
    }
    return points;
  }
  adjustPoints() {
    return [
      { key: 'start', x: this.start.x, y: this.start.y },
      { key: 'end', x: this.end.x, y: this.end.y },
    ];
  }
  moveTo(x, y) {
    const dx = x - this.start.x, dy = y - this.start.y;
    this.start = { x, y };
    this.end = { x: this.end.x + dx, y: this.end.y + dy };
    this.x = x; this.y = y;
  }
  moveBy(dx, dy) { this.moveTo(this.start.x + dx, this.start.y + dy); }
  rotateBy(degrees) {
    const mid = this.midpoint;
    const rotate = point => {
      const p = rotatePoint(point.x - mid.x, point.y - mid.y, degrees);
      return { x: mid.x + p.x, y: mid.y + p.y };
    };
    this.start = rotate(this.start); this.end = rotate(this.end);
    this.x = this.start.x; this.y = this.start.y;
  }
  setStartFrom(point) { this.start = { x: point.x, y: point.y }; this.x = point.x; this.y = point.y; }
  setEndFrom(point) { this.end = { x: point.x, y: point.y }; }
  setLengthFrom(point) { this.setEndFrom(point); }
  bbox() {
    const variant = this.variant();
    const mid = this.midpoint;
    const [vx, vy, vw, vh] = variant.viewBox;
    const corners = [
      { x: vx - variant.mid[0], y: vy - variant.mid[1] },
      { x: vx + vw - variant.mid[0], y: vy - variant.mid[1] },
      { x: vx - variant.mid[0], y: vy + vh - variant.mid[1] },
      { x: vx + vw - variant.mid[0], y: vy + vh - variant.mid[1] },
    ].map(point => this.localToWorld(point));
    corners.push(this.start, this.end);
    const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  symbolPoint(pin) {
    const variant = this.variant();
    return this.localToWorld({ x: pin.x, y: pin.y });
  }
  labelPoint() {
    const variant = this.variant();
    const gap = 6 + cmToPx(this.labelDistance || 0);
    const top = variant.viewBox[1] - variant.mid[1];
    const bottom = variant.viewBox[1] + variant.viewBox[3] - variant.mid[1];
    return this.localToWorld({ x: 0, y: this.labelSide ? bottom + gap : top - gap });
  }
  toSvg() {
    const variant = this.variant();
    const g = svg('g', { 'data-uid': this.uid });
    const mid = this.midpoint;
    const transform = `translate(${mid.x},${mid.y})${this.angle ? ` rotate(${-this.angle})` : ''}${this.mirror || this.flipY || this.scaleValue !== 1 ? ` scale(${this.mirror ? -this.scaleValue : this.scaleValue},${this.flipY ? -this.scaleValue : this.scaleValue})` : ''}`;
    const symbol = svg('g', { transform });
    const use = svg('use');
    use.setAttribute('href', '#' + (variant.id || this.def.id));
    use.setAttribute('transform', `translate(${-variant.mid[0]},${-variant.mid[1]})`);
    if (this.strokeColor) use.setAttribute('stroke', this.strokeColor);
    if (this.fillColor) use.setAttribute('fill', this.fillColor);
    if (this.fillOpacity != null) use.setAttribute('fill-opacity', String(this.fillOpacity));
    if (this.lineWidth) use.setAttribute('stroke-width', String(this.lineWidth));
    if (this.selected) use.setAttribute('color', 'var(--lineae-paper-ink)');
    const hasArtwork = variant.id && document.getElementById(variant.id);
    if (hasArtwork) symbol.append(use);
    g.append(symbol);
    const { start, end } = variantStartEnd(variant);
    const stroke = this.selected ? 'var(--lineae-paper-ink)' : '#222';
    if (this.label || this.value) {
      const point = this.labelPoint();
      g.append(mathLabel(this.label || this.value, {
        x: point.x, y: point.y, side: this.labelSide ? 'below' : 'above',
        color: this.labelColor || (this.selected ? 'var(--lineae-paper-ink)' : '#222'),
      }));
    }
    if (start && end) {
      const a = this.symbolPoint(start), b = this.symbolPoint(end);
      const startLine = this.mirror ? b : a;
      const endLine = this.mirror ? a : b;
      for (const [from, to] of [[this.start, startLine], [this.end, endLine]]) {
        const line = svg('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, stroke, 'stroke-width': 1 });
        g.insertBefore(line, symbol);
      }
    }
    return g;
  }
  optionsText() {
    // Keep the authored length until Scale changes, then emit a single local length.
    // This avoids TikZ's coordinate scale in to[...], which also moves the endpoints.
    const changedScale = this.scaleValue !== (this.importedScaleValue ?? 1);
    const extras = extraOptions(this).filter(option => !changedScale || !BIPOLE_LENGTH_OPTION.test(option));
    const words = [...this.variant().options, ...extras];
    if (this.label) {
      const inner = labelContent(this.label, this.labelColor);
      if (this.labelSide) words.push(`l_={${inner}}`);
      else if (this.labelDistance != null || this.labelColor) words.push(`l={${inner}}`);
      else words.push(`l=${inner}`);
      if (this.labelDistance != null) words.push(`label distance=${roundCm(this.labelDistance)}cm`);
    }
    if (this.value) words.push(`v=$${this.value}$`);
    if (this.mirror) words.push('mirror');
    if (this.invert) words.push('invert');
    if (changedScale) words.push(bipoleScaleOption(this.scaleValue));
    words.push(...paintOptions(this));
    if (this.voltage) words.push(`v={$${this.voltage}$}`);
    if (this.current) words.push(`i={$${this.current}$}`);
    if (this.poleStart || this.poleEnd) words.push(`${this.poleStart || ''}-${this.poleEnd || ''}`);
    return words.length ? ', ' + words.join(', ') : '';
  }
  toTikZ(X, Y) {
    return `\\draw (${X(this.start.x)},${Y(this.start.y)}) to[${this.def.tikz || 'short'}${this.optionsText()}] (${X(this.end.x)},${Y(this.end.y)});`;
  }
}

export class OpenComponent extends Component {
  constructor(def, x, y) {
    super('open', x, y);
    this.def = def;
    this.gap = def.gap || 30;
    this.label = '';
    this.value = '';
    this.labelSide = false;
    this.labelDistance = null;
    this.labelColor = null;
    this.mirror = false;
    this.start = { x, y };
    this.end = { x: x + this.gap, y };
  }
  terminals() {
    return [
      { dx: 0, dy: 0, name: 'START', comp: this, ti: 0 },
      { dx: this.gap, dy: 0, name: 'END', comp: this, ti: 1 },
    ];
  }
  adjustPoints() {
    return [
      { key: 'start', x: this.start.x, y: this.start.y },
      { key: 'end', x: this.end.x, y: this.end.y },
    ];
  }
  rotateBy(degrees) {
    const mid = this.midpoint;
    const rotate = point => {
      const p = rotatePoint(point.x - mid.x, point.y - mid.y, degrees);
      return { x: mid.x + p.x, y: mid.y + p.y };
    };
    this.start = rotate(this.start); this.end = rotate(this.end);
    this.x = this.start.x; this.y = this.start.y;
  }
  setStartFrom(point) { this.start = { x: point.x, y: point.y }; this.x = point.x; this.y = point.y; }
  setEndFrom(point) { this.end = { x: point.x, y: point.y }; this.gap = Math.hypot(point.x - this.start.x, point.y - this.start.y); }
  setGapFrom(point) { this.setEndFrom(point); }
  setLengthFrom(point) { this.setEndFrom(point); }
  moveTo(x, y) {
    const dx = x - this.start.x, dy = y - this.start.y;
    this.start = { x, y };
    this.end = { x: this.end.x + dx, y: this.end.y + dy };
    this.x = x; this.y = y;
  }
  moveBy(dx, dy) { this.moveTo(this.start.x + dx, this.start.y + dy); }
  toSvg() {
    const g = svg('g', { 'data-uid': this.uid });
    const stroke = this.selected ? 'var(--lineae-paper-ink)' : '#222';
    const line = (x1, x2) => svg('line', { x1, y1: this.start.y, x2, y2: this.start.y, stroke, 'stroke-width': 1 });
    g.append(line(this.start.x - 4, this.start.x), line(this.end.x, this.end.x + 4));
    for (const x of [this.start.x, this.end.x]) {
      g.append(svg('circle', { cx: x, cy: this.start.y, r: 4, fill: 'none', stroke, 'stroke-width': 1 }));
    }
    if (this.label || this.value) {
      const gap = 10 + cmToPx(this.labelDistance || 0);
      g.append(mathLabel(this.label || this.value, {
        x: (this.start.x + this.end.x) / 2,
        y: this.start.y + (this.labelSide ? gap : -gap),
        side: this.labelSide ? 'below' : 'above',
        color: this.labelColor || (this.selected ? 'var(--lineae-paper-ink)' : '#222'),
      }));
    }
    return g;
  }
  toTikZ(X, Y) {
    const options = [];
    if (this.label) {
      const inner = labelContent(this.label, this.labelColor);
      if (this.labelSide) options.push(`l_={${inner}}`);
      else if (this.labelDistance != null || this.labelColor) options.push(`l={${inner}}`);
      else options.push(`l=${inner}`);
      if (this.labelDistance != null) options.push(`label distance=${roundCm(this.labelDistance)}cm`);
    }
    if (this.value) options.push(`v=$${this.value}$`);
    return `\\draw (${X(this.start.x)},${Y(this.start.y)}) to[${this.def.tikz || 'open'}${options.length ? ', ' + options.join(', ') : ''}] (${X(this.end.x)},${Y(this.end.y)});`;
  }
}

export class RectComponent extends Component {
  constructor(def, x, y) {
    super('rect', x, y);
    this.def = def;
    this.w = def.w;
    this.h = def.h;
    this.label = '';
    this.round = !!def.round;
    this.shape = def.shape || '';
    this.fontSize = 12;
    this.align = 'center';
    this.justify = 'center';
    this.innerSep = 5;
    this.useHyphenation = false;
    this.showPlaceholder = false;
    this.textColor = null;
  }
  terminals() { return []; }
  corners(){
    const sx=(this.mirror?-1:1)*this.scaleValue,sy=(this.flipY?-1:1)*this.scaleValue;
    return [['nw',-1,-1],['ne',1,-1],['se',1,1],['sw',-1,1]].map(([key,x,y])=>{
      const p=rotatePoint(x*this.w*sx/2,y*this.h*sy/2,this.rotate);
      return {key,x:this.x+p.x,y:this.y+p.y};
    });
  }
  adjustPoints(){return this.corners();}
  setAdjustPoint(key,point){
    const corners=this.corners(),index=corners.findIndex(p=>p.key===key);
    if(index<0)return;
    const opposite=corners[(index+2)%4];
    const delta=rotatePoint(point.x-opposite.x,point.y-opposite.y,-this.rotate);
    const scale=this.scaleValue;
    this.w=Math.max(16,Math.abs(delta.x)/scale);
    this.h=Math.max(12,Math.abs(delta.y)/scale);
    const center=rotatePoint((Math.sign(delta.x)||(key.endsWith('w')?-1:1))*this.w*scale/2,
      (Math.sign(delta.y)||(key.startsWith('n')?-1:1))*this.h*scale/2,this.rotate);
    this.x=opposite.x+center.x;
    this.y=opposite.y+center.y;
  }
  setLengthFrom(point) {
    this.w = Math.max(16, 2 * Math.abs(point.x - this.x));
    this.h = Math.max(12, 2 * Math.abs(point.y - this.y));
  }
  bodyShape() {
    const { w, h } = this;
    if (this.shape === 'trapezoid') return `M${-w / 2},${-h / 2} L${w / 2},${-h / 2} L${w / 4},${h / 2} L${-w / 4},${h / 2} Z`;
    if (this.shape === 'arrow') return `M${-w / 2},${-h / 2} L${w / 4},${-h / 2} L${w / 4},${-h / 2 - 4} L${w / 2},0 L${w / 4},${h / 2 + 4} L${w / 4},${h / 2} L${-w / 2},${h / 2} Z`;
    if (this.shape === 'step') return `M${-w / 2},${-h / 2} L${w / 4},${-h / 2} L${w / 4},0 L${w / 2},0 L${w / 2},${h / 2} L${-w / 2},${h / 2} Z`;
    return null;
  }
  toSvg() {
    const g = svg('g', { 'data-uid': this.uid, transform: `translate(${this.x},${this.y})${this.rotate ? ` rotate(${this.rotate})` : ''} scale(${this.mirror?-this.scaleValue:this.scaleValue},${this.flipY?-this.scaleValue:this.scaleValue})` });
    const path = this.bodyShape();
    const style = { fill: this.fillColor || 'none', 'fill-opacity': this.fillOpacity ?? 1, stroke: this.strokeColor || (this.selected ? 'var(--lineae-paper-ink)' : '#222'), 'stroke-width': this.lineWidth ?? 2 };
    let element;
    if (path) element = svg('path', { d: path, ...style });
    else if (this.round) element = svg('ellipse', { rx: this.w / 2, ry: this.h / 2, ...style });
    else element = svg('rect', { x: -this.w / 2, y: -this.h / 2, width: this.w, height: this.h, ...style });
    g.append(element);
    if (this.label || this.showPlaceholder) {
      const anchor = this.align === 'left' ? 'start' : this.align === 'right' ? 'end' : 'middle';
      const baseline = this.justify === 'top' ? 'hanging' : this.justify === 'bottom' ? 'text-after-edge' : 'middle';
      const x = this.align === 'left' ? -this.w / 2 + this.innerSep : this.align === 'right' ? this.w / 2 - this.innerSep : 0;
      const y = this.justify === 'top' ? -this.h / 2 + this.innerSep : this.justify === 'bottom' ? this.h / 2 - this.innerSep : 0;
      g.append(svg('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': baseline, 'font-size': this.fontSize, 'font-family': LATIN_TEXT_FONT, fill: this.textColor || '#222' }));
      g.lastChild.textContent = this.label || 'Text';
      if (this.showPlaceholder && !this.label) g.lastChild.setAttribute('fill', 'var(--lineae-paper-guide)');
    }
    return g;
  }
  bbox() {
    const corners=this.corners(),xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
    const x=Math.min(...xs),y=Math.min(...ys);
    return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
  }
  toTikZ(X, Y) {
    const cm = value => (value / 37.7952755906).toFixed(3);
    const options = [];
    options.push(...transformOptions(this));
    options.push(`align=${this.align}`);
    options.push(`font=\\fontsize{${this.fontSize}}{${(this.fontSize * 1.2).toFixed(1)}}\\selectfont`);
    options.push(`inner sep=${this.innerSep}pt`);
    if(this.textColor)options.push('text='+tikzColor(this.textColor));
    options.push(...paintOptions(this));
    if (this.useHyphenation) options.push('text width=' + cm(this.w) + 'cm');
    return `\\node[draw, ${this.def.tikz}, minimum width=${cm(this.w)}cm, minimum height=${cm(this.h)}cm${options.length ? ', ' + options.join(', ') : ''}] at (${X(this.x)},${Y(this.y)}) {${this.label ? this.label : ''}};`;
  }
}

export class TextItem extends Component {
  constructor(text, size, x, y) { super('text', x, y); this.text = text; this.size = size || 12; this.align = 'center'; }
  toSvg() {
    const t = svg('text', { x: this.x, y: this.y, 'text-anchor': this.align === 'left' ? 'start' : this.align === 'right' ? 'end' : 'middle', 'font-size': `${this.size}pt`, 'font-family': LATIN_TEXT_FONT, transform:`rotate(${this.rotate} ${this.x} ${this.y})`, fill: this.textColor || this.strokeColor || (this.selected ? 'var(--lineae-paper-ink)' : '#111'), 'data-uid': this.uid });
    t.textContent = this.text;
    return t;
  }
  bbox() {
    const px=this.size*96/72,w=Math.max(12,[...this.text].length*px*.55),h=px*1.3;
    const left=this.align==='left'?0:this.align==='right'?-w:-w/2;
    const points=[left,left+w].flatMap(x=>[-px,h-px].map(y=>rotatePoint(x,y,this.rotate)));
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const x=Math.min(...xs),y=Math.min(...ys);
    return {x:this.x+x,y:this.y+y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
  }
  toTikZ(X,Y) {
    const anchor=this.align==='left'?'base west':this.align==='right'?'base east':'base';
    const opts=['anchor='+anchor,'inner sep=0pt',...transformOptions(this)];
    if(this.textColor||this.strokeColor)opts.push('text='+tikzColor(this.textColor||this.strokeColor));
    opts.push('font=\\fontsize{'+this.size+'}{'+(this.size*1.2).toFixed(1)+'}\\selectfont');
    return '\\node['+opts.join(', ')+'] at ('+X(this.x)+','+Y(this.y)+') {$'+this.text+'$};';
  }
}

export class GroupComponent extends Component {
  constructor(items) {
    super('group', 0, 0);
    this.items = items || [];
    this.kind = 'group';
    this.label = 'Group';
    this.updatePosition();
  }
  updatePosition() {
    const box = this.bbox();
    this.x = box ? box.x + box.w / 2 : 0;
    this.y = box ? box.y + box.h / 2 : 0;
  }
  bbox() {
    const boxes = this.items.map(item => item.bbox?.()).filter(Boolean);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map(box => box.x));
    const y = Math.min(...boxes.map(box => box.y));
    const right = Math.max(...boxes.map(box => box.x + box.w));
    const bottom = Math.max(...boxes.map(box => box.y + box.h));
    return { x, y, w: right - x, h: bottom - y };
  }
  terminals() { return []; }
  adjustPoints() { return []; }
  moveTo(x, y) {
    const dx = x - this.x, dy = y - this.y;
    for (const item of this.items) item.moveBy?.(dx, dy);
    this.x = x; this.y = y;
  }
  moveBy(dx, dy) { this.moveTo(this.x + dx, this.y + dy); }
  rotateBy(degrees) {
    const cx = this.x, cy = this.y;
    for (const item of this.items) {
      const point = rotatePoint(item.x - cx, item.y - cy, degrees);
      item.moveTo?.(cx + point.x, cy + point.y);
      item.rotateBy?.(degrees);
    }
    this.updatePosition();
  }
  toSvg() {
    const g = svg('g', { 'data-uid': this.uid });
    for (const item of this.items) g.append(item.toSvg());
    return g;
  }
  toTikZ(X, Y) {
    return this.items.map(item => item.toTikZ(X, Y)).join('\n');
  }
}

export class Wire extends Component {
  constructor(pts) {
    super('wire', pts[0].x, pts[0].y);
    this.pts = pts;
    this.endA = null;
    this.endB = null;
    this.arrowStart = null;
    this.arrowEnd = null;
  }
  moveTo(x,y) { this.moveBy(x-this.x,y-this.y); }
  rotateBy(degrees=90) {
    this.pts=this.pts.map(point=>{
      const p=rotatePoint(point.x-this.x,point.y-this.y,degrees);
      return {x:this.x+p.x,y:this.y+p.y};
    });
    this.endB=null;
  }
  moveBy(dx, dy) { this.pts = this.pts.map(p => ({ x: p.x + dx, y: p.y + dy })); this.x = this.pts[0].x; this.y = this.pts[0].y; }
  adjustPoints() { return this.pts.map((point, index) => ({ key: 'vertex-' + index, x: point.x, y: point.y })); }
  setAdjustPoint(key, point) { const index = Number(String(key).replace('vertex-', '')); if (Number.isInteger(index) && this.pts[index]) { if(index===0)this.endA=null; if(index===this.pts.length-1)this.endB=null; this.pts[index] = { x: point.x, y: point.y }; this.x = this.pts[0].x; this.y = this.pts[0].y; } }
  setEnds(a, b) { this.endA = a; this.endB = b; }
  bbox() {
    const xs = this.pts.map(p => p.x), ys = this.pts.map(p => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  toSvg() {
    const pl = svg('polyline', {
      points: this.pts.map(p => `${p.x},${p.y}`).join(' '),
      fill: this.fillColor || 'none',
      'fill-opacity': this.fillOpacity ?? 1,
      stroke: this.strokeColor || (this.selected ? 'var(--lineae-paper-ink)' : '#222'),
      'stroke-width': this.lineWidth ?? 1,
      'stroke-linejoin': 'round',
      'data-uid': this.uid,
    });
    return pl;
  }
  toTikZ(X, Y, nameA, nameB) {
    const segments = [];
    const n = this.pts.length;
    for (let i = 0; i < n - 1; i++) {
      const pa = i === 0 && nameA ? `(${nameA})` : `(${X(this.pts[i].x)},${Y(this.pts[i].y)})`;
      const pb = i === n - 2 && nameB ? `(${nameB})` : `(${X(this.pts[i + 1].x)},${Y(this.pts[i + 1].y)})`;
      if(!i)segments.push(pa);
      // A plain connection also has to work in a TikZ-only document.
      segments.push('-- '+pb);
    }
    const tips = { stealth: 'stealth', stealthR: 'stealth reversed', latex: 'latex', latexR: 'latex reversed', to: 'to', toR: 'to reversed', line: '|' };
    const arrowOptions = [];
    if (this.arrowStart) arrowOptions.push((tips[this.arrowStart] || this.arrowStart) + '-');
    if (this.arrowEnd) {
      if (!arrowOptions.length) arrowOptions.push('-');
      arrowOptions.push(tips[this.arrowEnd] || this.arrowEnd);
    }
    const opts=paintOptions(this);
    if(arrowOptions.length)opts.push(arrowOptions.join(''));
    return `\\draw${opts.length ? `[${opts.join(', ')}]` : ''} ${segments.join(' ')};`;
  }
}
