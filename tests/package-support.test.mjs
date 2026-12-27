import {test} from 'node:test';
import assert from 'node:assert/strict';
import {codeListing,serializeListing} from '../apps/web/latex/code-listing.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument,resolvePackages} from '../apps/web/latex/packages.mjs';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {extensionCatalog} from '../apps/web/latex/package-extension.mjs';
import {configurationModules,declarationEdit,moduleDeclarations,packageCatalog} from '../apps/web/latex/document-modules.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {horizontalRule} from '../apps/web/latex/tables.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {documentModule} from '../apps/web/latex/module-document.mjs';
import {packageLibraries,packageSettings,projectPackageOptions,setupTargets} from '../apps/web/latex/package-settings.mjs';
import {packageEnvironmentSignatures,packageSignatures,physicsMathMacros,packageCommandLabel,scientificFormulaProjection} from '../apps/web/latex/package-commands.mjs';
import {projectDependencies} from '../apps/web/src/editor/project-zip.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {commonPackageSpecimens} from './fixtures/common-package-specimens.mjs';

test('inline algorithm closes leave the next paragraph outside the opaque block',()=>{
  for(const name of ['algorithmicx','algpseudocode','algorithm2e','algorithm']){
    const {setup,body}=commonPackageSpecimens[name];
    for(const eol of ['\n','\r\n']){
      const source=['\\documentclass{article}','\\usepackage{'+name+'}',setup??'','\\begin{document}',
        body,'','After.','\\end{document}'].join(eol);
      assert.deepEqual(parseDocument(source).blocks,[body,eol+eol,'After.'+eol],name);
    }
  }
  const nested=[
    '\\begin{algorithm*}\\begin{algorithmic}',
    '\\State \\verb|\\end{algorithmic}| % \\end{algorithm*}',
    '\\State {\\end{algorithm*}}',
    '', '\\State $x$\\end{algorithmic}\\end{algorithm*}',
  ].join('\n');
  const source='\\documentclass{article}\n\\usepackage{algorithm,algpseudocode}\n\\begin{document}\n'+nested+'\n\nNext.\n\\end{document}';
  assert.deepEqual(parseDocument(source).blocks,[nested,'\n\n','Next.\n']);
});

test('missing project providers keep the P899 and P980 audit inputs opaque without claiming their commands',()=>{
  for(const engine of ['xelatex','lualatex'])for(const eol of ['\n','\r\n']){
    for(const [name,body] of [
      ['ibltext',['\\begin{lecture}','Example % preserved','\\end{lecture}'].join(eol)],
      ['programsp','\\normalbaroutside P980 中文 English mixed 123'],
    ]){
      const preamble='\\usepackage{'+name+'}';
      const environmentDefinitions=loadEnvironmentDefinitions(preamble,{engine,readFile:()=>null});
      assert.deepEqual(environmentDefinitions.loadFailures.map(item=>item.candidates),[[name+'.sty']]);
      const [block]=importBlocks(body,{engine,environmentDefinitions});
      assert.equal(block.type,'raw');
      assert.equal(serialize(block),body);
      const text=[preamble,'\\begin{document}',body,'','After.','\\end{document}'].join(eol);
      assert.deepEqual(documentModule({read:()=>({text,engine})}).records('argument-manager'),[]);
    }
  }
});

test('project load flags require a static declaration and stay with the selected style',()=>{
  const style=['\\ProvidesPackage{localnotes}','\\DeclareOption{draft}{\\newcommand{\\flag}{}}',
    '\\iffalse\\DeclareOption{hidden}{}\\fi','% \\DeclareOption{comment}{}',
    '\\DeclareVoidOption{final}{}','\\DeclareOption*{}','\\ProcessOptions',
    '\\DeclareOption{late}{}'].join('\r\n');
  assert.deepEqual(projectPackageOptions('localnotes',style).choices.map(([key])=>key),['draft','final']);
  assert.deepEqual(projectPackageOptions('pbsifont',style).choices.map(([key])=>key),['draft','final']);
  const dated='\\ProvidesPackage{pbsifont}[2001/06/19 Set whether pbsi font is invoked (JH)]';
  assert.deepEqual(projectPackageOptions('pbsifont',dated).switches[0][1].map(([key])=>key),['yes','no']);
  assert.deepEqual(projectPackageOptions('pbsifont',dated.replace('2001','2012')).choices,[]);
  assert.deepEqual(projectPackageOptions('pbsifont','\\endinput\n'+dated).choices,[]);
});

