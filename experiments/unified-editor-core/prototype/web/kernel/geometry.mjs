// Single geometry authority: converts rtex display lists (sp units) into
// pixel row models with exact glyph boxes, source-character mapping, and
// caret stops. No second shaping system exists; every caret, hit and paint
// derives from these rows.
export const SP_PER_PX = 65536 * 72 / 96; // 49152 sp per CSS px (0.75 pt)
export const sp2px = sp => sp / SP_PER_PX;
export const px2sp = px => px * SP_PER_PX;

const LIGATURES = {
  0xFB00: 'ff', 0xFB01: 'fi', 0xFB02: 'fl', 0xFB03: 'ffi', 0xFB04: 'ffl',
  0x2013: '--', 0x2014: '---', 0x2018: '`', 0x2019: "'", 0x201C: '``',
  0x201D: "''",
};

// Map a paragraph's source text to its display-list glyphs, producing
// per-glyph source offsets. Spaces swallowed by line breaks/collapsing are
// skipped; ligature glyphs consume their multi-char expansion.
export function mapGlyphsToSource(sourceText, glyphSlots) {
  const map = [];
  let si = 0;
  for (const slot of glyphSlots) {
    const expansion = LIGATURES[slot] ?? String.fromCodePoint(slot);
    let s2 = si;
    while (s2 < sourceText.length && sourceText[s2] === ' ' && !sourceText.startsWith(expansion, s2)) s2++;
    if (sourceText.startsWith(expansion, s2)) {
      map.push({ start: s2, len: expansion.length });
      si = s2 + expansion.length;
    } else {
      map.push({ start: s2, len: 0 });
    }
  }
  return map;
}

// Row model for one visual line of a paragraph, in page-pixel coordinates.
export class Row {
  constructor(parId, lineIndex) {
    this.parId = parId;
    this.lineIndex = lineIndex;
    this.glyphs = []; // {slot, x, y, advance, fontId, start, len}
    this.x = 0; this.y = 0; this.w = 0; this.h = 0; this.d = 0;
    this.caretStops = []; // per source-char boundary, in paragraph-char space
  }

  addGlyph(item, fontId, mapEntry) {
    const [, , slot, , x, y, advance] = item;
    this.glyphs.push({
      slot, fontId,
      x: sp2px(x), y: sp2px(y), advance: sp2px(advance),
      start: mapEntry?.start ?? -1, len: mapEntry?.len ?? 0,
    });
  }

  buildCaretStops() {
    this.caretStops = [];
    let first = true;
    for (const g of this.glyphs) {
      if (first) {
        this.caretStops.push({ offset: g.start, x: g.x });
        first = false;
      }
      if (g.len > 1) {
        for (let k = 1; k < g.len; k++) {
          this.caretStops.push({ offset: g.start + k, x: g.x + (g.advance * k) / g.len });
        }
      } else if (g.len === 1) {
        this.caretStops.push({ offset: g.start + 1, x: g.x + g.advance });
      }
    }
  }
}

// Paragraph geometry: authoritative rows in PAGE pixel coordinates,
// assembled either from a page display list (initial state; lines carry
// `par` ids and absolute positions) or from a warm paragraph display list
// (local coordinates) plus its placement fragment.
export class ParagraphGeometry {
  constructor(parId, sourceText) {
    this.parId = parId;
    this.sourceText = sourceText;
    this.page = 1;
    this.x = 0; // paragraph left edge, page px
    this.rows = [];
    this.offsets = new Map(); // source offset -> {x, y, row, offset}
    this.revision = 0;
    // Frame provenance: 'predicted' (local relayout), 'warm' (engine
    // paragraph update), 'authoritative' (page display list). Stronger
    // frames replace weaker ones; never downgrade.
    this.frame = 'authoritative';
  }

  buildFromPageDl(dl, parId, page) {
    this.page = page;
    this.revision = 0;
    this.frame = 'authoritative';
    const lines = (dl.lines ?? []).filter(l => l.par === parId);
    if (!lines.length) return false;
    this.x = sp2px(lines[0].x);
    // Page-dl glyphs are page-absolute; normalize x to paragraph-local so
    // caret math (this.x + stop.x) stays uniform across both builders.
    this.buildRows(lines.map(line => ({
      line,
      glyphItems: (line.items ?? [])
        .filter(it => it[0] === 'g')
        .map(it => [it[0], it[1], it[2], it[3], it[4] - line.x, it[5], it[6], it[7]]),
      baseline: sp2px(line.y),
      x: sp2px(line.x),
    })));
    return true;
  }

