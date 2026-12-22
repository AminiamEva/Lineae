import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cropsOutputPage,nativeAttachedSnapshot,nativeProjectSnapshot,withEmptyWritingPaper} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {suppliedBibliography} from '../apps/web/src/typesetting/rtex/supplied-bibliography.mjs';
import {matchingRasterHit,rasterContains,registeredRasterHits,stagedRaster,stagedRasterPath} from '../apps/web/src/typesetting/rtex/raster-assets.mjs';
import {nativeFontFace} from '../apps/web/src/typesetting/rtex/font-collection.mjs';
import {matchObservedDrawingFonts,sameCachedDrawingItems} from '../apps/web/src/typesetting/rtex/cached-drawings.mjs';
import {projectMixedSnapshot,textEdit} from '../apps/web/src/editor/native-text/projection.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';

test('cropped PDF selection only inspects literal declarations in the preamble',()=>{
  for(const preamble of [String.raw`\documentclass[tikz]{standalone}`,String.raw`\usepackage[pdftex,active,tightpage]{preview}`,
    '\\RequirePackage % note\n{graphicx, preview}'])assert.equal(cropsOutputPage(preamble),true);
  for(const source of [String.raw`% \usepackage{preview}`,String.raw`\usepackage[inactive]{preview}`,
    String.raw`\newcommand{\example}{\documentclass{standalone}}`,
    '\\begin{document}\n\\verb|\\usepackage{preview}|'])assert.equal(cropsOutputPage(source),false);
});

test('opening the built-in document sends the native host its exact startup sheet',()=>{
  const expected=DEFAULT_DOCUMENT_SOURCE.replace('\\end{document}','\\thispagestyle{empty}\\null\n\\end{document}');
  assert.equal(expected,readFileSync(new URL('../apps/desktop/src-tauri/src/default-writing-paper.tex',import.meta.url),'utf8'));
  for(const source of [DEFAULT_DOCUMENT_SOURCE,DEFAULT_DOCUMENT_SOURCE.replace('\n\n\\end','\n\n\n\\end')]){
    const snapshot={source,mainFile:'main.tex',signature:source,files:[]};
    const staged=withEmptyWritingPaper(snapshot);
    assert.equal(staged.source,expected);
    assert.equal(staged.signature,source);
    assert.equal(snapshot.source,source);
  }
  const custom=DEFAULT_DOCUMENT_SOURCE.replace('\\usepackage{amsmath}','\\usepackage{amsmath}\n\\AtBeginDocument{Hello}');
  const guarded=withEmptyWritingPaper({source:custom,mainFile:'main.tex',files:[]});
  assert.ok(guarded.source.includes('\\ReadonlyShipoutCounter'));
});

test('empty writing paper preserves authored preamble, dependencies and source bytes',()=>{
  const source=['\\documentclass{book}','\\usepackage[margin=2cm]{geometry}','\\begin{document}',
    '% 只保留注释','','\\end{document} % keep',''].join('\r\n');
  const mainFile='chapters/book.tex',bytes=Array.from(new TextEncoder().encode(source));
  const asset={path:'book.sty',bytes:[32]};
  const snapshot={mainFile,source,signature:'project digest',files:[{path:mainFile,bytes},asset]};
  const paper=withEmptyWritingPaper(snapshot);
  assert.equal(paper.signature,snapshot.signature);
  assert.ok(paper.source.startsWith(source.slice(0,source.lastIndexOf('\\end{document}'))));
  assert.ok(paper.source.includes('\\thispagestyle{empty}\\null'));
  assert.ok(paper.source.endsWith('\r\n\\end{document} % keep\r\n'));
  assert.equal(new TextDecoder().decode(Uint8Array.from(paper.files[0].bytes)),paper.source);
  assert.equal(paper.files[1],asset);
  assert.equal(new TextDecoder().decode(Uint8Array.from(snapshot.files[0].bytes)),source);
  for(const body of ['text','\\input{child}','\\%','\\maketitle']){
    const nonempty={...snapshot,source:source.replace('% 只保留注释',body)};
    assert.equal(withEmptyWritingPaper(nonempty),nonempty);
  }
});

