import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {bodyColorContext,colorContext} from '../apps/web/latex/colors.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {mathDocumentSource,mathEditorSource} from '../apps/web/latex/math-environments.mjs';
import {xeMathOptions} from '../apps/web/src/typesetting/paragraph-parameters.mjs';

const readAudit = name => readFileSync(new URL('../docs/xelatex-documentclass-audit/' + name, import.meta.url), 'utf8');
const inventory = new Map([...readAudit('01-corpus-inventory.md').matchAll(/^\| ([PE]\d+) \| (.+)$/gm)]
  .map(([, id, fields]) => [id, fields.trim()]));
const nameOf = id => inventory.get(id)?.split('\x60')[1];

const block1b = [
  ['structured', 'P001 P002 P009 P010 P171 P187 P272',
    'E002 E004 E006 E013 E028 E030 E031 E032 E037 E042 E056 E065 E067 E071 E077 E090 E101 E117 E145 E171 E239 E323 E330 E338 E430 E449 E584 E629 E651 E673 E715'],
  ['parameter-only', 'P038 P212 P354 P356 P635', 'E157 E165 E281 E314 E514 E616'],
  ['opaque', 'P121 P355 P640', 'E008 E012 E043 E058 E060 E087 E114 E130 E188 E206 E318 E589'],
].map(([tier, packages, environments]) => ({tier, packages: packages.split(' '), environments: environments.split(' ')}));

const fallback = new Map([
  ['P038','XeLaTeX geometry unavailable'], ['P212','XeLaTeX font geometry unavailable'], ['P354','XeLaTeX font geometry unavailable'],
  ['E171','standard mathtools definition verified by XeLaTeX, MathLive and native editor have no editable path'],
  ['E629','MathLive and native editor have no editable path'],
  ...block1b[1].environments.map(id=>[id,'XeLaTeX geometry unavailable']),
]);

test('XeLaTeX block 1B covers each assigned corpus ID in the plan and fixtures', () => {
  const breakdown = readAudit('02-work-breakdown.md').split('### 块 1B')[1].split('### 块 1C')[0];
  const plan = readAudit('03-block-1b.md');
  const ids = block1b.flatMap(({packages,environments})=>[...packages,...environments]);
  assert.equal(new Set(ids).size,64);
  const assigned = [...breakdown.matchAll(/^\| ([PE]\d+) \| (.+)$/gm)];
  assert.deepEqual(ids.toSorted(), assigned.map(([, id]) => id).toSorted());
  for (const [, id, fields] of assigned) {
    assert.equal(fields.trim(),inventory.get(id),id);
    assert.match(plan,new RegExp('\\b'+id+'\\b'),id);
  }
});

test('XeLaTeX block 1B preserves opaque source and adjacent prose across mixed EOL', () => {
  const environments = block1b.filter(({tier})=>tier!=='structured').flatMap(({environments})=>environments);
  const packages = [
    ['P121','amsxtra','$x\\spcheck$'],
    ['P355','amsgen','\\[\\FN@ x\\]'],
    ['P640','amsymb','\\begin{mymatrix}% keep\r\nx\\end{mymatrix}'],
    ['P038','amscd','\\[\\begin{CD}x @>>> y\\end{CD}\\]'],
  ];
  const samples=[
    ...environments.map(id=>[id,'', '\\begin{'+nameOf(id)+'}% keep\r\nx\\end{'+nameOf(id)+'}']),
    ...packages.map(([id,name,formula])=>[id,'\\usepackage{'+name+'}\r\n',formula]),
    ['E171','\\usepackage{mathtools}\r\n','\\[\\begin{psmallmatrix}a&x\\\\c&d\\end{psmallmatrix}\\]'],
    ['E171','','\\[\\begin{psmallmatrix}a&x\\\\c&d\\end{psmallmatrix}\\]'],
    ['E629','\\usepackage{amsmath}\r\n','\\[\\sum_{\\begin{subarray}{c}a\\\\x\\end{subarray}}\\]'],
  ];
  for(const [id,preamble,math] of samples){
    const source='\\documentclass{article}\n'+preamble+'\\begin{document}\r\n中文 Before. '+math+' English 中文。\n\\end{document}\r\n';
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,id);
    const nodes=parsed.blocks.flatMap(importBlocks);
    assert.deepEqual(nodes.map(node=>node.type),['paragraph','raw','paragraph'],id);
    assert.equal(nodes[1].attrs.source.trimEnd(),math,id);
    const at=source.indexOf(math);
    const patch=math.replace(/\bx\b/,'y');
    const edited=source.slice(0,at)+patch+source.slice(at+math.length);
    const reimported=parseDocument(edited);
    assert.equal(reimported.start,parsed.start,id);
    assert.equal(reimported.blocks.flatMap(importBlocks)[1]?.type,'raw',id);
  }
});

