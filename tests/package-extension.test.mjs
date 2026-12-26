import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {documentModule} from '../apps/web/latex/module-document.mjs';
import {packageCommandLabel} from '../apps/web/latex/package-commands.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {moduleDeclarations,declarationEdit,configurationModules,packageCatalog} from '../apps/web/latex/document-modules.mjs';
import {staticArgumentEnvironment,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {extensionCatalog,extensionCommands,extensionEnvironments,extensionPresets} from '../apps/web/latex/package-extension.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {projectDependencies} from '../apps/web/src/project/resource-references.mjs';
import {challenges} from './fixtures/package-challenges.mjs';
import {specimens,attachments,documentFor} from './fixtures/package-extension.mjs';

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
  assert.deepEqual(names(challenges),names(packageCatalog));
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
      const args=signature.split(' ').map((kind,i)=>kind==='m'?'{arg'+i+'}':!optional?'':kind==='s'?'*':'[key={a,b}]');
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