test('native raster commands can only resolve staged PNG and JPEG assets',()=>{
  const path='figures/plot.png';
  const staged=`C:\\Temp\\lineae-native-tex-12345678-${'a'.repeat(32)}-${'b'.repeat(16)}\\figures\\plot.png`;
  const bytes=[137,80,78,71,13,10,26,10];
  const snapshot={files:[{path,bytes},{path:'corrupt.jpg',bytes}]};
  assert.equal(stagedRasterPath(staged),path);
  assert.equal(stagedRaster(snapshot,staged)?.mime,'image/png');
  assert.deepEqual([...stagedRaster(snapshot,`./${path}`).data],bytes);
  for(const reported of ['../figures/plot.png',`C:/${path}`,`/${path}`,`https://example.com/${path}`,'corrupt.jpg']){
    assert.equal(stagedRaster(snapshot,reported),null);
  }
});

test('native image hits follow rotation and scaling from the painter',()=>{
  const image={transform:[0,2,-3,0,50,30],box:[4,5,10,8]};
  assert.equal(rasterContains(image,26,44),true);
  assert.equal(rasterContains(image,36,44),false);
  assert.equal(rasterContains({...image,transform:[0,0,0,0,0,0]},26,44),false);
});

test('registered PDF raster hits retain scoped page-space transforms',()=>{
  const snapshot={files:[{path:'figure.png',bytes:[137,80,78,71,13,10,26,10]}]};
  const display={images_info:{1:{file:'figure.png'},2:{file:'other.png'},3:{file:'figure.png',page:2}},
    other:[['i',1,10,20,50,40]],lines:[{items:[['i',2,30,30,40,40],['i',3,40,40,50,50]]}]};
  const load=file=>stagedRaster(snapshot,file);
  const [hit,...others]=registeredRasterHits(display,load);
  assert.equal(hit.path,'figure.png');
  assert.equal(rasterContains(hit,35,40),true);
  assert.equal(others.length,0);
  const [rotated,plain]=registeredRasterHits({...display,
    other:[['M','save'],['M','set',10,20,'0 1 -1 0'],...display.other],
    lines:[{items:[['M','restore'],...display.other]}]},load);
  assert.equal(rasterContains(rotated,30,-10),true);
  assert.equal(rasterContains(rotated,35,40),false);
  assert.deepEqual(plain,hit);
  assert.deepEqual(registeredRasterHits({...display,other:[['M','matrix',0,0,'0 1 -1 0'],...display.other]},load),[]);
  assert.deepEqual(registeredRasterHits({...display,other:[['M','save'],...display.other]},load),[]);
});

test('observed PDF drawing ownership keeps the original cached box and all neighboring operators',()=>{
  const original=[['u','cached_picture','1 100 200 30 40'],['r',100,245,40,1]];
  const observed=[['l',0,'data'],['l',0,'data'],['r',100,245,40,1]];
  const drawing={box:[100,200,30,40]};
  assert.equal(sameCachedDrawingItems(original,observed,[drawing]),true);
  assert.equal(sameCachedDrawingItems(original,observed,[]),false);
  assert.equal(sameCachedDrawingItems(original,observed,[drawing,drawing]),false);
  assert.equal(sameCachedDrawingItems(original,[...observed.slice(0,2),['r',100,246,40,1]],[drawing]),false);
});

test('picture observation maps engine font IDs only when complete descriptors and glyph coordinates agree',()=>{
  const make=(id,size,position)=>({
    fonts:{[id]:{id,filename:'/font.otf',subfont:1,size,extend:1000,slant:0,squeeze:1000}},
    other:[],lines:[{items:[['g',id,65,37,position,42]]}],
  });
  const original=make(1,655360,24);
  const map=matchObservedDrawingFonts(original,make(9,655360,24));
  assert.deepEqual(map,original);
  assert.equal(matchObservedDrawingFonts(original,make(9,655361,24)),null);
  const shifted=matchObservedDrawingFonts(original,make(9,655360,25));
  assert.equal(sameCachedDrawingItems(original.lines[0].items,shifted.lines[0].items,[]),false);
});

