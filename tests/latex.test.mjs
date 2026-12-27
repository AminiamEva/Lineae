import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadEnvironmentDefinitions } from '../apps/web/latex/environment-definitions.mjs';
import { parseDocument, replacePlainDocumentText } from '../apps/web/latex/document.mjs';

test('a citation before a BibTeX style stays editable without a blank line',()=>{
  for(const engine of ['xelatex','lualatex']){
    for(const newline of ['\n','\r\n']){
      const body=['The protocol follows \\cite{sample2026}.','  \\bibliographystyle{plain} % keep','\\bibliography{refs}'].join(newline);
      const source=['\\documentclass{article}','\\begin{document}',body,'\\end{document}'].join(newline);
      const options={engine};
      const before={type:'doc',content:importBlocks(body,options)};
      assert.deepEqual(before.content.map(node=>node.type),['paragraph','layoutCommand','raw']);
      assert.ok(before.content[0].content.some(node=>node.type==='cite'));
      assert.equal(before.content[2].attrs.source,'\\bibliography{refs}');
      const after=structuredClone(before);
      after.content[0].content[0].text='Our protocol follows ';
      const changes=richSourceChanges(sourceProjection(source,before,options),after);
      assert.equal(changes.length,1);
      const [{from,to,insert}]=changes;
      assert.equal(source.slice(0,from)+insert+source.slice(to),source.replace('The protocol','Our protocol'));
    }
  }
});

test('known BibTeX style declarations reserve no layout block and keep their source',()=>{
  const style='\\bibliographystyle {unsrt} % retained';
  const bibliography='\\bibliography{refs}';
  for(const engine of [undefined,'xelatex','lualatex']){
    for(const paired of [false,true]){
      const declaration=paired?style+'\r\n'+bibliography:style;
      const source='\\documentclass{article}\n\\begin{document}\r\nFirst paragraph.\r\n\r\n'+
        declaration+'\r\n\r\nSecond paragraph.\n\\end{document}\r\n';
      const parts=parseDocument(source),options={engine};
      const before={type:'doc',content:parts.blocks.flatMap(block=>importBlocks(block,options))};
      assert.deepEqual(before.content.map(node=>node.type),paired
        ?['paragraph','layoutCommand','raw','paragraph']:['paragraph','layoutCommand','paragraph'],engine);
      assert.equal(before.content[1].attrs.command,style);
      const after=structuredClone(before);
      after.content.at(-1).content[0].text='Revised paragraph.';
      const projection=sourceProjection(source,before,options);
      const changes=richSourceChanges(projection,after);
      assert.equal(changes?.length,1,engine);
      const [{from,to,insert}]=changes;
      assert.equal(source.slice(0,from)+insert+source.slice(to),source.replace('Second paragraph.','Revised paragraph.'));
    }
    assert.equal(importBlocks('\\bibliographystyle{customstyle}',{engine})[0].type,'raw');
    assert.equal(importBlocks(style+'\r\nAn attached paragraph.',{engine})[0].type,'raw');
    const options={engine,macroCommands:new Map([['bibliographystyle',{}]])};
    const raw=style+'\r\n'+bibliography;
    const content=importBlocks(raw,options);
    assert.deepEqual(content.map(node=>node.type),['raw']);
    const source='\\documentclass{article}\n\\begin{document}\r\n'+raw+'\n\\end{document}\n';
    assert.equal(sourceProjection(source,{type:'doc',content},options)?.text,source);
  }
});

test('default csquotes keep literal quoted words in editable prose and list items',()=>{
  const source='\\documentclass{article}\r\n\\usepackage{csquotes}\n\\begin{document}\r\n'+
    'See \\enquote {Example} there.\r\n\r\n\\begin{enumerate}\r\n'+
    '\\item Read \\enquote*{Second} below.\r\n\\item Leave this item alone.\r\n\\end{enumerate}\n\\end{document}\r\n';
  for(const engine of ['xelatex','lualatex']){
    const parts=parseDocument(source);
    const environmentDefinitions=loadEnvironmentDefinitions(parts.start,{engine});
    const options={engine,environmentDefinitions};
    const model={type:'doc',content:parts.blocks.flatMap(block=>importBlocks(block,options))};
    assert.deepEqual(model.content.map(node=>node.type),['paragraph','orderedList'],engine);
    const phrase=model.content[0].content;
    const item=model.content[1].content[0].content[0].content;
    assert.deepEqual(phrase.find(n=>n.type==='rawInline')?.attrs,{source:'\\enquote {Example}',label:'“Example”'});
    assert.deepEqual(item.find(n=>n.type==='rawInline')?.attrs,{source:'\\enquote*{Second}',label:'‘Second’'});
    const after=structuredClone(model);
    after.content[0].content[0].text='Find ';
    after.content[1].content[0].content[0].content[0].text='Review ';
    const patches=richSourceChanges(sourceProjection(source,model,options),after,{editProse:true});
    assert.equal(patches?.length,2,engine);
    const edited=patches.toReversed().reduce((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),source);
    assert.equal(edited,source.replace('See ','Find ').replace('Read ','Review '));
    assert.equal(importBlocks('Before \\enquote{two words}.',options)[0].type,'raw');
    const alternate=loadEnvironmentDefinitions(parts.start.replace('{csquotes}','[style=british]{csquotes}'),{engine});
    const localized=loadEnvironmentDefinitions(parts.start.replace('\\usepackage{csquotes}',
      '\\usepackage[ngerman]{babel}\n\\usepackage{csquotes}'),{engine});
    assert.equal(importBlocks('See \\enquote{Example} there.',{engine,environmentDefinitions:localized})[0].type,'raw');
    assert.equal(importBlocks('See \\enquote{Example} there.',{engine,environmentDefinitions:alternate})[0].type,'raw');
  }
});

test('kernel section and paragraph signs keep their literal spelling in prose and lists',()=>{
  const source='\\documentclass{article}\r\n\\begin{document}\n'+
    'See \\S~2. Then \\P{}\r\n3.\n\n\\begin{enumerate}\r\n'+
    '\\item Read \\S\r\n  again.\r\n\\item Leave this item alone.\r\n\\end{enumerate}\n\\end{document}\r\n';
  const parts=parseDocument(source);
  for(const engine of ['xelatex','lualatex']){
    const options={engine,environmentDefinitions:loadEnvironmentDefinitions(parts.start,{engine})};
    const model={type:'doc',content:parts.blocks.flatMap(block=>importBlocks(block,options))};
    assert.deepEqual(model.content.map(node=>node.type),['paragraph','orderedList'],engine);
    const signs=content=>content.flatMap(({text,marks})=>marks?.some(m=>m.type==='textCommand')?[text]:[]);
    assert.deepEqual(signs(model.content[0].content),['§','¶']);
    const item=model.content[1].content[0].content[0].content;
    assert.deepEqual(signs(item),['§']);
    assert.equal(item.at(-1).text,'again.');
    const after=structuredClone(model);
    after.content[0].content[0].text='Find ';
    after.content[1].content[0].content[0].content[0].text='Review ';
    const patches=richSourceChanges(sourceProjection(source,model,options),after,{editProse:true});
    assert.equal(patches?.length,2,engine);
    const edited=patches.toReversed().reduce((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),source);
    assert.equal(edited,source.replace('See ','Find ').replace('Read ','Review '));
    const terminal='\\documentclass{article}\r\n\\begin{document}\nEnd at \\S\r\n\\end{document}\n';
    const endModel={type:'doc',content:parseDocument(terminal).blocks.flatMap(block=>importBlocks(block,options))};
    const endProjection=sourceProjection(terminal,endModel,options);
    const typed=structuredClone(endModel);
    typed.content[0].content.push({type:'text',text:'word'});
    const insertion=richSourceChanges(endProjection,typed,{editProse:true});
    assert.ok(insertion?.length,engine);
    assert.equal(insertion.toReversed().reduce((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),terminal),
      terminal.replace('\\S','\\S{}word'));
    const deleted=structuredClone(endModel);
    deleted.content[0].content.splice(1);
    deleted.content[0].content[0].text='End at';
    const deletion=richSourceChanges(endProjection,deleted,{editProse:true});
    assert.ok(deletion?.length,engine);
    assert.equal(deletion.toReversed().reduce((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),terminal),
      terminal.replace(' \\S',''));
    const definitions=loadEnvironmentDefinitions('\\renewcommand{\\S}{Different}',{engine});
    assert.equal(importBlocks('See \\S~2.',{engine,environmentDefinitions:definitions})[0].type,'raw');
    assert.equal(importBlocks('\\begin{enumerate}\\item See \\S~2.\\end{enumerate}',
      {engine,environmentDefinitions:definitions})[0].type,'raw');
    assert.equal(importBlocks('See \\Serial.',options)[0].type,'raw');
  }
});

test('plain paragraph edits preserve the full document split and mixed newlines',()=>{
  const source='\\documentclass{article}\n\\begin{document}\r\nEnglish on\r\na second line.\n\nOther 中文.\r\n\\end{document}';
  const parsed=parseDocument(source),from=source.indexOf('second');
  const change={from,to:from+6,insert:'new'};
  assert.deepEqual(replacePlainDocumentText(parsed,[change]),parseDocument(source.replace('second','new')));
  assert.equal(replacePlainDocumentText(parsed,[{...change,insert:'\\par'}]),null);
  assert.equal(replacePlainDocumentText(parsed,[{...change,to:source.indexOf('Other')}]),null);
});
import { parseInline } from '../apps/web/latex/inline.mjs';
import { exportDocument, exportPreamble, packageDeclarations, packageDiagnostics, resolvePackages } from '../apps/web/latex/packages.mjs';
import { resolveEngine, tikzRuntime } from '../apps/web/src/typesetting/engine-resolution.mjs';
import { alignmentLabelRange, appendAlignmentPair, mathDocumentSource, mathEditorSource, numberedMathRows } from '../apps/web/latex/math-environments.mjs';

