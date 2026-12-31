import {graphicEdit} from './graphic-edit.mjs';
import {encodeSpaces,settleSpaces} from './spaces.mjs';
import {joinsCjk} from './parse.mjs';
import {groupEnd,skipTrivia} from '../latex/source-structure.mjs';
import {bounds,caret,escapeText,inside,tableEdit} from './model.mjs';

export const patch=(from,to,insert,at=from+insert.length)=>({edits:[{from,to,insert}],next:caret(at)});
import {changeLevel} from './lists.mjs';
import {markClose,markOpen} from './prose.mjs';
import {firstRowFormats} from '../latex/table-spans.mjs';
import {fitPageTableColumns,paragraphColumnWidths} from '../src/editor/table-columns.mjs';
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const comment=s=>/(?:^|[^\\])(?:\\\\)*%/.test(s);
const empty='\\strut{}';

// Source selections can stop in the middle of a control sequence. A paper
// operation may only start or end at an actual glyph or object boundary.
function scopesAt(part,at){
  if(!part?.runs||at<part.bodyFrom||at>part.bodyTo)return;
  if(at===part.bodyFrom||at===part.bodyTo)return [];
  const run=part.runs.find(r=>r.from<=at&&at<=r.to);
  if(!run)return;
  if(at!==run.from&&at!==run.to){
    const i=at-run.from;
    if(run.type!=='text'||run.offsets||graphemes.segment(run.text).containing(i)?.index!==i)return;
  }
  return run.scopes??[];
}
const sameScopes=(a,b)=>a&&b&&a.length===b.length&&a.every((scope,i)=>scope===b[i]);
const opening=(s,scope)=>s.slice(scope.from,scope.bodyFrom);
const itemSpace=(s,block,part,at)=>block.type==='list'&&s.slice(part.from,at)==='\\item'?' ':'';
// TeX consumes following ASCII letters as part of a control word. Terminate
// known literal commands before joining them with text. Unknown commands may
// use the next group as an argument, so never invent one on their behalf.
function controlPrefix(s,part,at,next){
  if(part.afterControl&&at===part.from&&/^[\p{L}@]/u.test(next??''))return ' ';
  // The shared math scanner deliberately rejects mixed $ and $$ delimiters.
  // A join must not turn two editable formulas into one ambiguous raw span.
  if(s[at-1]==='$'&&next?.startsWith('$')&&part.runs.some(r=>r.type==='math'&&r.to===at))return;
  if(!/[A-Za-z@]/.test(s[at-1]??'')||!/^[A-Za-z@ ]/.test(next??''))return '';
  const run=part.runs.find(r=>r.to===at);
  if(!run||!/^\\[A-Za-z@]+$/.test(s.slice(run.from,at)))return '';
  if(run.type==='text')return '{}';
}
function join(m,part,from,to,insert=''){
  const prefix=controlPrefix(m.source,part,from,insert||m.source[to]);
  if(prefix!==undefined)return patch(from,to,prefix+insert);
}
const cellsOf=(layout,part)=>layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);

// The parser swallows the single physical line end between CJK glyphs.
// Retain it verbatim, suppressing it with % only when this splice would
// otherwise expose a new, unrequested space (e.g. typing at either edge).
function beforeJoin(s,part,at){
  if(!/[ \t\r\n]/.test(s[at-1]))return;
  const pos=part.runs.findLast(r=>r.to<at)?.to;
  if(pos!=null&&physicalJoin(s,pos,at))return pos;
}
function afterJoin(s,part,at){
  if(!/[ \t\r\n]/.test(s[at]))return;
  const pos=part.runs.find(r=>r.from>at)?.from;
  if(pos!=null&&physicalJoin(s,at,pos))return pos;
}
const physicalJoin=(s,a,b)=>/^[ \t]*(?:\r\n|\r|\n)[ \t]*$/.test(s.slice(a,b))&&joinsCjk(s,a,s,b);
export function keepJoins(s,part,op){
  let delta=0;
  const extra=[];
  function suppress(from){
    if(extra.at(-1)?.from===from)return;
    const pos=from+delta+extra.length;
    if(op.next.anchor>pos)op.next.anchor++;
    if(op.next.head>pos)op.next.head++;
    extra.push({from,to:from,insert:'%'});
  }
  for(const {from,to,insert} of op.edits){
    const left=beforeJoin(s,part,from),right=afterJoin(s,part,to);
    if(left!=null&&(insert||to<part.bodyTo)&&!joinsCjk(s,left,insert||s,insert?0:to))suppress(left);
    delta+=insert.length-(to-from);
    if(right!=null&&(insert||from>part.bodyFrom)&&!joinsCjk(insert||s,insert?insert.length:from,s,right))suppress(to);
  }
  for(const edit of extra)op.edits.push(edit);
  return op;
}

