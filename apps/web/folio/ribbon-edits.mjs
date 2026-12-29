import {asParagraphs,selectedBlocks,scopesAt} from './prose.mjs';
import {patch} from './operations.mjs';
import {parseMulticolumn,columnHeaderEdits} from '../latex/multicols.mjs';
import {inside,bounds,escapeText,literalBracket} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {classMatch} from '../latex/columns.mjs';
import {parseEnvironmentDefinitions} from '../latex/environment-definitions.mjs';
import {resolveTheoremDeclarations,packageDeclarations} from '../latex/packages.mjs';
import {documentOpening,skipTrivia,sourceStructure} from '../latex/source-structure.mjs';
import {referenceAt} from '../latex/reference-commands.mjs';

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
  if(!t||t.fixedGrid||!modes.includes(mode)&&mode!=='booktabs')return;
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
    const first=t.rows[i]?.[0];
    // Both a row break and a booktabs rule can consume a following [..].
    if(first&&!first.stacked&&s[first.bodyFrom]==='['&&(rule&&book||!rule&&i&&old))
      edits.push({from:first.bodyFrom,to:first.bodyFrom+1,insert:literalBracket});
    if(first&&!first.stacked&&s[first.bodyFrom]==='*'&&!rule&&i&&old)
      edits.push({from:first.bodyFrom,to:first.bodyFrom+1,insert:'{*}'});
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
  const labels=[];
  for(const token of sourceStructure(src,{groupMath:false})){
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
        for(const token of sourceStructure(m.source,{groupMath:false})){
          if(token.value==='\\label'&&token.index!==from&&referenceAt(m.source,token.index)?.key===value)return;
        }
        if(old)return around(m,[{from:old.keyFrom,to:old.keyTo,insert:value}]);
      }else if(old&&m.source.slice(from,old.end).includes('%'))return;
      return around(m,[{from,to:old?.end??from,insert:value?'\\label{'+value+'}':''}]);
    }};
  }
  if(!caption&&labels.length)return;
  if(!float&&!/^\\begin\{tabularx?\}/.test(src))return;
  const text=caption&&m.source.slice(caption.from,caption.to);
  const value=caption?.runs.map(run=>run.text).join('')??'';
  if(text&&(!/^\\caption\{[ \t]*$/.test(m.source.slice(caption.from,caption.bodyFrom))||
    !/^[ \t]*\}$/.test(m.source.slice(caption.bodyTo,caption.to))||
    m.source.slice(caption.bodyFrom,caption.bodyTo)!==encodeSpaces(escapeText(value))))return;
  return {value,apply(value){
    if(!value.trim()){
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

function columnsAt(m,block){
  return block?.prose&&parseMulticolumn(m.source.slice(block.from,block.to));
}

// Xe also projects paragraphs in environment bodies and \intertext arguments.
// A new environment can wrap only sibling blocks with their own source range.
function canWrap(blocks){
  return blocks.every(p=>p.type==='paragraph'&&!p.wrapper&&!p.argument&&p.container===blocks[0].container);
}

export function columnsEdit(m,{count,starred=false}={}){
  if(!Number.isInteger(count)||count<1||count>20||typeof starred!=='boolean')return;
  const blocks=selectedBlocks(m),first=blocks[0],last=blocks.at(-1);
  if(!first)return;
  const [a,b]=bounds(m.selection);
  const section=first===last&&columnsAt(m,first);
  if(section){
    const {from}=first;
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
    const {lead,tail}=asParagraphs(m,first,'');
    const edits=[{from,to:from+section.bodyFrom,insert:lead},{from:from+section.closeFrom,to:first.to,insert:tail}];
    for(const p of first.prose){
      for(const run of p.runs??[]){
        if(run.type!=='raw'||run.scopes?.length)continue;
        const text=m.source.slice(run.from,run.to);
        if(!/^\\(?:columnbreak|colbreak)$/.test(text))continue;
        if(/^\s*\[/.test(m.source.slice(run.to)))return;
        edits.push({from:run.from,to:run.to});
      }
    }
    if(edits.length-2!==(section.body.match(/\\(?:columnbreak|colbreak)\b/g)??[]).length)return;
    return around(m,edits);
  }
  if(count===1||!canWrap(blocks)||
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
  if(anchor!==head||part?.type!=='paragraph'||!columnsAt(m,block)||scopesAt(part,head)?.length!==0)return;
  const gap=m.eol.repeat(2),empty='\\strut{}';
  const left=head===part.bodyFrom?empty:'',right=head===part.bodyTo?empty:'';
  const lead=left+gap+'\\columnbreak'+gap;
  const at=Math.min(part.bodyTo,skipTrivia(m.source,head));
  if(at<part.bodyTo&&m.source[at]==='[')
    return patch(head,at+1,lead+m.source.slice(head,at)+literalBracket,at+lead.length);
  return patch(head,part.emptyTo??head,lead+right,at+lead.length);
}

export const theoremKinds=['theorem','proof','definition','lemma'];

export function theoremEdit(m,kind){
  if(!theoremKinds.includes(kind)||!m.doc.from||m.doc.inherited)return;
  const blocks=selectedBlocks(m),first=blocks[0],last=blocks.at(-1);
  if(!first||!canWrap(blocks)||blocks.some(p=>p.emptyTo||!p.runs.length))return;
  // A leading bracket would be consumed as the environment's optional title.
  if(m.source[first.from]==='['||m.source[first.from]==='{')return;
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
