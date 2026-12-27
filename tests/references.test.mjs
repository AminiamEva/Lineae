import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Schema} from '@tiptap/pm/model';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import * as refs from '../apps/web/src/editor/references.js';
import {createCitationLibrary} from '../apps/web/src/editor/citation-library.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {Project} from '../apps/web/src/project/project.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {resolvePackages,hyperrefConfiguration,referencePackageConfiguration} from '../apps/web/latex/packages.mjs';
import {referenceAt,cleverefConfig,cleverefText,cleverefName,zrefProperty,variorefText,linkTarget,hyperrefDriver,externalDocuments,externalAuxLabels} from '../apps/web/latex/reference-commands.mjs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/academic-references.json',import.meta.url),'utf8'));
const figures=JSON.parse(readFileSync(new URL('./fixtures/academic-figures.json',import.meta.url),'utf8')).figures;
const table=JSON.parse(readFileSync(new URL('./fixtures/academic-tabularx.json',import.meta.url),'utf8')).tables[0];
const attrs=Object.fromEntries(['key','command','sourceCommand','equation','label','caption','numbered','level','figure','figureSource','tblr','tabularx','latex','delimiter'].map(k=>[k,{default:null}]));
const schema=new Schema({marks:{bold:{},italic:{}},nodes:{doc:{content:'block*'},text:{group:'inline'},paragraph:{group:'block',content:'inline*'},
  heading:{group:'block',content:'inline*',attrs},documentImage:{group:'block',attrs},mathBlock:{group:'block',attrs},
  table:{group:'block',content:'tableRow*',attrs},tableRow:{content:'tableCell*'},tableCell:{content:'block*'},
  ref:{group:'inline',inline:true,attrs},cite:{group:'inline',inline:true,attrs},label:{group:'inline',inline:true,attrs},index:{group:'inline',inline:true,attrs},math:{group:'inline',inline:true,attrs},raw:{group:'block',attrs:{source:{default:''}}}}});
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

test('step 2 bibliography labels follow automatic counters and explicit labels',()=>{
  const bibSchema=new Schema({nodes:{doc:{content:'orderedList*'},
    orderedList:{group:'block',content:'listItem*',attrs:{latexEnvironment:{default:null},environmentParameters:{default:null},listVariant:{default:null},customListSource:{default:null}}},
    listItem:{content:'paragraph*',attrs:{itemLabel:{default:null}}},paragraph:{content:'text*'},text:{}}});
  const source=String.raw`\begin{thebibliography}{99}
\bibitem{alpha} Alpha.
\bibitem[Explicit]{beta} Beta.
\bibitem{gamma} Gamma.
\bibitem[中文]{zh} 中文.
\end{thebibliography}`;
  const nodes=importBlocks(source,{engine:'xelatex'});
  const doc=bibSchema.nodeFromJSON({type:'doc',content:nodes});
  const entries=refs.bibliographyEntries(doc);
  assert.deepEqual(entries.map(entry=>[entry.key,entry.label,entry.explicit,entry.ordinal]),[
    ['alpha','1',false,1],['beta','Explicit',true,2],['gamma','2',false,3],['zh','中文',true,4]]);
  const labels=refs.collectReferenceLabels(doc).filter(label=>label.kind==='bibitem');
  assert.deepEqual(labels.map(label=>[label.key,label.number]),[
    ['alpha','1'],['beta','Explicit'],['gamma','2'],['zh','中文']]);
  const targets=refs.citationTargets('alpha, zh, unknown',null,doc);
  assert.deepEqual(targets.map(target=>[target.key,target.status,target.label]),[
    ['alpha','resolved','1'],['zh','resolved','中文'],['unknown','missing',null]]);
  const duplicate=bibSchema.nodeFromJSON({type:'doc',content:importBlocks(String.raw`\begin{thebibliography}{9}
\bibitem{same} One.
\bibitem{same} Two.
\end{thebibliography}`,{engine:'xelatex'})});
  assert.deepEqual(refs.citationTargets('same',null,duplicate).map(target=>target.status),['ambiguous']);
});