test('native font extraction follows LuaTeX face numbers and rejects malformed offsets',()=>{
  const collection=new Uint8Array(85),view=new DataView(collection.buffer);
  view.setUint32(0,0x74746366);
  view.setUint32(4,0x00010000);
  view.setUint32(8,2);
  for(const [index,offset,tableAt,value] of [[0,20,76,123],[1,48,80,231]]){
    view.setUint32(12+index*4,offset);
    view.setUint32(offset,0x4f54544f);
    view.setUint16(offset+4,1);
    view.setUint32(offset+12,0x6e616d65);
    view.setUint32(offset+20,tableAt);
    view.setUint32(offset+24,4);
    view.setUint32(tableAt,value);
  }
  assert.deepEqual(nativeFontFace(collection,0),nativeFontFace(collection,1));
  const second=new DataView(nativeFontFace(collection,2).buffer);
  assert.equal(second.getUint32(20),28);
  assert.equal(second.getUint32(28),231);
  assert.throws(()=>nativeFontFace(collection,3),/collection face/);
  view.setUint32(68,83);
  assert.throws(()=>nativeFontFace(collection,2),/table range/);
});

test('a standalone snapshot stages only the transitive references already attached',async()=>{
  const root='\\documentclass{article}\n\\input{chapter}\n\\includegraphics{figures/chart}';
  const chapter=new Blob(['\\bibliography{refs}']);
  const attachments=[
    ['chapter.tex',chapter],['figures/chart.png',new Blob([Uint8Array.of(7,8)])],
    ['refs.bib',new Blob(['@article{one}'])],['unrelated.tex',new Blob(['ignore'])],
  ];
  const snapshot=await nativeAttachedSnapshot(root,attachments);
  assert.deepEqual(snapshot.files.map(file=>file.path),['chapter.tex','figures/chart.png','refs.bib']);
  assert.deepEqual(snapshot.files[1].bytes,[7,8]);
  const reordered=await nativeAttachedSnapshot(root+'\nUnrelated edit',attachments.toReversed());
  assert.equal(reordered.dependencySignature,snapshot.dependencySignature);
  assert.notEqual(reordered.signature,snapshot.signature);
  assert.deepEqual((await nativeAttachedSnapshot(root,[])).files,[]);
});

test('LuaLaTeX stages attached graphics using its driver and graphicspath',async()=>{
  const source=String.raw`\documentclass{ctexbook}
\usepackage{graphicx}
\graphicspath{{figures/}}
\begin{document}
\includegraphics{sphere-octant.png}
\includegraphics{chart}
\end{document}
`;
  const icon=new Blob([Uint8Array.of(7,8)]);
  const ignored={size:0,arrayBuffer(){throw Error('unexpected read');}};
  const attachments=[
    ['figures/sphere-octant.png',icon],['figures/chart.pdf',icon],
    ['figures/chart.png',ignored],['other/sphere-octant.png',ignored],
  ];
  const snapshot=await nativeAttachedSnapshot(source,attachments,{engine:'lualatex'});
  assert.deepEqual(snapshot.files.map(file=>file.path),['figures/chart.pdf','figures/sphere-octant.png']);
  assert.equal(snapshot.source,source);
});
test('XeLaTeX stages attached styles without reading external or dynamic package paths',async()=>{
 const source='\\input{chapter/intro}\n\\usepackage{/absolute}\n\\usepackage{\\dynamic}';
 let reads=0;
 const forbidden={size:0,arrayBuffer(){reads++;throw Error('unexpected read');}};
 const style='\\ProvidesPackage{PaperStyle}';
 const attachments=[['chapter/intro.tex',new Blob(['\\RequirePackage{PaperStyle}'])],
  ['chapter/PaperStyle.sty',new Blob([style])],['PaperStyle.sty',forbidden],['absolute.sty',forbidden]];
 const snapshot=await nativeAttachedSnapshot(source,attachments,{engine:'xelatex'});
 assert.deepEqual(snapshot.files.map(file=>file.path),['chapter/intro.tex','chapter/PaperStyle.sty']);
 assert.equal(decode(snapshot.files.at(-1).bytes),style);
 assert.equal(snapshot.source,source);
 assert.equal(reads,0);
 assert.deepEqual((await nativeAttachedSnapshot(source,attachments,{engine:'lualatex'})).files.map(file=>file.path),['chapter/intro.tex']);
});

const encode = text => new TextEncoder().encode(text);
const decode = bytes => new TextDecoder('utf-8', {ignoreBOM:true}).decode(new Uint8Array(bytes));

