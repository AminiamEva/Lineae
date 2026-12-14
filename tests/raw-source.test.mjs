import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlock, importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {standardOpaquePresentation} from '../apps/web/latex/source-structure.mjs';

const wrap = body => '\\documentclass{article}\r\n\\begin{document}\n' + body + '\\end{document}\r\n';
const document = text => {
  const parsed = parseDocument(text);
  assert.ok(parsed, 'unsupported or incomplete environments must remain importable');
  assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, text);
  return {type:'doc', content:parsed.blocks.flatMap(importBlocks)};
};
const apply = (text, changes) => {
  assert.ok(changes, 'edits to a separate supported paragraph must be accepted');
  return [...changes].sort((a,b) => b.from-a.from).reduce((value, change) =>
    value.slice(0,change.from) + change.insert + value.slice(change.to), text);
};

test('all 118 1D inventory IDs preserve source through projection and a neighboring edit',()=>{
  const read=name=>readFileSync(new URL('../docs/xelatex-documentclass-audit/'+name,import.meta.url),'utf8');
  const rows=text=>[...text.matchAll(/^\s*\|\s*([DPE]\d+)\s*\|\s*\x60([^\x60]+)\x60\s*\|\s*([^|]+)\|\s*([^|]+)/gm)];
  const plan=read('03-block-1d.md');
  const inventory=new Map(rows(read('01-corpus-inventory.md')).map(row=>[row[1],row]));
  const breakdown=new Map(rows(read('02-work-breakdown.md').split('### 块 1D')[1].split('### 块 1E')[0]).map(row=>[row[1],row]));
  const count={D:0,P:0,E:0};
  for(const [,id,name,column] of breakdown.values()){
    assert.match(plan,new RegExp('\\b'+id+'\\b'),id);
    count[id[0]]++;
    assert.equal(name,inventory.get(id)?.[2],id);
    if(id[0]!=='E'){
      assert.equal(column.trim(),inventory.get(id)?.[3].trim(),id);
    }
    const option=column.trim().replace(/^\x60|\x60$/g,'');
    const argument=column.trim().startsWith('\x60')?'['+option+']':'';
    const declaration=id[0]==='D'?'\\documentclass'+argument+'{'+name+'}':'\\documentclass{article}';
    const pkg=id[0]==='P'?'\\usepackage'+argument+'{'+name+'}% keep':'';
    for(const eol of ['\n','\r\n']){
      const raw=id[0]==='E'?['\\begin{'+name+'}','Body.','\\end{'+name+'}'].join(eol):'\\unknown{Body.}';
      const source=['\ufeff'+declaration,pkg,'\\begin{document}','Before 中文 $a$.','',raw,'',
        'After 中文 $b$.','\\end{document}',''].join(eol);
      const doc=document(source);
      assert.deepEqual(doc.content.map(node=>node.type),['paragraph','raw','paragraph'],id);
      const projection=sourceProjection(source,doc);
      assert.ok(projection,id);
      assert.deepEqual(richSourceChanges(projection,doc),[],id);
      assert.deepEqual(document(source),doc,id);
      const edited=structuredClone(doc);
      edited.content[2].content[0].text='Edited 中文 ';
      assert.equal(apply(source,richSourceChanges(projection,edited)),source.replace('After','Edited'),id);
    }
  }
  assert.deepEqual(count,{D:9,P:99,E:10});
});

for (const [name, option] of [
  ['comment',''], ['filecontents','[overwrite]{generated.tex}'], ['filecontents*','{generated.tex}'],
]) {
  test('literal '+name+' protects fake TeX boundaries and keeps surrounding paragraphs editable', () => {
    const decoy=name==='comment'?'% \\end{comment}\n':'';
    const raw='\\begin{'+name+'}'+option+'\r\n'+decoy+'{ unmatched $ \\input{fake}\r\n\\end{document}\n\\end{'+name+'}';
    const source=wrap('Before 中文.\r\n\n'+raw+'\r\n\nAfter 中文 $x$.\\par\n');
    const doc=document(source);
    assert.deepEqual(doc.content.map(node=>node.type),['paragraph','raw','paragraph']);
    assert.equal(doc.content[1].attrs.source.trimEnd(),raw);
    const projection=sourceProjection(source,doc);
    assert.ok(projection);
    assert.deepEqual(richSourceChanges(projection,doc),[]);
    const edited=structuredClone(doc);
    edited.content[0].content[0].text='Edited 中文.';
    assert.equal(apply(source,richSourceChanges(projection,edited)),source.replace('Before','Edited'));
  });
}

