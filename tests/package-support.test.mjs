import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeListing,serializeListing} from '../apps/web/latex/code-listing.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument,resolvePackages} from '../apps/web/latex/packages.mjs';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {configurationModules,declarationEdit,moduleDeclarations,packageCatalog} from '../apps/web/latex/document-modules.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {scientificFormulaProjection} from '../apps/web/latex/package-commands.mjs';
import {projectDependencies} from '../apps/web/src/editor/project-zip.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {commonPackageSpecimens} from './fixtures/common-package-specimens.mjs';

test('minted keeps opaque code, options and CRLF; XeLaTeX definitions keep Raw',()=>{
  const source='\\begin{minted}[linenos,escapeinside=||]{python}\r\nprint("{%}")\r\n\\end{minted}';
  const data=codeListing(source);
  assert.equal(data.language,'python');
  assert.equal(source.slice(data.from,data.to),'print("{%}")');
  assert.equal(serializeListing(source,data,'ruby','puts "new"').trimEnd(),
    source.replace('{python}','{ruby}').replace('print("{%}")','puts "new"'));
  const [node]=importBlocks(source);
  assert.equal(node.type,'codeBlock');
  assert.equal(serialize(node).trimEnd(),source);
  const definitions=loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{minted}');
  const [raw]=importBlocks(source,{engine:'xelatex',environmentDefinitions:definitions});
  assert.equal(raw.type,'raw');
  assert.equal(raw.attrs.source,source);
  assert.equal(serialize(raw).trimEnd(),source);
});

test('numeric macro projections preserve both authored occurrences after a neighboring formula edit',()=>{
  const source='\\num  {1.234E-5} + \\num{6.1e12}';
  const numeric=scientificFormulaProjection(source);
  assert.deepEqual(Object.values(numeric.macros).map(item=>item.def),['1.234\\times10^{-5}','6.1\\times10^{12}']);
  const projected=numeric.project(source);
  assert.equal(numeric.restore(projected+'x'),source+'x');
  const quantity=staticMacroCommands('\\usepackage{siunitx}').get('qty');
  const input='\\qty[per-mode=symbol] {2} {\\metre\\per\\second}';
  const call=commandArguments(input,quantity);
  const values=call.slots.map(slot=>({...slot,value:slot.value==='2'?'3':slot.value}));
  assert.equal(editCommandArguments(input,quantity,call,values),input.replace('{2}','{3}'));
  assert.equal(staticMacroCommands('\\usepackage{siunitx,physics}').has('qty'),false);
});

for(const engine of ['xelatex','lualatex']){
  test(engine+' keeps frames, multiline cells and named colors on the edit surface',()=>{
    const preamble='\\documentclass{article}\n\\usepackage{xcolor,tcolorbox,mdframed,makecell,longtable,multicol}\n'+
      '\\definecolor{accent}{RGB}{43,84,51}\n\\begin{document}\n';
    const definitions=loadEnvironmentDefinitions(preamble,{engine});
    const options={engine,environmentDefinitions:definitions,colors:colorContext(preamble,definitions.packages)};
    const [table]=importBlocks('\\begin{tabular}{ll}\n\\makecell{Above\\\\Below} & Next\\\\\n\\end{tabular}',options);
    assert.equal(table.type,'table');
    const [long]=importBlocks('\\begin{longtable}{l}\nHead\\\\\\endhead\nCell\\\\\n\\end{longtable}',options);
    assert.equal(long.type,'table');
    const boxes=['\\begin{tcolorbox}[title=Note,colback=accent!15]\nText.\n\\end{tcolorbox}',
      '\\begin{mdframed}[linewidth=1pt]\nText.\n\\end{mdframed}'];
    for(const source of boxes){
      const [box]=importBlocks(source,options);
      assert.equal(box.type,'blockquote');
      assert.ok(box.attrs.environmentFrame);
      box.content[0].content[0].text='Edited.';
      assert.equal(serialize(box).trimEnd(),source.replace('Text.','Edited.'));
    }
    const [paragraph]=importBlocks('Text \\textcolor{accent}{green}.',options);
    assert.equal(paragraph.content[1].marks.find(mark=>mark.type==='latexStyle').attrs.stack[0].color,'#2b5433');
    const columns='\\begin{multicols}{2}\nLeft words. \\columnbreak More words.\n\\end{multicols}';
    const [node]=importBlocks(columns,options);
    assert.equal(node.type,'multiColumn');
    assert.equal(node.content[0].content.some(child=>child.type==='rawInline'),true);
    assert.equal(serialize(node).trimEnd(),columns);
  });
}

