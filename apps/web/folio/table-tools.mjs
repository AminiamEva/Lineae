import {inside,bounds,caret,literalBracket,tableEdit} from './model.mjs';
import {tableAction,format} from './operations.mjs';
import {clearStyle} from './prose.mjs';
import {mappedCells,selectedCells} from './table-paste.mjs';
import {resizeEdit} from './table-resize.mjs';
import {paragraphPrefix,distributeFittedColumns,fittedWidths,alignFittedColumn} from './table-columns.mjs';
import {around,captionField,tableStyle,tableBorders} from './ribbon-edits.mjs';
import {readPageSetup,pageMetrics,xeLengthSp} from '../latex/geometry.mjs';
import {readGlobalColumns} from '../latex/columns.mjs';
import {readMulticolumnConfiguration} from '../latex/multicols.mjs';
import {mergeTableSourceCells,mergeTableSourceRows,splitTableSourceCell,splitTableSourceRowspan} from '../latex/tabularx.mjs';

// Apply one existing text operation per selected cell, never a wrapper
// across & or \\. Preserve the rectangular selection in the new coordinates.
export function formatCells(m,layout,key){
  const {grid,anchor,head}=m.selection;
  if(!grid||!['bold','italic','mono','clear'].includes(key))return;
  const cells=selectedCells(m,layout)?.flat();
  if(!cells||cells.some(c=>c.stacked||c.runs.some(r=>r.type!=='text')))return;
  const marked=c=>c.runs.every(r=>r.marks?.includes(key));
  const clear=key==='clear'||cells.every(marked);
  const edits=[],starts=new Set();
  let shift=0,corner;
  for(const c of cells){
    const {bodyFrom:a,bodyTo:b}=c;
    let start=a+shift;
    if(a<b&&(clear||!marked(c))){
      const active={...m,selection:{anchor:a,head:b}};
      const op=clear?clearStyle(active,key==='clear'?'all':key):format(active,key);
      if(!op)return;
      if(op.edits[0]?.from===a&&op.edits[0].insert.startsWith(' '))start++;
      for(const edit of op.edits){
        if(edit.from<a||edit.to>b)return;
        edits.push(edit);
        shift+=edit.insert.length-(edit.to-edit.from);
      }
    }
    starts.add(start);
    if(grid.anchor>=a&&grid.anchor<=b)corner=start;
  }
  if(!edits.length||corner==null)return;
  const first=starts.values().next().value,last=cells.at(-1).bodyTo+shift;
  const next=anchor<head?{anchor:first,head:last}:{anchor:last,head:first};
  return {edits,next:{...next,grid:{anchor:corner,starts}}};
}

// A cell gesture can only refer to cells of the same table. Never convert a
// selection extending into the caption or an adjoining paragraph.
function target(m){
  const [a,b]=bounds(m.selection);
  const {block:t,part:first}=inside(m.doc,a),{part:last,block:end}=inside(m.doc,b);
  if(t?.type!=='table'||end!==t||!first||!last)return;
  const top=t.rows.findIndex(row=>row.includes(first)),bottom=t.rows.findIndex(row=>row.includes(last));
  if(top<0||bottom<top||first.covered||last.covered)return;
  const left=t.rows[top].indexOf(first),right=t.rows[bottom].indexOf(last);
  const horizontal=top===bottom&&left<right;
  const vertical=top<bottom&&left===right&&!t.fixedGrid&&!t.rules.slice(top+1,bottom+1).some(Boolean);
  const merge=(horizontal||vertical)&&a===first.bodyFrom&&b===last.bodyTo&&!t.hasCline;
  return {t,top,bottom,left,right,first,merge,horizontal,single:first===last,
    split:first===last&&(first.columns>1||first.rowspan>1)};
}

const noRules=(t,j)=>'\\multicolumn{1}{'+t.align[j]+'}{';
function fitColumns(m,t,layout,on){
  let width;
  if(on){
    // Prefer the actual column hbox, not the size of the visible cells.
    width=layout?.lines.find(line=>line.block===t)?.tableWidthPt;
    if(width==null){
      if(!m.doc.from)return;
      const preamble=m.source.slice(0,m.doc.from),engine=m.xe?'xelatex':'lualatex';
      const page=pageMetrics(readPageSetup(preamble,engine));
      width=(xeLengthSp(page.width)-xeLengthSp(page.margins.left)-xeLengthSp(page.margins.right))/65536;
      if(readGlobalColumns(preamble,engine)===2)
        width=(width-readMulticolumnConfiguration(preamble).px.columnsep*72.27/96)/2;
    }
    const rules=(t.columns.match(/\|/g)??[]).length;
    width=Math.floor(((width/(t.tableStyle?.tableScale??1)-rules*parseFloat(t.tableStyle?.borderWidth??'.4'))/t.align.length-12)*100)/100;
    if(!(width>=1&&width<=16000))return;
  }
  const edits=t.columnRanges.map(({from,to},i)=>({from,to,
    insert:on?paragraphPrefix[t.align[i]]+'p{'+width.toFixed(2)+'pt}':t.align[i]}));
  return around(m,edits,on&&t.align.some(a=>a!=='l')?'array':null);
}