test('subequations preserve their parent and numbered child labels when edited',()=>{
  const body=[
    '\\begin{subequations}\\label{eq:parent}','\\begin{align}',
    '  a&=b\\label{eq:a}\\\\[3pt]','  c&=d\\label{eq:b}','\\end{align}','\\end{subequations}',
  ].join('\r\n');
  const [node]=importBlocks(body);
  assert.equal(node.type,'mathBlock');
  assert.equal(serialize(node).trim(),body);
  const edit=mathEditorSource(body);
  assert.doesNotMatch(edit,/parent|eq:a|eq:b|subequations/);
  assert.equal(mathDocumentSource(edit,body),body);
  const changed=mathDocumentSource(edit.replace('c&=d','c&=x'),body);
  assert.equal(changed,body.replace('c&=d','c&=x'));
  const child=alignmentLabelRange(body,1);
  assert.ok(body.slice(child.from,child.to).includes('c&=d'));
  assert.deepEqual(numberedMathRows({latex:changed}).map(row=>row.label),['eq:a','eq:b']);
});

test('alignment label commands map only the requested numbered row',()=>{
  const source='\\begin{alignat}{1}\r\na &= b \\\\[3pt]\r\n'+
    'c &= \\frac{x}{y} \\label{eq:second} \\\\\r\nd &= e \\notag\r\n\\end{alignat}';
  const first=alignmentLabelRange(source,0),second=alignmentLabelRange(source,1);
  assert.equal(source.slice(first.from,first.to),'\r\na &= b ');
  assert.equal(source.slice(second.from,second.to),'\r\nc &= \\frac{x}{y} \\label{eq:second} ');
  assert.equal(alignmentLabelRange(source,2),null);
  assert.equal(alignmentLabelRange(source.replaceAll('{alignat}','{alignat*}'),1),null);
});
import { serialize } from '../apps/web/src/editor/latex-codec.js';
import { importBlocks } from '../apps/web/latex/blocks.mjs';
import { sourceProjection, richSourceChanges } from '../apps/web/src/editor/source-sync.js';
import { listMarker, markerInput } from '../apps/web/latex/list-numbering.mjs';
import { buildProjectZip, projectDependencies } from '../apps/web/src/editor/project-zip.mjs';
import { relativeImageWidth } from '../apps/web/latex/images.mjs';

test('paragraph alignment round-trips without leaking into the next paragraph', () => {
  for (const align of ['left','center','right']) {
    const paragraph={type:'paragraph',attrs:{align},content:[{type:'text',text:'Aligned'}]};
    const [restored]=importBlocks(serialize(paragraph));
    assert.equal(restored.attrs.align,align);
    assert.equal(restored.content[0].text,'Aligned');
  }
});

test('generated Chinese Lua documents use the portable ctex fonts and respect an explicit fontset',()=>{
  const source=start=>exportDocument({start:start+'\n\\begin{document}\n',end:'\\end{document}',eol:'\n'},'中文',{chineseTypesetting:true});
  assert.ok(source('\\documentclass{article}').includes('\\ifdefined\\directlua\\PassOptionsToPackage{fontset=fandol}{ctex}\\fi\n\\usepackage{ctex}'));
  for(const setting of ['\\documentclass[fontset=windows]{article}',
    '\\documentclass{article}\n\\PassOptionsToPackage{fontset=none}{ctex}',
    '\\documentclass{article}\n\\usepackage[fontset=mac]{ctex}']){
    assert.ok(source(setting).startsWith(setting));
    assert.ok(!source(setting).includes('fontset=fandol'));
  }
});

