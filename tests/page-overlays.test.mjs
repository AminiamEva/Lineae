// Step 11: textpos absolute/overlay, background pages=some and pagecolor are
// page objects. These tests pin the source model: coordinates come from the
// paper (module) origin, editable textblock bodies keep every parameter byte,
// and every unmodelled overlay command stays Raw.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {
  readOverlayProfile,textblockMetrics,overlayEvent,resolvePageOverlays,
} from '../apps/web/latex/page-overlays.mjs';

const A4_WIDTH_PT=597.50787,A4_HEIGHT_PT=845.04684;

function imported(source){
  const parsed=parseDocument(source);
  assert.ok(parsed,'fixture parses');
  const environmentDefinitions=loadEnvironmentDefinitions(parsed.start);
  return {parsed,environmentDefinitions,
    nodes:parsed.blocks.flatMap(block=>importBlocks(block,{engine:'xelatex',environmentDefinitions}))};
}

function textOf(node){
  return node?.text ?? (node?.content??[]).map(textOf).join('');
}

test('textpos absolute uses the default paper grid, not body margins',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[a4paper,margin=20mm]{geometry}
\usepackage[absolute,overlay]{textpos}
\begin{document}
\begin{textblock}{10}[0,0](4,2.5)
Body
\end{textblock}
\end{document}
`;
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.equal(profile.textpos.loaded,true);
  assert.equal(profile.textpos.absolute,true);
  assert.equal(profile.textpos.overlay,true);
  assert.deepEqual(profile.textpos.grid,{offsetX:0,offsetY:0,columns:16,rows:16});
  const metrics=textblockMetrics(['10','0,0','4,2.5',''],profile.textpos,A4_WIDTH_PT,A4_HEIGHT_PT);
  assert.ok(metrics);
  assert.ok(Math.abs(metrics.widthPt-10*A4_WIDTH_PT/16)<1e-6);
  assert.ok(Math.abs(metrics.xPt-4*A4_WIDTH_PT/16)<1e-6);
  assert.ok(Math.abs(metrics.yPt-2.5*A4_HEIGHT_PT/16)<1e-6);
});

test('textpos reads explicit TPGrid, textblockorigin and textblock* lengths',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[absolute,overlay]{textpos}
\TPGrid[10pt,20pt]{8}{10}
\textblockorigin{3pt}{4pt}
\begin{document}
\end{document}
`;
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.deepEqual(profile.textpos.grid,{offsetX:10,offsetY:20,columns:8,rows:10});
  assert.deepEqual(profile.textpos.origin,{x:3,y:4});
  const metrics=textblockMetrics(['2cm','1,1','500,700','*'],profile.textpos,A4_WIDTH_PT,A4_HEIGHT_PT);
  assert.ok(metrics);
  assert.ok(Math.abs(metrics.widthPt-2*72.27/2.54)<1e-3);
  assert.equal(metrics.referenceH,1);
  assert.equal(metrics.referenceV,1);
});

test('textblock is an editable source-backed container when absolute+overlay',()=>{
  const environment=String.raw`\begin{textblock}{10}[0,0](4,2.5)
First 涓枃 paragraph.
\end{textblock}`;
  const source=String.raw`\documentclass{article}
\usepackage[absolute,overlay]{textpos}
\begin{document}
${environment}
\end{document}
`;
  const {nodes}=imported(source);
  assert.equal(nodes.length,1);
  const node=nodes[0];
  assert.equal(node.type,'blockquote');
  assert.equal(node.attrs.latexEnvironment,'textblock');
  assert.deepEqual(node.attrs.environmentParameters,['10','0,0','4,2.5','']);
  assert.equal(serialize(node).trim(),environment);
  node.content[0].content[0].text='Edited 涓枃 paragraph.';
  const edited=serialize(node).trim();
  assert.equal(edited,environment.replace('First 涓枃 paragraph.','Edited 涓枃 paragraph.'));
  // Every box parameter survives the local edit.
  assert.match(edited,/^\\begin\{textblock\}\{10\}\[0,0\]\(4,2\.5\)/);
});

test('textblock stays Raw without absolute+overlay or with non-literal parameters',()=>{
  const cases=[
    ['\\usepackage{textpos}','\\begin{textblock}{10}[0,0](4,2.5)\nBody\n\\end{textblock}'],
    ['\\usepackage[absolute]{textpos}','\\begin{textblock}{10}[0,0](4,2.5)\nBody\n\\end{textblock}'],
    ['\\usepackage[absolute,overlay]{textpos}','\\begin{textblock}{\\width}[0,0](4,2.5)\nBody\n\\end{textblock}'],
    ['\\usepackage[absolute,overlay]{textpos}','\\begin{textblock}{10}[0,0](\\x,2.5)\nBody\n\\end{textblock}'],
  ];
  for(const [preamble,block] of cases){
    const source='\\documentclass{article}\n'+preamble+'\n\\begin{document}\n'+block+'\n\\end{document}\n';
    const {nodes}=imported(source);
    const raw=nodes.find(node=>node.type==='raw');
    assert.ok(raw,preamble+' '+block);
    assert.equal(raw.attrs.source.trim(),block);
  }
});

