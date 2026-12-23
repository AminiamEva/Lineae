import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceStructure} from '../apps/web/latex/source-structure.mjs';
import {parseInline} from '../apps/web/latex/inline.mjs';
import {escapeText} from '../apps/web/latex/inline.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {readPageSetup,writePageSetup} from '../apps/web/latex/geometry.mjs';
import {sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';

const blocks = source => parseDocument(source,{fragment:true})?.blocks.flatMap(raw=>importBlocks(raw))??[];

test('L5: a fragment with a literal begin document line keeps all content inside the body',()=>{
  const source='Intro.\n\n\\begin{document}\nText.';
  const nodes=blocks(source);
  assert.equal(nodes.length,2);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[0].content[0].text,'Intro.');
  assert.equal(nodes[1].type,'raw');
  assert.equal(nodes[1].attrs.source,'\\begin{document}\nText.');
});
test('L6: a CR-ending fragment round-trips without a stray carriage return',()=>{
  const source='First.\r';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[0].content[0].text,'First.');
  assert.equal(serialize(nodes[0]).trim(),'First.');
});
test('empty fragment parses to no blocks',()=>{
  assert.deepEqual(blocks(''),[]);
});
test('L7: \\verb* accepts * as its delimiter',()=>{
  const tokens=[...sourceStructure('\\verb**$x$*')];
  assert.equal(tokens.some(token=>token.kind==='inlineMath'),false,'$ inside verb content is not math');
  assert.equal(tokens.at(-1)?.kind==='invalid',false);
  const nodes=blocks('\\verb**$x$* and text.');
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'paragraph');
  assert.deepEqual(nodes[0].content[0],{type:'rawInline',attrs:{source:'\\verb**$x$*',label:'$x$'}});
  assert.equal(serialize(nodes[0]).trim(),'\\verb**$x$* and text.');
});
test('L8: \\verb content must not swallow a closing delimiter on the next line',()=>{
  const tokens=[...sourceStructure('\\verb|xy\rMore|')];
  assert.equal(tokens.at(-1)?.kind,'invalid','a verb spanning a line break degrades conservatively');
});
test('L9: astral-plane verb delimiters tokenize as one code point',()=>{
  const tokens=[...sourceStructure('\\verb😀a😃$x$😀 after')];
  assert.equal(tokens.some(token=>token.kind==='inlineMath'),false,'$ inside verb content is not math');
  assert.equal(tokens.at(-1)?.kind==='invalid',false);
});
test('a verbatim inline node preserves an astral delimiter and its contents',()=>{
  const source='\\verb\u{1f600}a\u{1f603}$x$\u{1f600} after';
  const [node]=blocks(source);
  assert.equal(node.content[0].attrs.label,'a\u{1f603}$x$');
  assert.equal(serialize(node).trim(),source);
});
test('L10: inline math may contain escaped dollars',()=>{
  const nodes=parseInline('$a\\$b$ text');
  assert.ok(nodes,'escaped dollar inside $...$ parses');
  assert.equal(nodes[0].math,'a\\$b');
  assert.equal(parseInline('$x\\$'),null,'an escaped dollar with no bare closer stays conservative');
  assert.equal(parseInline('\\(x\\)y\\) text'),null,'a stray \\) after \\(...\\) stays conservative');
});
test('L15: footnotes accept nested braces',()=>{
  const nodes=parseInline('Text \\footnote{outer {inner} done} more');
  assert.ok(nodes,'nested braces inside \\footnote parse');
  assert.equal(nodes.find(part=>part.footnote)?.footnote,'outer {inner} done');
});
test('L14: \\item inside non-list environments does not split the block into items',()=>{
  const source='\\begin{quote}\nQuoted.\n\n\\item not a list\n\nMore.\n\\end{quote}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.notEqual(nodes[0].type,'bulletList');
  assert.ok(['blockquote','raw'].includes(nodes[0].type),'quote with \\item stays a quote or degrades safely');
});
test('L17: a stray closing brace degrades only its own block',()=>{
  const source='First paragraph.\n\nSecond } stray.\n\nThird paragraph.\n';
  const nodes=blocks(source);
  assert.equal(nodes.length,3);
  assert.equal(nodes[0].type,'paragraph');
  assert.equal(nodes[2].type,'paragraph');
  assert.equal(nodes[2].content[0].text,'Third paragraph.');
});
test('L12: an equation label keeps the space before \\label on re-serialization',()=>{
  const source='\\begin{equation}\nx \\label{eq:one}\n\\end{equation}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'mathBlock');
  assert.equal(nodes[0].attrs.label,'eq:one');
  assert.equal(nodes[0].attrs.latex,'\nx');
  assert.equal(nodes[0].attrs.labelSource,' \\label{eq:one}\n');
  assert.equal(serialize(nodes[0]).trim(),source);
});
test('L12b: an equation label before the body keeps its position on re-serialization',()=>{
  const source='\\begin{equation}\n\\label{eq:two} x\n\\end{equation}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'mathBlock');
  assert.equal(nodes[0].attrs.label,'eq:two');
  assert.equal(nodes[0].attrs.labelBefore,true);
  assert.equal(serialize(nodes[0]).trim(),source);
});
test('L19: a literal environment without a clean end keeps the remainder opaque but valid',()=>{
  const tokens=[...sourceStructure('\\begin{verbatim}\nnever closed\n\\end{verbatim} trailing junk\n')];
  assert.equal(tokens.at(-1)?.kind,'invalid','unclosed literal environment is an invalid remainder');
});
test('L23: unknown commands inside headings degrade safely to raw',()=>{
  const source='\\section{Title \\weirdcommand}';
  const nodes=blocks(source);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].type,'raw');
  assert.equal(nodes[0].attrs.source,source);
});
test('L20: a listing keeps its wrapper bytes through re-serialization',()=>{
  const crlf='\\begin{lstlisting}[language=Python]\r\ncode\r\n\\end{lstlisting}';
  const [node]=blocks(crlf);
  assert.equal(node.type,'codeBlock');
  assert.equal(serialize(node).trim(),crlf,'CRLF and option spelling survive untouched');
  const edited={...node,content:[{type:'text',text:'code changed'}]};
  assert.equal(serialize(edited).trim(),'\\begin{lstlisting}[language=Python]\r\ncode changed\r\n\\end{lstlisting}');
  const source='\\begin{document}\r\n\\begin{lstlisting}[language=Python]\r\ncode\r\n\\end{lstlisting}\r\n\\end{document}\r\n';
  const projection=sourceProjection(source,{type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)});
  assert.equal(projection.blocks[0].editable,true,'a CRLF listing is editable without normalizing');
});
test('L22: a geometry option is patched in place, keeping other options byte-identical',()=>{
  const preamble='\\documentclass{article}\n\\usepackage[margin=1in,a4paper]{geometry}\n\\begin{document}\n';
  const setup=readPageSetup(preamble);
  assert.equal(writePageSetup(preamble,setup),preamble,'a no-op write keeps every byte');
  const landscape=writePageSetup(preamble,{...setup,orientation:'landscape'});
  assert.equal(landscape,preamble.replace(',a4paper]',',a4paper,landscape]'));
  assert.equal(readPageSetup(landscape).orientation,'landscape');
  const narrowed=writePageSetup(preamble,{...setup,margins:{top:'2cm',right:'2cm',bottom:'2cm',left:'2cm'}});
  assert.equal(narrowed,preamble.replace('margin=1in','margin=2cm'));
  const swapped=writePageSetup(preamble,{...setup,paper:'letter'});
  assert.equal(swapped,preamble.replace('a4paper','letterpaper'));
  const crlf='\\documentclass{article}\r\n\\begin{document}\r\n';
  assert.match(writePageSetup(crlf,{paper:'a5',margin:'1cm'}),/\r\n\\begin\{document\}/);
});
test('L25: escapeText fallback characters are all valid single-token escapes',()=>{
  assert.equal(escapeText('{}%$&#_'),'\\{\\}\\%\\$\\&\\#\\_');
  const hostile='a{b}c%d$e&f#g_h~i^j\\k';
  assert.equal(blocks(escapeText(hostile))[0].content.map(part=>part.text).join(''),hostile,'every escaped character re-imports as itself');
});
test('L26: unknown environments survive a canonical re-import cycle as Raw bytes',()=>{
  const source='\\begin{future}[opt]{arg}\npayload {a} % comment\n\\end{future}\n\nAfter.\n';
  const once=blocks(source);
  assert.deepEqual(once.map(node=>node.type),['raw','paragraph'],'unknown environment stays Raw');
  const canonical=serialize({type:'doc',content:once});
  assert.equal(canonical,'\\begin{future}[opt]{arg}\npayload {a} % comment\n\\end{future}\n\nAfter.\n\n','canonical export keeps the Raw payload and settles separators once');
  const twice=blocks(canonical);
  assert.deepEqual(twice.map(node=>node.type),['raw','paragraph'],'the canonical form re-imports to the same tier');
  assert.equal(serialize({type:'doc',content:twice}),canonical,'the cycle is a byte fixpoint');
});

