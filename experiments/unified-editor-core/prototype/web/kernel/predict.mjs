// Local line-wrap prediction: reflows a paragraph's current text using
// glyph advances learned from its last known geometry, so the caret rides
// on fresh rows immediately after every edit instead of the stale stops of
// the pre-edit layout. Prediction is only draft ink — the engine's warm
// and authoritative frames replace it, and it is never painted as
// confirmed content.
//
// Fidelity comes from the authoritative rows themselves:
//  - per-(slot,font) advances from the hmtx table of every seen glyph;
//  - inter-glyph x-gaps learned per adjacent slot pair (kerns, inter-script
//    glue) — the engine bakes them into consecutive glyph positions;
//  - the first row's indent;
//  - wrap width = the engine's hsize (row.w), with TeX-like breaks at
//    spaces only: a word longer than the line is left overfull, spaces
//    swallowed by a line break produce no caret stop, like TeX.
import { ParagraphGeometry, Row } from './geometry.mjs';

// Text -> display-list slots. Mirrors the slot->text LIGATURES map of the
// geometry module in reverse, longest expansion first.
const SLOT_EXPANSIONS = [
  ['---', 0x2014], ['--', 0x2013], ['``', 0x201C], ["''", 0x201D],
  ['ffi', 0xFB03], ['ffl', 0xFB04], ['ff', 0xFB00], ['fi', 0xFB01], ['fl', 0xFB02],
  ['`', 0x2018], ["'", 0x2019],
];

export function splitToSlots(text) {
  const slots = [];
  let i = 0;
  while (i < text.length) {
    let matched = false;
    for (const [seq, slot] of SLOT_EXPANSIONS) {
      if (text.startsWith(seq, i)) {
        slots.push({ slot, len: seq.length });
        i += seq.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const cp = String.fromCodePoint(text.codePointAt(i));
      slots.push({ slot: text.codePointAt(i), len: cp.length });
      i += cp.length;
    }
  }
  return slots;
}

const SPACE = 0x20;

// Build predicted rows for `text` (the paragraph's post-edit text) from
// a metric source geometry (the paragraph's pre-edit geometry, or the
// nearest neighbor's when the paragraph had none). `measure(slot, fontId)`
// returns a px advance for a slot the source rows have never seen (new
// characters); it must not throw. `startY` overrides the first baseline
// (for paragraphs predicted from a neighbor's metrics). Returns a
// ParagraphGeometry with frame 'predicted', or null when the metric source
// carries no usable rows.
export function predictGeometry(parId, text, prevGeom, measure, startY) {
  if (!prevGeom || !prevGeom.rows.length) return null;
  const table = new Map(); // 'slot|fontId' -> px advance
  const pairs = new Map(); // 'prevSlot|slot' -> px gap (kern/glue) between them
  let fontId = null;
  let sum = 0;
  let n = 0;
  for (const row of prevGeom.rows) {
    let prev = null;
    for (const g of row.glyphs) {
      table.set(`${g.slot}|${g.fontId}`, g.advance);
      if (fontId == null) fontId = g.fontId;
      sum += g.advance;
      n++;
      if (prev) pairs.set(`${prev.slot}|${g.slot}`, g.x - (prev.x + prev.advance));
      prev = g;
    }
  }
  const meanAdv = n ? sum / n : 10;
  // Engine rows report the hsize (their full line box) as w; predicted rows
  // report content width. Keep the engine-derived wrap width stable across
  // prediction chains so the wrap point cannot collapse.
  const wrapWidth = prevGeom.wrapWidth ?? Math.max(...prevGeom.rows.map(r => r.w));
  const indent = prevGeom.rows[0].glyphs[0]?.x ?? 0;
  const slots = splitToSlots(text);
  const glyphs = slots.map(({ slot, len }) => {
    let advance = table.get(`${slot}|${fontId}`);
    if (advance == null) {
      try {
        advance = measure(slot, fontId);
      } catch {
        advance = null;
      }
      if (advance == null || !(advance > 0)) advance = meanAdv;
    }
    return { slot, fontId, advance, len };
  });

  const row0 = prevGeom.rows[0];
  const h = row0.h;
  const d = row0.d;
  // Baseline-to-baseline gap: learned from an already-wrapped geometry
  // (documents can set any \baselineskip), else the font line box. The
  // first-ever wrap uses the estimate and is corrected by the warm frame.
  const lineGap = prevGeom.lineGap
    ?? (prevGeom.rows.length >= 2 ? prevGeom.rows[1].y - prevGeom.rows[0].y : h + d);

  const rows = [];
  let li = 0;
  let y = startY ?? row0.y;
  let x = indent;
  let cur = [];
  let off = 0;
  let i = 0;
  while (i < glyphs.length) {
    const g = glyphs[i];
    if (g.slot === SPACE) {
      let j = i + 1;
      let wordW = 0;
      while (j < glyphs.length && glyphs[j].slot !== SPACE) {
        wordW += glyphs[j].advance;
        j++;
      }
      if (cur.length && x + g.advance + wordW > wrapWidth) {
        // Break before the next word; TeX swallows the line-break space.
        rows.push(makeRow(parId, li++, cur, y, h, d));
        y += lineGap;
        x = 0;
        cur = [];
        off += g.len;
        i++;
        continue;
      }
    }
    // A word longer than the whole line has no breakpoint: it stays on the
    // row and runs overfull, exactly as TeX leaves it.
    const prev = cur[cur.length - 1];
    const extra = prev ? (pairs.get(`${prev.slot}|${g.slot}`) ?? 0) : 0;
    cur.push({ ...g, x: x + extra, start: off });
    off += g.len;
    x += extra + g.advance;
    i++;
  }
  // Trailing whitespace produces no glyph in TeX; drop it so the paragraph
  // end stop matches the engine's.
  while (cur.length && cur[cur.length - 1].slot === SPACE) cur.pop();
  if (cur.length || rows.length === 0) {
    rows.push(makeRow(parId, li, cur, y, h, d));
  }

  const geom = new ParagraphGeometry(parId, text);
  geom.x = prevGeom.x;
  geom.frame = 'predicted';
  geom.revision = prevGeom.revision;
  geom.wrapWidth = wrapWidth;
  geom.lineGap = lineGap;
  geom.adoptRows(rows);
  return geom;
}

function makeRow(parId, lineIndex, glyphs, y, h, d) {
  const row = new Row(parId, lineIndex);
  row.glyphs = glyphs;
  row.y = y;
  row.h = h;
  row.d = d;
  row.x = 0;
  const last = glyphs[glyphs.length - 1];
  row.w = last ? last.x + last.advance : 0;
  row.buildCaretStops();
  return row;
}