test('project package signatures stay local and never target offsets in the main file',()=>{
  const style=['\\ProvidesPackage{localnotes}',
    '\\newcommand{\\mynorm}[1]{\\left|#1\\right|}',
    '\\NewDocumentCommand{\\aside}{O{Hint} m}{#1: #2}',
    '\\newenvironment{noteBox}[2][Note]{#1 #2}{}',
    '\\iffalse\\newcommand{\\hidden}[1]{#1}\\fi',
    '\\endinput','\\newcommand{\\ignored}[1]{#1}'].join('\n');
  const load='\\usepackage{localnotes}';
  const text=['\\documentclass{article}',load,'\\begin{document}',
    '\\begin{noteBox}[A]{Title}','Body $\\mynorm{x+y}$ and \\aside{result}.',
    '\\end{noteBox}','\\hidden{x}\\ignored{y}','\\end{document}'].join('\r\n');
  const id='argument-manager';
  const open=(text,source,engine)=>documentModule({read:()=>({
    text,engine,readFile:path=>path==='localnotes.sty'?source:null,
  })});
  for(const engine of ['xelatex','lualatex']){
    const session=open(text,style,engine);
    const records=session.records(id);
    assert.deepEqual(records.map(row=>row.source),['\\begin{noteBox}[A]{Title}','\\mynorm{x+y}','\\aside{result}']);
    for(const {definition} of records){
      assert.equal(definition.origin,'localnotes.sty');
      assert.equal(definition.from,undefined);
    }
    for(const [i,values,expected] of [
      [0,[null,'New title'],'\\begin{noteBox}{New title}'],
      [1,['z'],'\\mynorm{z}'],[2,['Proof','result'],'\\aside[Proof]{result}'],
    ]){
      const change=session.change(id,records[i],values);
      assert.equal(text.slice(0,change.from)+change.insert+text.slice(change.to),text.replace(records[i].source,expected));
    }
    for(const disabled of ['%'+load,'\\iffalse'+load+'\\fi','{'+load+'}'])
      assert.deepEqual(open(text.replace(load,disabled),style,engine).records(id),[]);
    assert.deepEqual(open(text,null,engine).records(id),[]);
    const duplicate='\\newenvironment{noteBox}[2][Note]{#1 #2}{}\n\\renewenvironment{noteBox}[2][Info]{#2}{}';
    assert.deepEqual(open(text,duplicate,engine).records(id),[]);
    const other='\\newcommand{\\mynorm}[2]{#1+#2}';
    assert.deepEqual(open(text,other,engine).records(id),[]);
    assert.equal(open(text,style,engine).records(id).length,3);
  }
});

test('project styles replace installed signatures even when they declare no commands',()=>{
  const text=[
    '\\documentclass{article}','\\usepackage{xstring,siunitx,tasks,subcaption,adjustbox}',
    '\\begin{document}','\\StrLen{Alpha}{Beta} \\StrLeft{Abc}{2} \\adjustbox{L}{R}',
    '\\qty{4}{m}', '\\begin{tasks}(2)\\task A\\end{tasks}',
    '\\begin{figure}\\subcaptionbox{Title}{Body}\\end{figure}', '\\end{document}',
  ].join('\r\n');
  for(const engine of ['xelatex','lualatex']){
    const open=style=>documentModule({read:()=>({text,engine,readFile:path=>
      path==='xstring.sty'?style:['tasks.sty','subcaption.sty','siunitx.sty'].includes(path)?'% local':null})});
    const session=open('\\newcommand{\\StrLen}[2]{#1 #2}');
    const id='argument-manager',records=session.records(id);
    assert.deepEqual(records.map(row=>row.source),['\\StrLen{Alpha}{Beta}','\\adjustbox{L}{R}']);
    assert.equal(session.change(id,records[0],['Alpha','Gamma']).insert,'\\StrLen{Alpha}{Gamma}');
    for(const panel of ['task-settings','figure-settings','scientific-manager'])assert.deepEqual(session.records(panel),[]);
    assert.deepEqual(open('% local').records(id).map(row=>row.source),['\\adjustbox{L}{R}']);
    assert.equal(open(null).records(id)[0].source,'\\StrLen{Alpha}');
  }
});

test('minted presentation respects general, language and local options in order',()=>{
  const preamble=['\\documentclass{article}','\\usepackage{minted2}',
    '\\setminted[python]{linenos,tabsize=4,firstnumber=5}',
    '\\setminted{tabsize=8,frame=single,firstnumber=2}',
    '\\setminted[java]{numbers=right}','\\iffalse\\setminted[python]{tabsize=2}\\fi'].join('\n');
  const source='\\begin{minted}[breaklines,stepnumber=2,firstnumber=7]{python}\ntext\n\\end{minted}';
  const environmentDefinitions=loadEnvironmentDefinitions(preamble);
  for(const engine of ['xelatex','lualatex']){
    const [node]=importBlocks(source,{engine,environmentDefinitions});
    assert.deepEqual(node.attrs.listingProfile.layout,{
      numbers:'left',tabsize:4,firstnumber:7,stepnumber:2,frame:'single',breaklines:true,
    });
    assert.equal(serialize(node).trimEnd(),source);
  }
});

test('inline listings keep delimiters, opaque code and a single editable source range',()=>{
  for(const [pkg,call] of [
    ['minted','\\mintinline[breaklines]{python}|100% \\input{secret}|'],
    ['minted2','\\mintinline{python}{100% \\input{secret}}'],
    ['minted','\\mint{python}!100% \\input{secret}!'],
    ['listings','\\lstinline[language=Python]|100% \\input{secret}|'],
  ]){
    const preamble='\\documentclass{article}\r\n\\usepackage{'+pkg+'}\r\n';
    const body='Left '+call+' right.';
    const text=preamble+'\\begin{document}\r\n'+body+'\r\n\\end{document}';
    const session=documentModule({read:()=>({text})});
    const id='listing-manager';
    const [entry]=session.records(id);
    assert.equal(entry.source,call);
    assert.equal(entry.fields.at(-1).value,'100% \\input{secret}');
    assert.equal(session.records('resource-manager').length,0);
    const values=entry.fields.map(field=>field.value);
    assert.equal(session.change(id,entry,values.with(-1,'x')).insert,call.replace('100% \\input{secret}','x'));
    for(const unsafe of [call.at(-1)+'X','a\nb'])assert.throws(()=>session.change(id,entry,values.with(-1,unsafe)),/group/);
    for(const engine of ['xelatex','lualatex']){
      const [paragraph]=importBlocks(body,{engine,environmentDefinitions:loadEnvironmentDefinitions(preamble),macroCommands:staticMacroCommands(preamble)});
      assert.equal(paragraph.content[1].attrs.label,'100% \\input{secret}');
      assert.equal(serialize(paragraph).trimEnd(),body);
    }
    const load='\\usepackage{'+pkg+'}';
    for(const replacement of ['', '{'+load+'}', '\\iffalse'+load+'\\fi']){
      const missing=text.replace(load,replacement);
      assert.equal(documentModule({read:()=>({text:missing})}).records(id).length,0);
    }
  }
});