test('Word-style numbering preserves the marker and starting number in TeX', () => {
  for (const [input, style, start] of [
    ['b. ','lower-alpha',2], ['AA. ','upper-alpha',27], ['（３） ','decimal-parens',3], ['IV) ','upper-roman-paren',4],
    ['甲 ','cjk-heavenly-stem-bare',1], ['十二、 ','cjk-ideographic-comma',12], ['③ ','circled-decimal-bare',3],
    ['甲\u00A0','cjk-heavenly-stem-bare',1], ['二、\u00A0','cjk-ideographic-comma',2],
  ]) {
    const attrs=listMarker(markerInput.exec(input));
    assert.deepEqual(attrs,{start,labelStyle:style},input);
    const node={type:'orderedList',attrs,content:[{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Item'}]}]}]};
    const output=serialize(node);
    assert.deepEqual(importBlocks(output)[0].attrs,{labelStyle:style,...(start>1 ? {start} : {})},output);
    if (input.startsWith('甲')) {
      const source=exportDocument({start:'\\documentclass{article}\n\\begin{document}\n',end:'\\end{document}',eol:'\n'},output,{chineseTypesetting:true});
      assert.match(source,/\\usepackage\{ctex\}/);
      assert.match(source,/\\DeclareRobustCommand\{\\lineaeStem\}/);
    }
  }
  assert.equal(listMarker(markerInput.exec('word. ')),null);
  assert.equal(listMarker(markerInput.exec(' ')),null,'a single space must not start a list');
  assert.equal(listMarker(markerInput.exec('\u00A0')),null,'a single no-break space must not start a list');
});

test('list labels use XeLaTeX-safe commands', () => {
  const item={type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Item'}]}]};
  const bullet=serialize({type:'bulletList',attrs:{marker:'▪'},content:[item]});
  assert.match(bullet,/\\raisebox\{\.25ex\}\{\\rule\{\.45em\}\{\.45em\}\}/);
  assert.equal(importBlocks(bullet)[0].attrs.marker,'▪');

  const ordered=serialize({type:'orderedList',attrs:{labelStyle:'cjk-ideographic-comma'},content:[item]});
  assert.match(ordered,/\\zhnumber\{\\arabic\*\}/);
  assert.doesNotMatch(ordered,/\\zhnum\{/);
  const packages=resolvePackages('',ordered).map(rule=>rule.name);
  assert.ok(packages.includes('enumitem'));
  assert.ok(packages.includes('zhnumber'));
});

test('named xcolor text runs keep the keyword in source', () => {
  const node={type:'paragraph',content:[{type:'text',text:'R',marks:[
    {type:'textStyle',attrs:{color:'#FF0000',colorName:'red'}},
    {type:'textStyle',attrs:{backgroundColor:'#FFFF00',backgroundColorName:'yellow'}},
  ]}]};
  const output=serialize(node);
  assert.match(output,/\\textcolor\{red\}\{/);
  assert.match(output,/\\colorbox\{yellow\}\{/);
  const custom={type:'paragraph',content:[{type:'text',text:'C',marks:[
    {type:'textStyle',attrs:{color:'#123456'}},
  ]}]};
  assert.match(serialize(custom),/\\textcolor\[HTML\]\{123456\}\{C\}/i);
});

test('soul highlights keep selection colors and load xcolor before soul', () => {
  const named = serialize({type:'paragraph',content:[{type:'text',text:'Red',marks:[
    {type:'textStyle',attrs:{backgroundColor:'#FF0000',backgroundColorName:'red',
      backgroundColorCommand:'soul'}},
  ]}]});
  assert.equal(named,'{\\sethlcolor{red}\\hl{Red}}\n\n');
  const custom = serialize({type:'paragraph',content:[{type:'text',text:'Custom',marks:[
    {type:'textStyle',attrs:{backgroundColor:'#12ab34',backgroundColorCommand:'soul'}},
  ]}]});
  assert.equal(custom,'{\\definecolor{lineaehl}{HTML}{12ab34}\\sethlcolor{lineaehl}\\hl{Custom}}\n\n');
  const combined = serialize({type:'paragraph',content:[{type:'text',text:'Both',marks:[
    {type:'textStyle',attrs:{color:'#0000FF',colorName:'blue',backgroundColor:'#FF0000',
      backgroundColorName:'red',backgroundColorCommand:'soul'}},
  ]}]});
  assert.equal(combined,'\\textcolor{blue}{{\\sethlcolor{red}\\hl{Both}}}\n\n');
  assert.deepEqual(resolvePackages('',custom).map(rule=>rule.name),['xcolor','soul']);
  const start='\\documentclass{article}\n\\usepackage{soul}\n\\begin{document}\n';
  const exported=exportPreamble({start,eol:'\n'},named);
  assert.equal(exported,start.replace('\\usepackage{soul}','\\usepackage{xcolor}\n\\usepackage{soul}'));
  for(const body of ['{\\sethlcolor{red}\\hl{Red}}','{\\definecolor{lineaehl}{HTML}{12ab34}\\sethlcolor{lineaehl}\\hl{Custom}}']){
    const [node]=importBlocks(body,{engine:'xelatex'});
    assert.equal(node.type,'paragraph');
    const mark=node.content[0].marks.find(item=>item.type==='textStyle');
    assert.equal(mark.attrs.backgroundColorCommand,'soul');
    assert.equal(serialize(node),body+'\n\n');
  }
  const [bare]=importBlocks('\\hl{Bare}',{engine:'xelatex'});
  assert.equal(bare.content[0].marks[0].attrs.backgroundColorCommand,'soul-bare');
  assert.equal(serialize(bare),'\\hl{Bare}\n\n');
});

test('font marks round-trip XeLaTeX commands', () => {
  const node={type:'paragraph',content:[{type:'text',text:'X',marks:[
    {type:'circled'},
    {type:'underline',attrs:{style:'double'}},
    {type:'textStyle',attrs:{backgroundColor:'#fff3a3',color:'#c00000',fontSize:'11pt'}},
  ]}]};
  const output=serialize(node);
  assert.match(output,/\\textcircled\{/);
  assert.match(output,/\\uuline\{/);
  assert.match(output,/\\colorbox\[HTML\]\{fff3a3\}/i);
  const [restored]=importBlocks(output);
  const marks=restored.content[0].marks;
  assert.ok(marks.some(mark=>mark.type==='circled'));
  assert.ok(marks.some(mark=>mark.type==='underline'&&mark.attrs.style==='double'));
  assert.ok(marks.some(mark=>mark.type==='textStyle'&&mark.attrs.backgroundColor?.toLowerCase()==='#fff3a3'));
  const packages=resolvePackages('',output).map(rule=>rule.name);
  assert.ok(packages.includes('ulem'));
  assert.ok(packages.includes('xcolor'));
});

test('paragraph formatting inside list items round-trips', () => {
  const [list]=importBlocks('\\begin{itemize}\n\\item {\\colorbox{yellow}{\\parbox{\\linewidth}{Shaded}}}\n\\end{itemize}');
  const paragraph=list.content[0].content[0];
  assert.equal(paragraph.attrs.shading,'yellow');
  const output=serialize(list);
  assert.match(output,/\\colorbox\{yellow\}/);
  const [restored]=importBlocks(output);
  assert.equal(restored.content[0].content[0].attrs.shading,'yellow');

  const [quote]=importBlocks('\\begin{quote}\n{\\colorbox{yellow}{\\parbox{\\linewidth}{Shaded}}}\n\\end{quote}');
  assert.equal(quote.content[0].attrs.shading,'yellow');
});

test('exports theorem and proof environments and a path-safe project ZIP', async () => {
  const [theorem]=importBlocks('\\begin{theorem}[Example]\nStatement.\n\\end{theorem}');
  assert.equal(theorem.type,'theoremBlock');
  assert.match(serialize(theorem),/\\begin\{theorem\}\[Example\]/);
  assert.equal(importBlocks('\\begin{proof}\nArgument.\n\\end{proof}')[0].attrs.kind,'proof');
  const zip=await buildProjectZip([['main.tex','text'],['ref/图.png',new Blob([new Uint8Array([1,2,3])])]]);
  const bytes=new Uint8Array(await zip.arrayBuffer());
  const view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(0,true),0x04034b50);
  assert.equal(view.getUint16(bytes.length-12,true),2);
  assert.ok(new TextDecoder().decode(bytes).includes('ref/图.png'));
  await assert.rejects(buildProjectZip([['../outside.tex','x']]),/Invalid ZIP entry/);
  assert.deepEqual(projectDependencies('% \\input{ignored}\n\\input{chapters/intro}\n\\addbibresource{ref/works.bib}\n\\includegraphics{ref/图.png}'),['chapters/intro.tex','ref/works.bib','ref/图.png']);
});

test('keeps numbered equation labels out of math content and exports eqref', () => {
  const [math]=importBlocks('\\begin{equation}\nx=1\n\\label{eq:x}\n\\end{equation}');
  assert.equal(math.attrs.label,'eq:x');
  assert.equal(math.attrs.latex.trim(),'x=1');
  assert.match(serialize(math),/x=1\n\\label\{eq:x\}/);
  const [leading]=importBlocks('\\begin{equation}\n\\label{eq:x}\nx=1\n\\end{equation}');
  assert.equal(leading.attrs.label,'eq:x');
  assert.equal(leading.attrs.latex.trim(),'x=1');
  const [paragraph]=importBlocks(String.raw`See \eqref{eq:x}.`);
  assert.equal(serialize(paragraph).trim(),String.raw`See \eqref{eq:x}.`);
  assert.equal(resolvePackages('',serialize(paragraph)).filter(rule=>rule.name==='amsmath').length,1);
});
import { pageMetrics, readPageSetup, writePageSetup } from '../apps/web/latex/geometry.mjs';

test('round-trips a code listing and scoped table rule width', () => {
  const listing=['\\begin{lstlisting}[language=Python]','def f():','    return 42','\\end{lstlisting}'].join('\n');
  assert.equal(serialize(importBlocks(listing)[0]).trim(),listing);
  const literal = '\\begin{lstlisting}\n\\begin{not-an-environment}\n\\end{lstlisting}';
  const parsed = parseDocument('\\documentclass{article}\n\\begin{document}\n'+literal+'\n\\end{document}\n');
  assert.ok(parsed.blocks.some(block=>block.includes(literal)));
  const table=['{\\setlength{\\arrayrulewidth}{0.8pt}','\\begin{tabular}{|l|l|}','\\hline','a & b \\\\','\\hline','\\end{tabular}','}'].join('\n');
  assert.equal(serialize(importBlocks(table)[0]).trim(),table);
});

test('recognizes full text control words without consuming unknown commands', () => {
  assert.equal(parseInline(String.raw`\textdegreeExtra`),null);
  const [paragraph] = importBlocks(String.raw`25\textdegree{} and \texteuro{}10`);
  assert.equal(serialize(paragraph).trim(),String.raw`25\textdegree{} and \texteuro{}10`);
  assert.ok(resolvePackages('',serialize(paragraph)).some(rule=>rule.name==='textcomp'));
});

test('control spaces stay editable and retain their source spelling', () => {
  const source=String.raw`A mid-sentence abbreviation etc.\ is followed by a control space.`;
  const [paragraph]=importBlocks(source);
  assert.equal(paragraph.type,'paragraph');
  assert.equal(paragraph.content.map(node=>node.text??'').join(''),source.replace('\\ ',' '));
  assert.equal(serialize(paragraph).trim(),source);
});

test('thin spaces and sentence factors stay editable and retain their source spelling', () => {
  const source=String.raw`Quotes \,this'\,'', initials G\@. and a thin\,space.`;
  const [paragraph]=importBlocks(source);
  assert.equal(paragraph.type,'paragraph');
  assert.equal(paragraph.content.map(node=>node.text??'').join(''),source.replaceAll('\\,','\u2009').replace('\\@',''));
  assert.equal(serialize(paragraph).trim(),source);
});

test('keeps wrapfigure and includegraphics textwidth factors independent', () => {
  assert.equal(relativeImageWidth('0.4\\textwidth','0.4\\textwidth'),'100%');
  assert.equal(relativeImageWidth('0.2\\textwidth','0.4\\textwidth'),'50%');
  assert.equal(relativeImageWidth('6cm','0.4\\textwidth'),'6cm');
  assert.equal(relativeImageWidth('\\linewidth','0.4\\textwidth'),'100%');
  assert.equal(relativeImageWidth('0.8\\linewidth','0.4\\textwidth'),'80%');
  const source=['\\begin{wrapfigure}{r}{0.4\\textwidth}','\\includegraphics[width=0.4\\textwidth]{pic.png}','\\caption{Long caption}','\\end{wrapfigure}'].join('\n');
  const [node]=importBlocks(source);
  assert.equal(node.type,'documentImage');
  assert.equal(node.attrs.wrap,true);
  assert.equal(node.attrs.wrapWidth,'0.4\\textwidth');
  assert.equal(node.attrs.width,'0.4\\textwidth');
  assert.equal(node.attrs.caption,'Long caption');
  assert.match(serialize(node),/\\begin\{wrapfigure\}\{r\}\{0\.4\\textwidth\}/);
});

test('wrapfigure centering round-trips inside the environment', () => {
  const source=['\\begin{wrapfigure}{r}{0.4\\textwidth}','\\centering','\\includegraphics[width=0.4\\textwidth]{pic.png}','\\caption{Center}','\\end{wrapfigure}'].join('\n');
  const [node]=importBlocks(source);
  assert.equal(node.attrs.wrap,true);
  assert.equal(node.attrs.centered,true);
  assert.equal(node.attrs.align,'center');
  assert.match(serialize(node),/\\begin\{wrapfigure\}\{r\}\{0\.4\\textwidth\}\n\\centering\n/);
  const plain=['\\begin{wrapfigure}{r}{0.4\\textwidth}','\\includegraphics[width=0.4\\textwidth]{pic.png}','\\end{wrapfigure}'].join('\n');
  assert.doesNotMatch(serialize(importBlocks(plain)[0]),/\\centering/);
});

test('preserves local image paths and supported widths and requests graphicx', () => {
  const image = String.raw`\includegraphics[width=0.5\linewidth]{figures/plot.png}`;
  const [node] = importBlocks(image);
  assert.equal(node.type, 'documentImage');
  assert.equal(serialize(node).trim(), image);
  assert.ok(resolvePackages('',image).some(rule=>rule.name==='graphicx'));
  assert.equal(importBlocks(String.raw`\includegraphics[angle=90]{plot.png}`)[0].type,'documentImage');
  assert.equal(importBlocks(String.raw`\includegraphics[angle=90]{plot.png}`)[0].attrs.angle,'90');
  const figure=['\\begin{figure}[ht]','\\centering',image,'\\caption{Plot}','\\label{fig:plot}','\\end{figure}'].join('\n');
  assert.equal(serialize(importBlocks(figure)[0]).trim(),figure);
});
test('requests subcaption for subfigure environments and only once', () => {
  const source=['\\begin{figure}','\\centering','\\begin{subfigure}[t]{0.4\\textwidth}','\\centering','\\includegraphics[width=\\linewidth]{a.png}','\\caption{A}','\\end{subfigure}\\quad','\\begin{subfigure}{0.4\\textwidth}','\\centering','\\includegraphics[width=\\linewidth]{b.png}','\\end{subfigure}','\\caption{Both}','\\end{figure}'].join('\n');
  const node=importBlocks(source)[0];
  assert.equal(node.type,'subfigures');
  const body=serialize(node);
  assert.ok(resolvePackages('',body).some(rule=>rule.name==='subcaption'));
  assert.ok(resolvePackages('',body).some(rule=>rule.name==='graphicx'));
  assert.equal(resolvePackages('\\usepackage{subcaption}\n',body).some(rule=>rule.name==='subcaption'),false);
  const output=exportDocument({start:'\\documentclass{article}\n\\begin{document}\n',end:'\\end{document}',eol:'\n'},body);
  assert.ok(output.includes('\\usepackage{subcaption}'));
  assert.equal((output.match(/\\usepackage\{subcaption\}/g)??[]).length,1);
});
import { parseDelimiterPair, wrapMathWithDelimiters } from '../apps/web/latex/delimiters.mjs';

test('builds asymmetric and invisible math delimiters without accepting arbitrary commands', () => {
  assert.equal(wrapMathWithDelimiters(parseDelimiterPair('( ]'), 'x'), String.raw`\left( x \right]`);
  assert.equal(wrapMathWithDelimiters(parseDelimiterPair('{ .'), ''), String.raw`\left\{ \placeholder{} \right.`);
  assert.equal(parseDelimiterPair(String.raw`\frac )`), null);
});

test('re-serializes text symbols and formula wrappers after visual import', () => {
  const paragraph = String.raw`\textbf{\LaTeX{} \textasciigrave{} \textasciicircum{}} \(x^2\)`;
  const [node] = importBlocks(paragraph);
  node.content.push({ type: 'text', text: ' edited' });
  const output = serialize(node);
  for (const command of [String.raw`\LaTeX{}`, String.raw`\textasciigrave{}`, String.raw`\textasciicircum{}`, String.raw`\(x^2\)`]) {
    assert.ok(output.includes(command), output);
  }
  for (const source of ['$$x^2$$', String.raw`\begin{equation}x^2\end{equation}`, String.raw`\begin{equation*}x^2\end{equation*}`]) {
    assert.equal(serialize(importBlocks(source)[0]).trim(), source);
  }
});

test('preserves the bytes of an untouched document, including CRLF and opaque environments', () => {
  const source = [
    '\\documentclass{article}', '% keep this', '\\begin{document}', '',
    '数学 $x^2$', '', '\\begin{opaque}', 'first', '', 'second', '\\end{opaque}', '', '\\end{document}', '',
  ].join('\r\n');
  const doc = parseDocument(source);
  assert.equal(doc.eol, '\r\n');
  assert.ok(doc.blocks.some(block => block.includes('first\r\n\r\nsecond')));
  assert.equal(exportDocument(doc, doc.blocks.join('')), source);
});

for (const [name, beginEol, bodyEol, suffix] of [
  ['LF', '\n', '\n', '% note\n'],
  ['CRLF', '\r\n', '\r\n', '% note\r\n'],
  ['mixed line endings', '\r\n', '\n', ' \t% 注释\r\n% after\n'],
  ['no final newline', '\n', '\r\n', '%'],
]) {
  test('preserves a document closing comment with ' + name, () => {
    const body = 'Text.' + bodyEol;
    const end = '\\end{document}' + suffix;
    const source = '\\begin{document}' + beginEol + body + end;
    const parsed = parseDocument(source);
    assert.ok(parsed);
    assert.equal(parsed.blocks.join(''), body);
    assert.equal(parsed.end, end);
    assert.equal(exportDocument(parsed, body), source);
  });
}

test('rejects non-comment text on the document closing line', () => {
  for (const suffix of ['text', '\\% escaped']) {
    assert.equal(parseDocument('\\begin{document}\nText.\n\\end{document}' + suffix), null);
  }
});

test('serializes raw blocks with a blank line before following text', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
      { type: 'raw', attrs: { source: '\\begin{opaque}\nbody\n\\end{opaque}' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
    ],
  };
  assert.equal(serialize(doc), 'Before\n\n\\begin{opaque}\nbody\n\\end{opaque}\n\nAfter\n\n');
});

test('parses text superscripts and subscripts as structure', () => {
  const [sup] = parseInline(String.raw`\textsuperscript{2}`);
  const [sub] = parseInline(String.raw`\textsubscript{1}`);
  assert.equal(sup.tag, 'sup');
  assert.deepEqual(sup.children, ['2']);
  assert.equal(sub.tag, 'sub');
  assert.deepEqual(sub.children, ['1']);
});

test('round-trips footnotes as inline nodes', () => {
  const [footnote] = parseInline('\\footnote{A note}');
  assert.equal(footnote.footnote, 'A note');
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'footnote', attrs: { text: 'A note' } }] }] };
  assert.equal(serialize(doc), '\\footnote{A note}\n\n');
});

test('round-trips citations as inline nodes', () => {
  const [cite] = parseInline('\\cite{knuth1984}');
  assert.equal(cite.cite, 'knuth1984');
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'cite', attrs: { key: 'knuth1984' } }] }] };
  assert.equal(serialize(doc), '\\cite{knuth1984}\n\n');
});

