import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {setNamedFontSizes} from '../apps/web/latex/blocks.mjs';
import {namedFontSizes} from '../apps/web/latex/typeset-layout.mjs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/academic-text-environments.json',import.meta.url),'utf8'));
const parse=(source,name)=>{const nodes=importBlocks(source);assert.equal(nodes.length,1);assert.equal(nodes[0].type,'blockquote');assert.equal(nodes[0].attrs.latexEnvironment,name);return nodes[0];};
const descendants=node=>[node,...(node.content??[]).flatMap(descendants)];
const wrap=body=>'\\begin{document}\r\nBefore.\n\n'+body+'\r\n\nAfter.\n\\end{document}\r\n';
const doc=source=>({type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)});
const apply=(s,edits)=>edits.toReversed().reduce((text,e)=>text.slice(0,e.from)+e.insert+text.slice(e.to),s);

for(const entry of fixture.environments)test('synthetic '+entry.environment+' at line '+entry.line,()=>{
  const node=parse(entry.source,entry.environment),all=descendants(node);
  assert.equal(node.content.filter(n=>n.type==='paragraph').length,entry.environment==='abstract'?7:1);
  assert.equal(all.filter(n=>n.type==='raw').length,0);
  assert.ok(all.some(n=>n.marks?.some(m=>m.type==='bold')));
  if(entry.environment==='abstract')assert.ok(all.some(n=>n.type==='math'));
  assert.equal(serialize(node),entry.source);assert.equal(serialize(JSON.parse(JSON.stringify(node))),entry.source);
});
for(const env of ['abstract','center']){
  test(env+' parses paragraphs, par, inline styles and all display delimiters',()=>{
    const source='\\begin{'+env+'}\nFirst \\textbf{bold} and \\textit{italic} $x$.\\par Second \\(y\\).\r\n\nThird. $$a+b$$ tail.\\[c+d\\]\\end{'+env+'}';
    const node=parse(source,env);assert.deepEqual(node.content.map(n=>n.type),['paragraph','paragraph','paragraph','mathBlock','paragraph','mathBlock']);
    assert.equal(serialize(node),source);
  });
  test(env+' preserves every mixed newline, comment and layout command',()=>{
    const source=' \r\n\\begin{'+env+'}\r\n% fake \\end{'+env+'}\n\\zihao{5}\r\n\\setlength{\\parskip}{0.6em}\nHello.\\par\r\n\\small \\noindent World.\n\\end{'+env+'} \r\n';
    const node=parse(source,env);assert.equal(node.content.length,2);assert.equal(node.content[0].type,'paragraph');assert.equal(serialize(node),source);
  });
  test(env+' empty and layout-only environments survive',()=>{
    for(const body of ['', '\r\n',String.raw`\zihao{5}\setlength{\parskip}{1em}`]){
      const source='\\begin{'+env+'}'+body+'\\end{'+env+'}',node=parse(source,env);
      assert.equal(serialize(node),source);assert.ok(node.content.length);
    }
  });
}
test('nested center and abstract environments keep boundaries',()=>{
  const source=String.raw`\begin{abstract}First.\begin{center}\textbf{Middle}\begin{center}Inner\end{center}\end{center}Last.\end{abstract}`;
  const node=parse(source,'abstract');assert.deepEqual(node.content.map(n=>n.type),['paragraph','blockquote','paragraph']);
  assert.equal(node.content[1].content[1].attrs.latexEnvironment,'center');assert.equal(serialize(node),source);
});
test('abstract/center embedded among ordinary text are separate block nodes',()=>{
  const source=String.raw`Before.\begin{center}Middle\end{center}After.`;
  assert.deepEqual(importBlocks(source).map(n=>n.type),['paragraph','blockquote','paragraph']);
});
test('unknown commands remain Raw while a supported minipage becomes a box',()=>{
  const source=String.raw`\begin{abstract}Known.\par\unknown{keep \par here}\par\begin{minipage}{2cm}opaque\end{minipage}\par End.\end{abstract}`;
  const node=parse(source,'abstract');assert.equal(descendants(node).filter(n=>n.type==='raw').length,1);
  const box=descendants(node).find(n=>n.attrs?.latexEnvironment==='minipage');
  assert.ok(box);assert.equal(box.attrs.atomicBox,true);assert.equal(serialize(node),source);
});
test('macro definitions cannot spoof the outer closing token',()=>{
  const source=String.raw`\begin{center}\newcommand{\x}{\end{center}}\par Real.\end{center}`;
  const node=parse(source,'center');assert.equal(node.content.at(-1).type,'paragraph');assert.equal(serialize(node),source);
});
test('unclosed and mismatched structures stay entirely Raw',()=>{
  for(const s of [String.raw`\begin{abstract}A`,String.raw`\begin{center}A\end{abstract}`,String.raw`\begin{abstract}\begin{center}A\end{abstract}`,String.raw`\begin{abstract}\zihao{5 A\end{abstract}`]){
    const nodes=importBlocks(s);assert.equal(nodes[0].type,'raw');assert.equal(serialize(nodes[0]),s);
  }
});
test('simple groups parse inside environments without expanding unknown commands',()=>{
  const source=String.raw`\begin{abstract}\textbf{Keywords}: {one; {two}; $x$}.\par {\unknown{keep}}\end{abstract}`;
  const node=parse(source,'abstract');assert.equal(node.content[0].type,'paragraph');assert.equal(node.content[1].type,'raw');assert.equal(serialize(node),source);
  assert.equal(importBlocks('{outside group}')[0].type,'raw','outside parsing policy is unchanged');
});
test('editing a supported paragraph preserves layout commands, separators and unknown siblings',()=>{
  const body='\\begin{abstract}\r\n\\zihao{5}\n\\setlength{\\parskip}{.6em}\r\nFirst \\textbf{bold}.\\par\n\\unknown{keep}\r\n\nLast.\n\\end{abstract}',source=wrap(body),document=doc(source),projection=sourceProjection(source,document);
  const container=document.content.find(n=>n.type==='blockquote');assert.ok(container);container.content[0].content[0].text='Edited ';
  const edits=richSourceChanges(projection,document);assert.ok(edits);assert.equal(apply(source,edits),source.replace('First ','Edited '));
});
test('editing a nested environment preserves both original wrappers',()=>{
  const source=wrap(String.raw`\begin{abstract}Start.\par\begin{center}Inside.\end{center}\par End.\end{abstract}`),document=doc(source),projection=sourceProjection(source,document);
  const inner=descendants(document).find(n=>n.attrs?.latexEnvironment==='center');assert.ok(inner);inner.content[0].content[0].text='Changed.';
  assert.equal(apply(source,richSourceChanges(projection,document)),source.replace('Inside.','Changed.'));
});
test('typing in a soft-wrapped abstract preserves identical text in adjacent paragraphs and comments',()=>{
  const paragraphs=[
    'Repeated text,\r\nwhich ends here.',
    'Repeated text,\nwhich ends here. \n% Keep this note, including its trailing spaces.  ',
  ];
  for(const [edited,body] of paragraphs.entries()){
    const source=wrap('\\begin{abstract}\n'+paragraphs.join('\n\n')+'\n\\end{abstract}');
    const document=doc(source),projection=sourceProjection(source,document);
    const paragraph=document.content.find(n=>n.type==='blockquote').content[edited];
    paragraph.content.at(-1).text+='甲%';
    const changes=richSourceChanges(projection,document,{editProse:true});
    assert.equal(changes?.length,1);
    const [change]=changes;
    assert.equal(change.from,change.to);
    assert.equal(change.insert,'甲\\%');
    const start=source.indexOf(body);
    assert.ok(change.from>=start&&change.from<=start+body.split('%')[0].length);
    const updated=apply(source,changes);
    const reparsed=doc(updated).content.find(n=>n.type==='blockquote').content[edited];
    assert.equal(serialize(reparsed),serialize(paragraph));
    assert.ok(updated.includes('% Keep this note, including its trailing spaces.  '));
  }
});
test('edits to neighboring paragraphs retain the full paper environments',()=>{
  for(const entry of fixture.environments){const source=wrap(entry.source),document=doc(source),projection=sourceProjection(source,document);
    document.content[0].content[0].text='Edited.';assert.equal(apply(source,richSourceChanges(projection,document)),source.replace('Before.','Edited.'));
  }
});
test('deleting an opaque child or changing container type is rejected',()=>{
  const source=wrap(String.raw`\begin{abstract}Text.\par\unknown{keep}\end{abstract}`);
  for(const edit of [n=>n.content.pop(),n=>{n.attrs.latexEnvironment='quote';}]){
    const document=doc(source),projection=sourceProjection(source,document),node=document.content.find(n=>n.type==='blockquote');assert.ok(node);edit(node);
    assert.equal(richSourceChanges(projection,document),null);
  }
});
test('quote keeps its original existing semantics',()=>{
  const node=importBlocks(String.raw`\begin{quote}Text.\end{quote}`)[0];assert.equal(node.type,'blockquote');assert.equal(node.attrs?.latexEnvironment,undefined);
  assert.equal(serialize(node),'\\begin{quote}\nText.\n\n\\end{quote}\n\n');
});
test('group parsing does not leak through array callback indices into existing quote paragraphs',()=>{
  const source='\\begin{quote}First.\n\n{Second.}\\end{quote}';
  assert.equal(importBlocks(source)[0].type,'raw');
});
test('unwrapping an environment cannot silently discard its layout directives',()=>{
  const source=wrap(String.raw`\begin{abstract}\zihao{5}Text.\end{abstract}`),document=doc(source),projection=sourceProjection(source,document);
  const at=document.content.findIndex(n=>n.attrs?.latexEnvironment);document.content.splice(at,1,...document.content[at].content);
  assert.equal(richSourceChanges(projection,document),null);
});
test('unsafe nested figure edits cannot fall back silently to old source',()=>{
  const source=wrap(String.raw`\begin{center}\begin{figure}[H]\includegraphics{a.png}\caption{A}\end{figure}\end{center}`),document=doc(source),projection=sourceProjection(source,document);
  descendants(document).find(n=>n.type==='documentImage').attrs.caption='broken {';
  assert.equal(richSourceChanges(projection,document),null);
});
test('numbered math environments and row spacing reuse existing nodes',()=>{
  const source=String.raw`\begin{abstract}Line\\[6pt]break.\par\begin{equation}x=1\label{eq:x}\end{equation}\end{abstract}`;
  const node=parse(source,'abstract');assert.equal(node.content[0].content[1].type,'hardBreak');assert.equal(node.content[1].type,'mathBlock');
  assert.equal(node.content[1].attrs.label,'eq:x');assert.equal(serialize(node),source);
});