test('minted keeps opaque code, options and CRLF; both profiles edit the body',()=>{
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
  for(const engine of ['xelatex','lualatex']){
    const [code]=importBlocks(source,{engine,environmentDefinitions:definitions});
    assert.equal(code.type,'codeBlock');
    assert.equal(code.attrs.listingProfile.provider.package,'minted');
    code.content[0].text='puts "new"';
    code.attrs.language='ruby';
    assert.equal(serialize(code).trimEnd(),source.replace('{python}','{ruby}').replace('print("{%}")','puts "new"'));
  }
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
  test(engine+' keeps optional rule widths out of styled cells and preserves trims',()=>{
    const preamble='\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n';
    const source=['\\begin{table}','\\small','\\begin{tabular}{ll}','\\toprule % upper','[2pt]',
      'A&B\\\\','\\midrule[.3em]','C&D\\\\','\\bottomrule[1pt]','\\end{tabular}','\\end{table}'].join('\n');
    const [table]=importBlocks(source,{engine,environmentDefinitions:loadEnvironmentDefinitions(preamble,{engine})});
    assert.equal(table.attrs.fontSize,'small');
    assert.equal(table.content[0].content[0].content[0].content[0].text,'A');
    assert.equal(table.content[1].content[0].content[0].content[0].text,'C');
    assert.equal(horizontalRule(table.content[1].attrs.rules).width,'.3em');
    assert.equal(horizontalRule(table.attrs.trailingRules).width,96/72.27+'px');
    assert.ok(serialize(table).includes('\\toprule % upper\n[2pt]'));
    const text=preamble+source.replace('\\midrule[.3em]','\\cmidrule(l{1pt}r){1-2}')+'\n\\end{document}';
    const session=documentModule({read:()=>({text})}),id='argument-manager';
    const [top,partial,bottom]=session.records(id);
    assert.equal(session.change(id,top,[null]).insert,'\\toprule % upper\n');
    assert.equal(session.change(id,partial,['.8pt','l{1pt}r','1-1']).insert,'\\cmidrule[.8pt](l{1pt}r){1-1}');
    assert.equal(session.change(id,bottom,['2pt']).insert,'\\bottomrule[2pt]');
    for(const following of ['A','[literal]']){
      const compact=text.replace(' % upper\n[2pt]\nA','[2pt]'+following);
      const edit=documentModule({read:()=>({text:compact})});
      const remove=()=>edit.change(id,edit.records(id)[0],[null]);
      if(following==='A')assert.equal(remove().insert,'\\toprule ');
      else assert.throws(remove,/group/);
    }
  });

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
  assert.equal(requested.length,192);
  assert.equal(known.size,292);
  assert.deepEqual(new Set([...requested,...extensionCatalog.map(item=>item.name)]),known);
});

test('Arguments edits paired sizes and custom slots in place, including absent and empty options',()=>{
  const text=['\\documentclass{article}','\\usepackage{mathtools,nicefrac}',
    '\\DeclarePairedDelimiter{\\norm}{\\lVert}{\\rVert}',
    '\\NewDocumentCommand{\\term}{s O{word} m}{#2: #3}',
    '\\begin{document}','% \\norm{hidden}','\\verb|\\norm{example}|',
    '$\\norm* % keep',' {a+\\norm[\\big]{b}}$ \\term[]{one} \\nicefrac{1}{2}',
    '\\begin{verbatim}','\\term{code}','\\end{verbatim}',
    '\\renewcommand{\\norm}[2]{#1#2}','\\norm{a}{b}','\\end{document}','\\term{ignored}'].join('\r\n');
  const session=documentModule({read:()=>({text})}),id='argument-manager';
  const [outer,inner,term,frac,...rest]=session.records(id);
  assert.equal(rest.length,0);
  assert.equal(session.change(id,outer,[null,'\\Big','x']).insert,'\\norm[\\Big] % keep\r\n {x}');
  assert.equal(session.change(id,inner,['',null,'z']).insert,'\\norm*{z}');
  assert.equal(session.change(id,term,['',null,'two']).insert,'\\term*{two}');
  assert.equal(session.change(id,term,[null,'','two']).insert,'\\term[]{two}');
  assert.equal(session.change(id,frac,[null,'3','4']).insert,'\\nicefrac{3}{4}');
  assert.throws(()=>session.change(id,inner,['','\\Big','z']),/arguments/);
  assert.throws(()=>session.change(id,outer,[null,null,'a}b']),/group/);
});