test('parses small caps and boxed text as structure', () => {
  const [smallCaps] = parseInline(String.raw`\textsc{Small}`);
  const [boxed] = parseInline(String.raw`\fbox{Box}`);
  assert.equal(smallCaps.tag, 'textsc');
  assert.deepEqual(smallCaps.children, ['Small']);
  assert.equal(boxed.tag, 'fbox');
  assert.deepEqual(boxed.children, ['Box']);
});

test('serializes small caps and boxed text marks', () => {
  const doc = {
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Small', marks: [{ type: 'smallcaps' }] },
        { type: 'text', text: ' ' },
        { type: 'text', text: 'Box', marks: [{ type: 'boxed' }] },
      ],
    }],
  };
  assert.equal(serialize(doc), '\\textsc{Small} \\fbox{Box}\n\n');
});

test('round-trips page geometry through the preamble', () => {
  const preamble = '\\documentclass{article}\n\\begin{document}\n';
  const written = writePageSetup(preamble, { paper: 'letter', orientation: 'landscape', margin: '1in' });
  assert.match(written, /\\usepackage\[letterpaper,landscape,margin=1in\]\{geometry\}/);
  assert.deepEqual(readPageSetup(written), {
    paper: 'letter', orientation: 'landscape', margin: '1in',
    margins: { top: '1in', right: '1in', bottom: '1in', left: '1in' },
  });
  assert.deepEqual(pageMetrics({ paper: 'letter', orientation: 'landscape', margin: '1in' }), {
    width: '11in', height: '8.5in', margin: '1in',
    margins: { top: '1in', right: '1in', bottom: '1in', left: '1in' },
  });
  const defaults = readPageSetup('\\documentclass{article}\n');
  assert.deepEqual(defaults, {
    paper: 'letter', orientation: 'portrait', margin: 'custom',
    margins: { top: '44.027mm', right: '47.456mm', bottom: '42.070mm', left: '47.191mm' },
  });
  assert.deepEqual(readPageSetup('\\documentclass[a4paper]{article}\n'), {
    paper: 'a4', orientation: 'portrait', margin: 'custom',
    margins: { top: '44.379mm', right: '44.719mm', bottom: '42.448mm', left: '44.027mm' },
  });
  assert.deepEqual(readPageSetup('\\documentclass[a5paper]{article}\n'), {
    paper: 'a5', orientation: 'portrait', margin: 'custom',
    margins: { top: '45.082mm', right: '25.597mm', bottom: '43.313mm', left: '25.400mm' },
  });
  const asymmetric = writePageSetup(preamble, { paper: 'a5', margins: { top: '1cm', right: '2cm', bottom: '3cm', left: '4cm' } });
  assert.match(asymmetric, /a5paper/);
  assert.match(asymmetric, /top=1cm/);
  assert.match(asymmetric, /left=4cm/);
  assert.deepEqual(readPageSetup(asymmetric).margins, { top: '1cm', right: '2cm', bottom: '3cm', left: '4cm' });
});

test('round-trips table floats with captions and labels', () => {
  const body = '\\begin{table}[htbp]\n\\centering\n\\caption{Results}\n\\label{tab:results}\n\\begin{tabular}{lc}\nA & B \\\\\n\\end{tabular}\n\\end{table}';
  const source = '\\documentclass{article}\n\\begin{document}\n\n' + body + '\n\n\\end{document}\n';
  const doc = parseDocument(source);
  const [table] = doc.blocks.flatMap(importBlocks).filter(node => node.type === 'table');
  assert.ok(table);
  assert.equal(table.attrs.caption, 'Results');
  assert.equal(table.attrs.label, 'tab:results');
  assert.equal(table.attrs.placement, 'htbp');
  assert.equal(table.attrs.centered, true);
  const latex = serialize(table);
  assert.match(latex, /\\begin\{table\}\[htbp\]/);
  assert.match(latex, /\\caption\{Results\}/);
  assert.match(latex, /\\label\{tab:results\}/);
  assert.match(latex, /\\begin\{tabular\}\{lc\}/);
});