// Size/series/shape/family declarations stay local to their group, environment
// or paragraph. The paragraph carries the declaration snapshot and each run
// carries its difference from it; the numbers are the real XeLaTeX 12pt values
// (\small = 10.95pt/13.6pt) recorded in .tmp/1c-evidence/step3/evidence.md.
const twelve=()=>setNamedFontSizes(namedFontSizes('\\documentclass[12pt]{article}'));

test('a bare size declaration sizes its runs and carries the paragraph baseline',()=>{
  twelve();
  const [node]=importBlocks(String.raw`\small 小号文本。`);
  assert.equal(node.type,'paragraph');
  assert.deepEqual(node.attrs.texDeclaration,{lineHeight:'13.6pt'});
  assert.deepEqual(node.content,[{type:'text',text:'小号文本。',marks:[{type:'textStyle',attrs:{fontSize:'10.95pt'}}]}]);
  assert.equal(serialize(node),'{\\fontsize{10.95}{14}\\selectfont 小号文本。}\n\n');
});

test('a declaration before a plain group leaves the prefix at the base size and the group adds no scope',()=>{
  twelve();
  const [node]=importBlocks(String.raw`前缀十二磅 prefix 12。\small{组内十分之九五 inner 10.95} 组外仍是 10.95。`);
  assert.equal(node.type,'paragraph','the inline trap must not fall back to Raw');
  assert.deepEqual(node.content.map(n=>n.text),['前缀十二磅 prefix 12。','组内十分之九五 inner 10.95',' 组外仍是 10.95。']);
  assert.deepEqual(node.content[0].marks,[]);
  for(const run of node.content.slice(1))assert.equal(run.marks[0]?.attrs?.fontSize,'10.95pt');
});