test('diagram and algorithm fields patch only the selected TeX argument',()=>{
  const find=id=>configurationModules.find(item=>item.id===id);
  const check=(id,source,command,old,next)=>{
    const module=find(id);
    const record=moduleDeclarations(source,module).find(item=>item.command===command);
    assert.ok(record);
    const index=record.fields.findIndex(field=>field.value===old);
    assert.ok(index>=0,record.fields.map(field=>field.value).join(' | '));
    const patch=declarationEdit(source,module,{record,command,values:record.fields.map((field,i)=>i===index?next:field.value)});
    assert.equal(source.slice(0,patch.from)+patch.insert+source.slice(patch.to),source.replace(old,next));
  };
  check('diagram-manager','\\begin{axis}[width=5cm]\r\n\\addplot coordinates {(0,0) (1,1)};\r\n\\end{axis}',
    'axis','(0,0) (1,1)','(0,0) (1,2)');
  check('diagram-manager','\\begin{tikzcd}\r\n A \\arrow[r,"f"] & B\r\n\\end{tikzcd}','tikzcd','B','C');
  check('diagram-manager','Text \\chemfig{H-O-H} here.','chemfig','O','S');
  check('algorithm-manager','\\begin{algorithmic}[1]\r\n\\State $y\\gets x$\r\n\\If{$y>0$}\r\n\\State return $y$\r\n\\EndIf\r\n\\end{algorithmic}',
    'algorithmic','$y>0$','$y>1$');
  check('algorithm-manager','\\begin{algorithm}[H]\r\n\\KwData{Value $x$}\r\nCopy value\\;\r\n\\caption{Copy}\r\n\\end{algorithm}',
    'algorithm','Copy value','Return value');
});

test('native snapshots include code, plots and external PDF resources while ignoring literal listings',()=>{
  const source='\\includegraphics[width=5cm]{pic}\n\\includepdf[pages=-]{paper}\n'+
    '\\inputminted[linenos,escapeinside={||}]{python}{examples/hello.py}\n'+
    '\\lstinputlisting{code.c}\n\\addplot+[blue] table[x=a,y=b]{data.csv};\n'+
    '\\begin{minted}{text}\n\\input{not-a-dependency}\n\\end{minted}\n';
  assert.deepEqual(projectDependencies(source),['pic','paper.pdf','examples/hello.py','code.c','data.csv']);
});

test('the listed common and specialized packages can be found in the package chooser', () => {
  const requested=Object.keys(commonPackageSpecimens);
  const known=new Set(packageCatalog.map(({name})=>name));
  assert.equal(known.size,packageCatalog.length);
  assert.deepEqual(requested.filter(name=>!known.has(name)),[]);
});

test('standalone native snapshots include literal SVG and cross-document reference attachments', async () => {
  const source=[
    '\\externaldocument[other-]{chapters/version.1}[https://example.invalid/reference.pdf]',
    '\\includesvg[width=.8\\linewidth]{images/diagram}',
    '\\includesvg{images/logo.svg}',
    '\\includeinkscape[width=2cm]{images/overlay.pdf_tex}',
    '% \\includesvg{unrelated}',
    '\\verb|\\externaldocument{unrelated}|',
  ].join('\n');
  const expected=['chapters/version.1.aux','images/diagram.svg','images/logo.svg','images/overlay.pdf_tex'];
  assert.deepEqual(projectDependencies(source),expected);
  const overlay='images/overlay.pdf_tex', image='images/overlay.pdf';
  const attachments=[...expected,image,'unrelated.svg','unrelated.aux'].map(path=>
    [path,new File([path===overlay?'\\includegraphics{'+image+'}':'asset'],path)]);
  for(const engine of ['xelatex','lualatex']){
    const snapshot=await nativeAttachedSnapshot(source,attachments,{engine});
    assert.deepEqual(snapshot.files.map(({path})=>path),[...expected,image].sort());
    assert.equal(snapshot.source,source);
  }
});

