import {resizeGridColumns,distributeGridColumns} from '../latex/table-styles.mjs';
import {editParagraph,parse} from './parse.mjs';
import {alignTableColumn} from '../src/editor/table-columns.mjs';
import {applySourceRanges} from '../src/editor/source-eol.mjs';
import {ChangeSet,Text} from '@codemirror/state';

const specials={'\\':'\\textbackslash{}','^':'\\textasciicircum{}','~':'\\textasciitilde{}'};
export function escapeText(text){
  return text.replace(/[\\%#$&_{}^~]/gu,c=>specials[c]??'\\'+c);
}
export const caret=pos=>({anchor:pos,head:pos});
export const bounds=({anchor,head})=>[Math.min(anchor,head),Math.max(anchor,head)];
export const slices=block=>block.type==='table'?block.rows.flat():block.items??[block];
export function fields(doc){
  return doc.blocks.flatMap(b=>b.caption?[...slices(b),b.caption]:slices(b));
}
export function inside(doc,at){
  let lo=0,hi=doc.blocks.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(doc.blocks[mid].to<at)lo=mid+1;
    else hi=mid;
  }
  const block=doc.blocks[lo];
  if(!block||block.from>at)return {};
  const parts=block.caption?[...slices(block),block.caption]:slices(block);
  const part=parts.find(p=>p.bodyFrom<=at&&at<=p.bodyTo)??parts.find(p=>p.from<=at&&at<=p.to);
  return {block,part,run:part?.runs?.find(r=>r.from<=at&&at<r.to)};
}

// One set of splices per gesture. Store the exact inverses in post-edit
// coordinates so undo never needs a serializer or a second document model.
export class Manuscript{
  constructor(source,doc=parse(source)){
    this.source=source;
    this.doc=doc;
    this.eol=source.match(/\r\n|\r|\n/)?.[0]??'\n';
    this.selection=caret(fields(this.doc)[0]?.bodyFrom??this.doc.from);
    this.undo=[];this.redo=[];this.revision=0;
  }
  apply(edits,next,group='',history=null){
    if(!edits.length)return;
    const before=this.selection,source=this.source;
    const sorted=edits.map(e=>({to:e.from,insert:'',...e})).sort((a,b)=>a.from-b.from||a.to-b.to);
    const reverse=[];
    const out=applySourceRanges(source,sorted,reverse);
    if(out===null)throw Error('Invalid or overlapping source ranges');
    if(out===source)return;
    const {block}=inside(this.doc,sorted[0].from);
    const doc=editParagraph(this.doc,source,out,block,sorted)??parse(out);
    this.change={before:source,edits:sorted};
    this.doc=doc;
    this.source=out;
    this.revision++;
    const after=next??caret(reverse.at(-1).to);
    this.selection={anchor:Math.min(after.anchor,out.length),head:Math.min(after.head,out.length)};
    if(!history){
      const last=this.undo.at(-1),time=Date.now();
      const entry={edits:sorted,reverse,before,after:this.selection};
      if(group&&last?.group===group&&time-last.time<700&&last.steps.at(-1).after.head===before.head&&
        before.anchor===before.head&&last.steps.length<80){
        last.steps.push(entry);last.time=time;
      }else this.undo.push({group,steps:[entry],time});
      if(this.undo.length>300)this.undo.shift();
      this.redo=[];
    }
    return true;
  }
  history(forward=false){
    const from=forward?this.redo:this.undo,to=forward?this.undo:this.redo;
    const entry=from.pop();
    if(!entry)return;
    // Compose a typing group once, in raw source coordinates. Treat CRLF
    // as two UTF-16 units here. Only the visible CodeMirror view folds it.
    let changes=ChangeSet.empty(this.source.length);
    const steps=forward?entry.steps:entry.steps.slice().reverse();
    for(const step of steps){
      const edits=forward?step.edits:step.reverse;
      const next=edits.map(e=>({...e,insert:Text.of([e.insert])}));
      changes=changes.compose(ChangeSet.of(next,changes.newLength));
    }
    const edits=[];
    changes.iterChanges((from,to,_a,_b,text)=>edits.push({from,to,insert:text.toString()}));
    const selection=forward?steps.at(-1).after:steps.at(-1).before;
    if(!this.apply(edits,selection,'',true))this.selection=selection;
    entry.group='';
    to.push(entry);
    return true;
  }
}

// Operate on one literal row. Never serialize neighboring cells or dividers.
export function cellSpanEdit(source,table,cell,action){
  const row=table.rows.find(r=>r.includes(cell));
  if(!row||table.stretch||table.repeated)return;
  const plain=c=>c&&!c.stacked&&!c.firstRowFormat&&!c.runs.some(r=>r.type==='raw')&&
    !source.slice(c.from,c.to).includes('%');
  if(!plain(cell))return;
  if(action==='splitCell'&&cell.colspan>1){
    const from=cell.wrapperFrom,to=cell.wrapperTo;
    const body=source.slice(cell.wrapperBodyFrom,cell.wrapperBodyTo);
    const lead=cell.afterControl&&from===cell.from?' ':'';
    return {edits:[{from,to,insert:lead+body+' & '.repeat(cell.colspan-1)}],at:from+lead.length};
  }
  if(action!=='mergeRight'||table.spanned||!/^\|?(?:[lcr]\|?)+$/.test(table.columns))return;
  const j=row.indexOf(cell),right=row[j+1];
  if(!plain(right)||!/^\s*&\s*$/.test(source.slice(cell.bodyTo,right.bodyFrom)))return;
  const first=table.columnRanges[j],last=table.columnRanges[j+1];
  if(!first||!last||source.slice(cell.from,cell.bodyFrom).trim())return;
  const format=(source[first.from-1]==='|'?'|':'')+source[first.from]+(source[last.to]==='|'?'|':'');
  const prefix='\\multicolumn{2}{'+format+'}{';
  const body=[cell,right].map(c=>source.slice(c.bodyFrom,c.bodyTo)).filter(Boolean).join(' ');
  return {edits:[{from:cell.bodyFrom,to:right.bodyTo,insert:prefix+body+'}'}],at:cell.bodyFrom+prefix.length};
}

export function tableEdit(source,table,cell,action,eol){
  if(action==='splitCell'||action==='mergeRight')return cellSpanEdit(source,table,cell,action);
  if(table.spanned)return;
  const i=table.rows.findIndex(r=>r.includes(cell));
  if(i<0)return;
  const j=table.rows[i].indexOf(cell),n=table.rows[0].length;
  if(table.repeated&&['column','columnLeft','removeColumn','leftCell','centerCell','rightCell'].includes(action)){
    // Expand only for a column command. Run the normal operation on the
    // equivalent grid, then fold the preamble patch back into one edit so
    // undo restores the authored repeat expression byte for byte.
    const {columnFrom:from,columnTo:to,repeated}=table;
    const expanded=source.slice(0,from)+repeated+source.slice(to);
    const grid=parse(expanded).blocks.find(b=>b.from===table.from&&b.type==='table');
    const target=grid?.rows[i]?.[j];
    if(!target||grid.repeated||grid.columns!==repeated)return;
    const result=tableEdit(expanded,grid,target,action,eol);
    if(!result)return;
    const [spec,...rest]=result.edits;
    const end=spec.to??spec.from;
    if(spec.from<from||end>grid.columnTo||rest.some(e=>e.from<=grid.columnTo))return;
    const insert=expanded.slice(from,spec.from)+(spec.insert??'')+expanded.slice(end,grid.columnTo);
    const delta=to-grid.columnTo;
    return {at:result.at,edits:[{from,to,insert},...rest.map(e=>({...e,from:e.from+delta,
      ...(e.to==null?{}:{to:e.to+delta})}))]};
  }
  // Only literal editor grids have known padding and rule widths.
  const gridPatch=insert=>({from:table.columnFrom,to:table.columnTo,insert});
  if(action==='distributeColumns'){
    const insert=distributeGridColumns(table.columns);
    if(!insert)return;
    return {edits:[gridPatch(insert)],at:cell.bodyFrom+insert.length-table.columns.length};
  }
  const range=table.rowRanges[i];
  const spec=table.columnRanges?.[j];
  const bars=table.columnRanges?.every(c=>source[(c.prefixFrom??c.from)-1]==='|'&&source[c.to]==='|');
  if(action==='hline'){
    const existing=table.rules[i+1];
    if(existing){
      if(existing!=='hline')return;
      // Only remove a rule actually belonging to this boundary. A comment
      // or a booktabs command is not part of the editable span.
      const match=/^\s*?(\\hline)(?![a-zA-Z])/.exec(source.slice(range.to));
      if(!match)return;
      const end=range.to+match[0].length;
      return {edits:[{from:end-match[1].length,to:end}],at:cell.bodyFrom};
    }
    return {edits:[{from:range.to,insert:(range.to===range.bodyTo?' \\\\':'')+eol+'\\hline'+eol}],at:cell.bodyFrom};
  }
  if(['leftCell','centerCell','rightCell'].includes(action)){
    if(!spec)return;
    const raw=source.slice(spec.from,spec.to);
    if(!['l','c','r'].includes(raw)&&!/^p\{[^{}]+\}$/.test(raw))return;
    const aligned=alignTableColumn(table.columns,j,action.slice(0,-4));
    if(!aligned)return;
    const start=(spec.prefixFrom??spec.from)-table.columnFrom;
    const insert=aligned.slice(start,aligned.length-(table.columnTo-spec.to));
    const edits=[{from:spec.prefixFrom??spec.from,to:spec.to,insert}];
    if(table.verticalFirstRow===false){
      const first=table.rows[0][j];
      if(!first?.firstRowFormat)return;
      const from=first.wrapperFrom+'\\multicolumn{1}{'.length;
      edits.push({from,to:from+first.firstRowFormat.length,insert});
    }
    const at=cell.bodyFrom+edits.filter(edit=>edit.from<cell.bodyFrom)
      .reduce((sum,edit)=>sum+edit.insert.length-edit.to+edit.from,0);
    return {edits,at};
  }
  if(action==='rowAbove'){
    const insert=' '+' & '.repeat(n-1)+' \\\\'+eol;
    return {edits:[{from:range.from,insert}],at:range.from+1};
  }
  // An ampersand inside a first-row override is part of its argument.
  // Insert a sibling cell outside it and keep the row consistently wrapped.
  const wrap=table.verticalFirstRow===false?'\\multicolumn{1}{c}{}':'';
  if(action==='columnLeft'){
    if(!spec)return;
    const insert=bars?'c|':'c';
    const edits=[{from:spec.prefixFrom??spec.from,insert},...table.rows.map((row,k)=>({
      from:row[j].from,insert:(k===0?wrap:'')+' & '}))];
    const resized=resizeGridColumns(table.columns,j,j);
    if(resized)edits[0]=gridPatch(resized);
    const at=cell.from+(resized?resized.length-table.columns.length:insert.length)+3*i+(i?wrap.length:Math.max(0,wrap.length-1));
    return {edits,at};
  }
  if(action==='row'){
    const hasEnd=range.to>range.bodyTo;
    const prefix=(hasEnd?'':' \\\\')+eol;
    const insert=prefix+' & '.repeat(n-1)+' \\\\';
    return {edits:[{from:range.to,insert}],at:range.to+prefix.length+1};
  }
  if(action==='removeRow'&&table.rows.length>1){
    const next=table.rows[i?i-1:i+1][j].bodyFrom;
    // The outer rules belong to the grid. Remove only the inner separator
    // made redundant by this deletion, retaining surrounding comments.
    const edits=[{from:range.from,to:range.to}];
    if(i===0||i===table.rows.length-1||table.rules[i]&&table.rules[i+1])
      edits.push(...(table.dividers[i===0?1:i]??[]));
    if(table.rows[i][0].afterControl&&i<table.rows.length-1&&
       !/\s/.test(source[table.rowRanges[i+1].from]))edits[0].insert=' ';
    for(const edit of edits){
      const ending=/^(?:\r\n|\r|\n)/.exec(source.slice(edit.to));
      if(ending)edit.to+=ending[0].length;
    }
    return {edits,at:i?next:next-edits.reduce((sum,e)=>sum+e.to-e.from-(e.insert?.length??0),0)};
  }
  if(action==='column'||action==='removeColumn'){
    if(!spec)return;
    const add=action==='column';
    if(!add&&n===1)return;
    const edits=[add?{from:spec.to,insert:bars?'|c':'c'}:
      {from:j?table.columnRanges[j-1].to:(spec.prefixFrom??spec.from),
        to:j?spec.to:(table.columnRanges[1].prefixFrom??table.columnRanges[1].from)}];
    const resized=resizeGridColumns(table.columns,add?j+1:j,j+1);
    if(resized)edits[0]=gridPatch(resized);
    for(const row of table.rows){
      if(add){
        const from=row[j].wrapperTo??row[j].bodyTo;
        edits.push({from,insert:' & '+(row===table.rows[0]?wrap:'')});
        continue;
      }
      if(j){edits.push({from:row[j-1].to,to:row[j].to});continue;}
      // Whitespace terminating \toprule or \midrule belongs to the
      // command, even when there is no padding after the ampersand.
      const start=row[0].from;
      const lead=/^[ \t]*/.exec(source.slice(start,row[0].to))[0].length;
      const to=row[1].from;
      const insert=!lead&&row[0].afterControl&&!/\s/.test(source[to])?' ':'';
      edits.push({from:start+lead,to,insert});
    }
    // Map the surviving cell's content start, including any padding left
    // after the ampersand. Its source range can start before a writable run.
    const target=add?(cell.wrapperTo??cell.bodyTo):table.rows[i][j?j-1:1].bodyFrom;
    let at=target+(add?(i===0&&wrap?2+wrap.length:2):0);
    for(const e of edits)if(e.from<target)at+=(e.insert?.length??0)-((e.to??e.from)-e.from);
    return {edits,at};
  }
}
export function moveBlock(source,blocks,index,destination){
  if(index===destination||index<0||destination<0||destination>=blocks.length)return;
  const first=Math.min(index,destination),last=Math.max(index,destination);
  // Moving across a protected environment boundary would leave its
  // optional title, labels or closing delimiter behind.
  if(blocks.slice(first,last+1).some(b=>b.proseEnvironment))return;
  const bodies=blocks.slice(first,last+1).map(b=>source.slice(b.from,b.to));
  bodies.splice(destination-first,0,...bodies.splice(index-first,1));
  const edits=bodies.map((insert,i)=>({from:blocks[i+first].from,to:blocks[i+first].to,insert}));
  // Commands can separate two paragraphs without a blank line. Ensure a
  // move never makes formerly independent neighbours one editable block.
  const order=blocks.slice();
  order.splice(destination,0,...order.splice(index,1));
  const gap=(source.match(/\r\n?|\n/)?.[0]??'\n').repeat(2);
  for(let i=Math.max(1,first);i<=Math.min(blocks.length-1,last+1);i++){
    if(order[i-1].type!=='paragraph'||order[i].type!=='paragraph')continue;
    const separator=source.slice(blocks[i-1].to,blocks[i].from);
    if(!/^[ \t]*(?:\r\n?|\n)?[ \t]*$/.test(separator))continue;
    if(i===last+1)edits.at(-1).insert+=gap;
    else edits[i-first].insert=gap+edits[i-first].insert;
  }
  const text=edits.reduceRight((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source);
  const next=parse(text).blocks;
  if(next.length!==order.length||next.some((b,i)=>order[i].type!==b.type||
    text.slice(b.from,b.to)!==source.slice(order[i].from,order[i].to)))return;
  return edits;
}