test('paired delimiters map X and XPP signatures and retain each argument and separator',()=>{
  const text=['\\documentclass{article}','\\usepackage{mathtools}',
    '\\DeclarePairedDelimiterX{\\inner}[2]{\\langle}{\\rangle}{#1,#2}',
    '\\DeclarePairedDelimiterXPP{\\expect}[2]{E}{[}{]}{}{#1\\delimsize\\vert #2}',
    '\\begin{document}','$\\inner*{x} % split','{y}+\\expect[\\big]{X}{Y}$','\\end{document}'].join('\r\n');
  const session=documentModule({read:()=>({text})});
  const [inner,expect]=session.records('argument-manager');
  assert.equal(session.change('argument-manager',inner,[null,null,'z','y']).insert,'\\inner{z} % split\r\n{y}');
  assert.equal(session.change('argument-manager',expect,['',null,'X','Y_2']).insert,'\\expect*{X}{Y_2}');
  const id='package-definitions';
  const [,definition]=session.records(id);
  const values=definition.fields.map(field=>field.value);
  assert.equal(session.change(id,definition,values).insert,definition.source);
  assert.throws(()=>session.change(id,definition,values.with(1,'3')),/arguments/);
  assert.throws(()=>session.change(id,definition,values.with(-1,'#1+#3')),/replacement/);
  const draft=session.change(id,null,values.with(0,'\\mean'),definition.command);
  assert.equal(draft.insert,definition.source.replace('\\expect','\\mean')+'\r\n');
});

test('extension libraries retain their declaration boundaries and never merge with defaults',()=>{
  for(const [pkg,{command,names}] of Object.entries(packageLibraries)){
    const text=['\\documentclass{article}','\\usepackage{'+pkg+'}',
      '\\'+command+'{'+names[0]+'} % preserve','\\'+command+'{'+names[1]+'}',
      '\\begin{document}','Body.','\\end{document}'].join('\r\n');
    const session=documentModule({read:()=>({text})}),id='package-libraries';
    const [first,second]=session.records(id);
    assert.equal(first.command,command);
    const edit=session.change(id,second,[names.slice(1).join(',')]);
    assert.equal(edit.insert,'\\'+command+'{'+names.slice(1).join(',')+'}');
    assert.equal(edit.from,second.from);
    assert.throws(()=>session.change(id,first,['open{']),/group/);
  }
});

test('ambiguous or redefined calls cannot change provider or appear twice in Objects',()=>{
  for(const [providers,command] of [['braket,physics','bra'],['units,siunitx','unit'],['unicode-math,mathrsfs','mathscr']])
    assert.equal(staticMacroCommands('\\usepackage{'+providers+'}').has(command),false);
  assert.equal(staticMacroCommands('\\usepackage[nowidering]{yhmath}').has('widering'),false);
  const text='\\documentclass{article}\n\\usepackage{units}\n\\begin{document}\n\\unit[4]{m}\n\\end{document}';
  const doc=documentModule({read:()=>({text})});
  assert.equal(doc.records('scientific-manager').length,0);
  assert.equal(doc.records('argument-manager')[0].fields[0].label[1],'Number');
});

test('standalone AMS components satisfy only the commands that they own',()=>{
  const missing=(providers,body)=>resolvePackages('\\usepackage{'+providers+'}',body).map(item=>item.name);
  for(const pkg of ['mathtools','physics','mhchem','unicode-math','extarrows','yhmath']){
    assert.deepEqual(missing(pkg,'$\\begin{matrix}x\\end{matrix}$'),[],pkg);
    assert.equal(staticMacroCommands('\\usepackage{'+pkg+'}').get('dfrac').package,'amsmath',pkg);
  }
  assert.deepEqual(missing('amstext','$\\text{ok}$'),[]);
  assert.deepEqual(missing('amsopn','$\\operatorname{foo}$'),[]);
  assert.deepEqual(missing('amstext,amsopn','$\\text{ok}\\operatorname{foo}$'),[]);
  assert.deepEqual(missing('amsopn','$\\text{ok}$'),['amsmath']);
  assert.deepEqual(missing('amstext','$\\text{ok}\\dfrac{1}{2}$'),['amsmath']);
  assert.deepEqual(missing('amstext,amsopn','\\begin{align}x&=y\\end{align}'),['amsmath']);
});

test('versioned loads keep their release suffix attached and avoid ambiguous unit commands',()=>{
  const load='\\usepackage[binary-units]{siunitx}[=v2]';
  const text='\\documentclass{article}\n'+load+'\n\\begin{document}\nBody.\n\\end{document}';
  const doc=documentModule({read:()=>({text})});
  const [record]=doc.records('package-manager');
  assert.equal(record.source,load);
  assert.equal(doc.change('package-manager',record,['locale=DE','siunitx']).insert,'\\usepackage[locale=DE]{siunitx}[=v2]');
  const removal=doc.change('package-manager',record,null);
  assert.equal(text.slice(removal.from,removal.to),load);
  assert.equal(staticMacroCommands(load).has('qty'),false);
  assert.equal(staticMacroCommands(load).has('SI'),true);
  assert.equal(staticMacroCommands('\\usepackage{siunitx,units}').has('unit'),false);
});

test('package setup edits preserve grouped loads, scoped targets, repeated declarations and CRLF',()=>{
  let text=['\\documentclass{article}','\\usepackage{enumitem,caption}',
    '% \\setlist{hidden}','\\setlist{nosep}','\\setlist[enumerate,2] % local',
    '  {label={a,b},leftmargin=*}','\\begin{document}','Body.','\\end{document}',''].join('\r\n');
  const before=text;
  const session=documentModule({read:()=>({text}),commit(context,{draft},wide){
    assert.equal(wide,false);
    text=draft;
    return true;
  }});
  const id='package-settings';
  const rows=session.records(id);
  assert.equal(rows.length,2);
  const change=session.change(id,rows[1],['enumerate,2','label={a,b},leftmargin=2em']);
  session.apply(change,session.change(id,null,['figure','font=small'],'captionsetup'));
  assert.equal(text,before.replace('leftmargin=*','leftmargin=2em').replace('\\begin','\\captionsetup[figure]{font=small}\r\n\\begin'));
  assert.throws(()=>session.change(id,rows[1],['','nosep']),/stale/);
  assert.throws(()=>session.change(id,null,['table','font={bf'],'captionsetup'),/group/);
});

