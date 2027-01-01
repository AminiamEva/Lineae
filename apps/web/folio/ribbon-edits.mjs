import {selectedBlocks,scopesAt,labelTaken} from './prose.mjs';
import {patch} from './operations.mjs';
import {parseMulticolumn,columnHeaderEdits} from '../latex/multicols.mjs';
import {inside,bounds,escapeText,guardInitial,literalBracket} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {classMatch} from '../latex/columns.mjs';
import {parseEnvironmentDefinitions} from '../latex/environment-definitions.mjs';
import {resolveTheoremDeclarations,packageDeclarations} from '../latex/packages.mjs';
import {documentOpening,skipTrivia,sourceStructure,staticCommands} from '../latex/source-structure.mjs';
import {referenceAt} from '../latex/reference-commands.mjs';
import {tableStyleParts,writeTableStyle} from '../latex/table-styles.mjs';

// Every edit lies outside the selected content. A trailing insertion at the
// caret belongs after it (e.g. a rule following an unterminated last row).
export function around(m,edits,pkg,next=m.selection){
  if(pkg){
    const at=m.doc.from?documentOpening(m.source):-1;
    if(at<0){
      if(!m.doc.inherited?.loaded?.has(pkg))return;
    }else if(!packageDeclarations(m.source.slice(0,at)).some(p=>p.scope==='document'&&p.name===pkg)){
      edits.unshift({from:at,insert:'\\usepackage{'+pkg+'}'+m.eol});
    }
  }
  const map=pos=>edits.reduce((n,{from,to=from,insert='',trailing})=>
    to<pos||to===pos&&!trailing?n+insert.length-(to-from):n,pos);
  const selection={anchor:map(next.anchor),head:map(next.head)};
  if(next.grid)selection.grid={anchor:map(next.grid.anchor),starts:new Set([...next.grid.starts].map(map))};
  return {edits,next:selection,preserveSourcePosition:true};
}

function currentTable(m){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  if(block?.type!=='table'||!part||!block.rows.some(row=>row.includes(part)))return;
  if(b<=part.bodyTo||m.selection.grid&&inside(m.doc,b).block===block)return block;
}

const modes=['grid','outer','horizontal','none'];
function borderMode(table){
  if(table.rules.includes('toprule'))return 'booktabs';
  if(table.columns.includes('|'))return table.columns.split('|').length>3?'grid':'outer';
  return table.rules.some(Boolean)?'horizontal':'none';
}

export function tableBorders(m,mode){
  const t=currentTable(m);
  const option=typeof mode==='object'&&mode;
  if(!t||t.fixedGrid||!option&&!modes.includes(mode)&&mode!=='booktabs')return;
  if(option){
    const n=t.rows.length;
    return tableRules(m,t,j=>option.field===(j===0?'leftRule':j===t.align.length?'rightRule':'middleVerticalRule')?option.value:undefined,
      i=>{
        if(option.field!==(i===0?'topRule':i===n?'bottomRule':'midRule'))return;
        const on=option.field==='midRule'?option.value==='all'||option.value==='first'&&i===1:option.value;
        const name=i===0?'toprule':i===n?'bottomrule':'midrule';
        return on?t.rules[i]??(t.rules.includes('toprule')?name:'hline'):null;
      },false);
  }
  const n=t.rows.length,book=mode==='booktabs';
  return tableRules(m,t,j=>mode==='grid'||mode==='outer'&&(j===0||j===t.align.length),
    i=>book?(i===0?'toprule':i===n?'bottomrule':i===1?'midrule':null):
      mode==='none'||mode==='outer'&&i>0&&i<n?null:'hline',book);
}