test('imports table floats with arraystretch as editable tables', () => {
  const body = [
    '\\begin{table}[H]', '\\centering', '\\renewcommand{\\arraystretch}{0.7}',
    '\\caption{电阻阻值测量数据}', '\\begin{tabular}{lccc}', '\\toprule',
    ' & 1 & 2 & 3 \\\\', '\\midrule',
    '1000欧阻值/$\\Omega$ & 985.175 & 985.284 & 895.085 \\\\',
    '50欧阻值/$\\Omega$ & 52.6881 & 52.7008 & 52.7112 \\\\',
    '\\bottomrule', '\\end{tabular}', '\\end{table}',
  ].join('\n');
  const source = '\\documentclass{article}\n\\begin{document}\n\n' + body + '\n\n\\end{document}\n';
  const doc = parseDocument(source);
  const [table] = doc.blocks.flatMap(importBlocks).filter(node => node.type === 'table');
  assert.ok(table, 'table float is imported as a table');
  assert.equal(table.attrs.arrayStretch, 0.7);
  assert.equal(table.attrs.caption, '电阻阻值测量数据');
  assert.equal(table.attrs.placement, 'H');
  assert.equal(table.attrs.centered, true);
  assert.equal(table.content.length, 3);
  const again = parseDocument('\\documentclass{article}\n\\begin{document}\n\n' + serialize(table) + '\n\\end{document}\n')
    .blocks.flatMap(importBlocks).filter(node => node.type === 'table')[0];
  assert.ok(again, 'serialized table re-imports as a table');
  assert.equal(again.attrs.arrayStretch, 0.7);
});

test('imports a figure whose image is wrapped in a center environment', () => {
  const source = [
    '\\begin{figure}[H]', '\\centering', '\\caption{测量面板示例}',
    '\\begin{center}', '\\includegraphics[width=0.6\\textwidth]{example.png}', '\\end{center}',
    '\\end{figure}',
  ].join('\n');
  const [node] = importBlocks(source);
  assert.equal(node.type, 'documentImage');
  assert.equal(node.attrs.figure, true);
  assert.equal(node.attrs.placement, 'H');
  assert.equal(node.attrs.centered, true);
  assert.equal(node.attrs.caption, '测量面板示例');
  assert.equal(node.attrs.path, 'example.png');
  assert.equal(node.attrs.width, '0.6\\textwidth');
  const again = importBlocks(serialize(node))[0];
  assert.equal(again.type, 'documentImage');
  assert.equal(again.attrs.caption, '测量面板示例');
});

test('renders a fixed rule inside a figure and preserves caption edits', () => {
  const source = ['\\begin{figure}[h]', '\\centering\\rule{4cm}{4cm}', '\\end{figure}'].join('\n');
  const [node] = importBlocks(source);
  assert.equal(node.type, 'documentImage');
  assert.deepEqual(node.attrs.rule, {width: '4cm', height: '4cm'});
  assert.equal(node.attrs.figure, true);
  assert.equal(node.attrs.placement, 'h');
  assert.equal(node.attrs.centered, true);
  assert.equal(node.attrs.align, 'center');
  assert.equal(node.attrs.path, '');
  assert.equal(serialize(node).trim(), source);
  const captioned = [
    '\\begin{figure}[htbp]', '\\centering\\rule{3cm}{1cm}',
    '\\caption{Box}', '\\label{fig:box}', '\\end{figure}',
  ].join('\n');
  const [box] = importBlocks(captioned);
  assert.equal(box.type, 'documentImage');
  assert.equal(box.attrs.caption, 'Box');
  assert.equal(box.attrs.label, 'fig:box');
  assert.equal(serialize(box).trim(), captioned);
  const edited = structuredClone(box);
  edited.attrs.caption = 'Changed';
  assert.equal(serialize(edited), captioned.replace('{Box}', '{Changed}'));
});

test('parses extended math environments as math blocks', () => {
  for (const environment of [
    ['alignat', '\\begin{alignat}{2}\na&=b & c&=d\n\\end{alignat}'],
    ['eqnarray', '\\begin{eqnarray}\na&=&b\n\\end{eqnarray}'],
    ['smallmatrix', '\\[\\begin{smallmatrix}\na&b\\\\c&d\n\\end{smallmatrix}\\]'],
  ]) {
    const [name, body] = environment;
    const source = '\\documentclass{article}\n\\begin{document}\n\n' + body + '\n\n\\end{document}\n';
    const doc = parseDocument(source);
    const nodes = doc.blocks.flatMap(importBlocks);
    assert.ok(nodes.some(node => node.type === 'mathBlock' && node.attrs.latex.includes(name)), name);
  }
});

test('exports title and math structures with the required outer commands', () => {
  const parts = parseDocument('\\documentclass{article}\n\\title{Example}\n\\begin{document}\n\\end{document}\n');
  const cases = String.raw`\begin{cases}1&x>0\\0&x\le0\end{cases}`;
  assert.deepEqual(importBlocks(cases),[{type:'raw',attrs:{source:cases}}]);
  const body = serialize(importBlocks('\\[' + cases + '\\]')[0]);
  assert.ok(body.startsWith('\\[' + cases + '\\]'));
  const source = exportDocument(parts, body);
  assert.match(source, /\\begin\{document\}\n\\maketitle/);
  assert.doesNotMatch(source, /\\date\{\}/);
  assert.match(source, /\\usepackage\{amsmath\}/);
  assert.equal((exportDocument(parts, '\\maketitle\n' + body).match(/\\maketitle/g) ?? []).length, 1);
  const dated = exportDocument(parseDocument('\\documentclass{article}\n\\title{Example}\n\\date{\\today}\n\\begin{document}\n\\end{document}\n'), body);
  assert.match(dated, /\\date\{\\today\}/);
});

test('uses side limits for inline operators without changing the source', () => {
  const source = '\\lim_{x\\to0}f(x)+\\sum_{i=1}^n a_i';
  const editing = mathEditorSource(source, { inline:true });
  assert.equal(editing, '\\lim\\nolimits_{x\\to0}f(x)+\\sum\\nolimits_{i=1}^n a_i');
  assert.equal(mathDocumentSource(editing, source, { inline:true }), source);
  assert.equal(mathEditorSource('\\displaystyle{\\lim_{x\\to0}f(x)}', { inline:true }),
    '\\displaystyle{\\lim_{x\\to0}f(x)}');
});

test('math colors use the MathLive #hex form and store xcolor HTML', () => {
  const source = '\\textcolor[HTML]{ff8000}{x}+\\textcolor{#00ff00}{y}';
  const editing = mathEditorSource(source);
  assert.equal(editing, '\\textcolor{#ff8000}{x}+\\textcolor{#00ff00}{y}');
  assert.equal(mathDocumentSource(editing, source),
    '\\textcolor[HTML]{FF8000}{x}+\\textcolor[HTML]{00FF00}{y}');
  const named = '\\textcolor{red}{x}+\\color{orange}y';
  assert.equal(mathEditorSource(named), named);
  assert.equal(mathDocumentSource(mathEditorSource(named), named), named);
});

test('alignment row edits preserve untouched tags, comments and literal row spacing', () => {
  const source='\\begin{alignat}{1}a&=b\\label{first}\\\\*[6pt]\r\n'+
    'c&=d\\notag\\\\\r\ne&=f\\tag*{Last}% \\tag{fake}\r\n\\end{alignat}';
  const editing=mathEditorSource(source);
  assert.equal(mathDocumentSource(editing,source),source);
  assert.equal(mathDocumentSource(editing.replace('c&=d','c&=x'),source),source.replace('c&=d','c&=x'));
  const inserted=mathDocumentSource(editing.replace('c&=d','g&=h\\\\\r\nc&=d'),source);
  assert.deepEqual(numberedMathRows({latex:inserted}),[
    {index:0,label:'first'}, {index:1,label:null}, {index:2,label:null,unnumbered:true},
    {index:3,label:null,tag:'Last',tagStar:true},
  ]);
  assert.equal(mathDocumentSource(mathEditorSource(inserted).replace('g&=h\\\\\r\n',''),inserted),source);
});

test('counts numbered alignment rows while skipping nested matrices and suppressed rows', () => {
  const latex = String.raw`\begin{align}a&=\begin{matrix}1\\2\end{matrix}\label{eq:a}\\b&=2\notag\\c&=3\end{align}`;
  assert.deepEqual(numberedMathRows({ latex }), [
    { index: 0, label: 'eq:a' },
    { index: 1, label: null, unnumbered: true },
    { index: 2, label: null },
  ]);
  assert.deepEqual(numberedMathRows({ latex: latex.replaceAll('{align}', '{align*}') }), []);
});

test('round-trips equation tags and suppressed numbers through the editor', () => {
  const align = String.raw`\begin{align}a&=b\tag{2.1}\label{eq:a}\\c&=d\notag\\e&=f\tag*{$\ast$}\end{align}`;
  const editing = mathEditorSource(align);
  assert.equal(editing, String.raw`\begin{aligned}a&=b\\c&=d\\e&=f\end{aligned}`);
  assert.equal(mathDocumentSource(editing, align), align);
  assert.deepEqual(numberedMathRows({ latex: align }), [
    { index: 0, label: 'eq:a', tag: '2.1' },
    { index: 1, label: null, unnumbered: true },
    { index: 2, label: null, tag: '$\\ast$', tagStar: true },
  ]);
  const equation = String.raw`x=1\tag{A}`;
  assert.equal(mathEditorSource(equation), 'x=1');
  assert.equal(mathDocumentSource('x=1', equation), String.raw`x=1\tag{A}`);
  assert.deepEqual(numberedMathRows({ latex: equation, delimiter: 'equation' }), [
    { index: 0, label: null, tag: 'A' },
  ]);
  assert.deepEqual(numberedMathRows({ latex: String.raw`\begin{align*}a&=b\\c&=d\tag{B}\end{align*}` }), [
    { index: 0, label: null, unnumbered: true },
    { index: 1, label: null, tag: 'B' },
  ]);
  assert.deepEqual(numberedMathRows({ latex: 'x', delimiter: 'equation*' }), []);
  assert.deepEqual(numberedMathRows({ latex: String.raw`x\tag{C}`, delimiter: 'equation*' }), [
    { index: 0, label: null, tag: 'C' },
  ]);
  assert.equal(mathEditorSource(String.raw`x\label{eq:x}`), 'x');
  assert.equal(mathDocumentSource('x', String.raw`x\label{eq:x}`), String.raw`x\label{eq:x}`);
  assert.equal(mathEditorSource(String.raw`x\label{eq:inline}`, { inline:true }), String.raw`x\label{eq:inline}`);
});