test('closing the brace group restores the enclosing size',()=>{
  twelve();
  const [node]=importBlocks(String.raw`{\small 组内} 组外恢复。`);
  assert.deepEqual(node.content.map(n=>n.marks.length),[1,0]);
  assert.equal(node.content[0].marks[0].attrs.fontSize,'10.95pt');
  assert.equal(serialize(node),'{\\fontsize{10.95}{14}\\selectfont 组内} 组外恢复。\n\n');
});

test('a declaration environment applies inside and restores after its end',()=>{
  twelve();
  const source=String.raw`\begin{small}环境内十分之九五。 \end{small}组外恢复十二磅。`;
  const nodes=importBlocks(source);
  assert.deepEqual(nodes.map(n=>n.type),['blockquote','paragraph']);
  assert.equal(nodes[0].attrs.latexEnvironment,'small');
  assert.deepEqual(nodes[0].content[0].attrs.texDeclaration,{fontSize:'10.95pt',lineHeight:'13.6pt'});
  assert.deepEqual(nodes[1].content[0].marks,[]);
  assert.equal(nodes.map(serialize).join(''),source+'\n\n');
});

test('declaration-only lines stay invisible and roundtrip their bytes',()=>{
  twelve();
  const [node]=importBlocks(String.raw`\normalsize`);
  assert.deepEqual(node,{type:'layoutCommand',attrs:{command:'\\normalsize'}});
  assert.equal(serialize(node),'\\normalsize\n\n');
  const crlf=importBlocks(String.raw`\normalsize`+'\r\n'+String.raw`\section{标题}`+'\r\n'+'正文。');
  assert.deepEqual(crlf.map(n=>n.type),['layoutCommand','heading','paragraph']);
});