function model(records) {
  const disk = new Map(), reads = [];
  const files = new Map(records.map(([path, draft, saved = draft, kind = path.endsWith('.tex') ? 'tex' : 'resource']) => {
    disk.set(path, typeof saved === 'string' ? encode(saved) : new Uint8Array(saved ?? []));
    return [path, {id:path, path, kind, draft, saved, dirty:draft !== saved, bytes:disk.get(path)}];
  }));
  const project = {files, mainFileId:records[0][0], pendingOperation:Promise.resolve(),
    adapter:{root:'C:\\private\\user\\project', async read(path) {
      reads.push(path);
      if (!disk.has(path)) throw new Error('C:\\private\\user\\project\\' + path);
      return disk.get(path);
    }}};
  return {project, disk, reads};
}

test('preserves nested main path, every unsaved text draft, and original asset bytes without writes', async () => {
  const source = '\ufeff\\documentclass{article}\r\n\\input{../chapters/one}\r\n';
  const {project, reads} = model([
    ['docs/paper.tex', source, 'old main'],
    ['chapters/one.tex', '\\cite{new}', 'old chapter'],
    ['refs/library.bib', '@book{new,title={Draft}}', '@book{old}', 'bib'],
    ['styles/local.sty', '\\newcommand\\draft{yes}', 'old style'],
    ['figures/chart.pdf', null, [0, 255, 13, 10, 128], 'pdf'],
  ]);
  const before = structuredClone([...project.files]);
  const snapshot = await nativeProjectSnapshot(project);
  assert.equal(snapshot.mainFile, 'docs/paper.tex');
  assert.equal(snapshot.source, source);
  assert.deepEqual(snapshot.files.map(file => file.path), [
    'chapters/one.tex', 'docs/paper.tex', 'figures/chart.pdf', 'refs/library.bib', 'styles/local.sty',
  ]);
  for (const file of snapshot.files) {
    const draft = project.files.get(file.path).draft;
    if (typeof draft === 'string') assert.equal(decode(file.bytes), draft);
  }
  assert.deepEqual(snapshot.files.find(file => file.path.endsWith('.pdf')).bytes, [0, 255, 13, 10, 128]);
  assert.deepEqual(reads, ['figures/chart.pdf']);
  assert.deepEqual([...project.files], before);
  assert.ok(!JSON.stringify(snapshot).includes('private'));
});

test('fresh asset reads and dependency edits change a stable order-independent signature', async () => {
  const {project, disk} = model([
    ['main.tex', '\\input{chapter}'],
    ['chapter.tex', 'chapter'],
    ['figure.png', null, [1, 2, 3], 'image'],
  ]);
  const initial = await nativeProjectSnapshot(project);
  project.files = new Map([...project.files].reverse());
  assert.deepEqual(await nativeProjectSnapshot(project), initial);
  project.files.get('chapter.tex').draft = 'unsaved chapter';
  const changed = await nativeProjectSnapshot(project);
  assert.notEqual(changed.signature, initial.signature);
  disk.set('figure.png', new Uint8Array([1, 2, 4]));
  assert.notEqual((await nativeProjectSnapshot(project)).signature, changed.signature);
  project.mainFileId = 'chapter.tex';
  assert.equal((await nativeProjectSnapshot(project)).mainFile, 'chapter.tex');
  assert.notEqual((await nativeProjectSnapshot(project)).signature, changed.signature);
});

test('previewing another complete TeX file changes only the compilation entry',async()=>{
  const root='\\begin{document}\nMain.\n\\end{document}\n';
  const notes='\\begin{document}\nNotes.\n\\end{document}\n';
  const {project}=model([['main.tex',root],['notes/notes.tex',notes]]);
  const original=await nativeProjectSnapshot(project);
  const direct=await nativeProjectSnapshot(project,{entryFileId:'notes/notes.tex'});
  assert.equal(project.mainFileId,'main.tex');
  assert.equal(direct.mainFile,'notes/notes.tex');
  assert.equal(direct.source,notes);
  assert.deepEqual(direct.files,original.files);
  assert.notEqual(direct.dependencySignature,original.dependencySignature);
});

