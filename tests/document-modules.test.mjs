import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commandArguments,editCommandArguments} from '../apps/web/latex/command-signature.mjs';
import {staticArgumentEnvironment,staticMacroCommands} from '../apps/web/latex/environment-definitions.mjs';
import {updateCustomCommand} from '../apps/web/latex/custom-commands.mjs';
import {configurationModules,declarationEdit,moduleDeclarations} from '../apps/web/latex/document-modules.mjs';

const moduleFor=id=>configurationModules.find(module=>module.id===id);
const apply=(source,patch)=>source.slice(0,patch.from)+patch.insert+source.slice(patch.to);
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

test('static undelimited definitions and xparse calls expose exact argument ranges',()=>{
  const source='\\def\\wrap#1#2{[#1:#2]}\r\n\\def\\pair#1,#2{(#1,#2)}\r\n'+
    '\\NewDocumentCommand{\\norm}{s O{plain} m}{\\left\\lVert #3\\right\\rVert}\r\n'+documentEnd;
  const macros=staticMacroCommands(source);
  const wrap=macros.get('wrap'),norm=macros.get('norm');
  assert.equal(commandArguments('\\pair a,b',macros.get('pair')),null);
  assert.deepEqual(commandArguments('\\wrap {x}{y}',wrap).slots.map(slot=>slot.value),['x','y']);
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
test('custom environment parameters can change without rewriting the body or closing token',()=>{
  const preamble='\\NewDocumentEnvironment{panel}{O{Note} m}{#1: #2}{\\par}\r\n';
  const env=staticArgumentEnvironment(preamble,'panel');
  const original='\\begin{panel}[Note]{Balance}\r\n  Keep both spaces.\r\n\\end{panel}';
  const slots=commandArguments(original,env);
  assert.equal(editCommandArguments(original,env,slots,[{present:false,value:''},{present:true,value:'Proof'}]),
    '\\begin{panel}{Proof}\r\n  Keep both spaces.\r\n\\end{panel}');
});