test('a quote nesting a declaration environment keeps its bytes and the inner scope',()=>{
  twelve();
  const source=String.raw`\begin{quote}
引文正文十二磅。
\begin{small}引文内环境十分之九五。 \end{small}
引文恢复十二磅。
\end{quote}`;
  const [node]=importBlocks(source);
  assert.equal(node.type,'blockquote');
  assert.equal(node.attrs.latexEnvironment,'quote');
  const small=node.content.find(n=>n.attrs?.latexEnvironment==='small');
  assert.ok(small,'the nested declaration environment keeps its source-backed form');
  assert.deepEqual(small.content[0].attrs.texDeclaration,{fontSize:'10.95pt',lineHeight:'13.6pt'});
  assert.equal(serialize(node),source);
});

test('a declaration import survives a local edit without losing source or declaration',()=>{
  twelve();
  const source=String.raw`\begin{abstract}
\small
摘要正文。
\end{abstract}`;
  const [node]=importBlocks(source);
  assert.equal(node.attrs.latexEnvironment,'abstract');
  const paragraph=node.content[0];
  assert.deepEqual(paragraph.attrs.texDeclaration,{fontSize:'10.95pt',lineHeight:'13.6pt'});
  paragraph.content[0].text='改过的摘要正文。';
  assert.equal(serialize(node),source.replace('摘要正文。','改过的摘要正文。'));
});

test('series, shape and family declarations become marks and em toggles emphasis',()=>{
  twelve();
  const [styled]=importBlocks(String.raw`{\bfseries 粗体} {\itshape 斜体} {\sl 旧斜} {\ttfamily 等宽}`);
  assert.deepEqual(styled.content.filter(n=>n.text.trim()).map(n=>n.marks[0]?.type),['bold','italic','italic','code']);
  const [em]=importBlocks(String.raw`正常 \em 强调中 \em 再切换回正常。`);
  assert.deepEqual(em.content.map(n=>[n.text,n.marks.length]),[['正常 ',0],['强调中 ',1],['再切换回正常。',0]]);
});

test('pt fontsize declarations carry their own baseline and a local baselineskip sets the line height',()=>{
  twelve();
  const [node]=importBlocks(String.raw`A {\fontsize{16}{20}\selectfont B} C`);
  assert.equal(node.content[1].marks[0].attrs.fontSize,'16pt');
  assert.equal(serialize(node),'A {\\fontsize{16}{20}\\selectfont B} C\n\n');
  const [spaced]=importBlocks(String.raw`A\baselineskip=20pt B`);
  assert.deepEqual(spaced.attrs.texDeclaration,{lineHeight:'20pt'});
});