  buildFromParagraphDl(paragraphUpdate, fragment, page) {
    this.page = page;
    this.revision = paragraphUpdate.versions.source_revision;
    this.frame = 'warm';
    const dl = paragraphUpdate.dl;
    const baselines = (fragment?.baselines ?? []).map(sp2px);
    this.x = sp2px(fragment?.x ?? 0);
    if (!dl || !(dl.lines ?? []).length) return false;
    this.buildRows((dl.lines ?? []).map((line, li) => ({
      line,
      glyphItems: (line.items ?? []).filter(it => it[0] === 'g'),
      baseline: baselines[li] ?? baselines[baselines.length - 1] ?? 0,
      x: this.x,
    })));
    return true;
  }

  // Empty paragraphs emit no display-list lines (the page dl skips them),
  // yet they still occupy one baseline skip and need caret/hit geometry.
  // Synthesize one empty row anchored below the previous paragraph's last
  // baseline — or at the origin when nothing is known — inheriting metrics
  // (h/d, line gap, wrap width, indent) so predictions from this geometry
  // stay accurate.
  buildEmpty(anchorGeom, frame = 'authoritative') {
    this.frame = frame;
    const rows = anchorGeom?.rows ?? [];
    const lastRow = rows[rows.length - 1];
    const row = new Row(this.parId, 0);
    row.h = lastRow?.h ?? 10;
    row.d = lastRow?.d ?? 3.33;
    const lineGap = anchorGeom?.lineGap
      ?? (rows.length >= 2 ? rows[1].y - rows[0].y : row.h + row.d);
    row.y = lastRow ? lastRow.y + lineGap : rows[0]?.y ?? 0;
    this.x = anchorGeom?.x ?? 0;
    this.wrapWidth = anchorGeom?.wrapWidth;
    this.lineGap = anchorGeom?.lineGap ?? lineGap;
    this.adoptRows([row]);
    return true;
  }

  buildRows(lineData) {
    const allSlots = lineData.flatMap(l => l.glyphItems).map(it => it[2]);
    const glyphMap = mapGlyphsToSource(this.sourceText, allSlots);
    let gi = 0;
    this.rows = lineData.map((ld, li) => {
      const row = new Row(this.parId, li);
      row.x = ld.x;
      row.y = ld.baseline;
      row.h = sp2px(ld.line.h);
      row.d = sp2px(ld.line.d);
      row.w = sp2px(ld.line.w);
      for (const item of ld.glyphItems) {
        row.addGlyph(item, item[1], glyphMap[gi]);
        gi++;
      }
      row.buildCaretStops();
      return row;
    });
    this.offsets.clear();
    for (const row of this.rows) {
      for (const stop of row.caretStops) {
        this.offsets.set(stop.offset, { x: this.x + stop.x, y: row.y, row, offset: stop.offset });
      }
    }
    // Paragraph end (and the only stop for an empty paragraph). Offset 0 is
    // covered by the first glyph's stop, which lands after the indent.
    this.attachEndStop();
  }

  // The paragraph end stop lives in the LAST row's caret stops (not just
  // the offsets map) so line-end navigation, hit-test and click-at-end
  // behave identically across frame kinds. Trailing whitespace produces no
  // glyph in TeX, so its stop sits at the last glyph's advance edge. The
  // stop is synthetic (marked `end`) and must not count as glyph coverage
  // in coversText: a stale display list may still map only a text prefix.
  attachEndStop() {
    const lastRow = this.rows[this.rows.length - 1];
    if (!lastRow) return;
    const endOffset = this.sourceText.length;
    const lastStop = lastRow.caretStops[lastRow.caretStops.length - 1];
    if (lastStop && lastStop.offset >= endOffset) return;
    const last = lastRow.glyphs[lastRow.glyphs.length - 1];
    const localX = last ? last.x + last.advance : 0;
    lastRow.caretStops.push({ offset: endOffset, x: localX, end: true });
    this.offsets.set(endOffset, { x: this.x + localX, y: lastRow.y, row: lastRow, offset: endOffset });
  }

