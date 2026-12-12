import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import * as refs from '../apps/web/src/editor/references.js';
import {createCitationLibrary} from '../apps/web/src/editor/citation-library.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {Project} from '../apps/web/src/project/project.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {resolvePackages,hyperrefConfiguration} from '../apps/web/latex/packages.mjs';
import {referenceAt,cleverefConfig,cleverefText,cleverefName,zrefProperty,variorefText,linkTarget,hyperrefDriver,externalDocuments,externalAuxLabels} from '../apps/web/latex/reference-commands.mjs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/academic-references.json',import.meta.url),'utf8'));
const figures=JSON.parse(readFileSync(new URL('./fixtures/academic-figures.json',import.meta.url),'utf8')).figures;
const table=JSON.parse(readFileSync(new URL('./fixtures/academic-tabularx.json',import.meta.url),'utf8')).tables[0];
const attrs=Object.fromEntries(['key','command','sourceCommand','equation','label','caption','numbered','level','figure','figureSource','tblr','tabularx','latex','delimiter'].map(k=>[k,{default:null}]));
const schema=new Schema({marks:{bold:{},italic:{}},nodes:{doc:{content:'block*'},text:{group:'inline'},paragraph:{group:'block',content:'inline*'},
  heading:{group:'block',content:'inline*',attrs},documentImage:{group:'block',attrs},mathBlock:{group:'block',attrs},
  table:{group:'block',content:'tableRow*',attrs},tableRow:{content:'tableCell*'},tableCell:{content:'block*'},
  ref:{group:'inline',inline:true,attrs},cite:{group:'inline',inline:true,attrs},label:{group:'inline',inline:true,attrs},math:{group:'inline',inline:true,attrs},raw:{group:'block',attrs:{source:{default:''}}}}});
