import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mathEditorSource,mathDocumentSource,numberedMathRows,appendAlignmentPair} from '../apps/web/latex/math-environments.mjs';
import {withoutPlaceholders} from '../apps/web/latex/math-delimiters.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {referenceAt,serializeReference} from '../apps/web/latex/reference-commands.mjs';

const inline={inline:true};
test('C01 explicit operator limits are not contradicted by a preview-only modifier',()=>{
  for(const gap of [' ', ' % keep\r\n ']){
    const source='\\sum'+gap+'\\limits_{i}x';
    assert.equal(mathEditorSource(source,inline),source);
  }
});
test('C02 an authored nolimits at one operator cannot persist the display modifier at another',()=>{
  const source='\\sum\\nolimits_i x + \\prod_j y';
  const editing=mathEditorSource(source,inline);
  assert.equal(mathDocumentSource(editing.replace('y','z'),source,inline),source.replace('y','z'));
});
test('C03 a grouped tag is counted, hidden from MathLive and retained after an edit',()=>{
  const source='\\begin{align*}x&=2\\tag*{$A_{1}$}\\label{L}\\end{align*}';
  assert.deepEqual(numberedMathRows({latex:source}),[{index:0,label:'L',tag:'$A_{1}$',tagStar:true}]);
  const value='\\begin{aligned}x&=2\\end{aligned}';
  assert.equal(mathEditorSource(source),value);
  assert.equal(mathDocumentSource(value.replace('2','3'),source),source.replace('2','3'));
});
test('C04 XeLaTeX counts an empty alignment row after a final line break',()=>{
  const latex='\\begin{align}x&=2\\\\\r\n\\end{align}';
  assert.equal(numberedMathRows({latex}).length,2);
  assert.equal(appendAlignmentPair(latex).match(/\\placeholder/g).length,5);
});
test('C05 root siblings retain the numbered alignat and flalign wrappers',()=>{
  for(const [name,options] of [['alignat','{1}'],['flalign','']]){
    const source='\\begin{'+name+'}'+options+'x&=y\\label{L}\\end{'+name+'}';
    assert.equal(mathDocumentSource(mathEditorSource(source)+'z',source),source.replace('=y','=yz'));
  }
});
test('C06 the final row spacing survives a normalized field edit',()=>{
  const source='\\begin{align}x&=y\\\\*[4pt]\r\n\\end{align}';
  const edit=mathEditorSource(source).replace('y','z');
  assert.equal(mathDocumentSource(edit,source),source.replace('y','z'));
});
test('C07 a comment in a raw display remains in place when the hidden equation tag is restored',()=>{
  const source='x % original\r\n + y\\tag{A}';
  assert.equal(mathDocumentSource('x  + z',source),source.replace('y','z'));
});
test('C08 placeholder cleanup preserves comments and row-break spelling',()=>{
  const source='x% \\placeholder{} example\r\n\\\\placeholder{}+\\placeholder{}';
  assert.equal(withoutPlaceholders(source),source.slice(0,-14));
});
test('C09 nested indices accept whitespace after the root command and serialize once',()=>{
  const source='\\sqrt [\\sqrt [2]{x}]{y}';
  const saved='\\sqrt [{\\sqrt [2]{x}}]{y}';
  assert.equal(withoutPlaceholders(source),saved);
  assert.equal(withoutPlaceholders(saved),saved);
});
test('C10 editing a single reference with a literal comma retains spaces and comments as a single key',()=>{
  const source='\\ref{ first, second }';
  const attrs=referenceAt(source);
  assert.equal(serializeReference({...attrs,key:'new,other'}),'\\ref{ new,other }');
});
test('C11 a hidden trailing comment cannot swallow a serialized row label',()=>{
  const source='\\begin{align}x&=2% tail\r\n\\end{align}';
  const saved=serialize({type:'mathBlock',attrs:{latex:source,label:'eq:x',labelRow:0}}).trim();
  assert.equal(numberedMathRows({latex:saved})[0].label,'eq:x');
  assert.ok(saved.includes('% tail\r\n'));
});