// Merge adjacent glyphs only. Promote a deleted span to its whole wrapper
// when all of its argument was removed. Unselected syntax and intervening
// comments stay in place. A replacement inherits the first glyph's style.
function replaceCells(m,block,part,cells,a,b,insert){
  const closing=new Map();
  for(const r of part.runs)for(const scope of r.scopes??[])closing.set(scope.bodyTo,scope);
  const edits=[];
  for(const cell of cells){
    if(cell.from<a||cell.to>b)continue;
    let {from,to}=cell;
    for(;;){
      if(edits.at(-1)?.to===from){
        from=edits.pop().from;
        continue;
      }
      const scope=closing.get(to);
      if(!scope||scope.bodyFrom!==from||insert&&!edits.length||comment(opening(m.source,scope)))break;
      from=scope.from;
      to=scope.to;
    }
    edits.push({from,to,insert:''});
  }
  if(!edits.length)return;
  const first=edits[0];
  if(!insert&&block.type==='paragraph'&&a<=cells[0].from&&b>=cells.at(-1).to)insert=empty;
  first.insert=(insert?itemSpace(m.source,block,part,first.from):'')+insert;
  for(const edit of edits){
    const prefix=controlPrefix(m.source,part,edit.from,edit.insert||m.source[edit.to]);
    if(prefix===undefined)return;
    edit.insert=prefix+edit.insert;
  }
  let at=first.from+(insert===empty?0:first.insert.length);
  if(!first.insert){
    // Removing the word between spaces may collapse both into one glyph,
    // or turn a former space into indentation. Keep the original bytes,
    // placing the caret on a writable boundary in the rebuilt paragraph.
    const {from}=first,{to}=edits.at(-1),s=m.source;
    if(to===part.bodyTo){
      const prior=cells.findLast(r=>r.to<=from&&!/^[ \t\r\n]+$/.test(s.slice(r.from,r.to)));
      if(prior)at=splitPoint(part,prior.to)?.at??prior.to;
    }else if(from===part.bodyFrom||/\s/.test(s[from-1]))
      at=Math.min(part.bodyTo,skipTrivia(s,to))-edits.reduce((len,e)=>len+e.to-e.from,0);
  }
  const op=settleSpaces(m,part,keepJoins(m.source,part,{edits,next:caret(at)}));
  if(part.stacked&&part.runs.every(r=>r.text!=='\n'||a<=r.from&&r.to<=b)){
    // Deleting the last cell break restores a single ordinary cell.
    op.edits.push({from:part.stackFrom,to:part.bodyFrom},{from:part.bodyTo,to:part.stackTo});
    op.next=caret(op.next.head-(part.bodyFrom-part.stackFrom));
  }
  return op;
}