test('a detached fragment inherits the project preamble and keeps its native editing offsets',async()=>{
  const start='\\documentclass{article}\r\n\\usepackage{amsmath}\r\n\\begin{document}\r\n';
  const root=start+'Main.\r\n\\end{document}\r\n',fragment='Notes $x$ and prose.';
  const {project}=model([['main.tex',root],['notes/notes.tex',fragment]]);
  const options={entryFileId:'notes/notes.tex',wrapFragment:true};
  const snapshot=await nativeProjectSnapshot(project,options);
  assert.equal(snapshot.source,start+fragment+'\r\n\\end{document}\r\n');
  assert.equal(decode(snapshot.files.find(file=>file.path==='main.tex').bytes),root);
  const observed=projectMixedSnapshot({...snapshot,editablePaths:new Set(['notes/notes.tex'])});
  const [paragraph]=observed.paragraphs,[formula]=observed.formulas;
  assert.equal(paragraph.source,fragment);
  assert.equal(paragraph.from16,0);
  assert.equal(formula.from16,fragment.indexOf('$')+1);
  assert.equal(formula.filePath,'notes/notes.tex');
  assert.ok(observed.projection.startsWith(start));
  assert.equal(textEdit(observed,{paragraph,from16:0,to16:0,insert:'Draft '}).source,'Draft '+fragment);
  assert.equal(project.files.get('notes/notes.tex').draft,fragment);
  project.files.get('notes/notes.tex').draft='Updated '+fragment;
  const next=await nativeProjectSnapshot(project,options);
  assert.notEqual(snapshot.signature,next.signature);
  assert.equal(snapshot.dependencySignature,next.dependencySignature);
});
test('live typing may use the explicitly refreshed model asset snapshot without disk I/O',async()=>{
  const {project,reads}=model([['main.tex','main'],['image.png',null,[1,2,3],'image']]);
  const first=await nativeProjectSnapshot(project,{useModelAssets:true});
  assert.deepEqual(reads,[]);
  project.files.get('main.tex').draft='changed main source';
  const typed=await nativeProjectSnapshot(project,{useModelAssets:true});
  assert.equal(typed.dependencySignature,first.dependencySignature);
  assert.notEqual(typed.signature,first.signature);
  assert.equal(typed.files.find(file=>file.path==='image.png').bytes,first.files.find(file=>file.path==='image.png').bytes);
  project.files.get('image.png').bytes=new Uint8Array([1,2,4]);
  const second=await nativeProjectSnapshot(project,{useModelAssets:true});
  assert.notEqual(second.signature,first.signature);
});

test('omits VCS, hidden caches, checkpoints and build outputs but retains bibliography and local packages', async () => {
  const {project, reads} = model([
    ['main.tex', 'main'],
    ['.git/config', null, [1]],
    ['.lineae-state-session.json', null, [2]],
    ['nested/.cache/item', null, [3]],
    ['build/main.pdf', null, [4]],
    ['nested/dist/main.js', null, [5]],
    ['node_modules/package/index.js', null, [6]],
    ['main.aux', null, [7]],
    ['main.synctex.gz', null, [8]],
    ['main.run.xml', null, [9]],
    ['refs.bbl', null, [10]],
    ['local.cls', null, [11]],
    ['main.pdf', null, [12]],
  ]);
  assert.deepEqual((await nativeProjectSnapshot(project)).files.map(file => file.path),
    ['local.cls', 'main.pdf', 'main.tex', 'refs.bbl']);
  assert.deepEqual(reads, ['local.cls', 'main.pdf', 'refs.bbl']);
});
test('comprehensive native compilation can retain explicit generated graphics and external-reference inputs',async()=>{
  const {project}=model([['main.tex','main'],['build/diagram.pdf',null,[1]],
    ['external.aux',null,[2]],['.git/config',null,[3]]]);
  assert.deepEqual((await nativeProjectSnapshot(project,{includeGeneratedInputs:true})).files.map(file=>file.path),
    ['build/diagram.pdf','external.aux','main.tex']);
});

test('bounds file count, individual UTF-8 source size and total bytes', async () => {
  const {project} = model([['main.tex', '文'], ['image.png', null, [1, 2, 3]]]);
  await assert.rejects(nativeProjectSnapshot(project, {maxFiles:1}), /too many files/);
  await assert.rejects(nativeProjectSnapshot(project, {maxSourceBytes:2}), /source exceeds/);
  const larger=model([['main.tex','a'],['image.png',null,[1,2,3]]]).project;
  await assert.rejects(nativeProjectSnapshot(larger, {maxFileBytes:2}), /file exceeds/);
  await assert.rejects(nativeProjectSnapshot(project, {maxTotalBytes:5}), /total byte/);
  await assert.rejects(nativeProjectSnapshot(project, {maxFiles:5000}), /Invalid snapshot limit/);
  assert.equal((await nativeProjectSnapshot(project, {maxFiles:2, maxSourceBytes:3, maxTotalBytes:6})).files.length, 2);
});

