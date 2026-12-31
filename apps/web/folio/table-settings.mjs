import {bounds,inside} from './model.mjs';
import {around,captionField,tableRules} from './ribbon-edits.mjs';
import {firstRowFormats} from '../latex/table-spans.mjs';
import {declarations} from './declarations.mjs';
import {gridStyle} from './parse.mjs';
import {tableStyleParts,writeTableStyle} from '../latex/table-styles.mjs';

const defaults={borderWidth:'0.4pt',arrayStretch:1,fontSize:'',tableScale:1};
function currentGrid(m){
  const [a,b]=bounds(m.selection),{part,block}=inside(m.doc,a);
  if(!block?.tableRange||!part||a<part.bodyFrom||b>part.bodyTo||
    !block.rows.some(row=>row.includes(part)))return;
  if(!block.tableAttrs&&!m.source.startsWith('\\begin{tabular}',block.tableRange.from))return;
  return block;
}

const unavailable={leftRule:null,middleVerticalRule:null,rightRule:null,verticalFirstRow:null,
  topRule:null,midRuleMode:null,bottomRule:null};

// A missing first-row rule is represented by one format override per cell.
// Never remove an authored span, even when it also spans just one column.
function firstRowEdits(m,t){
  const formats=firstRowFormats(t.columns);
  if(!formats||formats.length!==t.rows[0].length)return;
  const edits=[],s=m.source,edge=t.dividers[0]?.[0],start=t.rows[0][0].from;
  if(s.slice(t.bodyFrom,edge?.from??start).trim()||edge&&s.slice(edge.to,start).trim())return;
  for(const [i,cell] of t.rows[0].entries()){
    const prefix='\\multicolumn{1}{'+formats[i]+'}{';
    const from=cell.bodyFrom,to=cell.emptyTo??cell.bodyTo;
    if(cell.stacked||cell.runs.some(r=>r.type==='raw'))return;
    if(t.headerOverride){
      if(cell.columns!==1||s.slice(cell.from,from).trim()!==prefix||s.slice(to,cell.to).trim()!=='}')return;
      const open=from-prefix.length;
      if(!s.startsWith(prefix,open)||s[to]!=='}')return;
      if(!i&&t.rules[0]==='toprule'&&s[from]==='[')return;
      edits.push({from:open,to:from,insert:cell.afterControl?' ':''},{from:to,to:to+1,insert:''});
    }else{
      // TeX only accepts \multicolumn as the first token of a cell.
      // A hidden label or comment outside the visible runs must stay put.
      if(s.slice(cell.from,from).trim()||s.slice(to,cell.to).trim())return;
      edits.push({from,insert:prefix},{from:to,insert:'}',trailing:true});
    }
  }
  return edits;
}

function ruleSettings(m,t){
  // A leading opaque command could be additional inter-row material.
  if(t.fixedGrid&&!t.headerOverride||t.hasCline||t.dividers.some(d=>d.length!==1)||
     t.rows.some(row=>row[0].runs[0]?.type==='raw')||
     t.headerOverride&&!firstRowEdits(m,t))return unavailable;
  const vertical=[];
  for(let j=0;j<=t.align.length;j++){
    const slot=m.source.slice(t.columnRanges[j-1]?.to??t.columnFrom,t.columnRanges[j]?.from??t.columnTo).trim();
    vertical.push(slot===''?false:slot==='|'?true:null);
  }
  const n=t.rows.length;
  const horizontal=Array.from({length:n+1},(_,i)=>{
    const edge=t.dividers[i]?.[0];
    if(!edge)return false;
    return m.source.slice(edge.from,edge.to)==='\\'+t.rules[i]?true:null;
  });
  const inner=vertical.slice(1,-1),middle=horizontal.slice(1,-1);
  const uniform=values=>values.length&&values.every(v=>v===values[0])?values[0]:null;
  return {leftRule:vertical[0],rightRule:vertical.at(-1),middleVerticalRule:uniform(inner),
    verticalFirstRow:t.headerOverride?false:vertical.includes(true)&&firstRowEdits(m,t)?true:null,
    topRule:horizontal[0],bottomRule:horizontal.at(-1),
    midRuleMode:uniform(middle)===false?'none':middle[0]&&middle.slice(1).every(v=>v===false)?'first':
      uniform(middle)===true?'all':null};
}