export function textChange(m,layout,text,marks=[]){
  let [a,b]=bounds(m.selection);
  const s=m.source,{part,block}=inside(m.doc,a);
  let insert=escapeText(text);
  if(a===m.doc.from&&b===m.doc.to&&b>a&&(!part?.runs||b>part.bodyTo)){
    insert=encodeSpaces(insert).replace(/\r\n?|\n/g,m.eol.repeat(2));
    const lead=a?m.eol:'',tail=b<s.length?m.eol:'';
    return settleSpaces(m,null,patch(a,b,lead+(insert||empty)+tail,a+lead.length+insert.length));
  }
  if(!block||!part)return;
  if(!part.runs){
    insert=encodeSpaces(insert);
    if(a===block.from&&b===block.to)return settleSpaces(m,null,patch(a,b,insert));
    if(a!==b||a!==block.from&&a!==block.to||!insert)return;
    const gap=m.eol.repeat(2);
    return settleSpaces(m,null,a===block.from?patch(a,a,insert+gap,a+insert.length):patch(b,b,gap+insert));
  }
  // New row / column commands can leave the caret on either side of
  // placeholder padding. Both point to the same empty cell.
  if(a===b&&block.type==='table'&&part!==block.caption&&!part.runs.length&&
    a!==part.bodyFrom&&/^[ \t]*$/.test(s.slice(part.from,part.to)))
    a=b=part.bodyFrom;
  const left=scopesAt(part,a);
  if(!left)return;
  const last=inside(m.doc,b);
  if(!scopesAt(last.part,b))return;
  if(insert.includes(' '))insert=encodeSpaces(insert,
    s.slice(part.bodyFrom,beforeJoin(s,part,a)??a),
    s.slice(afterJoin(s,last.part,b)??b,last.part.bodyTo));
  insert=insert.replace(/\r\n?|\n/g,block.type==='paragraph'&&!left.length?m.eol.repeat(2):'\\space{}');
  if(a===b){
    if(!insert)return;
    if(marks.some(k=>!markOpen(k)))return;
    const prefix=itemSpace(s,block,part,a)+marks.map(markOpen).join('');
    const guard=controlPrefix(s,part,a,prefix+insert);
    if(guard===undefined)return;
    const content=guard+prefix+insert;
    return settleSpaces(m,part,keepJoins(s,part,patch(a,part.emptyTo??a,content+marks.map(markClose).join(''),a+content.length)));
  }
  if(last.part!==part){
    if(block.type==='paragraph'&&last.block.type==='paragraph'&&!block.wrapper&&!last.block.wrapper&&!/[\\{}%$]/.test(s.slice(a,b)))
      return join(m,part,a,b,insert);
    return;
  }
  return replaceCells(m,block,part,cellsOf(layout,part),a,b,insert);
}

// At the first or last visible character, split outside the surrounding
// group. In the middle, reuse the exact spelling of all active openers.
function splitPoint(part,at){
  const scopes=scopesAt(part,at)?.slice();
  if(!scopes)return;
  while(scopes.length){
    const scope=scopes.at(-1);
    if(at===scope.bodyFrom)at=scope.from;
    else if(at===scope.bodyTo)at=scope.to;
    else break;
    scopes.pop();
  }
  return {at,scopes};
}

