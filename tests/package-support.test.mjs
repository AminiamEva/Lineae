import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeListing,serializeListing} from '../apps/web/latex/code-listing.mjs';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {configurationModules,declarationEdit,moduleDeclarations} from '../apps/web/latex/document-modules.mjs';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {scientificFormulaProjection} from '../apps/web/latex/package-commands.mjs';
import {projectDependencies} from '../apps/web/src/editor/project-zip.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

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
