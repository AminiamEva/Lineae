import {colorContext} from '../apps/web/latex/colors.mjs';
import {boxExamples,physicsExamples,proseExamples,structureExamples} from './fixtures/package-views.mjs';
import {packagePreview,packageContent} from '../apps/web/latex/package-preview.mjs';
import {hangingIndent,projectTextPreview,rowCountFile} from '../apps/web/latex/package-literals.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {importEditorBlocks,sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {documentModule} from '../apps/web/latex/module-document.mjs';
import {packageCommandLabel,scientificFormulaProjection} from '../apps/web/latex/package-commands.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {moduleDeclarations,declarationEdit,configurationModules,packageCatalog} from '../apps/web/latex/document-modules.mjs';
import {loadEnvironmentDefinitions,staticArgumentEnvironment,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {extensionCatalog,extensionCommands,extensionEnvironments,extensionPresets} from '../apps/web/latex/package-extension.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {projectDependencies} from '../apps/web/src/project/resource-references.mjs';
import {challenges} from './fixtures/package-challenges.mjs';
import {specimens,attachments,documentFor} from './fixtures/package-extension.mjs';

test('only literal single-line exceptions map to a paragraph hanging indent',()=>{
  assert.equal(hangingIndent('\\hangpara{2em}{1}'),'2em');
  assert.equal(hangingIndent('\\hangpara{3bp}{1}'),'3pt');
  for(const args of ['{3em}{2}','{-2em}{1}','{2em}{-1}','{\\parindent}{1}',
    '{1em;display:none}{1}','{3em}{1}extra','{201pt}{1}'])
    assert.ok(!hangingIndent('\\hangpara'+args),args);
});

const previewKinds={
  mathtools:'pair',empheq:'equation',geometry:'geometry',fontspec:'font',graphicx:'rotate',
  float:'figure',subcaption:'figure',wrapfig:'wrap',svg:'svg',adjustbox:'scale',
  makecell:'cell',xltabular:'table',tikz:'node','tikz-cd':'diagram',chemfig:'molecule',
  tcolorbox:'blockquote',mdframed:'frame',pdfpages:'pdfpages',
};
for(const engine of ['xelatex','lualatex'])test(engine+' · package views retain their source owners',()=>{
  for(const [name,kind] of Object.entries(previewKinds)){
    const sample=challenges.find(s=>s.name===name);
    for(const eol of ['\n','\r\n']){
      const source=documentFor(sample).source.replaceAll('\n',eol);
      const {start,blocks}=parseDocument(source);
      const env=loadEnvironmentDefinitions(start,{engine});
      const options={engine,environmentDefinitions:env,macroCommands:staticMacroCommands(start,env)};
      const doc={type:'doc',content:blocks.flatMap(raw=>importEditorBlocks(raw,options))};
      const owner=doc.content[1];
      if(kind==='blockquote'){
        assert.equal(owner.type,kind);
        assert.equal(owner.attrs.boxLowerIndex,1);
        assert.equal(owner.content[1].content[0].text,'Lower');
      }else{
        assert.equal(owner.type,'raw',name);
        assert.equal(owner.attrs.packagePreview?.kind,kind,name);
        const tail=name==='geometry'?' Normal':name==='wrapfig'?'Text':'';
        assert.equal(owner.attrs.source+tail,sample.body);
        if(tail)assert.equal(doc.content[2].content[0].text,tail.trim());
      }
      const after=structuredClone(doc);
      const target=kind==='blockquote'?after.content[1].content[1]:after.content[2];
      const original=target.content[0].text;
      target.content[0].text+=' edited';
      const changes=richSourceChanges(sourceProjection(source,doc,options),after,{editProse:true});
      assert.ok(changes,name);
      assert.equal(changes.reduceRight((s,{from,to,insert})=>s.slice(0,from)+insert+s.slice(to),source),
        source.replace(original,original+' edited'),name);
    }
  }
});

test('narrow subcaption text uses the document language without changing its source',()=>{
  const sample=challenges.find(s=>s.name==='subcaption');
  const body=sample.body.replace('Small','Revised');
  for(const [before,label] of [['','Re\u00advised'],['\\usepackage[none]{hyphenat}','Revised'],
    ['\\usepackage[francais]{babel}','Revised']]){
    const {start}=parseDocument(documentFor({...sample,before,body}).source);
    const engine='xelatex',env=loadEnvironmentDefinitions(start,{engine});
    const [node]=importEditorBlocks(body,{engine,environmentDefinitions:env,macroCommands:staticMacroCommands(start,env)});
    assert.equal(node.attrs.packagePreview.subcaption,label);
    assert.equal(node.attrs.source,body);
  }
});

test('ambiguous shapes and missing providers never acquire a package preview',()=>{
  const engine='xelatex';
  for(const [pkg,body,setup=''] of [
    ['','\\rotatebox{90}{Test}'],['graphicx','\\rotatebox{90}{A}More'],
    ['graphicx','\\rotatebox{90}{Test}','\\renewcommand{\\rotatebox}[2]{#1}'],
    ['geometry','\\newgeometry{left=5cm}Shift\\restoregeometry','\\def\\restoregeometry{Other}'],
    ['tikz','\\tikz \\node[draw]{\\unknown};'],['chemfig','\\chemfig{H-[:90]O-H}'],
    ['mathtools','\\DeclarePairedDelimiter{\\abs}{\\lvert}{\\rvert}$\\other*{x}$'],
    ['empheq','\\begin{empheq}{equation}a^^\\end{empheq}'],
    ['xltabular','\\begin{xltabular}{5cm}{X}a&b\\\\\\end{xltabular}'],
    ['pdfpages','\\includepdf[pages=1-2]{book.pdf}'],['pdfpages','\\includepdf{../book.pdf}'],
    ['svg','\\includesvg{https://example.org/figure}'],['svg','\\includesvg[width=5cm]{a}'],
    ['tikz-cd','\\begin{tikzcd}A\\arrow[d]&B\\end{tikzcd}'],
  ]){
    const start='\\documentclass{article}\n'+(pkg?'\\usepackage{'+pkg+'}\n':'')+setup+'\n\\begin{document}\n';
    const env=loadEnvironmentDefinitions(start,{engine});
    const options={engine,environmentDefinitions:env,macroCommands:staticMacroCommands(start,env)};
    assert.equal(importEditorBlocks(body,options).some(n=>n.attrs?.packagePreview),false,body);
  }
});

const manager=configurationModules.find(d=>d.id==='package-manager');
const names=items=>items.map(item=>item.name).sort();
test('each additional chooser entry has an editing surface and an authored example',()=>{
  assert.equal(new Set(names(specimens)).size,100);
  assert.deepEqual(names(specimens),names(extensionCatalog));
  assert.deepEqual(names(specimens),Object.keys({...extensionCommands,...extensionEnvironments,...extensionPresets}).sort());
  assert.equal(new Set(names(packageCatalog)).size,packageCatalog.length);
  for(const {name} of specimens)assert.ok(packageCatalog.some(p=>p.name===name));
});

test('package challenges cover the chooser and preserve the main file and chapter source',()=>{
  assert.equal(new Set(names(challenges)).size,180);
  for(const {name} of challenges)assert.ok(packageCatalog.some(entry=>entry.name===name),name);
  for(const sample of challenges){
    assert.ok(sample.limit&&sample.expected&&sample.body,sample.name);
    for(const project of [false,true]){
      const {source,content}=documentFor(sample,project);
      const doc=parseDocument(source);
      assert.equal(exportDocument(doc,doc.blocks.join('')),source,sample.name);
      if(project){
        const chapter=parseDocument(content,{fragment:true});
        assert.equal(chapter.start+chapter.blocks.join('')+chapter.end,content,sample.name);
      }
    }
  }
});

for(const sample of specimens)test(sample.name+' · module edits, single file and CRLF project',async()=>{
  const {name}=sample;
  for(const project of [false,true]){
    const {source,content}=documentFor(sample,project);
    const doc=parseDocument(source),body=doc.blocks.join('');
    assert.equal(exportDocument(doc,body),source);
    assert.equal(exportDocument(doc,body.replace('Lead text.','Revised.')),source.replace('Lead text.','Revised.'));
    const record=moduleDeclarations(doc.start,manager).find(r=>r.fields[1]?.value.split(',').includes(name));
    assert.ok(record&&!record.readOnly);
    const preset=extensionPresets[name]?.[0];
    const choice=preset?[preset[0],preset[2]].filter(Boolean).join('='):'unknown={a,b}';
    const edit=declarationEdit(doc.start,manager,{record,command:record.command,values:[choice,record.fields[1].value]});
    assert.equal(source.slice(0,edit.from)+edit.insert+source.slice(edit.to),
      source.replace(record.source,'\\'+record.command+'['+choice+']{'+record.fields[1].value+'}'));
    if(project){
      const files={'chapter.tex':content,...attachments};
      const expected=['chapter.tex',...projectDependencies(content)].sort();
      for(const engine of ['xelatex','lualatex']){
        const snapshot=await nativeAttachedSnapshot(source,Object.entries(files).map(([path,text])=>[path,new File([text],path)]),{engine});
        assert.equal(snapshot.source,source);
        assert.deepEqual(snapshot.files.map(f=>f.path),expected);
        for(const file of snapshot.files)assert.equal(Buffer.from(file.bytes).toString(),files[file.path]);
      }
    }
  }
  const preamble='\\usepackage{'+name+'}';
  const env=extensionEnvironments[name];
  for(const [id,[signature,...labels]] of Object.entries(env??extensionCommands[name]??{})){
    const lookup=source=>env?staticArgumentEnvironment(source,id):staticMacroCommands(source).get(id);
    assert.ok(!lookup('\\iffalse'+preamble+'\\fi'),id);
    assert.ok(!lookup('{'+preamble+'}'),id);
    assert.ok(!lookup('% '+preamble),id);
    const command=lookup(preamble);
    assert.equal(command?.package,name,id);
    assert.equal(command.slots.length,labels.length,id);
    assert.ok(labels.every(l=>l.length===2&&l.every(Boolean)),id);
    const start=env?'\\begin{'+id+'}':'\\'+id;
    const end=env?'\r\nBody % intact\r\n\\end{'+id+'}':'';
    for(const optional of [false,true]){
      const args=signature.split(' ').map((kind,i)=>kind==='m'?'{arg'+i+'}':!optional?'':kind==='s'?'*':kind==='d()'?'(2)':'[key={a,b}]');
      const source=start+args.map(a=>a?(optional?' % keep\r\n ':'')+a:'').join('')+end;
      const call=commandArguments(source,command);
      assert.ok(call,id);
      const values=call.slots.map(v=>({...v}));
      const index=values.findIndex(v=>v.kind!=='s');
      const slot=values[index];
      const insert=slot.present?'New{value}':'[New{value}]';
      values[index]={...slot,present:true,value:'New{value}'};
      assert.equal(editCommandArguments(source,command,call,values),source.slice(0,slot.from)+insert+source.slice(slot.to),id);
      values[index].value='}bad{';
      assert.equal(editCommandArguments(source,command,call,values),null,id);
    }
  }
});

test('conflicting, disabled and locally redefined forms retain their owners',()=>{
  for(const [loads,command] of [['subfig,subcaption','subfloat'],['subfigure,subfig','subfigure'],
    ['footnote,footnotehyper','makesavenoteenv'],['keyval,xkeyval','setkeys'],['eucal,euscript','EuScript']]){
    assert.ok(!staticMacroCommands('\\usepackage{'+loads+'}').has(command));
  }
  assert.ok(!staticMacroCommands('\\usepackage[definemenumacros=false]{menukeys}').has('keys'));
  assert.ok(!staticMacroCommands('\\usepackage{endnotes}\\let\\endnote\\unknown').has('endnote'));
  const local=staticMacroCommands('\\usepackage{endnotes}\\renewcommand{\\endnote}[2]{#2}').get('endnote');
  assert.equal(local.package,undefined);
  assert.equal(local.body,'#2');
  const custom=staticArgumentEnvironment('\\usepackage{tasks}\\renewenvironment{tasks}[1]{}{}','tasks');
  assert.equal(custom.package,undefined);
});

test('nested imports resolve from the imported directory and literal readers do not expand TeX',async()=>{
  const source=String.raw`\documentclass{article}
\usepackage{import,datatool,moreverb}
\begin{document}
\import{part/}{one}
\iffalse\import{part/}{unused}\fi
\listinginput[2]{5}{literal.tex}
\DTLread[name=new,format=csv]{new.csv}
\DTLloadrawdb{raw}{raw.csv}
\DTLloaddb[keys={a,b}]{db}{scores.csv}
\end{document}`;
  const files={
    'part/one.tex':'\\subimport{more/}{two}\r\n\\input{other}',
    'part/more/two.tex':'\\subimport{./}{two}',
    'part/other.tex':'Keep me',
    'literal.tex':'\\input{unused}\r\n',
    'new.csv':'id,name\r\n1,A\r\n',
    'raw.csv':'x,y\r\n1,2\r\n',
    'scores.csv':'1,2\r\n',
  };
  assert.deepEqual(projectDependencies(source),['part/one.tex','literal.tex','new.csv','raw.csv','scores.csv']);
  assert.deepEqual(projectDependencies('\\import{../}{outside}\\import{\\variable}{child}\\DTLloaddb{x}{#1}\\DTLread{#2}\\DTLloadrawdb{x}{\\macro}'),[]);
  for(const engine of ['xelatex','lualatex']){
    const snapshot=await nativeAttachedSnapshot(source,Object.entries({...files,'unused.tex':'No','other.tex':'No'}).map(
      ([path,text])=>[path,new File([text],path)]),{engine});
    assert.deepEqual(snapshot.files.map(f=>f.path),Object.keys(files).sort());
    for(const file of snapshot.files)assert.equal(Buffer.from(file.bytes).toString(),files[file.path]);
  }
});

test('inline labels only display results for literal, printable arguments',()=>{
  const commands=staticMacroCommands('\\usepackage{alphalph,textcase,xstring}');
  for(const name of ['StrLeft','StrRight','StrGobbleLeft','StrGobbleRight','StrLen']){
    const source='\\'+name+'*{Blue}'+(name==='StrLen'?'':'{2}');
    assert.equal(commandArguments(source,commands.get(name)),null,source);
  }
  for(const [source,expected] of [
    ['\\AlphAlph{27}','AA'],['\\alphalph{52}','az'],['\\alphalph{\\value{section}}',null],
    ['\\MakeTextUppercase{abc}','ABC'],['\\MakeTextLowercase{A{B}}',null],
    ['\\StrLeft{Bravo}{3}','Bra'],['\\StrRight{Bravo}{3}','avo'],['\\StrLen{Twelve}','6'],
    ['\\StrGobbleRight{Bravo}{2}','Bra'],['\\StrGobbleLeft{Bravo}{2}','avo'],
    ['\\StrLeft{Bravo}{3}[\\result]',null],['\\StrLeft{\\macro}{3}',null],
  ]){
    const command=commands.get(/^\\([A-Za-z]+)/.exec(source)[1]);
    assert.equal(packageCommandLabel(command,commandArguments(source,command)),expected,source);
  }
});

test('a line control and the following prose retain separate source positions',()=>{
  for(const engine of ['xelatex','lualatex']){
    for(const control of ['\\linenumbers[41]','\\reversemarginpar ']){
      const source=['\\documentclass{article}','\\usepackage{lineno,marginnote}',
        '\\begin{document}','Lead.','',control+'Line','','Tail.','\\end{document}',''].join('\r\n');
      const content=parseDocument(source).blocks.flatMap(raw=>importBlocks(raw,{engine}));
      const before={type:'doc',content},after=structuredClone(before);
      assert.equal(content[1].type,'layoutCommand');
      after.content[0].content[0].text='Changed.';
      const projection=sourceProjection(source,before);
      assert.ok(projection,engine);
      const changes=richSourceChanges(projection,after);
      assert.equal(changes.reduceRight((text,{from,to,insert})=>text.slice(0,from)+insert+text.slice(to),source),
        source.replace('Lead.','Changed.'));
    }
  }
});

test('a package setup and its load are committed together, with stale edits rejected',()=>{
  const source=['\\documentclass{article}','\\usepackage{titling} % keep',
    '% \\pretitle{No}','\\iffalse\\pretitle{No}\\fi','\\newcommand{\\unused}{\\pretitle{No}}',
    '\\pretitle{A% keep','B}','\\posttitle{}','\\begin{document}','Text','\\end{document}',''].join('\r\n');
  let text=source,commits=0;
  const session=documentModule({read:()=>({text}),commit:(current,{draft})=>{
    if(current.text!==text)return false;
    commits++;
    text=draft;
    return true;
  }});
  const rows=session.records('package-setup');
  assert.equal(rows.length,2);
  const load=session.records('package-manager')[0];
  const title=session.change('package-setup',rows[0],['A% keep\nC']);
  const option=session.change('package-manager',load,['anonymous','titling']);
  assert.ok(session.apply(option,title));
  assert.equal(commits,1);
  assert.equal(text,source.replace('{titling}','[anonymous]{titling}').replace('B}','C}'));
  const next=session.change('package-setup',session.records('package-setup')[1],['D']);
  text+='Newer text';
  assert.throws(()=>session.apply(next),/stale/);
  assert.equal(commits,1);
});

test('printable package calls work alone and in a sentence while uncertain calls keep their spelling',()=>{
  const examples=[
    ['datetime2','\\DTMsavedate{event}{2024-02-29}\\DTMfetchyear{event}','2024'],
    ['fp','\\FPadd{\\other}{7}{4}\\FPprint{\\other}','11.000000000000000000'],
    ['calculator','\\SQUAREROOT{144}{\\other}\\other{}','12'],
    ['pgfmath','\\pgfmathtruncatemacro{\\other}{16/3}\\other{}','5'],
    ['multido','\\multido{\\idx=1+2}{4}{\\idx\\space}','1 3 5 7'],
    ['csquotes','\\enquote{Outer \\enquote{Inner}}','“Outer ‘Inner’”'],
    ['listings','\\lstinline|a+b|','a+b'],['fancyvrb','\\Verb!x+y!','x+y'],
    ['xstring','\\StrSubstitute{banana}{an}{X}','bXXa'],
    ['xstring','\\StrSubstitute[2]{banana}{a}{X}','bXnXna'],
    ['xstring','\\StrDel[2]{banana}{a}','bnna'],
    ['xstring','\\StrCount{banana}{an}','2'],['xstring','\\StrChar{Test}{3}','s'],
    ['fmtcount','\\ordinalstringnum{21}','twenty-first'],['fmtcount','\\Numberstringnum{42}','Forty-Two'],
    ['numprint','\\numprint[kg]{1234}','1 234 kg'],['numprint','\\numprint{1234}','1 234'],
    ['alphalph','\\AlphAlph{\\numexpr26+2\\relax}','AB'],
    ['textcase','\\MakeTextLowercase{AB\\NoCaseChange{CD}}','abCD'],
    ['mfirstuc','\\makefirstuc{apple}','Apple'],['mfirstuc','\\capitalisewords{blue moon}','Blue Moon'],
    ['xfp','\\fpeval{round(10/3,2)}','3.33'],['xfp','\\fpeval{6*7}','42'],
    ['xfp','\\fpeval{round(7/4,1)}','1.8'],['xfp','\\fpeval{round(5/4,1)}','1.2'],
    ['siunitx','\\numrange{2}{5}','2 to 5'],['siunitx','\\qtyrange{2}{5}{\\metre}','2 m to 5 m'],
    ['siunitx','\\qtyrange[range-phrase={ to }]{2}{4}{\\metre}','2 m to 4 m'],
    ['mhchem','\\ce{2H2 + O2 -> 2H2O}','2 H₂ + O₂ → 2 H₂O'],
  ];
  for(const [pkg,call,label] of examples){
    const start='\\documentclass{article}\r\n\\usepackage{'+pkg+'} % keep\r\n\\begin{document}\r\n';
    const options={engine:'xelatex',macroCommands:staticMacroCommands(start),environmentDefinitions:loadEnvironmentDefinitions(start)};
    for(const body of [call,'Before '+call+' after.']){
      const source=start+body+'\r\n\\end{document}\r\n';
      const doc={type:'doc',content:parseDocument(source).blocks.flatMap(raw=>importEditorBlocks(raw,options))};
      assert.deepEqual(doc.content[0].content?.find(n=>n.type==='rawInline')?.attrs,{source:call,label},body);
      assert.equal(serialize(doc).trim(),body);
      if(body===call)continue;
      const after=structuredClone(doc);
      after.content[0].content.at(-1).text=' revised.';
      const changes=richSourceChanges(sourceProjection(source,doc,options),after,{editProse:true});
      assert.ok(changes,body);
      assert.equal(changes.reduceRight((s,{from,to,insert})=>s.slice(0,from)+insert+s.slice(to),source),
        source.replace(' after.',' revised.'),body);
    }
  }
  for(const [load,source] of [
    ['{xstring}','\\StrSubstitute{banana}{a}{x}[\\saved]'],
    ['{xstring}','\\StrSubstitute{aaaa}{a}{'+('x'.repeat(8000))+'}'],
    ['{datetime2}','\\DTMsavedate{when}{2023-02-29}\\DTMfetchyear{when}'],
    ['{fp}','\\FPadd{\\out}{7}{4}\\FPprint{\\other}'],
    ['{calculator}','\\SQUAREROOT{2}{\\out}\\out'],
    ['{pgfmath}','\\pgfmathtruncatemacro{\\out}{16/3}\\output'],
    ['{multido}','\\multido{\\k=1+2}{4}{\\k\\space}'],
    ['{xfp}','\\fpeval{round(1/0,2)}'],['{xfp}','\\fpeval{\\macro}'],
    ['[locale=DE]{siunitx}','\\numrange{1}{3}'],
    ['{siunitx}','\\qtyrange[range-units=single]{1}{2}{\\metre}'],
    ['{babel,fmtcount}','\\ordinalstringnum{21}'],
    ['{listings}\\lstset{escapeinside=!!}','\\lstinline!a+b!'],
    ['{fancyvrb}','\\Verb!unterminated'],
  ]){
    const macroCommands=staticMacroCommands('\\usepackage'+load);
    assert.equal(importEditorBlocks(source,{macroCommands})[0].type,'raw',source.slice(0,60));
  }
});

test('task columns and nested float fields keep comments, missing options, other objects and CRLF',()=>{
  const text=['\\documentclass{article}','\\usepackage{tasks,subfig}','\\begin{document}',
    '\\iffalse\\begin{tasks}(3)\\task Hidden\\end{tasks}\\fi',
    '\\begin{tasks}[label=Item] % keep','(2)\\task First\\task Second\\end{tasks}',
    '\\begin{figure}[h]','% \\subfloat[Ignore]{X}',
    '\\subfloat[Short] % leave','[Long]{\\includegraphics{folder/a.png}}\\caption{Both}',
    '\\end{figure}','\\end{document}',''].join('\r\n');
  let saved=text;
  const session=documentModule({read:()=>({text:saved}),commit:(_,next)=>{saved=next.draft;return true;}});
  const tasks=session.records('task-settings');
  assert.equal(tasks.length,1);
  const figures=session.records('figure-settings').filter(r=>r.signature);
  assert.equal(figures.length,1);
  assert.throws(()=>session.change('task-settings',tasks[0],['label=Item','0']),/group/);
  assert.throws(()=>session.change('figure-settings',figures[0],['Short','bad]','Body']),/group/);
  const updates=[session.change('task-settings',tasks[0],['label=Item','3']),
    session.change('figure-settings',figures[0],['Short','Updated',figures[0].fields[2].value])];
  assert.ok(session.apply(...updates));
  assert.equal(saved,text.replace('(2)','(3)').replace('[Long]','[Updated]'));
  assert.throws(()=>session.change('figure-settings',figures[0],['Short','Other','Body']),/stale/);
  const second=saved.replace('(3)\\task First','\\task First').replace('{tasks,subfig}','{tasks,subfig,subcaption}');
  const next=documentModule({read:()=>({text:second})});
  assert.equal(next.records('figure-settings').filter(r=>r.signature).length,0);
  assert.ok(next.records('task-settings')[0].fields[1].missing);
});

test('default SI previews scope per to the next unit and normalize literal digits without rounding',()=>{
  const commands=staticMacroCommands('\\usepackage{siunitx}');
  for(const [source,expected] of [
    ['\\qty{5}{\\kilogram\\per\\metre\\second}','5 kg·m⁻¹·s'],
    ['\\unit{\\per\\second}','s⁻¹'],
    ['\\unit{\\metre\\per\\second\\squared\\ampere\\per\\milli\\second}','m·s⁻²·A·ms⁻¹'],
    ['\\unit{\\metre\\per}',null],
    ['\\qty[per-mode=symbol]{1}{\\metre\\per\\second}',null],
    ['\\num{+0042.00}','42.00'],['\\num{-0}','0'],['\\num{1.00e0}','1.00'],
    ['\\num{2e-03}','2 × 10⁻³'],['\\num{12345}','12 345'],
    ['\\num{-.00}','0.00'],['\\num{.7}','0.7'],['\\num{1234.1234}','1234.1234'],
    ['\\num{012345678901234567890.1234567}','12 345 678 901 234 567 890.123 456 7'],
  ]){
    const command=commands.get(/^\\(\w+)/.exec(source)[1]);
    assert.equal(packageCommandLabel(command,commandArguments(source,command)),expected,source);
  }
  const setup=staticMacroCommands('\\usepackage{siunitx}\\sisetup{sticky-per}').get('unit');
  assert.equal(packageCommandLabel(setup,commandArguments('\\unit{\\per\\metre\\second}',setup)),null);
  const latex='\\num{+0012345.00e0}+\\num{2e-03}';
  const projection=scientificFormulaProjection(latex);
  assert.deepEqual(Object.values(projection.macros).map(m=>m.def),['12\\,345.00','2\\times10^{-3}']);
  assert.equal(projection.restore(projection.project(latex)),latex);
});

test('balanced font previews, accents and commented math protect just their own source',()=>{
  for(const [source,label] of [
    ['{\\bfseries Hello}','Hello'],['{\\textbf{Hello}}','Hello'],['{\\large Hello}','Hello'],
    ["\\'e",'é'],["\\'{E}",'É'],['$a+b % keep\r\n +c$','$a+b % keep\r\n +c$'],
  ]){
    const text='Alpha '+source+' end.';
    const [paragraph]=importEditorBlocks(text);
    assert.equal(paragraph.type,'paragraph',text);
    const [before,atom,after]=paragraph.content;
    assert.equal(before.text,'Alpha ');
    assert.equal(atom.type,'rawInline');
    assert.equal(atom.attrs.source,source);
    assert.equal(atom.attrs.label,label);
    assert.equal(after.text,' end.');
    assert.equal(serialize(paragraph).trimEnd(),text);
  }
});

test('structured package objects keep local fields and reject unknown rows',()=>{
  for(const sample of structureExamples)for(const engine of ['xelatex','lualatex'])for(const project of [false,true]){
    const {source}=documentFor(sample,project);
    const options=optionsFor(parseDocument(source).start,engine);
    const [node]=importEditorBlocks(sample.body,options);
    assert.equal(node.type,'raw');
    const view=node.attrs.packagePreview;
    assert.equal(view?.kind,sample.structure,sample.name);
    const {call,revise}=packageContent(sample.body,view,options);
    const slots=call.slots.map(s=>s.value===sample.from?{...s,value:sample.to}:s);
    assert.equal(revise(slots),sample.edited);
    assert.equal(revise(slots.map(s=>({...s,value:'\\unknown{a}'}))),null);
    assert.equal(serialize({type:'doc',content:[node]}).trim(),sample.body);
    assert.equal(packagePreview(sample.body,optionsFor('\\documentclass{article}',engine)),undefined);
  }
});

test('symbol previews require actual options, unmodified commands and literal values',()=>{
  const plain=staticMacroCommands('\\usepackage{ifsym}');
  for(const name of ['Cube','Cloud','Telephone'])assert.equal(plain.has(name),false);
  const misc=staticMacroCommands('\\usepackage[misc]{ifsym}');
  assert.ok(misc.has('Cube')&&misc.has('Telephone')&&!misc.has('Cloud'));
  const cube=misc.get('Cube');
  for(const value of ['0','7','\\count0'])
    assert.equal(packageCommandLabel(cube,commandArguments('\\Cube{'+value+'}',cube)),null);
  const local=staticMacroCommands('\\usepackage[misc]{ifsym}\\renewcommand{\\Telephone}{Local}');
  assert.equal(local.get('Telephone').body,'Local');
  const exceptions=staticMacroCommands('\\usepackage{xspace}\\xspaceaddexceptions{a}');
  assert.equal(exceptions.has('xspace'),false);
  const custom=staticMacroCommands('\\usepackage{dingbat,amssymb}');
  assert.notEqual(custom.get('checkmark')?.package,'dingbat');
});

test('English text, quotations, prices and symbols retain the exact authored forms',()=>{
  for(const sample of proseExamples)for(const engine of ['xelatex','lualatex'])for(const project of [false,true]){
    const {source}=documentFor(sample,project);
    const [node]=importEditorBlocks(sample.body,optionsFor(parseDocument(source).start,engine));
    const displayed=node.attrs?.packagePreview?.text??node.content?.map(c=>c.attrs?.label??c.text).join('');
    assert.equal(displayed,sample.label,sample.name);
    assert.equal(serialize({type:'doc',content:[node]}).trim(),sample.body);
  }
  for(const [setup,body] of [
    ['[gen]{eurosym}','\\EUR{5}'],['[left,right]{eurosym}','\\EUR{5}'],
    ['{eurosym}','\\EUR{\\cost}'],['{pifont}','\\ding{\\symbolnumber}'],['{pifont}','\\ding{53}'],
    ['{polyglossia}%\\setmainlanguage{english}\n','\\textenglish{Not active.}'],
    ['{polyglossia}\\setmainlanguage{french}','\\textenglish{Wrong scope.}'],
    ['[english,french]{babel}\\usepackage{csquotes}','\\enquote{Word}'],
    ['[english]{babel}\\usepackage{csquotes}\\setquotestyle{british}','\\enquote{Word}'],
  ]){
    const options=optionsFor('\\documentclass{article}\\usepackage'+setup+'\\begin{document}','xelatex');
    const [node]=importEditorBlocks(body,options);
    assert.equal(node.type,'raw',body);
    assert.ok(!node.attrs.packagePreview,body);
    assert.equal(node.attrs.source,body);
  }
});

test('physics norm and two-state inner product preserve their command owners',()=>{
  for(const sample of physicsExamples)for(const project of [false,true])for(const engine of ['xelatex','lualatex']){
    const {source}=documentFor(sample,project);
    const [node]=importEditorBlocks(sample.body,optionsFor(parseDocument(source).start,engine));
    assert.equal(node.content[0].type,'math');
    assert.equal(node.content[0].attrs.latex,sample.body.slice(1,-1));
  }
  for(const [load,latex] of [
    ['physics','\\norm*{v}'],['physics','\\braket{a}'],['physics','\\braket{a}{b}+\\braket{x}'],
    ['physics','\\norm{\\custom}'],['physics,braket','\\braket{a}{b}'],
    ['physics,siunitx','\\norm{v}'],['physics','\\norm{v}^\\power'],
  ]){
    const environmentDefinitions=loadEnvironmentDefinitions('\\usepackage{'+load+'}');
    const [node]=importEditorBlocks('Left $'+latex+'$ right.',{engine:'xelatex',environmentDefinitions});
    assert.equal(node.content[1].type,'rawInline',load+' '+latex);
    assert.equal(node.content[1].attrs.source,'$'+latex+'$');
  }
});

test('only unambiguous literal ordered derivatives receive a reversible MathLive projection',()=>{
  const latex='\\dv[2]{f}{x} + \\derivative[3]{g}{t}';
  const options={physics:{declared:new Map()},siunitx:false};
  const preview=scientificFormulaProjection(latex,options);
  assert.equal(preview.restore(preview.project(latex)+'+C'),latex+'+C');
  assert.equal(Object.keys(preview.macros).length,2);
  for(const load of ['\\usepackage{physics}','\\usepackage[italicdiff]{physics}',
    '\\usepackage{physics,siunitx}','\\usepackage{physics}\\let\\dv\\unknown']){
    const environmentDefinitions=loadEnvironmentDefinitions(load);
    const [node]=importEditorBlocks('$'+latex+'$',{engine:'xelatex',environmentDefinitions});
    assert.equal(node.content?.[0]?.type==='math',load==='\\usepackage{physics}',load);
  }
  for(const engine of ['xelatex','lualatex']){
    const environmentDefinitions=loadEnvironmentDefinitions('\\usepackage{physics}');
    const order='\\dv[n]{f}{x}';
    const [node]=importEditorBlocks('$'+order+'$',{engine,environmentDefinitions});
    assert.equal(node.content[0].type,'math');
    const symbolic=scientificFormulaProjection(order,options);
    assert.equal(Object.values(symbolic.macros)[0].def,'\\frac{\\mathrm{d}^{n} #1}{\\mathrm{d} #2^{n}}');
    assert.equal(symbolic.restore(symbolic.project(order)+'+C'),order+'+C');
    assert.equal(symbolic.restore(symbolic.project(order).replace('{f}', '{g}')),order.replace('{f}', '{g}'));
    const [unsupported]=importEditorBlocks('Left $\\dv[\\order]{f}{x}$ right.',{engine,environmentDefinitions});
    assert.equal(unsupported.content[1].type,'rawInline');
  }
  assert.equal(scientificFormulaProjection('\\dv[\\order]{f}{x}',options),null);
});

test('literal conditionals, language scopes and dictionary entries respect their preamble in chapters',()=>{
  const examples=[
    ['{xifthen}','\\ifthenelse{\\isempty{}}{Empty}{Wrong}','Empty'],
    ['{xifthen}','\\ifthenelse{\\isodd{4}}{Odd}{Even}','Even'],
    ['{etoolbox}','\\ifboolexpr{test {\\ifstrequal{a}{b}}}{True}{False}','False'],
    ['{ifdraft}','\\ifoptionfinal{Yes}{No}','Yes','[12pt,final]'],
    ['{ifdraft}','\\ifdraft{Draft}{Final}','Final'],
    ['[final]{ifdraft}','\\ifoptionfinal{Explicit}{Implicit}','Explicit'],
    ['{ifdraft}','\\ifoptionfinal{Explicit}{Implicit}','Implicit'],
    ['{ifdraft}','\\ifoptiondraft{Yes}{No}','Yes','[draft]'],
    ['{translations}\\DeclareTranslation{English}{A}{Word}','\\GetTranslationFor{English}{A}','Word'],
    ['{translator}\\deftranslation[to=English]{A}{Another word}','\\translate[to=English]{A}','Another word'],
    ['[english]{babel}','\\foreignlanguage{english}{Two words}','Two words'],
    ['{polyglossia}\\setdefaultlanguage{english}','\\textenglish{Two words}','Two words'],
    ['{xparse}\\NewDocumentCommand{\\demo}{s m}{\\IfBooleanT{#1}{Star}#2}','\\demo{Word}','Word'],
    ['{xparse}\\NewDocumentCommand{\\demo}{s m}{\\IfBooleanF{#1}{Plain}#2}','\\demo*{Word}','Word'],
  ];
  for(const [setup,source,label,opts=''] of examples){
    const preamble='\\documentclass'+opts+'{article}\r\n\\RequirePackage'+setup+'\r\n\\begin{document}';
    const macroCommands=staticMacroCommands(preamble);
    const [paragraph]=importEditorBlocks('Before '+source+' after.',{macroCommands});
    assert.deepEqual(paragraph.content?.[1]?.attrs,{source,label},source);
    assert.equal(serialize({type:'doc',content:[paragraph]}),'Before '+source+' after.\n\n');
  }
  for(const [setup,source] of [
    ['{xifthen}','\\ifthenelse{\\isodd{\\n}}{A}{B}'],
    ['{etoolbox}','\\ifboolexpr{test {\\ifstrequal{a}{a}}}{\\A}{B}'],
    ['[draft,final]{ifdraft}','\\ifoptionfinal{A}{B}'],
    ['{translations}\\DeclareTranslation{English}{A}{Y}\\DeclareTranslation{English}{A}{Z}','\\GetTranslationFor{English}{A}'],
    ['{translator}\\iffalse\\deftranslation[to=English]{A}{Y}\\fi','\\translate[to=English]{A}'],
    ['{polyglossia}%\\setdefaultlanguage{english}\n','\\textenglish{Word}'],
    ['[english]{babel}','\\foreignlanguage{german}{Word}'],
    ['{xparse}\\NewDocumentCommand{\\demo}{s m}{\\IfBooleanT{#1}{\\unsafe}#2}','\\demo*{Word}'],
  ]){
    const macroCommands=staticMacroCommands('\\documentclass{article}\\usepackage'+setup);
    assert.equal(importEditorBlocks(source,{macroCommands})[0].type,'raw',source);
  }
});

const viewPackages=new Set('endnotes tablefootnote datetime refcount totcount zref-savepos contour menukeys ruby scalefnt letterspace hanging tabto trimclip collectbox afterpage everypage pagecolor dirtree pgf pgfkeys keyval tikz-3dplot pgfplotstable import moreverb subfig subfigure floatrow topcapt bicaption supertabular blkarray tasks xsim thmbox ocgx2 forest bussproofs textpos preview typearea scrextend footnote footnotehyper hypcap aliascnt chngcntr newfloat'.split(' '));
function optionsFor(start,engine){
  const env=loadEnvironmentDefinitions(start,{engine});
  return {engine,environmentDefinitions:env,colors:colorContext(start,env.packages),macroCommands:staticMacroCommands(start,env)};
}
function rawNodes(nodes){
  return nodes.flatMap(node=>node.type==='raw'?[node]:rawNodes(node.content??[]));
}

for(const engine of ['xelatex','lualatex'])test(engine+' · extension views and field ranges survive CRLF chapter ownership',()=>{
  for(const sample of [...specimens,...challenges].filter(item=>viewPackages.has(item.name))){
    for(const project of [false,true]){
      const {source,content}=documentFor(sample,project);
      const {start}=parseDocument(source);
      const options=optionsFor(start,engine);
      const body=project?content:source;
      const {blocks}=parseDocument(body,{fragment:project});
      const doc={type:'doc',content:blocks.flatMap(raw=>importEditorBlocks(raw,options))};
      const owners=rawNodes(doc.content);
      if(challenges.includes(sample))assert.ok(owners.length,sample.name);
      for(const {attrs} of owners){
        const view=attrs.packagePreview;
        assert.ok(view,sample.name+' '+attrs.source);
        if(view.path){
          const data=projectTextPreview(view,attachments[view.path]);
          assert.ok(data&&JSON.stringify(data).includes(sample.expected),sample.name);
        }
        if(!view.fields)continue;
        const text=attrs.source.trim();
        const edit=packageContent(text,view,options);
        assert.ok(edit,sample.name);
        const fields=edit.call.slots;
        assert.equal(edit.revise(fields),text);
        const last=fields.at(-1);
        assert.equal(edit.revise([...fields.slice(0,-1),{...last,value:'}\\unknown{'}]),null,sample.name);
        const next=last.value.replace(/[a-zA-Z]/,'Z');
        if(next===last.value)continue;
        assert.equal(edit.revise([...fields.slice(0,-1),{...last,value:next}]),
          text.slice(0,last.from)+next+text.slice(last.to),sample.name);
      }
      const after=structuredClone(doc);
      after.content[0].content[0].text+=' edited';
      const changes=richSourceChanges(sourceProjection(body,doc,{...options,fragment:project}),after,{editProse:true});
      assert.ok(changes,sample.name);
      assert.equal(changes.reduceRight((s,{from,to,insert})=>s.slice(0,from)+insert+s.slice(to),body),
        body.replace('Lead text.','Lead text. edited'),sample.name);
    }
  }
});

test('content fields target identical words by range and reject structural edits',()=>{
  const source='\\begin{forest}[Same[Same][Same]]\\end{forest}';
  const options=optionsFor('\\documentclass{article}\\usepackage{forest}\\begin{document}','xelatex');
  const view=packagePreview(source,options);
  const edit=packageContent(source,view,options),slots=edit.call.slots;
  const replace=value=>edit.revise([slots[0],{...slots[1],value},slots[2]]);
  assert.equal(replace('Other'),source.replace('[Same]','[Other]'));
  for(const injection of [']','A][B','\\input{unsafe}','%comment','', 'A,draw'])assert.equal(replace(injection),null);
});

test('literal views do not claim dynamic content, provider conflicts or untrusted file paths',()=>{
  for(const [name,body,setup=''] of [
    ['forest','\\begin{forest}[A[B][C]\\end{forest}'],
    ['forest','\\begin{forest}[A[B]]\\end{forest}','\\renewenvironment{forest}{}{}'],
    ['contour','\\contour{red}{Text}','\\let\\contour\\other'],
    ['footnote,footnotehyper','\\begin{savenotes}Text\\footnote{Note}\\end{savenotes}'],
    ['subfig,subcaption','\\begin{figure}\\subfloat[Title]{X}\\caption{Y}\\end{figure}'],
    ['ruby','\\ruby{A}{\\mystery{B}}'],['datetime','\\formatdate{31}{2}{2024}'],
    ['pgfkeys','\\pgfkeys{/one/.initial=First}\\pgfkeysvalueof{/two}'],
    ['import','\\import{../}{outside}'],['moreverb','\\listinginput{1}{/outside}'],
    ['pgfplotstable','\\pgfplotstabletypeset{../data.csv}'],
    ['bussproofs','\\begin{prooftree}\\AxiomC{A}\\BinaryInfC{B}\\end{prooftree}'],
    ['blkarray','\\begin{blockarray}{cc}A\\\\\\end{blockarray}'],
    ['zref-savepos','\\zsavepos{a}Text\\ifnum\\zposx{b}>0 X\\fi'],
    ['','\\begin{preview}Test\\end{preview}'],
  ]){
    const options=optionsFor('\\documentclass{article}\\usepackage{'+name+'}'+setup+'\\begin{document}','xelatex');
    assert.equal(packagePreview(body,options),undefined,body);
  }
  const view={kind:'data',comma:true,columns:['Y']};
  assert.deepEqual(projectTextPreview(view,'X,Y\r\n1,42\r\n2,43\r\n').rows,[['Y'],['42'],['43']]);
  for(const text of ['X,Y\n1,2,3','X,X\n1,2','X,Y\n1,\\danger','X,Y\n1,"a,b"','Y\n1\n'.repeat(520)])
    assert.equal(projectTextPreview(view,text),undefined,text);
});

test('literal arithmetic and implicit English require matching output operands and language',()=>{
  for(const [name,expected] of [['fp','42.000000000000000000'],['calculator','42'],['pgfmath','42.0'],
    ['translations','Welcome'],['translator','Welcome'],['multido','Repeat Repeat Repeat']]){
    const sample=specimens.find(s=>s.name===name);
    const {start}=parseDocument(documentFor(sample).source);
    const options=optionsFor(start,'xelatex');
    const [node]=importEditorBlocks(sample.body,options);
    assert.equal(node.content[0].attrs.label,expected,name);
    assert.equal(serialize(node).trim(),sample.body,name);
    if(name.startsWith('trans')){
      const other=optionsFor('\\usepackage[french]{babel}'+start,'xelatex');
      assert.equal(importEditorBlocks(sample.body,other)[0].type,'raw');
    }
  }
});

test('local datatool reads never bind a different database, paragraph or intervening command',()=>{
  const commands=staticMacroCommands('\\usepackage{datatool}');
  const load={source:'\\DTLread[name=marks,format=csv]{marks.csv}'};
  const raw={source:'\\DTLloadrawdb{marks}{marks.csv}'};
  const count={source:'\\DTLrowcount{marks}'};
  for(const file of [load,raw]){
    const parts=[file,{text:'Entries'},count];
    assert.equal(rowCountFile(parts,0,commands).print,false);
    assert.deepEqual(rowCountFile(parts,2,commands),{kind:'rowcount',path:'marks.csv',comma:true,print:true});
    assert.equal(rowCountFile([file,{source:'\\macro{X}'},count],2,commands),undefined);
    assert.equal(rowCountFile([file,{source:'\\DTLrowcount{other}'}],1,commands),undefined);
  }
});

test('paired package examples own their content in both engines and both file arrangements',()=>{
  assert.equal(new Set(boxExamples.map(s=>s.name)).size,18);
  for(const sample of boxExamples)for(const engine of ['xelatex','lualatex'])for(const project of [false,true]){
    const {source,content}=documentFor(sample,project);
    const {start}=parseDocument(source);
    const options=optionsFor(start,engine);
    const {blocks}=parseDocument(project?content:source,{fragment:project});
    const nodes=blocks.flatMap(raw=>importEditorBlocks(raw,options));
    const views=[];
    function visit(node){
      if(node.attrs?.packagePreview)views.push(node.attrs.packagePreview);
      if(node.type==='rawInline'){
        const result=packagePreview(node.attrs.source,{...options,inline:true});
        if(result)views.push(result);
      }
      node.content?.forEach(visit);
    }
    nodes.forEach(visit);
    assert.ok(views.length,sample.body);
    if(sample.name==='dashrule')assert.ok(Math.abs(views[0].width-(sample.combined?30:15)*96/25.4)<.001);
    if(sample.name==='ifthen')assert.equal(views[0].text,sample.expected);
    if(sample.name==='fancybox'&&sample.combined)
      assert.deepEqual(views[0].parts.map(p=>p.name),['shadowbox','doublebox','ovalbox','Ovalbox']);
    if(sample.name==='eqparbox'&&sample.combined)
      assert.deepEqual(views[0].parts.map(p=>p.tag),['col','col','left']);
  }
});

test('unrecognized styles, unsafe bodies and ambiguous arguments stay in source',()=>{
  for(const [name,body,setup=''] of [
    ['todonotes','\\todo[color=red]{Body}'],
    ['framed','\\begin{framed}\\unknown{Nested}\\end{framed}'],
    ['fancybox','\\shadowbox{A} \\doublebox{B} extra'],
    ['fancybox','\\shadowbox{A} \\doublebox{B}','\\renewcommand{\\doublebox}[1]{#1}'],
    ['makebox','\\makebox*{Width}[s]{Text}'],
    ['units,siunitx','\\unit[3]{m}'],
    ['eqparbox','\\eqmakebox[\\tag]{Text}'],
    ['pbox','\\pbox{\\linewidth}{Text}'],
    ['adjustbox','\\adjustbox{frame,width=20mm}{Wrong order}'],
    ['bookmark','\\hypertarget{x}{Text}\\bookmark[dest=y]{Other}','\\usepackage{hyperref}'],
    ['caption','\\begin{figure}\\captionbox{A}[4cm][s]{Body}\\end{figure}'],
    ['xfrac','\\sfrac{1}[?]{2}'],
    ['ifthen','\\ifthenelse{\\equal{\\a}{a}}{Yes}{No}'],
    ['dashrule','\\hdashrule{20mm}{1pt}{0pt 1pt}'],
  ]){
    const options=optionsFor('\\documentclass{article}\\usepackage{'+name+'}'+setup+'\\begin{document}','xelatex');
    assert.equal(packagePreview(body,options),undefined,body);
  }
});
