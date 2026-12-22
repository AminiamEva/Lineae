import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDiagnostics} from '../apps/web/src/editor/compile-diagnostics.mjs';

test('rtex source errors retain context and distinct locations across input files', () => {
  const error = {severity:'error', file:'./chapters/one.tex', line:3,
    message:'Undefined control sequence.', context:'l.3 Hello \\BadCommand'};
  const entries = compileDiagnostics([error, error, {...error, file:'./chapters/two.tex'}]);
  assert.deepEqual(entries.map(({file, line}) => [file, line]), [['chapters/one.tex',3], ['chapters/two.tex',3]]);
  assert.match(entries[0].messageZh, /未定义/);
  assert.ok(entries[0].detail.includes(error.context));
});

test('rtex warnings, bad boxes and information keep their meaning on a successful pass', () => {
  const items = [
    {severity:'warning', message:"Reference \x60plot' on page 1 undefined on input line 4."},
    {severity:'warning', message:"Citation \x60Doe' on page 1 undefined on input line 4."},
    {severity:'info', line:5, message:'Overfull \\hbox (10.6pt too wide) in paragraph at lines 5--8'},
    {severity:'info', message:'Underfull \\vbox (badness 10000) has occurred while \\output is active'},
    {severity:'warning', message:'There were undefined references.'},
    {severity:'info', message:'Rerun requested.'},
  ];
  const entries = compileDiagnostics(items, {mainFile:'report.tex'});
  assert.deepEqual(entries.map(({severity}) => severity), ['warning','warning','badbox','badbox','info']);
  assert.deepEqual(entries.map(({line}) => line), [4,4,5,undefined,undefined]);
  assert.equal(entries[0].file, 'report.tex');
  assert.equal(entries[2].endLine, 8);
  assert.match(entries[2].messageZh, /10\.6pt/);
  assert.ok(compileDiagnostics(items, {mainFile:null}).every(entry => !entry.file));
});

test('a failed rtex pass reports a missing input once at the subsequent emergency stop', () => {
  const message = [
    'background pass: capture run produced no main.rtex.json; lualatex exit Some(1)',
    "! LaTeX Error: File \x60missing.tex' not found.",
    'Enter file name:', './main.tex:4: Emergency stop.', '<read *> ', 'l.4 \\input{missing}',
    './main.tex:4:  ==> Fatal error occurred, no output PDF file produced!',
  ].join('\r\n');
  const entries = compileDiagnostics([{severity:'error', message}]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].severity, 'error');
  assert.equal(entries[0].line, 4);
  assert.equal(entries[0].file, 'main.tex');
  assert.match(entries[0].message, /missing\.tex/);
  assert.equal(entries[0].detail, message);
});

test('TeX transcript locations stay local to each diagnostic, including traditional and Windows formats', () => {
  const entries = compileDiagnostics([[
    '! Missing $ inserted.', '<inserted text>', 'l.12 Hello_world',
    'C:\\paper files\\body.tex:9: Undefined control sequence.',
    'Package test Warning: Missing value', '(test) on input line 42.',
    '! LaTeX Error: No source location.',
  ].join('\n')]);
  assert.deepEqual(entries.map(({severity,file,line}) => [severity,file,line]), [
    ['error','main.tex',12], ['error','C:/paper files/body.tex',9], ['warning','main.tex',42],
    ['error',undefined,undefined],
  ]);
  assert.match(entries[0].detail, /Hello_world/);
  assert.doesNotMatch(entries[0].detail, /control sequence/);
});

test('host errors have no source target, even when diagnostic tail contains old source references', () => {
  const [entry] = compileDiagnostics([{code:'timeout', message:'rtex command timed out.',
    diagnosticTail:'old.tex:5: stale', file:'old.tex', line:5}], {build:true, tool:'rtex'});
  assert.equal(entry.severity, 'build');
  assert.equal(entry.file, undefined);
  assert.equal(entry.line, undefined);
  assert.equal(entry.tool, 'rtex');
  assert.match(entry.detail, /old\.tex/);
  assert.equal(compileDiagnostics(['background pass: lualatex was killed (signal: 9)'])[0].severity, 'build');
});