function ruleEdit(m,t,key,value){
  const old=ruleSettings(m,t)[key];
  if(old==null||value===old)return;
  if(key==='midRuleMode'){
    if(!['none','first','all'].includes(value))return;
  }else if(typeof value!=='boolean')return;
  if(key==='verticalFirstRow')return around(m,firstRowEdits(m,t));
  const n=t.rows.length,book=t.rules.some(name=>name&&name!=='hline');
  const vertical=j=>{
    if(key===(j===0?'leftRule':j===t.align.length?'rightRule':'middleVerticalRule'))return value;
  };
  const horizontal=i=>{
    if(key!==(i===0?'topRule':i===n?'bottomRule':'midRuleMode'))return;
    const on=key==='midRuleMode'?value==='all'||value==='first'&&i===1:value;
    if(on===!!t.rules[i])return;
    return !on?null:!book?'hline':i===0?'toprule':i===n?'bottomrule':'midrule';
  };
  return tableRules(m,t,vertical,horizontal,book&&['topRule','bottomRule','midRuleMode'].includes(key));
}

export function tableSettings(m){
  const table=currentGrid(m);
  if(!table)return null;
  const result={...defaults};
  for(const key of Object.keys(defaults))result[key]=table.tableAttrs?.[key]??defaults[key];
  const caption=captionField(m,table,'tableCaption');
  return {...result,...ruleSettings(m,table),caption:caption?.value??null,
    captionEnabled:caption?.canDisable?!!table.caption:null};
}

function setting(key,value){
  switch(key){
    case 'borderWidth':if(['0.2pt','0.4pt','0.8pt','1pt'].includes(value))return value;break;
    case 'fontSize':if(['','small','footnotesize','scriptsize','10pt','9pt'].includes(value))return value;break;
    case 'arrayStretch':case 'tableScale':{
      if(!/^\d+(?:\.\d+)?$/.test(String(value)))return;
      const n=Number(value);
      if(key==='arrayStretch'?n>=0.5&&n<=3:n>=0.3&&n<=1.5)return n;
    }
  }
}

export function tableSettingEdit(m,key,value){
  const table=currentGrid(m);
  if(!table)return;
  if(Object.hasOwn(unavailable,key))return ruleEdit(m,table,key,value);
  if(key==='caption'||key==='captionEnabled'){
    const field=captionField(m,table,'tableCaption');
    if(!field)return;
    if(key==='captionEnabled'){
      if(typeof value!=='boolean'||!!table.caption===value)return;
      return field.apply('',value);
    }
    if(typeof value==='string'&&!/[\r\n\0]/.test(value)&&value!==field.value)return field.apply(value,true);
    return;
  }
  const next=setting(key,value);
  if(next===undefined||(table.tableAttrs?.[key]??defaults[key])===next)return;
  const {from,to}=table.tableRange;
  const source=m.source.slice(from,to),before=tableStyleParts(source);
  if(!before)return;
  const updated=writeTableStyle(source,key,next,m.eol);
  const after=updated&&gridStyle(updated,m.doc.inherited??declarations(m.source.slice(0,m.doc.from)));
  if(!after||before.body!==after.body)return;
  // Keep the grid, selections and any surrounding float/caption untouched.
  const edits=[];
  const prefix=updated.slice(0,after.from),suffix=updated.slice(after.to);
  if(prefix!==source.slice(0,before.from))edits.push({from,to:from+before.from,insert:prefix});
  if(suffix!==source.slice(before.to))edits.push({from:from+before.to,to,insert:suffix,trailing:true});
  return around(m,edits,key==='tableScale'&&next!==1?'graphicx':null);
}
