import assert from 'node:assert/strict';
import test from 'node:test';
import {breakableWordSource,latinWords,readBreakableWord} from '../apps/web/latex/breakable-word.mjs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const dotted='C10056.01'.repeat(36);

test('a dotted identifier is one run from its first letter to its last digit',()=>{
  assert.deepEqual([...('好坏 '+dotted+' 正文').matchAll(latinWords)].map(match=>match[0]),[dotted]);
});

test('long authored runs stay readable and can be reopened and saved with their original marks',()=>{
  const latin='h'+'j'.repeat(780);
  for(const text of [latin,dotted,'Ame\u0301lie.2','Façade123','ȺƵ\u0327\u0304','A𝟱Z']){
    const encoded=breakableWordSource(text);
    assert.ok(encoded);
    if(text===latin||text===dotted)assert.ok(encoded.includes(text));
    assert.deepEqual(readBreakableWord(encoded+' after'),{text,end:encoded.length});
    const source='prefix '+String.raw`\textbf`+'{'+encoded+'} after';
    const [para]=importBlocks(source);
    const [middle]=para.content.filter(node=>node.text===text);
    assert.deepEqual(middle.marks.map(mark=>mark.type).sort(),['bold','breakableWord']);
    assert.equal(serialize(para).trimEnd(),source);
  }
});

test('unknown TeX, punctuation and already saved long literals retain their original spelling',()=>{
  for(const word of ['', 'a%b','hello world','e{f}','2+2','\u0301','x\\input','中文']){
    assert.equal(breakableWordSource(word),null);
  }
  const encoded=breakableWordSource('AB');
  for(const other of [encoded.replace('1em','2em'),encoded.replace('{AB}','{A\\relax B}'),encoded.slice(0,-1)]){
    assert.equal(readBreakableWord(other),null);
  }
  for(const word of ['h'+'j'.repeat(780),dotted]){
    const source='\\begin{document}\r\n'+word+'\r\n\\end{document}\r\n';
    const content=importBlocks(word);
    assert.equal(content[0].content[0].marks?.some(mark=>mark.type==='breakableWord')??false,false);
    const doc={type:'doc',content};
    assert.deepEqual(richSourceChanges(sourceProjection(source,doc),doc),[]);
  }
});
