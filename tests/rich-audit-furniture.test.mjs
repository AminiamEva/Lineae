import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPageFurniture,writePageFurniture,explicitMarks,pageFurnitureText} from '../apps/web/latex/page-furniture.mjs';
const fancy='\\documentclass{article}\r\n\\usepackage{fancyhdr}\r\n\\pagestyle{fancy}\r\n';
const titleps='\\documentclass{article}\r\n\\usepackage{titleps}\r\n'+
  '\\newpagestyle{demo}{\\sethead{\\sectiontitle}{}{\\thesection}\\setfoot{}{\\usepage}{}}\r\n'+
  '\\pagestyle{demo}\r\n\\begin{document}\r\n';
const read=(source,body='')=>readPageFurniture(source,body,'xelatex');
const edit=(source,value)=>{
  const state=read(source);
  state.header.center.odd=state.header.center.even=value;
  return writePageFurniture(source,state,'xelatex');
};
test('C20 a second titleps edit must not redefine the same page style',()=>{
  const result=edit(edit(titleps,'One'),'Two');
  assert.equal(result.match(/\\newpagestyle\{lineaeTitleps\}/g).length,1);
  assert.equal(read(result).header.center.odd,'Two');
  assert.equal(edit(result,'Two'),result);
});
test('C21 titleps heading and number references are restored after a neighboring edit',()=>{
  const saved=edit(titleps,'Draft');
  assert.ok(!saved.includes('@@lineae'));
  const state=read(saved),marks={titleps:{section:{number:'4',text:'Testing'}}};
  assert.equal(pageFurnitureText(state.header.left.odd,1,marks),'Testing');
  assert.equal(pageFurnitureText(state.header.right.odd,1,marks),'4');
});
test('C22 titleps does not append its preamble commands to the document body',()=>{
  const source=titleps.replace('\\begin{document}','  \\begin{document}');
  assert.ok(edit(source,'New').endsWith('  \\begin{document}\r\n'));
});
test('C23 comment or macro examples do not override a live fancyhdr header',()=>{
  const base=fancy+'\\fancyhead[L]{Actual}\r\n';
  for(const example of ['% \\fancyhead[L]{Example}','\\newcommand{\\demo}{\\fancyhead[L]{Example}}'])
    assert.equal(read(base+example).header.left.odd,'Actual');
});
test('C24 applying edited rule widths overrides the original rules',()=>{
  const source=fancy+'\\renewcommand{\\headrulewidth}{1pt}\r\n\\renewcommand{\\footrulewidth}{2pt}\r\n';
  const state=read(source);
  state.rules.headWidth='3pt';state.rules.footWidth='4pt';
  const saved=read(writePageFurniture(source,state,'xelatex'));
  assert.equal(saved.rules.headWidth,'3pt');
  assert.equal(saved.rules.footWidth,'4pt');
});
test('C25 myheadings takes the first actual mark, ignoring commented and literal marks',()=>{
  for(const example of ['% \\markboth{Fake}{Wrong}','\\verb|\\markboth{Fake}{Wrong}|'])
    assert.deepEqual(explicitMarks(example+'\r\n\\markright{Actual}'),{left:'',right:'Actual'});
});
test('C26 editing a neighboring header must not turn imported escaped text into invalid TeX',()=>{
  const source=fancy+'\\fancyhead[L]{A \\& B at 50\\%}\r\n\\begin{document}\r\n';
  const saved=edit(source,'Draft');
  assert.ok(saved.includes('\\fancyhead[L]{A \\& B at 50\\%}\r\n\\fancyhead[C]{Draft}'));
  assert.equal(read(saved).header.left.odd,'A & B at 50%');
});
test('C27 comments before thispagestyle do not hide the initial page override',()=>{
  assert.equal(read(fancy,'% first page\r\n \\thispagestyle{empty}\r\nBody').firstPage,'empty');
});
test('C28 fancyhdr short command optional argument provides the even-page value',()=>{
  const source=fancy.replace('{article}','[twoside]{article}')+'\\lhead[Even]{Odd}';
  assert.deepEqual(read(source).header.left,{odd:'Odd',even:'Even'});
});
test('C29 CR-only managed header blocks stay reversible on repeated writes',()=>{
  const source=(fancy+'\\begin{document}\r\n').replaceAll('\r\n','\r');
  const once=edit(source,'One');
  assert.ok(!once.includes('\n'));
  assert.equal(edit(once,'Two'),once.replace('One','Two'));
});
