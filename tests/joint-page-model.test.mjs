// Step 15: joint page-model acceptance without a browser or TeX. The same 48
// class/side/column/orientation/paper combinations feed typesetProfile,
// readPageFurniture, readPageSetup and buildListModel; representative cases
// then exercise the narrowest edits and a full import -> export -> reimport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {jointCases,jointDocument} from './fixtures/joint-page-model-cases.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {typesetProfile,planPagination} from '../apps/web/latex/typeset-layout.mjs';
import {readPageFurniture,writePageFurniture,pageFurnitureText} from '../apps/web/latex/page-furniture.mjs';
import {readPageSetup,writePageSetup} from '../apps/web/latex/geometry.mjs';
import {buildTocModel,buildLofModel,buildLotModel} from '../apps/web/latex/toc-model.mjs';

function nodeText(node) {
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(nodeText).join('');
}
function imported(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'document parses');
  const nodes = parsed.blocks.flatMap(block => importBlocks(block));
  let serial = 0;
  const doc = {
    attrs: {layoutPreamble: parsed.start},
    descendants(visit) {
      serial = 0;
      const walk = (node, parent) => {
        const position = ++serial;
        visit({type:{name:node.type}, attrs:node.attrs ?? {}, textContent:nodeText(node), nodeSize:1}, position, parent);
        for (const child of node.content ?? []) walk(child, {type:{name:node.type}});
      };
      for (const node of nodes) walk(node, null);
    },
  };
  return {parsed, nodes, doc};
}
const compact = value => String(value ?? '').replace(/\s+/g, '');