export function split(m){
  const [a,b]=bounds(m.selection),s=m.source,nl=m.eol,gap=nl+nl;
  const {part,block}=inside(m.doc,a);
  if(!block||!part||part===block.caption)return;
  if(!part.runs){
    if(a!==b||a!==block.from&&a!==block.to)return;
    return patch(block.to,block.to,gap+empty,block.to+gap.length);
  }
  const left=splitPoint(part,a),right=splitPoint(part,b);
  if(!left||!right||comment(s.slice(left.at,right.at)))return;
  const at=left.at,end=right.at;
  const close=left.scopes.map(scope=>markClose(scope.mark)).join('');
  const open=right.scopes.map(t=>opening(s,t)).join('');
  const padding=open?0:Math.min(part.bodyTo,skipTrivia(s,end))-end;
  if(right.scopes.some(t=>comment(opening(s,t))&&!s.startsWith('\\href{',t.from)))return;
  if(block.type==='table'){
    const column=block.columnRanges[block.rows.find(r=>r.includes(part))?.indexOf(part)];
    if(!block.repeated&&(!column||!['l','c','r'].includes(s.slice(column.from,column.to)))||
      part.runs.some(r=>r.type!=='text'&&r.type!=='math'||r.display||!part.stacked&&r.text==='\n')||
      comment(s.slice(part.bodyFrom,part.bodyTo)))return;
    const separator=close+'\\\\'+empty+open;
    if(part.stacked)return patch(at,end,separator);
    const before='\\shortstack{'+empty+s.slice(part.bodyFrom,at)+separator;
    return patch(part.bodyFrom,part.emptyTo??part.bodyTo,before+s.slice(end,part.bodyTo)+'}',part.bodyFrom+before.length);
  }
  if(block.type==='list'){
    if(part.bodyFrom===part.bodyTo){
      if(part.depth||part!==block.items.at(-1))return changeLevel(m,true);
      if(block.items.length===1){
        if(comment(s.slice(block.from,block.to)))return;
        return patch(block.from,block.to,empty,block.from);
      }
      if(block.items.at(-1)===part){
        const suffix=gap+empty;
        return {edits:[{from:part.from,to:part.to},{from:block.to,insert:suffix}],
          next:caret(block.to-(part.to-part.from)+gap.length)};
      }
    }
    if(part.treeTo!==part.to&&at===part.bodyTo&&a===b){
      const suffix=nl+'\\item ';
      return patch(part.treeTo,part.treeTo,suffix);
    }
    const prefix=close+nl+'\\item '+open;
    return patch(at,end,prefix,at+prefix.length+padding);
  }
  if(block.wrapper&&!block.proseEnvironment){
    if(comment(s.slice(part.from,part.bodyFrom)+s.slice(part.emptyTo??part.bodyTo,part.to)))return;
    if(part.emptyTo)return patch(part.from,part.to,empty,part.from);
    if(at===part.bodyTo)return patch(part.to,part.to,gap+empty,part.to+gap.length);
    const prefix=(at===part.bodyFrom?empty:close)+nl+'\\end{'+part.wrapper+'}'+gap+
      '\\begin{'+part.wrapper+'}'+nl+open;
    return patch(at,end,prefix+(end===part.bodyTo?empty:''),at+prefix.length+padding);
  }
  if(block.type==='heading'){
    if(at===part.bodyTo)return patch(block.to,block.to,gap+empty,block.to+gap.length);
    if(comment(s.slice(part.bodyTo,block.to)))return;
    const prefix=close+'}'+gap+open;
    return patch(at,block.to,prefix+(s.slice(end,part.bodyTo)||empty),at+prefix.length+padding);
  }
  if(at===part.bodyTo){
    const p=part.emptyTo??at;
    return patch(p,p,gap+empty,p+gap.length);
  }
  if(at===part.bodyFrom&&end===part.bodyTo)return patch(at,end,empty,at);
  const prefix=(at===part.bodyFrom?empty:close)+gap+open;
  return patch(at,end,prefix+(end===part.bodyTo?empty:''),at+prefix.length+padding);
}

export function remove(m,layout,back){
  const [a,b]=bounds(m.selection);
  if(a!==b)return textChange(m,layout,'');
  const {part,block}=inside(m.doc,a);
  if(!block||!part)return;
  if(!part.runs){
    if(back?a===block.to:a===block.from)return {next:{anchor:block.from,head:block.to}};
    return;
  }
  const point=splitPoint(part,a);
  if(!point)return;
  const edge=point.at===(back?part.bodyFrom:part.bodyTo);
  if(block.type==='list'&&edge){
    const i=block.items.indexOf(part);
    const other=block.items[i+(back?-1:1)];
    if(back&&part.depth)return changeLevel(m,true);
    if(other&&other.group===part.group&&!part.custom&&!other.custom){
      const left=back?other:part,right=back?part:other;
      if(/^\s*\\item\s*$/.test(m.source.slice(left.to,right.bodyFrom)))
        return join(m,left,left.bodyTo,right.emptyTo??right.bodyFrom,itemSpace(m.source,block,left,left.bodyTo));
    }
    if(back&&!i)return changeLevel(m,true);
    return;
  }
  if(block.type==='paragraph'&&edge){
    const i=m.doc.blocks.indexOf(block);
    const other=m.doc.blocks[i+(back?-1:1)];
    if(other?.type==='paragraph'&&(!other.wrapper&&!block.wrapper||
        block.proseEnvironment&&other.proseEnvironment===block.proseEnvironment)){
      const left=back?other:block,right=back?block:other;
      if(m.source.slice(left.to,right.from).trim())return;
      if(left.emptyTo&&right.emptyTo)return patch(left.from,right.from,'');
      return join(m,left,left.bodyTo,right.emptyTo??right.from);
    }
  }
  const cells=cellsOf(layout,part);
  const c=back?cells.findLast(c=>c.to<=a):cells.find(c=>c.from>=a);
  if(!c)return;
  if(c.atom)return {next:{anchor:c.from,head:c.to}};
  return replaceCells(m,block,part,cells,c.from,c.to,'');
}

