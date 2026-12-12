import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {escapeText, textCommands} from '../apps/web/latex/inline.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {exportDocument} from '../apps/web/latex/packages.mjs';

// Whole-corpus invariants for every committed .tex fixture:
// 1. parseDocument tiles the source byte-exactly (start + blocks + end).
// 2. Every surviving block re-imports, and the canonical body is a fixpoint
//    (serialize ∘ parse ∘ serialize ∘ parse = serialize ∘ parse).
// 3. Untouched documents pass the source projection with every block slice
//    matching the text (the projection is the lossless source map).

const fixtures = resolve('tests/fixtures');

// Canonical-form equivalence: adjacent text nodes with the same mark set are
// one run (the serializer merges them), mark order is semantic-free, raw edge
// EOLs belong to separators, and source-carrier attrs (floatSource etc.) may
// re-derive their inner spelling — the byte fixpoint covers those bytes.
const SOURCE_CARRIER_ATTRS = ['floatSource', 'tblr', 'tabularx', 'longtable', 'environmentSource',
  'figureSource', 'imageSource', 'graphicsOptions', 'listingSource', 'ruleSource', 'labelSource',
  'sourceCommand', 'tikzSource', 'multicolumnSource'];
function normalized(nodes) {
  const sortMarks = marks => [...(marks ?? [])].sort((a, b) => String(a.type).localeCompare(String(b.type)));
  const sameMarks = (a, b) => JSON.stringify(sortMarks(a)) === JSON.stringify(sortMarks(b));
  // A textCommand mark whose glyph escapeText turns into the same command is
  // spelling identity, not content: one import path may mark the glyph while
  // another leaves the literal character. Multi-character glyphs (LaTeX, TeX)
  // are excluded — dropping their mark would change the bytes.
  const glyphCommand = mark => {
    if (mark?.type !== 'textCommand') return null;
    const glyph = textCommands[mark.attrs?.name];
    return glyph?.length === 1 && escapeText(glyph) === '\\' + mark.attrs.name + '{}' ? mark : null;
  };
  const foldCommands = marks => (marks ?? []).filter(mark => !glyphCommand(mark));
  const walk = (node, styleIds = new Map()) => {
    const clone = JSON.parse(JSON.stringify(node));
    for (const key of SOURCE_CARRIER_ATTRS) delete clone?.attrs?.[key];
    // Raw edge EOL runs belong to separators, not content.
    if (clone?.type === 'raw' && typeof clone.attrs?.source === 'string') {
      clone.attrs.source = clone.attrs.source
        .replace(/^[ \t]*(?:\r?\n[ \t]*)+/, '')
        .replace(/(?:[ \t]*\r?\n[ \t]*)+$/, '');
    }
    if (clone?.type === 'text') {
      clone.marks = foldCommands(clone.marks);
      // IDs are source offsets. Preserve which runs share a style group
      // while allowing canonical whitespace to shift its offset.
      for (const mark of clone.marks) {
        if (mark.type !== 'latexStyle') continue;
        for (const entry of mark.attrs.stack) {
          if (!styleIds.has(entry.id)) styleIds.set(entry.id, styleIds.size);
          entry.id = styleIds.get(entry.id);
        }
      }
    }
    // Under booktabs the serializer re-derives top/mid/bottom rules from the
    // booktabs flag and row count, so their import position is not content.
    if (clone?.type === 'table' && clone.attrs?.booktabs) {
      const isBooktabs = rule => /^\\(?:toprule|midrule|bottomrule)(?:\[[^\]]*\])?$/.test(rule);
      if (Array.isArray(clone.attrs.trailingRules)) clone.attrs.trailingRules = clone.attrs.trailingRules.filter(rule => !isBooktabs(rule));
      for (const row of clone.content ?? []) {
        if (row?.attrs?.rules) row.attrs.rules = row.attrs.rules.filter(rule => !isBooktabs(rule));
      }
    }
    if (Array.isArray(clone.content)) {
      const merged = [];
      const childStyleIds = new Map();
      for (const child of clone.content.map(child => walk(child, childStyleIds))) {
        const last = merged.at(-1);
        if (child?.type === 'text' && last?.type === 'text' && sameMarks(last.marks, child.marks)) {
          last.text += child.text;
          continue;
        }
        if (child?.marks) child.marks = sortMarks(child.marks);
        merged.push(child);
      }
      clone.content = merged;
    }
    return clone;
  };
  return nodes.map(node => walk(node));
}

function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    if (name === 'build') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (name.endsWith('.tex')) found.push(full);
  }
  return found.sort();
}

const files = walk(fixtures);
assert.ok(files.length >= 46, 'corpus fixtures are present: ' + files.length);

for (const file of files) {
  const label = relative(fixtures, file);
  test('corpus round-trip: ' + label, async () => {
    const source = readFileSync(file, 'utf8');
    const full = parseDocument(source);
    const fragment = !full;
    const parsed = full ?? parseDocument(source, {fragment: true});
    assert.ok(parsed, 'parses (standalone document or fragment)');
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source,
      'start, blocks and end tile the source byte-exactly');
    const nodes = parsed.blocks.flatMap(raw => importBlocks(raw));
    assert.equal(nodes.length > 0, true, 'the document has blocks');
    const document = {type: 'doc', content: nodes};
    const canonical = exportDocument(parsed, serialize(document));
    const reparsed = parseDocument(canonical) ?? parseDocument(canonical, {fragment: true});
    assert.ok(reparsed, 'canonical form parses');
    const again = reparsed.blocks.flatMap(raw => importBlocks(raw));
    // The meaningful export contract is a byte-level fixpoint: re-exporting a
    // canonical document must reproduce it exactly, so repeated saves never
    // drift. The first canonicalization may normalize separator placement.
    const recanonical = exportDocument(reparsed, serialize({type: 'doc', content: again}));
    assert.equal(recanonical, canonical, 'canonical serialization is a byte fixpoint');
    assert.equal(JSON.stringify(normalized(again)), JSON.stringify(normalized(nodes)),
      'nothing but separator normalization changes across canonicalization');
    // The source projection must accept the untouched document unchanged.
    const {sourceProjection} = await import('../apps/web/src/editor/source-sync.js');
    const projection = sourceProjection(source, document, fragment ? {fragment: true} : undefined);
    assert.ok(projection, 'projection accepts the untouched document');
    assert.equal(projection.text, source, 'projection keeps the text');
    for (const block of projection.blocks) {
      assert.equal(source.slice(block.from, block.to), block.raw,
        'block slice matches the raw source');
    }
  });
}