test('setup profiles round-trip every offered option and literal slot without normalising the preamble',()=>{
  for(const [name,{command,choices}] of Object.entries(packageSettings)){
    const text='\\documentclass{article}\n\\usepackage{'+name+'}\n\\begin{document}\nBody.\n\\end{document}\n';
    const values=[choices.map(([key,,value])=>value===undefined?key:key+'='+value).join(',')];
    if(setupTargets[command])values.unshift(setupTargets[command][0]);
    const session=documentModule({read:()=>({text})});
    const change=session.change('package-settings',null,values,command);
    const [record]=moduleDeclarations(change.insert,configurationModules.find(m=>m.id==='package-settings'));
    assert.deepEqual(record.fields.map(field=>field.value),values,name);
  }
});

test('clauses respect their provider and environment, and ORCID link text may be empty',()=>{
  const text=['\\documentclass{article}','\\usepackage{contract,orcidlink}','\\begin{document}',
    '\\Clause[title=Outside]','\\begin{contract}','\\Clause[title={Alpha, Beta}]','\\end{contract}',
    '\\SubClause[title=Outside]','\\orcidlinkX{}{0000-0000-0000-0001}{}','\\end{document}'].join('\r\n');
  const session=documentModule({read:()=>({text})});
  const id='argument-manager';
  const entries=session.records(id);
  assert.deepEqual(entries.map(item=>item.source),['\\Clause[title={Alpha, Beta}]','\\orcidlinkX{}{0000-0000-0000-0001}{}']);
  assert.equal(session.change(id,entries[1],['','0000-0000-0000-0002','']).insert,'\\orcidlinkX{}{0000-0000-0000-0002}{}');
  for(const preamble of ['','\\usepackage{contract}\n\\newenvironment{contract}{}{}']){
    const local=text.replace('\\usepackage{contract,orcidlink}',preamble);
    assert.equal(documentModule({read:()=>({text:local})}).records(id).length,0);
  }
});

test('example source belongs to the code editor only when fancyvrb-ex supplies it',()=>{
  const records=provider=>{
    const text=['\\documentclass{article}',provider,'\\begin{document}','\\begin{Example}',
      '\\input{example-only}','\\end{Example}','\\input{outside}','\\end{document}'].join('\n');
    return documentModule({read:()=>({text})});
  };
  const session=records('\\usepackage{fancyvrb-ex}');
  assert.deepEqual(session.records('resource-manager').map(item=>item.source),['\\input{outside}']);
  assert.equal(session.records('listing-manager').length,1);
  assert.equal(records('\\usepackage{fancyvrb}').records('listing-manager').length,0);
});

test('package declarations retain external document prefix slots and theorem keys',()=>{
  const id='package-definitions';
  const text=['\\documentclass{article}','\\usepackage{xr,thmtools}',
    '\\externaldocument{notes} % keep','\\declaretheorem[name=Lemma]{lem}',
    '\\begin{document}','\\end{document}'].join('\r\n');
  const session=documentModule({read:()=>({text})});
  const [external,theorem]=session.records(id);
  assert.equal(session.change(id,external,['','nocite','notes','notes.pdf']).insert,
    '\\externaldocument[][nocite]{notes}[notes.pdf]');
  assert.equal(session.change(id,null,['','nocite','notes',null],'externaldocument').insert,
    '\\externaldocument[][nocite]{notes}\r\n');
  assert.equal(session.change(id,theorem,['name=Lemma,numberwithin=section','lem']).insert,
    '\\declaretheorem[name=Lemma,numberwithin=section]{lem}');
});

test('package environment edits address only the opening argument range',()=>{
  const id='argument-manager';
  for(const [name,definitions] of Object.entries(packageEnvironmentSignatures)){
    for(const [env,[signature,...labels]] of Object.entries(definitions)){
      const opening='\\begin{'+env+'}';
      const args=signature.split(' ').map(slot=>slot==='o'?' [opt]':' {{value}}').join('');
      for(const engine of ['xelatex','lualatex']){
        const text=['\\documentclass{article}','\\usepackage{'+name+'}','\\begin{document}',
          opening+'% before args',args,'Body {keep} % untouched','\\end{'+env+'}','\\end{document}',''].join('\r\n');
        const session=documentModule({read:()=>({text,engine})});
        const record=session.records(id).find(entry=>entry.command===env);
        assert.equal(record?.source,opening+'% before args\r\n'+args,name+' '+env);
        assert.equal(record.fields.length,labels.length);
        const change=session.change(id,record,record.fields.map((field,i)=>i?field.value:'changed'));
        const expected=text.replace(signature[0]==='o'?'[opt]':'{{value}}',signature[0]==='o'?'[changed]':'{changed}');
        assert.equal(text.slice(0,change.from)+change.insert+text.slice(change.to),expected);
      }
    }
  }
});

test('unknown, inactive, shadowed and incomplete environment calls never borrow a signature',()=>{
  const call='\\begin{wrapfigure}{r}{30mm}\nText\n\\end{wrapfigure}';
  const load='\\usepackage{wrapfig}';
  const records=(preamble,body=call)=>documentModule({read:()=>({
    text:['\\documentclass{article}',preamble,'\\begin{document}',body,'\\end{document}'].join('\n'),
  })}).records('argument-manager');
  for(const preamble of ['', '%'+load,'\\iffalse'+load+'\\fi','{'+load+'}'])
    assert.deepEqual(records(preamble),[]);
  assert.deepEqual(records(load,call.split('\n')[0]),[]);
  assert.deepEqual(records(load,call.replace('{30mm}','')),[]);
  assert.deepEqual(records(load+'\\renewenvironment{wrapfigure}{x}{}'),[]);
  assert.deepEqual(records('\\usepackage{algorithm,algorithm2e}','\\begin{algorithm}[h]x\\end{algorithm}'),[]);
  assert.deepEqual(records(load,'\\begin{verbatim}\n'+call+'\n\\end{verbatim}'),[]);
});