test('filecontents in the preamble cannot replace the real document opening', () => {
  const preamble='\ufeff\\begin{filecontents*}{generated.tex}\r\n\\begin{document}\n\\end{document}\r\n\\end{filecontents*}\n\\documentclass{article}\n';
  const source=preamble+wrap('正文 English $x$.\n').replace('\\documentclass{article}\r\n','');
  const parsed=parseDocument(source);
  assert.equal(parsed.start,preamble+'\\begin{document}\n');
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source);
});

test('certifies zero-layout comment only without an opaque redefinition or unbounded body', () => {
  const preamble='\\documentclass{article}\n\\usepackage{comment}\n\\begin{document}\n';
  const body='Before.\n\n\\begin{comment}\nText.\n\\end{comment}\n\nAfter.';
  assert.equal(standardOpaquePresentation(preamble,body).get('comment'),'discard');
  const include=preamble.replace('\\begin{document}','\\includecomment{comment}\n\\begin{document}');
  assert.equal(standardOpaquePresentation(include,body).get('comment'),'include');
  assert.equal(standardOpaquePresentation(include,body.replace('Text.','\\generated')),null);
  assert.equal(standardOpaquePresentation(preamble,body.replace('\\end{comment}','')),null);
  assert.equal(standardOpaquePresentation(preamble,body.replace('Before.','\\input{settings}\nBefore.')),null);
  assert.equal(standardOpaquePresentation(preamble,body.replace('Before.\n\n','Before.\n')),null);
  const filebody=body.replace('\\begin{comment}','\\begin{filecontents*}[overwrite]{literal.txt}').replace('\\end{comment}','\\end{filecontents*}');
  assert.equal(standardOpaquePresentation(preamble,filebody).get('filecontents*'),'discard');
  assert.equal(standardOpaquePresentation(preamble,filebody.replace('literal.txt','\\dynamic')),null);
});

test('explicit comment declarations control named previews and discards independently',()=>{
  const preamble='\\documentclass{article}\n\\usepackage{comment}\n\\includecomment{thisone}\n\\excludecomment{notthisone}\n\\begin{document}\n';
  const body=['Before.','\\begin{notthisone}\n{ broken \\input{fake}\n\\end{notthisone}',
    '\\begin{thisone}\nVisible.\n\\end{thisone}','After.'].join('\n\n');
  assert.deepEqual([...standardOpaquePresentation(preamble,body)],[['notthisone','discard'],['thisone','include']]);
  assert.equal(standardOpaquePresentation(preamble.replace('excludecomment','includecomment'),body),null);
  assert.equal(standardOpaquePresentation(preamble,body.replace('\\end{notthisone}',' \\end{notthisone}')),null);
});

test('1D step-one package declarations and custom environments round-trip as source', () => {
  const packages=['comment','filecontents','catchfilebetweentags','filebetweentags','editfile'];
  const environments=['preamble','latexonly','htmlonly','thisone','countedcomment',
    'notthisone','conditional','redcomment','allversions*'];
  for (const eol of ['\n','\r\n']) {
    for (const name of environments) {
      const packagesSource=packages.map(pkg=>'\\usepackage{'+pkg+'}').join(eol)+eol;
      const raw='\\begin{'+name+'}'+eol+'English 中文 '+eol+'\\section{protected}'+eol+'\\end{'+name+'}';
      const body=['Before English 中文 $a$.',raw,'After English 中文 $b$.'].join(eol+eol);
      const source='\ufeff\\documentclass{article}'+eol+packagesSource+'\\begin{document}'+eol+body+eol+'\\end{document}'+eol;
      const doc=document(source);
      assert.deepEqual(doc.content.map(node=>node.type),['paragraph','raw','paragraph'],name);
      assert.equal(doc.content[1].attrs.source.trimEnd(),raw,name);
      const projection=sourceProjection(source,doc);
      assert.ok(projection,name);
      assert.deepEqual(richSourceChanges(projection,doc),[],name);
      const edited=structuredClone(doc);
      edited.content[2].content[0].text='Edited English 中文 ';
      assert.equal(apply(source,richSourceChanges(projection,edited)),source.replace('After English','Edited English'),name);
    }
  }
});