export function format(m,mark){
  const [a,b]=bounds(m.selection),s=m.source;
  if(!markOpen(mark)||a===b)return;
  const {part}=inside(m.doc,a);
  if(part?.stacked&&part.runs.some(r=>r.text==='\n'&&r.from<b&&r.to>a))return;
  const left=scopesAt(part,a),right=scopesAt(part,b);
  if(!sameScopes(left,right))return;
  const active=left.at(-1);
  let from=a,to=b,prefix,suffix;
  if(active?.mark===mark){
    if(comment(opening(s,active))||s.startsWith('\\href',active.from))return;
    if(a===active.bodyFrom)from=active.from;
    if(b===active.bodyTo)to=active.to;
    prefix=from===a?markClose(active.mark):'';
    suffix=to===b?opening(s,active):'';
  }else{
    if(left.some(t=>t.mark===mark))return;
    prefix=markOpen(mark);
    suffix=markClose(mark);
  }
  const text=s.slice(a,b),guard=controlPrefix(s,part,from,prefix+text);
  if(!suffix)suffix=controlPrefix(s,part,b,s[to]);
  if(guard===undefined||suffix===undefined)return;
  prefix=guard+prefix;
  const start=from+prefix.length,end=start+text.length;
  return keepJoins(s,part,{edits:[{from,to,insert:prefix+text+suffix}],
    next:m.selection.anchor===a?{anchor:start,head:end}:{anchor:end,head:start}});
}

export function blockStyle(m,kind){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a),s=m.source,nl=m.eol;
  if(!block)return;
  const list=['enumerate','itemize'].includes(kind);
  if(block.type==='list'){
    if(!list&&kind!=='paragraph'||b>block.to||block.items.some(p=>p.depth||p.custom||p.group.options))return;
    if(!list||block.ordered===(kind==='enumerate')){
      const source=s.slice(block.from,block.to);
      if(comment(source)||/\\(?:begin\{(?:enumerate|itemize)\}|item)\s*\[/.test(source))return;
      return patch(block.from,block.to,block.items.map(p=>s.slice(p.bodyFrom,p.bodyTo)||empty).join(nl+nl));
    }
    const old=block.ordered?'enumerate':'itemize';
    return {edits:[{from:block.from+7,to:block.from+7+old.length,insert:kind},
      {from:block.to-old.length-1,to:block.to-1,insert:kind}],next:caret(a+kind.length-old.length)};
  }
  if(!part?.runs||part!==block)return;
  const selected=m.doc.blocks.filter(p=>p===block||p.from>=a&&p.from<b);
  if(selected.some(p=>p.proseEnvironment||!['paragraph','heading'].includes(p.type)))return;
  if(!list&&!['paragraph','section','subsection','subsubsection','chapter','heading4'].includes(kind))return;
  if(kind==='heading4')kind='paragraphTitle';
  if(!list&&selected.length>1)return;
  if(block.type==='heading'&&!list&&kind!=='paragraph'){
    const name=/^\\[A-Za-z]+/.exec(s.slice(block.from,block.to))[0];
    const command=kind==='paragraphTitle'?'paragraph':kind;
    return patch(block.from,block.from+name.length,'\\'+command,a+command.length+1-name.length);
  }
  const end=selected.at(-1).to;
  if(comment(s.slice(block.from,end))||selected.some(p=>p.type==='heading'&&s.slice(p.from,p.bodyFrom).includes('[')))return;
  if(list){
    const open='\\begin{'+kind+'}'+nl+'\\item ';
    const items=selected.map(p=>s.slice(p.bodyFrom,p.bodyTo)).join(nl+'\\item ');
    return patch(block.from,end,open+items+nl+'\\end{'+kind+'}',block.from+open.length);
  }
  const body=s.slice(block.bodyFrom,block.bodyTo);
  if(kind==='paragraph')return block.type==='heading'?patch(block.from,block.to,body||empty):undefined;
  const open='\\'+(kind==='paragraphTitle'?'paragraph':kind)+'*{';
  return patch(block.from,block.to,open+body+'}',block.from+open.length+body.length);
}
export function cellMove(m,dir){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table'||!part||part===block.caption)return;
  const cells=block.rows.flat(),cell=cells[cells.indexOf(part)+dir];
  if(cell)return {next:{anchor:cell.bodyFrom,head:cell.bodyTo}};
  if(dir>0)return tableAction(m,'row');
}

