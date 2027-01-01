import assert from 'node:assert/strict';
import test from 'node:test';
import {nativeAttachedSnapshot,nativeProjectSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {suppliedBibliography} from '../apps/web/src/typesetting/rtex/supplied-bibliography.mjs';
import {luaCtexCompiler} from '../apps/web/src/typesetting/rtex/lua-ctex-compiler.mjs';
import {resolveEngine} from '../apps/web/src/typesetting/engine-resolution.mjs';

const root='\\documentclass{article}\n\\usepackage{graphicx}\n\\graphicspath{{figures/}}\n\\begin{document}\n';
const doc=body=>root+body+'\n\\end{document}';
const entries=data=>Object.entries(data).map(([path,text])=>[path,new Blob([text])]);
const snapshot=async(body,data,engine='xelatex')=>(await nativeAttachedSnapshot(doc(body),entries(data),{engine})).files.map(f=>f.path);
test('D11 standalone child images inherit the main graphics path and driver',async()=>{
  for(const engine of ['xelatex','lualatex']){
    const files=await snapshot('\\input{one}',{'one.tex':'\\includegraphics{p}','figures/p.png':'x','figures/p.pdf':'y'},engine);
    assert.deepEqual(files,['figures/p.pdf','one.tex']);
  }
});
test('D12 a missing graphic must not stage and traverse unrelated TeX files',async()=>{
  for(const engine of ['xelatex','lualatex']){
    const forbidden={size:0,arrayBuffer(){throw Error('read a non-graphic dependency');}};
    const {files}=await nativeAttachedSnapshot(doc('\\includegraphics{plot}'),[['plot.tex',forbidden]],{engine});
    assert.deepEqual(files,[]);
  }
});
test('D13 normalized project-relative paths reach the staged file',async()=>{
  const source=doc('\\input{folder/one}').replace('\\begin',
    '\\usepackage{biblatex}\n\\addbibresource{folder/../refs.bib}\n\\addbibresource{../escape.bib}\n\\begin');
  const data=entries({'folder/one.tex':'text','refs.bib':'refs','escape.bib':'outside'});
  const {files}=await nativeAttachedSnapshot(source,data,{engine:'xelatex'});
  assert.deepEqual(files.map(file=>file.path),['folder/one.tex','refs.bib']);
});
test('D14 explicit graphics extension order does not stage another candidate',async()=>{
  const source=root.replace('\\begin','\\DeclareGraphicsExtensions{.pdf}\n\\begin')+'\\includegraphics{p}\\end{document}';
  const assets=entries({'p.png':'unused','figures/p.pdf':'used'});
  const {files}=await nativeAttachedSnapshot(source,assets,{engine:'xelatex'});
  assert.deepEqual(files.map(f=>f.path),['figures/p.pdf']);
});
test('D15 snapshot cache must not return old text after draft ownership changes to binary',async()=>{
  const main={path:'main.tex',id:'m',draft:'root',kind:'tex'};
  const item={path:'local.sty',id:'s',kind:'resource',draft:'draft',bytes:new Uint8Array([65])};
  const project={mainFileId:'m',files:new Map([[main.path,main],[item.path,item]]),adapter:{read:async()=>item.bytes}};
  await nativeProjectSnapshot(project,{useModelAssets:true});
  item.draft=null;
  const result=await nativeProjectSnapshot(project,{useModelAssets:true});
  assert.deepEqual(result.files.find(f=>f.path===item.path).bytes,[65]);
});
test('D16 canonical Unicode aliases cannot coexist in a portable native snapshot',async()=>{
  const files=new Map(['main.tex','é.tex','e\u0301.tex'].map(path=>[path,{path,id:path,kind:'tex',draft:'ok'}]));
  await assert.rejects(nativeProjectSnapshot({files,mainFileId:'main.tex',adapter:{read(){}}}),/duplicate/i);
});
test('D17 a staged attachment must not collide with the reserved main entry',async()=>{
  await assert.rejects(snapshot('\\input{MAIN.tex}',{'MAIN.tex':'other'}),/duplicate|conflict/i);
});
const records='\\begin{thebibliography}{1}\n\\bibitem{a} Author.\n\\end{thebibliography}';
const supplied=(source,bbl=records)=>suppliedBibliography({mainFile:'main.tex',source,
  files:[{path:'main.bbl',bytes:[...new TextEncoder().encode(bbl)]}]});
test('D18 supplied bibliography does not rewrite a primitive macro body',()=>{
  for(const name of ['def','gdef','edef','xdef']){
    const macro='\\'+name+'\\sample#1{{#1}\\bibliography{example}}';
    const source=macro+'\n\\bibliography{real}';
    const result=supplied(source).compileText(source);
    assert.equal(result.slice(0,macro.length),macro);
    assert.match(result.slice(macro.length),/\\input/);
  }
});
test('D19 a comment banner in the finished bbl cannot suppress real records',()=>{
  const source=doc('\\bibliography{refs}');
  const bbl=('% attribution and license\n').repeat(350)+records;
  assert.match(supplied(source,bbl)?.compileText(source)??'',/\\input/);
});
test('D20 supported CTeX package adaptation preserves a commented line break and UTF-8 offsets',()=>{
  const source='\\documentclass{ctexart}\n\\usepackage% 字节\r\n  {xeCJK}\r\n\\begin{document}文\\end{document}';
  const result=luaCtexCompiler({source,mainFile:'main.tex'})?.compileText(source)??source;
  assert.ok(!result.includes('{xeCJK}'));
  assert.ok(result.includes('% 字节\r\n'));
  assert.equal(result.indexOf('\\begin'),source.indexOf('\\begin'));
  assert.equal(Buffer.byteLength(result),Buffer.byteLength(source));
});
test('D21 nested main directory local package must not be removed from compiler view',()=>{
  const source='\\documentclass{ctexart}\n\\usepackage{xeCJK}\n\\begin{document}文\\end{document}';
  const compiler=luaCtexCompiler({source,mainFile:'paper/main.tex',files:[{path:'paper/xeCJK.sty',bytes:[]}]});
  assert.equal(compiler?.compileText(source)??source,source);
});
test('D22 a local class declaration separated by comment trivia retains CTeX compatibility',()=>{
  const source='\\documentclass% note\n{ctexart}\n\\usepackage{breqn}\n\\begin{document}文\\end{document}';
  assert.ok(luaCtexCompiler({source,mainFile:'main.tex'})?.key);
  const nested={source,mainFile:'paper/main.tex'};
  assert.equal(luaCtexCompiler({...nested,files:[{path:'paper/ctexart.cls'}]}),null);
  assert.equal(luaCtexCompiler({...nested,files:[{path:'paper/lb000.sty'}]}).key,'lb001');
});
test('D23 control: a locally defined latexonly environment may execute its contents',()=>{
  const source='\\usepackage{xeCJK}\n\\newenvironment{latexonly}{}{}\n'+
    '\\begin{document}\\begin{latexonly}\n\\directlua{}\n\\end{latexonly}\\end{document}';
  assert.equal(resolveEngine({source}).reason,'conflict');
});
test('D24 a literal package comment continues across indentation',()=>{
  const source='\\usepackage{xe% continue\r\n   CJK}';
  assert.equal(resolveEngine({source}).resolvedEngine,'xelatex');
});

test('bare input and local graphics declarations select the child image in both engines',async()=>{
  for(const engine of ['xelatex','lualatex']){
    const files=await snapshot('\\input part.tex % note\n\\input \\dynamic\n',{
      'part.tex':'\\graphicspath{{local/}}\\includegraphics{plot.png}',
      'local/plot.png':'wanted','figures/plot.png':'other',
    },engine);
    assert.deepEqual(files,['local/plot.png','part.tex']);
  }
});
test('XeLaTeX follows attached class and style chains once, stopping at endinput',async()=>{
  const source=doc('').replace('{article}','{custom}');
  const data=entries({'custom.cls':'\\LoadClass{base}\\RequirePackage{deps}',
    'base.cls':'\\LoadClass{article}','deps.sty':'\\RequirePackage{helper}',
    'helper.sty':'\\RequirePackage{deps}\\endinput\n\\RequirePackage{unused}','unused.sty':''});
  const {files}=await nativeAttachedSnapshot(source,data,{engine:'xelatex'});
  assert.deepEqual(files.map(f=>f.path),['base.cls','custom.cls','deps.sty','helper.sty']);
});
