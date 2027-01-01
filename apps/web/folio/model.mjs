import {editParagraph,parse} from './parse.mjs';
import {mapped} from './rebase.mjs';
import {alignFittedColumn,editFittedColumns} from './table-columns.mjs';
import {applySourceRanges} from '../src/editor/source-eol.mjs';
import {ChangeSet,Text} from '@codemirror/state';

const specials={'\\':'\\textbackslash{}','^':'\\textasciicircum{}','~':'\\textasciitilde{}'};
export function escapeText(text){
  return text.replace(/[\\%#$&_{}^~]/gu,c=>specials[c]??'\\'+c);
}
// A literal [ after \item or \\ would otherwise become an optional argument.
export const literalBracket='\\lbrack{}';
export const literalStar='{*}';
export function guardInitial(text,star=true){
  if(text[0]==='[')return literalBracket+text.slice(1);
  return star&&text[0]==='*'?literalStar+text.slice(1):text;
}
export const caret=pos=>({anchor:pos,head:pos});
// Disjoint paper ranges use the ordinary selection as the moving end.
// Test glyphs and damaged rows against the same union of source spans.
export function intersectsSelection(selection,span){
  const {anchor,head,ranges}=selection;
  // A zero-length line owns its following break, never the preceding one.
  const end=span.from===span.to?span.to+1:span.to;
  return ranges?ranges.some(r=>span.from<r.to&&r.from<end):
    anchor!==head&&span.from<Math.max(anchor,head)&&Math.min(anchor,head)<end;
}
export const bounds=({anchor,head})=>[Math.min(anchor,head),Math.max(anchor,head)];
// A multirow's covered slots are delimiters of the physical grid. They
// cannot be selected and must not require an empty-cell rendering target.
export const slices=block=>block.type==='table'?block.rows.flat().filter(c=>!c.covered):block.items??block.prose??[block];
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
// A partially mapped native line can have valid stops at both ends
// of a range while omitting a glyph in between. Skip syntax, never ink.
export function coversRuns(part,cells,a,b){
  let i=0;
  for(const run of part.runs){
    if(run.to<=a||run.from>=b)continue;
    let at=Math.max(run.from,a);
    while(at<Math.min(run.to,b)){
      while(i<cells.length&&cells[i].to<=at)i++;
      if(i===cells.length||cells[i].from>at)return false;
      at=cells[i].to;
    }
  }
  return true;
}

export function inside(doc,at){
  let lo=0,hi=doc.blocks.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(doc.blocks[mid].to<at)lo=mid+1;
    else hi=mid;
  }
  // At a shared edge prefer the writable start over a closing delimiter.
  if(doc.blocks[lo+1]?.bodyFrom===at&&doc.blocks[lo+1].from===at)lo++;
  const block=doc.blocks[lo];
  if(!block||block.from>at)return {};
  const parts=block.caption?[...slices(block),block.caption]:slices(block);
  let part=parts.find(p=>p.bodyFrom<=at&&at<=p.bodyTo)??parts.find(p=>p.from<=at&&at<=p.to)??(block.prose?block:undefined);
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
  constructor(source,{xe=false,inherited,source:previous,doc}={}){
    this.source=source;
    this.xe=xe;
    this.inherited=inherited;
    this.doc=previous===source&&doc?doc:parse(source,this);
    this.eol=source.match(/\r\n|\r|\n/)?.[0]??'\n';
    this.selection=caret(this.doc.blocks[0]?.prose?this.doc.from:fields(this.doc)[0]?.bodyFrom??this.doc.from);
    this.undo=[];this.redo=[];this.revision=0;
  }
  apply(edits,next,group='',history=null,splitDisplay=null){
    if(!edits.length)return;
    const before=this.selection,source=this.source;
    const sorted=edits.map(e=>({to:e.from,insert:'',...e})).sort((a,b)=>a.from-b.from||a.to-b.to);
    const reverse=[];
    const out=applySourceRanges(source,sorted,reverse);
    if(out===null)throw Error('Invalid or overlapping source ranges');
    if(out===source){
      // Replacing a selection with identical text still consumes the range.
      if(next)this.selection=next;
      return;
    }
    const {block}=inside(this.doc,sorted[0].from);
    const doc=editParagraph(this.doc,source,out,block,sorted)??parse(out,this);
    this.change={before:source,edits:sorted};
    this.doc=doc;
    this.source=out;
    this.revision++;
    const after=next??caret(reverse.at(-1).to);
    this.selection={anchor:Math.min(after.anchor,out.length),head:Math.min(after.head,out.length),
      ...(after.grid&&{grid:after.grid}),...(after.ranges&&{ranges:after.ranges})};
    if(history&&this.xe&&after.cellRange)this.selection.cellRange=after.cellRange;
    if(!history){
      const last=this.undo.at(-1),time=Date.now();
      const entry={edits:sorted,reverse,before,after:this.selection};
      // A manually split display has ordinary gathered syntax on disk.
      // Follow its whole range through edits and the existing history.
      // Source edits inside it invalidate ownership, even for duplicates.
      if(this.splitDisplays||splitDisplay){
        entry.beforeSplits=this.splitDisplays;
        if(splitDisplay||sorted[0].from<this.splitDisplays.at(-1).to){
          const ranges=[];
          for(const range of this.splitDisplays??[]){
            const from=mapped(range.from,range.to,sorted);
            if(from!==null)ranges.push(from===range.from?range:{from,to:from+(range.to-range.from)});
          }
          if(splitDisplay){
            ranges.push(splitDisplay);
            ranges.sort((a,b)=>a.from-b.from);
          }
          this.splitDisplays=ranges.length?ranges:undefined;
        }
        entry.afterSplits=this.splitDisplays;
      }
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
    this.splitDisplays=forward?steps.at(-1).afterSplits:steps.at(-1).beforeSplits;
    entry.group='';
    to.push(entry);
    return true;
  }
}

export function fitSize(count,rules){
  const border=rules?'-'+rules+'\\arrayrulewidth':'';
  return 'p{\\dimexpr(\\linewidth'+border+')/'+count+'-2\\tabcolsep\\relax}';
}

// Recompute only our own fit expression when the grid changes. A user
// supplied paragraph width or a custom preamble remains byte-for-byte.
function fitChange(source,t,edit,delta,grid){
  const n=t.align.length,rules=t.columns.split('|').length-1;
  // A dragged grid owns explicit paragraph widths. Keep its total width
  // across structural edits, using this revision's actual TeX cell padding.
  if(grid&&!t.columns.includes('@')&&t.columnRanges.every(c=>/^>\{\\(?:centering|raggedright|raggedleft)\\arraybackslash\}p\{\d+\.\d{3,4}pt\}$/.test(source.slice(c.from,c.to)))){
    const width=/p\{(\d+\.\d{3,4})pt\}/g;
    const total=s=>Array.from(s.matchAll(width)).reduce((sum,m)=>sum+Number(m[1]),0);
    const before=total(t.columns);
    const added=edit.insert?.replace('c','>{\\centering\\arraybackslash}p{'+(before/n).toFixed(3)+'pt}')??'';
    const next=source.slice(t.columnFrom,edit.from)+added+source.slice(edit.to??edit.from,t.columnTo);
    const newRules=next.split('|').length-1;
    const budget=before+((rules-newRules)*grid.rule-2*delta*grid.padding)/grid.factor;
    if(!(budget>=n+delta&&budget<=16000*(n+delta)))return;
    const min=Math.min(12,budget/(n+delta)),spare=budget-min*(n+delta);
    const slack=Array.from(next.matchAll(width),m=>Math.max(0,Number(m[1])-min));
    const room=slack.reduce((a,b)=>a+b,0);
    let j=0;
    const insert=next.replace(width,()=>{
      const ratio=room?slack[j++]/room:1/(n+delta);
      return 'p{'+(min+spare*ratio).toFixed(3)+'pt}';
    });
    return {from:t.columnFrom,to:t.columnTo,insert};
  }
  const old=fitSize(n,rules);
  if(!t.columnRanges.every(c=>source.slice(c.from,c.to).endsWith(old)))return t.tableRange?edit:editFittedColumns(t,edit);
  const added=edit.insert?.replace('c','>{\\centering\\arraybackslash}'+old)??'';
  const insert=source.slice(t.columnFrom,edit.from)+added+source.slice(edit.to??edit.from,t.columnTo);
  return {from:t.columnFrom,to:t.columnTo,insert:insert.replaceAll(old,fitSize(n+delta,insert.split('|').length-1))};
}

export function tableEdit(source,table,cell,action,eol,grid){
  if(table.fixedGrid&&!(table.regularSpans&&['row','rowAbove','removeRow'].includes(action)))return;
  const i=table.rows.findIndex(r=>r.includes(cell));
  if(i<0)return;
  const j=table.rows[i].indexOf(cell),n=table.rows[0].length;
  const range=table.rowRanges[i];
  const spec=table.columnRanges?.[j];
  const bars=table.gridBars;
  // A newly exposed [ after a row break would become TeX's optional height.
  function protectStart(edits,part){
    const at=part?.bodyFrom;
    if(!part?.stacked&&!part?.columns&&(source[at]==='['||source[at]==='*'))
      edits.push({from:at,to:at+1,insert:guardInitial(source[at])});
  }
  const boundary=k=>source.slice(table.rowRanges[k-1]?.to??table.bodyFrom,table.rowRanges[k]?.from??table.bodyTo);
  const partial=k=>table.hasCline&&/\\c(?:midrule|line)(?![A-Za-z@])/.test(boundary(k).replace(/%[^\r\n]*/g,''));
  // A partial rule references column numbers we cannot move independently.
  if(table.hasCline&&['column','columnLeft','removeColumn'].includes(action))return;
  if(action==='hline'){
    if(partial(i+1))return;
    const existing=table.rules[i+1];
    if(existing){
      if(existing!=='hline')return;
      // Only remove a rule actually belonging to this boundary. A comment
      // or a booktabs command is not part of the editable span.
      const match=/^\s*?(\\hline)(?![a-zA-Z])/.exec(source.slice(range.to));
      if(!match)return;
      const end=range.to+match[0].length;
      const edits=[{from:end-match[1].length,to:end}];
      protectStart(edits,table.rows[i+1]?.[0]);
      return {edits,at:cell.bodyFrom};
    }
    return {edits:[{from:range.to,insert:(range.to===range.bodyTo?' \\\\':'')+eol+'\\hline'+eol}],at:cell.bodyFrom};
  }
  if(['leftCell','centerCell','rightCell'].includes(action)){
    if(spec&&source[spec.to-1]==='}')return alignFittedColumn(table,j,action,cell.bodyFrom);
    if(!spec||!/[lcr]$/.test(source.slice(spec.from,spec.to))||
       /\\(?:centering|raggedleft|raggedright)\b/.test(source.slice(spec.from,spec.to)))return;
    return {edits:[{from:spec.to-1,to:spec.to,insert:action[0]}],at:cell.bodyFrom};
  }
  if(action==='rowAbove'){
    const insert=' '+' & '.repeat(n-1)+' \\\\'+eol;
    const edits=[{from:range.from,insert}];
    protectStart(edits,table.rows[i][0]);
    return {edits,at:range.from};
  }
  if(action==='columnLeft'){
    if(!spec)return;
    const edit=fitChange(source,table,{from:spec.from,insert:bars?'c|':'c'},1,grid);
    if(!edit)return;
    const separator=!table.tableRange||edit.to==null?' & ':'&';
    return {edits:[edit,...table.rows.map(row=>({from:row[j].from,insert:separator}))],
      at:cell.from+edit.insert.length-((edit.to??edit.from)-edit.from)+separator.length*i};
  }
  if(action==='row'){
    const hasEnd=range.to>range.bodyTo;
    const prefix=(hasEnd?'':' \\\\')+eol;
    const insert=prefix+' & '.repeat(n-1)+' \\\\';
    const edits=[{from:range.commentTo,insert}];
    if(!table.rules[i+1])protectStart(edits,table.rows[i+1]?.[0]);
    return {edits,at:range.commentTo+prefix.length};
  }
  // A grid command selects visible structure, not the invisible anchors
  // or comments interleaved with the cell contents.
  const hidden=({from,to})=>/(?:^|[^\\])(?:\\\\)*(?:%|\\label(?![A-Za-z@]))/.test(source.slice(from,to));
  if(action==='removeRow'&&table.rows.length>1){
    if(hidden(range)||partial(i)||partial(i+1))return;
    const next=table.rows[i?i-1:i+1][j].bodyFrom;
    // The outer rules belong to the grid. Remove only the inner separator
    // made redundant by this deletion, retaining surrounding comments.
    // A row occupying its own physical line owns its line ending. Leaving
    // it behind introduces an empty paragraph after Tab and Delete row.
    const newline=/[\r\n]/.test(source[range.from-1])?/^(?:\r\n?|\n)/.exec(source.slice(range.to,range.to+2))?.[0]:'';
    const edits=[{from:range.from,to:range.to+(newline?.length??0)}];
    if(i===0||i===table.rows.length-1){
      // A simple booktabs spacer belongs to the boundary between rows.
      // Preserve comments and reject ambiguous or compound spacers.
      const k=i===0?1:i,gap=boundary(k);
      if(/\\addlinespace(?![A-Za-z@])/.test(gap.replace(/%[^\r\n]*/g,''))){
        const spacer=/^(\s*)(\\addlinespace(?:\s*\[[^\[\]%]*\])?)\s*$/.exec(gap);
        if(!spacer)return;
        const from=table.rowRanges[k-1].to+spacer[1].length;
        edits.push({from,to:from+spacer[2].length});
      }
    }
    if(i===0||i===table.rows.length-1||table.rules[i]&&table.rules[i+1])
      edits.push(...(table.dividers[i===0?1:i]??[]));
    if(i&&!table.rules[i]&&!table.rules[i+1])protectStart(edits,table.rows[i+1]?.[0]);
    if(table.rows[i][0].afterControl&&i<table.rows.length-1&&
       /^[\p{L}@]/u.test(source.slice(table.rowRanges[i+1].from)))edits[0].insert=' ';
    return {edits,at:i?next:next-edits.reduce((sum,e)=>sum+e.to-e.from-(e.insert?.length??0),0)};
  }
  if(action==='column'||action==='removeColumn'){
    if(!spec)return;
    const add=action==='column';
    if(!add&&(n===1||table.rows.some(row=>hidden(row[j]))))return;
    const edits=[add?{from:spec.to,insert:bars?'|c':'c'}:
      {from:j?table.columnRanges[j-1].to:spec.from,to:j?spec.to:table.columnRanges[1].from}];
    edits[0]=fitChange(source,table,edits[0],add?1:-1,grid);
    if(!edits[0])return;
    const separator=table.tableRange&&add&&edits[0].to!=null?'&':' & ';
    for(const row of table.rows){
      if(add){edits.push({from:row[j].to,insert:separator});continue;}
      if(j){edits.push({from:row[j-1].to,to:row[j].to});continue;}
      // Whitespace terminating \toprule or \midrule belongs to the
      // command, even when there is no padding after the ampersand.
      const start=row[0].from;
      const lead=/^[ \t]*/.exec(source.slice(start,row[0].to))[0].length;
      const to=row[1].from;
      const insert=!lead&&row[0].afterControl&&!/\s/.test(source[to])?' ':'';
      edits.push({from:start+lead,to,insert});
      if(row!==table.rows[0]||table.rules[0]&&table.rules[0]!=='hline')protectStart(edits,row[1]);
    }
    // Without an ampersand TeX drops an empty unterminated final row.
    // Anchor the same placeholder as a cell cut at its original body,
    // so preserved indentation before that cell stays outside the caret.
    const last=table.rowRanges.at(-1),remaining=table.rows.at(-1)[1-j];
    if(!add&&n===2&&last.bodyTo===last.to&&remaining.bodyFrom===remaining.bodyTo&&!remaining.emptyTo)
      edits.push({from:remaining.bodyFrom,insert:'\\strut{}'});
    // Map the surviving cell's content start, including any padding left
    // after the ampersand. Its source range can start before a writable run.
    const target=add?cell.to:table.rows[i][j?j-1:1].bodyFrom;
    let at=target+(add?separator.indexOf('&')+1:0);
    for(const e of edits)if(e.from<target)at+=(e.insert?.length??0)-((e.to??e.from)-e.from);
    return {edits,at};
  }
}
export const hasLabel=text=>/\\label(?![A-Za-z@])/.test(text);
export const blockStart=block=>block.indentation?.from??block.from;
export function moveBlock(source,blocks,index,destination,profile){
  if(index===destination||index<0||destination<0||destination>=blocks.length)return;
  const first=Math.min(index,destination),last=Math.max(index,destination);
  if(blocks.slice(first,last+1).some(b=>b.aligned||b.argument||b.container!==blocks[first].container))return;
  // The parser excludes labels from block ranges. Reordering just those
  // ranges would leave a hidden label at the same index on a different owner.
  for(let i=first;i<=last+1;i++){
    const from=blocks[i-1]?.to??profile?.doc?.from??0;
    const to=blocks[i]?blockStart(blocks[i]):profile?.doc?.to??source.length;
    if(hasLabel(source.slice(from,to)))return;
  }
  const bodies=blocks.slice(first,last+1).map(b=>source.slice(blockStart(b),b.to));
  bodies.splice(destination-first,0,...bodies.splice(index-first,1));
  const edits=bodies.map((insert,i)=>({from:blockStart(blocks[i+first]),to:blocks[i+first].to,insert}));
  // Commands can separate two paragraphs without a blank line. Ensure a
  // move never makes formerly independent neighbours one editable block.
  const order=blocks.slice();
  order.splice(destination,0,...order.splice(index,1));
  const gap=(source.match(/\r\n?|\n/)?.[0]??'\n').repeat(2);
  for(let i=Math.max(1,first);i<=Math.min(blocks.length-1,last+1);i++){
    if(order[i-1].type!=='paragraph'||order[i].type!=='paragraph')continue;
    const separator=source.slice(blocks[i-1].to,blockStart(blocks[i]));
    if(!/^[ \t]*(?:\r\n?|\n)?[ \t]*$/.test(separator))continue;
    if(i===last+1)edits.at(-1).insert+=gap;
    else edits[i-first].insert=gap+edits[i-first].insert;
  }
  const text=edits.reduceRight((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source);
  const next=parse(text,profile).blocks;
  if(next.length!==order.length||next.some((b,i)=>order[i].type!==b.type||
    text.slice(blockStart(b),b.to)!==source.slice(blockStart(order[i]),order[i].to)))return;
  return edits;
}