for (const raw of [
  '  \\unknown[opt]{value} \r\n\n\r\n',
  '\\newcommand{\\example}[1]{\r\n  \\section{#1}\n}\r\n',
  '\\renewcommand\\example[1]{\\par \\textbf{#1}}\n',
  '\\dirtree{%\r\n.1 root.\n.2 \\section{literal}.\r\n}\n',
  '\\begin{future}\n\\begin{other}\r\n\\section{Keep}\n\\end{other}\n\\end{future}',
]) {
  test('raw import and serialization preserve every byte: ' + JSON.stringify(raw.slice(0,45)), () => {
    const nodes = importBlocks(raw);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw');
    assert.equal(nodes[0].attrs.source, raw);
    assert.equal(serialize(nodes[0]), raw);
    assert.equal(importBlock(raw).attrs.source, raw);
    for (let iteration=0, value=raw; iteration<3; iteration++) {
      value = importBlocks(value).map(serialize).join('');
      assert.equal(value, raw, 'repeated raw round trip');
    }
  });
}

for (const raw of [
  '\\begin{future}\r\n\\begin{future}\n\\section{Protected}\r\n\\end{future}\n\\end{future}',
  '\\newcommand{\\example}{\r\n\\begin{future}\n\n\\section{Protected}\n\\end{future}\r\n}',
  '\\renewcommand{\\example}[1]{\\section{#1}\\par #1}',
  '\\dirtree{\n.1 \\section{Protected}.\r\n}',
  '\\unknown{value}',
]) {
  test('neighbor edits and structural edits preserve protected source: ' + JSON.stringify(raw.slice(0,40)), () => {
    const source = wrap('Before.\r\n\n' + raw + '\r\n\nAfter.\n');
    const doc = document(source);
    assert.deepEqual(doc.content.map(node => node.type), ['paragraph','raw','paragraph']);
    const projection = sourceProjection(source,doc);
    assert.ok(projection);
    assert.deepEqual(richSourceChanges(projection,doc), []);
    const next = structuredClone(doc);
    next.content[0].content[0].text = 'Before edited.';
    next.content[2].content[0].text = 'After edited.';
    assert.equal(apply(source,richSourceChanges(projection,next)), source.replace('Before.','Before edited.').replace('After.','After edited.'));
    const split = structuredClone(doc);
    split.content.splice(0,1,{type:'paragraph',content:[{type:'text',text:'One.'}]},{type:'paragraph',content:[{type:'text',text:'Two.'}]});
    assert.equal(apply(source,richSourceChanges(projection,split)), source.replace('Before.','One.\n\nTwo.'));
    const removed = structuredClone(doc);
    removed.content.splice(1,1);
    assert.equal(richSourceChanges(projection,removed), null, 'raw deletion must be refused');
  });
}

for (const tail of [
  '\\begin{minipage}{5cm}\nUnclosed.\r\n\n\\section{Still raw}',
  '\\begin{future}\n\\begin{child}\n\\end{future}\r\nTail.',
  '\\end{future}\r\n\\section{Still raw}',
]) {
  test('incomplete or mismatched environment remains protected: ' + JSON.stringify(tail.slice(0,45)), () => {
    const source = wrap('Before.\n\n' + tail + '\n');
    const doc = document(source);
    assert.equal(doc.content[0].type, 'paragraph');
    assert.ok(doc.content.slice(1).every(node => node.type === 'raw'));
    assert.equal(doc.content.slice(1).map(serialize).join(''), tail + '\n');
    const projection = sourceProjection(source,doc);
    doc.content[0].content[0].text = 'Edited.';
    assert.equal(apply(source,richSourceChanges(projection,doc)), source.replace('Before.','Edited.'));
  });
}

test('macro definitions do not execute their environment delimiters while splitting source', () => {
  const raw = '\\newcommand{\\open}{\\begin{future}}\r\n\n\\renewcommand{\\close}{\\end{future}}';
  const source = wrap(raw + '\n\nAfter.\n');
  const doc = document(source);
  assert.deepEqual(doc.content.map(node => node.type), ['raw','raw','paragraph']);
  const projection = sourceProjection(source,doc);
  doc.content.at(-1).content[0].text = 'Edited.';
  assert.equal(apply(source,richSourceChanges(projection,doc)), source.replace('After.','Edited.'));
});

test('comment and escaped command text cannot create headings or split raw source', () => {
  for (const source of ['\\unknown{x}% \\section{Comment}\n', '\\unknown{\\\\section{Escaped} \\par}']) {
    assert.deepEqual(importBlocks(source), [{type:'raw',attrs:{source}}]);
  }
});

