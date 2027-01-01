import {footnoteBody,editPageNote} from './page-footnote.mjs';
import {bounds,caret,escapeText,inside} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {format,insertObject,patch,split} from './operations.mjs';
import {headingAt} from '../latex/headings.mjs';
import {classMatch} from '../latex/columns.mjs';
import {markOpen,selectedBlocks,withPackages,labelTaken} from './prose.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {textCommands} from '../latex/inline.mjs';
import {referenceAt,validKeys} from './parse.mjs';
import {serializeReference} from '../latex/reference-commands.mjs';
import {indexTarget} from '../latex/index-configuration.mjs';
import {indexTerm} from '../latex/package-print.mjs';
import {declarations} from './declarations.mjs';
import {attachReferenceChoices,localReferences} from './reference-choices.mjs';
import {attachCitationChoices} from './citation-choices.mjs';
import {sourceStructure,staticCommands} from '../latex/source-structure.mjs';
import {canInclude,commandOptions,includeCommand,includeEdit} from './command-options.mjs';

const shortcuts={
  emph:'italic',textsl:'italic',textsuperscript:'superscript',textsubscript:'subscript',fbox:'box',
  textrm:'roman',textsf:'sans',table:'table',find:'find',chapter:'chapter',paragraph:'heading4',
  center:'center',flushleft:'flushleft',flushright:'flushright',indentitem:'indent',outdentitem:'outdent',
  figure:'image',textnormal:'clear',
};
const xeShortcuts={settings:'settings',lstlisting:'lstlisting',
  theorem:'theorem',definition:'definition',proof:'proof',lemma:'lemma',
};
const fields={title:'title',author:'author',date:'date',outline:'outline',description:'desc',descriptionterm:'desc'};
const book=['frontmatter','mainmatter','backmatter'];
const plain=[...Object.keys(textCommands),'newline'];
const directives={toc:'tableofcontents',tableofcontents:'tableofcontents',appendix:'appendix',
  listoffigures:'listoffigures',listoftables:'listoftables',maketitle:'maketitle'};
const skips=['smallskip','medskip','bigskip'];
const refs=['ref','eqref','label','cite','pageref'];
const packageRefs={
  natbib:['citep','citet','citeauthor','citeyear'],
  biblatex:['parencite','textcite','autocite','footcite','citeauthor','citeyear'],
  hyperref:['autoref','nameref'],cleveref:['cref','Cref','cpageref','Cpageref'],
};
const packagedRefs=new Set(Object.values(packageRefs).flat());
const displayKeys=value=>value.replace(/\s*,\s*/g,', ');
const citations=new Set(['cite',...packageRefs.natbib,...packageRefs.biblatex]);
const keyList=name=>citations.has(name)||packageRefs.cleveref.includes(name);
function keyInput(cite,list,i=0,n=1,value=''){
  const suffix=n>1?' '+(i+1):'';
  const en=cite?'Citation keys':list?'Label keys':'Label key';
  const zh=cite?'文献键':'标签键';
  return [i?'key'+(i+1):'key',en+suffix,zh+suffix,value];
}
export function availableProseCommands({loaded,shadowed,m,project,preamble}){
  const extra=Object.entries(packageRefs).flatMap(([pkg,names])=>loaded?.has(pkg)?names:[]);
  if(!m?.xe){
    if(preamble&&/\\(?:make|new|renew)index\b/.test(preamble)&&indexTarget(preamble,'default'))extra.push('index');
    return [...new Set([...proseCommands,...extra])].filter(name=>!shadowed?.has(name));
  }
  preamble=project?.entry?.source??m?.source.slice(0,m.doc.from)??'';
  if(['book','ctexbook','amsbook'].includes(classMatch(preamble)?.name))extra.push(...book);
  if(m&&canInclude(m,project)){
    extra.push('input');
    if(!project.entry)extra.push('include');
  }
  if(loaded?.has('lipsum'))extra.push('lipsum');
  if((loaded?.has('makeidx')||loaded?.has('imakeidx'))&&
     [...staticCommands(preamble)].some(token=>token.value==='\\makeindex'))extra.push('index','printindex');
  return [...new Set([...proseCommands,...xeCommands,...extra])].filter(name=>!shadowed?.has(name)&&
    !(name==='lstlisting'&&!loaded?.has('listings'))&&!(name==='toc'&&shadowed?.has('tableofcontents')));
}