function ruleOptions(m,t){
  const s=m.source;
  if(t.hasCline||t.dividers.some(d=>d.length!==1))return {};
  const slots=Array.from({length:t.align.length+1},(_,i)=>
    s.slice(t.columnRanges[i-1]?.to??t.columnFrom,t.columnRanges[i]?.from??t.columnTo).trim());
  const simple=t.columnRanges.every(({from,to})=>to===from+1&&/[lcr]/.test(s[from]));
  const first=t.rows[0];
  const hidden=simple&&slots.includes('|')&&first.every((c,j)=>c.columns===1&&!c.rowspan&&
    s.slice(c.from,c.bodyFrom).trimStart()===noRules(t,j)&&s.slice(c.bodyTo,c.to).trimEnd()==='}');
  if(t.fixedGrid)return hidden?{verticalFirstRow:false}:{};
  const result={topRule:!!t.rules[0],bottomRule:!!t.rules[t.rows.length]};
  if(t.rows.length>1){
    const middle=t.rules.slice(1,t.rows.length).filter(Boolean);
    result.midRule=!middle.length?'none':middle.length===1&&t.rules[1]?'first':'all';
  }
  if(slots.every(s=>s===''||s==='|')){
    result.leftRule=!!slots[0];
    result.rightRule=!!slots.at(-1);
    if(slots.length>2)result.middleVerticalRule=slots.slice(1,-1).every(Boolean);
    if(simple&&slots.some(Boolean)&&first.every(c=>!c.stacked&&c.bodyFrom<c.bodyTo))result.verticalFirstRow=true;
    const fit=!!fittedWidths(t);
    if(!t.stretch&&(simple||fit))result.fitPage=fit;
  }
  return result;
}

// Parsed table blocks are immutable, and reused while only the caret moves.
// Caption inspection tokenizes the grid, so do it once per block.
const appearances=new WeakMap();
export function tableTools(m){
  const selection=target(m);
  if(!selection)return null;
  const {merge,split,t,single}=selection;
  if(!single)return {merge,split,fixedGrid:!!t.fixedGrid,regularSpans:t.regularSpans};
  if(appearances.has(t))return {merge,split,...appearances.get(t)};
  const style=m.source.startsWith('\\begin{tabular}',t.gridFrom);
  const caption=captionField(m,t,'tableCaption');
  const attrs=t.tableStyle??{};
  const props={style,fixedGrid:!!t.fixedGrid,regularSpans:t.regularSpans,
    ...ruleOptions(m,t),
    ...(caption&&{captionEnabled:!!t.caption,captionInput:caption.value}),
    ...(style&&{ruleWidth:attrs.borderWidth??'0.4pt',scale:String(attrs.tableScale??1),
      fontSize:attrs.fontSize??'',arrayStretch:String(attrs.arrayStretch??1)})};
  appearances.set(t,props);
  return {merge,split,...props};
}

function appearance(m,t,field,value,layout){
  const current=tableTools(m)?.[field];
  if(current==null||value===current||typeof value!==typeof current)return;
  if(field==='captionInput'||field==='captionEnabled'){
    const caption=captionField(m,t,'tableCaption');
    return field==='captionInput'?caption?.apply(value,true):caption?.apply('',value);
  }
  if(field==='ruleWidth')return tableStyle(m,t,'borderWidth',value);
  if(field==='fontSize'&&['','small','footnotesize','scriptsize','9pt','10pt'].includes(value))
    return tableStyle(m,t,field,value);
  if(field==='arrayStretch'&&Number(value)>=.5&&Number(value)<=3)return tableStyle(m,t,field,Number(value));
  if(field==='scale'&&Number(value)>=.3&&Number(value)<=1.5)return tableStyle(m,t,'tableScale',Number(value));
  if(field==='fitPage')return fitColumns(m,t,layout,value);
  if(field==='verticalFirstRow'){
    const edits=t.rows[0].flatMap((c,j)=>{
      const prefix=noRules(t,j);
      if(!value)return [{from:c.bodyFrom,insert:prefix},{from:c.bodyTo,insert:'}',trailing:true}];
      const gap=c.afterControl&&/^[\p{L}@]/u.test(m.source.slice(c.bodyFrom,c.bodyFrom+2))?' ':'';
      const cells=[{from:c.bodyFrom-prefix.length,to:c.bodyFrom,insert:gap},{from:c.bodyTo,to:c.bodyTo+1}];
      if(!j&&t.rules[0]&&t.rules[0]!=='hline'&&m.source[c.bodyFrom]==='[')
        cells.push({from:c.bodyFrom,to:c.bodyFrom+1,insert:literalBracket});
      return cells;
    });
    return around(m,edits);
  }
  if(['leftRule','rightRule','middleVerticalRule','topRule','bottomRule'].includes(field)||
    field==='midRule'&&['none','first','all'].includes(value))return tableBorders(m,{field,value});
}