test('canonical exports of declaration paragraphs re-import to the same marks',()=>{
  twelve();
  const [node]=importBlocks(String.raw`{\small 组内} 组外恢复。`);
  const exported=serialize(node);
  assert.equal(exported,'{\\fontsize{10.95}{14}\\selectfont 组内} 组外恢复。\n\n');
  const [again]=importBlocks(exported.trim());
  assert.equal(again.type,'paragraph');
  assert.deepEqual(again.content,node.content);
});

// E704/E760: the babel language environments are source-backed scopes. The
// language is metadata for the paragraph layout; the bytes stay untouched and
// an unknown language stays Raw.
test('english and otherlanguage environments carry a language scope',()=>{
  const source=String.raw`\begin{english}This paragraph is inside English.\end{english}`;
  const node=parse(source,'english');
  assert.equal(node.attrs.environmentSource.language,'english');
  assert.equal(serialize(node),source);
  for(const [body,language] of [
    [String.raw`\begin{otherlanguage}{french}Texte français.\end{otherlanguage}`,'french'],
    [String.raw`\begin{otherlanguage}{UKenglish}British text.\end{otherlanguage}`,'english'],
    [String.raw`\begin{otherlanguage}[variant=british]{english}Text.\end{otherlanguage}`,'english'],
  ]){
    const parsed=parse(body,'otherlanguage');
    assert.equal(parsed.attrs.environmentSource.language,language,body);
    assert.equal(serialize(parsed),body);
    assert.equal(serialize(JSON.parse(JSON.stringify(parsed))),body);
  }
});

test('an unknown or missing otherlanguage argument stays Raw',()=>{
  for(const source of [String.raw`\begin{otherlanguage}{klingon}Text.\end{otherlanguage}`,String.raw`\begin{otherlanguage}Text.\end{otherlanguage}`]){
    const nodes=importBlocks(source);
    assert.equal(nodes[0].type,'raw',source);
    assert.equal(serialize(nodes[0]),source);
  }
});

test('leading line-breaking assignments belong to the part, not the text',()=>{
  const source=String.raw`\begin{english}\tolerance=300 \lefthyphenmin=4
This optimization stays.\end{english}`;
  const node=parse(source,'english');
  assert.deepEqual(node.attrs.environmentSource.parts[0].parameters,{tolerance:300,leftHyphenMin:4});
  assert.equal(node.content[0].content.map(n=>n.text).join(''),'This optimization stays.');
  assert.equal(serialize(node),source);
  node.content[0].content[0].text='This optimisation stays.';
  assert.equal(serialize(node),source.replace('optimization','optimisation'));
  const clone=JSON.parse(JSON.stringify(node));
  assert.deepEqual(clone.attrs.environmentSource.parts[0].parameters,{tolerance:300,leftHyphenMin:4});
  assert.equal(serialize(clone),source.replace('optimization','optimisation'));
});

test('each environment part keeps its own line-breaking prefix',()=>{
  const source='\\begin{english}\\tolerance=300\r\nFirst paragraph.\r\n\r\n\\hyphenpenalty=100 \\exhyphenpenalty=75\r\nSecond paragraph.\r\n\\end{english}';
  const node=parse(source,'english');
  assert.deepEqual(node.attrs.environmentSource.parts.map(p=>p.parameters),[{tolerance:300},{hyphenPenalty:100,exHyphenPenalty:75}]);
  assert.equal(serialize(node),source);
  node.content[1].content[0].text='Second paragraph edited.';
  assert.equal(serialize(node),source.replace('Second paragraph.','Second paragraph edited.'));
});

test('a language environment nests and leaving it restores the outer scope',()=>{
  const source=String.raw`\begin{otherlanguage}{french}\begin{english}English inside.\end{english}\end{otherlanguage}`;
  const node=parse(source,'otherlanguage');
  assert.equal(node.attrs.environmentSource.language,'french');
  const inner=node.content[0];
  assert.equal(inner.type,'blockquote');
  assert.equal(inner.attrs.environmentSource.language,'english');
  node.content[0].content[0].content[0].text='English INSIDE.';
  assert.equal(serialize(node),source.replace('inside','INSIDE'));
  // A plain quote has no language and stays canonical.
  assert.equal(importBlocks(String.raw`\begin{quote}Plain.\end{quote}`)[0].attrs?.environmentSource,undefined);
});