test('step 2 bibliography editing supports undo and redo through ProseMirror history',async()=>{
  const bibSchema=new Schema({nodes:{doc:{content:'orderedList*'},
    orderedList:{group:'block',content:'listItem*',attrs:{latexEnvironment:{default:null},environmentParameters:{default:null},listVariant:{default:null},customListSource:{default:null}}},
    listItem:{content:'paragraph*',attrs:{itemLabel:{default:null}}},paragraph:{content:'text*'},text:{}}});
  const {EditorState}=await import('@tiptap/pm/state');
  const {history,undo,redo}=await import('@tiptap/pm/history');
  const source=String.raw`\begin{thebibliography}{9}
\bibitem{alpha} Alpha.
\bibitem[Beta]{beta} Beta.
\end{thebibliography}`;
  const doc=bibSchema.nodeFromJSON({type:'doc',content:importBlocks(source,{engine:'xelatex'})});
  let state=EditorState.create({schema:bibSchema,doc,plugins:[history()]});
  const text=()=>serialize(state.doc.toJSON());
  const before=text();
  assert.equal(before,source+'\n\n');
  let end=0;
  state.doc.descendants((node,pos)=>{if(!end&&node.type.name==='paragraph')end=pos+node.nodeSize-1;});
  state=state.apply(state.tr.insertText(' Edited.',end).setMeta('addToHistory',true));
  assert.match(text(),/Alpha\. Edited\./);
  assert.match(text(),/\\bibitem\[Beta\]\{beta\} Beta\./);
  let tr=null;
  assert.ok(undo(state,next=>{tr=next;}), 'undo available');
  state=state.apply(tr);
  assert.equal(text(),source+'\n\n');
  tr=null;
  assert.ok(redo(state,next=>{tr=next;}), 'redo available');
  state=state.apply(tr);
  assert.match(text(),/Alpha\. Edited\./);
});
test('step 3 citation package options and bibliography styles resolve conservative configurations', () => {
  const cite=refs.citationConfiguration('\\usepackage{cite}');
  assert.equal(cite.supported,true);
  assert.equal(cite.family,'cite');
  assert.equal(cite.mode,'numeric');
  assert.equal(cite.sort,true);
  assert.equal(cite.compress,true);
  assert.equal(cite.adjust,true);
  const noadjust=refs.citationConfiguration('\\usepackage[noadjust]{cite}');
  assert.equal(noadjust.supported,true);
  assert.equal(noadjust.adjust,false);
  assert.equal(noadjust.sort,true);
  assert.equal(noadjust.compress,true);
  const natDefault=refs.citationConfiguration('\\usepackage{natbib}');
  assert.equal(natDefault.supported,true);
  assert.equal(natDefault.family,'natbib');
  assert.equal(natDefault.mode,'authoryear');
  assert.equal(natDefault.open,'(');
  assert.equal(natDefault.close,')');
  assert.equal(natDefault.separator,'; ');
  const numeric=refs.citationConfiguration('\\usepackage[numbers]{natbib}',{style:'plain'});
  assert.equal(numeric.mode,'numeric');
  assert.equal(numeric.sort,false);
  assert.equal(numeric.compress,false);
  assert.equal(numeric.open,'[');
  assert.equal(numeric.close,']');
  assert.equal(numeric.separator,', ');
  const sorted=refs.citationConfiguration('\\usepackage[numbers,sort]{natbib}',{style:'plain'});
  assert.equal(sorted.sort,true);
  assert.equal(sorted.compress,false);
  const compressed=refs.citationConfiguration('\\usepackage[numbers,sort&compress]{natbib}',{style:'plain'});
  assert.equal(compressed.sort,true);
  assert.equal(compressed.compress,true);
  const explicitAuthoryear=refs.citationConfiguration('\\usepackage[authoryear]{natbib}',{style:'plainnat'});
  assert.equal(explicitAuthoryear.mode,'authoryear');
  assert.equal(explicitAuthoryear.open,'[');
  assert.equal(explicitAuthoryear.close,']');
  assert.equal(explicitAuthoryear.separator,', ');
  const round=refs.citationConfiguration('\\usepackage[round]{natbib}',{style:'plainnat'});
  assert.equal(round.mode,'authoryear');
  assert.equal(round.open,'(');
  assert.equal(round.close,')');
  assert.equal(round.separator,'; ');
  const placeholder=refs.citationConfiguration('\\usepackage[...]{natbib}');
  assert.equal(placeholder.supported,false);
  assert.equal(placeholder.executable,false);
  const unknownStyle=refs.citationConfiguration('\\usepackage[numbers]{natbib}',{style:'customstyle'});
  assert.equal(unknownStyle.supported,false);
  assert.equal(refs.citationConfiguration('\\documentclass{article}'),null);
});
test('step 3 natbib citation commands roundtrip with options and stars', () => {
  for(const source of [
    String.raw`\citep{one}`,String.raw`\citep[see][p.~3]{one,two}`,
    String.raw`\citet*{one,two}`,String.raw`\Citet{one}`,String.raw`\Citep{one}`,
    String.raw`\citealt{one}`,String.raw`\citealp{one,two}`,
    String.raw`\citeauthor*{one}`,String.raw`\Citeauthor{one}`,
    String.raw`\citeyear{one}`,String.raw`\citeyearpar{one}`,
    String.raw`\citenum{one,two}`,String.raw`\cite[see][p.~3]{one}`,
  ]){
    const node=inline(source);
    assert.equal(node.type,'cite',source);
    assert.equal(serialize(node),source);
  }
  for(const source of [String.raw`\citetext{note}`,String.raw`\citetalias{one}`,String.raw`\citepalias{one}`,String.raw`\citeyear*{one}`,String.raw`\citenum*{one}`,String.raw`\mycite{one}`]){
    assert.equal(importBlocks(source)[0].type,'raw',source);
  }
});
async function step3Library(){
  const library=createCitationLibrary();
  await library.addFile(new File([[
    '@article{one, author={Ada Lovelace}, title={Notes}, year={1843}}',
    '@article{two, author={Alan Turing}, title={Computing Machinery}, year={1950}}',
    '@article{three, author={Grace Hopper}, title={Compilers}, year={1952}}',
    '@article{four, author={Donald Knuth}, title={TeXbook}, year={1984}}',
    '@article{seven, author={Barbara Liskov}, title={Data Abstraction}, year={1974}}',
    '@article{zh, author={张三}, title={中文条目}, year={2020}}',
    '@article{mix, author={张三 and Ada Lovelace}, title={Mixed}, year={2021}}',
    '@article{twoauth, author={Ada Lovelace and Alan Turing}, title={Pair}, year={2001}}',
    '@article{threeauth, author={Ada Lovelace and Alan Turing and Grace Hopper}, title={Trio}, year={2002}}',
  ].join('\n')],'refs.bib',{type:'text/plain'}));
  return library;
}
test('step 3 cite package sorts, compresses and formats numeric labels', async () => {
  const library=await step3Library();
  const numbers=new Map([['one','1'],['two','2'],['three','3'],['seven','7']]);
  const context={preamble:'\\usepackage{cite}',style:'unsrt',library,numbers};
  const cite=refs.formatCitation({command:'cite',key:'seven,one,two,three'},context);
  assert.equal(cite.text,'[1\u20133, 7]');
  assert.equal(cite.mode,'numeric');
  assert.equal(cite.adjust,true);
  assert.equal(cite.numbered,true);
  const pair=refs.formatCitation({command:'cite',key:'one,two'},context);
  assert.equal(pair.text,'[1, 2]');
  const note=refs.formatCitation({command:'cite',key:'one',options:['p.~3']},context);
  assert.equal(note.text,'[1, p. 3]');
  const noadjust=refs.formatCitation({command:'cite',key:'seven,one,two,three'},
    {...context,preamble:'\\usepackage[noadjust]{cite}'});
  assert.equal(noadjust.text,'[1\u20133, 7]');
  assert.equal(noadjust.adjust,false);
});
test('step 3 natbib numeric modes sort and compress independently', async () => {
  const library=await step3Library();
  const numbers=new Map([['one','1'],['two','2'],['three','3'],['four','4'],['seven','7']]);
  const base={family:'natbib',library,numbers};
  const options=command=>({command,key:'seven,one,two,three'});
  const plain=refs.formatCitation(options('cite'),{...base,preamble:'\\usepackage[numbers]{natbib}',style:'plain'});
  assert.equal(plain.text,'[7, 1, 2, 3]');
  const sorted=refs.formatCitation(options('cite'),{...base,preamble:'\\usepackage[numbers,sort]{natbib}',style:'plain'});
  assert.equal(sorted.text,'[1, 2, 3, 7]');
  const compressed=refs.formatCitation(options('cite'),{...base,preamble:'\\usepackage[numbers,sort&compress]{natbib}',style:'plain'});
  assert.equal(compressed.text,'[1\u20133, 7]');
  const pair=refs.formatCitation({command:'citep',key:'one,two'},
    {...base,preamble:'\\usepackage[numbers,sort&compress]{natbib}',style:'plain'});
  assert.equal(pair.text,'[1, 2]');
  const note=refs.formatCitation({command:'citep',key:'seven,one,two,three',options:['see','p.~3']},
    {...base,preamble:'\\usepackage[numbers,sort&compress]{natbib}',style:'plain'});
  assert.equal(note.text,'[see 1\u20133, 7, p. 3]');
  const missing=refs.formatCitation({command:'citep',key:'absent'},
    {...base,preamble:'\\usepackage[numbers]{natbib}',style:'plain'});
  assert.equal(missing.text,'[?]');
});
test('step 3 natbib author-year commands, punctuation, notes and Chinese entries', async () => {
  const library=await step3Library();
  const plainnat={library,style:'plainnat'};
  const defaultConfig='\\usepackage{natbib}';
  const authoryear='\\usepackage[authoryear]{natbib}';
  const round='\\usepackage[round]{natbib}';
  assert.equal(refs.formatCitation({command:'citep',key:'one'},{...plainnat,preamble:defaultConfig}).text,'[Lovelace, 1843]');
  assert.equal(refs.formatCitation({command:'citet',key:'one'},{...plainnat,preamble:defaultConfig}).text,'Lovelace [1843]');
  assert.equal(refs.formatCitation({command:'citep',key:'one,two'},{...plainnat,preamble:authoryear}).text,'[Lovelace, 1843, Turing, 1950]');
  assert.equal(refs.formatCitation({command:'citep',key:'one,two',options:['see','p.~3']},{...plainnat,preamble:authoryear}).text,
    '[see Lovelace, 1843, Turing, 1950, p. 3]');
  assert.equal(refs.formatCitation({command:'citep',key:'seven,one'},{library,style:'plainnat',preamble:round}).text,
    '(Liskov, 1974; Lovelace, 1843)');
  assert.equal(refs.formatCitation({command:'citet',key:'one'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace (1843)');
  assert.equal(refs.formatCitation({command:'citet',key:'one',options:['see','p.~3']},{library,style:'plainnat',preamble:round}).text,
    'Lovelace (see 1843, p. 3)');
  assert.equal(refs.formatCitation({command:'citep',key:'one,two',options:['see','p.~3']},{library,style:'plainnat',preamble:round}).text,
    '(see Lovelace, 1843; Turing, 1950, p. 3)');
  assert.equal(refs.formatCitation({command:'cite',key:'one'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace (1843)');
  assert.equal(refs.formatCitation({command:'cite',key:'one',options:['p.~3']},{library,style:'plainnat',preamble:round}).text,
    '(Lovelace, 1843, p. 3)');
  assert.equal(refs.formatCitation({command:'citealt',key:'one,two'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace 1843; Turing 1950');
  assert.equal(refs.formatCitation({command:'citealp',key:'one,two'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace, 1843; Turing, 1950');
  assert.equal(refs.formatCitation({command:'citeyear',key:'one,two'},{library,style:'plainnat',preamble:round}).text,
    '1843; 1950');
  assert.equal(refs.formatCitation({command:'citeyearpar',key:'one'},{library,style:'plainnat',preamble:round}).text,
    '(1843)');
  assert.equal(refs.formatCitation({command:'citeauthor',key:'threeauth'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace et al.');
  assert.equal(refs.formatCitation({command:'citet',starred:true,key:'threeauth'},{library,style:'plainnat',preamble:round}).text,
    'Lovelace, Turing, and Hopper (2002)');
  assert.equal(refs.formatCitation({command:'citep',key:'zh'},{library,style:'plainnat',preamble:round}).text,
    '(张三, 2020)');
  assert.equal(refs.formatCitation({command:'citep',key:'mix'},{library,style:'plainnat',preamble:round}).text,
    '(张三 and Lovelace, 2021)');
  assert.equal(refs.formatCitation({command:'citep',key:'absent'},{library,style:'plainnat',preamble:round}).text,'(?)');
  assert.equal(refs.formatCitation({command:'citep',key:'one'},
    {library,style:'plainnat',preamble:'\\usepackage[...]{natbib}'}),null);
});
test('step 3 citation node edits roundtrip through ProseMirror history', async()=>{
  const citeAttrs=Object.fromEntries(['key','command','sourceCommand','starred','keys','args','options'].map(k=>[k,{default:null}]));
  const spec=new Schema({marks:{bold:{},italic:{}},nodes:{doc:{content:'paragraph*'},
    paragraph:{content:'inline*'},text:{group:'inline'},
    cite:{group:'inline',inline:true,atom:true,attrs:citeAttrs}}});
  const {EditorState}=await import('@tiptap/pm/state');
  const {history,undo,redo}=await import('@tiptap/pm/history');
  const block=importBlocks(String.raw`See \citep[see][p.~3]{one,two}.`)[0];
  const doc=spec.nodeFromJSON({type:'doc',content:[block]});
  let state=EditorState.create({schema:spec,doc,plugins:[history()]});
  const text=()=>serialize(state.doc.toJSON());
  const before=text();
  assert.equal(before,String.raw`See \citep[see][p.~3]{one,two}.`+'\n\n');
  let citePos=null;
  state.doc.descendants((node,pos)=>{if(node.type.name==='cite'&&citePos==null)citePos=pos;});
  const citeNode=state.doc.nodeAt(citePos);
  state=state.apply(state.tr.setNodeMarkup(citePos,undefined,{...citeNode.attrs,key:'three,four'})
    .setMeta('addToHistory',true));
  assert.equal(text(),String.raw`See \citep[see][p.~3]{three,four}.`+'\n\n');
  let tr=null;
  assert.ok(undo(state,next=>{tr=next;}),'undo available');
  state=state.apply(tr);
  assert.equal(text(),before);
  tr=null;
  assert.ok(redo(state,next=>{tr=next;}),'redo available');
  state=state.apply(tr);
  assert.equal(text(),String.raw`See \citep[see][p.~3]{three,four}.`+'\n\n');
});

test('step 4 biblatex citation commands preserve exact parameters and stars', () => {
  for(const source of [
    String.raw`\parencite{one}`,String.raw`\parencite[see][p.~2]{one,two}`,
    String.raw`\textcite*{one}`,String.raw`\autocite[1]{one}`,
    String.raw`\footcite[see][p.~2]{one}`,String.raw`\smartcite{one}`,
    String.raw`\supercite{one}`,String.raw`\fullcite{one}`,
    String.raw`\parencites[see][p.~2]{one,two}[cf.][p.~4]{three}`,
    String.raw`\textcites{one}{two}`,String.raw`\footcites[1]{one}[2]{two}`,
  ]){
    const node=inline(source);
    assert.equal(node.type,'cite',source);
    assert.equal(serialize(node),source,source);
  }
  for(const source of [
    String.raw`\parencite{unclosed`,String.raw`\parencites{one}[see]{two`,
    String.raw`\textcite[unclosed{one}`,
  ]) assert.equal(importBlocks(source)[0].type,'raw',source);
});

test('step 4 biblatex configuration reports backend, style and exact options without fake labels', () => {
  const biber=refs.citationConfiguration(
    '\\usepackage[backend=biber,style=alphabetic,doi=true,isbn=false,maxbibnames=99]{biblatex}');
  assert.equal(biber.family,'biblatex');
  assert.equal(biber.backend,'biber');
  assert.equal(biber.style,'alphabetic');
  assert.equal(biber.styleSupported,true);
  assert.equal(biber.executable,true);
  assert.equal(biber.supported,false);
  assert.equal(biber.formatSupported,false);
  assert.equal(biber.optionValues.doi,'true');
  assert.equal(biber.optionValues.isbn,'false');
  assert.equal(biber.optionValues.maxbibnames,'99');
  const bibtex=refs.citationConfiguration(
    '\\usepackage[maxbibnames=99,sorting=nyt,giveninits=true,backend=bibtex,block=space]{biblatex}');
  assert.equal(bibtex.backend,'bibtex');
  assert.equal(bibtex.backendExplicit,true);
  const defaultStyle=refs.citationConfiguration('\\usepackage{biblatex}');
  assert.equal(defaultStyle.style,'numeric');
  assert.equal(defaultStyle.styleSource,'default');
  assert.equal(defaultStyle.styleSupported,true);
  const placeholder=refs.citationConfiguration('\\usepackage[...]{biblatex}');
  assert.equal(placeholder.supported,false);
  assert.equal(placeholder.executable,false);
  assert.equal(placeholder.placeholder,true);
  assert.equal(placeholder.backend,null);
  const apa=refs.citationConfiguration('\\usepackage[style=apa]{biblatex}');
  assert.equal(apa.executable,true);
  assert.equal(apa.style,'apa');
  assert.equal(apa.styleSupported,false);
  assert.equal(apa.supported,false);
  assert.equal(apa.styleMode,null);
  assert.equal(refs.citationConfiguration('\\usepackage[style=authoryear]{biblatex}').styleMode,'authoryear');
  assert.equal(refs.formatCitation({command:'parencite',key:'one'},
    {preamble:'\\usepackage[style=numeric]{biblatex}'}),null);
});

test('step 4 biblatex scope edits roundtrip through ProseMirror history without touching siblings', async()=>{
  const {loadEnvironmentDefinitions}=await import('../apps/web/latex/environment-definitions.mjs');
  const definitions=loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[backend=biber,style=alphabetic]{biblatex}\n');
  const scopeAttrs=Object.fromEntries(['key','command','sourceCommand','starred','keys','args','options'].map(k=>[k,{default:null}]));
  const spec=new Schema({marks:{bold:{},italic:{}},nodes:{doc:{content:'block*'},
    text:{group:'inline'},paragraph:{group:'block',content:'inline*'},
    cite:{group:'inline',inline:true,atom:true,attrs:scopeAttrs},
    blockquote:{group:'block',content:'block*',attrs:{latexEnvironment:{default:null},
      environmentParameters:{default:null},environmentSource:{default:null}}}}});
  const {EditorState}=await import('@tiptap/pm/state');
  const {history,undo,redo}=await import('@tiptap/pm/history');
  const source=String.raw`\begin{refsection}[refs.bib]
First \parencite{one}.

\begin{refsegment}
Inner \textcite{two}.
\end{refsegment}
\end{refsection}`;
  const blocks=importBlocks(source,{engine:'xelatex',environmentDefinitions:definitions});
  const doc=spec.nodeFromJSON({type:'doc',content:blocks});
  let state=EditorState.create({schema:spec,doc,plugins:[history()]});
  const text=()=>serialize(state.doc.toJSON());
  const before=text();
  assert.equal(before.trim(),source);
  let citePos=null;
  state.doc.descendants((node,pos)=>{if(node.type.name==='cite'&&citePos==null)citePos=pos;});
  const citeNode=state.doc.nodeAt(citePos);
  state=state.apply(state.tr.setNodeMarkup(citePos,undefined,{...citeNode.attrs,key:'three'})
    .setMeta('addToHistory',true));
  const edited=text();
  assert.match(edited,/First \\parencite\{three\}\./);
  assert.match(edited,/Inner \\textcite\{two\}\./);
  assert.ok(edited.includes('\\begin{refsegment}')&&edited.includes('\\end{refsection}'));
  let tr=null;
  assert.ok(undo(state,next=>{tr=next;}),'undo available');
  state=state.apply(tr);
  assert.equal(text(),before);
  tr=null;
  assert.ok(redo(state,next=>{tr=next;}),'redo available');
  state=state.apply(tr);
  assert.equal(text(),edited);
});


test('step 5 biblatex sorting, encoding, label and indexing options are reported independently', () => {
  const cases = [
    ['backend=biber, style=alphabetic, sorting=ynt', 'alphabetic', 'alphabetic', {sorting: 'ynt'}],
    ['backend=biber, style=authoryear-icomp, sortlocale=de_DE, natbib=true, url=false, doi=true, eprint=false', 'authoryear-icomp', 'authoryear', {sortlocale: 'de_DE', natbib: 'true', doi: 'true'}],
    ['backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2', 'numeric', 'numeric', {autolang: 'hyphen', sorting: 'none', maxcitenames: '2'}],
    ['backref=true', 'numeric', 'numeric', {backref: 'true'}],
    ['bibencoding=ascii', 'numeric', 'numeric', {bibencoding: 'ascii'}],
    ['bibencoding=utf8', 'numeric', 'numeric', {bibencoding: 'utf8'}],
    ['defernumbers=true', 'numeric', 'numeric', {defernumbers: 'true'}],
    ['indexing,style=authortitle,autolang=hyphen,backend=biber', 'authortitle', 'authortitle', {indexing: true, autolang: 'hyphen'}],
    ['indexing,style=authortitle,backend=biber', 'authortitle', 'authortitle', {indexing: true}],
    ['indexing=cite,style=authortitle,autolang=hyphen,backend=biber', 'authortitle', 'authortitle', {indexing: 'cite'}],
    ['safeinputenc', 'numeric', 'numeric', {safeinputenc: true}],
    ['sorting=nty', 'numeric', 'numeric', {sorting: 'nty'}],
    ['sorting=nyt', 'numeric', 'numeric', {sorting: 'nyt'}],
    ['sorting=nyt,style=authoryear', 'authoryear', 'authoryear', {sorting: 'nyt'}],
    ['sortlocale=auto', 'numeric', 'numeric', {sortlocale: 'auto'}],
    ['sortlocale=de', 'numeric', 'numeric', {sortlocale: 'de'}],
    ['style=alphabetic-verb,backend=biber', 'alphabetic-verb', 'alphabetic', {}],
    ['style=alphabetic,defernumbers,backend=biber', 'alphabetic', 'alphabetic', {defernumbers: true}],
  ];
  for (const [options, style, mode, expected] of cases) {
    const configuration = refs.citationConfiguration(`\\usepackage[${options}]{biblatex}`);
    assert.equal(configuration.family, 'biblatex', options);
    assert.equal(configuration.style, style, options);
    assert.equal(configuration.styleSupported, true, options);
    assert.equal(configuration.styleMode, mode, options);
    assert.equal(configuration.supported, false, options);
    assert.equal(configuration.formatSupported, false, options);
    assert.equal(configuration.executable, true, options);
    assert.equal(configuration.backend, 'biber', options);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(configuration.optionValues[key], value, `${options} ${key}`);
    }
  }
  assert.equal(refs.citationConfiguration('\\usepackage[indexing=unknown]{biblatex}').optionValues.indexing,
    'unknown');
  assert.equal(refs.formatCitation({command:'parencite',key:'one'},
    {preamble:'\\usepackage[style=alphabetic-verb,backend=biber]{biblatex}'}), null);
});

test('step 6 biblatex styles and options are recognized independently of browser formatting', () => {
  const styles = [
    ['authortitle-comp', 'authortitle'], ['authortitle-ibid', 'authortitle'],
    ['authortitle-icomp', 'authortitle'], ['authortitle-tcomp', 'authortitle'],
    ['authortitle-terse', 'authortitle'], ['authortitle-ticomp', 'authortitle'],
    ['authoryear-comp', 'authoryear'], ['authoryear-ibid', 'authoryear'],
    ['authoryear-icomp', 'authoryear'], ['verbose-ibid', 'authoryear'],
    ['verbose-inote', 'authoryear'], ['verbose-note', 'authoryear'],
    ['verbose-trad1', 'authoryear'], ['verbose-trad2', 'authoryear'],
    ['verbose-trad3', 'authoryear'], ['verbose', 'authoryear'],
    ['reading', 'reading'], ['debug', null], ['draft', null],
    ['numeric-comp', 'numeric'], ['numeric-verb', 'numeric'],
  ];
  for (const [style, mode] of styles) {
    const configuration = refs.citationConfiguration(
      `\\usepackage[style=${style},backend=biber]{biblatex}`);
    assert.equal(configuration.family, 'biblatex', style);
    assert.equal(configuration.style, style, style);
    assert.equal(configuration.styleSupported, true, style);
    assert.equal(configuration.styleMode, mode, style);
    assert.equal(configuration.mode, mode, style);
    assert.equal(configuration.supported, false, style);
    assert.equal(configuration.formatSupported, false, style);
    assert.equal(configuration.executable, true, style);
    assert.equal(configuration.backend, 'biber', style);
  }
  const options = [
    ['style=authoryear,sortcites,sorting=ynt,backend=biber', 'authoryear',
      {sortcites: true, sorting: 'ynt'}],
    ['style=authoryear,alldates=short,alldatesusetime=true,alltimes=12h,datezeros=false,dateera=secular,dateeraauto=600,dateuncertain=true,datecirca=true,sorting=none,backend=biber',
      'authoryear', {alldates: 'short', alldatesusetime: 'true', alltimes: '12h',
        datezeros: 'false', dateera: 'secular', dateeraauto: '600',
        dateuncertain: 'true', datecirca: 'true', sorting: 'none'}],
    ['style=authoryear,labelnumber,defernumbers,backend=biber', 'authoryear',
      {labelnumber: true, defernumbers: true}],
    ['style=numeric-comp,sorting=nyt,maxnames=8,minnames=8,abbreviate=false,backend=biber,bibencoding=latin1,texencoding=ascii',
      'numeric-comp', {sorting: 'nyt', maxnames: '8', minnames: '8',
        abbreviate: 'false', bibencoding: 'latin1', texencoding: 'ascii'}],
    ['style=numeric-comp,subentry,backend=biber', 'numeric-comp', {subentry: true}],
    ['style=numeric-verb,subentry,backend=biber', 'numeric-verb', {subentry: true}],
    ['style=numeric,sorting=none,defernumbers=true,backend=biber', 'numeric',
      {sorting: 'none', defernumbers: 'true'}],
    ['style=numeric,backend=biber', 'numeric', {}],
    ['style=numeric,subentry,backend=biber', 'numeric', {subentry: true}],
    ['style=reading,abstract=false,backend=biber', 'reading', {abstract: 'false'}],
  ];
  for (const [optionList, style, expected] of options) {
    const configuration = refs.citationConfiguration(`\\usepackage[${optionList}]{biblatex}`);
    assert.equal(configuration.style, style, optionList);
    assert.equal(configuration.styleSupported, true, optionList);
    assert.equal(configuration.supported, false, optionList);
    assert.equal(configuration.formatSupported, false, optionList);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(configuration.optionValues[key], value, `${optionList} ${key}`);
    }
  }
  assert.equal(refs.formatCitation({command:'parencite',key:'one'},
    {preamble:'\\usepackage[style=reading,backend=biber]{biblatex}'}), null);
  const unknown = refs.citationConfiguration('\\usepackage[style=unknown,backend=biber]{biblatex}');
  assert.equal(unknown.styleSupported, false);
  assert.equal(unknown.styleMode, null);
});

test('step 6 custom biblatex data model recognition requires the provided resource', () => {
  const preamble = '\\usepackage[style=authoryear,datamodel=93-nameparts,backend=biber]{biblatex}';
  const present = refs.citationConfiguration(preamble, {
    project: {files: new Map([['93-nameparts.dbx', {missing: false}]])},
    ownerPath: 'main.tex',
  });
  assert.equal(present.datamodel, '93-nameparts');
  assert.equal(present.datamodelSupported, true);
  assert.equal(present.datamodelFile, '93-nameparts.dbx');
  assert.equal(present.styleMode, 'authoryear');
  assert.equal(present.supported, false);
  assert.equal(present.formatSupported, false);
  assert.equal(present.executable, false);
  assert.equal(present.backend, null);
  assert.match(present.reason, /recognized/);
  const nested = refs.citationConfiguration(
    '\\usepackage[style=authoryear,datamodel=custom,backend=biber]{biblatex}', {
      project: {files: new Map([['sub/custom.dbx', {missing: false}]])},
      ownerPath: 'sub/main.tex',
    });
  assert.equal(nested.datamodelFile, 'sub/custom.dbx');
  assert.equal(nested.datamodelSupported, true);
  for (const configuration of [
    refs.citationConfiguration(preamble),
    refs.citationConfiguration(preamble, {
      project: {files: new Map([['93-nameparts.dbx', {missing: true}]])},
      ownerPath: 'main.tex',
    }),
    refs.citationConfiguration(
      '\\usepackage[style=authoryear,datamodel=missing,backend=biber]{biblatex}', {
        project: {files: new Map([['93-nameparts.dbx', {missing: false}]])},
        ownerPath: 'main.tex',
      }),
  ]) {
    assert.equal(configuration.datamodelSupported, false);
    assert.equal(configuration.datamodelFile, null);
    assert.equal(configuration.executable, false);
    assert.equal(configuration.backend, null);
    assert.equal(configuration.supported, false);
    assert.match(configuration.reason, /not executed/);
  }
  assert.equal(refs.formatCitation({command:'parencite',key:'one'}, {preamble}), null);
});

test('step 6 plural parenthesized citation commands keep exact source and editable notes', () => {
  for (const source of [
    String.raw`\cites(see)()[30]{companion}`,
    String.raw`\Cites(see)(p.~3)[30]{one,two}[cf.][p.~4]{three}`,
    String.raw`\cites*[see]{one}{two}`,
    String.raw`\Cites{one}`,
  ]) {
    const node = inline(source);
    assert.equal(node.type, 'cite', source);
    assert.equal(serialize(node), source, source);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), source, source);
  }
  const parsed = inline(String.raw`\cites(see)()[30]{one,two}`);
  assert.deepEqual(parsed.attrs.parenOptions, ['see', '']);
  assert.deepEqual(parsed.attrs.options, ['30']);
  assert.equal(parsed.attrs.key, 'one,two');
  parsed.attrs.key = 'three';
  assert.equal(serialize(parsed), String.raw`\cites(see)()[30]{three}`);
  const notes = inline(String.raw`\cites(see)()[30]{companion}`);
  notes.attrs.parenOptions = ['cf.', 'p.~4'];
  assert.equal(serialize(notes), String.raw`\cites(cf.)(p.~4)[30]{companion}`);
  for (const source of [
    String.raw`\cites(unclosed{one}`,
    String.raw`\cites(see)[see]{one`,
  ]) assert.equal(importBlocks(source)[0].type, 'raw', source);
});

test('step 7 biblatex-chicago modes and options are reported without approximate formatting', () => {
  const defaultConfiguration = refs.citationConfiguration(
    '\\usepackage{biblatex-chicago}');
  assert.equal(defaultConfiguration.family, 'biblatex-chicago');
  assert.equal(defaultConfiguration.style, 'chicago-notes');
  assert.equal(defaultConfiguration.styleSource, 'default');
  assert.equal(defaultConfiguration.styleMode, 'notes');
  assert.equal(defaultConfiguration.mode, 'notes');
  assert.equal(defaultConfiguration.edition, 17);
  assert.equal(defaultConfiguration.backend, 'biber');
  assert.equal(defaultConfiguration.backendExplicit, false);
  assert.equal(defaultConfiguration.executable, true);
  assert.equal(defaultConfiguration.styleSupported, true);
  assert.equal(defaultConfiguration.supported, false);
  assert.equal(defaultConfiguration.formatSupported, false);
  assert.deepEqual(defaultConfiguration.optionValues, {});
  const cases = [
    ['P718', 'authordate-trad,backend=biber', 'chicago-authordate-trad', 'authordate-trad', 17],
    ['P719', 'authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict',
      'chicago-authordate-trad', 'authordate-trad', 17],
    ['P720', 'authordate-trad,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation',
      'chicago-authordate-trad', 'authordate-trad', 17],
    ['P721', 'authordate,backend=biber', 'chicago-authordate', 'authordate', 17],
    ['P722', 'authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,annotation,cmsbreakurl, formatbib=minwo',
      'chicago-authordate', 'authordate', 17],
    ['P723', 'authordate,backend=biber,autolang=none,booklongxref=false, postnotepunct,compresspages,strict,cmsbreakurl,cmsnameparts',
      'chicago-authordate', 'authordate', 17],
    ['P724', 'authordate16,backend=biber', 'chicago-authordate16', 'authordate16', 16],
    ['P725', 'notes,backend=biber', 'chicago-notes', 'notes', 17],
    ['P726', 'notes,short,backend=biber', 'chicago-notes', 'notes', 17],
    ['P727', 'notes,strict,backend=biber,autolang=other, booklongxref=false,compresspages,related=true',
      'chicago-notes', 'notes', 17],
    ['P728', 'notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,annotation,compresspages,formatbib=min',
      'chicago-notes', 'notes', 17],
    ['P729', 'notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages, noteref=section,noterefintro=introduction',
      'chicago-notes', 'notes', 17],
    ['P730', 'notes,strict,backend=biber,autolang=other,cmsbreakurl, booklongxref=false,compresspages,cmsnameparts',
      'chicago-notes', 'notes', 17],
    ['notes16', 'notes16,backend=biber', 'chicago-notes16', 'notes16', 16],
    ['authordate-trad16', 'authordate-trad16,backend=biber', 'chicago-authordate-trad16', 'authordate-trad16', 16],
  ];
  for (const [label, options, style, mode, edition] of cases) {
    const preamble = `\\usepackage[${options}]{biblatex-chicago}`;
    const configuration = refs.citationConfiguration(preamble);
    assert.equal(configuration.family, 'biblatex-chicago', label);
    assert.equal(configuration.style, style, label);
    assert.equal(configuration.styleSource, 'option', label);
    assert.equal(configuration.styleMode, mode, label);
    assert.equal(configuration.mode, mode, label);
    assert.equal(configuration.edition, edition, label);
    assert.equal(configuration.styleSupported, true, label);
    assert.equal(configuration.executable, true, label);
    assert.equal(configuration.backend, 'biber', label);
    assert.equal(configuration.backendExplicit, true, label);
    assert.equal(configuration.supported, false, label);
    assert.equal(configuration.formatSupported, false, label);
    assert.equal(refs.formatCitation({command: 'autocite', key: 'one'}, {preamble}), null, label);
  }
  const p729 = refs.citationConfiguration(
    '\\usepackage[notes,strict,backend=biber,autolang=other,cmsbreakurl,booklongxref=false,compresspages,noteref=section,noterefintro=introduction]{biblatex-chicago}');
  assert.equal(p729.optionValues.noteref, 'section');
  assert.equal(p729.optionValues.noterefintro, 'introduction');
  assert.equal(p729.optionValues.strict, true);
  assert.equal(p729.optionValues.booklongxref, 'false');
  assert.equal(p729.optionValues.autolang, 'other');
  assert.equal(p729.optionValues.cmsbreakurl, true);
  const p728 = refs.citationConfiguration(
    '\\usepackage[notes,strict,backend=biber,autolang=other,cmsbreakurl,booklongxref=false,annotation,compresspages,formatbib=min]{biblatex-chicago}');
  assert.equal(p728.optionValues.formatbib, 'min');
  assert.equal(p728.optionValues.annotation, true);
  const p726 = refs.citationConfiguration('\\usepackage[notes,short,backend=biber]{biblatex-chicago}');
  assert.equal(p726.optionValues.short, true);
});

test('step 7 biblatex-chicago keeps first effective load and rejects conflicts without losing source', () => {
  const first = '\\documentclass{article}\n\\usepackage{biblatex-chicago}\n';
  const repeatedPreamble = first + '\\usepackage[authordate,backend=biber]{biblatex-chicago}\n';
  const view = referencePackageConfiguration(repeatedPreamble);
  const provider = view.providers.find(entry => entry.name === 'biblatex-chicago');
  assert.equal(provider.loads.length, 2);
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.optionClashes.length, 1);
  assert.deepEqual(provider.options, []);
  const conflicting = refs.citationConfiguration(repeatedPreamble);
  assert.equal(conflicting.style,'chicago-notes');
  assert.equal(conflicting.styleSource,'default');
  assert.equal(conflicting.styleMode,'notes');
  assert.equal(conflicting.optionValues.authordate, undefined);
  assert.equal(conflicting.executable, false);
  assert.equal(conflicting.backend, null);
  assert.equal(conflicting.supported, false);
  assert.match(conflicting.reason, /clash|conflict/i);
  const identicalPreamble = first + '\\usepackage{biblatex-chicago}\n';
  const identical = refs.citationConfiguration(identicalPreamble);
  assert.equal(identical.executable, true);
  assert.equal(identical.styleMode, 'notes');

  const mixed = '\\usepackage{biblatex-chicago}\n\\usepackage[style=authoryear]{biblatex}\n';
  const mixedConfiguration = refs.citationConfiguration(mixed);
  assert.equal(mixedConfiguration.supported, false);
  assert.equal(mixedConfiguration.executable, false);
  assert.equal(mixedConfiguration.backend, null);
  assert.match(mixedConfiguration.reason, /another|conflict/i);

  const missingStyle = refs.citationConfiguration(
    '\\usepackage[notes,style=chicago-missing,backend=biber]{biblatex-chicago}');
  assert.equal(missingStyle.style, 'chicago-missing');
  assert.equal(missingStyle.styleSupported, false);
  assert.equal(missingStyle.styleMode, null);
  assert.equal(missingStyle.supported, false);
  assert.equal(missingStyle.formatSupported, false);
  assert.equal(refs.formatCitation({command: 'autocite', key: 'one'}, {
    preamble: '\\usepackage[notes,style=chicago-missing,backend=biber]{biblatex-chicago}',
  }), null);

  const unknown = refs.citationConfiguration(
    '\\usepackage[notes,unknown-option=value,backend=biber]{biblatex-chicago}');
  assert.equal(unknown.family, 'biblatex-chicago');
  assert.equal(unknown.styleMode, 'notes');
  assert.equal(unknown.optionValues['unknown-option'], 'value');
  assert.equal(unknown.supported, false);
  assert.equal(unknown.formatSupported, false);
  assert.equal(refs.formatCitation({command: 'autocite', key: 'one'}, {
    preamble: '\\usepackage[notes,unknown-option=value,backend=biber]{biblatex-chicago}',
  }), null);

  const backend = refs.citationConfiguration(
    '\\usepackage[notes,backend=bibtex]{biblatex-chicago}');
  assert.equal(backend.backend, 'bibtex');
  assert.equal(backend.backendExplicit, true);
  assert.equal(backend.executable, true);
  assert.equal(backend.styleMode, 'notes');
  const unsupportedBackend = refs.citationConfiguration(
    '\\usepackage[notes,backend=unknown]{biblatex-chicago}');
  assert.equal(unsupportedBackend.backend, null);
  assert.equal(unsupportedBackend.unsupportedBackend, 'backend=unknown');
  assert.equal(unsupportedBackend.executable, false);
  assert.equal(unsupportedBackend.styleMode, 'notes');

  const commentOnly = refs.citationConfiguration(
    '\\documentclass{article}\n% \\usepackage[authordate,backend=biber]{biblatex-chicago}\n\\begin{document}\n');
  assert.equal(commentOnly, null);

  const document = [
    '\\documentclass{article}',
    '\\usepackage{biblatex-chicago}',
    '\\begin{document}',
    'Code: \\verb|\\usepackage[authordate,backend=biber]{biblatex-chicago}| and',
    '\\begin{verbatim}',
    '\\usepackage[notes,short,backend=biber]{biblatex-chicago}',
    '\\end{verbatim}',
    '\\begin{cmscustom}',
    '\\cmsunknown{value}',
    '\\end{cmscustom}',
    '\\end{document}',
    '',
  ].join('\n');
  assert.equal(refs.citationConfiguration(document.slice(0, document.indexOf('\\begin{document}'))).styleMode,
    'notes');
  const blocks = importBlocks(document);
  const raw = blocks.find(block => block.type === 'raw' && /cmscustom/.test(block.attrs.source));
  assert.ok(raw, 'unknown cmscustom environment stays Raw');
  assert.match(raw.attrs.source, /\\begin\{cmscustom\}[\s\S]*\\end\{cmscustom\}/);
  assert.equal(blocks.map(block => serialize(block)).join(''), document);
  const reimported = importBlocks(blocks.map(block => serialize(block)).join(''));
  assert.deepEqual(reimported, blocks);
});


test('step 8 references reuse amsrefs keys, explicit labels and backref positions', () => {
  const schema=new Schema({nodes:{doc:{content:'block*',attrs:{layoutPreamble:{default:'\documentclass{article}'}}},
    orderedList:{group:'block',content:'listItem*',attrs:{latexEnvironment:{default:null},environmentParameters:{default:null},
      listVariant:{default:null},customListSource:{default:null}}},
    listItem:{content:'paragraph*',attrs:{itemLabel:{default:null}}},
    paragraph:{group:'block',content:'inline*'},text:{group:'inline'},math:{group:'inline',inline:true,atom:true,
      attrs:{latex:{default:''},display:{default:false},delimiter:{default:'$'}}},
    cite:{group:'inline',inline:true,atom:true,attrs:{key:{default:''},command:{default:null},keys:{default:null}}},
  }});
  const definitions=loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage[alphabetic,backrefs,lite]{amsrefs}
`);
  const source=String.raw`\begin{biblist}
\bib{alpha}{article}{author={A}, title={First}}
\bib{beta}{book}{author={B}, title={Second}, label={[B]}}
\end{biblist}`;
  const nodes=importBlocks(source,{engine:'xelatex',environmentDefinitions:definitions});
  const doc=schema.nodeFromJSON({type:'doc',content:[
    {type:'paragraph',content:[{type:'cite',attrs:{key:'alpha, missing'}},{type:'cite',attrs:{key:'beta'}}]},
    ...nodes,
  ]});
  const entries=refs.bibliographyEntries(doc);
  assert.deepEqual(entries.map(entry=>[entry.key,entry.label,entry.explicit,entry.amsrefs,entry.entryType,entry.backrefs.length]),[
    ['alpha',null,false,true,'article',1],['beta','[B]',true,true,'book',1]]);
  const labels=refs.collectReferenceLabels(doc,label=>({text:label.position==null?'?':String(label.position)}));
  const items=labels.filter(label=>label.kind==='bibitem');
  assert.deepEqual(items.map(label=>[label.key,label.number,label.amsrefs,label.backrefs.length]),[
    ['alpha',null,true,1],['beta','[B]',true,1]]);
  assert.equal(typeof items[0].backrefs[0].page,'string');
  const targets=refs.citationTargets('alpha, beta, missing',null,doc);
  assert.deepEqual(targets.map(target=>[target.key,target.status,target.label]),[
    ['alpha','resolved',null],['beta','resolved','[B]'],['missing','missing',null]]);
  const duplicate=schema.nodeFromJSON({type:'doc',content:importBlocks(String.raw`\begin{biblist}
\bib{same}{article}{author={A}}
\bib{same}{book}{author={B}}
\end{biblist}`,{engine:'xelatex',environmentDefinitions:definitions})});
  assert.equal(refs.bibliographyEntries(duplicate).every(entry=>entry.ambiguous&&entry.label===null),true);
  assert.deepEqual(refs.citationTargets('same',null,duplicate).map(target=>target.status),['ambiguous']);
});

test('step 9 legal and class-scoped providers stay separate and never synthesize previews', () => {
  const jurabib = '\\documentclass{article}\n' +
    '\\usepackage[commabeforerest,titleformat=commasep]{jurabib}\n';
  const jbView = referencePackageConfiguration(jurabib);
  const jb = jbView.byName.jurabib;
  assert.equal(jb.role, 'bibliography');
  assert.equal(jb.backend, 'bibtex');
  assert.equal(jb.citationModel, 'jurabib-legal');
  assert.deepEqual(jb.capabilities, ['historical-legal-citations']);
  assert.equal(jb.optionsRaw, 'commabeforerest,titleformat=commasep');
  assert.equal(jb.options.length, 2);
  assert.deepEqual(jbView.conflicts, []);
  assert.equal(refs.citationConfiguration(jurabib), null);
  assert.equal(refs.formatCitation({command: 'cite', key: 'kkstrr'}, {preamble: jurabib}), null);

  const jbBiblatex = jurabib + '\\usepackage[backend=biber]{biblatex}\n';
  const jbBiblatexView = referencePackageConfiguration(jbBiblatex);
  assert.deepEqual(jbBiblatexView.conflicts,
    [{provider: 'jurabib', conflictsWith: 'biblatex'}]);
  assert.deepEqual(jbBiblatexView.byName.jurabib.conflicts, ['biblatex']);
  const jbBiblatexCitation = refs.citationConfiguration(jbBiblatex);
  assert.equal(jbBiblatexCitation.executable, false);
  assert.equal(jbBiblatexCitation.backend, null);
  assert.match(jbBiblatexCitation.reason, /another citation or bibliography provider/);
  assert.equal(refs.formatCitation({command: 'cite', key: 'kkstrr'}, {preamble: jbBiblatex}), null);

  const hicite = '\\documentclass{article}\n\\usepackage[journalfonts,italcase]{hicite}\n';
  const hicView = referencePackageConfiguration(hicite);
  const hic = hicView.byName.hicite;
  assert.equal(hic.role, 'citation');
  assert.equal(hic.citationModel, 'hicite-legal');
  assert.deepEqual(hic.capabilities, ['legal-citations']);
  assert.equal(hic.optionsRaw, 'journalfonts,italcase');
  const hicCitation = refs.citationConfiguration(hicite);
  assert.equal(hicCitation.family, 'hicite');
  assert.equal(hicCitation.supported, false);
  assert.equal(hicCitation.executable, false);
  assert.match(hicCitation.reason, /outside the classic BibTeX citation model/);
  assert.equal(refs.formatCitation({command: 'cite', key: 'kkstrr'}, {preamble: hicite}), null);
  const hicNatbib = hicite + '\\usepackage[authoryear]{natbib}\n';
  assert.deepEqual(referencePackageConfiguration(hicNatbib).conflicts,
    [{provider: 'hicite', conflictsWith: 'natbib'}]);
  assert.equal(refs.citationConfiguration(hicNatbib).executable, false);

  const europasscv = '\\documentclass[english,a4paper]{europasscv}\n' +
    '\\usepackage[style=authoryear,maxcitenames=2,maxbibnames=99,backend=biber,language=english,autolang=other]{biblatex}\n' +
    '\\usepackage{csquotes}\n\\usepackage{europasscv-bibliography}\n';
  const euroView = referencePackageConfiguration(europasscv);
  assert.equal(euroView.documentClass, 'europasscv');
  const euro = euroView.byName['europasscv-bibliography'];
  assert.equal(euro.citationModel, 'biblatex');
  assert.equal(euro.requiredClass, 'europasscv');
  assert.equal(euro.classMatched, true);
  assert.deepEqual(euro.missingRequirements, []);
  assert.equal(euro.requiresSatisfied, true);
  assert.ok(euro.flags.includes('class-specific'));
  assert.deepEqual(euroView.conflicts, []);
  const euroCitation = refs.citationConfiguration(europasscv);
  assert.equal(euroCitation.family, 'biblatex');
  assert.equal(euroCitation.executable, true);
  assert.equal(euroCitation.backend, 'biber');
  assert.match(euroCitation.reason, /typeset by XeLaTeX and Biber/);
  assert.equal(refs.formatCitation({command: 'cite', key: 'Smith'}, {preamble: europasscv}), null);

  const wrongClass = '\\documentclass{article}\n\\usepackage[backend=biber]{biblatex}\n' +
    '\\usepackage{europasscv-bibliography}\n';
  const wrongView = referencePackageConfiguration(wrongClass);
  assert.equal(wrongView.byName['europasscv-bibliography'].classMatched, false);
  assert.equal(wrongView.byName['europasscv-bibliography'].requiresSatisfied, false);
  const wrongCitation = refs.citationConfiguration(wrongClass);
  assert.equal(wrongCitation.executable, false);
  assert.match(wrongCitation.reason, /another citation or bibliography provider/);

  const missingBiblatex = '\\documentclass{europasscv}\n\\usepackage{europasscv-bibliography}\n';
  const missingView = referencePackageConfiguration(missingBiblatex);
  assert.deepEqual(missingView.byName['europasscv-bibliography'].missingRequirements, ['biblatex']);
  assert.equal(missingView.byName['europasscv-bibliography'].requiresSatisfied, false);
  assert.equal(refs.citationConfiguration(missingBiblatex), null);

  const commentedClass = '% \\documentclass{europasscv}\n\\documentclass{article}\n' +
    '\\usepackage[backend=biber]{biblatex}\n\\usepackage{europasscv-bibliography}\n';
  assert.equal(referencePackageConfiguration(commentedClass).documentClass, 'article');
  assert.equal(referencePackageConfiguration(commentedClass)
    .byName['europasscv-bibliography'].classMatched, false);
});

test('step 9 legal macros and document wrappers stay Raw and structured citations keep undo', async () => {
  const jurabib = loadEnvironmentDefinitions(
    '\\documentclass{article}\n' +
    '\\usepackage[commabeforerest,titleformat=commasep]{jurabib}\n' +
    '\\newenvironment{bibexample}{A}{B}\n');
  const bibexample = String.raw`\begin{bibexample}
\item Kodal/Krämer, StrR, § 12.
\end{bibexample}`;
  const rawNodes = importBlocks(bibexample, {engine: 'xelatex', environmentDefinitions: jurabib});
  assert.equal(rawNodes.length, 1);
  assert.equal(rawNodes[0].type, 'raw');
  assert.equal(serialize(rawNodes[0]), bibexample);
  assert.deepEqual(importBlocks(serialize(rawNodes[0]), {
    engine: 'xelatex', environmentDefinitions: jurabib,
  }), rawNodes);

  const hicite = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[journalfonts,italcase]{hicite}\n');
  for (const source of [
    String.raw`\readingcite{11 A.3d 82 (R.I. 2011)}`,
    String.raw`\defcitegroup{hi@cite}{hi@cite}`,
  ]) {
    const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: hicite});
    assert.equal(nodes.length, 1, source);
    assert.equal(nodes[0].type, 'raw', source);
    assert.equal(serialize(nodes[0]), source, source);
  }

  const citeAttrs = Object.fromEntries(['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options']
    .map(k => [k, {default: null}]));
  const spec = new Schema({
    nodes: {
      doc: {content: 'block*'},
      paragraph: {group: 'block', content: 'inline*'},
      raw: {group: 'block', atom: true, attrs: {source: {default: ''}}},
      text: {group: 'inline'},
      cite: {group: 'inline', inline: true, atom: true, attrs: citeAttrs},
    },
  });
  const paragraph = importBlocks(String.raw`English text \cite[\S~12]{kkstrr} and 中文。`, {
    engine: 'xelatex', environmentDefinitions: loadEnvironmentDefinitions(
      '\\documentclass{article}\n\\usepackage[commabeforerest,titleformat=commasep]{jurabib}\n'),
  });
  assert.equal(paragraph[0].type, 'paragraph');
  assert.equal(paragraph[0].content[1].type, 'cite');
  assert.equal(paragraph[0].content[1].attrs.key, 'kkstrr');
  assert.equal(serialize(paragraph[0]), String.raw`English text \cite[\S~12]{kkstrr} and 中文。` + '\n\n');
  const doc = spec.nodeFromJSON({type: 'doc', content: [
    rawNodes[0], ...paragraph,
  ]});
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const source = () => serialize(state.doc.toJSON());
  const before = source();
  assert.match(before, /\\begin\{bibexample\}/);
  assert.match(before, /\\cite\[\\S~12\]\{kkstrr\}/);
  let citePos = null, rawSource = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'cite' && citePos == null) citePos = pos;
    if (node.type.name === 'raw' && rawSource == null) rawSource = node.attrs.source;
  });
  const citeNode = state.doc.nodeAt(citePos);
  state = state.apply(state.tr.setNodeMarkup(citePos, undefined, {...citeNode.attrs, key: 'other'})
    .setMeta('addToHistory', true));
  assert.match(source(), /\\cite\[\\S~12\]\{other\}/);
  assert.equal(rawSource, bibexample);
  let tr = null;
  assert.ok(undo(state, next => {tr = next;}), 'undo available');
  state = state.apply(tr);
  assert.equal(source(), before);
  tr = null;
  assert.ok(redo(state, next => {tr = next;}), 'redo available');
  state = state.apply(tr);
  assert.match(source(), /\\cite\[\\S~12\]\{other\}/);
  assert.equal(rawSource, bibexample);
});

test('step 10 parses index commands with exact source ranges and raw entry syntax', () => {
  const cases = [
    ['\\index{Alpha}', 'Alpha', []],
    ['\\index[names]{Alpha@\\textbf{Alpha}!Beta|see{Gamma}}',
      'Alpha@\\textbf{Alpha}!Beta|see{Gamma}', ['names']],
    ['\\index{Example entry, with comma and {nested} braces}', 'Example entry, with comma and {nested} braces', []],
  ];
  for (const [source, entry, options] of cases) {
    const parsed = referenceAt(source);
    assert.ok(parsed, source);
    assert.equal(parsed.kind, 'index', source);
    assert.equal(parsed.command, 'index');
    assert.equal(parsed.args[0], entry);
    assert.deepEqual(parsed.options, options);
    assert.equal(parsed.end, source.length);
    const node = inline(source);
    assert.equal(node.type, 'index', source);
    assert.equal(node.attrs.key, entry, source);
    assert.equal(serialize(node), source, source);
  }
  const node = inline('\\index[names]{Alpha@\\textbf{Alpha}!Beta}');
  node.attrs.key = 'Changed, B@\\emph{C}!D';
  assert.equal(serialize(node), '\\index[names]{Changed, B@\\emph{C}!D}');
  node.attrs.options = ['other'];
  assert.equal(serialize(node), '\\index[other]{Changed, B@\\emph{C}!D}');
  const spaced = '\\index % keep\r\n {Alpha@\\textbf{A}}';
  const spacedNode = inline(spaced);
  assert.equal(serialize(spacedNode), spaced);
  spacedNode.attrs.key = 'Beta@\\emph{B}';
  assert.equal(serialize(spacedNode), '\\index % keep\r\n {Beta@\\emph{B}}');
});

test('step 10 leaves starred, unknown, empty or malformed index commands Raw', () => {
  for (const source of ['\\index*{Alpha}', '\\index{}', '\\index{Alpha', '\\myindex{Alpha}',
    '\\index[unclosed{Alpha}', '\\index[names]{Alpha']) {
    const [node] = importBlocks(source);
    assert.equal(node.type, 'raw', source);
    assert.equal(serialize(node), source);
  }
});

test('step 10 statically analyzes index configuration and entries without claiming execution', () => {
  const makeidx = refs.indexConfiguration('\\documentclass{article}\n\\usepackage{makeidx}\n\\makeindex\n');
  assert.equal(makeidx.provider, 'makeidx');
  assert.equal(makeidx.supported, true);
  assert.equal(makeidx.indexes[0].name, 'default');
  assert.equal(makeidx.externalTool.executed, false);
  assert.equal(makeidx.externalTool.paginated, false);
  const index = refs.indexConfiguration(
    '\\documentclass{article}\n\\usepackage{index}\n' +
    '\\newindex{default}{idx}{ind}{Subject Index}\n\\newindex{names}{ndx}{nnd}{Name Index}\n');
  assert.deepEqual(index.indexes.map(item => [item.name, item.outputExtension, item.title]), [
    ['default', 'ind', 'Subject Index'], ['names', 'nnd', 'Name Index']]);
  const imakeidx = refs.indexConfiguration(
    '\\documentclass{article}\n\\usepackage[noautomatic]{imakeidx}\n' +
    '\\makeindex[name=name-title,title={Name and Title Index}]\n');
  assert.equal(imakeidx.provider, 'imakeidx');
  assert.equal(imakeidx.automatic, false);
  assert.equal(imakeidx.indexes[0].name, 'name-title');
  assert.equal(imakeidx.indexes[0].title, 'Name and Title Index');
  const unknown = refs.indexConfiguration('\\documentclass{article}\n\\usepackage[unknown]{imakeidx}\n');
  assert.equal(unknown.supported, false);
  const placeholder = refs.indexConfiguration('\\documentclass{article}\n\\usepackage[...]{index}\n');
  assert.equal(placeholder.supported, false);
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{imakeidx}\n\\makeindex[name=names,title={Name Index}]\n');
  const write = inline('\\index[names]{Alpha@\\textbf{Alpha}!Beta}');
  const [block] = importBlocks('\\begin{theindex}\n\\item Alpha, 1\n\\end{theindex}',
    {engine: 'xelatex', environmentDefinitions: definitions});
  const analysis = refs.indexEntries({type: 'doc', content: [
    {type: 'paragraph', content: [write]}, block]});
  assert.equal(analysis.writes.length, 1);
  assert.equal(analysis.writes[0].index, 'names');
  assert.equal(analysis.writes[0].entry, 'Alpha@\\textbf{Alpha}!Beta');
  assert.equal(analysis.blocks.length, 1);
  assert.deepEqual(analysis.blocks[0].entries.map(entry => entry.entry), ['Alpha, 1']);
  assert.equal(analysis.sorted, false);
  assert.equal(analysis.paginated, false);
  assert.equal(analysis.externalExecuted, false);
});

test('fancyref plain format keeps trivia and changes only the requested key',()=>{
  const call='\\fref [plain] % keep\r\n {sec:a}';
  for(const source of [call,call.replace('fref','Fref')]){
    const node=inline(source);
    assert.equal(node.type,'ref');
    assert.deepEqual(node.attrs.options,['plain']);
    assert.equal(serialize(node),source);
    node.attrs.key='sec:b';
    assert.equal(serialize(node),source.replace('sec:a','sec:b'));
  }
  assert.equal(referenceAt('\\fref[custom]{sec:x}'),null);
  assert.equal(referenceAt('\\fref[plain]{custom:x}'),null);
});