// Undefined means leave an authored edge alone. Null removes one rule.
export function tableRules(m,t,vertical,horizontal,book){
  const n=t.rows.length,s=m.source;
  if(t.dividers.some(d=>d.length!==1)||/\\cline\b/.test(s.slice(t.bodyFrom,t.bodyTo)))return;
  const edits=[];
  // Preserve column declarations (including >{...} and widths) verbatim.
  for(let j=0;j<=t.align.length;j++){
    const from=t.columnRanges[j-1]?.to??t.columnFrom,to=t.columnRanges[j]?.from??t.columnTo;
    const slot=s.slice(from,to);
    const bar=vertical(j);
    if(bar===undefined)continue;
    if(!bar&&/^\s*@\{\}\s*$/.test(slot))continue;
    if(!/^\s*\|?\s*$/.test(slot))return;
    if(bar!==slot.includes('|'))edits.push({from,to,insert:bar?'|'+slot:slot.replace('|','')});
  }
  for(let i=0;i<=n;i++){
    const rule=horizontal(i);
    if(rule===undefined)continue;
    const old=t.dividers[i]?.[0];
    // A booktabs thickness is not cell text. Conversely an ordinary leading
    // bracket must stay literal after adding a booktabs rule or removing a
    // separator immediately after a row break.
    const at=skipTrivia(s,old?.to??t.rowRanges[i-1]?.to??t.bodyFrom);
    if(s[at]==='['&&old&&t.rules[i]!=='hline')return;
    if(rule&&rule!=='hline'&&s[at]==='['||i>0&&old&&!rule&&['[','*'].includes(s[at]))
      edits.push({from:at,to:at+1,insert:guardInitial(s[at])});
    if(old){
      if(s.slice(old.from,old.to)!=='\\'+t.rules[i])return;
      if(rule!==t.rules[i])edits.push({...old,insert:rule?'\\'+rule:''});
    }else if(rule){
      const row=t.rowRanges[i-1],from=row?.to??t.bodyFrom;
      const end=row&&row.bodyTo===row.to?' \\\\':'';
      const gap=/^\s/.test(s.slice(from,from+1))?'':' ';
      edits.push({from,insert:end+'\\'+rule+gap,trailing:i===n});
    }
  }
  return around(m,edits,book?'booktabs':null);
}

// Style wrappers never own cell text. Keep the grid and any outer float
// byte-identical, including line endings, caption and selection direction.
export function tableStyle(m,t,key,value){
  if(key==='borderWidth'&&value&&(!/^\d+(?:\.\d+)?pt$/.test(value)||parseFloat(value)>100))return;
  const original=m.source.slice(t.styleFrom,t.styleTo);
  const next=writeTableStyle(original,key,value,m.eol);
  if(!next||next===original)return;
  const parts=tableStyleParts(next);
  if(!parts||parts.body!==m.source.slice(t.gridFrom,t.gridTo))return;
  const edits=[
    {from:t.styleFrom,to:t.gridFrom,insert:next.slice(0,parts.from)},
    {from:t.gridTo,to:t.styleTo,insert:next.slice(parts.to)},
  ].filter(e=>m.source.slice(e.from,e.to)!==e.insert);
  return around(m,edits,key==='tableScale'&&Number(value)!==1?'graphicx':null);
}

export function captionField(m,t,key){
  const src=m.source.slice(t.from,t.to),nl=m.eol;
  const caption=t.caption,float=src.startsWith('\\begin{table}');
  const labels=[];
  if(src.includes('\\label'))for(const token of sourceStructure(src,{groupMath:false})){
    if(token.value==='\\label')labels.push(t.from+token.index);
  }
  if(key==='tableLabel'){
    if(!float||!caption)return;
    const from=labels[0]??caption.to;
    const old=labels.length?referenceAt(m.source,from):null;
    const valid=/^[\p{L}\p{N}._:+/-]+$/u;
    if(labels.length&&(labels.length!==1||from!==skipTrivia(m.source,caption.to)||
      !old||!valid.test(old.key)||m.source.slice(old.keyFrom,old.keyTo)!==old.key))return;
    return {value:old?.key??'',apply(value){
      if(value&&!valid.test(value))return;
      if(value){
        if(labelTaken(m,value,from))return;
        if(old)return around(m,[{from:old.keyFrom,to:old.keyTo,insert:value}]);
      }else if(old&&m.source.slice(from,old.end).includes('%'))return;
      return around(m,[{from,to:old?.end??from,insert:value?'\\label{'+value+'}':''}]);
    }};
  }
  if(!caption&&labels.length)return;
  if(!float&&!/^\\begin\{tabularx?\}/.test(src)&&!(t.tableStyle&&t.styleFrom===t.from)&&!(t.tableAttrs&&t.tableRange.from===t.from))return;
  if(!float){
    for(let p=t.container;p;p=p.parent)
      if(['minipage','multicols','multicols*','figure','figure*','table','table*'].includes(p.name))return;
  }
  const text=caption&&m.source.slice(caption.from,caption.to);
  const value=caption?.runs.map(run=>run.text).join('')??'';
  if(text&&(!/^\\caption\{[ \t]*$/.test(m.source.slice(caption.from,caption.bodyFrom))||
    !/^[ \t]*\}$/.test(m.source.slice(caption.bodyTo,caption.to))||
    m.source.slice(caption.bodyFrom,caption.bodyTo)!==encodeSpaces(escapeText(value))))return;
  return {value,canDisable:!labels.length,apply(value,enabled=!!value.trim()){
    if(!enabled){
      if(!caption||labels.length)return;
      return around(m,[{from:caption.from,to:caption.to}]);
    }
    const insert=encodeSpaces(escapeText(value));
    if(caption)return around(m,[{from:caption.bodyFrom,to:caption.bodyTo,insert}]);
    const command='\\caption{'+insert+'}';
    if(!float)return around(m,[{from:t.from,insert:'\\begin{table}[htbp]'+nl+'\\centering'+nl},
      {from:t.to,insert:nl+command+nl+'\\end{table}'}]);
    const end=src.lastIndexOf('\\end{table}');
    if(end>=0)return around(m,[{from:t.from+end,insert:nl+command+nl}]);
  }};
}