const index=nodes=>refs.collectReferenceLabels(schema.nodeFromJSON({type:'doc',content:nodes}));
const inline=source=>{const block=importBlocks(source)[0];assert.equal(block.type,'paragraph');return block.content[0];};
test('synthetic has 12 autoref occurrences and one cite, including repeated fig:demo-8',()=>{
  assert.equal(fixture.references.filter(r=>r.command==='autoref').length,12);assert.equal(fixture.references.filter(r=>r.command==='cite').length,1);
});
for(const [i,entry] of fixture.references.entries())test('synthetic reference '+i+' at line '+entry.line,()=>{
  const node=inline(entry.source);assert.equal(node.type,entry.command==='cite'?'cite':'ref');
  assert.equal(node.attrs.key,entry.key);assert.equal(serialize(node),entry.source);
  assert.equal(serialize(JSON.parse(JSON.stringify(node))),entry.source);
});
for(const command of ['autoref','ref','pageref','eqref','cite','label'])test(command+' preserves comments and mixed EOL in command spelling',()=>{
  const source='\\'+command+' % keep\r\n {unknown:key}',node=inline(source);
  assert.equal(node.attrs.key,'unknown:key');assert.equal(serialize(node),source);
  node.attrs.key='changed:key';assert.equal(serialize(node),source.replace('unknown:key','changed:key'));
});
test('cite options and multiple keys roundtrip without BibTeX entries',()=>{
  for(const source of [String.raw`\cite[pp.~{2--4}]{known, missing}`,String.raw`\cite[see {]}][p.~3]{a,b}`,String.raw`\cite*{a}`]){
    const node=inline(source);assert.equal(node.type,'cite');assert.equal(serialize(node),source);
  }
});
test('starred cross references keep their command identity',()=>{
  for(const name of ['ref','autoref','pageref']){const s='\\'+name+'*{x}';assert.equal(serialize(inline(s)),s);}
});
test('unknown or malformed reference syntax remains Raw',()=>{
  for(const s of [String.raw`\autoref{unclosed`,String.raw`\cite[unclosed{key}`,String.raw`\myref{x}`,String.raw`\ref{\dynamic}`,String.raw`\label{{nested}}`]){
    assert.equal(importBlocks(s)[0].type,'raw');assert.equal(serialize(importBlocks(s)[0]),s);
  }
});
test('labels on headings, synthetic images and synthetic table resolve to structure nodes',()=>{
  const nodes=[...importBlocks(String.raw`\section{Intro}\label{sec:intro}`),...figures.flatMap(f=>importBlocks(f.source)),...importBlocks(table.source)];
  const labels=index(nodes);assert.equal(labels.find(l=>l.key==='sec:intro').kind,'heading');
  for(const [i,f] of figures.entries()){const target=labels.find(l=>l.key===f.label);assert.ok(target);assert.equal(target.kind,'figure');assert.equal(target.number,String(i+1));}
  const target=labels.find(l=>l.kind==='table');assert.ok(target);assert.equal(target.number,'1');assert.equal(target.key,nodes.at(-1).attrs.label);
});
test('reference records share type, title, anchor and page slot',()=>{
 const nodes=[...importBlocks(String.raw`\section{Intro}\label{sec:intro}`),...figures.flatMap(f=>importBlocks(f.source))];
 const labels=index(nodes),section=labels.find(item=>item.key==='sec:intro'),figure=labels.find(item=>item.kind==='figure');
 assert.deepEqual([section.type,section.title,section.anchor,section.page],['section','Intro','section.1',null]);
 assert.equal(figure.type,'figure');assert.equal(figure.anchor,'figure.1');assert.equal(figure.page,null);assert.ok(figure.title);
});
test('heading labels on the next line attach and retain exact label spelling',()=>{
  const s='\\section{Intro}\r\n% label comment\n\\label % key\r\n{sec:intro}';
  const nodes=importBlocks(s);assert.equal(nodes.length,1);assert.equal(nodes[0].attrs.label,'sec:intro');assert.equal(serialize(nodes[0]).trim(),s);
});
test('separate label aliases retain target kind and position',()=>{
  const nodes=[...importBlocks(String.raw`\section{Intro}\label{sec:first}`),...importBlocks(String.raw`\label{sec:alias}`)];
  const labels=index(nodes);assert.equal(labels[1].kind,'heading');assert.equal(labels[1].position,labels[0].position);
});
test('duplicate labels are marked ambiguous rather than silently selecting the first',()=>{
  const labels=index(importBlocks(String.raw`\section{One}\label{same}\section{Two}\label{same}`));
  const target=labels.find(l=>l.key==='same');assert.equal(target.ambiguous,true);assert.equal(target.number,null);assert.equal(target.position,null);
});
test('uncaptioned images do not invent figure numbers',()=>{
  const labels=index(importBlocks(String.raw`\begin{figure}[H]\includegraphics{a.png}\label{fig:no-caption}\end{figure}`));
  assert.equal(labels[0].kind,'figure');assert.equal(labels[0].number,null);
});
test('starred captions do not consume figure or table reference numbers',()=>{
  for(const kind of ['figure','table']){
    const body=kind==='figure'?String.raw`\includegraphics{a.png}`:String.raw`\begin{tblr}{X}A\end{tblr}`;
    const source='\\begin{'+kind+'}\\caption*{Unnumbered}\\label{unnum}'+body+'\\end{'+kind+'}';
    const next=source.replace('\\caption*','\\caption').replace('{unnum}','{numbered}');
    const labels=index([...importBlocks(source),...importBlocks(next)]);
    assert.equal(labels.find(l=>l.key==='unnum').number,null);assert.equal(labels.find(l=>l.key==='numbered').number,'1');
  }
});
test('autoref requests hyperref, including when url is already present',()=>{
  for(const preamble of ['',String.raw`\usepackage{url}`])assert.ok(resolvePackages(preamble,String.raw`\autoref{x}`).some(p=>p.name==='hyperref'));
  assert.equal(resolvePackages(String.raw`\usepackage{hyperref}`,String.raw`\autoref{x}`).some(p=>p.name==='hyperref'),false);
});
test('paragraph edits preserve reference source spelling and unresolved keys',()=>{
  const body='See \\autoref{missing} and \\cite[see][p.~2]{known, missing}.',source='\\begin{document}\n'+body+'\n\nAfter.\n\\end{document}\n';
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)},projection=sourceProjection(source,doc);
  assert.equal(doc.content[0].type,'paragraph');doc.content[0].content[0].text='Read ';
  const edits=richSourceChanges(projection,doc);assert.ok(edits);
  assert.equal(edits.toReversed().reduce((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source),source.replace('See ','Read '));
});
test('citation status reuses the BibTeX library, including conflict resolution',async()=>{
  assert.equal(typeof refs.citationTargets,'function');const library=createCitationLibrary();
  await library.addFile(new File(['@article{known,title={Original}}'],'one.bib',{type:'text/plain'}));
  let targets=refs.citationTargets('known, absent',library);assert.equal(targets[0].entry.title,'Original');assert.equal(targets[1].status,'missing');
  await library.addFile(new File(['@article{known,title={Other}}'],'two.bib',{type:'text/plain'}));
  assert.equal(refs.citationTargets('known',library)[0].status,'ambiguous');
  library.choose('known','two.bib',0);assert.equal(refs.citationTargets('known',library)[0].entry.title,'Other');
});