test('rejects unsafe, noncanonical and case-colliding paths without exposing roots', async () => {
  for (const path of ['../outside.sty', '/private/file', 'C:\\private\\file', 'nested/../file.sty']) {
    const {project, reads} = model([['main.tex', 'main'], [path, null, [1]]]);
    await assert.rejects(nativeProjectSnapshot(project), error => !error.message.includes('private'));
    assert.deepEqual(reads, []);
  }
  const {project} = model([['main.tex', 'main'], ['MAIN.tex', 'duplicate']]);
  await assert.rejects(nativeProjectSnapshot(project), /Duplicate/);
});

test('adapter link/read failures fail closed and redact filesystem error details', async () => {
  const {project, disk} = model([['main.tex', 'main'], ['linked.sty', null, [1]]]);
  disk.delete('linked.sty');
  await assert.rejects(nativeProjectSnapshot(project), {message:'Could not read project snapshot file: linked.sty'});
});

test('waits for existing model operations and rejects edits racing asset reads', async () => {
  const {project} = model([['main.tex', 'before'], ['image.png', null, [1]]]);
  project.pendingOperation = Promise.resolve().then(() => { project.files.get('main.tex').draft = 'after operation'; });
  assert.equal((await nativeProjectSnapshot(project)).source, 'after operation');
  const read = project.adapter.read;
  project.adapter.read = async path => {
    project.files.get('main.tex').draft = 'during read';
    return read(path);
  };
  await assert.rejects(nativeProjectSnapshot(project), /Project changed/);
});

test('requires a selected TeX main and preserves recovered missing-file drafts', async () => {
  const {project, disk} = model([['main.tex', 'recovered'], ['chapter.tex', 'recovered child']]);
  project.files.get('main.tex').missing = true;
  disk.clear();
  assert.equal((await nativeProjectSnapshot(project)).source, 'recovered');
  project.mainFileId = null;
  await assert.rejects(nativeProjectSnapshot(project), /TeX main/);
});

test('rejects membership changes while reading instead of sending a partial project', async () => {
  const {project} = model([['main.tex', 'main'], ['image.png', null, [1]]]);
  const read = project.adapter.read;
  project.adapter.read = async path => {
    project.files.set('added.tex', {id:'added', path:'added.tex', kind:'tex', draft:'added'});
    return read(path);
  };
  await assert.rejects(nativeProjectSnapshot(project), /Project changed/);
});
test('repeated images match the measured page box after the paint transformation',()=>{
  const display={images_info:{1:{file:'plot.png'}},other:[
    ['i',1,10,10,10,10],['M','save'],['M','set',50,60,'2 0 0 2'],['i',1,50,50,10,10],['M','restore'],
  ]};
  const hits=registeredRasterHits(display,()=>true);
  assert.equal(matchingRasterHit(hits,'plot.png',[50,40,20,20]),hits[1]);
  assert.equal(matchingRasterHit(hits,'plot.png',[50,50,10,10]),null);
  assert.equal(matchingRasterHit([hits[1],hits[1]],'plot.png',[50,40,20,20]),null);
});