test('unknown syntax inside supported containers survives serialization', () => {
  for (const source of [
    '\\begin{quote}\n\\unknown{value}\n\\end{quote}',
    '\\begin{itemize}\n\\item \\unknown{value}\n\\end{itemize}',
    '\\begin{description}\n\\item[Term] \\unknown{value}\n\\end{description}',
    '\\begin{theorem}\n\\begin{future}\n\n\\section{Protected}\n\\end{future}\n\\end{theorem}',
  ]) {
    const output = importBlocks(source).map(serialize).join('');
    assert.ok(output.includes(source) || output.includes('\\unknown{value}'), output);
    assert.ok(!output.includes('\\textbackslash'), 'unknown syntax must not become escaped text');
  }
});

test('an unknown macro in a heading is protected rather than escaped as plain text', () => {
  const source = '\\section{\\unknown}';
  assert.deepEqual(importBlocks(source), [{type:'raw',attrs:{source}}]);
});

test('a heading owns its bytes when the same source block also contains noncanonical math and prose', () => {
  const body=String.raw`\section{Yield}
Let $x$ be an element of $G$.
\begin{equation}
  \label{eq:sample}
  x = \left( a + b \right)
\end{equation}
An author uses ~\cite{original} here.`;
  const source=wrap(body+'\n'),original=document(source),edited=structuredClone(original);
  const projection=sourceProjection(source,original);
  edited.content[0].content[0].text='Yield 50%';
  const saved=apply(source,richSourceChanges(projection,edited,{editProse:true}));
  assert.equal(saved,source.replace('{Yield}',String.raw`{Yield 50\%}`));
  const reopened=document(saved);
  assert.equal(reopened.content[0].content.map(run=>run.text).join(''),'Yield 50%');
  assert.equal(serialize(reopened.content[0]),serialize(edited.content[0]));
  assert.deepEqual(reopened.content.slice(1),original.content.slice(1));
  assert.equal(apply(saved,richSourceChanges(sourceProjection(saved,reopened),original,{editProse:true})),source);
});

test('comment lines before a display preserve edits, soft spaces and original source bytes', () => {
  for (const eol of ['\n','\r\n']) {
    const source=wrap(['Words','% internal','between $x$ and categories','% kept','% also kept',
      '\\[','x+1','\\]','Next.', ''].join(eol));
    const original=document(source),edited=structuredClone(original);
    const paragraph=edited.content[0];
    assert.equal(paragraph.content.map(run=>run.text??'$x$').join(''),'Words between $x$ and categories');
    paragraph.content.at(-1).text+=' Lineae';
    const changes=richSourceChanges(sourceProjection(source,original),edited,{editProse:true});
    assert.ok(changes);
    const saved=apply(source,changes);
    assert.equal(saved,source.replace('categories','categories Lineae'));
    const restored=document(saved);
    assert.equal(serialize(restored.content[0]),serialize(paragraph));
    assert.deepEqual(restored.content.slice(1),original.content.slice(1));
    assert.equal(apply(saved,richSourceChanges(sourceProjection(saved,restored),original,{editProse:true})),source);
  }
});

test('a title after a page-break alias owns only its argument even with identical commands in comments and macros', () => {
  const source=wrap([
    '\\newcommand{\\decoy}{\\section{Identical}}','% \\section{Identical}',
    '\\clearpage','\\section*{Identical}','\\vspace*{\\fill}',
    '\\section% retained',' [short]{Identical}', '\\label{sec:two}', '\\unknown{value}', ''
  ].join('\r\n'));
  const original=document(source),edited=structuredClone(original);
  const headings=edited.content.filter(n=>n.type==='heading');
  assert.equal(headings.length,2);
  headings[1].content[0].text+=' 50%';
  const saved=apply(source,richSourceChanges(sourceProjection(source,original),edited,{editProse:true}));
  assert.equal(saved,source.replace('[short]{Identical}','[short]{Identical 50\\%}'));
  const reopened=document(saved);
  assert.deepEqual(reopened.content.map(serialize),edited.content.map(serialize));
  assert.equal(apply(saved,richSourceChanges(sourceProjection(saved,reopened),original,{editProse:true})),source);
});