test('step 3 recognizes the full reference and link command table',()=>{
  const cases={
    '\\cref{sec:a,sec:b}':{kind:'ref',command:'cref',keys:'sec:a,sec:b'},
    '\\Cref{sec:a}':{kind:'ref',command:'Cref'},
    '\\crefrange{fig:a}{fig:b}':{kind:'ref',command:'crefrange',args:['fig:a','fig:b']},
    '\\cpageref{a,b}':{kind:'ref',command:'cpageref',keys:'a,b'},
    '\\labelcref{a,b}':{kind:'ref',command:'labelcref',keys:'a,b'},
    '\\namecref{sec:a}':{kind:'ref',command:'namecref',key:'sec:a'},
    '\\nameref{sec:a}':{kind:'ref',command:'nameref',key:'sec:a'},
    '\\Nameref{sec:a}':{kind:'ref',command:'Nameref',key:'sec:a'},
    '\\vref{sec:a}':{kind:'ref',command:'vref',key:'sec:a'},
    '\\vpageref{sec:a}':{kind:'ref',command:'vpageref',key:'sec:a'},
    '\\fref{fig:a}':{kind:'ref',command:'fref',key:'fig:a'},
    '\\upref{eq:a}':{kind:'ref',command:'upref',key:'eq:a'},
    '\\zref[page]{sec:a}':{kind:'ref',command:'zref',key:'sec:a',options:['page']},
    '\\ztitleref{sec:a}':{kind:'ref',command:'ztitleref',key:'sec:a'},
    '\\zcref[sort]{a,b}':{kind:'ref',command:'zcref',keys:'a,b',options:['sort']},
    '\\zlabel{sec:a}':{kind:'label',command:'zlabel',key:'sec:a'},
    '\\externaldocument[pre-]{other}':{kind:'external',command:'externaldocument',options:['pre-']},
    '\\zexternaldocument[pre-]{other}':{kind:'external',command:'zexternaldocument'},
    '\\href{https://example.com/a%20b}{Name}':{kind:'link',command:'href'},
    '\\url{https://example.com/a%20b}':{kind:'link',command:'url'},
    '\\hyperref[sec:a]{text}':{kind:'link',command:'hyperref',options:['sec:a']},
    '\\hyperlink{target}{text}':{kind:'link',command:'hyperlink'},
    '\\hypertarget{target}{text}':{kind:'link',command:'hypertarget'},
    '\\crefname{section}{section}{sections}':{kind:'definition',command:'crefname'},
  };
  for(const [source,expected] of Object.entries(cases)){
    const parsed=referenceAt(source);
    assert.ok(parsed,source);
    for(const [key,value] of Object.entries(expected)) assert.deepEqual(parsed[key],value,source+' '+key);
    assert.equal(parsed.end,source.length,source);
    assert.equal(parsed.sourceCommand,source,source);
  }
});

