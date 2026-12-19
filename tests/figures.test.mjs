import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {imageWidthPattern} from '../apps/web/latex/images.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import * as assets from '../apps/web/src/editor/project-assets.js';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/academic-figures.json',import.meta.url),'utf8'));
const parse=source=>{const nodes=importBlocks(source);assert.equal(nodes.length,1);assert.equal(nodes[0].type,'documentImage');return nodes[0];};
const apply=(source,edits)=>edits.toReversed().reduce((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source);
const wrap=body=>'\\begin{document}\r\nBefore.\n\n'+body+'\r\n\nAfter.\n\\end{document}\r\n';
const doc=source=>({type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)});

test('synthetic fixture contains 11 figures',()=>assert.equal(fixture.figures.length,11));
for(const entry of fixture.figures)test('synthetic figure at line '+entry.line,()=>{
  const node=parse(entry.source);
  for(const key of ['path','width','caption','label'])assert.equal(node.attrs[key],entry[key]);
  assert.equal(node.attrs.placement,'H');assert.equal(node.attrs.align,'center');assert.equal(node.attrs.figure,true);
  assert.equal(serialize(node),entry.source);assert.equal(serialize(JSON.parse(JSON.stringify(node))),entry.source);
});
for(const width of ['\\linewidth','\\textwidth','0.6\\textwidth','.8\\linewidth','1\\linewidth','6cm','12.5mm','72pt'])test('figure width '+width,()=>{
  const source='\\begin{figure}[!htbp]\\centering\\includegraphics[width='+width+']{plots/a.png}\\caption{A}\\label{fig:a}\\end{figure}';
  assert.ok(imageWidthPattern.test(width));assert.equal(parse(source).attrs.width,width);assert.equal(serialize(parse(source)),source);
});
test('balanced multiline caption, comments, optional caption and mixed EOL survive',()=>{
  const source='  \\begin{figure*}[htbp]\r\n% \\end{figure*}\n\\centering\r\n\\includegraphics\n[width={\\textwidth}]\r\n{figures/a.png}\n\\caption[Short {]}]{Long \\textbf{bold \\{x\\}}\r\n$y_{i}$ 95\\%}\n\\label{fig:a}\r\n\\end{figure*} \n';
  const node=parse(source);assert.equal(node.attrs.caption,'Long \\textbf{bold \\{x\\}}\r\n$y_{i}$ 95\\%');
  assert.equal(node.attrs.width,'\\textwidth');assert.equal(serialize(node),source);
});
test('figure metadata order and starred caption preserve original bytes',()=>{
  const source=String.raw`\begin{figure}[H]\caption*{A {nested} caption}\label{f}\includegraphics{a.png}\raggedleft\end{figure}`;
  const node=parse(source);assert.equal(node.attrs.align,'right');assert.equal(node.attrs.caption,'A {nested} caption');assert.equal(serialize(node),source);
});
test('unsupported and malformed figures stay Raw without interpreting nested images',()=>{
  for(const source of [
    String.raw`\begin{figure}\begin{minipage}{.5\linewidth}\includegraphics{a.png}\end{minipage}\end{figure}`,
    String.raw`\begin{figure}\includegraphics{a.png}\includegraphics{b.png}\end{figure}`,
    String.raw`\begin{figure}\mystyle{\caption{fake}}\includegraphics{a.png}\end{figure}`,
    String.raw`\begin{figure}\includegraphics{a.png}\caption{unclosed\end{figure}`,
    String.raw`\begin{figure}\includegraphics{a.png}\end{table}`,
    String.raw`\begin{figure}\includegraphics{a.png}`,
  ]){const nodes=importBlocks(source);assert.equal(nodes[0].type,'raw');assert.equal(serialize(nodes[0]),source);}
});
test('neighbor edits retain all 11 figures byte for byte',()=>{
  const source=wrap(fixture.figures.map(f=>f.source).join('\r\n\n')),document=doc(source),projection=sourceProjection(source,document);
  assert.equal(document.content.filter(n=>n.type==='documentImage').length,11);
  document.content[0].content[0].text='Edited.';
  assert.equal(apply(source,richSourceChanges(projection,document)),source.replace('Before.','Edited.'));
});
test('editing figure width and nested caption patches only their arguments',()=>{
  const body=fixture.figures[0].source.replaceAll('\n','\r\n'),source=wrap(body),document=doc(source),projection=sourceProjection(source,document);
  const image=document.content.find(n=>n.type==='documentImage');assert.ok(image);
  image.attrs.width='\\textwidth';image.attrs.caption=String.raw`Updated \textbf{caption}`;
  const expected=source.replace('0.6\\linewidth','\\textwidth').replace(fixture.figures[0].caption,image.attrs.caption);
  assert.equal(apply(source,richSourceChanges(projection,document)),expected);
  assert.equal(serialize(image),body.replace('0.6\\linewidth','\\textwidth').replace(fixture.figures[0].caption,image.attrs.caption));
});
test('unsafe figure edits cannot discard protected source',()=>{
  const source=wrap(fixture.figures[0].source),document=doc(source),projection=sourceProjection(source,document);
  document.content.find(n=>n.type==='documentImage').attrs.caption='broken {';
  assert.equal(richSourceChanges(projection,document),null);
});
test('changing width preserves braces, spacing and comments around the dimension',()=>{
  const source='\\begin{figure}[H]\n\\includegraphics[width={ 0.5\\linewidth % keep this comment\r\n}]{a.png}\n\\end{figure}';
  const node=parse(source);node.attrs.width='\\textwidth';
  assert.equal(serialize(node),source.replace('0.5\\linewidth','\\textwidth'));
});
test('adding and removing optional image metadata preserves the remaining source',()=>{
  const source='\\begin{figure}\r\n% keep\n\\includegraphics{a.png}\r\n\\end{figure}';
  const node=parse(source);Object.assign(node.attrs,{placement:'H',width:'6cm',caption:'New caption',label:'fig:new',align:'center',centered:true});
  const updated=serialize(node),reparsed=parse(updated);
  for(const key of ['placement','width','caption','label','align'])assert.equal(reparsed.attrs[key],node.attrs[key]);
  assert.ok(updated.includes('% keep\n'));
  Object.assign(reparsed.attrs,{placement:null,width:null,caption:null,label:null,align:null,centered:false});
  const removed=serialize(reparsed);assert.ok(removed.includes('% keep\n'));
  assert.equal(parse(removed).attrs.path,'a.png');assert.equal(parse(removed).attrs.caption,null);
});
test('project image resources resolve exact and extensionless paths without inventing assets',()=>{
  assert.equal(typeof assets.resolveImageAsset,'function');assets.clearProjectAssets();
  assert.equal(assets.resolveImageAsset('figures/a'),null);
  const png=new Blob(['png'],{type:'image/png'});assets.rememberAsset('figures/a.png',png);
  assert.equal(assets.resolveImageAsset('figures/a.png'),png);assert.equal(assets.resolveImageAsset('figures/a'),png);
  assert.equal(assets.resolveImageAsset('a.png'),null);
  assets.rememberAsset('figures/a.jpg',new Blob(['jpg'],{type:'image/jpeg'}));
  assert.equal(assets.resolveImageAsset('figures/a'),null,'ambiguous resources must not be guessed');
  assets.clearProjectAssets();assert.equal(assets.resolveImageAsset('figures/a.png'),null);
});
test('resource listeners refresh attached images and clear on project changes',()=>{
  assert.equal(typeof assets.onAssetsChanged,'function');let changes=0;
  const dispose=assets.onAssetsChanged(()=>changes++);assets.rememberAsset('a.png',new Blob(['a']));assets.clearProjectAssets();
  assert.equal(changes,2);dispose();assets.rememberAsset('b.png',new Blob(['b']));assert.equal(changes,2);assets.clearProjectAssets();
});
test('active project images resolve in the editor and standalone attachments return on close',()=>{
  assets.clearProjectAssets();
  const standalone=new Blob(['standalone'],{type:'image/png'});
  assets.rememberAsset('a.png',standalone);
  const png=new Uint8Array([137,80,78,71]);
  const plot={id:'plot',path:'figures/a.png',kind:'image',bytes:png,missing:false};
  const project={files:new Map([
    ['figures/a.png',plot],
    ['main.tex',{kind:'tex',path:'main.tex',bytes:new Uint8Array(),missing:false}],
    ['notes.txt',{kind:'resource',path:'notes.txt',bytes:new Uint8Array(),missing:false}],
  ])};
  let changes=0;const dispose=assets.onAssetsChanged(()=>changes++);
  assets.setProjectAssets(project);
  assert.equal(changes,1);
  assert.equal(assets.resolveImageAsset('a.png'),null,'standalone attachments do not leak into the project');
  const file=assets.resolveImageAsset('figures/a.png');
  assert.ok(file instanceof File);
  assert.equal(file.name,'a.png');assert.equal(file.type,'image/png');assert.equal(file.size,png.length);
  assert.equal(assets.resolveImageAsset('figures/a'),file);
  assert.equal(assets.resolveImageAsset('notes.txt'),null);
  assets.setProjectAssets(project);
  assert.equal(changes,1,'unchanged project files keep the same asset');
  assert.equal(assets.resolveImageAsset('figures/a.png'),file);
  plot.bytes=new Uint8Array([1,2]);
  assets.setProjectAssets(project);
  assert.equal(changes,2);assert.notEqual(assets.resolveImageAsset('figures/a.png'),file);
  const local=new Blob(['local'],{type:'image/png'});
  assets.rememberAsset('local.png',local);
  project.files.delete('figures/a.png');
  assets.setProjectAssets(project);
  assert.equal(assets.resolveImageAsset('figures/a.png'),null,'removed project images stop resolving');
  assert.equal(assets.resolveImageAsset('local.png'),local,'project-session assets survive a file sync');
  assets.setProjectAssets(null);
  assert.equal(assets.resolveImageAsset('figures/a.png'),null);
  assert.equal(assets.resolveImageAsset('local.png'),null);
  assert.equal(assets.resolveImageAsset('a.png'),standalone,'standalone attachments return after the project closes');
  dispose();assets.clearProjectAssets();
});
test('subfigures keep their [pos] alignment, {width} and per-subfigure label',()=>{
  const source='\\begin{figure}[htbp]\n\\centering\n'
    +'\\begin{subfigure}[t]{0.48\\textwidth}\n\\centering\n\\includegraphics{a.png}\n\\caption{Left}\n\\label{sub:a}\n\\end{subfigure}\\hfill\n'
    +'\\begin{subfigure}{0.32\\linewidth}\n\\centering\n\\includegraphics{b.png}\n\\end{subfigure}\n'
    +'\\caption{Both}\n\\label{fig:both}\n\\end{figure}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'subfigures');
  const children=nodes[0].content;
  assert.equal(children.length,2);
  assert.equal(children[0].attrs.pos,'t');
  assert.equal(children[0].attrs.width,'0.48\\textwidth');
  assert.equal(children[0].attrs.label,'sub:a');
  assert.equal(children[1].attrs.pos,'c','missing [pos] defaults to centered');
  assert.equal(children[1].attrs.width,'0.32\\linewidth');
  const tex=serialize(nodes[0]);
  assert.ok(tex.includes('\\begin{subfigure}[t]{0.48\\textwidth}'));
  assert.ok(tex.includes('\\begin{subfigure}{0.32\\linewidth}'),'the centered default omits [c]');
  assert.ok(tex.includes('\\label{sub:a}'));
  assert.ok(tex.includes('\\includegraphics[width=\\linewidth]{a.png}'),'subfigure graphics fill the box width');
  assert.ok(tex.includes('\\end{subfigure}\\hfill'),'an explicit separator is preserved');
  const unspaced=JSON.parse(JSON.stringify(nodes[0]));delete unspaced.attrs.spacing;
  assert.ok(serialize(unspaced).includes('\\end{subfigure}\\quad'),'the default subfigure gap is \\quad');
  const reparsed=importBlocks(tex)[0];
  assert.equal(reparsed.content[0].attrs.pos,'t');
  assert.equal(reparsed.content[0].attrs.width,'0.48\\textwidth');
  assert.equal(reparsed.content[0].attrs.label,'sub:a');
});
test('imports and exports subfigures containing tikz and circuitikz',()=>{
  const source='\\begin{figure}\n\\centering\n'
    +'\\begin{subfigure}[t]{0.48\\textwidth}\n\\centering\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\caption{Tik}\n\\end{subfigure}\\quad\n'
    +'\\begin{subfigure}{0.32\\textwidth}\n\\centering\n\\begin{circuitikz}\n\\draw (0,0) to[R] (2,0);\n\\end{circuitikz}\n\\caption{Circuit}\n\\end{subfigure}\n'
    +'\\caption{Both}\n\\end{figure}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'subfigures');
  const children=nodes[0].content;
  assert.equal(children.length,2);
  assert.ok(children[0].attrs.tikzSource.includes('\\begin{tikzpicture}'));
  assert.equal(children[0].attrs.pos,'t');
  assert.equal(children[0].attrs.width,'0.48\\textwidth');
  assert.equal(children[0].attrs.caption,'Tik');
  assert.ok(children[1].attrs.tikzSource.includes('\\begin{circuitikz}'));
  assert.equal(children[1].attrs.pos,'c');
  assert.equal(children[1].attrs.width,'0.32\\textwidth');
  const tex=serialize(nodes[0]);
  assert.ok(tex.includes('\\begin{subfigure}[t]{0.48\\textwidth}'));
  assert.ok(tex.includes('\\begin{tikzpicture}'));
  assert.ok(tex.includes('\\begin{circuitikz}'));
  assert.ok(tex.includes('\\caption{Tik}'));
  assert.ok(!tex.includes('\\includegraphics'));
  const reparsed=importBlocks(tex)[0];
  assert.equal(reparsed.type,'subfigures');
  assert.ok(reparsed.content[0].attrs.tikzSource.includes('\\begin{tikzpicture}'));
  assert.equal(reparsed.content[0].attrs.pos,'t');
});
test('imports a single tikz figure as a document image',()=>{
  const source='\\begin{figure}[H]\n\\centering\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\caption{Single}\n\\end{figure}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'documentImage');
  assert.equal(nodes[0].attrs.figure,true);
  assert.equal(nodes[0].attrs.placement,'H');
  assert.ok(nodes[0].attrs.tikzSource.includes('\\begin{tikzpicture}'));
  assert.equal(nodes[0].attrs.caption,'Single');
  const tex=serialize(nodes[0]);
  assert.ok(tex.includes('\\begin{figure}[H]'));
  assert.ok(tex.includes('\\begin{tikzpicture}'));
  assert.ok(tex.includes('\\caption{Single}'));
});
test('multiline tikz captions keep nested braces, math and label',()=>{
  const source='\\begin{figure}[H]\n\\centering\n\\begin{tikzpicture}\n% axis comment\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n'
    +'\\caption{Long {nested} caption $a\\times b$\n\tsecond line \\{brace\\}}\n\\label{fig:t}\n\\end{figure}';
  const node=parse(source);
  assert.equal(node.attrs.tikzSource,'\\begin{tikzpicture}\n% axis comment\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}','only the float commands are removed');
  assert.equal(node.attrs.caption,'Long {nested} caption $a\\times b$\n\tsecond line \\{brace\\}');
  assert.equal(node.attrs.captionNumbered,true);
  assert.equal(node.attrs.captionPosition,'below');
  assert.equal(node.attrs.label,'fig:t');
  const tex=serialize(node);
  assert.ok(tex.includes('\\caption{Long {nested} caption $a\\times b$\n\tsecond line \\{brace\\}}'));
  const again=parse(tex);
  assert.equal(again.attrs.caption,node.attrs.caption);
  assert.equal(again.attrs.tikzSource,node.attrs.tikzSource);
  assert.equal(again.attrs.label,'fig:t');
  assert.equal(again.attrs.captionPosition,'below');
});
test('multiline wrapfigure captions round-trip',()=>{
  const source='\\begin{wrapfigure}{r}{0.4\\textwidth}\n\\centering\n\\includegraphics[width=3cm]{a.png}\n'
    +'\\caption{Long {nested}\nsecond $w_1$}\n\\label{fig:w}\n\\end{wrapfigure}';
  const nodes=importBlocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'documentImage');
  assert.equal(nodes[0].attrs.wrap,true);
  assert.equal(nodes[0].attrs.caption,'Long {nested}\nsecond $w_1$');
  assert.equal(nodes[0].attrs.label,'fig:w');
  const again=importBlocks(serialize(nodes[0]))[0];
  assert.equal(again.type,'documentImage');
  assert.equal(again.attrs.caption,nodes[0].attrs.caption);
  assert.equal(again.attrs.label,'fig:w');
});
test('optional caption short titles are stored and patched locally',()=>{
  for(const source of [
    '\\begin{figure}[H]\n\\centering\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\caption[Short]{Long}\n\\end{figure}',
    '\\begin{wrapfigure}{r}{0.4\\textwidth}\n\\includegraphics[width=3cm]{a.png}\n\\caption[Short]{Long}\n\\end{wrapfigure}',
    '\\begin{figure}[H]\n\\centering\n\\begin{subfigure}{0.4\\textwidth}\n\\includegraphics[width=3cm]{a.png}\n\\caption[Short]{Child}\n\\end{subfigure}\n\\caption{Group}\n\\end{figure}',
  ]) {
    const nodes=importBlocks(source);
    assert.equal(nodes[0].type==='documentImage'||nodes[0].type==='subfigures',true);
    const title=nodes[0].type==='subfigures'?nodes[0].content[0]:nodes[0];
    assert.equal(title.attrs.captionShort,'Short');
    title.attrs.captionShort='Edited';
    assert.ok(serialize(nodes[0]).includes('\\caption[Edited]{'));
  }
});
test('unclosed tikz caption arguments stay Raw',()=>{
  const source='\\begin{figure}[H]\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\caption{unclosed\n\\end{figure}';
  const nodes=importBlocks(source);
  assert.equal(nodes[0].type,'raw');
  assert.equal(serialize(nodes[0]),source);
});

