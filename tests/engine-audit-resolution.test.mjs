import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveEngine} from '../apps/web/src/typesetting/engine-resolution.mjs';
import {cropsOutputPage} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';

const engines=source=>resolveEngine({source}).evidence.map(e=>e.engine);
const xe='\\usepackage{xeCJK}';

test('D01 conditional operands are not extra nested tests',()=>{
  const source='\\newif\\ifdraft\n\\ifx\\ifdraft\\undefined \\directlua{}\\fi\n'+xe;
  assert.deepEqual(engines(source),['xelatex']);
  assert.deepEqual(engines('\\ifdefined A\\fi\n'+xe),['xelatex']);
});

test('D02 commented let assignment has no executable engine dependency',()=>{
  const source='\\let\\alias=% explanation\r\n  \\directlua\n'+xe;
  assert.deepEqual(engines(source),['xelatex']);
});

test('D03 quoted names are literal, but the next primitive still counts',()=>{
  const source='\\string\\directlua \\string x\\XeTeXversion';
  assert.deepEqual(engines(source),['xelatex']);
});

test('D04 a stray brace in one block does not mask later evidence',()=>{
  const source='oops}\r\n\r\n  '+xe;
  assert.deepEqual(resolveEngine({source}).evidence.map(e=>[e.engine,e.line,e.column]),[['xelatex',3,3]]);
});

test('D05 text after a nested end marker in a group cannot hide later requirements',()=>{
  const source='\\def\\sample{\\end{document}}'+xe;
  assert.deepEqual(engines(source),['xelatex']);
});

test('D06 an engine name used as a declaration target is not an invocation',()=>{
  const source='\\DeclareRobustCommand\\directlua[1]{} '+xe;
  assert.deepEqual(engines(source),['xelatex']);
});

test('D08 inactive or trailing preview declarations cannot switch the PDF origin',()=>{
  for(const source of ['\\iffalse\\usepackage{preview}\\fi','\\endinput\n\\documentclass{standalone}'])
    assert.equal(cropsOutputPage(source),false);
  for(const source of ['\\iftrue\\usepackage{preview}\\fi','\\endinput \\documentclass{standalone}'])
    assert.equal(cropsOutputPage(source),true);
});

test('D09 crop detection retains package identities across TeX comments',()=>{
  assert.equal(cropsOutputPage('\\usepackage{graphicx,% note\r\n preview}'),true);
  assert.equal(cropsOutputPage('\\usepackage[active,% note\r\ninactive]{preview}'),false);
});

test('D10 literal endinput stops after its physical line',()=>{
  const source='\\endinput '+xe+'\r\\directlua{}';
  assert.deepEqual(engines(source),['xelatex']);
});
