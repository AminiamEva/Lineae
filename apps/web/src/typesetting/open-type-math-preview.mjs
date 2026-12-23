import {parse} from 'opentype.js';

const fontFamily = 'Latin Modern Math';
const fontPath = 'assets/fonts/latin-modern-math/latinmodern-math.otf';
const loadedFonts = new WeakMap();

function coverageIndex(view, offset, glyph) {
  if (!offset) return -1;
  const format = view.getUint16(offset);
  const count = view.getUint16(offset + 2);
  for (let i = 0; i < count; i++) {
    if (format === 1 && view.getUint16(offset + 4 + 2 * i) === glyph) return i;
    if (format === 2) {
      const range = offset + 4 + 6 * i;
      const start = view.getUint16(range);
      if (start <= glyph && glyph <= view.getUint16(range + 2))
        return view.getUint16(range + 4) + glyph - start;
    }
  }
  return -1;
}

// Use the packaged face's outlines and OpenType MATH records for fixed
// glyphs and existing vertical variants. MathLive still lays out the box
// tree, including all placeholders and selection anchors.
export function openTypeMathPreview(bytes) {
  const view = new DataView(bytes);
  let math = 0;
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + 16 * i;
    if (view.getUint32(record) === 0x4d415448) {
      math = view.getUint32(record + 8);
      break;
    }
  }
  if (!math) return null;
  const relative = (base, offset) => view.getUint16(base + offset)
    ? base + view.getUint16(base + offset) : 0;
  const constants = relative(math, 4);
  if (!constants) return null;
  const info = relative(math, 6);
  const italics = info && relative(info, 0);
  const italicCoverage = italics && relative(italics, 0);
  const variants = relative(math, 8);
  const vertCoverage = variants && relative(variants, 2);
  const font = parse(bytes);
  const scriptGlyphs = new Map(font.substitution.getAlternates('ssty', 'math')
    .map(({sub, by}) => [sub, by]));
  const unit = font.unitsPerEm;
  const mathValue = index => view.getInt16(constants + 8 + 4 * index) / unit;
  const metrics = new Map();
  function getGlyph(index) {
    if (!metrics.has(index)) {
      const glyph = font.glyphs.get(index);
      const bounds = glyph.getBoundingBox();
      const covered = coverageIndex(view, italicCoverage, index);
      const width = glyph.advanceWidth / unit;
      const height = bounds.y2 / unit;
      const depth = -bounds.y1 / unit;
      const italic = covered < 0 ? 0 : view.getInt16(italics + 4 + 4 * covered) / unit;
      const text = Number.isInteger(glyph.unicode) ? String.fromCodePoint(glyph.unicode) : null;
      const path = text === null ? glyph.getPath(0, 0, 1).toPathData(5) : null;
      metrics.set(index, {text, width, height, depth, italic, path});
    }
    return metrics.get(index);
  }
  return {
    family: fontFamily,
    scriptScale: view.getUint16(constants) / 100,
    scriptscriptScale: view.getUint16(constants + 2) / 100,
    displayOperatorHeight: view.getUint16(constants + 6) / unit,
    axisHeight: mathValue(1),
    subscriptShift: mathValue(4),
    subscriptTop: mathValue(5),
    subscriptDrop: mathValue(6),
    superscriptShift: mathValue(7),
    crampedSuperscriptShift: mathValue(8),
    superscriptBottom: mathValue(9),
    superscriptDrop: mathValue(10),
    scriptGap: mathValue(11),
    combinedSuperscriptBottom: mathValue(12),
    scriptSpace: mathValue(13),
    glyph(symbol, script = 0) {
      const index = font.charToGlyphIndex(symbol);
      return index ? getGlyph(scriptGlyphs.get(index)?.[script - 1] ?? index) : null;
    },
    verticalGlyph(symbol, height) {
      const glyph = font.charToGlyphIndex(symbol);
      const covered = coverageIndex(view, vertCoverage, glyph);
      if (covered < 0) return null;
      const construction = relative(variants, 10 + 2 * covered);
      if (!construction) return null;
      const count = view.getUint16(construction + 2);
      for (let i = 0; i < count; i++) {
        const variant = construction + 4 + 4 * i;
        if (view.getUint16(variant + 2) / unit >= height) return getGlyph(view.getUint16(variant));
      }
      return null;
    },
  };
}

export function loadLatinModernMath(document) {
  let pending = loadedFonts.get(document);
  if (!pending) {
    pending = Promise.all([
      document.fonts.load('1em "Latin Modern Math"'),
      fetch(new URL(fontPath, document.baseURI)).then(response => response.ok ? response.arrayBuffer() : null),
    ]).then(([faces, bytes]) => faces.length && bytes ? openTypeMathPreview(bytes) : null).catch(() => null);
    loadedFonts.set(document, pending);
  }
  return pending;
}