// Step 14: real corpus subsets must reach an import/export/reimport fixed
// point, and Raw figures must export byte-identically twice.
const corpus=JSON.parse(readFileSync(new URL('./fixtures/block-2e-step14/corpus-figures.json',import.meta.url),'utf8'));
const corpusImport=entry=>importBlocks(entry.source,{engine:'xelatex',
  environmentDefinitions:parseEnvironmentDefinitions(entry.preamble)})[0];
const editableKeys=['caption','captionEnabled','captionNumbered','captionShort','captionCommand','captionPosition',
  'label','placement','path','width','height','totalheight','scale','keepAspect','keepaspectratio','angle','origin',
  'trim','viewport','bb','clip','align','centered','figure','sideways','sidecap','sidecapEnvironment','sidecapRelWidth',
  'sidecapVpos','floatEnvironment','floatStarred','wrap','wrapKind','wrapSide','wrapPosition','wrapLogicalSide',
  'wrapMovable','wrapWidth','wrapOverhang','wrapLines'];
for(const entry of corpus.cases)test('corpus figure fixed point: '+entry.id,()=>{
  const node=corpusImport(entry);assert.equal(node.type,entry.kind);
  if(entry.kind==='raw'){
    assert.equal(serialize(node),entry.source);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))),entry.source,'Raw exports are byte-identical twice');
    return;
  }
  const exported=serialize(node);
  if(entry.starred)assert.match(exported,/\\begin\{(?:figure|table)\*\}/,entry.id+' keeps the starred float');
  const again=importBlocks(exported,{engine:'xelatex',
    environmentDefinitions:parseEnvironmentDefinitions(entry.preamble)})[0];
  assert.equal(again.type,node.type);
  for(const key of editableKeys)assert.deepEqual(again.attrs[key]??null,node.attrs[key]??null,entry.id+': '+key);
  assert.equal(serialize(again),exported,entry.id+' second export is a fixed point');
});