export function tableAppearance(key,{m,t,transact,protectedText,focusPaper}){
  const table=currentTable(m);
  if(!table)return protectedText();
  const mode=borderMode(table);
  if(key==='booktabs')return transact(tableBorders(m,mode==='booktabs'?'horizontal':'booktabs'));
  const borders=key==='borders',width=key==='tableRuleWidth';
  const field=borders?{value:mode,apply:value=>tableBorders(m,value)}:
    width?{value:table.tableStyle?.borderWidth??'0.4pt',apply:value=>tableStyle(m,table,'borderWidth',value.trim())}:
      captionField(m,table,key);
  if(!field)return protectedText();
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),label=make('label'),input=make(borders?'select':'input');
  dialog.className='insert-dialog';dialog.dataset.kind=key;
  label.textContent=borders?t('Borders','边框'):width?t('Table rule width','表格线宽'):
    key==='tableLabel'?t('Table label','表格标签'):t('Table caption','表格题注');
  dialog.setAttribute('aria-label',label.textContent);
  if(borders){
    const options=[t('Grid','全部'),t('Outer','外框'),t('Horizontal','横线'),t('None','无')];
    modes.forEach((name,i)=>input.append(new Option(options[i],name)));
    if(mode==='booktabs')input.append(new Option(t('Booktabs','三线表'),mode));
  }
  input.value=field.value;
  label.append(input);
  const actions=make('div'),cancel=make('button'),apply=make('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=t('Apply','应用');
  actions.append(cancel,apply);form.append(label,actions);dialog.append(form);
  const {revision,selection}=m;
  form.onsubmit=e=>{
    e.preventDefault();
    if(m.revision!==revision||m.selection!==selection){dialog.close();return;}
    if(borders&&input.value==='booktabs')return dialog.close();
    const op=field.apply(input.value);
    if(!op){
      const duplicate=key==='tableLabel'&&labelTaken(m,input.value);
      input.setCustomValidity(duplicate?t('This label is already in use.','此标签已被使用。'):
        t('Check the value or edit this table in Source.','请检查输入或在源码中编辑此表格。'));
      input.reportValidity();return;
    }
    dialog.close();transact(op);
  };
  input.oninput=()=>input.setCustomValidity('');
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();input.focus();
}

function columnOwner(block){
  if(block?.prose)return block;
  for(let p=block?.container;p;p=p.parent)
    if(p.name==='multicols'||p.name==='multicols*')return p;
}

export function columnsAt(m,block){
  const owner=columnOwner(block);
  return owner&&parseMulticolumn(m.source.slice(owner.from,owner.to));
}

function plainParagraphs(blocks){
  return blocks.length>0&&blocks.every(p=>p.type==='paragraph'&&!p.wrapper&&!p.argument&&
    p.container===blocks[0].container);
}

