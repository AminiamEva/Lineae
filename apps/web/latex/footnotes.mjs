// Footnote source model: package options, marker sequences and the page
// footnote area. This module is deliberately free of DOM access so the same
// numbers drive the editor layout, pagination and the unit tests.
//
// Sources: footmisc (options perpage, symbol*, para, multiple, bottom,
// hang, flushmargin), footnote (footnotes around boxes), tablefootnote and
// dblfnote. E532/E533 pseudofootnotes are ordinary lists from Block 2C step 8
// and must never be routed here.

import {staticCommands} from './source-structure.mjs';
import { packageConfiguration } from './packages.mjs';

const FOOTMISC_KEYS = new Set([
  'symbol', 'symbol*', 'para', 'side', 'ragged', 'perpage', 'bottom',
  'bottomfloats', 'abovefloats', 'belowfloats', 'marginal', 'flushmargin',
  'hang', 'multiple', 'stable', 'norule', 'splitrule',
]);

// footmisc's \DefineFNsymbolsTM{lamport*-robust}, used by the symbol* option.
// Index 0 is footnote number 1. Beyond the table the robust variant falls back
// to \@arabic with a package warning, so the Arabic number is emitted there.
export const FOOTNOTE_SYMBOLS = Object.freeze([
  '*', '\u2020', '\u2021', '\u00a7', '\u00b6', '\u2016',
  '**', '\u2020\u2020', '\u2021\u2021', '\u00a7\u00a7', '\u00b6\u00b6',
  '***', '\u2020\u2020\u2020', '\u2021\u2021\u2021',
  '\u00a7\u00a7\u00a7', '\u00b6\u00b6\u00b6',
]);

// The kernel \fnsymbol used by footmisc's plain `symbol` option.
export const LAMPORT_FNSYMBOLS = Object.freeze([
  '*', '\u2020', '\u2021', '\u00a7', '\u00b6', '\u2016',
  '**', '\u2020\u2020', '\u2021\u2021',
]);

const optionKeys = options => options.map(option => {
  const text = String(option ?? '').trim();
  return (text.split('=')[0] ?? '').trim().toLowerCase();
});

// The effective option list of the first load, as LaTeX applies it: a later
// load is either a subset or an option clash, and the first list wins.
export function footnotePackageConfiguration(preamble = '') {
  const configuration = packageConfiguration(preamble, { engine: 'xelatex' });
  const entry = name => configuration.packages.find(pkg => pkg.name === name) ?? null;
  const firstOptions = name => (entry(name)?.loads[0]?.semanticOptions ?? []);
  const footmiscOptions = firstOptions('footmisc');
  const keys = optionKeys(footmiscOptions);
  const has = key => keys.includes(key);
  const unknown = keys.filter(key => !FOOTMISC_KEYS.has(key));
  const hang = has('hang');
  const dblfnote={loaded:Boolean(entry('dblfnote')),trySingle:true,ruleBoth:false};
  if(dblfnote.loaded)for(const {value} of staticCommands(preamble)){
    if(value==='\\endinput')break;
    if(value==='\\DFNtrysingle'||value==='\\DFNalwaysdouble')dblfnote.trySingle=value==='\\DFNtrysingle';
    if(value==='\\DFNruleboth'||value==='\\DFNruleleft')dblfnote.ruleBoth=value==='\\DFNruleboth';
  }
  const footnotemargin = has('flushmargin') ? 0 : has('marginal') ? -0.8 : 1.8;
  return {
    footmisc: {
      loaded: Boolean(entry('footmisc')),
      options: footmiscOptions,
      perpage: has('perpage'),
      symbol: has('symbol'),
      symbolStar: has('symbol*'),
      para: has('para'),
      side: has('side'),
      multiple: has('multiple'),
      bottom: has('bottom') || has('bottomfloats'),
      bottomFloats: has('bottomfloats'),
      aboveFloats: has('abovefloats') || has('bottomfloats'),
      hang,
      flushmargin: has('flushmargin'),
      marginal: has('marginal'),
      footnotemargin,
      unknownOptions: [...new Set(unknown)],
    },
    footnote: {loaded: Boolean(entry('footnote'))},
    tablefootnote: {loaded: Boolean(entry('tablefootnote'))},
    dblfnote,
  };
}

// Map one counter value to its printed mark. `symbol*` is robust up to sixteen
// symbols and then prints the Arabic number (footmisc's FN@orange); the plain
// `symbol` option has the kernel's nine symbols.
export function footnoteMark(value, config = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return String(value ?? '');
  const symbolStar = Boolean(config.symbolStar);
  const symbol = Boolean(config.symbol) || symbolStar;
  if (!symbol) return String(number);
  const table = symbolStar ? FOOTNOTE_SYMBOLS : LAMPORT_FNSYMBOLS;
  return table[number - 1] ?? String(number);
}