test('all 48 class/option/paper combinations share one page model', () => {
  assert.equal(jointCases.length, 48, '3 classes x 2 sides x 2 columns x 2 orientations x 2 papers');
  for (const spec of jointCases) {
    const source = jointDocument(spec);
    const {nodes, doc} = imported(source);
    const profile = typesetProfile(source, undefined, 'xelatex');
    const errors = `${spec.id}: `;

    assert.equal(profile.baseClassName, spec.className, errors + 'class');
    assert.equal(profile.classSizeAuthoritative, true, errors + 'class size');
    assert.equal(profile.pageLayout.twoside, spec.side === 'twoside', errors + 'twoside');
    assert.equal(profile.pageLayout.twocolumn, spec.columns === 'twocolumn', errors + 'twocolumn');
    assert.equal(profile.pageLayout.orientation, spec.orientation, errors + 'orientation');
    assert.ok(profile.pageLayout.paperWidth > 0 && profile.pageLayout.paperHeight > 0, errors + 'paper size');
    if (spec.orientation === 'landscape') assert.ok(profile.pageLayout.paperWidth > profile.pageLayout.paperHeight, errors + 'landscape width');
    else assert.ok(profile.pageLayout.paperHeight > profile.pageLayout.paperWidth, errors + 'portrait height');
    assert.ok(profile.geometry, errors + 'geometry registers');
    assert.deepEqual(profile.geometry.diagnostics, [], errors + 'geometry diagnostics');
    assert.ok(profile.geometry.textWidth > 0 && profile.geometry.textHeight > 0, errors + 'text block');
    assert.ok(profile.geometry.left >= 0 && profile.geometry.top >= 0, errors + 'margins');
    if (spec.columns === 'twocolumn') {
      assert.ok(Math.abs(profile.pageLayout.columnWidth -
        (profile.geometry.textWidth - profile.geometry.columnSep) / 131072) < .001, errors + 'column width');
    }

    if (spec.header === 'titlesec') {
      assert.ok(profile.titleStyles, errors + 'titlesec styles');
      assert.deepEqual(profile.titleStyles.diagnostics, [], errors + 'titlesec diagnostics');
      assert.equal(profile.titleStyles.styles.section.shape, 'hang', errors + 'section shape');
      assert.equal(profile.titleStyles.styles.subsection.shape, 'runin', errors + 'subsection shape');
      if (spec.chaptered) assert.equal(profile.titleStyles.styles.chapter.shape, 'display', errors + 'chapter shape');
    }
    const furniture = readPageFurniture(source, '', 'xelatex');
    assert.equal(furniture.style, spec.header === 'titleps' ? 'titleps' : 'fancy', errors + 'page style');
    assert.ok(Object.values(furniture.header).some(slot => slot.odd || slot.even), errors + 'header slots');
    const footer = Object.values(furniture.footer).map(slot => slot.odd || slot.even).join('|');
    assert.match(footer, /中文页眉|English|Page/, errors + 'footer slots');
    if (spec.header === 'titlesec') assert.ok(footer.includes('@@lineae-lastpage@@'), errors + 'LastPage');
    assert.match(pageFurnitureText(footer, 3, {total: 9}), /3|9/, errors + 'furniture text');

    const toc = buildTocModel(doc);
    const lof = buildLofModel(doc);
    const lot = buildLotModel(doc);
    assert.deepEqual(toc.diagnostics, [], errors + 'toc diagnostics');
    assert.ok(toc.entries.some(entry => entry.tocText === 'Short 1'), errors + 'English short title');
    assert.ok(toc.entries.some(entry => entry.tocText === '短标2'), errors + 'Chinese short title');
    assert.ok(toc.entries.some(entry => entry.tocText === '混排短标3'), errors + 'mixed short title');
    assert.ok(toc.entries.some(entry => entry.appendix && entry.tocText.includes('Appendix Alpha')), errors + 'appendix entry');
    assert.equal(lof.entries.length, 3, errors + 'LOF entries');
    assert.equal(lot.entries.length, 3, errors + 'LOT entries');
    assert.deepEqual(lof.entries.map(entry => entry.tocText), ['Short English figure', '插图短标题', 'Mixed figure 短标题']);
    assert.deepEqual(lot.entries.map(entry => entry.tocText), ['Short English table', '表格短标题', 'Mixed table 短标题']);
    assert.ok(nodes.some(node => node.type === 'mathBlock'), errors + 'display math node');
    assert.ok(nodes.some(node => node.type === 'heading' && node.attrs.command === (spec.chaptered ? 'chapter' : 'section')),
      errors + 'editable class heading');

    // The profile's real text block drives the same pagination planner the
    // browser uses; three equal blocks fit two per page.
    const {pageHeight,marginTop,marginBottom} = {
      pageHeight: profile.pageLayout.paperHeight,
      marginTop: profile.pageLayout.topMargin,
      marginBottom: profile.pageLayout.paperHeight - profile.pageLayout.topMargin - profile.pageLayout.textHeight,
    };
    const block = {top:marginTop, height:profile.pageLayout.textHeight / 2 - 4};
    const plan = planPagination([block, {...block, top:block.top+block.height}, {...block, top:block.top+block.height*2}],
      {pageHeight, pageGap: 0, marginTop, marginBottom});
    assert.ok(plan.pageCount >= 2, errors + 'planner page count');
    assert.ok(plan.translations.every(Number.isFinite), errors + 'planner translations');
  }
});

function caseById(id) {
  const spec = jointCases.find(item => item.id === id);
  assert.ok(spec, id);
  return spec;
}