// Leave a formatting group without rewriting it. A container without a
// writable successor needs one explicit paragraph, just like a trailing grid.
export function leaveEnvironment(m,all=false){
  const at=m.selection.head,{part,block}=inside(m.doc,at);
  if(!block)return;
  const container=['table','list'].includes(block.type)||block.wrapper;
  if(!all||!container){
    const run=part?.runs?.find(r=>r.from<=at&&at<=r.to&&r.scopes?.length);
    const scope=run?.scopes?.at(-1);
    if(scope&&at<=scope.bodyTo)return {next:caret(scope.to)};
  }
  if(!container&&block.type!=='heading'&&block.type!=='math')return;
  if(!all&&part?.depth){
    const next=block.items.find(item=>item.from>=part.group.to);
    if(next)return {next:caret(next.bodyFrom)};
    const prefix=m.eol+'\\item ';
    return patch(part.group.to,part.group.to,prefix+empty,part.group.to+prefix.length);
  }
  const next=m.doc.blocks[m.doc.blocks.indexOf(block)+1];
  if(next?.runs)return {next:caret(next.bodyFrom)};
  const gap=m.eol.repeat(2);
  return patch(block.to,block.to,gap+empty+(next?gap:''),block.to+gap.length);
}
export function tableAction(m,action){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table')return;
  if(action==='deleteTable')return patch(block.from,block.to,empty,block.from);
  const result=tableEdit(m.source,block,part,action,m.eol);
  if(result)return {edits:result.edits,next:caret(result.at)};
}

export function tableOptions(source,block){
  if(block?.type!=='table')return {fitPage:false,canFitPage:false,verticalFirstRow:null};
  const specs=block.columnRanges??[],fixed=paragraphColumnWidths(block.columns);
  const canFitPage=!block.spanned&&!block.stretch&&specs.length>0&&specs.every(spec=>{
    const raw=source.slice(spec.from,spec.to);
    return ['l','c','r'].includes(raw)||/^p\{\d+(?:\.\d+)?pt\}$/.test(raw);
  });
  const first=block.rows[0];
  const verticalFirstRow=block.spanned||first.some(cell=>!cell.firstRowFormat&&cell.runs.some(run=>run.type==='raw'))?
    null:block.verticalFirstRow??null;
  const caption=block.caption;
  const tableCaption=caption?source.slice(caption.argumentFrom,caption.argumentTo):null;
  const canCaption=block.float==='table'||/^\\begin\{tabularx?\}/.test(source.slice(block.from,block.to));
  const canEditCaption=caption&&!/[\r\n]|\\label\b/.test(tableCaption);
  return {fitPage:canFitPage&&!!fixed,canFitPage,verticalFirstRow,tableCaption,
    canCaption:canCaption&&(!caption||!block.labels?.length&&!/\\label\b/.test(tableCaption)),
    canEditCaption:!!canEditCaption};
}