test('measured boxes, single-token delimiters and ordinal suffixes preserve TeX intent',()=>{
  const definitions=staticMacroCommands('\\usepackage{bigdelim,makebox,nth}');
  const box=definitions.get('makebox');
  const source='\\makebox*{Width}[l]{Text}';
  const call=commandArguments(source,box);
  assert.equal(commandArguments('\\makebox{not starred}{next}',box),null);
  assert.equal(editCommandArguments(source,box,call,call.slots.with(0,{present:false})),null);
  const rule=definitions.get('ldelim');
  const unbraced='\\ldelim\\{{2}{*}[Item]';
  const slots=commandArguments(unbraced,rule);
  assert.equal(slots.slots[0].value,'\\{');
  assert.equal(editCommandArguments(unbraced,rule,slots,slots.slots.with(1,{present:true,value:'3'})),unbraced.replace('2','3'));
  for(const [opts,n,want] of [['','11','11th'],['','123','123rd'],['','-1','−1th'],
    ['negative','-2','−2nd'],['super','21','21ˢᵗ'],['super','112','112ᵗʰ']]){
    const def=staticMacroCommands('\\usepackage['+opts+']{nth}').get('nth');
    assert.equal(packageCommandLabel(def,commandArguments('\\nth{'+n+'}',def)),want);
  }
});

test('every registered package call retains all literal arguments and their source spelling',()=>{
  for(const [name,commands] of Object.entries(packageSignatures)){
    const load=name==='ifsym'?'\\usepackage[misc]{ifsym}':name==='babel'?'\\usepackage[english]{babel}':name==='polyglossia'?
      '\\usepackage{polyglossia}\\setdefaultlanguage{english}':'\\usepackage{'+name+'}';
    const definitions=staticMacroCommands(load);
    for(const [key,[signature,...labels]] of Object.entries(commands)){
      const definition=definitions.get(key);
      const source='\\'+key+signature.split(' ').map(slot=>slot==='s'?'*':slot.startsWith('t')?slot.slice(1):slot==='o'?' [opt]':
        slot.startsWith('d')?slot[1]+'{value}'+slot[2]:' {{value}}').join('');
      const call=commandArguments(source,definition);
      assert.equal(call?.slots.length,labels.length,source);
      assert.equal(editCommandArguments(source,definition,call,call.slots),source);
      const body=name==='contract'?'\\begin{contract}'+source+'\\end{contract}':source;
      const text='\\documentclass{article}\n'+load+'\n\\begin{document}\n'+body+'\n\\end{document}';
      const session=documentModule({read:()=>({text})});
      const id=['siunitx','mhchem'].includes(name)?'scientific-manager':'argument-manager';
      const [record]=session.records(id);
      assert.equal(record?.source,source,name+' '+key);
      const values=call.slots.map(slot=>slot.kind==='s'?slot.present?'':null:slot.value);
      values[values.length-1]='revised';
      const expected=source.replace(/\{\{value\}\}$/, '{revised}').replace(/\[opt\]$/, '[revised]')
        .replace(/([(|])\{value\}([)|])$/, '$1revised$2');
      assert.equal(session.change(id,record,values).insert,expected,key);
    }
  }
});

test('ordered derivatives restore their original prefixes without mixing arities or numeric aliases',()=>{
  const physics={declared:new Map()};
  const latex='\\dv [n]{x}+\\dv [n]{f}{x}+\\pdv[2]{f}{x}+\\num{2e4}';
  const view=scientificFormulaProjection(latex,{physics});
  assert.deepEqual(Object.values(view.macros).map(x=>x.args),[1,2,2,0]);
  const shown=view.project(latex);
  assert.equal(view.restore(shown),latex);
  assert.equal(view.restore(shown.replace('{f}','{u}')),latex.replace('{f}','{u}'));
  assert.equal(scientificFormulaProjection('\\num{1}+\\num{invalid}'),null);
  assert.equal(scientificFormulaProjection('\\num{1}+\\num[mode=text]{1}'),null);
  assert.equal(scientificFormulaProjection('\\pdv[2]{f}{x}',{physics:{declared:new Set(['pdv'])}}),null);
  assert.equal(scientificFormulaProjection('\\dv[3]{u}{x}+\\lineaeDerivativeA',{physics}),null);
});

test('Xe admits verified derivative calls without relaxing ambiguous scientific input',()=>{
  const engine='xelatex';
  const check=(preamble,latex,expected)=>{
    const environmentDefinitions=loadEnvironmentDefinitions(preamble,{engine});
    const source='Before $'+latex+'$ after.';
    const [paragraph]=importBlocks(source,{engine,environmentDefinitions});
    assert.equal(paragraph.content[1].type,expected,preamble+' '+latex);
    assert.equal(serialize(paragraph).trimEnd(),source);
  };
  const load='\\usepackage{physics}';
  for(const latex of ['\\pdv[2]{f}{x}','\\dv[12]{t}','\\pdv{f}{x}{y}','\\dv{y}{t}+\\fdv[n]{F}{v}'])
    check(load,latex,'math');
  for(const latex of ['\\pdv[2]{f}{x}+\\qty(1)','\\pdv[2]{f}{x}{y}','\\dv*{x}','\\pdv{f}{x}+\\pdv{f}{x}{y}'])
    check(load,latex,'rawInline');
  for(const preamble of ['\\usepackage{physics,siunitx}','\\usepackage{physics,mathabx}',
    '\\usepackage[unknown]{physics}',load+'\\renewcommand{\\pdv}[2]{#2}'])
    check(preamble,'\\pdv[2]{f}{x}','rawInline');
  check('\\usepackage{siunitx}','\\num{3}+\\num{bad}','rawInline');
});