// Walk notes in document order. Each entry is {page, text, explicit?, gapBefore?}.
// - perpage restarts the counter on every page (perpage package MakePerPage).
// - an explicit number uses the same formatter without stepping the counter.
// - multiple inserts the comma between directly adjacent marks in the text;
//   the note-area mark itself stays a single number.
// - `symbol*` restarts with perpage exactly like the real package, but keeps
//   its sixteen-symbol table and Arabic fallback instead of \@ctrerr.
export function assignFootnoteMarks(entries, config = {}) {
  const notes = [];
  let counter = 0;
  let currentPage = null;
  for (const [index, entry] of entries.entries()) {
    const page = entry.page ?? 0;
    if (page !== currentPage) {
      if (config.perpage) counter = 0;
      currentPage = page;
    }
    const explicit = entry.explicit;
    const hasExplicit = explicit !== undefined && explicit !== null && String(explicit) !== '';
    // Page-dependent sequences are assigned here, after pagination. Other
    // counters already include document directives and chapter resets.
    if (!hasExplicit) counter = config.perpage ? counter + 1 : entry.counterValue ?? counter + 1;
    const numeric = hasExplicit && /^[+-]?\d+$/.test(String(explicit).trim());
    const number = numeric ? Number(explicit) : counter;
    const formatted = !config.perpage || hasExplicit ? entry.formatted : null;
    const mark = hasExplicit && !numeric ? String(explicit) : formatted ?? footnoteMark(number, config);
    const previous = notes[index - 1];
    const adjacent = Boolean(previous) && entry.gapBefore === false && previous.page === page;
    notes.push({
      ...entry, page, number, mark,
      explicit: hasExplicit,
      adjacent,
      textMark: config.multiple && adjacent ? ',' + mark : mark,
    });
  }
  return notes;
}

// Greedy word wrap used only when the caller does not supply a real measure.
// The editor supplies a canvas measure; tests can use exact character metrics.
function defaultMeasure(text, style) {
  return String(text ?? '').length * (style?.fontSize ?? 9) * 0.5;
}

function wrapText(text, width, measure, style, firstWidth = width) {
  const words = String(text ?? '').split(/(\s+)/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line && /^\s+$/.test(word)) continue;
    const candidate = line + word;
    if (line && measure(candidate, style) > (lines.length ? width : firstWidth)) {
      lines.push(line.trimEnd());
      line = /^\s+$/.test(word) ? '' : word;
    } else line = candidate;
  }
  if (line.trim() || !lines.length) lines.push(line.trimEnd());
  return lines;
}