// Keep the caret in its original table cell, including when the first
// caption promotes a bare tabular to a float.
export function tableCaption(m,value){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table'||part===block.caption)return;
  const {canCaption,canEditCaption}=tableOptions(m.source,block);
  const cap=block.caption,nl=m.eol;
  let edits;
  if(typeof value==='boolean'){
    if(!canCaption||value===!!cap)return;
    if(!value)edits=[{from:cap.from,to:cap.to,insert:''}];
    else if(block.float==='table'){
      const at=block.to-'\\end{table}'.length;
      if(!m.source.startsWith('\\end{table}',at))return;
      edits=[{from:at,to:at,insert:'\\caption{}'+nl}];
    }else edits=[
      {from:block.from,to:block.from,insert:'\\begin{table}[htbp]'+nl+'\\centering'+nl},
      {from:block.to,to:block.to,insert:nl+'\\caption{}'+nl+'\\end{table}'}];
  }else{
    if(!canEditCaption||typeof value!=='string'||/[\r\n]|\\(?:begin|end|label)\b/.test(value)||
        groupEnd('{'+value+'}',0)!==value.length+2)return;
    edits=[{from:cap.argumentFrom,to:cap.argumentTo,insert:value}];
  }
  const shift=pos=>edits.reduce((n,e)=>e.to<=pos?n+e.insert.length-e.to+e.from:n,pos);
  return {edits,next:{anchor:shift(m.selection.anchor),head:shift(m.selection.head)}};
}

export function tableFirstRow(m,enabled){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table')return;
  const options=tableOptions(m.source,block);
  if(options.verticalFirstRow===null||options.verticalFirstRow===enabled)return;
  const formats=firstRowFormats(block.columns),row=block.rows[0],s=m.source;
  if(!formats||formats.length!==row.length||row.some(cell=>cell.stacked))return;
  const edits=[];
  for(const [index,cell] of row.entries()){
    if(enabled){
      if(cell.firstRowFormat!==formats[index])return;
      edits.push({from:cell.wrapperFrom,to:cell.wrapperTo,insert:s.slice(cell.wrapperBodyFrom,cell.wrapperBodyTo)});
    }else{
      if(cell.firstRowFormat)return;
      const insert='\\multicolumn{1}{'+formats[index]+'}{'+s.slice(cell.bodyFrom,cell.bodyTo)+'}';
      edits.push({from:cell.bodyFrom,to:cell.bodyTo,insert});
    }
  }
  const delta=edit=>edit.insert.length-edit.to+edit.from,head=m.selection.head;
  const index=row.indexOf(part);
  let at=head+edits.filter(edit=>edit.from<head).reduce((sum,edit)=>sum+delta(edit),0);
  if(index>=0){
    const before=edits.slice(0,index).reduce((sum,edit)=>sum+delta(edit),0),cell=row[index];
    const offset=Math.max(0,Math.min(cell.bodyTo-cell.bodyFrom,head-cell.bodyFrom));
    at=(enabled?cell.wrapperFrom:cell.bodyFrom+('\\multicolumn{1}{'+formats[index]+'}{').length)+before+offset;
  }
  return {edits,next:caret(at)};
}