test('corpus figure attribute edits patch one span through source-sync',()=>{
  const entry=corpus.cases.find(candidate=>candidate.id==='figure-geometry');
  const definitions=parseEnvironmentDefinitions(entry.preamble);
  const text='\\begin{document}\n'+entry.source+'\n\\end{document}\n';
  const doc={type:'doc',content:parseDocument(text).blocks.flatMap(block=>
    importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions}))};
  const projection=sourceProjection(text,doc);
  assert.ok(projection);
  for(const [key,value] of [['caption','Edited 中文 caption'],['captionShort','Short 2'],
    ['label','fig:local'],['placement','htbp'],['path','figures/local.png'],['width','0.75\\textwidth']]){
    const next=structuredClone(doc);next.content[0].attrs[key]=value;
    const edits=richSourceChanges(projection,next);
    assert.ok(edits&&edits.length===1,entry.id+' '+key+' is a single source span');
    const applied=edits.toReversed().reduce((text,edit)=>
      text.slice(0,edit.from)+edit.insert+text.slice(edit.to),
      '\\begin{document}\n'+entry.source+'\n\\end{document}\n');
    assert.ok(applied.includes(value),entry.id+' '+key+' inserts its value');
    assert.ok(applied.includes('\\includegraphics'));
    assert.ok(applied.includes('\\end{figure}'));
    if(key!=='label')assert.ok(applied.includes('\\label{fig:geom}'),entry.id+' keeps the label');
    if(key!=='caption')assert.ok(applied.includes('Geometry height keepaspectratio 中文'),entry.id+' keeps the caption');
    if(key!=='path')assert.ok(applied.includes('{a}'),entry.id+' keeps the path');
  }
});