test('editing listing language preserves independent options, literal content and line endings',()=>{
  const header=String.raw`\begin{lstlisting}[caption={a, language=X [b]}, language = Python ,label={alg:bfs},numbers=left]`;
  const source=[header,'print("50%")',String.raw`\end{lstlisting}`].join('\r\n');
  const [node]=blocks(source);
  assert.equal(node.type,'codeBlock');
  assert.equal(node.attrs.language,'Python');
  const write=language=>serialize({...node,attrs:{...node.attrs,language}}).trimEnd();
  assert.equal(write('Python'),source);
  assert.equal(write('C++'),source.replace(' = Python ',' = C++ '));
  assert.equal(write(null),source.replace(' language = Python ,',''));
  const [withoutLanguage]=blocks(write(null));
  assert.equal(serialize({...withoutLanguage,attrs:{...withoutLanguage.attrs,language:'Java'}}).trimEnd(),
    write(null).replace('numbers=left]','numbers=left,language=Java]'));
  assert.equal(serialize({...node,content:[{type:'text',text:'  $x$'}]}).trimEnd(),source.replace('print("50%")','  $x$'));
  const [onlyLanguage]=blocks(source.replace(header,'\\begin{lstlisting}[language=Python]'));
  assert.equal(serialize({...onlyLanguage,attrs:{...onlyLanguage.attrs,language:null}}).trimEnd(),
    source.replace(header,'\\begin{lstlisting}'));
});