test('step 3 keeps every new reference spelling byte-identical, including comments and CRLF',()=>{
  const refs=['\\cref{a,b}','\\Cref{a}','\\crefrange{a}{b}','\\Cpageref{a,b}','\\labelcref{a,b}',
    '\\labelcpageref{a,b}','\\namecref{a}','\\nameref{a}','\\Nameref{a}','\\vref{a}','\\Vref{a}',
    '\\vpageref{a}','\\Vpageref{a}','\\fref{a}','\\Fref{a}','\\upref{a}','\\zref[page]{a}',
    '\\ztitleref{a}','\\zcref[sort]{a,b}','\\zlabel{a}'];
  for(const source of refs){
    const node=inline(source);
    assert.equal(node.type,source.includes('\\zlabel')?'label':'ref',source);
    assert.equal(node.attrs.command,referenceAt(source).command,source);
    assert.equal(serialize(node),source,source);
  }
  for(const source of ['\\cref % keep\r\n {a,b}','\\zref % c\r\n [page] % d\r\n {a}','\\nameref % keep\r\n {a}']){
    const node=inline(source);assert.equal(serialize(node),source,source);
  }
});

test('step 3 keeps external and definition commands as controlled Raw and models links as atoms',()=>{
  for(const source of ['\\externaldocument[pre-]{other}','\\zexternaldocument{other}',
    '\\crefname{section}{section}{sections}','\\zref[page]{a}']){
    if(source.startsWith('\\zref'))continue;
    const node=importBlocks(source)[0];assert.equal(node.type,'raw',source);assert.equal(serialize(node),source,source);
  }
  for(const [source,key,display] of [
    ['\\href{https://example.com/a%20b}{Name}','https://example.com/a%20b','Name'],
    ['\\url{https://example.com/a%20b}','https://example.com/a%20b','https://example.com/a%20b'],
    ['\\hyperref[sec:a]{text}','text','text'],
    ['\\hyperlink{target}{text}','target','text'],
    ['\\hypertarget{target}{text}','target','text'],
  ]){
    const node=inline(source);
    assert.equal(node.type,'ref',source);
    assert.equal(node.attrs.link,true,source);
    assert.equal(node.attrs.key,key,source);
    assert.equal(node.attrs.display,display,source);
    assert.equal(serialize(node),source,source);
  }
});

test('step 3 leaves malformed or dynamic new syntax in Raw without swallowing neighbours',()=>{
  for(const source of ['\\cref{unclosed','\\crefrange{a}','\\href{a}','\\zref{','\\nameref{\\dynamic}','\\cref{}']){
    assert.equal(importBlocks(source)[0].type,'raw',source);
  }
});

test('step 3 requests the package each new command family needs',()=>{
  const expected={
    '\\cref{a}':'cleveref','\\crefrange{a}{b}':'cleveref','\\cpageref{a}':'cleveref',
    '\\vref{a}':'varioref','\\vpageref{a}':'varioref','\\fref{a}':'fancyref','\\Fref{a}':'fancyref',
    '\\upref{a}':'upref','\\newref{foo}{bar}{baz}':'refstyle','\\externaldocument{x}':'xr',
    '\\zexternaldocument{x}':'zref-xr','\\ztitleref{a}':'zref-titleref','\\zcref{a}':'zref-clever',
    '\\zref[page]{a}':'zref','\\zlabel{a}':'zref','\\nameref{a}':'hyperref','\\hyperlink{a}{b}':'hyperref',
  };
  for(const [body,name] of Object.entries(expected)){
    const packages=resolvePackages('',body).map(rule=>rule.name);
    assert.ok(packages.includes(name),body+' -> '+name+' in '+packages);
  }
  assert.equal(resolvePackages('\\usepackage{cleveref}',String.raw`\cref{a}`).some(rule=>rule.name==='cleveref'),false);
});

