import test from 'node:test';
import assert from 'node:assert/strict';
import {headingAt,shortTitleInput} from '../apps/web/latex/headings.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {prepareSourceTransaction,sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
const t=String.raw;
test('short heading input preserves math and protects literal punctuation',()=>{
  for(const [raw,value] of [['A] B','{A] B}'],['100%','100\\%'],[t`A\% $x_2$`,t`A\% $x_2$`],
    [t`A \emph{B} \(\sum_i i\)`,t`A \emph{B} \(\sum_i i\)`]]){
    assert.equal(shortTitleInput(raw),value);
    assert.equal(headingAt('\\section['+value+']{Title}').title,'Title');
  }
});
test('changing the heading shell leaves its title bytes in place',()=>{
  const source=t`\begin{document}
\section[Short]{A% inside
B \emph{C} D}\label{next}

Neighbor.
\end{document}`;
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(s=>importBlocks(s))};
  const projection=sourceProjection(source,doc);
  for(const [attr,value,old,replacement] of [['shortTitle','New','Short','New'],['label','other','next','other']]){
    const copy=structuredClone(doc);
    copy.content[0].attrs[attr]=value;
    assert.equal(prepareSourceTransaction(projection,copy)?.draft,source.replace(old,replacement));
  }
});
test('deleting the label keeps both comments without creating a new page node',()=>{
  const source=t`\begin{document}
\section{Long}% first
\label % second
{key}

Neighbor.
\end{document}`;
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(s=>importBlocks(s))};
  const projection=sourceProjection(source,doc);
  Object.assign(doc.content[0].attrs,{label:null,labelSource:null});
  const draft=prepareSourceTransaction(projection,doc)?.draft;
  assert.equal(draft,source.replace('\\label % second\n{key}','% second'));
  assert.deepEqual(parseDocument(draft).blocks.flatMap(s=>importBlocks(s)).map(n=>n.type),['heading','paragraph']);
});