// The preamble and column specification precede every selected cell.
// Column edits therefore translate all of the rectangle by the same amount.
function beforeGrid(m,edits,pkg){
  const op=around(m,edits,pkg);
  const {grid,anchor}=m.selection;
  if(op&&grid){
    const delta=op.next.anchor-anchor;
    op.next.grid=delta?{anchor:grid.anchor+delta,starts:new Set([...grid.starts].map(p=>p+delta))}:grid;
  }
  return op;
}

export function tableCommand(m,{field,value}={},layout){
  if(field==='resize')return resizeEdit(m,layout,value);
  if(field==='align'){
    const [from,to]=bounds(m.selection),{block}=inside(m.doc,from);
    const align=({flushleft:'left',center:'center',flushright:'right'})[value];
    if(!align||block?.type!=='table')return;
    if(from===block.from&&to===block.to){
      const op=tableStyle(m,block,'align',align);
      if(!op)return;
      const end=to+op.edits.reduce((delta,e)=>delta+e.insert.length-(e.to-e.from),0);
      op.next=m.selection.anchor===from?{anchor:from,head:end}:{anchor:end,head:from};
      return op;
    }
    if(m.selection.grid){
      const row=selectedCells(m,layout)?.[0];
      if(!row||block.fixedGrid)return;
      const {left,right}=target(m);
      const action=align+'Cell';
      if(fittedWidths(block)){
        const op=alignFittedColumn(block,left,action,from,right);
        if(op)return beforeGrid(m,op.edits,op.array?'array':null);
        return;
      }
      const edits=[];
      for(const cell of row){
        const op=tableEdit(m.source,block,cell,action,m.eol);
        if(!op)return;
        edits.push(...op.edits);
      }
      return beforeGrid(m,edits);
    }
    if(!target(m)?.single)return;
    return tableAction(m,align+'Cell');
  }
  const selection=target(m);
  if(!selection)return;
  const {t,top,bottom,left,right,merge,horizontal,split}=selection;
  if(field==='distribute'){
    const op=distributeFittedColumns(t);
    if(op)return beforeGrid(m,[op]);
    return;
  }
  if(field!=='merge'&&field!=='split')return appearance(m,t,field,value,layout);
  const start=t.gridFrom,end=t.gridTo;
  if(start==null)return;
  const source=m.source.slice(start,end);
  let change;
  if(field==='merge'&&merge){
    if(m.selection.grid&&!selectedCells(m,layout))return;
    const cells=horizontal?t.rows[top].slice(left,right+1):t.rows.slice(top,bottom+1).map(row=>row[left]);
    const covered=mappedCells(layout,t);
    if(!cells.every(cell=>covered?.has(cell)&&cell.runs.every(r=>r.type==='text'||r.type==='math')&&
        !/(?:^|[^\\])(?:\\\\)*\\label(?![A-Za-z@])/.test(m.source.slice(cell.from,cell.to))))return;
    change=horizontal?mergeTableSourceCells(source,top,left,right):mergeTableSourceRows(source,top,bottom,left);
  }else if(field==='split'&&split){
    if(!mappedCells(layout,t)?.has(selection.first))return;
    const pos=m.selection.head-start;
    change=splitTableSourceCell(source,top,left,pos)??splitTableSourceRowspan(source,top,left,pos);
  }
  if(!change)return;
  const pkg=field==='merge'&&!horizontal?'multirow':null;
  const op=around(m,[],pkg,caret(start+change.offset));
  if(!op)return;
  op.edits.push({from:start+change.from,to:start+change.to,insert:change.insert});
  return op;
}