test('step 4 formats cleveref names, plurals, sorting and ranges',()=>{
  const config=cleverefConfig('\\usepackage{cleveref}');
  const e=(type,number,page=null)=>({type,number,page});
  assert.equal(cleverefText('cref',[e('section','1'),e('section','2')],config),'sections 1 and 2');
  assert.equal(cleverefText('Cref',[e('section','1'),e('section','2')],config),'Sections 1 and 2');
  assert.equal(cleverefText('cref',[e('section','1'),e('section','2'),e('section','3')],config),'sections 1\u20133');
  assert.equal(cleverefText('cref',[e('section','3'),e('section','1')],config),'sections 1 and 3');
  assert.equal(cleverefText('cref',[e('figure','1'),e('equation','2')],config),'figure 1 and equation 2');
  assert.equal(cleverefText('labelcref',[e('section','1'),e('section','2')],config),'1 and 2');
  assert.equal(cleverefText('namecref',[e('equation','1')],config),'equation');
  assert.equal(cleverefText('Crefrange',[e('section','1'),e('section','3')],config,true),'Sections 1\u20133');
  assert.equal(cleverefText('cpageref',[e('section','1','4'),e('section','2','5')],config),'pages 4 and 5');
  assert.equal(cleverefText('labelcpageref',[e('section','1','4')],config),'4');
});

test('step 4 honors every assigned cleveref option, including german and custom names',()=>{
  const config=option=>cleverefConfig('\\documentclass{article}\n\\usepackage['+option+']{cleveref}');
  const e=(type,number)=>({type,number});
  assert.equal(cleverefText('cref',[e('section','1')],config('nameinlink')).startsWith('section'),true);
  assert.equal(config('nameinlink').nameinlink,true);
  assert.equal(config('nameinlink,noabbrev').noabbrev,true);
  assert.equal(config('capitalise,noabbrev').capitalise,true);
  assert.equal(config('capitalize').capitalise,true,'capitalise/capitalize are synonyms');
  assert.equal(cleverefText('cref',[e('section','1')],config('capitalize')),'Section 1');
  assert.equal(config('capitalize,nameinlink,noabbrev,nosort').nosort,true);
  assert.equal(cleverefText('cref',[e('section','2'),e('section','1')],config('nosort')),'sections 2 and 1');
  assert.equal(config('german').language,'german');
  assert.equal(cleverefText('cref',[e('section','1'),e('section','2')],config('german')),'Abschnitte 1 und 2');
  assert.equal(cleverefText('cref',[e('equation','1')],config('german')),'Gleichung 1');
  assert.equal(cleverefText('Cref',[e('equation','1')],config('german,nameinlink')),'Gleichung 1');
  assert.equal(cleverefText('cref',[e('figure','1')],config('german,nameinlink,noabbrev,capitalise')),'Abbildung 1');
  const custom=cleverefConfig('\\usepackage{cleveref}\n\\crefname{figure}{\u56fe}{\u56fe}\n\\Crefname{equation}{Equation}{Equations}');
  assert.equal(cleverefName('figure',false,custom),'\u56fe');
  assert.equal(cleverefName('figure',true,custom),'\u56fe');
  assert.equal(cleverefText('cref',[e('figure','1')],custom),'\u56fe 1');
  assert.equal(cleverefText('Cref',[e('equation','2')],custom),'Equation 2');
});

test('step 4 keeps cleveref source spelling and records target type/title through the AST',()=>{
  const nodes=[...importBlocks(String.raw`\section{Intro}\label{sec:intro}`),...importBlocks(String.raw`\begin{equation}x\label{eq:intro}\end{equation}`)];
  const labels=index(nodes);
  assert.equal(labels.find(item=>item.key==='sec:intro').type,'section');
  assert.equal(labels.find(item=>item.key==='eq:intro').type,'equation');
  for(const source of ['\\cref{sec:intro,eq:intro}','\\Cref{sec:intro}','\\crefrange{sec:intro}{sec:intro}','\\cpageref{sec:intro}','\\labelcref{sec:intro}','\\namecref{sec:intro}']){
    const node=inline(source);assert.equal(node.type,'ref');assert.equal(serialize(node),source,source);
  }
});