test('extends an alignment without losing the exported environment', () => {
  const input = '\\begin{alignat*}{1}a&b\\\\c&d\\end{alignat*}';
  const extended = appendAlignmentPair(input);
  assert.match(extended, /^\\begin\{alignat\*\}\{2\}a&b & \\placeholder\{\} & \\placeholder\{\}/);
  const editable = mathEditorSource(extended);
  assert.match(editable, /^\\begin\{aligned\}/);
  assert.equal(mathDocumentSource(editable, extended), extended);
  assert.match(serialize({type:'mathBlock',attrs:{latex:'\\begin{align}x&y\\end{align}',label:'eq:xy',labelRow:0}}),
    /x&y\\label\{eq:xy\}\\end\{align\}/);
});

test('recognizes inline formatting and preserves the original math delimiter', () => {
  const [span] = parseInline(String.raw`\textcolor[HTML]{445566}{\textit{中文 \(x^2\)}}`);
  assert.equal(span.value, '#445566');
  const [text, math] = span.children[0].children;
  assert.equal(text, '中文 ');
  assert.deepEqual(math, { math: 'x^2', delimiters: ['\\(', '\\)'] });
  assert.equal(parseInline(String.raw`\unknown{内容}`), null);
});

test('adds only missing dependencies and respects declared package lists and comments', () => {
  const preamble = '\\usepackage[options]{amsmath, xcolor}\n%\\usepackage{booktabs}\n';
  const body = '\\dfrac{1}{2} \\toprule \\textcolor{red}{x}\n%\\includegraphics{x}\n\\href{u}{name}';
  assert.deepEqual(resolvePackages(preamble, body).map(rule => rule.name), ['booktabs', 'hyperref']);
});

test('preserves imported size declarations but still supports new sizes', () => {
  const body = '\\fontsize{9pt}{18pt}\\selectfont Original';
  const source = '\\documentclass{article}\n\\begin{document}\n' + body + '\n\\end{document}\n';
  const doc = parseDocument(source);
  assert.equal(exportDocument(doc, body.replace('Original', 'Edited')), source.replace('Original', 'Edited'));
  assert.ok(exportDocument(doc, body.replace('9pt', '11pt')).startsWith('\\RequirePackage{fix-cm}'));
});

test('places font support before the class and color support before the document', () => {
  const source = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n';
  const doc = parseDocument(source);
  const body = String.raw`{\fontsize{24}{29}\selectfont \textcolor{red}{X}}`;
  const result = exportDocument(doc, body);
  assert.match(result, /^\\RequirePackage\{fix-cm\}\n\\documentclass/);
  assert.match(result, /\\usepackage\{xcolor\}\n\\begin\{document\}/);
  assert.equal(exportDocument(parseDocument(result), body), result);
});

test('tracks tabcolsep, @{} removal and column rules instead of flattening the tabular spec', async () => {
  const { parseTable } = await import('../apps/web/latex/tables.mjs');
  const ruled = parseTable(['\\begin{tabular}{|c|c|}', 'A & B \\\\', '\\end{tabular}'].join('\n'));
  assert.equal(ruled.columnLayout.boundaries[0].rules, 1);
  assert.equal(ruled.columnLayout.boundaries[1].rules, 1);
  assert.equal(ruled.columnLayout.boundaries[2].rules, 1);
  const at = parseTable(['\\begin{tabular}{@{}c@{}c@{}}', 'A & B \\\\', '\\end{tabular}'].join('\n'));
  assert.equal(at.columnLayout.boundaries[0].tabcolsep, false);
  assert.equal(at.columnLayout.boundaries[1].tabcolsep, false);
  assert.equal(at.columnLayout.boundaries[2].tabcolsep, false);
  const middle = parseTable(['\\begin{tabular}{c@{}c}', 'A & B \\\\', '\\end{tabular}'].join('\n'));
  assert.equal(middle.columnLayout.boundaries[1].tabcolsep, false);
});

test('keeps booktabs rules and alignment around editable cells', async () => {
  const { parseTable, serializeTable } = await import('../apps/web/latex/tables.mjs');
  const source = ['\\begin{tabular}{lc}', '\\toprule', 'A & B \\\\', '\\midrule', '1 & 2 \\\\', '\\bottomrule', '\\end{tabular}'].join('\n');
  const table = parseTable(source);
  assert.equal(table.columns, 'lc');
  assert.deepEqual(table.rows[1].rules, ['\\midrule']);
  table.rows[1].cells[0] = '3 ';
  assert.match(serializeTable(table, '\n'), /\\midrule\n3 & 2/);
  assert.deepEqual(resolvePackages('', source).map(rule => rule.name), ['booktabs']);
});
test('imports and exports editable multirow cells with their package dependency', async () => {
  const {parseTable,serializeTable}=await import('../apps/web/latex/tables.mjs');
  const source=['\\begin{tabular}{lc}','\\multirow{2}{*}{A} & B \\\\',' & C \\\\','\\end{tabular}'].join('\n');
  const table=parseTable(source);
  assert.equal(table.rows[0].rowspans[0],2);
  assert.deepEqual(table.rows[1].cells,['C']);
  assert.match(serializeTable(table,'\n'),/\\multirow\{2\}\{\*\}\{A\}/);
  const node=importBlocks(source)[0];
  assert.equal(node.content[0].content[0].attrs.rowspan,2);
  assert.match(serialize(node),/\\multirow\{2\}\{\*\}\{A\}/);
  assert.deepEqual(resolvePackages('',serialize(node)).map(rule=>rule.name),['multirow']);
});
test('keeps common decorated and repeated table column specifications editable', async()=>{
  const {parseTable,serializeTable}=await import('../apps/web/latex/tables.mjs');
  const source=['\\begin{tabular}{>{\\raggedright\\arraybackslash}p{3cm}*{2}{c}}','A & B & C \\\\','\\end{tabular}'].join('\n');
  const table=parseTable(source);
  assert.equal(table.specs.length,3);assert.equal(table.specs[0].width,'3cm');
  assert.equal(serializeTable(table,'\n'),source);
});

test('a tabular pasted directly after text is split into paragraph and table', async()=>{
  const {importBlocks}=await import('../apps/web/latex/blocks.mjs');
  const source=['Before.','\\begin{tabular}{c|c}','\\toprule','A & B \\\\','\\midrule','C & D \\\\','\\bottomrule','\\end{tabular}'].join('\n');
  const nodes=importBlocks(source);
  assert.deepEqual(nodes.map(node=>node.type),['paragraph','table']);
  assert.equal(nodes[0].content[0].text,'Before.');
  assert.equal(nodes[1].content.length,2);
});
test('indented document markers retain their original preamble, trailer, CRLF and body bytes',()=>{
  const preamble='  \\documentclass{article}\r\n\t\\begin{document}  \r\n';
  const body='Original.\r\n';
  const trailer='  \\end{document} % preserve\r\n';
  const parsed=parseDocument(preamble+body+trailer);
  assert.equal(parsed.start,preamble);
  assert.equal(parsed.blocks.join(''),body);
  assert.equal(parsed.end,trailer);
  assert.equal(parseDocument(preamble+body+'  \\end{document} unexpected\r\n'),null);
  const listing='Manual text.\n\\begin{lstcode}\n  \\begin{document}\nExample.\n  \\end{document}\n\\end{lstcode}\n';
  assert.equal(parseDocument(listing),null);
  assert.equal(parseDocument(listing,{fragment:true}).blocks.join(''),listing);
});

const classification = JSON.parse(readFileSync(new URL('./fixtures/xelatex-1c/classification.json', import.meta.url), 'utf8'));

test('classifies every audited 1C package and environment exactly once', () => {
  const doc = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
  const between = (from, to) => {
    const start = doc.indexOf(from);
    return doc.slice(start, doc.indexOf(to, start));
  };
  const pRows = [...between('#### 宏包（160 项）', '#### 环境（15 项）').matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], m[3].trim() === '—' ? null : m[3].trim().replace(/^`|`$/g, '')]);
  const eRows = [...between('#### 环境（15 项）', '### 块 1D').matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2]]);
  assert.equal(pRows.length, 160);
  assert.equal(eRows.length, 15);
  assert.deepEqual(classification.packages.map(r => [r.id, r.name, r.options]), pRows);
  assert.deepEqual(classification.environments.map(r => [r.id, r.name]), eRows);

  const rows = [...classification.packages, ...classification.environments];
  assert.equal(new Set(rows.map(r => r.id)).size, 175, 'each audited ID appears once');
  const categorySteps = { '常见最小布局': [2, 3, 6], '仅参数': [5, 7], 'opaque': [8] };
  for (const row of rows) assert.ok(categorySteps[row.category]?.includes(row.step), row.id);
  const counts = list => ({
    minimal: list.filter(r => r.category === '常见最小布局').length,
    params: list.filter(r => r.category === '仅参数').length,
    opaque: list.filter(r => r.category === 'opaque').length,
  });
  assert.deepEqual({ packages: counts(classification.packages), environments: counts(classification.environments) },
    { packages: { minimal: 7, params: 77, opaque: 76 }, environments: { minimal: 9, params: 2, opaque: 4 } });
  assert.deepEqual(classification.counts, { packages: { minimal: 7, params: 77, opaque: 76 }, environments: { minimal: 9, params: 2, opaque: 4 } });
});

