import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {prepareSourceTransaction, richSourceChanges, sourceProjection, standaloneInlineInsertionSource, standaloneParagraphDraft} from '../apps/web/src/editor/source-sync.js';

const paragraph=(text='')=>({type:'paragraph',attrs:{},...(text?{content:[{type:'text',text}]}:{})});
const mathBlock=()=>({type:'mathBlock',attrs:{latex:'',display:true,id:'new'}});
const applyChanges=(source,changes)=>changes.slice().sort((a,b)=>a.from-b.from)
  .reduceRight((text,change)=>text.slice(0,change.from)+change.insert+text.slice(change.to),source);

for (const eol of ['\n', '\r\n']) test('inserting a display preserves the source on both sides '+JSON.stringify(eol), () => {
  const source=['\\documentclass{article}','% preamble','\\begin{document}','Lead.','','Second text paragraph. % author','','Tail.','\\end{document}',''].join(eol);
  const original={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const paragraph=original.content[1];
  const prose=text=>({...paragraph,content:[{...paragraph.content[0],text}]});
  const display={type:'mathBlock',attrs:{latex:'',display:true,id:'new'}};
  const doc={...original,content:[original.content[0],prose('Second '),display,prose('text paragraph. '),original.content[2]]};
  const apply=(s,changes)=>changes.reduceRight((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to),s);
  const patch=richSourceChanges(sourceProjection(source,original),doc);
  assert.ok(patch);
  const split=apply(source,patch);
  assert.equal(split,source.replace('Second text','Second '+eol+'\\['+eol+eol+'\\]'+eol+eol+'text'));
  const edited=structuredClone(doc);
  edited.content[2].attrs.latex='x';
  const bodyPatch=richSourceChanges(sourceProjection(split,doc),edited);
  assert.ok(bodyPatch);
  assert.equal(apply(split,bodyPatch),split.replace('\\['+eol+eol+'\\]','\\['+eol+'x'+eol+'\\]'),'editing keeps the multiline display layout');
  const next=structuredClone(doc);
  next.content[3].content[0].text='正文 text paragraph. ';
  const written=standaloneParagraphDraft(split,sourceProjection(split,doc),JSON.stringify(doc),doc,next,3);
  assert.equal(written?.draft,split.replace('text paragraph.','正文 text paragraph.'));
});

for (const eol of ['\n','\r\n']) test('one inline insertion preserves untouched source '+JSON.stringify(eol), () => {
  const source=['\\documentclass{article}','% author','\\begin{document}','Alpha beta gamma.','','Tail.','\\end{document}',''].join(eol);
  const before={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  const projection=sourceProjection(source,before);
  for (const [latex,printed] of [['\\displaystyle x+z','\\displaystyle x+z'],['\\frac{x}{\\placeholder{}}','\\frac{x}{}']]) {
    const after=structuredClone(before);
    after.content[0].content=[{type:'text',text:'Alpha '},{type:'math',attrs:{latex}},{type:'text',text:'beta gamma.'}];
    assert.equal(standaloneInlineInsertionSource(projection,before,after),source.replace('Alpha beta','Alpha $'+printed+'$beta'));
    after.content[1].content[0].text='Changed tail.';
    assert.equal(standaloneInlineInsertionSource(projection,before,after),null);
  }
});

for (const eol of ['\n','\r\n']) {
  test('a display after a new or reimported image keeps the graphic command intact '+JSON.stringify(eol), () => {
    const command='\\includegraphics[width=3cm]{plot.png}';
    const source=['\\documentclass{article}','\\usepackage{graphicx}','% keep','\\begin{document}',
      command,'\\end{document}% end',''].join(eol);
    for(const image of [{type:'documentImage',attrs:{path:'plot.png',width:'3cm'}},importBlocks(command)[0]]){
      const before={type:'doc',content:[image,paragraph()]};
      const after={type:'doc',content:[image,mathBlock()]};
      const result=prepareSourceTransaction(sourceProjection(source,before),after);
      assert.equal(result?.draft,source.replace(command,[command,'\\[','','\\]'].join(eol)));
      const reopened=parseDocument(result.draft).blocks.flatMap(raw=>importBlocks(raw));
      assert.deepEqual(reopened.map(node=>node.type),['documentImage','mathBlock']);
      assert.equal(reopened[0].attrs.path,'plot.png');
    }
  });

  test('display inserted between paragraphs is multiline and keeps spacing '+JSON.stringify(eol), () => {
    const source=['\\documentclass{article}','\\begin{document}','Alpha.','','Beta.','\\end{document}',''].join(eol);
    const before={type:'doc',content:[paragraph('Alpha.'),paragraph('Beta.')]};
    const after={type:'doc',content:[paragraph('Alpha.'),mathBlock(),paragraph('Beta.')]};
    const changes=richSourceChanges(sourceProjection(source,before),after,{editProse:true});
    assert.ok(changes);
    const draft=applyChanges(source,changes);
    assert.equal(draft,source.replace('Alpha.'+eol+eol+'Beta.',
      'Alpha.'+eol+'\\['+eol+eol+'\\]'+eol+eol+'Beta.'));
    assert.ok(sourceProjection(draft,after),'source remains a valid projection');
  });

  test('display replacing a blank paragraph between body text stays multiline '+JSON.stringify(eol), () => {
    const source=['\\documentclass{article}','\\begin{document}','Alpha.\\par','','','','Beta.','\\end{document}',''].join(eol);
    const before={type:'doc',content:[paragraph('Alpha.'),paragraph(),paragraph('Beta.')]};
    const after={type:'doc',content:[paragraph('Alpha.'),mathBlock(),paragraph('Beta.')]};
    const changes=richSourceChanges(sourceProjection(source,before),after,{editProse:true});
    assert.ok(changes);
    const draft=applyChanges(source,changes);
    assert.equal(draft,source.replace('Alpha.\\par'+eol.repeat(4)+'Beta.',
      'Alpha.\\par'+eol+eol+'\\['+eol+eol+'\\]'+eol+eol+'Beta.'));
    assert.ok(sourceProjection(draft,after),'source remains a valid projection');
  });

  test('display inserted at the start of an empty article stays multiline '+JSON.stringify(eol), () => {
    for (const gap of [[],['']]) {
      const source=['\\documentclass{article}','\\begin{document}',...gap,'\\end{document}',''].join(eol);
      const before={type:'doc',content:[paragraph()]};
      const after={type:'doc',content:[mathBlock(),paragraph()]};
      const changes=richSourceChanges(sourceProjection(source,before),after,{editProse:true});
      assert.ok(changes);
      const draft=applyChanges(source,changes);
      assert.equal(draft,['\\documentclass{article}','\\begin{document}','\\[','','\\]','\\end{document}',''].join(eol));
      assert.ok(sourceProjection(draft,after),'source remains a valid projection');
    }
  });
}