test('corpus subfigure content edit changes only the selected child caption',()=>{
  const entry=corpus.cases.find(candidate=>candidate.id==='figure-subfigure');
  const definitions=parseEnvironmentDefinitions(entry.preamble);
  const text='\\begin{document}\n'+entry.source+'\n\\end{document}\n';
  const doc={type:'doc',content:parseDocument(text).blocks.flatMap(block=>
    importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions}))};
  const next=structuredClone(doc);next.content[0].content[0].attrs.caption='Local child 中文';
  const edits=richSourceChanges(sourceProjection(text,doc),next);
  assert.ok(edits&&edits.length===1);
  const applied=edits.toReversed().reduce((value,edit)=>
    value.slice(0,edit.from)+edit.insert+value.slice(edit.to),text)
    .replace('\\begin{document}\n','').replace('\n\\end{document}\n','');
  assert.equal(applied,entry.source.replace('One subone.','Local child 中文'));
});

test('unsafe corpus figure edits do not canonicalize the source',()=>{
  const entry=corpus.cases.find(candidate=>candidate.id==='figure-long-multiline');
  const definitions=parseEnvironmentDefinitions(entry.preamble);
  const text='\\begin{document}\n'+entry.source+'\n\\end{document}\n';
  const doc={type:'doc',content:parseDocument(text).blocks.flatMap(block=>
    importBlocks(block,{engine:'xelatex',environmentDefinitions:definitions}))};
  const next=structuredClone(doc);next.content[0].attrs.caption='broken {';
  assert.equal(richSourceChanges(sourceProjection(text,doc),next),null);
  assert.equal(serialize(corpusImport(entry)),entry.source);
});
