import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sourceDiagnostics} from '../apps/web/src/editor/source-diagnostics.mjs';

test('opaque math environments report warnings at their opener in both LF and CRLF',()=>{
  const fixture=readFileSync(new URL('./native-math/fixtures/xelatex-source-fallback.tex',import.meta.url),'utf8');
  for(const separator of ['\n','\r\n']){
    const source=fixture.replace(/\r?\n/g,separator);
    const diagnostics=sourceDiagnostics(source);
    assert.deepEqual(diagnostics.map(({environment})=>environment),['psmallmatrix','subarray','CD','mymatrix']);
    for(const entry of diagnostics){
      assert.equal(entry.severity,'warning');
      assert.equal(source.slice(entry.from,entry.to),'\\begin{'+entry.environment+'}');
    }
    assert.match(diagnostics[2].detail,/\\rightarrow/);
  }
});

test('diagnostics skip comments, literal source, definitions, and supported environments',()=>{
  const source=[
    '\\newenvironment{example}{\\begin{CD}}{\\end{CD}}',
    '\\begin{document}', '% \\begin{CD}', '\\verb|\\begin{mymatrix}|',
    '\\begin{verbatim}', '\\begin{psmallmatrix}', '\\end{verbatim}',
    '\\[\\begin{pmatrix}a\\end{pmatrix}\\]',
    '\\end{document}', '\\begin{CD}',
  ].join('\n');
  assert.deepEqual(sourceDiagnostics(source),[]);
});
