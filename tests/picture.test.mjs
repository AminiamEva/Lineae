import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePicture,kernelPictureUnit,pictureLabelChange} from '../apps/web/latex/picture.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

test('picture preview uses the kernel origin, endpoints and multiput increments',()=>{
  const source=[
    '\\begin{picture}(45,30)(-2,-1)',
    '\\put(1,2){\\line(1,0){4}} % after a rule',
    '\\linethickness{1pt}',
    '\\multiput(3,4)(10,-2){2}{\\line(0,-1){2}}',
    '\\put(-2,-1){English 中文}',
    '\\end{picture}',
  ].join('\r\n');
  assert.deepEqual(parsePicture(source),{width:45,height:30,objects:[
    {x:3,y:27,x2:7,y2:27,stroke:.4},
    {x:5,y:25,x2:5,y2:27,stroke:1},{x:15,y:27,x2:15,y2:29,stroke:1},
    {x:0,y:30,text:'English 中文'},
  ]});
  const [raw]=importBlocks(source);
  assert.equal(serialize(raw),source);
});

test('unknown primitives and picture providers retain the whole authored source',()=>{
  const source='\\begin{picture}(10,10)\\put(0,0){\\unknown{a}}\\end{picture}';
  assert.equal(parsePicture(source),null);
  assert.equal(serialize(importBlocks(source)[0]),source);
  const preamble='\\documentclass{article}\n\\begin{document}';
  assert.equal(kernelPictureUnit(preamble),1);
  assert.equal(kernelPictureUnit(preamble.replace('\\begin','\\setlength{\\unitlength}{2pt}\n\\begin')),2);
  assert.equal(kernelPictureUnit(preamble.replace('\\begin','\\usepackage{pict2e}\n\\begin')),null);
  assert.equal(kernelPictureUnit(preamble.replace('\\begin','\\renewenvironment{picture}{}{}\n\\begin')),null);
  assert.equal(kernelPictureUnit('% '+preamble),null);
  assert.deepEqual(parsePicture('\\begin{picture}(10,10)\\put(0,0){\\line(1,0){0}}\\end{picture}').objects,[]);
});

test('kernel slope, oval quadrants, and dashed boxes use the known glyphs and rules',()=>{
  const source=String.raw`\begin{picture}(100,80)
  \put(5,5){\vector(2,1){20}}
  \put(40,30){\oval(16,12)}
  \put(65,50){\circle*{5}}
  \put(10,30){\dashbox{2}(9,7){$a+b$}}
  \end{picture}`;
  const preview=parsePicture(source);
  assert.ok(preview.objects.filter(object=>object.path).length>=6);
  assert.ok(preview.objects.some(object=>object.x2!==undefined));
  assert.ok(preview.objects.some(object=>object.label?.[0]?.math==='a+b'));
  assert.equal(parsePicture(source.replace('\\dashbox{2}','\\dashbox{0.0000001}')),null);
});

test('picture label and formula edits patch only their authored range',()=>{
  const body=String.raw`\begin{picture}(40,30)
\put(1,1){English 中文} % keep this
\put(2,3){\makebox(10,10){$a+b$}}
\end{picture}`.replaceAll('\n','\r\n');
  const source='\\documentclass{article}\r\n\\begin{document}\n'+body+'\n\nAfter.\n\\end{document}';
  for(const [old,edit] of [['English 中文','Mixed 文字'],['a+b','a+c']]){
    const doc={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
    const projection=sourceProjection(source,doc);
    assert.ok(projection);
    const node=doc.content.find(node=>node.type==='raw');
    node.attrs.source=node.attrs.source.replace(old,edit);
    const changes=richSourceChanges(projection,doc);
    assert.equal(changes?.length,1);
    const [{from,to,insert}]=changes;
    assert.equal(source.slice(0,from)+insert+source.slice(to),source.replace(old,edit));
  }
  assert.equal(pictureLabelChange(body,body.replace('(1,1)','(2,1)')),null);
  assert.equal(pictureLabelChange(body,body.replace('keep this','deleted')),null);
});
