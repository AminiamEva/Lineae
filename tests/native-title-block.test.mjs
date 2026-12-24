import test from 'node:test';
import assert from 'node:assert/strict';
import {literalTitleValue,nativeTitleSource,writeDocumentMetadata,writeNativeTitleField} from '../apps/web/latex/document-metadata.mjs';
import {measuredTitleBoxes} from '../apps/web/src/ui/native-title-block.mjs';
import {escapeText} from '../apps/web/latex/inline.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../apps/web/src/editor/default-document.mjs';

const doc=(preamble,body='\\maketitle')=>'\ufeff\\documentclass{article}\r\n'+preamble+'\r\n\\begin{document}\r\n'+body+'\n\\end{document}\r\n';
const apply=(s,k,v,created=false)=>{
  const edit=writeNativeTitleField(nativeTitleSource(s),k,v,created);
  if(!edit)return s;
  const {from,to,insert}=edit.change;
  assert.equal(s.slice(0,from)+insert+s.slice(to),edit.draft);
  return edit.draft;
};
test('author-first blank has one title block and one reversible source patch',()=>{
  const initial=DEFAULT_DOCUMENT_SOURCE,model=nativeTitleSource(initial);
  assert.ok(model.empty);
  assert.equal(apply(initial,'author','',true),initial);
  const first=apply(initial,'author','作者',true);
  assert.match(first,/\\author\{作者\}/);assert.match(first,/\\title\{\}/);
  const second=apply(first,'title','Title 50\\%');
  assert.equal(second.match(/\\maketitle\b/g).length,1);
  assert.equal(second.match(/\\title\{/g).length,1);
  assert.equal(apply(second,'author',''),second.replace('作者',''));
});
test('BOM, local CRLF, commented metadata, body, and TeX date spelling survive edits',()=>{
  const source=doc('% \\title{wrong}\n\\title % note\r\n {Real}\n\\date{\\today}','\\maketitle\n\n正文 % comment\r\n');
  assert.equal(apply(source,'title','New'),source.replace('{Real}','{New}'));
  assert.equal(apply(source,'date','\\today'),source);
  assert.equal(apply(source,'date',''),source.replace('\\today',''));
  assert.equal(apply(source,'date','Dec 4'),source.replace('\\today','Dec 4'));
  assert.equal(nativeTitleSource(source).fields.author,null);
});
test('title edits preserve a literal declaration at the beginning of the body',()=>{
  const source=doc('% authoring note','\\title % keep this annotation\r\n {Initial}\\author{Example}\r\n\\date{}\r\n\\maketitle\r\n\r\nBody.');
  const edit=writeDocumentMetadata(source,'title','Revised');
  assert.equal(edit.draft,source.replace('{Initial}','{Revised}'));
  assert.equal(edit.change.from,source.indexOf('Initial'));
  assert.equal(edit.change.insert,'Revised');
  assert.equal(edit.addMaketitle,false);
});

test('ambiguous metadata, conditional declarations and indirect sources stay untouched',()=>{
  for(const preamble of ['\\iffalse\\date{inactive}\\fi','\\ifdefined\\foo\\title{a}\\else\\title{b}\\fi',
    '\\title{one}\\title{two}','\\author[short]{long}','\\input{other}',
    '\\renewcommand{\\maketitle}{foo}','\\newcommand{\\mytitle}{\\title{X}}','\\def\\date{Wrong}']){
    assert.equal(nativeTitleSource(doc(preamble)),null,preamble);
  }
  assert.equal(nativeTitleSource(doc('','\\maketitle\n\\maketitle')),null);
  assert.equal(nativeTitleSource(doc('','\\input{frontmatter}\n\\maketitle')),null);
  assert.equal(literalTitleValue('\\mydate'),null);
  assert.equal(literalTitleValue('A\\thanks{B}'),null);
  const value='中 A $&#%_{}\\ ~^—';
  assert.equal(literalTitleValue(escapeText(value)),value);
});
test('only matching UTF-8 span, owned placements and a complete frame can supply date ink',()=>{
  const s=doc('% 中文\n\\title{Q}\n\\date{\\today}'),model=nativeTitleSource(s);
  const start=Buffer.byteLength(s.slice(0,model.make));
  const span={kind:'Body',id:7,range:{start,end:start+10}};
  const lines=['Q','','Today'].map((text,i)=>({x:2048,y:4096*(i+1),w:2048,h:800,d:200,
    items:[...text].map((c,j)=>['g',1,c.codePointAt(0),0,2100+100*j,4096*(i+1),100])}));
  const dl={page_width:8000,page_height:32000,lines};
  const frame={pages:new Map([[1,{dl}]]),layout:{placements:[{par_id:7,fragments:[{page:1,first_line:1,last_line:3,xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)}]}]}};
  const measured=measuredTitleBoxes(model,frame,[span]);
  assert.equal(measured.boxes.author[0].text,'');
  assert.equal(measured.boxes.date[0].text,'Today');
  assert.equal(measuredTitleBoxes(model,{...frame,warm:{}},[span]),null);
  assert.equal(measuredTitleBoxes(model,frame,[{...span,id:3}]),null);
  assert.equal(measuredTitleBoxes(nativeTitleSource(s.replace('\\today','')),frame,[span]),null);
});
