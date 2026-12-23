import test from 'node:test';
import assert from 'node:assert/strict';
import {projectLayoutPreamble,projectPageContext} from '../apps/web/src/project/page-context.mjs';
import {classDeclaration} from '../apps/web/latex/counter-profile.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {readPageSetup} from '../apps/web/latex/geometry.mjs';
test('children inherit the master paper without rewriting their preamble',()=>{
 const main='\\documentclass[a4paper]{article}\n\\usepackage[margin=2.2cm]{geometry}\n\\begin{document}\nRoot.\n\\end{document}\n';
 const child='\\documentclass{article}\n\\begin{document}\nChild.\n\\end{document}\n';
 const files=new Map([['main',{draft:main}],['child',{draft:child}]]),project={mainFileId:'main',activeFileId:'child',file:id=>files.get(id)};
 const preamble=parseDocument(child).start,effective=projectLayoutPreamble(project,preamble);
 assert.equal(readPageSetup(effective).paper,'a4');assert.equal(readPageSetup(effective).margin,'2.2cm');assert.equal(files.get('child').draft,child);
 project.activeFileId='main';const changed='\\documentclass[a5paper]{article}\n';assert.equal(projectLayoutPreamble(project,changed),changed);
 assert.equal(projectLayoutPreamble(null,preamble),preamble);
 project.activeFileId='child';files.get('main').draft='Root fragment.';assert.equal(projectLayoutPreamble(project,preamble),'','A fragment master uses its own default paper, not the child preamble');
});

test('1D subfiles class locates the declared parent relative to the current source, without writeback',()=>{
 const parent='\\documentclass[12pt]{article}\r\n\\usepackage[margin=2cm]{geometry}\r\n\\begin{document}\r\nRoot only.\r\n\\end{document}\r\n';
 for(const [id,option,depth] of [
  ['D001','../../../include/open-logic-section',3],['D003','../../../include/open-logic-chapter',3],
  ['D021','../../include/open-logic-part',2],['D286','../../include/open-logic-section',2],['D287','../include/open-logic-part',1],
 ]){
  const path='nested/'.repeat(depth)+'child.tex';
  const target=option.replace(/^(?:\.\.\/)+/,'')+'.tex';
  const current='\\documentclass['+option+']{subfiles}\r\n\\linespread{1.2}\r\n\\begin{document}\r\n';
  const owner={id:'child',path,draft:current+'Child 中文 $a$.\r\n\\end{document}\r\n'};
  const main={id:'main',path:'main.tex',draft:'\\documentclass{book}\n\\begin{document}\nMain.\n\\end{document}\n'};
  const files=new Map([[target,{id:'target',draft:parent}],[main.path,main],[path,owner]]);
  const project={files,activeFileId:'child',mainFileId:'main',file:id=>[...files.values()].find(item=>item.id===id)};
  const effective=projectPageContext(project,current);
  assert.equal(classDeclaration(current).classOptionsRaw,option,id);
  assert.equal(classDeclaration(effective.preamble).className,'article',id);
  assert.equal(readPageSetup(effective.preamble).margin,'2cm',id);
  assert.equal(typesetProfile(effective.preamble).lineHeight,typesetProfile('\\documentclass[12pt]{article}\\linespread{1.2}').lineHeight,id);
  assert.doesNotMatch(effective.preamble,/Root only/);
  assert.equal(owner.draft,current+'Child 中文 $a$.\r\n\\end{document}\r\n');
  files.delete(target);
  assert.deepEqual(projectPageContext(project,current),{preamble:current,status:'unresolved-context'},id);
  assert.equal(projectPageContext(project,current.replace(option,'/outside.tex')).status,'unsafe-path',id);
  assert.equal(projectPageContext(project,current.replace(option,'../../../../../outside.tex')).status,'unsafe-path',id);
 }
});

test('1D standalone retains its declarations but uses the default article paragraph context',()=>{
 for(const [id,option] of [['D004','varwidth=true, border=2pt'],['D026',null],['D284','border=5mm'],['D285','tikz']]){
  const source='\\documentclass'+(option===null?'':'['+option+']')+'{standalone}\n\\begin{document}\n';
  assert.equal(classDeclaration(source).classOptionsRaw,option,id);
  assert.equal(projectLayoutPreamble({activeFileId:'child',mainFileId:'main'},source),source,id);
  assert.equal(typesetProfile(source).baseClassName,'article',id);
  assert.equal(typesetProfile(source).rawClassName,'standalone',id);
  assert.equal(projectLayoutPreamble({activeFileId:'child',mainFileId:'main'},source,'lualatex'),source,id);
  assert.equal(typesetProfile(source,undefined,'lualatex').baseClassName,'article',id);
 }
});