test('XeLaTeX block 1B structured samples patch one character beside unchanged bilingual prose', () => {
  const packageSamples={
    P001:'\\dfrac{1}{2}', P002:'\\varnothing', P009:'\\boxed{a}', P010:'\\mathbb{R}+\\mathfrak{g}',
    P171:'\\text{中文}', P187:'\\boldsymbol{a}', P272:'\\operatorname{rank} A',
  };
  const samples=Object.entries(packageSamples).map(([id,body])=>[id,nameOf(id),'\\['+body+'+x\\]']);
  for(const id of block1b[0].environments.filter(id=>!fallback.has(id))){
    const name=nameOf(id),base=name.replace(/\*$/,'');
    const open='\\begin{'+name+'}',close='\\end{'+name+'}';
    const argument=/^(?:alignat|alignedat)$/.test(base)?'{1}':base==='array'?'{cc}':'';
    const body=/^(?:equation|displaymath|math)$/.test(base)?'a=x'
      : /^(?:multline|gather|gathered)$/.test(base)?'a+b\\\\c+x'
      : base==='eqnarray'?'a&=&b\\\\c&=&x':'a&b\\\\c&x';
    const env=open+argument+body+close;
    const display=/^(?:equation|displaymath|math|align|alignat|flalign|multline|gather|eqnarray)$/.test(base);
    samples.push([id,base==='eqnarray'||base==='displaymath'||base==='math'?'':'amsmath',display?env:'\\['+env+'\\]']);
  }
  assert.equal(samples.length,36);
  for(const [id,pkg,formula] of samples){
    const preamble='\\documentclass{article}\r\n'+(pkg?'\\usepackage{'+pkg+'}\n':'')+'\\begin{document}\r\n';
    const source=preamble+'中文 Before. '+formula+' English 中文。\n\\end{document}\r\n';
    const parse=text=>({type:'doc',content:parseDocument(text).blocks.flatMap(importBlocks)});
    const original=parse(source);
    const changed=structuredClone(original);
    const math=changed.content.flatMap(node=>node.type==='mathBlock'?[node]:node.content??[]).find(node=>node.type==='mathBlock'||node.type==='math');
    assert.ok(math,id);
    const at=source.indexOf(formula)+formula.search(/\bx\b/);
    const input=mathEditorSource(math.attrs.latex);
    const target=input.search(/\bx\b/);
    assert.ok(target>=0,id);
    math.attrs.latex=mathDocumentSource(input.slice(0,target)+'y'+input.slice(target+1),math.attrs.latex);
    assert.deepEqual(richSourceChanges(sourceProjection(source,original),changed),
      [{from:at,to:at+1,insert:'y'}],id);
    assert.deepEqual(changed,parse(source.slice(0,at)+'y'+source.slice(at+1)),id);
  }
});

test('XeLaTeX package parameters consume literal options and preserve unmapped AMS font options', () => {
  for(const [id,option,hint] of [['P356','leqno','numberOnLeft'],['P635','intlimits','intLimits']]){
    const source='\\usepackage['+option+']{'+nameOf(id)+'}';
    assert.equal(xeMathOptions(source)[hint],true,id);
    assert.equal(xeMathOptions(source.replace(option,'\\setting'))[hint],undefined,id);
  }
  for(const id of ['P212','P354']){
    const start='\\documentclass{article}\n\\usepackage[psamsfonts]{'+nameOf(id)+'}\r\n\\begin{document}\n';
    const source=start+'Inline $x$. 中文。\r\n\\end{document}\n';
    const parsed=parseDocument(source);
    assert.equal(parsed.start,start,id);
    assert.deepEqual(xeMathOptions(parsed.start),{numberOnLeft:undefined,intLimits:undefined},id);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,id);
  }
});