test('unmodelled background and textpos commands stay byte-exact Raw',()=>{
  for(const block of ['\\backgroundsetup{contents=Draft,color=blue}', '\\SetBgContents{Watermark}', '\\TPoptions{showboxes}', '\\textblockcolour{red}']){
    const source='\\documentclass{article}\n\\usepackage{background}\\usepackage{textpos}\n\\begin{document}\n'+block+'\n\\end{document}\n';
    const {nodes}=imported(source);
    const raw=nodes.find(node=>node.type==='raw');
    assert.ok(raw,block);
    assert.equal(raw.attrs.source.trim(),block);
  }
});

test('background pages=some only marks explicit pages and firstpage',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[pages=some]{background}
\backgroundsetup{contents=MARK,color=black,opacity=1,angle=0,scale=1}
\begin{document}
One
\BgThispage
Two
\clearpage
Three
\NoBgThispage
Four
\end{document}
`;
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.equal(profile.background.loaded,true);
  assert.equal(profile.background.pages,'some');
  assert.equal(profile.background.setup.contents,'MARK');
  assert.notEqual(profile.background.color,null);
  const pages=resolvePageOverlays(profile,[
    {kind:'background',page:0},
    {kind:'nobackground',page:2},
  ],4);
  assert.deepEqual(pages.map(page=>page.background),[true,false,false,false]);
  const first=resolvePageOverlays({...profile,background:{...profile.background,firstpage:true}},[],3);
  assert.deepEqual(first.map(page=>page.background),[true,false,false]);
});

test('background pages=all paints every page but NoBgThispage suppresses one',()=>{
  const source='\\documentclass{article}\n\\usepackage{background}\n\\begin{document}\nX\n\\end{document}\n';
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.equal(profile.background.pages,'all');
  const pages=resolvePageOverlays(profile,[{kind:'nobackground',page:1}],3);
  assert.deepEqual(pages.map(page=>page.background),[true,false,true]);
});

test('pagecolor is stateful from its page onward and nopagecolor clears it',()=>{
  const source=String.raw`\documentclass{article}
\usepackage{xcolor}
\usepackage{pagecolor}
\begin{document}
X
\end{document}
`;
  const start=parseDocument(source).start;
  const profile=readOverlayProfile(start);
  assert.equal(profile.pageColor,null);
  const yellow=overlayEvent('\\pagecolor{yellow}',profile.colorContext);
  assert.equal(yellow.kind,'pagecolor');
  assert.equal(yellow.color,'#ffff00');
  const pages=resolvePageOverlays(profile,[
    {kind:'pagecolor',page:1,color:'#ffff00'},
    {kind:'nopagecolor',page:3,color:null},
  ],5);
  assert.deepEqual(pages.map(page=>page.color),[null,'#ffff00','#ffff00',null,null]);
  assert.equal(overlayEvent('\\backgroundsetup{contents=X}',profile.colorContext),null);
});

test('preamble pagecolor becomes the initial page background',()=>{
  const source=String.raw`\documentclass{article}
\usepackage{xcolor}
\usepackage{pagecolor}
\pagecolor{yellow}
\begin{document}
X
\end{document}
`;
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.equal(profile.pageColor,'#ffff00');
  const pages=resolvePageOverlays(profile,[],2);
  assert.deepEqual(pages.map(page=>page.color),['#ffff00','#ffff00']);
});

test('pagecolor and BgThispage body commands import as page markers',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[x11names]{xcolor}
\usepackage{pagecolor}
\usepackage[pages=some]{background}
\usepackage[absolute,overlay]{textpos}
\begin{document}
\pagecolor{Yellow1}
Text.
\begin{textblock}{4}[0,0](1,1)
Inner text.
\end{textblock}
\BgThispage
\end{document}
`;
  const {nodes}=imported(source);
  const layout=nodes.filter(node=>node.type==='layoutCommand').map(node=>node.attrs.command);
  assert.ok(layout.some(command=>command.startsWith('\\pagecolor')));
  assert.ok(layout.includes('\\BgThispage'));
  assert.ok(nodes.some(node=>node.type==='blockquote'&&node.attrs.latexEnvironment==='textblock'));
  assert.equal(textOf(nodes.find(node=>node.type==='blockquote')),'Inner text.');
});

test('pagecolor package options set the initial page and nopagecolor target',()=>{
  const source=String.raw`\documentclass{article}
\usepackage[dvipsnames]{xcolor}
\usepackage[pagecolor=Melon,nopagecolor=Gray]{pagecolor}
\begin{document}
X
\end{document}
`;
  const profile=readOverlayProfile(parseDocument(source).start);
  assert.equal(profile.pageColor,'#ff8a80');
  assert.equal(profile.nopageColor,'#808080');
  const pages=resolvePageOverlays(profile,[{kind:'nopagecolor',page:1,color:null}],2);
  assert.deepEqual(pages.map(page=>page.color),['#ff8a80','#808080']);
});

test('draftwatermark projects only literal preamble settings',()=>{
  const preamble='\\documentclass{article}\n\\usepackage[firstpage]{draftwatermark}\n';
  const literal=preamble+'\\SetWatermarkText{\\textsc{Proof}}\n';
  for(const engine of ['xelatex','lualatex']){
    const profile=readOverlayProfile(literal,{engine});
    assert.deepEqual(resolvePageOverlays(profile,[],2).map(page=>page.draftWatermark?.text),['Proof',undefined]);
    assert.equal(readOverlayProfile(literal,{engine,body:'\\SetWatermarkScale{0.7}'}).draftWatermark,null);
    assert.equal(readOverlayProfile(preamble+'\\SetWatermarkText{\\customstamp}',{engine}).draftWatermark,null);
  }
});