test('reads each audited package declaration lexically without interpreting it', () => {
  for (const row of classification.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n\\begin{document}\n';
    const records = packageDeclarations(source);
    assert.equal(records.length, 1, row.id + ' ' + declaration);
    const [record] = records;
    assert.deepEqual([record.name, record.optionsRaw], [row.name, row.options], row.id);
    assert.equal(source.slice(record.from, record.to), declaration, row.id + ' keeps its source range');
    const opaque = row.id === 'P903';
    assert.equal(record.opaque, opaque, row.id + ' keeps literal options readable');
    const diagnostics = packageDiagnostics(source);
    assert.equal(diagnostics.length, opaque ? 1 : 0, row.id);
    if (opaque) {
      assert.deepEqual(Object.keys(diagnostics[0]), ['key', 'value', 'reason']);
      assert.match(diagnostics[0].reason, /not interpreted by the frontend/);
    }
  }
});

test('keeps declaration records identical across line endings and lexical traps', () => {
  const lines = [
    '\\documentclass{article}',
    '\\usepackage[utf8]{inputenc,fontenc}',
    '% \\usepackage{commented}',
    '\\RequirePackage{fix-cm}',
    '\\% \\usepackage{after-escaped-percent}',
    '{\\usepackage{hidden-in-group}}',
    '\\newcommand{\\fake}{\\usepackage{hidden-in-macro}}',
    '\\newif\\ifdraft',
    '\\ifdraft\\usepackage{draftwatermark}\\fi',
    '\\usepackage{graphicx}',
    '\\begin{document}',
    '\\usepackage{body}',
  ];
  const tuples = text => packageDeclarations(text).map(r => [r.name, r.optionsRaw, r.opaque]);
  const expected = [
    ['inputenc', 'utf8', false], ['fontenc', 'utf8', false], ['fix-cm', null, false],
    ['after-escaped-percent', null, false], ['hidden-in-group', null, false],
    ['draftwatermark', null, true], ['graphicx', null, false],
  ];
  assert.deepEqual(tuples(lines.join('\n')), expected);
  assert.deepEqual(tuples(lines.join('\r\n')), expected);
  const conditional = packageDiagnostics(lines.join('\r\n'));
  assert.deepEqual(conditional.map(d => d.key), ['draftwatermark']);
  assert.match(conditional[0].reason, /conditional.*not interpreted by the frontend/);
  const dynamic = packageDeclarations('\\documentclass{article}\n\\usepackage{\\pkgname}\n\\usepackage{after}');
  assert.deepEqual(dynamic.map(r => [r.name, r.opaque]), [['\\pkgname', true], ['after', false]]);
  assert.match(packageDiagnostics('\\usepackage{\\pkgname}')[0].reason, /list is not literal.*not interpreted by the frontend/);
});

test('keeps raw option spelling including comments, line breaks and nested groups', () => {
  const source = '\\documentclass{article}\r\n\\usepackage % note\r\n [activate={true,nocompatibility},\r\n final, tracking=false]\r\n {microtype}\r\n\\begin{document}\r\n';
  const [record] = packageDeclarations(source);
  assert.equal(record.name, 'microtype');
  assert.equal(record.optionsRaw, 'activate={true,nocompatibility},\r\n final, tracking=false');
  assert.equal(record.opaque, false);
  assert.equal(source.slice(record.from, record.to),
    '\\usepackage % note\r\n [activate={true,nocompatibility},\r\n final, tracking=false]\r\n {microtype}');
});

test('keeps the audited preamble byte-for-byte through an untouched round trip', () => {
  for (const eol of ['\n', '\r\n']) {
    const declarations = classification.packages.map(row =>
      '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}');
    const preamble = ['\\documentclass{article}', '% audited 1C package declarations', ...declarations].join(eol) + eol;
    const body = '中文段落与 English mixed.' + eol + eol + 'Second paragraph.' + eol;
    const source = preamble + '\\begin{document}' + eol + body + '\\end{document}' + eol;
    const parsed = parseDocument(source);
    assert.ok(parsed, 'opens with the audited preamble');
    assert.equal(parsed.eol, eol);
    assert.equal(parsed.blocks.join(''), body);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
    const exported = exportDocument(parsed, '\\includegraphics{plot.png}' + eol);
    for (const declaration of declarations) assert.ok(exported.includes(declaration), declaration);
    assert.ok(exported.includes('\\usepackage{graphicx}'));
  }
});

test('keeps fontspec and unicode-math out of Xe engine evidence', () => {
  for (const source of ['\\usepackage{fontspec}', '\\usepackage[no-math]{fontspec}', '\\usepackage{unicode-math}']) {
    const result = resolveEngine({ source });
    assert.deepEqual([result.evidence, result.resolvedEngine], [[], 'lualatex'], source);
  }
  assert.equal(tikzRuntime('\\usepackage{fontspec}'), 'unicode');
  assert.equal(tikzRuntime('\\usepackage{unicode-math}'), 'unicode');
  assert.equal(tikzRuntime('\\usepackage{xeCJK}'), 'unsupported-xe');
  const cjk = resolveEngine({ source: '\\usepackage[fallback]{xeCJK}' });
  assert.deepEqual(cjk.evidence.map(e => [e.engine, e.detail]), [['xelatex', 'xeCJK']]);
  assert.equal(cjk.resolvedEngine, 'xelatex');
});

// ---- 1C step 8: remaining legacy packages, symbols and environments stay opaque ----

const step8Packages = classification.packages.filter(row => row.step === 8);
const step8Environments = classification.environments.filter(row => row.step === 8);
const declaredDocument = (declaration, body) => '\\documentclass{article}\n' +
  (declaration ? declaration + '\n' : '') + '\\begin{document}\n' + body + '\\end{document}\n';
const importDocument = source => parseDocument(source)?.blocks.flatMap(importBlocks) ?? null;
const useDeclaration = row =>
  '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';

// One genuinely-unknown command per audited package that exposes one. Packages
// without an entry only change compilation and keep a plain editable body.
const quoteRows = ['P016', 'P123', 'P284', 'P752', 'P753', 'P754', 'P755', 'P756', 'P757', 'P758'];
const opaqueRawUses = new Map([
  ...quoteRows.map(id => [id, '\\enquote{引文 Chinese text}']),
  ['P057', '\\textcopyleft 版权符号中文 English。'],
  ['P080', '\\ding{72} 符号中文 English。'],
  ['P117', '\\Smiley 符号中文 English。'],
  ['P292', '\\faStar 图标中文 English。'],
  ['P314', '\\XeLaTeX 排版中文 English。'],
  ['P336', 'a_b 下划线中文 English。'],
  ['P341', '\\frakfamily 哥特中文 English。'],
  ['P407', '\\say{引文 Chinese text}'],
  ['P537', '\\MF 字体中文 English。'],
  ['P736', '\\calligra{签名} 中文 English。'],
  ['P745', '\\begin{CJK}{UTF8}{gbsn}\n中文 CJK English 内容。\n\\end{CJK}'],
  ['P773', '\\BibTeX 文献中文 English。'],
  ['P805', '\\decofourleft 装饰中文 English。'],
]);
// Alphabet packages: the formula keeps the literal command instead of a fake face.
const opaqueMathUses = new Map([
  ['P174', '\\mathscr{A}'], ['P225', '\\mathscr{A}'], ['P409', '\\mathscr{A}'],
  ['P411', '\\mathscr{A}'], ['P412', '\\mathscr{A}'],
]);

test('keeps every step-8 opaque package literal while the plain body stays editable', () => {
  assert.equal(step8Packages.length, 76);
  const body = '中文 English 前置段落。\n\n第二段 $a^2+b^2=c^2$ 行内公式。\n';
  for (const row of step8Packages) {
    const declaration = useDeclaration(row);
    const source = declaredDocument(declaration, body);
    const parsed = parseDocument(source);
    assert.ok(parsed, row.id);
    assert.equal(parsed.blocks.join(''), body, row.id + ' body');
    const nodes = importDocument(source);
    assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'paragraph'], row.id + ' body stays editable');
    assert.equal(nodes[0].content[0].text, '中文 English 前置段落。', row.id);
    assert.deepEqual(nodes[1].content.filter(node => node.type === 'math').map(node => node.attrs.latex),
      ['a^2+b^2=c^2'], row.id + ' formula untouched');
    const exported = exportDocument(parsed, parsed.blocks.join(''));
    assert.equal(exported, source, row.id + ' round trip');
    assert.deepEqual(importDocument(exported), nodes, row.id + ' re-import');
    assert.ok(exportDocument(parsed, '替换正文。\n').includes(declaration), row.id + ' declaration survives body edits');
    // A literal declaration claims nothing; only P903's placeholder options are reported.
    assert.equal(packageDiagnostics(source).length, row.id === 'P903' ? 1 : 0, row.id);
  }
});

test('keeps audited opaque commands raw without narrowing the existing text mapping', () => {
  assert.equal(opaqueRawUses.size, 23);
  assert.equal(opaqueMathUses.size, 5);
  // The existing safe symbol table stays; no new Unicode approximations are added.
  assert.ok(parseInline('\\textcelsius'), 'existing safe symbol mapping stays');
  assert.equal(parseInline('\\textcopyleft'), null);
  for (const [id, use] of opaqueRawUses) {
    const row = step8Packages.find(entry => entry.id === id);
    assert.ok(row, id);
    const body = '中文 English 前置段落。\n\n' + use + '\n\n后续中文 English 段落。\n\n公式 $x^2$ 行内公式。\n';
    const source = declaredDocument(useDeclaration(row), body);
    const parsed = parseDocument(source);
    assert.ok(parsed, id);
    const nodes = importDocument(source);
    assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'raw', 'paragraph', 'paragraph'], id);
    assert.equal(nodes[0].content[0].text, '中文 English 前置段落。', id);
    assert.equal(nodes[1].attrs.source, use, id + ' exact bytes');
    assert.equal(serialize(nodes[1]), use, id + ' source export');
    assert.equal(nodes[2].content[0].text, '后续中文 English 段落。', id);
    assert.deepEqual(nodes[3].content.filter(node => node.type === 'math').map(node => node.attrs.latex), ['x^2'], id);
    const exported = exportDocument(parsed, parsed.blocks.join(''));
    assert.equal(exported, source, id + ' round trip');
    assert.deepEqual(importDocument(exported), nodes, id + ' re-import');
  }
});