test('source export respects the dependencies already loaded by pgfplots and xurl', () => {
  for(const [pkg,body] of [
    ['pgfplots','\\begin{tikzpicture}\\begin{axis}\\addplot coordinates{(0,0)(1,1)};\\end{axis}\\end{tikzpicture}'],
    ['xurl','\\url{https://example.invalid/long-address}'],
  ]){
    const authoredBody=body+'\r\n';
    const source=['\\documentclass{article}', '\\usepackage{'+pkg+'} % authored',
      '\\begin{document}',body,'\\end{document}',''].join('\r\n');
    assert.equal(exportDocument(parseDocument(source),authoredBody),source);
  }
  const preamble='\\usepackage{xurl}';
  const link='\\href{https://example.invalid/}{Link}';
  assert.ok(resolvePackages(preamble,link).some(({name})=>name==='hyperref'));
});

test('the common and specialized package samples retain their authored declarations and body', () => {
  for(const [name,{before,opt,setup,body}] of Object.entries(commonPackageSpecimens)){
    const declaration='\\usepackage'+(opt?'['+opt+']':'')+'{'+name+'}';
    for(const eol of ['\n','\r\n']){
      const authoredBody=body.replace(/\n/g,eol)+eol;
      const start=['\\documentclass{article}',before,declaration+' % declared by the author',
        setup,'\\begin{document}'].filter(Boolean).join(eol)+eol;
      const source=start+authoredBody+'\\end{document}'+eol;
      assert.equal(exportDocument(parseDocument(source),authoredBody),source,name);
    }
  }
});

test('standalone native compilation stages selected SVG exports and frozen minted inputs', async () => {
  const source=String.raw`\documentclass{article}
\PassOptionsToPackage{cachedir={cache/code}}{minted}
\usepackage[frozencache]{minted}
\usepackage{svg}
\begin{document}
\includesvg[inkscape=false,inkscapelatex=false]{figures/chart}
\includesvg[inkscape=false,inkscapepath={prepared/}]{figures/logo}
\end{document}`;
  const expected=['cache/code/default.style.minted','cache/code/sample.highlight.minted',
    'cache/code/sample.index.minted','figures/chart.svg','figures/logo.svg',
    'prepared/logo_svg-tex.pdf','prepared/logo_svg-tex.pdf_tex','svg-inkscape/chart_svg-raw.pdf'];
  const unrelated=['cache/code/sample.data.minted','alternate/sample.highlight.minted',
    'unrelated/chart_svg-raw.pdf','svg-inkscape/other_svg-raw.pdf'];
  const files=[...expected,...unrelated].map(path=>[path,new File(['sample'],path)]);
  const snapshot=await nativeAttachedSnapshot(source,files,{engine:'lualatex'});
  assert.equal(snapshot.source,source);
  assert.deepEqual(snapshot.files.map(file=>file.path),expected);
  for(const disallowed of [source.replace('frozencache','frozencache=false'),
    source.replace('cache/code','../cache/code')]){
    const alternative=await nativeAttachedSnapshot(disallowed,files,{engine:'lualatex'});
    assert.deepEqual(alternative.files.map(file=>file.path),expected.filter(path=>!path.startsWith('cache/')));
  }
});

