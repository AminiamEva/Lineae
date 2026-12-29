import {inside,bounds,escapeText} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {documentOpening} from '../latex/source-structure.mjs';

// Every edit lies outside the selected content. A trailing insertion at the
// caret belongs after it (e.g. a rule following an unterminated last row).
function around(m,edits,pkg){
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
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)},preserveSourcePosition:true};
}

function currentTable(m){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  if(block?.type==='table'&&part&&block.rows.some(row=>row.includes(part))&&b<=part.bodyTo)return block;
}

const modes=['grid','outer','horizontal','none'];
function borderMode(table){
  if(table.rules.includes('toprule'))return 'booktabs';
  if(table.columns.includes('|'))return table.columns.split('|').length>3?'grid':'outer';
  return table.rules.some(Boolean)?'horizontal':'none';
}

export function tableBorders(m,mode){
  const t=currentTable(m);
  if(!t||!modes.includes(mode)&&mode!=='booktabs')return;
  const n=t.rows.length,s=m.source;
  if(t.dividers.some(d=>d.length!==1)||/\\cline\b/.test(s.slice(t.bodyFrom,t.bodyTo)))return;
  const edits=[];
  const book=mode==='booktabs';
  // Preserve column declarations (including >{...} and widths) verbatim.
  for(let j=0;j<=t.align.length;j++){
    const from=t.columnRanges[j-1]?.to??t.columnFrom,to=t.columnRanges[j]?.from??t.columnTo;
    const slot=s.slice(from,to);
    const bar=mode==='grid'||mode==='outer'&&(j===0||j===t.align.length);
    if(!bar&&/^\s*@\{\}\s*$/.test(slot))continue;
    if(!/^\s*\|?\s*$/.test(slot))return;
    if(bar!==slot.includes('|'))edits.push({from,to,insert:bar?'|'+slot:slot.replace('|','')});
  }
  for(let i=0;i<=n;i++){
    const rule=book?(i===0?'toprule':i===n?'bottomrule':i===1?'midrule':null):
      mode==='none'||mode==='outer'&&i>0&&i<n?null:'hline';
    const old=t.dividers[i]?.[0];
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

export function captionField(m,t,key){
  const src=m.source.slice(t.from,t.to),nl=m.eol;
  const caption=t.caption,float=src.startsWith('\\begin{table}');
  if(key==='tableLabel'){
    if(!float||!caption)return;
    const labels=[...src.matchAll(/\\label\b/g)];
    const at=caption.to;
    const old=/^\s*\\label\{([\p{L}\p{N}._:+/-]+)\}/u.exec(m.source.slice(at,t.to));
    if(labels.length!==(old?1:0))return;
    return {value:old?.[1]??'',apply(value){
      if(value&&!/^[\p{L}\p{N}._:+/-]+$/u.test(value))return;
      const from=at+(old?old[0].indexOf('\\'):0);
      return around(m,[{from,to:at+(old?.[0].length??0),insert:value?'\\label{'+value+'}':''}]);
    }};
  }
  if(!caption&&/\\label\b/.test(src))return;
  if(!float&&!/^\\begin\{tabularx?\}/.test(src))return;
  const text=caption&&m.source.slice(caption.from,caption.to);
  const value=caption?.runs.map(run=>run.text).join('')??'';
  if(text&&text!=='\\caption{'+encodeSpaces(escapeText(value))+'}')return;
  return {value,apply(value){
    if(!value.trim()&&(!caption||/\\label\b/.test(src)))return;
    const command=value.trim()?'\\caption{'+encodeSpaces(escapeText(value))+'}':'';
    if(caption)return around(m,[{from:caption.from,to:caption.to,insert:command}]);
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
  const borders=key==='borders';
  const field=borders?{value:mode,apply:value=>tableBorders(m,value)}:captionField(m,table,key);
  if(!field)return protectedText();
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),label=make('label'),input=make(borders?'select':'input');
  dialog.className='insert-dialog';dialog.dataset.kind=key;
  label.textContent=borders?t('Borders','边框'):key==='tableLabel'?t('Table label','表格标签'):t('Table caption','表格题注');
  dialog.setAttribute('aria-label',label.textContent);
  if(borders){
    const options=[t('Grid','全部'),t('Outer','外框'),t('Horizontal','横线'),t('None','无')];
    modes.forEach((name,i)=>input.append(new Option(options[i],name)));
  }
  input.value=field.value;
  if(borders&&mode==='booktabs')input.value='horizontal';
  label.append(input);
  const actions=make('div'),cancel=make('button'),apply=make('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=t('Apply','应用');
  actions.append(cancel,apply);form.append(label,actions);dialog.append(form);
  const {revision,selection}=m;
  form.onsubmit=e=>{
    e.preventDefault();
    if(m.revision!==revision||m.selection!==selection){dialog.close();return;}
    const op=field.apply(input.value);
    if(!op){input.setCustomValidity(t('Check the value or edit this table in Source.','请检查输入或在源码中编辑此表格。'));input.reportValidity();return;}
    dialog.close();transact(op);
  };
  input.oninput=()=>input.setCustomValidity('');
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();input.focus();
}