test('physics formula previews distinguish mixed derivatives, differential fonts and local providers',()=>{
  const ordinary=physicsMathMacros('\\dv{y}{x}',new Map());
  assert.equal(ordinary.dv.def,'\\frac{\\mathrm{d} #1}{\\mathrm{d} #2}');
  const macros=physicsMathMacros('\\dv{y}{x}+\\pderivative{u}{x}{y}+\\fdv{F}{v}',new Map(),{italicdiff:true});
  assert.equal(macros.dv.def,'\\frac{d #1}{d #2}');
  assert.equal(macros.pderivative.args,3);
  assert.equal(macros.pderivative.def,'\\frac{\\partial^2 #1}{\\partial #2\\partial #3}');
  assert.equal(macros.fdv.def,'\\frac{\\delta #1}{\\delta #2}');
  assert.equal(physicsMathMacros('\\pdv{u}{x}+\\pdv{u}{x}{y}',new Map()).pdv,undefined);
  assert.equal(physicsMathMacros('\\dv{x}',new Set(['dv'])).dv,undefined);
});

test('physics signatures preserve optional braces, mixed partials, nested bars and ambiguous providers',()=>{
  const input=String.raw`$\pdv*{u}{x}{y}+\dv[2]{t}(f(t))+\qty|x+{a|b}|+\mqty[1&2\\3&4]+\ket{\phi}$`;
  const text='\\documentclass{article}\n\\usepackage{physics}\n\\begin{document}\n'+input+'\n\\end{document}';
  const session=documentModule({read:()=>({text})}),id='argument-manager';
  const [mixed,ordinary,bars,matrix,ket]=session.records(id);
  assert.equal(mixed.source,'\\pdv*{u}{x}{y}');
  assert.equal(session.change(id,mixed,[null,'2','u','x',null,null]).insert,'\\pdv[2]{u}{x}');
  assert.equal(session.change(id,ordinary,[null,'2','y','t',null]).insert,'\\dv[2]{y}{t}');
  assert.equal(bars.source,'\\qty|x+{a|b}|');
  assert.equal(session.change(id,bars,[null,null,'',null,null,null,'a+b',null]).insert,'\\qty\\bigg(a+b)');
  assert.throws(()=>session.change(id,bars,[null,null,null,null,null,null,null,'a|b']),/group/);
  assert.equal(matrix.source,'\\mqty[1&2\\\\3&4]');
  const qty=bars.definition;
  assert.equal(commandArguments('\\qty\\bigg(t)',qty).slots.findIndex(slot=>slot.present),2);
  assert.equal(commandArguments('\\qty\\bigger(t)',qty),null);
  assert.equal(ket.source,'\\ket{\\phi}');
  for(const providers of ['physics,siunitx','siunitx,physics']){
    const doc=documentModule({read:()=>({text:text.replace('{physics}','{'+providers+'}')})});
    assert.ok(!doc.records(id).some(record=>record.command==='qty'));
    assert.ok(!doc.records('scientific-manager').some(record=>record.command==='qty'));
  }
  const custom='\\usepackage{physics,xparse}\n\\NewDocumentCommand{\\custom}{g G{D} d||}{#1#2#3}';
  const def=staticMacroCommands(custom).get('custom');
  const call=commandArguments('\\custom{}{B}|C|',def);
  assert.deepEqual(call.slots.map(slot=>slot.value),['','B','C']);
  assert.equal(call.slots[1].defaultValue,'D');
  assert.equal(editCommandArguments('\\custom{}{B}|C|',def,call,call.slots),'\\custom{}{B}|C|');
});

test('SI preunits and products keep distinct slots and an ambiguous qty is never exposed as a unit',()=>{
  const commands=staticMacroCommands('\\usepackage{siunitx}');
  for(const [key,input,expected] of [
    ['SI','\\SI{5}[USD]{\\metre}',null],
    ['numproduct','\\numproduct{2x3x4}','2 × 3 × 4'],
    ['ang','\\ang{22;30;15}','22°30′15″'],
    ['unit','\\unit{\\per\\second\\metre}','s⁻¹·m'],
    ['unit','\\unit{\\per\\square\\metre\\per\\second}','m⁻²·s⁻¹'],
    ['unit','\\unit{\\kHz}','kHz'],
    ['unit','\\unit{\\um}','μm'],
    ['unit','\\unit{\\kohm}','kΩ'],
    ['unit','\\unit{\\per\\square}',null],
  ]){
    const definition=commands.get(key);
    assert.equal(packageCommandLabel(definition,commandArguments(input,definition)),expected);
  }
  const source='\\documentclass{article}\n\\usepackage{physics,siunitx}\n\\begin{document}\n\\qty{a}{b} \\SI{5}[USD]{\\metre}\n\\end{document}';
  const guarded=source.replace('\\begin{document}','\\iftrue\\sisetup{locale=DE}\\fi\n\\begin{document}');
  const doc=documentModule({read:()=>({text:guarded})});
  assert.deepEqual(doc.records('package-settings'),[]);
  const records=doc.records('scientific-manager');
  assert.deepEqual(records.map(record=>record.command),['SI']);
  assert.equal(records[0].fields[2].value,'USD');
  assert.equal(doc.change('scientific-manager',records[0],['','6','USD','\\metre']).insert,'\\SI{6}[USD]{\\metre}');
});