// Real-world compatibility matrix: every committed fixture has an asserted
// handling tier. A regression that turns structured support into Raw (or the
// reverse) must update this table deliberately.
//
//   fully structured  — no Raw nodes anywhere in the import
//   mixed             — some blocks import structurally, others degrade to Raw
//   raw preserved     — every block degrades to Raw (bytes still preserved)
const EXPECTED_MIXED = new Set([
  'optics-report/main.tex',                // figure macros remain source-backed alongside structured text
  'xelatex-3f/metrics.tex',                       // oracle commands and nested 12pt script styles
  'xelatex-2c/inline-alignment-en.tex',           // grouped paragraph alignment remains Raw
  'xelatex-extabular.tex',                        // unknown environment between ordinary paragraphs
  'appendix-step10-alone.tex',            // appendices scope stays source-backed with Raw example
  'appendix-step10-article.tex',
  'appendix-step10-book.tex',
  'appendix-step10-page.tex',
  'appendix-step10-toc.tex',
  'unknown-env/original-opaque.tex',      // unknown environment stays Raw
  'environments/step7-boxes.tex',
  'chinese/math-mixed.tex',                // literal skip assignments remain Source text
  'project-acceptance/main.tex',          // \input/\bibliography machine directives stay Raw
  'tex-compat/macros/macros-renewcommand.tex',     // \renewcommand at body level
  'chinese/toc-default-article.tex',      // \typeout machine directives stay Raw
  'chinese/toc-default-book.tex',         // \typeout machine directives stay Raw
  'chinese/toc-default-report.tex',       // \typeout machine directives stay Raw
  'chinese/toc-structure.tex',            // \typeout machine directives stay Raw
  'chinese/xelatex-1c-matrix.tex',        // LIENAE \typeout probe block stays Raw
  'xelatex-references/environments/E074-reference.tex', // custom comment-based environment stays Raw
  'xelatex-references/environments/E324-refcontext.tex', // bibliography scope stays source-backed
  'xelatex-references/environments/E619-references.tex', // custom bibliography stays source-backed
  // Block 2A fixtures declare theorems in their preamble; this matrix imports
  // without that index, so their declared environments and replay stay Raw
  // here while the acceptance test loads the declarations first.
  'xelatex-2a/amsart-theorems.tex',
  'xelatex-2a/ctex-theorems.tex',
  'xelatex-2a/ntheorem-symbol.tex',
  'custom-step14-heading.tex',
  'custom-step14-keepfromtoc.tex',
  'custom-step14-parag.tex',
  'custom-step14-subsec.tex',
  'custom-step14-subsect.tex',
  'custom-step14-textblock.tex',
  'date-step12-datetime2-engb.tex',
  'date-step12-eukdate.tex',
  'date-step12-isodate.tex',
  'date-step12-scrtime-12h.tex',           // \thistime stays Raw without the ambient date profile
  'date-step12-scrtime.tex',
  'date-step12-time.tex',
  'endnotes-step10.tex',
  'textpos-step11.tex',
  'title-step13-standard-en.tex',
  'title-step13-standard-mixed.tex',
  'title-step13-standard-zh.tex',
  'title-step13-titling-en.tex',
  'title-step13-titling-mixed.tex',
  'title-step13-titling-zh.tex',
  'toc-lof-lot.tex',
  'toc-step9-titletoc.tex',
  'xelatex-2b/comment-artikel3.tex',       // real CTAN document kept byte-identical
  'xelatex-2b/memoir-appendix.tex',        // appendices/subappendices need the memoir class context
  'xelatex-2b/memoir-book.tex',
  'xelatex-2b/step11-tufte-book.tex',      // \sidenote bodies stay Raw without a margin-note editor
  'xelatex-2b/step11-tufte-handout.tex',   // same Raw sidenote boundary
  'xelatex-2b/step11-tufte-sidenote.tex',  // bbox fixture: the sidenote line itself is Raw
  'xelatex-2b/step12-listpen.tex',         // listpen commands stay Raw; the list itself is editable
  'xelatex-2b/step12-multivol.tex',        // \makevolume stays Raw around editable chapters
  'xelatex-2b/step12-memsty.tex',          // showtitle needs the memsty provider, Raw here
  'xelatex-2b/step13-articleside.tex',     // articleside needs the tcolorbox definition provider
  'xelatex-2b/step13-envfullwidth.tex',    // EnvFullwidth needs the exam class provider
  'xelatex-2b/step13-vplace.tex',          // vplace needs the memoir class provider
  'xelatex-3e/fancyvrb-step5-box.tex',
  'xelatex-3e/step10/step10-computercode-pagebreak.tex',
  'xelatex-3e/step10/step10-computercode.tex',
  'xelatex-3e/step10/step10-lcode.tex',
  'xelatex-3e/step10/step10-lstcode-lstoutput.tex',
  'xelatex-3e/step11/step11-noverb.tex',
  'xelatex-3e/step11/step11-strings.tex',
  'xelatex-3e/step12/step12-raw.tex',
  'xelatex-3e/step15/e163-lverbatim-unresolved.tex',
  'xelatex-3e/step15/e658-xverbatim.tex',
  'xelatex-3e/step15/e773-programlisting.tex',
  'xelatex-3e/step15/e793-sourcecodeframe.tex',
  'xelatex-3e/step15/p415-fancyvrb-ex.tex',
  'xelatex-3e/step15/p980-programsp.tex',
  'xelatex-3e/step15/raw-matrix.tex',
]);
const EXPECTED_RAW = new Set([
  'tex-compat/macros/macros-local-scope.tex',      // group-scoped \renewcommand semantics
  'tex-compat/macros/macros-preservation.tex',     // user macro invocations outside the model
  'custom-step14-mysection.tex',                   // memoir lcode example with typo
  'custom-step14-outline.tex',                     // outline example source
  'custom-step14-overlay.tex',                     // seminar example, Raw by provider context
  'custom-step14-para.tex',                        // provider unresolved in project chain
  'custom-step14-prepareformargin.tex',            // KOMA local example, Raw
  'titlepage-textpos-step11.tex',                  // titlepage-level textpos sample
  'xelatex-2b/letter-valid.tex',                   // \letter env needs the scrlttr2 class to leave Raw
  'xelatex-2b/letter-version.tex',
  'xelatex-2b/letter-visualize.tex',
  'xelatex-2b/letter-komaold.tex',
  'xelatex-2b/letter-komaold-sections.tex',
  'xelatex-2b/step12-memlays.tex',                 // layout diagram macros stay Raw
  'xelatex-2b/step13-articleside-corpus.tex',      // corpus instances need their tcolorbox definition
  'xelatex-2b/step13-tcolorbox.doc.magazine.tex',  // CTAN magazine fragment stays Raw without tcolorbox.tex
  'xelatex-2b/step13-vplace-corpus.tex',           // lcode/showtitle samples stay Raw without memsty
  'chinese/block-2d-collcell-raw.tex',             // unknown collectcell display macro stays Raw
  'chinese/block-2d-desctabular.tex',              // standalone sample lacks scrguide.cls
  'chinese/block-2d-tabls-makecell.tex',            // pinned TeX package combination fails
  'chinese/block-2d-tabu-longtabu-x.tex',          // pinned TeX package combination fails
  'chinese/block-2d-tabu-negative.tex',            // pinned tabu rejects this negative X coefficient
  'chinese/block-2d-tabu-rowcolor.tex',            // row paint requires the unsupported package path
  'chinese/block-2d-tabu-spread-x.tex',            // pinned tabu rejects spread with X
  'chinese/block-2d-tabu-vertical.tex',            // unsupported X vertical alignment
  'chinese/block-2d-threeparttable-raw.tex',       // nested unsupported table content
  'xelatex-3d/execution/external.tex',
  'xelatex-3d/execution/fitting.tex',
  'xelatex-3d/execution/listing.tex',
  'xelatex-3d/other-providers/floatrow.tex',
  'xelatex-3d/other-providers/memoir.tex',
  'xelatex-3d/other-providers/thmtools.tex',
  'xelatex-3d/poster-magazine/poster.tex',
  'xelatex-3d/raster/clipping.tex',
  'xelatex-3e/listings-languages.tex',
]);

