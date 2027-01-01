import {readFileSync} from 'node:fs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {documentMetadata,writeDocumentMetadata,amsFrontmatter} from '../apps/web/latex/document-metadata.mjs';
import {readGlobalColumns,writeGlobalColumns} from '../apps/web/latex/columns.mjs';

const doc=(body,head='',name='article')=>'\\documentclass{'+name+'}\r\n'+head+'\\begin{document}\r\n'+body+'\r\n\\end{document}\r\n';
const rename=source=>{
  const {draft,change:{from,insert,to}}=writeDocumentMetadata(source,'title','Revised');
  assert.equal(draft,source.slice(0,from)+insert+source.slice(to));
  return draft;
};
test('C12 a second closing marker in a discarded draft does not become live source',()=>{
  const active=doc('\\begin{verbatim}\r\n\\end{document}\r\n\\end{verbatim}\r\nBody.');
  const tail='Old draft\r\n\\end{document}\r\n';
  const parsed=parseDocument(active+tail);
  assert.equal(parsed.end,'\\end{document}\r\n'+tail);
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,active+tail);
});
test('C13 document opening in a preamble macro must not own the title or the body',()=>{
  const source=doc('Body.','\\newcommand{\\demo}{%\r\n\\begin{document}\r\n}\r\n\\title{Old}\r\n');
  const parsed=parseDocument(source);
  assert.equal(parsed.blocks.join(''),'Body.\r\n');
  assert.equal(documentMetadata(parsed.start,'title')?.value,'Old');
});
test('C14 a comment at the end of an opening line cannot redirect title/date edits',()=>{
  const source=doc('Body.').replace('document}\r\n','document} % \\begin{document}\r\n');
  const saved=rename(source);
  assert.equal(saved,source.replace('\\begin{document} %','\\title{Revised}\r\n\\date{}\r\n\\begin{document} %').replace('Body.','\\maketitle\r\n\r\nBody.'));
});
test('C15 only the real AMS abstract determines where the title is printed',()=>{
  const source=doc('\\begin{abstract}Abstract.\\end{abstract}\r\n% \\end{abstract}\r\nBody.','','amsart');
  assert.ok(rename(source).includes('Abstract.\\end{abstract}\\maketitle\r\n'));
});
test('C16 a comment closing bracket inside an AMS short title preserves the long title owner',()=>{
  const source=doc('\\maketitle\r\nBody.','\\title[Short% ]\r\n title]{Original}\r\n','amsart');
  assert.equal(rename(source),source.replace('Original','Revised'));
});
test('C17 disabled AMS authors are absent from the running head and author fields',()=>{
  const source=doc('\\maketitle','\\title{A}\r\n\\iffalse\\author[Fake]{Example}\\fi\r\n\\author[Real]{Current}\r\n','amsart');
  assert.deepEqual(amsFrontmatter(source).authors.map(a=>a.value),['Current']);
});
test('C18 a hidden maketitle cannot suppress printing a newly inserted title',()=>{
  const source=doc('\\iffalse\\maketitle\\fi\r\nBody.');
  assert.ok(rename(source).includes('\\begin{document}\r\n\\maketitle\r\n\r\n\\iffalse'));
});
test('C19 the one-column action works after an option comment, preserving that comment',()=>{
  const source='\\documentclass[a4paper,% , { example\r\n twocolumn]{article}\r\n';
  assert.equal(readGlobalColumns(source,'xelatex'),2);
  const after=writeGlobalColumns(source,1,'xelatex');
  assert.equal(readGlobalColumns(after,'xelatex'),1);
  assert.ok(after.includes('% , { example\r\n'));
  assert.ok(!after.includes('twocolumn'));
  assert.equal(readGlobalColumns(writeGlobalColumns(after,2,'xelatex'),'xelatex'),2);
});

const example=[
  '\\begin{tcblisting}{listing only}',
  '\\documentclass{article}',
  '\\begin{document}',
  'Example.',
  '\\end{document}',
  '\\end{tcblisting}',
].join('\r\n');
const magazine='\\newboxarray{story}\r\n\r\n\\section{Sample}\r\n\r\n'+example+'\r\n';
test('C13 an isolated magazine fragment cannot take its provider from a complete listing example',()=>{
  const corpus=readFileSync(new URL('./fixtures/xelatex-2b/step13-tcolorbox.doc.magazine.tex',import.meta.url),'utf8');
  for(const source of [magazine,corpus]){
    assert.equal(parseDocument(source),null);
    const parsed=parseDocument(source,{fragment:true});
    assert.equal(parsed.start,'');
    assert.equal(parsed.end,'');
    assert.deepEqual(parsed.blocks,[source]);
    for(const options of [{},{engine:'xelatex'},{engine:'lualatex'}]){
      const nodes=parsed.blocks.flatMap(block=>importBlocks(block,options));
      assert.deepEqual(nodes.map(node=>node.type),['raw']);
      assert.equal(serialize(nodes[0]),source);
    }
  }
});
test('C13 unrelated prose remains editable around listings and real documents keep their own boundaries',()=>{
  for(const prefix of ['','% \\newboxarray{story}\r\n','\\newcommand{\\demo}{\\newboxarray{story}}\r\n\r\n']){
    const fragment=prefix+'Before.\r\n\r\n'+example+'\r\n\r\nAfter.';
    const parsed=parseDocument(fragment,{fragment:true});
    assert.equal(parsed.blocks.join(''),fragment);
    const nodes=parsed.blocks.flatMap(block=>importBlocks(block));
    assert.deepEqual(nodes.filter(node=>node.type==='paragraph').map(node=>node.content[0].text),['Before.','After.']);
  }
  const outer=doc('Before.\r\n\r\n'+magazine+'\r\nAfter.');
  assert.equal(parseDocument(outer).blocks.join(''),'Before.\r\n\r\n'+magazine+'\r\nAfter.\r\n');
});