test('editing visible prose preserves its leading and interior layout commands', () => {
  for(const prefix of ['\\vspace{1.5em}\r\n','\\medskip\r\n\\noindent ']){
    const source=wrap(prefix+'Some \\emph{styled} text\\hspace{2pt} remains.\n');
    const original=document(source),edited=structuredClone(original);
    const tail=edited.content[0].content.at(-1);
    tail.text+=' Again.';
    const saved=apply(source,richSourceChanges(sourceProjection(source,original),edited,{editProse:true}));
    assert.equal(saved,source.replace('remains.','remains. Again.'));
    const reopened=document(saved);
    assert.deepEqual(reopened.content.map(serialize),edited.content.map(serialize));
    assert.equal(apply(saved,richSourceChanges(sourceProjection(saved,reopened),original,{editProse:true})),source);
  }
});

test('typing after a terminal logo in an imported title keeps the control word distinct', () => {
  const source=wrap('\\section{Configuring \\LaTeX}\n');
  const original=document(source),projection=sourceProjection(source,original);
  for(const text of ['Lineae','甲']){
    const edited=structuredClone(original);
    edited.content[0].content.push({type:'text',text});
    const saved=apply(source,richSourceChanges(projection,edited,{editProse:true}));
    assert.equal(saved,source.replace('\\LaTeX}', '\\LaTeX{}'+text+'}'));
    const restored=document(saved);
    assert.equal(serialize(restored.content[0]),serialize(edited.content[0]));
  }
});

test('literal environments ignore apparent nested environments and structural commands', () => {
  const raw = '\\begin{future}\n\\begin{verbatim}\n\\end{future}\n\\section{literal}\n\\end{verbatim}\n\\end{future}';
  const doc = document(wrap(raw + '\n'));
  assert.deepEqual(doc.content, [{type:'raw',attrs:{source:raw+'\n'}}]);
});

test('macro optional defaults and display delimiters are opaque definition text', () => {
  for (const raw of [
    '\\newcommand*{\\example}[1][\\section{Default}\r\n\nDefault]{#1}',
    '\\renewcommand\\example[1][\\begin{future}]{\\[ #1 \\]}',
    '\\newcommand{\\open}{\\[}\n\n\\newcommand{\\close}{\\]}',
  ]) {
    const source=wrap(raw+'\n\nAfter.\n'), doc=document(source);
    assert.equal(doc.content.at(-1).type,'paragraph');
    assert.ok(doc.content.slice(0,-1).every(node=>node.type==='raw'));
    const projection=sourceProjection(source,doc);
    doc.content.at(-1).content[0].text='Edited.';
    assert.equal(apply(source,richSourceChanges(projection,doc)),source.replace('After.','Edited.'));
  }
});

test('indented literal closing delimiter restores subsequent editable paragraphs', () => {
  const source=wrap('\\begin{verbatim}\n\\section{literal}\n  \\end{verbatim}\n\nAfter.\n');
  const doc=document(source);
  assert.deepEqual(doc.content.map(node=>node.type),['codeBlock','paragraph']);
});

const basicTable = ['\\begin{tabular}{l}', 'X ' + String.raw`\\`, '\\end{tabular}'].join('\n');
for (const source of [
  '\\begin{table}\n\\caption{\\unknown{Caption}}\n'+basicTable+'\n\\end{table}',
  '\\begin{table}\n\\begin{minipage}{2cm}Keep\\end{minipage}\n'+basicTable+'\n\\end{table}',
  '\\begin{itemize}\n\\unknown{Keep}\n\\item Text\n\\end{itemize}',
  basicTable.replace('X ', '\\unknown{Keep} '),
]) {
  test('unsupported content in a known wrapper keeps the entire source: ' + source.slice(0,55), () => {
    assert.deepEqual(importBlocks(source), [{type:'raw',attrs:{source}}]);
    assert.equal(importBlocks(source).map(serialize).join(''),source);
  });
}

test('incomplete child-file fragments retain exact mixed endings through neighbor edits', () => {
  const source='Before.\r\n\n\\begin{minipage}{3cm}\n\\begin{future}\r\nTail.';
  const parsed=parseDocument(source,{fragment:true});
  assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source);
  const doc={type:'doc',content:parsed.blocks.flatMap(importBlocks)};
  assert.deepEqual(doc.content.map(node=>node.type),['paragraph','raw']);
  const projection=sourceProjection(source,doc,{fragment:true});
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  doc.content[0].content[0].text='Edited.';
  assert.equal(apply(source,richSourceChanges(projection,doc)),source.replace('Before.','Edited.'));
});