// The XeLaTeX corpus uses the same definition-aware path as the editor.
// The remaining fixtures exercise the engine-neutral fallback.
function corpusNodes(label, parsed) {
  if (!/^(?:chinese|xelatex-(?:2c|3[cdef]))\//.test(label) && label !== 'xelatex-extabular.tex')
    return parsed.blocks.flatMap(raw => importBlocks(raw));
  const environmentDefinitions = loadEnvironmentDefinitions(parsed.start);
  let colors = colorContext(parsed.start, environmentDefinitions.packages);
  return parsed.blocks.flatMap(block => {
    const nodes = importBlocks(block, {engine: 'xelatex', environmentDefinitions, colors});
    colors = bodyColorContext(block, colors);
    return nodes;
  });
}

const fixtures = resolve('tests/fixtures');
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

test('every corpus fixture keeps its documented handling tier', () => {
  const tiers = {structured: 0, mixed: 0, raw: 0};
  const mismatches = [];
  for (const file of walk(fixtures)) {
    const label = relative(fixtures, file).replace(/\\/g, '/');
    const source = readFileSync(file, 'utf8');
    const parsed = parseDocument(source) ?? parseDocument(source, {fragment: true});
    assert.ok(parsed, label + ': parses');
    const nodes = corpusNodes(label, parsed);
    if (['xelatex-3e/minted-step6.tex', 'xelatex-3e/minted2-step6.tex', 'xelatex-3e/step15/raw-minted2.tex'].includes(label)) {
      assert.ok(nodes.some(node => node.type === 'codeBlock' && node.attrs?.listingProfile?.kind === 'minted'),
        label + ': the literal body is editable');
    }
    if (label === 'source-fidelity/adjacent-minipage.tex') {
      const box = nodes.find(node => node.attrs?.latexEnvironment === 'minipage');
      assert.equal(box?.attrs.atomicBox, true);
      assert.equal(box?.attrs.environmentSource.source.trim(), '\\begin{minipage}{\\linewidth}Text\\end{minipage}');
      assert.ok(nodes.some(node => node.attrs?.indent === false), 'keeps the authored noindent');
    }
    const raw = nodes.filter(node => node.type === 'raw').length;
    const tier = raw === 0 ? 'structured' : raw === nodes.length ? 'raw' : 'mixed';
    tiers[tier]++;
    const expected = EXPECTED_MIXED.has(label) ? 'mixed' : EXPECTED_RAW.has(label) ? 'raw' : 'structured';
    if (tier !== expected) mismatches.push(label + ': expected ' + expected + ', got ' + tier);
  }
  assert.deepEqual(mismatches, [], 'corpus fixtures keep their documented handling tier');
  assert.equal(tiers.raw, EXPECTED_RAW.size, 'the fully-Raw set is exactly the documented one');
  assert.equal(tiers.mixed, EXPECTED_MIXED.size, 'the mixed set is exactly the documented one');
  console.log('corpus tiers: ' + JSON.stringify(tiers));
});

test('structured fixtures expose the node kinds the matrix promises', () => {
  const kinds = new Set();
  for (const file of walk(fixtures)) {
    const source = readFileSync(file, 'utf8');
    const parsed = parseDocument(source) ?? parseDocument(source, {fragment: true});
    for (const node of parsed.blocks.flatMap(raw => importBlocks(raw))) collect(node);
    function collect(node) {
      kinds.add(node.type);
      for (const child of node.content ?? []) collect(child);
    }
  }
  for (const required of ['paragraph', 'heading', 'table', 'documentImage', 'mathBlock', 'raw']) {
    assert.ok(kinds.has(required), 'corpus exercises ' + required);
  }
  console.log('node kinds seen across the corpus: ' + [...kinds].sort().join(', '));
});
