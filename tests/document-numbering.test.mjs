import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {counterProfile,formatCounter} from '../apps/web/latex/counter-profile.mjs';
import {planPagination} from '../apps/web/latex/typeset-layout.mjs';
const schema=new Schema({nodes:{doc:{content:'block*',attrs:{layoutPreamble:{default:''}}},text:{group:'inline'},heading:{group:'block',content:'inline*',attrs:{level:{default:1},command:{default:null},numbered:{default:true},label:{default:null}}},appendixStart:{group:'block',atom:true},counterDirective:{group:'block',atom:true,attrs:{latex:{default:''}}},mathBlock:{group:'block',atom:true,attrs:{latex:{default:'x'},delimiter:{default:'equation'},label:{default:null}}},documentImage:{group:'block',atom:true,attrs:{captionEnabled:{default:true},captionNumbered:{default:true},caption:{default:'Image'},label:{default:null}}},table:{group:'block',atom:true,attrs:{captionEnabled:{default:true},captionNumbered:{default:true},caption:{default:'Table'},label:{default:null}}},theoremBlock:{group:'block',content:'block*',attrs:{kind:{default:'theorem'},title:{default:null},begin:{default:null},end:{default:null}}},paragraph:{group:'block',content:'inline*'},label:{group:'inline',inline:true,atom:true,attrs:{key:{default:''}}}}});
const heading=(title,command='chapter',extra={})=>({type:'heading',attrs:{command,...extra},content:[{type:'text',text:title}]}),equation=label=>({type:'mathBlock',attrs:{label}}),image=label=>({type:'documentImage',attrs:{label}}),table=label=>({type:'table',attrs:{label}});
const theorem=(kind,key,extra={})=>({type:'theoremBlock',attrs:{kind,...extra},content:[{type:'paragraph',content:key?[{type:'label',attrs:{key}}]:[]}]});
const doc=(content,preamble='\\documentclass{report}')=>schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble:preamble},content});
test('chapters, appendix equations, figures, tables and labels share resets',()=>{
 const numbering=documentNumbers(doc([heading('Main'),equation('e1'),image('f1'),table('t1'),{type:'appendixStart'},heading('Proof'),equation('ea'),image('fa'),table('ta'),heading('Extra'),equation('eb')]));
 assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['e1','1.1'],['f1','1.1'],['t1','1.1'],['ea','A.1'],['fa','A.1'],['ta','A.1'],['eb','B.1']]);
});
test('article appendices leave global equation numbers intact unless numberwithin is requested',()=>{
 const content=[heading('Main','section'),equation('one'),{type:'appendixStart'},heading('Proof','section'),equation('two')];
 assert.deepEqual(documentNumbers(doc(content,'\\documentclass{article}')).labels.map(item=>item.number),['1','2']);
 assert.deepEqual(documentNumbers(doc(content,'\\documentclass{article}\n\\numberwithin{equation}{section}')).labels.map(item=>item.number),['1.1','A.1']);
});
test('explicit equation tags do not consume a counter and starred chapters do not reset it',()=>{
 const content=[heading('Main'),equation('first'),{type:'mathBlock',attrs:{latex:'x\\tag{T}',label:'tag'}},heading('Notes','chapter',{numbered:false}),equation('second')];
 assert.deepEqual(documentNumbers(doc(content)).labels.map(item=>item.number),['1.1','T','1.2']);
});
test('declarative names, counter formats, depth, and class options are honored',()=>{
 const profile=counterProfile('\\documentclass[openany]{book}\n\\renewcommand{\\appendixname}{Supplement}\n\\renewcommand{\\theequation}{\\thechapter-\\Roman{equation}}');
 assert.equal(profile.openRight,false);assert.equal(profile.names.appendix,'Supplement');assert.equal(formatCounter('equation',{chapter:2,equation:4},profile,true),'B-IV');
 assert.equal(counterProfile('% \\documentclass{book}\n\\documentclass {report}').className,'report');
});
test('reference records carry type, title, anchor and page slot',()=>{
 const numbering=documentNumbers(doc([heading('Main','chapter',{label:'chap:main'}),equation('e1'),image('f1'),table('t1')]));
 const byKey=Object.fromEntries(numbering.labels.map(item=>[item.key,item]));
 assert.deepEqual([byKey['chap:main'].type,byKey['chap:main'].title,byKey['chap:main'].anchor,byKey['chap:main'].page],['chapter','Main','chapter.1',null]);
 assert.deepEqual([byKey.e1.type,byKey.e1.anchor,byKey.e1.title],['equation','equation.1.1','x']);
 assert.deepEqual([byKey.f1.type,byKey.f1.anchor,byKey.f1.title],['figure','figure.1.1','Image']);
 assert.deepEqual([byKey.t1.type,byKey.t1.anchor,byKey.t1.title],['table','table.1.1','Table']);
});
test('book chapters may start on recto while report chapters use the next page',()=>{
 const geometry={pageHeight:100,pageGap:10,marginTop:10,marginBottom:10};
 assert.deepEqual(planPagination([{top:10,height:15},{top:30,height:20,forceBreak:'odd'}],geometry).translations,[0,200]);
 assert.deepEqual(planPagination([{top:10,height:15},{top:30,height:20,forceBreak:true}],geometry).translations,[0,90]);
});
test('body declarations immediately change appendix names, formats and counters without leaking stale counters',()=>{
 const source='\\appendix\n\\renewcommand{\\appendixname}{Supplement}\n\\renewcommand{\\thechapter}{S-\\Alph{chapter}}\n\\chapter{Proofs}\n\\setcounter{equation}{4}\n\\begin{equation}x\\label{one}\\end{equation}\n\\section{Detail}\n\\begin{equation}y\\label{two}\\end{equation}';
 const content=importBlocks(source),numbering=documentNumbers(doc(content));
 assert.deepEqual(numbering.labels.map(item=>item.number),['S-A.5','S-A.6']);
 assert.equal([...numbering.headings.values()][0].chapterLabel,'Supplement S-A');
 assert.ok(content.filter(node=>node.type==='counterDirective').length===3);
 assert.match(content.map(serialize).join(''),/\\renewcommand\{\\thechapter\}\{S-\\Alph\{chapter\}\}/);
});
test('theorem counters follow section resets and shared declarations',()=>{
 const preamble='\\documentclass{article}\n\\newtheorem{theorem}{Theorem}[section]\n'+
   '\\newtheorem{lemma}[theorem]{Lemma}\n\\newtheorem{proposition}[theorem]{Proposition}';
 const content=[heading('One','section'),theorem('theorem','thm:a'),theorem('lemma','lem:a'),
   theorem('proposition','prop:a'),heading('Two','section'),theorem('theorem','thm:b')];
 const numbering=documentNumbers(doc(content,preamble));
 assert.deepEqual(numbering.labels.map(item=>[item.key,item.number,item.type]),
   [['thm:a','1.1','theorem'],['lem:a','1.2','lemma'],['prop:a','1.3','proposition'],['thm:b','2.1','theorem']]);
});
test('chapter-scoped theorem counters reset at each chapter',()=>{
 const preamble='\\documentclass{book}\n\\newtheorem{theorem}{Theorem}[chapter]';
 const content=[heading('One'),theorem('theorem','t1'),heading('Two'),theorem('theorem','t2')];
 assert.deepEqual(documentNumbers(doc(content,preamble)).labels.map(item=>item.number),['1.1','2.1']);
});
test('a theorem sharing the equation counter consumes the same sequence',()=>{
 const preamble='\\documentclass{article}\n\\newtheorem{corollary}[equation]{Corollary}';
 const content=[equation('e1'),theorem('corollary','c1'),equation('e2')];
 assert.deepEqual(documentNumbers(doc(content,preamble)).labels.map(item=>[item.key,item.number]),
   [['e1','1'],['c1','2'],['e2','3']]);
});
test('theorem records carry env name, shared counter, anchor and swapnumbers',()=>{
 const preamble='\\documentclass{article}\n\\newtheorem{theorem}{Theorem}[section]\n'+
   '\\newtheorem{lemma}[theorem]{Lemma}\n\\swapnumbers\n\\newtheorem{satz}[theorem]{Satz}';
 const content=[heading('One','section'),theorem('theorem','t1'),theorem('lemma','l1'),theorem('satz','s1')];
 const byKey=Object.fromEntries(documentNumbers(doc(content,preamble)).labels.map(item=>[item.key,item]));
 assert.deepEqual([byKey.t1.type,byKey.t1.name,byKey.t1.counter,byKey.t1.anchor,byKey.t1.swap],
   ['theorem','Theorem','theorem','theorem.1.1',false]);
 assert.deepEqual([byKey.l1.type,byKey.l1.name,byKey.l1.counter,byKey.l1.anchor,byKey.l1.number],
   ['lemma','Lemma','theorem','lemma.1.2','1.2']);
 assert.deepEqual([byKey.s1.name,byKey.s1.swap,byKey.s1.number],['Satz',true,'1.3']);
});
test('starred theorems do not step the counter and labels keep the last number',()=>{
 const preamble='\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n\\newtheorem*{remark}{Remark}';
 const content=[theorem('theorem','t1'),theorem('remark','r1'),theorem('theorem','t2')];
 const byKey=Object.fromEntries(documentNumbers(doc(content,preamble)).labels.map(item=>[item.key,item]));
 assert.deepEqual([byKey.t1.number,byKey.r1.number,byKey.t2.number],['1','1','2']);
 assert.equal(byKey.r1.anchor,'theorem.1');
});
test('static, Alph and empty theorem formats keep TeX output',()=>{
 const run=format=>documentNumbers(doc([theorem('theorem','a'),theorem('theorem','b')],
   '\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n\\renewcommand{\\thetheorem}{'+format+'}'))
   .labels.map(item=>[item.number,item.anchor]);
 assert.deepEqual(run('A'),[['A','theorem.A'],['A','theorem.A']]);
 assert.deepEqual(run('\\Alph{theorem}'),[['A','theorem.A'],['B','theorem.B']]);
 assert.deepEqual(run(''),[['',null],['',null]]);
});
test('an earlier theorem moves only the theorem numbers',()=>{
 const preamble='\\documentclass{article}\n\\newtheorem{theorem}{Theorem}[section]';
 const numbers=content=>Object.fromEntries(documentNumbers(doc(content,preamble)).labels.map(item=>[item.key,item.number]));
 assert.deepEqual(numbers([heading('One','section'),equation('e1'),theorem('theorem','t1')]),{e1:'1',t1:'1.1'});
 assert.deepEqual(numbers([heading('One','section'),theorem('theorem','t0'),equation('e1'),theorem('theorem','t1')]),
   {t0:'1.1',e1:'1',t1:'1.2'});
});
test('declaration-free documents keep the editor palette numbered',()=>{
 const numbering=documentNumbers(doc([heading('One','section'),theorem('theorem','t'),theorem('proof','p')],
   '\\documentclass{article}'));
 assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['t','1'],['p','1']]);
});
test('an alias counter steps the counter it aliases',()=>{
 const preamble='\\documentclass{article}\n\\newaliascnt{lemma}{theorem}\n'+
   '\\newtheorem{theorem}{Theorem}\n\\newtheorem{lemma}{Lemma}';
 const numbering=documentNumbers(doc([theorem('theorem','t1'),theorem('lemma','l1'),theorem('theorem','t2')],preamble));
 assert.deepEqual(numbering.labels.map(item=>[item.key,item.number]),[['t1','1'],['l1','2'],['t2','3']]);
});
test('theorem blocks expose declared head, fonts, swap and QED for display',()=>{
 const preamble='\\documentclass{article}\n\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}[section]\n'+
   '\\swapnumbers\n\\newtheorem{lemma}[theorem]{Lemma}';
 const content=[heading('One','section'),theorem('theorem','t1',{title:'Main'}),theorem('lemma','l1'),
   {type:'theoremBlock',attrs:{kind:'proof'},content:[{type:'mathBlock',attrs:{latex:'x\\qedhere'}}]},
   {type:'theoremBlock',attrs:{kind:'proof'},content:[{type:'paragraph'}]}];
 const objects=[...documentNumbers(doc(content,preamble)).objects.values()].filter(item=>item.kind==='theorem');
 assert.deepEqual([objects[0].heading,objects[0].head,objects[0].body],
   ['Theorem 1.1 (Main).','bold','italic']);
 assert.deepEqual([objects[1].heading,objects[1].swap],['1.2 Lemma.',true]);
 assert.equal(objects[2].qed,'');
 assert.deepEqual([objects[3].heading,objects[3].qed],['Proof.','\u25a1']);
});
test('a ctex document heads proofs with the localized name',()=>{
 const numbering=documentNumbers(doc([{type:'theoremBlock',attrs:{kind:'proof'},content:[{type:'paragraph'}]}],
   '\\documentclass{ctexart}'));
 const item=[...numbering.objects.values()].find(entry=>entry.kind==='theorem');
 assert.equal(item.heading,'\u8bc1\u660e.');
});
