import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {counterProfile,formatCounter} from '../apps/web/latex/counter-profile.mjs';
import {planPagination} from '../apps/web/latex/typeset-layout.mjs';
const schema=new Schema({nodes:{doc:{content:'block*',attrs:{layoutPreamble:{default:''}}},text:{group:'inline'},heading:{group:'block',content:'inline*',attrs:{level:{default:1},command:{default:null},numbered:{default:true},label:{default:null}}},appendixStart:{group:'block',atom:true},counterDirective:{group:'block',atom:true,attrs:{latex:{default:''}}},mathBlock:{group:'block',atom:true,attrs:{latex:{default:'x'},delimiter:{default:'equation'},label:{default:null}}},documentImage:{group:'block',atom:true,attrs:{captionEnabled:{default:true},captionNumbered:{default:true},caption:{default:'Image'},label:{default:null}}},table:{group:'block',atom:true,attrs:{captionEnabled:{default:true},captionNumbered:{default:true},caption:{default:'Table'},label:{default:null}}}}});
const heading=(title,command='chapter',extra={})=>({type:'heading',attrs:{command,...extra},content:[{type:'text',text:title}]}),equation=label=>({type:'mathBlock',attrs:{label}}),image=label=>({type:'documentImage',attrs:{label}}),table=label=>({type:'table',attrs:{label}});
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