test('narrow edits keep the target value and the rest of the source', () => {
  for (const id of ['article-oneside-onecolumn-portrait-standard','report-oneside-onecolumn-portrait-standard','book-twoside-onecolumn-landscape-custom']) {
    const source = jointDocument(caseById(id));
    const {doc} = imported(source);
    const before = buildTocModel(doc).entries;

    // One title character in the body.
    const oldTitle = source.includes('English chapter title 1') ? 'English chapter title 1' : 'English section title 1';
    const editedTitle = oldTitle.replace('1', 'X');
    const titleSource = source.replace(oldTitle, editedTitle);
    assert.equal(titleSource.replace(editedTitle, oldTitle), source, `${id}: title edit is one substring`);
    const titleDoc = imported(titleSource).doc;
    const titleAfter = buildTocModel(titleDoc).entries;
    assert.equal(titleAfter.length, before.length, `${id}: title edit keeps TOC count`);
    assert.equal(titleAfter[0].text.includes('X'), true, `${id}: edited title reimports`);
    assert.equal(before[0].tocText, titleAfter[0].tocText, `${id}: short TOC title is not the edited body title`);

    // One TOC-related short title.
    const shortSource = source.replace('[Short 1]', '[Short One]');
    assert.equal(shortSource.replace('[Short One]', '[Short 1]'), source, `${id}: short title edit is one substring`);
    const shortAfter = buildTocModel(imported(shortSource).doc).entries;
    assert.equal(shortAfter[0].tocText, 'Short One', `${id}: short title reimports`);
    assert.equal(shortAfter.slice(1).map(entry => entry.tocText).join('|'), before.slice(1).map(entry => entry.tocText).join('|'),
      `${id}: other TOC titles unchanged`);

    // One geometry margin value.
    const setup = readPageSetup(source, 'xelatex');
    assert.equal(writePageSetup(source, setup, 'xelatex'), source, `${id}: unchanged geometry keeps bytes`);
    const margin = setup.margins.left.endsWith('mm') ? setup.margins.left : '20mm';
    const marginSource = writePageSetup(source, {...setup, margins: {...setup.margins, left: margin}}, 'xelatex');
    assert.equal(marginSource, source, `${id}: writing the same margin keeps bytes`);
    const changed = writePageSetup(source, {...setup, margins: {...setup.margins, left: '21mm'}}, 'xelatex');
    assert.equal(changed.replace(/left=21mm/, `left=${margin}`), source, `${id}: only the left margin changes`);
    assert.equal(readPageSetup(changed, 'xelatex').margins.left, '21mm', `${id}: changed margin reads back`);
    assert.equal(readPageSetup(changed, 'xelatex').paper, setup.paper, `${id}: paper unchanged`);

    // One header slot, through the page-furniture writer. The writer publishes
    // a managed block but must not touch the class options or geometry.
    const state = readPageFurniture(source, '', 'xelatex');
    if (state.style === 'fancy') {
      const next = writePageFurniture(source, {
        ...state,
        header: {...state.header, right: {...state.header.right, odd: 'Edited header 编辑页眉'}},
      }, 'xelatex');
      assert.match(next, /Edited header 编辑页眉/, `${id}: edited header slot`);
      for (const line of source.split('\n').filter(line => line.startsWith('\\documentclass') ||
          line.startsWith('\\usepackage[') || line.startsWith('\\usepackage{') || line.startsWith('\\setCJK'))) {
        assert.ok(next.includes(line), `${id}: untouched preamble line ${line}`);
      }
      const readBack = readPageFurniture(next, '', 'xelatex');
      assert.equal(pageFurnitureText(readBack.header.right.odd, 2), 'Edited header 编辑页眉', `${id}: edited slot reads back`);
      assert.equal(pageFurnitureText(readBack.header.left.odd || readBack.header.left.even, 2),
        pageFurnitureText(state.header.left.odd || state.header.left.even, 2), `${id}: other header slot unchanged`);
    }
  }
});

test('import -> export -> reimport preserves the semantic model and non-target bytes', () => {
  for (const id of ['article-oneside-onecolumn-portrait-standard','report-twoside-twocolumn-landscape-custom','book-twoside-onecolumn-landscape-custom']) {
    const source = jointDocument(caseById(id));
    const first = imported(source);
    const body = first.nodes.map(node => serialize(node)).join('\n\n');
    const exported = first.parsed.start + body + '\n' + first.parsed.end;
    const second = imported(exported);
    assert.equal(second.parsed.start, first.parsed.start, `${id}: preamble bytes`);
    assert.equal(second.parsed.end, first.parsed.end, `${id}: document trailer bytes`);
    assert.deepEqual(second.nodes.map(node => node.type), first.nodes.map(node => node.type), `${id}: node order`);
    const toc1 = buildTocModel(first.doc).entries;
    const toc2 = buildTocModel(second.doc).entries;
    assert.deepEqual(toc2.map(entry => [entry.command, entry.number, entry.tocText, entry.appendix]),
      toc1.map(entry => [entry.command, entry.number, entry.tocText, entry.appendix]), `${id}: TOC model`);
    assert.deepEqual(buildLofModel(second.doc).entries.map(entry => entry.tocText),
      buildLofModel(first.doc).entries.map(entry => entry.tocText), `${id}: LOF model`);
    assert.deepEqual(buildLotModel(second.doc).entries.map(entry => entry.tocText),
      buildLotModel(first.doc).entries.map(entry => entry.tocText), `${id}: LOT model`);
  }
});