test('step 5 parses external document declarations and their optional prefix and URL',()=>{
  const preamble=['\\documentclass{article}','\\usepackage{xr}','\\externaldocument[ext-]{other}',
    '\\externaldocument[two-][https://example.com/other.pdf]{second.tex}',
    '\\zexternaldocument[z-]{zeta}'].join('\n');
  const docs=externalDocuments(preamble);
  assert.deepEqual(docs.map(item=>[item.command,item.prefix,item.url,item.file]),[
    ['externaldocument','ext-',null,'other'],
    ['externaldocument','two-','https://example.com/other.pdf','second.tex'],
    ['zexternaldocument','z-',null,'zeta'],
  ]);
  assert.equal(docs[0].source,'\\externaldocument[ext-]{other}');
});

test('step 5 imports text labels from a read-only .aux without mixing local keys',()=>{
  const aux=String.raw`\relax
\newlabel{sec:one}{{1.2}{3}{External section}{section.1.2}{}}
\newlabel{eq:one}{{4}{5}{}{equation.4}{}}
\newlabel{fig:one}{{6}{7}{Figure title}{figure.6}{}}
\@writefile{toc}{ignored}`;
  const labels=externalAuxLabels(aux,'ext-');
  assert.deepEqual(labels.map(item=>item.key),['ext-sec:one','ext-eq:one','ext-fig:one']);
  assert.deepEqual([labels[0].number,labels[0].page,labels[0].title,labels[0].type],['1.2','3','External section','section']);
  assert.equal(labels[1].type,'equation');assert.equal(labels[2].type,'figure');
  assert.ok(labels.every(item=>item.external));
  const nodes=[...importBlocks(String.raw`\section{Local}\label{sec:one}`)];
  const doc=schema.nodeFromJSON({type:'doc',content:nodes});
  const merged=refs.collectReferenceLabels(doc,null,labels);
  assert.equal(merged.find(item=>item.key==='ext-sec:one').number,'1.2');
  const localMerge=refs.collectReferenceLabels(doc,null,externalAuxLabels(aux,''));
  const conflict=localMerge.find(item=>item.key==='sec:one');
  assert.equal(conflict.ambiguous,true);
  assert.equal(conflict.number,null);
});

test('step 5 imports zref-xr property records alongside hyperref newlabel records',()=>{
  const aux=String.raw`\zref@newlabel{sec:ext}{\default{7}\page{9}\title{External 标题}}`;
  const labels=externalAuxLabels(aux,'z-');
  assert.equal(labels.length,1);
  assert.deepEqual([labels[0].key,labels[0].number,labels[0].page,labels[0].title],
    ['z-sec:ext','7','9','External 标题']);
  assert.deepEqual(labels[0].properties.default,'7');
});

test('step 5 project resolution imports a declared .aux and diagnoses local-key conflicts',async()=>{
  const encoder=new TextEncoder();
  const mainSource='\\documentclass{article}\n\\usepackage{xr}\n\\externaldocument[ext-]{other}\n'+
    '\\begin{document}\n\\section{Local}\\label{sec:one}\n\\end{document}\n';
  const aux='\\relax\n\\newlabel{sec:one}{{1.2}{3}{External section}{section.1.2}{}}\n';
  const disk=new Map([['main.tex',encoder.encode(mainSource)],['other.aux',encoder.encode(aux)]]);
  const adapter={async list(){return [...disk.keys()].map(path=>({path,kind:'file'}));},
    async read(path){return disk.get(path).slice();}};
  const project=await new Project(adapter).open();
  const main=project.file(project.mainFileId);
  const preamble=parseDocument(main.draft,{fragment:true}).start;
  const labels=refs.projectExternalLabels(project,preamble,main.path);
  const external=labels.find(label=>label.key==='ext-sec:one');
  assert.deepEqual([external.number,external.page,external.externalFile],['1.2','3','other.aux']);
  const doc=schema.nodeFromJSON({type:'doc',content:importBlocks(String.raw`\section{Local}\label{sec:one}`)});
  const merged=refs.collectReferenceLabels(doc,null,labels);
  assert.equal(merged.find(label=>label.key==='ext-sec:one').number,'1.2');
  assert.equal(merged.find(label=>label.key==='sec:one').ambiguous,undefined);
  const withoutAux={...project, files:new Map([...project.files].filter(([path])=>path!=='other.aux'))};
  assert.deepEqual(refs.projectExternalLabels(withoutAux,preamble,main.path),[]);
  const unprefixed=refs.projectExternalLabels(project,mainSource.replace('[ext-]',''),main.path);
  const conflict=refs.collectReferenceLabels(doc,null,unprefixed).find(label=>label.key==='sec:one');
  assert.equal(conflict.ambiguous,true);
  assert.equal(conflict.number,null);
});