test('keeps alphabet-math packages literal inside editable formulas', () => {
  for (const [id, math] of opaqueMathUses) {
    const row = step8Packages.find(entry => entry.id === id);
    assert.ok(row, id);
    const body = '中文 $' + math + '$ 行内公式。\n\n后续中文 English 段落。\n';
    const source = declaredDocument(useDeclaration(row), body);
    const parsed = parseDocument(source);
    assert.ok(parsed, id);
    const nodes = importDocument(source);
    assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'paragraph'], id);
    assert.deepEqual(nodes[0].content.filter(node => node.type === 'math').map(node => node.attrs.latex),
      [math], id + ' literal math source');
    const exported = exportDocument(parsed, parsed.blocks.join(''));
    assert.equal(exported, source, id + ' round trip');
    assert.deepEqual(importDocument(exported), nodes, id + ' re-import');
  }
});

test('keeps the four step-8 opaque environments inside exact raw boundaries', () => {
  assert.deepEqual(step8Environments.map(row => [row.id, row.name]),
    [['E680', 'CJK'], ['E786', 'SChinese'], ['E796', 'strongenv'], ['E812', 'underlinecomment']]);
  const cases = [
    ['CJK', 'CJKutf8', '\\begin{CJK}{UTF8}{gbsn}\n中文 CJK English 内容。\n\\end{CJK}'],
    ['SChinese', 'CJKutf8', '\\begin{SChinese}\n简体中文内容。\n\\end{SChinese}'],
    ['strongenv', null, '\\begin{strongenv}\n加粗中文 English。\n\\end{strongenv}'],
    ['underlinecomment', null, '\\begin{underlinecomment}批注中文 English。\\end{underlinecomment}'],
  ];
  for (const [environment, packageName, block] of cases) {
    const declaration = packageName ? '\\usepackage{' + packageName + '}' : null;
    const source = declaredDocument(declaration,
      '中文 English 前置段落。\n\n' + block + '\n\n后续中文 English 段落。\n\n公式 $x^2$ 行内公式。\n');
    const parsed = parseDocument(source);
    assert.ok(parsed, environment);
    const nodes = importDocument(source);
    // Never becomes bold/underline/quoted text: the boundary stays Raw.
    assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'raw', 'paragraph', 'paragraph'], environment);
    assert.equal(nodes[1].attrs.source, block, environment + ' exact bytes');
    assert.equal(serialize(nodes[1]), block, environment + ' source export');
    assert.equal(nodes[2].content[0].text, '后续中文 English 段落。', environment);
    const exported = exportDocument(parsed, parsed.blocks.join(''));
    assert.equal(exported, source, environment + ' round trip');
    assert.deepEqual(importDocument(exported), nodes, environment + ' re-import');
  }
  // TeX does not require a blank line after \end; the suffix reopens as text.
  const tight = importDocument(declaredDocument('\\usepackage{CJKutf8}',
    '\\begin{CJK}{UTF8}{gbsn}\n中文。\n\\end{CJK}后续段落 English。\n\n公式 $x^2$。\n'));
  assert.deepEqual(tight.map(node => node.type), ['raw', 'paragraph', 'paragraph']);
  assert.equal(tight[0].attrs.source, '\\begin{CJK}{UTF8}{gbsn}\n中文。\n\\end{CJK}');
  assert.equal(tight[1].content[0].text, '后续段落 English。');
  // No engine evidence is claimed for the legacy CJK packages.
  assert.deepEqual(resolveEngine({ source: '\\usepackage{CJKutf8}' }).evidence, []);
});

test('keeps comments between opaque environments and reopens editable text after them', () => {
  const body = '\\begin{strongenv}\n内容。\n\\end{strongenv}\n% 两者之间的注释\n' +
    '\\begin{underlinecomment}批注\\end{underlinecomment}\n\n后续段落。\n\n公式 $x^2$。\n';
  const source = declaredDocument(null, body);
  const parsed = parseDocument(source);
  const nodes = importDocument(source);
  assert.deepEqual(nodes.map(node => node.type), ['raw', 'raw', 'raw', 'paragraph', 'paragraph']);
  assert.equal(nodes[0].attrs.source, '\\begin{strongenv}\n内容。\n\\end{strongenv}\n');
  assert.equal(nodes[1].attrs.source, '% 两者之间的注释\n');
  assert.equal(nodes[2].attrs.source, '\\begin{underlinecomment}批注\\end{underlinecomment}');
  assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
});

test('unknown commands never swallow the following display formula or editable body', () => {
  const body = '前文 \\ding{72} 后文，仍有完整内容。\n\n\\[ E=mc^2 \\]\n\n公式 $x^2$ 后续。\n';
  const source = declaredDocument('\\usepackage{pifont}', body);
  const parsed = parseDocument(source);
  const nodes = importDocument(source);
  assert.deepEqual(nodes.map(node => node.type), ['raw', 'mathBlock', 'paragraph']);
  assert.equal(nodes[0].attrs.source, '前文 \\ding{72} 后文，仍有完整内容。');
  assert.equal(nodes[1].attrs.latex, ' E=mc^2 ');
  assert.deepEqual(nodes[2].content.filter(node => node.type === 'math').map(node => node.attrs.latex), ['x^2']);
  assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
  assert.deepEqual(importDocument(source), nodes);
});

test('keeps opaque declaration order, options and comments across body edits', () => {
  const preamble = [
    '\\documentclass{article}',
    '\\usepackage[T1]{fontenc}',
    '% \\usepackage[latin1]{inputenc}',
    '\\usepackage[strict]{csquotes}',
    '\\usepackage{pifont}',
    '\\usepackage{fontawesome}',
  ].join('\r\n') + '\r\n';
  const source = preamble + '\\begin{document}\r\n原始正文。\r\n\\end{document}\r\n';
  const parsed = parseDocument(source);
  const body = '\\ding{72} 新正文。\r\n\r\n后续。\r\n';
  assert.equal(exportDocument(parsed, body), preamble + '\\begin{document}\r\n' + body + '\\end{document}\r\n');
  const exported = exportDocument(parsed, body);
  assert.deepEqual(packageDeclarations(exported).map(row => [row.name, row.optionsRaw]),
    [['fontenc', 'T1'], ['csquotes', 'strict'], ['pifont', null], ['fontawesome', null]]);
  assert.deepEqual(packageDiagnostics(exported), []);
});

test('source projection keeps opaque blocks read-only and confines edits to paragraphs', () => {
  const source = declaredDocument(null, '\\enquote{opaque} 前文。\n\n后续中文 English 段落。\n\n公式 $x^2$ 行内。\n');
  const document = { type: 'doc', content: importDocument(source) };
  const projection = sourceProjection(source, document);
  assert.ok(projection);
  const raw = projection.blocks.find(block => block.index === 0 && block.count === 1);
  assert.equal(raw.editable, false);
  assert.equal(source.slice(raw.from, raw.to), '\\enquote{opaque} 前文。');
  assert.deepEqual(projection.blocks.filter(block => block.editable).map(block => block.index), [1, 2]);
  const owner = projection.blocks.find(block => block.index === 2 && block.count === 1);
  const edited = structuredClone(document);
  edited.content[2].content.at(-1).text = ' 行内改。';
  const changes = richSourceChanges(projection, edited);
  assert.equal(changes.length, 1);
  assert.ok(changes[0].from >= owner.from && changes[0].to <= owner.to, 'patch stays inside the paragraph');
  const applied = changes.reduceRight((value, { from, to, insert }) =>
    value.slice(0, from) + insert + value.slice(to), source);
  assert.equal(applied, source.replace('行内。', '行内改。'));
});
import {listPresentation} from '../apps/web/latex/list-numbering.mjs';

test('list labels share one ordinal across live, selected and pending presentations',()=>{
  const items=[{}, {itemLabel:'Custom'}, {}, {itemLabel:''}, {}];
  const list={type:{name:'orderedList'},attrs:{start:8},childCount:items.length,child:i=>({attrs:items[i]})};
  const labels=listPresentation(list,2);
  assert.deepEqual(labels.map(label=>label?.style.match(/lineae-item (\d+);/)?.[1]??null),['8',null,'9',null,'10']);
  assert.match(labels[0].style,/"\(" counter\(lineae-item,lower-alpha\) "\)"/);
  list.type.name='bulletList';list.attrs.marker='◦';
  assert.equal(listPresentation(list,1)[0]['data-list-bullet'],'◦');
});

test('empty aligned paragraphs produce a real line and restore their alignment',()=>{
  for(const [align,command] of [['center','centering'],['right','raggedleft']]){
    const source=serialize({type:'paragraph',attrs:{align}});
    assert.equal(source,'{\\'+command+' \\strut{}\\par}\n\n');
    const [paragraph]=importBlocks(source);
    assert.equal(paragraph.type,'paragraph');
    assert.equal(paragraph.attrs.align,align);
    assert.equal(serialize(paragraph),source);
  }
});