export function tableFit(m,enabled,width){
  const {block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table')return;
  const options=tableOptions(m.source,block);
  if(!options.canFitPage||options.fitPage===enabled)return;
  const specs=block.columnRanges,widths=enabled?paragraphColumnWidths(fitPageTableColumns(width,specs.length,1)):null;
  if(enabled&&(!Number.isFinite(width)||width<=0||!widths))return;
  const tokens=specs.map((spec,index)=>{
    const align=block.align[index]??'l';
    const prefix=align==='c'?'>{\\centering\\arraybackslash}':align==='r'?'>{\\raggedleft\\arraybackslash}':'';
    return enabled?prefix+'p{'+widths[index].toFixed(2)+'pt}':align;
  });
  const edits=specs.map((spec,index)=>({from:spec.prefixFrom??spec.from,to:spec.to,insert:tokens[index]}));
  if(options.verticalFirstRow===false)for(const [index,cell] of block.rows[0].entries()){
    if(!cell.firstRowFormat)return;
    const from=cell.wrapperFrom+'\\multicolumn{1}{'.length;
    edits.push({from,to:from+cell.firstRowFormat.length,insert:tokens[index]});
  }
  const head=m.selection.head;
  const delta=edits.filter(edit=>edit.from<head)
    .reduce((sum,edit)=>sum+edit.insert.length-edit.to+edit.from,0);
  return {edits,next:caret(head+delta)};
}

export function insertObject(m,body,inline=false,offset=0){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a),s=m.source,gap=m.eol.repeat(2);
  if(!part?.runs){
    if(inline||!block||a!==b||a!==block.from&&a!==block.to)return;
    return a===block.from?patch(a,a,body+gap,a+offset):patch(a,a,gap+body,a+gap.length+offset);
  }
  const left=scopesAt(part,a),right=scopesAt(part,b);
  if(!sameScopes(left,right))return;
  // A selection is consumable only when the formula wraps its exact text.
  // Neither image nor table insertion may discard an existing selection.
  if(a!==b){
    const text=s.slice(a,b);
    const wraps=inline?body==='$'+text+'$':
      body==='\\['+text+'\\]'||body==='\\begin{equation}'+text+'\\end{equation}';
    if(/[\\{}%$&\r\n]/.test(text)||!wraps)return;
    if(!inline&&(block.type!=='paragraph'||left.length))return;
  }
  if(inline){
    // Avoid an ambiguous double-dollar delimiter next to an existing formula.
    if(body.startsWith('$')&&(s[a-1]==='$'||s[b]==='$')){
      if(offset===body.length)offset+=2;
      body='\\('+body.slice(1,-1)+'\\)';
    }
    const prefix=itemSpace(s,block,part,a);
    return settleSpaces(m,part,keepJoins(s,part,patch(a,part.emptyTo??b,prefix+body,a+prefix.length+offset)));
  }
  if(block.wrapper&&a!==b)return;
  if(block.type!=='paragraph'||block.wrapper)return patch(block.to,block.to,gap+body,block.to+gap.length+offset);
  if(part.emptyTo)return patch(a,part.emptyTo,body,a+offset);
  const {at,scopes}=splitPoint(part,a),end=a===b?at:b;
  if(scopes.some(t=>comment(opening(s,t))&&!s.startsWith('\\href{',t.from)))return;
  const lead=at===part.bodyFrom?'':scopes.map(scope=>markClose(scope.mark)).join('')+gap;
  const tail=end===part.bodyTo?'':gap+scopes.map(t=>opening(s,t)).join('');
  return patch(at,end,lead+body+tail,at+lead.length+offset);
}
export function resizeImage(m,node,ratio){
  if(node?.type!=='image')return;
  if(!Number.isFinite(ratio)||ratio<=0)return;
  const width=Math.min(1,Math.max(.03,ratio)).toFixed(3)+'\\textwidth';
  const changes={width,height:null};
  if(m.source.startsWith('\\begin{wrapfigure}',node.from))changes.wrapWidth=width;
  const op=graphicEdit(m,node,changes);
  if(op)op.next=caret(node.from);
  return op;
}
export function navigate(m,layout,at,key,goal){
  const {line}=at,lines=layout.lines,index=lines.indexOf(line);
  if(key==='Home')return line.stops[0].pos;
  if(key==='End')return line.stops.at(-1).pos;
  const dir=key==='ArrowRight'||key==='ArrowDown'?1:-1;
  if(key==='ArrowLeft'||key==='ArrowRight'){
    const cells=line.cells;
    const c=dir>0?cells.find(c=>c.from>=at.pos):cells.findLast(c=>c.to<=at.pos);
    if(c)return dir>0?c.to:c.from;
    const other=lines[index+dir];
    return other?.stops.at(dir>0?0:-1).pos??at.pos;
  }
  const row=lines.slice().filter(l=>dir*(l.y-line.y)>.01).sort((a,b)=>dir*(a.y-b.y));
  const targets=row.filter(l=>l.y===row[0].y).flatMap(l=>l.stops);
  return targets.length?targets.reduce((a,b)=>Math.abs(b.x-goal)<Math.abs(a.x-goal)?b:a).pos:at.pos;
}