  // Adopt pre-built rows (local line-wrap prediction) and index their
  // caret stops the same way engine-built rows are indexed, so caret,
  // hit-test and selection semantics are identical across frame kinds.
  adoptRows(rows) {
    this.rows = rows;
    this.offsets.clear();
    for (const row of rows) {
      for (const stop of row.caretStops) {
        this.offsets.set(stop.offset, { x: this.x + stop.x, y: row.y, row, offset: stop.offset });
      }
    }
    this.attachEndStop();
  }

  // A display list is only valid for this paragraph if its glyphs map onto
  // the full source text. A stale dl (compiled from older source) maps only
  // a prefix of the text or leaves glyphs unmatched, producing caret stops
  // that end short of the text length.
  coversText() {
    if (this.sourceText === '') return this.offsets.has(0);
    if (!this.rows.length) return false;
    for (const row of this.rows) {
      for (const g of row.glyphs) if (g.len <= 0) return false;
    }
    // Glyph-derived stops only: the synthetic paragraph end stop always
    // carries sourceText.length and must not mask a short glyph run.
    const stops = this.rows.flatMap(r => r.caretStops).filter(s => !s.end);
    if (!stops.length) return false;
    for (let i = 1; i < stops.length; i++) {
      if (stops[i].offset < stops[i - 1].offset) return false;
    }
    // Trailing whitespace produces no glyphs; require coverage of the
    // non-whitespace text only.
    const effective = this.sourceText.replace(/\s+$/, '').length;
    return stops[0].offset === 0
      && stops[stops.length - 1].offset === effective;
  }

  // Caret geometry for a source offset inside this paragraph.
  caretAt(offset) {
    if (this.offsets.has(offset)) return this.offsets.get(offset);
    // Between stops: nearest stop, then clamp
    let best = null, bestD = Infinity;
    for (const [, v] of this.offsets) {
      const d = Math.abs(v.offset - offset);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  // Map a page x/y click to the nearest source offset.
  hitTest(pageX, pageY) {
    let bestRow = null, bestD = Infinity;
    for (const row of this.rows) {
      const d = Math.abs(pageY - row.y);
      if (d < bestD) { bestD = d; bestRow = row; }
    }
    if (!bestRow) return { offset: 0, x: this.x, y: bestRow?.y ?? 0 };
    let bestStop = { offset: 0, x: this.x };
    let bestStopD = Infinity;
    for (const stop of bestRow.caretStops) {
      const d = Math.abs(pageX - (this.x + stop.x));
      if (d < bestStopD) { bestStopD = d; bestStop = { offset: stop.offset, x: this.x + stop.x }; }
    }
    return { ...bestStop, y: bestRow.y, row: bestRow };
  }

  // Selection boxes for [from, to) inside this paragraph: one rect per row.
  selectionBoxes(from, to) {
    const a = this.caretAt(from);
    const b = this.caretAt(to);
    if (!a || !b) return [];
    if (a.row === b.row) {
      const r = a.row;
      return [{ x: Math.min(a.x, b.x), y: r.y - r.h, w: Math.abs(b.x - a.x), h: r.h + r.d }];
    }
    const rows = this.rows;
    const ai = rows.indexOf(a.row);
    const bi = rows.indexOf(b.row);
    if (ai < 0 || bi < 0 || ai > bi) return [];
    const boxes = [];
    const first = rows[ai];
    boxes.push({ x: a.x, y: first.y - first.h, w: this.x + first.w - a.x, h: first.h + first.d });
    for (let i = ai + 1; i < bi; i++) {
      const r = rows[i];
      boxes.push({ x: this.x, y: r.y - r.h, w: r.w, h: r.h + r.d });
    }
    const last = rows[bi];
    boxes.push({ x: this.x, y: last.y - last.h, w: b.x - this.x, h: last.h + last.d });
    return boxes;
  }

  yRange() {
    if (!this.rows.length) return { top: 0, bottom: 0 };
    const top = Math.min(...this.rows.map(r => r.y - r.h));
    const bottom = Math.max(...this.rows.map(r => r.y + r.d));
    return { top, bottom };
  }
}