const wrapper=['raisebox','makebox','resizebox'];
const indexText=value=>typeof value==='string'&&value.trim()&&!/[{}\\#$%&^_~\r\n]/.test(value);
const parameters={
  index:[['text','Index entry','索引项','']],lipsum:[['range','Paragraph range','段落范围','1-7']],
  hspace:[['length','Width','宽度','1em']],
  vspace:[['length','Vertical space','垂直间距','6pt']],
  rule:[['width','Width','宽度','2em'],['height','Thickness','粗细','0.4pt']],
  raisebox:[['shift','Raise by','抬高','2pt']],
  makebox:[['width','Width','宽度','3em']],
  resizebox:[['width','Width','宽度','3em'],['height','Height','高度','!']],
  footnote:[['text','Footnote','脚注','']],
  ...Object.fromEntries(refs.map(name=>[name,[keyInput(citations.has(name),keyList(name))]])),
};
const xeCommands=[...Object.keys(xeShortcuts),...Object.keys(fields),'togglemarker','multicols','multicols*'];
export const proseCommands=[...Object.keys(shortcuts),...Object.keys(parameters).filter(k=>k!=='index'&&k!=='lipsum'),...Object.keys(directives),...plain,...skips,
  'indent','noindent','newpage','clearpage','par','hline'];

function dimension(value,positive=false){
  if(typeof value!=='string'||/[\r\n]/.test(value))return false;
  const px=texDimension(value);
  return px!=null&&Math.abs(px)<16384*96/72.27&&(!positive||px>0);
}

// Paragraph commands own their prefix, never a selected word. Keep the
// original order and trivia when changing a previous indentation decision.
function paragraph(m,name,amount){
  const blocks=selectedBlocks(m);
  if(!blocks.length||blocks.some(p=>p.type!=='paragraph'||p.wrapper||p.argument))return;
  const edits=[];
  for(const p of blocks){
    const old=p.indentation;
    const indentation=name==='indent'||name==='noindent';
    if(indentation&&old?.name===name)continue;
    const from=old?.from??p.from,to=indentation&&old?from+old.name.length+1:from;
    const insert='\\'+name+(name==='vspace'?'{'+amount+'}':indentation&&old?'':' ');
    edits.push({from,to,insert});
  }
  const map=at=>at+edits.reduce((d,e)=>d+(e.to<=at?e.insert.length+e.from-e.to:0),0);
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}

export function proseCommandEdit(m,name,values={}){
  const [a,b]=bounds(m.selection);
  if(name==='indent'||name==='noindent'||skips.includes(name))return paragraph(m,name);
  if(name==='vspace')return dimension(values.length)?paragraph(m,name,values.length):undefined;
  if(name==='par')return split(m);
  if(name==='toc'){
    // Remove only the marker directly before the current paper stop.
    const body=m.source.slice(m.doc.from,m.doc.to);
    for(const token of staticCommands(body)){
      if(token.value!=='\\tableofcontents')continue;
      const from=token.index+m.doc.from,to=token.end+m.doc.from;
      if(a===from&&b===to||a===b&&to<=a&&!m.source.slice(to,a).trim())
        return patch(from,to,'',a===from?a:a-(to-from));
    }
  }
  if(Object.hasOwn(directives,name)||book.includes(name)||name==='printindex'){
    if(a!==b)return;
    if(name==='maketitle'&&m.doc.from&&['article','report','book'].includes(classMatch(m.source)?.name)){
      const tokens=[...sourceStructure(m.source)];
      if(!tokens.some(t=>t.index<a&&t.value==='\\title')||
         tokens.some(t=>t.index>=m.doc.from&&t.index<m.doc.to&&t.value==='\\maketitle'))return;
    }
    const body='\\'+(directives[name]??name)+m.eol.repeat(2);
    return insertObject(m,body+'\\strut{}',false,body.length);
  }
  if(name==='newpage'||name==='clearpage'){
    if(a!==b)return;
    const prefix='\\'+name+m.eol;
    // A break requires a writable paragraph on its far side, even at EOF.
    const {part,block}=inside(m.doc,a);
    if(block?.type!=='paragraph'||block.wrapper||block.argument||part!==block||!part?.runs)return;
    if(a===part.bodyFrom)return patch(a,a,prefix);
    if(a===part.bodyTo)return patch(a,a,m.eol.repeat(2)+prefix+'\\strut{}',a+2*m.eol.length+prefix.length);
    const op=split(m);
    if(!op?.edits||op.edits.length!==1||op.edits[0].insert!==m.eol.repeat(2))return;
    op.edits[0].insert+=prefix;op.next=caret(op.next.head+prefix.length);
    return op;
  }
  if(wrapper.includes(name)){
    const {width,height,shift,text}=values;
    if(name==='raisebox'?!dimension(shift):!dimension(width,true))return;
    if(name==='resizebox'&&height!=='!'&&!dimension(height,true))return;
    const mark=name==='raisebox'?'raise:'+shift:name==='makebox'?'width:'+width:'resize:'+width+':'+height;
    let op;
    if(a!==b)op=format(m,mark);
    else{
      if(!text?.trim())return;
      const body=markOpen(mark)+encodeSpaces(escapeText(text))+'}';
      op=insertObject(m,body,true,body.length);
    }
    return name==='resizebox'?withPackages(m,op,['graphicx']):op;
  }
  if(a!==b)return;
  if(name==='newline'&&!m.xe){
    const {part}=inside(m.doc,a);
    if(part?.type==='paragraph'&&a===part.bodyFrom)return split(m,true);
  }
  let source;
  if(name==='label'&&validKeys(values.key,false)&&labelTaken(m,values.key.trim()))return;
  if(name==='footnote'||name==='footcite'){
    const {part,block}=inside(m.doc,a);
    // An insertion in a boxed cell or nested note prints the marker only.
    // An unprotected footnote in a running title breaks the auxiliary file.
    if(part?.argument||block?.type==='table'||block?.type==='heading'&&!block.starred&&
       headingAt(m.source,block.from,'paragraph')?.short==null)return;
  }
  if(name==='newline'&&inside(m.doc,a).part?.bodyFrom===a)
    source='\\hspace{0pt}\\newline{}';
  else if(plain.includes(name))source='\\'+name+'{}';
  else if(name==='hspace'&&dimension(values.length))source='\\hspace{'+values.length+'}';
  else if(name==='rule'&&dimension(values.width,true)&&dimension(values.height,true))
    source='\\rule{'+values.width+'}{'+values.height+'}';
  else if(name==='footnote'&&values.text?.trim())source='\\footnote{'+(m.xe?encodeSpaces(escapeText(values.text)):footnoteBody(values.text))+'}';
  else if(name==='index'&&!m.xe&&indexTerm(values.key)){
    const preamble=m.doc.inherited?.declarationPreamble??m.doc.declarationPreamble;
    if(!preamble||!indexTarget(preamble,'default')||declarations(preamble).shadowed?.has('index'))return;
    source='\\index{'+values.key+'}';
  }else if(name==='index'&&m.xe&&indexText(values.text))
    source='\\index{'+values.text.trim()+'}';
  else if(name==='lipsum'&&/^[1-9]\d{0,3}(?:-[1-9]\d{0,3})?$/.test(values.range)){
    const [first,last=first]=values.range.split('-').map(Number);
    if(first>last)return;
    source='\\lipsum['+values.range+']';
  }
  else if((refs.includes(name)||packagedRefs.has(name))&&validKeys(values.key,keyList(name)))
    source='\\'+name+'{'+values.key.trim()+'}';
  if(!source)return;
  const op=insertObject(m,source,true,source.length);
  return name==='eqref'?withPackages(m,op,['amsmath']):op;
}

// Change just the selected invocation. The shared serializer keeps the
// original star, notes, key separators, comments and line endings.
export function editReference(m,target,values){
  const ref=referenceAt(m.source,target);
  if(!ref||m.selection.anchor!==target.from||m.selection.head!==target.to||values.length!==ref.fields.length)return;
  if(ref.kind==='index'?!indexTerm(values[0]):values.some((value,i)=>!validKeys(value,ref.fields[i].list)))return;
  if(ref.kind==='label'&&labelTaken(m,values[0].trim(),target.from))return;
  const args=ref.kind==='index'?values:values.map((v,i)=>v===displayKeys(ref.args[i])?ref.args[i]:v.trim());
  const insert=serializeReference({...ref,args},ref.kind);
  return patch(target.from,target.to,insert);
}

export function indexEdit(m,target,value){
  if(target?.type!=='raw'||target.shadowed||target.arguments||
      m.selection.anchor!==target.from||m.selection.head!==target.to)return;
  const {run}=inside(m.doc,target.from);
  if(run!==target)return;
  const call=m.source.slice(target.from,target.to);
  const text=call.slice(7,-1);
  if(!call.startsWith('\\index{')||!call.endsWith('}')||!indexText(text))return;
  if(value==null)return text;
  if(!indexText(value))return;
  return patch(target.from+7,target.to-1,value.trim(),target.from+8+value.trim().length);
}

export function runProseCommand(name,{m,project,layout,t,focusPaper,transact,action,protectedText,editFragment},target){
  if(name==='footnote'&&!m.xe&&layout)
    return editPageNote({m,layout,t,focusPaper,transact,protectedText,proseCommandEdit,editFragment},target);
  if(m.xe&&Object.hasOwn(xeShortcuts,name))return action(xeShortcuts[name]);
  if(Object.hasOwn(fields,name))return action('ribbonField',fields[name]);
  if(name==='togglemarker')return action('listFormat','切换标记');
  if(name==='multicols'||name==='multicols*')return action('columns',{count:2,starred:name.endsWith('*')});
  if(m.xe&&name==='label'&&!target){
    const {block}=inside(m.doc,m.selection.head);
    if(block?.type==='heading')return action('ribbonField','headingLabel');
    if(block?.type==='math')return action('ribbonField','equationLabel');
  }
  const chooseLabel=name==='refs';
  if(chooseLabel)name='ref';
  if(Object.hasOwn(shortcuts,name))return action(shortcuts[name]);
  if(name==='hline')return inside(m.doc,m.selection.head).block?.type==='table'?action('hline'):action('rule');
  const selected=m.selection.head!==m.selection.anchor;
  const currentIndex=m.xe&&target&&name==='index'&&indexEdit(m,target);
  const including=includeCommand(name);
  const ref=target&&referenceAt(m.source,target);
  if(target&&!currentIndex&&(!ref||ref.command!==name||m.selection.anchor!==target.from||m.selection.head!==target.to))return protectedText();
  const packaged=packagedRefs.has(name);
  if(!ref&&!packaged&&!including&&!Object.hasOwn(parameters,name)){
    const op=proseCommandEdit(m,name);
    return op?.edits?.length===0?focusPaper():transact(op);
  }
  if(selected&&!ref&&!currentIndex&&!wrapper.includes(name)&&name!=='vspace')return protectedText();
  const controls=name==='index'&&!m.xe?[['key','Index entry','索引词条',ref?.key??'']]:
    ref?ref.fields.map(({list},i)=>keyInput(ref.kind==='cite',list,i,ref.fields.length,
    displayKeys(ref.args[i]))):
    including?[['path','TeX file','TeX 文件']]:
    packaged?[keyInput(citations.has(name),keyList(name))]:parameters[name].slice();
  if(currentIndex)controls[0]=[...controls[0].slice(0,3),currentIndex];
  if(wrapper.includes(name)&&!selected)controls.push(['text','Text','文字','']);
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),heading=make('h2'),error=make('p');
  dialog.className='insert-dialog';dialog.dataset.kind=name;
  heading.textContent='\\'+name;dialog.setAttribute('aria-label',heading.textContent);
  dialog.append(form);form.append(heading);
  const labels=chooseLabel&&!m.xe?localReferences(m.source,m.doc.from,m.doc.to):null;
  const local=labels?.filter(item=>!item.duplicate).map(item=>item.key)??[];
  const select=including||chooseLabel&&(m.xe||local.length>0);
  const optionsKind=!m.xe?null:including?name:ref?.kind==='cite'||citations.has(name)?'cite':
    name!=='label'&&(ref?.kind==='ref'||packaged||refs.includes(name))?'ref':null;
  const options=optionsKind&&!select?make('datalist'):null;
  if(options){options.id='folio-reference-choices';form.append(options);}
  let choices;
  for(const [key,en,zh,initial] of controls){
    const label=make('label'),input=make(select?'select':'input');
    for(const value of local)input.add(new Option(value,value));
    label.textContent=t(en,zh);
    if(!select)input.value=initial;
    if(options)input.setAttribute('list',options.id);
    input.name=key;input.required=true;input.autocomplete='off';input.spellcheck=false;
    label.append(input);form.append(label);
  }
  const buttons=make('div'),cancel=make('button'),apply=make('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=ref||currentIndex?t('Apply','应用'):t('Insert','插入');
  error.hidden=true;error.setAttribute('role','alert');
  buttons.append(cancel,apply);form.append(error,buttons);
  const {revision,selection}=m;
  const stale=()=>revision!==m.revision||m.selection!==selection||project?.current?.()===false;
  if(optionsKind){
    if(select)apply.disabled=true;
    const control=form.querySelector('select');
    commandOptions(m,project,optionsKind).catch(()=>new Map()).then(result=>{
      if(!dialog.open||stale())return;
      choices=result;
      for(const [key,title] of choices){
        const item=new Option(including?title:key,key);
        if(!select&&title)item.label=title;
        (options??control).append(item);
      }
      if(select&&choices.size)apply.disabled=false;
      if(select&&!choices.size){
        error.textContent=including?t('No eligible TeX files.','没有可引用的 TeX 文件。'):t('No labels found.','未找到标签。');
        error.hidden=false;
      }
    });
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(stale()){dialog.close();return;}
    const values=Object.fromEntries(new FormData(form));
    const op=including?includeEdit(m,name,values.path,choices):
      currentIndex?indexEdit(m,target,values.text):
      ref?editReference(m,target,controls.map(([key])=>values[key])):proseCommandEdit(m,name,values);
    if(!op){
      if(name==='index'){
        error.textContent=t('Enter a plain entry or sort key@entry.','请输入纯文本词条，或用“排序键@词条”。');
      }else if(including){
        error.textContent=t('Select a project file at a writable paragraph.','请在可编辑段落中选择工程文件。');
      }else if(name==='label'&&labelTaken(m,values.key.trim(),target?.from)){
        error.textContent=t('This label is already in use.','此标签已被使用。');
      }else if(ref||packaged||refs.includes(name)){
        error.textContent=(ref?.fields[0].list??keyList(name))?
          t('Separate keys with commas.','请用逗号分隔各个键。'):t('Enter one key without spaces.','请输入一个不含空格的键。');
      }else error.textContent=t('Check the text and lengths (e.g. 2pt or 1em).','请检查文字和长度，例如 2pt 或 1em。');
      error.hidden=false;return;
    }
    dialog.close();transact(op);
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();
  const first=form.querySelector('input,select');first.focus();first.select?.();
  if(m.xe)return;
  if(citations.has(name))void attachCitationChoices({m,project,t,transact,dialog,form,first,error});
  else if(name==='ref'||name==='eqref')void attachReferenceChoices({m,project,name,first,dialog,labels});
}