export function columnsEdit(m,{count,starred=false}={}){
  if(!Number.isInteger(count)||count<1||count>20||typeof starred!=='boolean')return;
  const blocks=selectedBlocks(m),first=blocks[0],last=blocks.at(-1);
  if(!first)return;
  const [a,b]=bounds(m.selection);
  const owner=columnOwner(first);
  if(owner){
    const section=columnsAt(m,first);
    if(!section||columnOwner(last)!==owner)return;
    const {from}=owner;
    if(a<from+section.bodyFrom||b>from+section.closeFrom)return;
    if(count>1){
      const edits=columnHeaderEdits(section,{count,starred}).map(e=>
        ({from:from+e.from,to:from+e.to,insert:e.value}));
      return around(m,edits);
    }
    // Unwrap only a known header. Never strip an optional title, a comment
    // inside the header, or a break inside a command argument.
    if(section.preface!=null||section.premulticolsOverride!=null||
       section.source.slice(0,section.bodyFrom).includes('%'))return;
    // Removing either boundary must not fuse neighbouring paragraphs.
    const before=m.doc.blocks.findLast(p=>p.to<=from);
    const after=m.doc.blocks.find(p=>p.from>=owner.to);
    const gap=(p,start,end)=>p?.type==='paragraph'&&!p.wrapper&&
      /^[ \t]*(?:(?:\r\n?|\n)[ \t]*)?$/.test(m.source.slice(start,end))?m.eol.repeat(2):'';
    const start=from+section.bodyFrom,close=from+section.closeFrom;
    const edits=[{from,to:start,insert:gap(before,before?.to,from)},
      {from:close,to:owner.to,insert:gap(after,owner.to,after?.from)}];
    // Xe exposes native paragraphs while Lua exposes one block with prose.
    // Inspect the same top-level TeX tokens on either presentation.
    for(const token of staticCommands(section.body)){
      if(!/^\\(?:columnbreak|colbreak)$/.test(token.value))continue;
      const to=start+token.end;
      if(m.source[skipTrivia(m.source,to)]==='[')return;
      edits.push({from:start+token.index,to});
    }
    if(edits.length-2!==(section.body.match(/\\(?:columnbreak|colbreak)\b/g)??[]).length)return;
    return around(m,edits);
  }
  if(count===1||!plainParagraphs(blocks)||m.xe&&m.source[first.from]==='['||
      a<first.from&&m.source.slice(a,first.from).trim()||b>last.to&&m.source.slice(last.to,b).trim())return;
  const name=starred?'multicols*':'multicols';
  const body=first===last&&first.from===first.to?'\\strut{}':'';
  const edits=[{from:first.from,insert:'\\begin{'+name+'}{'+count+'}'+m.eol}];
  if(m.source[first.from]==='[')edits.push({from:first.from,to:first.from+1,insert:literalBracket});
  edits.push({from:last.to,insert:body+m.eol+'\\end{'+name+'}',trailing:true});
  return around(m,edits,'multicol');
}

export function columnBreak(m){
  const {anchor,head}=m.selection,{block,part}=inside(m.doc,head);
  if(anchor!==head||part?.type!=='paragraph'||part.argument||!columnsAt(m,block)||scopesAt(part,head)?.length!==0)return;
  const gap=m.eol.repeat(2),empty='\\strut{}';
  const left=head===part.bodyFrom?empty:'',right=head===part.bodyTo?empty:'';
  const lead=left+gap+'\\columnbreak'+gap;
  const at=Math.min(part.bodyTo,skipTrivia(m.source,head));
  if(at<part.bodyTo&&m.source[at]==='[')
    return patch(head,at+1,lead+m.source.slice(head,at)+literalBracket,at+lead.length);
  return patch(head,part.emptyTo??head,lead+right,at+lead.length);
}

export const theoremKinds=['theorem','proof','definition','lemma'];

export function canWrapTheorem(m,blocks=selectedBlocks(m)){
  // A leading bracket would be consumed as the environment's optional title.
  return !!m.doc.from&&!m.doc.inherited&&plainParagraphs(blocks)&&
    blocks.every(p=>!p.emptyTo&&p.runs.length)&&!['[','{'].includes(m.source[blocks[0].from]);
}

export function theoremEdit(m,kind){
  const blocks=selectedBlocks(m),first=blocks[0],last=blocks.at(-1);
  if(!theoremKinds.includes(kind)||!canWrapTheorem(m,blocks))return;
  const preamble=m.source.slice(0,m.doc.from),at=documentOpening(preamble);
  const cls=classMatch(preamble)?.name.trim();
  if(at<0||!['article','report','book','ctexart','ctexrep','ctexbook','amsart','amsbook','amsproc'].includes(cls))return;
  const {commands,definitions}=parseEnvironmentDefinitions(preamble);
  if(definitions.has(kind)||commands.has(kind)||commands.has('end'+kind))return;
  const open='\\begin{'+kind+'}',nl=m.eol;
  const edits=[{from:first.from,insert:open+nl},{from:last.to,insert:nl+'\\end{'+kind+'}',trailing:true}];
  if(kind==='proof'){
    const packages=packageDeclarations(preamble);
    if(packages.some(p=>p.name==='ntheorem'||p.name==='theorem'))return;
    return around(m,edits,cls.startsWith('ams')?null:'amsthm');
  }
  const declarations=resolveTheoremDeclarations(preamble,open);
  if(declarations.length)edits.unshift({from:at,insert:declarations.join(nl)+nl});
  return around(m,edits);
}