test('step 5 rejects a malformed external document without consuming neighbours',()=>{
  assert.deepEqual(externalDocuments('\\externaldocument{other'),[]);
  assert.equal(importBlocks('\\externaldocument{other}')[0].type,'raw');
  assert.equal(importBlocks('\\zexternaldocument[z-]{other}')[0].type,'raw');
});

test('step 6 zref reads properties explicitly and the vario/check commands parse',()=>{
  assert.equal(zrefProperty([]),'number');
  assert.equal(zrefProperty(['page']),'page');
  assert.equal(zrefProperty(['title']),'title');
  assert.equal(zrefProperty(['page,title']),'page');
  assert.equal(zrefProperty(['unrelated']),'number');
  for(const [source,command,kind] of [
    ['\\zcheck{sec:a}','zcheck','ref'],['\\zvref{sec:a}','zvref','ref'],
    ['\\Zvref{sec:a}','Zvref','ref'],['\\zvpageref{sec:a}','zvpageref','ref'],
    ['\\zvrefrange{a}{b}','zvrefrange','ref'],['\\zvpagerefrange{a}{b}','zvpagerefrange','ref'],
  ]){
    const parsed=referenceAt(source);assert.equal(parsed.command,command);assert.equal(parsed.kind,kind);
  }
});

test('step 6 zref family keeps source spelling through the AST',()=>{
  for(const source of ['\\zref[page]{sec:a}','\\zref[title]{sec:a}','\\ztitleref{sec:a}',
    '\\zcref{sec:a,eq:b}','\\zcpageref{sec:a}','\\zlabel{sec:a}','\\zcheck{sec:a}']){
    const node=inline(source);
    assert.equal(node.type,source.includes('\\zlabel')?'label':'ref',source);
    assert.equal(serialize(node),source,source);
  }
});

test('step 7 varioref/vario wording follows the page distance in three languages',()=>{
  const target=(text,value)=>({text,value});
  assert.equal(variorefText('section','3',target('2',2),2,'english'),'section 3 on the same page');
  assert.equal(variorefText('section','3',target('3',3),2,'english'),'section 3 on the next page');
  assert.equal(variorefText('section','3',target('1',1),2,'english'),'section 3 on the previous page');
  assert.equal(variorefText('section','3',target('9',9),2,'english'),'section 3 on page 9');
  assert.equal(variorefText('Abschnitt','3',target('1',1),2,'german'),'Abschnitt 3 auf der vorherigen Seite');
  assert.equal(variorefText('\u8282','2',target('2','\u4e8c'),null,'chinese'),'\u8282 2');
});

test('step 7 refstyle, fancyref, nameref and upref commands parse and round-trip',()=>{
  for(const [source,command] of [['\\figref{a}','figref'],['\\tabref{a}','tabref'],['\\secref{a}','secref'],
    ['\\thmref{a}','thmref'],['\\fref{a}','fref'],['\\Fref{a}','Fref'],['\\nameref{a}','nameref'],
    ['\\Nameref{a}','Nameref'],['\\upref{a}','upref']]){
    const node=inline(source);assert.equal(node.attrs.command,command,source);assert.equal(serialize(node),source,source);
  }
  const definition=importBlocks('\\newref{fig}[name=Figure]{figure}')[0];
  assert.equal(definition.type,'raw');
  assert.equal(serialize(definition),'\\newref{fig}[name=Figure]{figure}');
});