test('image matching accepts the measured rounding in a LuaLaTeX graphics matrix',()=>{
  const hit={path:'plot.png',transform:[.7472,0,0,.7472,2473030.6624,2373622.3712],
    box:[9782558,7810567,1578762,1578762]};
  const observed=[9782558,8209694,1179648,1179635];
  assert.equal(matchingRasterHit([hit],'plot.png',observed),hit);
  assert.equal(matchingRasterHit([hit],'plot.png',[observed[0]+100,...observed.slice(1)]),null);
});
test('a published bibliography is a compiler-only input with stable editor offsets',async()=>{
  const records='\\begin{thebibliography}{1}\n\\bibitem{a} Author.\n\\end{thebibliography}';
  const text='\\documentclass{article}\r\n\\begin{document}\r\n中文\\cite{a}.\r\n'+
    '% \\bibliography{wrong}\r\n\\verb|\\bibliography{wrong}|\\bibliography{paper}\r\nAfter.\\end{document}\r\n';
  const snapshot=await nativeAttachedSnapshot(text,[['paper.bbl',new Blob([records])]],{filename:'paper.tex'});
  const compiler=suppliedBibliography(snapshot);
  const source=compiler.compileText(text);
  assert.match(source,/\\input +\{lb0\.ltx\}/);
  assert.ok(source.includes('% \\bibliography{wrong}\r\n\\verb|\\bibliography{wrong}|'));
  assert.equal(Buffer.byteLength(source.slice(0,source.indexOf('After'))),Buffer.byteLength(text.slice(0,text.indexOf('After'))));
  assert.equal(source.indexOf('After'),text.indexOf('After'));
  assert.deepEqual(source.match(/\r\n/g),text.match(/\r\n/g));
  assert.deepEqual(compiler.files,[snapshot.files[0],{path:'lb0.ltx',bytes:snapshot.files[0].bytes}]);
  assert.equal(snapshot.files[0].path,'paper.bbl');
  assert.equal(snapshot.source,text);
  assert.equal(suppliedBibliography({...snapshot,files:[...snapshot.files,{path:'paper.bib',bytes:[]}]}),null);
  assert.equal(compiler.compileText('\\newcommand{\\example}{\\bibliography{paper}}'),'\\newcommand{\\example}{\\bibliography{paper}}');
  for(const math of [
    '\\begin{tabular}{cc}\n$61$ & $$ \\\\\n$59$ & $-$\n\\end{tabular}',
    '\\[\\begin{cases*}2m & if $m<n$ \\\\ 2n & otherwise\\end{cases*}\\]',
  ]){
    const before=math+'\n\\bibliography{refs}';
    assert.equal(compiler.compileText(before),math+'\n'+compiler.compileText('\\bibliography{refs}'));
  }
  const nested={...snapshot,bibliographyPath:undefined,mainFile:'chapters/book.tex',
    files:[{path:'chapters/book.bbl',bytes:snapshot.files[0].bytes},{path:'chapters/LB0.ltx',bytes:[]},
      {path:'chapters/book.tex',bytes:Array.from(new TextEncoder().encode(text))}]};
  const view=suppliedBibliography(nested);
  assert.equal(view.files.at(-1).path,'lb1.ltx');
  assert.equal(new TextDecoder().decode(Uint8Array.from(view.files[2].bytes)),view.compileText(text));
});

test('CTeX Lua compiler preserves source addresses across package compatibility edits',async()=>{
  const {luaCtexCompiler}=await import('../apps/web/src/typesetting/rtex/lua-ctex-compiler.mjs');
  const source=String.raw`\documentclass{ctexart}
\usepackage{breqn}
\usepackage{xeCJK}
\begin{document}
正文\verb|\usepackage{xeCJK}|
\end{document}`;
  const snapshot={source,mainFile:'main.tex',files:[]};
  const compiler=luaCtexCompiler(snapshot),result=compiler.compileText(source);
  assert.equal(result.indexOf('正文'),source.indexOf('正文'));
  assert.equal(result.slice(result.indexOf('正文')),source.slice(source.indexOf('正文')));
  assert.ok(result.includes('{'+compiler.key+'}'));
  assert.equal(compiler.files.at(-1).path,compiler.key+'.sty');
  assert.equal(luaCtexCompiler({...snapshot,source:source.replace('ctexart','article')}),null);
  assert.equal(snapshot.files.length,0);
});

test('empty code listings receive renderer-only writing paper',()=>{
  for(const environment of ['lstlisting','verbatim']){
    const source='\\documentclass{article}\n\\usepackage{listings}\n\\begin{document}\n'+
      '\\begin{'+environment+'}\n  \n\\end{'+environment+'}\n\\end{document}\n';
    const snapshot={source,signature:source,mainFile:'main.tex',files:[]};
    const paper=withEmptyWritingPaper(snapshot);
    assert.match(paper.source,/\\thispagestyle\{empty\}\\null/);
    assert.equal(paper.signature,source);
    assert.equal(snapshot.source,source);
    const literal={...snapshot,source:source.replace('\n  \n','\n% literal\n')};
    assert.equal(withEmptyWritingPaper(literal),literal);
  }
});
