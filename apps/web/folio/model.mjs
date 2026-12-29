import {parse} from './parse.mjs';

const specials={'\\':'\\textbackslash{}','^':'\\textasciicircum{}','~':'\\textasciitilde{}'};
export function escapeText(text){
  return text.replace(/[\\%#$&_{}^~]/gu,c=>specials[c]??'\\'+c);
}
export const caret=pos=>({anchor:pos,head:pos});
export const bounds=({anchor,head})=>[Math.min(anchor,head),Math.max(anchor,head)];
export const slices=block=>block.type==='table'?block.rows.flat():block.items??[block];
export function fields(doc){
  const result=[];
  function visit(part){
    result.push(part);
    for(const r of part.runs??[])if(r.arguments)r.arguments.forEach(visit);
  }
  for(const block of doc.blocks){
    slices(block).forEach(visit);
    if(block.caption)visit(block.caption);
  }
  return result;
}
export function inside(doc,at){
  const block=doc.blocks.find(b=>b.from<=at&&at<=b.to);
  if(!block)return {};
  const parts=block.caption?[...slices(block),block.caption]:slices(block);
  let part=parts.find(p=>p.bodyFrom<=at&&at<=p.bodyTo)??parts.find(p=>p.from<=at&&at<=p.to);
  for(;;){
    const run=part?.runs?.find(r=>r.from<=at&&at<r.to);
    const inner=run?.arguments?.find(p=>p.from<=at&&at<=p.to);
    if(!inner)return {block,part,run};
    part=inner;
  }
}

// One set of splices per gesture. Store the exact inverses in post-edit
// coordinates so undo never needs a serializer or a second document model.
export class Manuscript{
  constructor(source,{xe=false}={}){
    this.source=source;
    this.xe=xe;
    this.doc=parse(source,this);
    this.eol=source.match(/\r\n|\r|\n/)?.[0]??'\n';
    this.selection=caret(fields(this.doc)[0]?.bodyFrom??this.doc.from);
    this.undo=[];this.redo=[];this.revision=0;
  }
  apply(edits,next,group='',history=null){
    if(!edits.length)return;
    const before=this.selection,source=this.source;
    const sorted=edits.slice().sort((a,b)=>a.from-b.from||a.to-b.to);
    const reverse=[];
    let out='',end=0;
    for(const {from,to=from,insert=''} of sorted){
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<end||to<from||to>source.length)
        throw Error('Invalid or overlapping source ranges');
      out+=source.slice(end,from);
      reverse.push({from:out.length,to:out.length+insert.length,insert:source.slice(from,to)});
      out+=insert;
      end=to;
    }
    out+=source.slice(end);
    if(out===source)return;
    const doc=parse(out,this);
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
    for(const step of forward?entry.steps:entry.steps.slice().reverse()){
      this.apply(forward?step.edits:step.reverse,forward?step.after:step.before,'',true);
    }
    entry.group='';
    to.push(entry);
    return true;
  }
}

export function tableEdit(source,table,cell,action,eol){
  if(table.fixedGrid)return;
  const i=table.rows.findIndex(r=>r.includes(cell));
  if(i<0)return;
  const j=table.rows[i].indexOf(cell),n=table.rows[0].length;
  const range=table.rowRanges[i];
  const spec=table.columnRanges?.[j];
  const bars=table.columnRanges?.every(c=>source[c.from-1]==='|'&&source[c.to]==='|');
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
    if(!spec||!['l','c','r'].includes(source.slice(spec.from,spec.to)))return;
    return {edits:[{...spec,insert:action[0]}],at:cell.bodyFrom};
  }
  if(action==='rowAbove'){
    const insert=' '+' & '.repeat(n-1)+' \\\\'+eol;
    return {edits:[{from:range.from,insert}],at:range.from+1};
  }
  if(action==='columnLeft'){
    if(!spec)return;
    const insert=bars?'c|':'c';
    return {edits:[{from:spec.from,insert},...table.rows.map(row=>({from:row[j].from,insert:' & '}))],
      at:cell.from+insert.length+3*i};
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
    return {edits,at:i?next:next-edits.reduce((sum,e)=>sum+e.to-e.from-(e.insert?.length??0),0)};
  }
  if(action==='column'||action==='removeColumn'){
    if(!spec)return;
    const add=action==='column';
    if(!add&&n===1)return;
    const edits=[add?{from:spec.to,insert:bars?'|c':'c'}:
      {from:j?table.columnRanges[j-1].to:spec.from,to:j?spec.to:table.columnRanges[1].from}];
    for(const row of table.rows){
      if(add){edits.push({from:row[j].to,insert:' & '});continue;}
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
    const target=add?cell.to:table.rows[i][j?j-1:1].bodyFrom;
    let at=target+(add?2:0);
    for(const e of edits)if(e.from<target)at+=(e.insert?.length??0)-((e.to??e.from)-e.from);
    return {edits,at};
  }
}
export function moveBlock(source,blocks,index,destination){
  if(index===destination||index<0||destination<0||destination>=blocks.length)return;
  const first=Math.min(index,destination),last=Math.max(index,destination);
  if(blocks.slice(first,last+1).some(b=>b.aligned||b.argument||b.container!==blocks[first].container))return;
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