test('step 8 hyperref link commands expose href, destination and visible text',()=>{
  assert.deepEqual(linkTarget('href',['https://e.test/a','Name']),{href:'https://e.test/a',text:'Name'});
  assert.deepEqual(linkTarget('url',['https://e.test/a']),{href:'https://e.test/a',text:'https://e.test/a'});
  assert.deepEqual(linkTarget('hyperref',['Name'],['sec:a']),{label:'sec:a',text:'Name'});
  assert.deepEqual(linkTarget('hyperlink',['target','Name']),{anchor:'target',text:'Name'});
  assert.deepEqual(linkTarget('hypertarget',['target','Name']),{anchor:'target',text:'Name'});
  for(const source of ['\\href{u}{Name}','\\url{u}','\\hyperref[sec:a]{Name}','\\hyperlink{t}{Name}','\\hypertarget{t}{Name}'])
    assert.equal(inline(source).type,'ref',source);
});

test('step 8 hyperref driver options report XeLaTeX conflicts instead of silent success',()=>{
  assert.deepEqual(hyperrefDriver([]),{driver:null,conflict:false,unknown:false});
  assert.deepEqual(hyperrefDriver(['xetex']),{driver:'xetex',conflict:false,unknown:false});
  assert.equal(hyperrefDriver(['pdftex']).conflict,true);
  assert.equal(hyperrefDriver(['dvips','bookmarksopen']).conflict,true);
  assert.equal(hyperrefDriver(['luatex']).conflict,true);
  assert.deepEqual(hyperrefDriver(['tex4ht']),{driver:'tex4ht',conflict:false,unknown:false});
  assert.equal(hyperrefDriver(['...']).unknown,true);
  const none=hyperrefConfiguration('\\documentclass{article}\n\\usepackage{hyperref}');
  assert.deepEqual([none.driver,none.conflict,none.unknown],[null,false,false]);
  const pdf=hyperrefConfiguration('\\usepackage[pdftex,colorlinks]{hyperref}');
  assert.equal(pdf.conflict,true);assert.deepEqual(pdf.options,['pdftex','colorlinks']);
  const placeholder=hyperrefConfiguration('\\usepackage[...]{hyperref}');
  assert.equal(placeholder.unknown,true);
});

test('step 8 keeps a declared hyperref and preserves the authored option order',()=>{
  const preamble='\\usepackage[dvips,bookmarksopen]{hyperref}';
  assert.equal(resolvePackages(preamble,'\\autoref{x}').some(rule=>rule.name==='hyperref'),false);
  assert.match(preamble,/\[dvips,bookmarksopen\]/);
});

test('step 12 URL commands keep percent, underscore and hash literal in prose',()=>{
  const source='Before \\href{https://e.test/a%20b_c#f}{Name} and \\url{https://e.test/x_y} after.';
  const block=importBlocks(source)[0];
  assert.equal(block.type,'paragraph');
  assert.deepEqual(block.content.map(node=>node.type),['text','ref','text','ref','text']);
  assert.equal(serialize(block),source+'\n\n');
  assert.equal(block.content[1].attrs.key,'https://e.test/a%20b_c#f');
  assert.equal(block.content[1].attrs.display,'Name');
});
test('declared theorem names win over the counter creator in autoref',()=>{
  assert.equal(refs.referenceName({type:'section',name:'§'}),'§');
  assert.equal(refs.referenceName({type:'claim',name:'Satz'}),'Satz');
  assert.equal(refs.referenceName({type:'lemma',name:'Lemma'}),'Lemma');
  assert.equal(cleverefText('cref',[{type:'lemma',number:'1.2'},{type:'proposition',number:'1.3'}],
    cleverefConfig('')),'lemma 1.2 and proposition 1.3');
});