test('opaque fallback alone does not give a listing editor ownership of an environment',()=>{
  for(const preamble of ['','\\usepackage{fancyvrb}\n\\renewenvironment{SaveVerbatim}{}{}']){
    const text=['\\documentclass{article}',preamble,'\\begin{document}',
      '\\begin{SaveVerbatim}{id}','Example','\\end{SaveVerbatim}','\\end{document}'].join('\n');
    assert.equal(documentModule({read:()=>({text})}).records('listing-manager').length,0);
  }
});

test('code module preserves literal syntax, empty blocks and header trivia across all listing providers',()=>{
  for(const env of ['minted','verbatim','verbatim*','Verbatim','Verbatim*','LVerbatim','BVerbatim','lstlisting','SaveVerbatim','VerbatimOut',
    'Example','CenterExample','SideBySideExample','PCenterExample','PSideBySideExample']){
    for(const eol of ['\r\n','\n']){
      const header=env==='minted'?'[linenos,escapeinside=||]{python}':
        env==='VerbatimOut'?'{example.txt}':env==='SaveVerbatim'?'{sample}':'';
      const begin='\\begin{'+env+'}'+header;
      const end='\\end{'+env+'}';
      const body='[first line]'+eol+'%\\input{not-a-file} {';
      const text=['\\documentclass{article}','\\usepackage{listings,minted,fancyvrb,fancyvrb-ex}',
        '\\begin{document}',begin,body,end,begin,end,'Tail.','\\end{document}'].join(eol);
      const session=documentModule({read:()=>({text})});
      const id='listing-manager';
      const records=session.records(id);
      assert.equal(records.length,2,env);
      assert.equal(session.records('resource-manager').length,0);
      for(const [index,item] of records.entries()){
        const values=item.fields.map(field=>field.value);
        assert.equal(values.at(-1),index?'':body);
        if(env==='VerbatimOut'||env==='SaveVerbatim')
          assert.throws(()=>session.change(id,item,values.with(1,'renamed')),/command/);
        assert.equal(session.change(id,item,values).insert,item.source);
        values[values.length-1]='next'+eol+'% literal';
        assert.equal(session.change(id,item,values).insert,[begin,values.at(-1),end].join(eol));
        values[values.length-1]=end+eol+'\\input{escape}';
        assert.throws(()=>session.change(id,item,values),/group/);
      }
    }
  }
});

test('resource declarations edit only the link and retain all options and literal code',()=>{
  const text=['\\documentclass{article}', '\\begin{document}',
    '\\includesvg[width={3cm}]{plots/path}', '\\includeinkscape{plots/path.pdf_tex}',
    '\\VerbatimInput[numbers=left]{samples/path}', '\\subfile{chapters/path}',
    '\\subfileinclude{chapters/path}', '\\loadglsentries[main]{terms/path}',
    '\\begin{verbatim}', '\\includesvg{ignored}', '\\end{verbatim}', '\\end{document}'].join('\r\n');
  const session=documentModule({read:()=>({text})});
  const records=session.records('resource-manager');
  assert.equal(records.length,6);
  for(const record of records){
    const values=record.fields.map(field=>field.value);
    values[values.length-1]=values.at(-1).replace('path','new');
    assert.equal(session.change('resource-manager',record,values).insert,record.source.replace('path','new'));
  }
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

test('reference package fields replace only the selected argument in a preamble',()=>{
  for(const [name,command,slot,value,expected] of [
    ['index','newindex',4,'Names','\\newindex{people}{pdx}{pnd}{Names}'],
    ['europasscv-bibliography','ecvbibhighlight',0,'Chan','\\ecvbibhighlight{Chan}{Jane}{J.}'],
    ['jurabib','jurabibsetup',0,'titleformat=commasep','\\jurabibsetup{titleformat=commasep}'],
    ['biblatex-chicago','ExecuteBibliographyOptions',1,'url=false','\\ExecuteBibliographyOptions{url=false}'],
  ]){
    const {documentClass='article',before,opt,setup,body}=commonPackageSpecimens[name];
    const text=['\\documentclass{'+documentClass+'}',before,
      '\\usepackage'+(opt?'['+opt+']':'')+'{'+name+'}',setup+' % keep',
      '\\begin{document}',body,'\\end{document}',''].filter(line=>line!==undefined).join('\r\n');
    const session=documentModule({read:()=>({text})});
    const id=packageSettings[name]?'package-settings':'package-definitions';
    const record=session.records(id).find(record=>record.command===command);
    const values=record.fields.map(item=>item.missing?null:item.value);
    const {from,to,insert}=session.change(id,record,values.with(slot,value));
    assert.equal(text.slice(0,from)+insert+text.slice(to),text.replace(setup,expected));
  }
});

test('the common and specialized package samples retain their authored declarations and body', () => {
  for(const [name,{documentClass='article',before,opt,setup,body}] of Object.entries(commonPackageSpecimens)){
    const declaration='\\usepackage'+(opt?'['+opt+']':'')+'{'+name+'}';
    for(const eol of ['\n','\r\n']){
      const authoredBody=body.replace(/\n/g,eol)+eol;
      const start=['\\documentclass{'+documentClass+'}',before,declaration+' % declared by the author',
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