test('selected macro package resources follow SVG settings and the external aux base', async () => {
  const source=[
    '\\documentclass{article}',
    '\\usepackage[inkscapepath={prepared/}]{svg}',
    '\\usepackage{xr,fancyvrb}',
    '\\svgpath{{vector/}}',
    '\\graphicspath{{fallback/}}',
    '\\externaldocument[ref-]{book/source}',
    '\\begin{document}',
    '\\includesvg[inkscape=false]{head}',
    '\\svgsetup{inkscapepath=svgsubdir}',
    '\\includesvg[inkscape=false]{tail}',
    '\\includeinkscape{prepared/separate.pdf_tex}',
    '\\VerbatimInput[numbers=left]{notes/source.tex}',
    '\\BVerbatimInput{notes/box.txt}',
    '\\LVerbatimInput{notes/left.txt}',
    '% \\VerbatimInput{notes/hidden.txt}',
    '\\end{document}',
  ].join('\r\n');
  const inputs=new Map([
    ['vector/head.svg','selected SVG'],
    ['prepared/head_svg-tex.pdf','prepared PDF'],
    ['prepared/head_svg-tex.pdf_tex','\\includegraphics{head_svg-tex.pdf}'],
    ['fallback/tail.svg','fallback SVG'],
    ['fallback/svg-inkscape/tail_svg-tex.pdf','prepared PDF'],
    ['fallback/svg-inkscape/tail_svg-tex.pdf_tex','\\includegraphics{tail_svg-tex.pdf}'],
    ['prepared/separate.pdf_tex','\\includegraphics{separate.pdf}'],
    ['prepared/separate.pdf','overlay PDF'],
    ['book/source.aux','\\@input{parts/chapter.aux}\n% \\@input{hidden.aux}\n\\@input{../../outside.aux}'],
    ['book/parts/chapter.aux','\\@input{shared.aux}\n\\@input{parts/chapter.aux}'],
    ['book/shared.aux','\\newlabel{sample}{{7}{1}}'],
    ['notes/source.tex','\\input{ignored}'],
    ['notes/box.txt','external listing'],
    ['notes/left.txt','external listing'],
  ]);
  const unrelated=['fallback/head.svg','vector/svg-inkscape/head_svg-tex.pdf','outside.aux',
    'book/hidden.aux','book/parts/shared.aux','notes/hidden.txt','prepared/tail_svg-tex.pdf','ignored.tex'];
  const attachments=[...inputs,...unrelated.map(path=>[path,'unused'])].map(([path,bytes])=>[path,new File([bytes],path)]);
  for(const engine of ['xelatex','lualatex']){
    const snapshot=await nativeAttachedSnapshot(source,attachments,{engine});
    assert.equal(snapshot.source,source);
    assert.deepEqual(snapshot.files.map(({path})=>path).sort(),[...inputs.keys()].sort());
    for(const {path,bytes} of snapshot.files)assert.equal(new TextDecoder().decode(Uint8Array.from(bytes)),inputs.get(path));
  }
});

test('literal PDF merges, data files, tcolorbox listings and engine font files use attached inputs', async () => {
  const source=[
    '\\documentclass{article}',
    '\\usepackage{pdfpages,pgfplotstable,tcolorbox,fontspec,unicode-math,iftex}',
    '\\ifLuaTeX',
    '\\setmainfont[Path=fonts/,Extension=.otf,BoldFont=*-Bold]{Body}',
    '\\else',
    '\\setmainfont[Path={fonts/}]{XeBody.otf}',
    '\\fi',
    '\\setmathfont[Path={fonts/}]{Formula.otf}',
    '\\begin{document}',
    '\\includepdfmerge{papers/one,{1-2,last},papers/two.pdf,{}}',
    '\\pgfplotstabletypeset{data/points.csv}',
    '\\tcbinputlisting{listing only,listing file={listings/example.tex}}',
    '\\end{document}',
  ].join('\n');
  const references=['papers/one.pdf','papers/two.pdf','data/points.csv','listings/example.tex'];
  assert.deepEqual(projectDependencies(source),references);
  const inputs=[...references,'fonts/Body.otf','fonts/Body-Bold.otf','fonts/XeBody.otf','fonts/Formula.otf',
    'fonts/Unused.otf','unreferenced.tex'];
  const attachments=inputs.map(path=>[path,new File([path.startsWith('listings/')?'\\input{unreferenced}':path],path)]);
  for(const [engine,fonts] of [
    ['lualatex',['fonts/Body.otf','fonts/Body-Bold.otf']],
    ['xelatex',['fonts/XeBody.otf']],
  ]){
    const snapshot=await nativeAttachedSnapshot(source,attachments,{engine});
    assert.equal(snapshot.source,source);
    assert.deepEqual(snapshot.files.map(({path})=>path).sort(),[...references,...fonts,'fonts/Formula.otf'].sort());
  }
});