// Build the footnote area for one page. `notes` are the output of
// assignFootnoteMarks restricted to that page; `textMark` already includes the
// multiple separator. Returns normalised line boxes (x relative to the text
// left edge, y relative to the area top) and the total height.
//
// Geometry follows footmisc's \@makefntext:
//  - plain:      first line indented 1em, later lines flush.
//  - hang:       mark box of \footnotemargin (1.8em, or the mark width when
//                flushmargin sets the margin to zero); every body line hangs.
//  - flushmargin without hang: the mark hangs left of the body.
//  - para:       all notes are one flowing paragraph with \footglue between.
export function footnoteAreaLayout(notes, {
  textWidth = 345,
  fontSize = 9,
  baseline = 11,
  markWidth = fontSize * 0.5,
  hang = false,
  flushmargin = false,
  footnotemargin = 1.8,
  para = false,
  measure = defaultMeasure,
  maxHeight = Infinity,
  columns = 1,
  columnsep = fontSize,
  firstLineIndent = null,
} = {}) {
  const style = {fontSize};
  const em = fontSize;
  const firstIndent = flushmargin ? 0 : em;
  const margin = Math.max(0, footnotemargin * em);
  const bodyIndent = hang ? (margin > 0 ? margin : markWidth) : 0;
  if (columns > 1) {
    // dblfnote balances the insertion into two columns. Estimate each note at
    // the column width and place it in the shorter column, then lay out each
    // column independently and offset the right column's x coordinates.
    const gap = Math.max(0, columnsep);
    const columnWidth = Math.max(1, (textWidth - gap) / 2);
    const noteWidth = Math.max(1, columnWidth - bodyIndent);
    const estimates = notes.map(note => wrapText(String(note.text ?? ''), noteWidth, measure, style)
      .length * baseline);
    const assigned = [[], []];
    const heights = [0, 0];
    notes.forEach((note, index) => {
      const column = heights[0] <= heights[1] ? 0 : 1;
      assigned[column].push(note);
      heights[column] += estimates[index];
    });
    const left = footnoteAreaLayout(assigned[0],
      {...arguments[1], textWidth: columnWidth, columns: 1, maxHeight: Infinity});
    const right = footnoteAreaLayout(assigned[1],
      {...arguments[1], textWidth: columnWidth, columns: 1, maxHeight: Infinity});
    const shift = columnWidth + gap;
    const lines = [
      ...left.lines,
      ...right.lines.map(line => ({
        ...line, x: line.x + shift,
        ...(line.markX != null && {markX: line.markX + shift}),
      })),
    ];
    const noteBoxes = [
      ...left.noteBoxes,
      ...right.noteBoxes.map(box => ({
        ...box, x: box.x + shift,
        ...(box.markX != null && {markX: box.markX + shift}),
      })),
    ];
    const height = Math.max(left.height, right.height);
    return {
      lines, noteBoxes, height, baseline, capacity: left.capacity,
      chunks: [lines], split: false, columns: 2,
      markBaselines: noteBoxes.map(box => box.baseline),
    };
  }
  const lines = [];
  const noteBoxes = [];
  const available = Math.max(1, textWidth - bodyIndent);
  if (para) {
    const tokens = notes.map(note => ({mark: note.mark, text: note.text}));
    let current = '';
    let currentMark = '';
    const flush = () => {
      if (!current && !currentMark) return;
      lines.push({mark: currentMark, text: current, x: 0, y: lines.length * baseline});
      current = '';
      currentMark = '';
    };
    for (const [index, token] of tokens.entries()) {
      const piece = token.mark + ' ' + String(token.text ?? '');
      const candidate = current ? current + ' ' + piece : piece;
      if (current && measure(candidate, style) > textWidth) {
        flush();
        currentMark = token.mark;
        current = String(token.text ?? '');
      } else {
        if (!currentMark) currentMark = token.mark;
        current = candidate;
      }
      if (index === tokens.length - 1) flush();
    }
    if (!lines.length) lines.push({mark: '', text: '', x: 0, y: 0});
    for (const [index, line] of lines.entries()) {
      noteBoxes.push({
        mark: line.mark, text: line.text, line: index,
        x: 0, y: index * baseline, baseline: (index + 1) * baseline,
      });
    }
  } else {
    const firstWidth = firstLineIndent===null ? available : Math.max(1, textWidth-firstLineIndent);
    for (const note of notes) {
      const text = String(note.text ?? '');
      const bodyLines = wrapText(text, available, measure, style, firstWidth);
      const start = lines.length;
      for (const [index, body] of bodyLines.entries()) {
        const x = index===0 ? firstLineIndent??bodyIndent : bodyIndent;
        lines.push({
          mark: index === 0 ? note.mark : '',
          text: body,
          x,
          y: (start + index) * baseline,
          markX: index === 0 ? (hang ? (bodyIndent > 0 ? 0 : -markWidth) : firstIndent) : null,
        });
      }
      noteBoxes.push({
        mark: note.mark, text: note.text, from: start, lines: bodyLines.length,
        x: firstLineIndent??bodyIndent, markX: hang ? (bodyIndent > 0 ? 0 : -markWidth) : firstIndent,
        y: start * baseline, baseline: (start + 1) * baseline,
        height: bodyLines.length * baseline,
      });
    }
  }
  const totalHeight = lines.length * baseline;
  const limit = Math.max(baseline, Number.isFinite(maxHeight) ? maxHeight : totalHeight);
  const capacity = Math.max(1, Math.floor(limit / baseline));
  const chunks = [];
  for (let index = 0; index < lines.length; index += capacity) {
    chunks.push(lines.slice(index, index + capacity));
  }
  if (!chunks.length) chunks.push([]);
  return {
    lines, noteBoxes, height: totalHeight, baseline, capacity,
    chunks, split: chunks.length > 1, columns: 1,
    // The vertical anchor of each note's first line within the area.
    markBaselines: noteBoxes.map(box => box.baseline),
  };
}

// Split a page's overflow into the continuation area of the following pages.
// The returned pages carry only the lines that could not fit and keep the
// original note marks, mirroring \vsplit of \footins.
export function splitFootnoteArea(layout, maxHeight) {
  const capacity = Math.max(1, Math.floor(maxHeight / layout.baseline));
  const pages = [];
  let remaining = layout.lines.slice();
  while (remaining.length) {
    pages.push(remaining.slice(0, capacity));
    remaining = remaining.slice(capacity);
  }
  return pages.length ? pages : [[]];
}