test('verbatim keeps its original environment, literal body and compact empty form',()=>{
  for(const source of ['\\begin{verbatim}\r\n  $x$ % literal\r\n  \\end{verbatim}',
    '\\begin{verbatim}\n\\end{verbatim}',
    '\\begin{verbatim*}\r\n  $x$ % literal\r\n  \\end{verbatim*}',
    '\\begin{verbatim*}\n\\end{verbatim*}']){
    const [node]=blocks(source);
    assert.equal(node.type,'codeBlock');
    assert.equal(serialize(node).trimEnd(),source);
    const revised=serialize({...node,content:[{type:'text',text:'python'}]}).trimEnd();
    const environment=source.startsWith('\\begin{verbatim*}')?'verbatim*':'verbatim';
    assert.equal(revised,source.includes('\r')?source.replace('  $x$ % literal','python'):
      '\\begin{'+environment+'}\npython\n\\end{'+environment+'}');
  }
  for(const source of ['\\begin{minted}{\\customLanguage}\nx\n\\end{minted}',
    '\\begin{lstlisting}[language=A,language=B]\nx\n\\end{lstlisting}']){
    const [node]=blocks(source);
    assert.equal(node.type,'raw');
    assert.equal(node.attrs.source,source);
  }
});

test('step 13 malformed, comment, CRLF, custom and depth counterexamples keep whole bytes', () => {
  const definitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{jurabib}
\newenvironment{bibexample}{A}{B}
\newenvironment{bibsample}[1]{A}{B}
\newenvironment{citations}{A}{B}
\newenvironment{bibitemlist}[1]{A}{B}
`);
  const importFragment = (source, options = {}) => importBlocks(source, {
    engine: 'xelatex', environmentDefinitions: definitions, ...options,
  });
  const cases = [
    ['unclosed', String.raw`\begin{bibitemlist}
\item orphan {brace`],
    ['illegal parameters', String.raw`\begin{bibsample}[ok]{extra}
\item Doe 2000
\end{bibsample}`],
    ['illegal optional', String.raw`\begin{bibitemlist}[a][b]
\item Knuth
\end{bibitemlist}`],
    ['unknown macro', String.raw`\begin{bibexample}
\item \unknownmacro{x}
\end{bibexample}`],
    ['comment', String.raw`\begin{citations}
% keep comment
\item[LaTeX] Text.
\end{citations}`],
  ];
  for (const [name, source] of cases) {
    const nodes = importFragment(source);
    assert.equal(nodes.length, 1, name);
    assert.equal(nodes[0].type, 'raw', name);
    assert.equal(nodes[0].attrs.source, source, name);
    assert.equal(serialize(nodes[0]), source, name);
  }
  const crlf = String.raw`\begin{bibexample}` + '\r\n' + String.raw`\item Doe, 2000.` + '\r\n' + String.raw`\end{bibexample}`;
  const crlfNodes = importFragment(crlf);
  assert.equal(crlfNodes.length, 1);
  assert.equal(crlfNodes[0].type, 'raw');
  assert.equal(crlfNodes[0].attrs.source, crlf);
  assert.equal(serialize(crlfNodes[0]), crlf);

  const unclosedWithProse = 'Before.\n\n' + String.raw`\begin{bibexample}
\item Closed?

After.`;
  const unclosedNodes = blocks(unclosedWithProse);
  assert.equal(unclosedNodes[0].type, 'paragraph');
  assert.equal(unclosedNodes[1].type, 'raw');
  assert.equal(unclosedNodes[1].attrs.source, String.raw`\begin{bibexample}
\item Closed?

After.`);
  assert.equal(serialize({type: 'doc', content: unclosedNodes}), unclosedWithProse);

  const depthSource = String.raw`\begin{quote}
Nested.
\end{quote}`;
  const depth = importFragment(depthSource, {environmentDepth: 33});
  assert.equal(depth.length, 1);
  assert.equal(depth[0].type, 'raw');
  assert.equal(depth[0].attrs.source, depthSource);
});
