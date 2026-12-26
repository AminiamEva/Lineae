import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {staticArgumentEnvironment,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {updateCustomCommand} from '../apps/web/latex/custom-commands.mjs';
import {configurationModules,declarationEdit,moduleDeclarations} from '../apps/web/latex/document-modules.mjs';
import {mergeModuleChanges} from '../apps/web/latex/module-document.mjs';
import {canDisableLoad,disabledPackageLoads,togglePackageLoad,optionParts,removePackageFromList,writeOptionList} from '../apps/web/latex/module-options.mjs';
import {referenceIndex,renameReference} from '../apps/web/latex/module-reference-model.mjs';

const moduleFor=id=>configurationModules.find(module=>module.id===id);
const apply=(source,patch)=>source.slice(0,patch.from)+patch.insert+source.slice(patch.to);

test('disabling a load comments just its own lines and re-enabling restores exact bytes',()=>{
  const module=moduleFor('package-manager');
  for(const eol of ['\r\n','\n','\r']){
    const lines=['\\documentclass{article}','  \\RequirePackage[foo,',' bar]{one, two}[2020/01/02] % keep',
      '\\usepackage{three}','\\begin{document}'];
    const original=lines.join(eol);
    const [load]=moduleDeclarations(original,module);
    const disabled=apply(original,togglePackageLoad(original,load));
    assert.equal(disabled,original.replace('\\RequirePackage','%\\RequirePackage').replace(' bar]','% bar]'));
    assert.deepEqual(moduleDeclarations(disabled,module).map(record=>record.label),['three']);
    const [restore]=disabledPackageLoads(disabled);
    assert.equal(restore.label,'one, two');
    assert.equal(apply(disabled,togglePackageLoad(disabled,restore)),original);
    assert.throws(()=>togglePackageLoad(disabled.replace('two','new'),restore),/stale/);
  }
});

test('load toggles cannot expose adjacent commands, examples or conditional declarations',()=>{
  const input=[
    '\\documentclass{article}','\\iffalse','%\\usepackage{hidden}','\\fi',
    '\\newcommand{\\example}{','%\\usepackage{example}','}',
    '\\begin{verbatim}','%\\usepackage{literal}','\\end{verbatim}',
    '%\\usepackage{one}\\other','%\\usepackage[\\options]{dynamic}',
    '%\\usepackage{two} % note','%\\RequirePackage{three}',
    '\\usepackage{one}\\usepackage{two}','\\PassOptionsToPackage{flags}{one}',
  ].join('\n');
  assert.deepEqual(disabledPackageLoads(input).map(item=>item.label),['two','three']);
  for(const load of moduleDeclarations(input,moduleFor('package-manager'))){
    assert.equal(canDisableLoad(input,load),false);
    assert.throws(()=>togglePackageLoad(input,load),/group/);
  }
});
const documentEnd='\\begin{document}\r\nBody\r\n\\end{document}\r\n';

test('the package manager edits literal options and keeps grouped loads, ordering and CRLF bytes',()=>{
  const module=moduleFor('package-manager');
  const source='\\RequirePackage [one, {two={a,b}}] {amsmath, amssymb} % preserve\r\n'+
    '\\iftrue\\usepackage{bm}\\fi\r\n'+documentEnd;
  const [group,conditional]=moduleDeclarations(source,module);
  assert.equal(group.label,'amsmath, amssymb');
  assert.equal(conditional.readOnly,true);
  assert.throws(()=>declarationEdit(source,module,{record:conditional,command:'usepackage',values:[]}),/stale/);
  const edit=declarationEdit(source,module,{record:group,command:group.command,values:['fleqn',group.fields[1].value]});
  const changed=apply(source,edit);
  assert.equal(changed,source.replace('[one, {two={a,b}}]','[fleqn]'));
  const add=declarationEdit(changed,module,{command:'usepackage',values:['margin=2cm','geometry']});
  assert.equal(apply(changed,add),changed.replace(documentEnd,'\\usepackage[margin=2cm]{geometry}\r\n'+documentEnd));
});

test('declaration fields keep unrelated TeX verbatim and reject unbalanced replacements',()=>{
  const module=moduleFor('environment-manager');
  const source='\\NewDocumentEnvironment{aside}{ O{Default} m }  {\\textbf{#2}}% a\r\n  {\\par}\r\n'+documentEnd;
  const [record]=moduleDeclarations(source,module);
  assert.equal(record.fields[1].value,' O{Default} m ');
  const values=record.fields.map(field=>field.value);
  values[3]='\\par\\smallskip';
  const next=apply(source,declarationEdit(source,module,{record,command:record.command,values}));
  assert.equal(next,source.replace('{\\par}','{\\par\\smallskip}'));
  values[3]='would escape}';
  assert.throws(()=>declarationEdit(source,module,{record,command:record.command,values}),/group/);
});

test('label changes update literal references and preserve nearby marks and text',()=>{
  const module=moduleFor('label-manager');
  const source='\\begin{document}\nSee \\ref{  a:old  } and $\\eqref{a:old}$.\n'+
    '\\section{A}\\label{a:old} % do not change \\ref{a:old}\n\\end{document}\n';
  const [record]=moduleDeclarations(source,module);
  assert.equal(record.references,2);
  const draft=apply(source,declarationEdit(source,module,{record,command:record.command,values:['a:new']}));
  assert.equal(draft,source.replace('  a:old  ','  a:new  ').replace('$\\eqref{a:old}$','$\\eqref{a:new}$')
    .replace('\\label{a:old}','\\label{a:new}'));
});

test('operator limit placement and body apply together and preserve command spelling and trivia',()=>{
  const source='\\usepackage{mathtools}\r\n\\DeclareMathOperator % keep\r\n {\\Lim} {Lim}\r\n'+documentEnd;
  const record=staticMacroCommands(source).get('Lim');
  const starred=apply(source,updateCustomCommand(source,{record,starred:true,body:'lim'}));
  assert.equal(starred,source.replace('Operator ','Operator* ').replace('{Lim}','{lim}'));
  assert.equal(apply(starred,updateCustomCommand(starred,{
    record:staticMacroCommands(starred).get('Lim'),starred:false,body:'Lim',
  })),source);
  const insert=updateCustomCommand(source,{operator:true,name:'supremum',body:'sup',starred:true});
  assert.equal(insert.insert,'\\DeclareMathOperator*{\\supremum}{sup}\r\n');
});
test('static undelimited definitions and xparse calls expose exact argument ranges',()=>{
  const source='\\def\\wrap#1#2{[#1:#2]}\r\n\\def\\pair#1,#2{(#1,#2)}\r\n'+
    '\\NewDocumentCommand{\\norm}{s O{plain} m}{\\left\\lVert #3\\right\\rVert}\r\n'+documentEnd;
  const macros=staticMacroCommands(source);
  const wrap=macros.get('wrap'),norm=macros.get('norm');
  assert.equal(commandArguments('\\pair a,b',macros.get('pair')),null);
  assert.deepEqual(commandArguments('\\wrap {x}{y}',wrap).slots.map(slot=>slot.value),['x','y']);
  const unbraced=commandArguments('\\wrap ab',wrap);
  assert.deepEqual(unbraced.slots.map(slot=>slot.value),['a','b']);
  assert.equal(editCommandArguments('\\wrap ab',wrap,unbraced,[
    {present:true,value:'a'},{present:true,value:'two'},
  ]),'\\wrap a{two}');
  assert.deepEqual(commandArguments('\\wrap 𠮷\\alpha',wrap).slots.map(slot=>slot.value),['𠮷','\\alpha']);
  const before='\\norm* % keep this\r\n [big{]}] {x+y}';
  const call=commandArguments(before,norm);
  assert.ok(call);
  assert.equal(call.slots[1].value,'big{]}');
  assert.equal(editCommandArguments(before,norm,call,[
    {present:true,value:''},{present:false,value:''},{present:true,value:'x+z'},
  ]),'\\norm* % keep this\r\n  {x+z}');
  const patch=updateCustomCommand(source,{record:norm,name:'norm',signature:'O{other} m',body:'#2'});
  assert.equal(apply(source,patch),source.replace('s O{plain} m','O{other} m').replace('\\left\\lVert #3\\right\\rVert','#2'));
});
test('xparse edits paired delimiters, token flags and long arguments without normalizing nested groups',()=>{
  const preamble='\\NewDocumentCommand{\\vectorpair}{t! D<>{z} r() +m}{#2/#3/#4}\r\n'+
    '\\NewDocumentEnvironment{axisnote}{d<> R(){origin}}{#2: }{.}\r\n';
  const command=staticMacroCommands(preamble).get('vectorpair');
  const source='\\vectorpair!<a{>}b> % keep\r\n(x(y)){first\r\n\r\nlast}';
  const call=commandArguments(source,command);
  assert.deepEqual(call.slots.map(slot=>slot.value),['','a{>}b','x(y)','first\r\n\r\nlast']);
  assert.equal(call.slots[1].defaultValue,'z');
  const edited=call.slots.map((slot,i)=>i===0||i===1?{present:false,value:''}:i===2?{present:true,value:'z'}:slot);
  const next=editCommandArguments(source,command,call,edited);
  assert.equal(next,'\\vectorpair % keep\r\n(z){first\r\n\r\nlast}');
  const rebuilt=commandArguments(next,command);
  assert.equal(editCommandArguments(next,command,rebuilt,call.slots),source);
  assert.equal(commandArguments('\\vectorpair(abc{x}',command),null);
  assert.equal(editCommandArguments(source,command,call,edited.with(2,{present:true,value:'z)q'})),null);
  const env=staticArgumentEnvironment(preamble,'axisnote');
  const block='\\begin{axisnote}<dir>(abc)Text\\end{axisnote}';
  const slots=commandArguments(block,env);
  assert.equal(editCommandArguments(block,env,slots,[{present:false},{present:true,value:'def'}]),
    '\\begin{axisnote}(def)Text\\end{axisnote}');
});
test('custom environment parameters can change without rewriting the body or closing token',()=>{
  const preamble='\\NewDocumentEnvironment{panel}{O{Note} m}{#1: #2}{\\par}\r\n';
  const env=staticArgumentEnvironment(preamble,'panel');
  const original='\\begin{panel}[Note]{Balance}\r\n  Keep both spaces.\r\n\\end{panel}';
  const slots=commandArguments(original,env);
  assert.equal(editCommandArguments(original,env,slots,[{present:false,value:''},{present:true,value:'Proof'}]),
    '\\begin{panel}{Proof}\r\n  Keep both spaces.\r\n\\end{panel}');
});

test('structured package controls preserve untouched nested options and load group members',()=>{
  const original='font={\\large, \\bfseries},  margin = 2cm, a4paper';
  const rows=optionParts(original).map(original=>({...original,original,flag:original.value===null}));
  rows[1].value='3cm';
  assert.equal(writeOptionList(rows),'font={\\large, \\bfseries},  margin=3cm, a4paper');
  assert.throws(()=>writeOptionList([{key:'margin',value:'2cm,other',flag:false}]),/group/);
  assert.equal(removePackageFromList('amsmath,  amsfonts, amssymb','amsfonts'),'amsmath, amssymb');
  assert.equal(removePackageFromList('amsmath','amsmath'),null);
});

test('a cross-reference rename patches ranges and optional links in one operation',()=>{
  const source=[
    '\\begin{document}',
    '\\label{before} \\label{prefix:before}',
    '\\crefrange{ before }{end} and \\cref{prefix:before, before, end}.',
    '\\hyperref[before]{Text} % \\ref{before}',
    '\\verb|\\ref{before}| and \\label{end}',
    '\\end{document}',
  ].join('\r\n');
  const index=referenceIndex(source);
  assert.equal(index.get('before').labels.length,1);
  assert.equal(index.get('before').references.length,3);
  assert.throws(()=>renameReference(source,index,'before','end'),/label/);
  const change=mergeModuleChanges(source,renameReference(source,index,'before','after'));
  assert.equal(apply(source,change),source.replace('\\label{before}','\\label{after}')
    .replace('{ before }','{ after }').replace('prefix:before, before','prefix:before, after')
    .replace('[before]{Text}','[after]{Text}'));
});

test('definition controls can create xparse commands and change theorem numbering without rewriting comments',()=>{
  const source='\\documentclass{article}\r\n\\newtheorem{lemma}{Lemma} % parent\r\n  [section] % keep\r\n'+documentEnd;
  const module=moduleFor('theorem-manager');
  const [record]=moduleDeclarations(source,module);
  const theorem=declarationEdit(source,module,{record,command:'newtheorem',values:['lemma',null,'Lemma',null],starred:true});
  const command=updateCustomCommand(source,{name:'plain',documentCommand:true,signature:'O{plain} m',body:'#2'});
  const draft=apply(source,mergeModuleChanges(source,[theorem,command]));
  assert.equal(draft,source.replace('\\newtheorem','\\newtheorem*').replace('[section]','')
    .replace(documentEnd,'\\NewDocumentCommand{\\plain}{O{plain} m}{#2}\r\n'+documentEnd));
  assert.throws(()=>mergeModuleChanges(source,[theorem,{from:theorem.from+1,to:theorem.to,insert:'a'}]),/group/);
});
