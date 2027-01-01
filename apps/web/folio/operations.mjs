import {mappedCells,pasteCells} from './table-paste.mjs';
import {encodeSpaces,settleSpaces} from './spaces.mjs';
import {imageWidth,joinsCjk,referenceAt} from './parse.mjs';
import {parseImageBlock,serializeSourceFigure,serializeImage} from '../latex/images.mjs';
import {readOptionList} from '../latex/packages.mjs';
import {headingAt} from '../latex/headings.mjs';
import {skipTrivia} from '../latex/source-structure.mjs';
import {bounds,caret,escapeText,inside,literalBracket,guardInitial,hasLabel,coversRuns,tableEdit,slices,fields} from './model.mjs';

export const patch=(from,to,insert,at=from+insert.length)=>({edits:[{from,to,insert}],next:caret(at)});
import {changeLevel,itemAnchor} from './lists.mjs';
import {afterBreak,controlPrefix,markOpen,optionalBoundary,scopesAt,asParagraphs,withPackages,proseRanges,textMarks,clearStyle} from './prose.mjs';
import {declarations} from './declarations.mjs';
const comment=s=>/(?:^|[^\\])(?:\\\\)*%/.test(s);
const empty='\\strut{}';
const typedLength=s=>s.length-(s.endsWith(empty)?empty.length:0);

const sameScopes=(a,b)=>a&&b&&a.length===b.length&&a.every((scope,i)=>scope===b[i]);
const opening=(s,scope)=>s.slice(scope.from,scope.bodyFrom);
const closing=(s,scopes)=>scopes.toReversed().map(t=>s.slice(t.bodyTo,t.to)).join('');
const itemSpace=(s,block,part,at)=>block.type==='list'&&s.slice(part.from,at)==='\\item'?' ':'';
function join(m,part,from,to,insert=''){
  const prefix=controlPrefix(m.source,part,from,insert||m.source.slice(to,to+2));
  if(prefix!==undefined)return patch(from,to,prefix+insert,from+prefix.length+typedLength(insert));
}
// A native ligature has one physical advance and can cover several
// authored graphemes. Correction still removes just one grapheme.
const cellsOf=(layout,part)=>layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells.flatMap(c=>c.components??c));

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
export function keepJoins(s,part,op,rightPart=part){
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
    const left=beforeJoin(s,part,from),right=afterJoin(s,rightPart,to);
    if(left!=null&&(insert||to<rightPart.bodyTo)&&!joinsCjk(s,left,insert||s,insert?0:to))suppress(left);
    delta+=insert.length-(to-from);
    if(right!=null&&(insert||from>part.bodyFrom)&&!joinsCjk(insert||s,insert?insert.length:from,s,right))suppress(to);
  }
  for(const edit of extra)op.edits.push(edit);
  return op;
}

// TeX also skips whitespace and comments before looking for an optional
// argument. Keep all of that trivia and put the caret before the bracket.
function guardSuffix(op,s,from,end,hard=false,cell=false){
  const at=skipTrivia(s,from);
  if(at<end&&(s[at]==='['||(hard||cell)&&s[at]==='*')){
    const shift=op.edits.reduce((sum,e)=>sum+e.insert.length-(e.to-e.from),0);
    // A zero extra skip terminates the break command before a literal '*'.
    const guard=s[at]==='*'&&hard?{from,to:from,insert:'[0pt]'}:
      {from:at,to:at+1,insert:guardInitial(s[at])};
    op.edits.push(guard);
    op.next=caret(at+shift+(guard.from===guard.to?guard.insert.length:0));
  }
  return op;
}

// A break exposed at the start of prose needs the same strut as Shift+Enter.
function leadingBreak(op,s,from,end){
  const at=skipTrivia(s,from);
  if(at<end&&s.startsWith('\\\\',at))op.edits.push({from:at,to:at,insert:empty});
  return op;
}

// Xe labels occupy source bytes between two runs but have no glyph.
// Preserve the previous owner's label when placing a new boundary.
function afterLabels(s,part,at){
  const first=skipTrivia(s,at);
  if(!s.startsWith('\\label',first))return at;
  const next=part.runs.find(r=>r.from>=first);
  return next?.scopes?.find(t=>t.from>=first)?.from??next?.from??at;
}

// A label or invisible command can sit between two editable letters.
// Only a direct selection of the object can replace it. Printed references
// are part of the surrounding prose and remain normally replaceable.
function protectedRun(source,r,from,to){
  return r.type==='raw'&&from<r.to&&r.from<to&&(from!==r.from||to!==r.to)&&
    !['ref','cite'].includes(referenceAt(source,r)?.kind);
}

// Merge adjacent glyphs only. Promote a deleted span to its whole wrapper
// when all of its argument was removed. Unselected syntax and intervening
// comments stay in place. A replacement inherits the first glyph's style.
function replaceCells(m,block,part,cells,a,b,insert){
  if(!coversRuns(part,cells,a,b)||!m.xe&&part.runs.some(r=>protectedRun(m.source,r,a,b)))return;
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
  const unwrap=part.stacked&&part.runs.every(r=>r.text!=='\n'||a<=r.from&&r.to<=b);
  if(unwrap&&insert.startsWith('*')&&rowStart(block,part,first.from))insert=guardInitial(insert);
  // A final cell without & or \\ has no syntax left to hold the row.
  const bareRow=block.type==='table'&&block.rows.at(-1).length===1&&
    block.rows.at(-1)[0]===part&&block.rowRanges.at(-1).to===block.rowRanges.at(-1).bodyTo;
  if(!insert&&(part.type==='paragraph'&&!part.argument||bareRow)&&
      a<=cells[0].from&&b>=cells.at(-1).to)insert=empty;
  first.insert=(insert?itemSpace(m.source,block,part,first.from):'')+insert;
  for(const edit of edits){
    const prefix=controlPrefix(m.source,part,edit.from,edit.insert||m.source.slice(edit.to,edit.to+2));
    if(prefix===undefined)return;
    edit.insert=prefix+edit.insert;
  }
  const suffix=edits.at(-1).to,newParagraph=/[\r\n]$/.test(insert);
  let at=first.from+typedLength(first.insert);
  if(newParagraph)at+=Math.min(part.bodyTo,skipTrivia(m.source,suffix))-suffix;
  if(!first.insert){
    // Removing the word between spaces may collapse both into one glyph,
    // or turn a former space into indentation. Keep the original bytes,
    // placing the caret on a writable boundary in the rebuilt paragraph.
    const {from}=first,{to}=edits.at(-1),s=m.source;
    if(to===part.bodyTo){
      const prior=cells.findLast(r=>r.to<=from&&!/^[ \t\r\n]+$/.test(s.slice(r.from,r.to)));
      if(prior)at=splitPoint(part,prior.to)?.at??prior.to;
      if(from===part.bodyFrom){
        if(part.group)at=from+/^[ \t]*/.exec(s.slice(to,part.group.bodyTo))[0].length;
        else if(block.type==='table'&&!part.stacked&&!part.columns&&part!==block.caption)at=part.from;
      }
    }else if(from===part.bodyFrom||/\s/.test(s[from-1]))
      at=Math.min(part.bodyTo,skipTrivia(s,afterLabels(s,part,to)))-edits.reduce((len,e)=>len+e.to-e.from,0);
  }
  if(!first.insert&&/\s/.test(m.source[first.from-1])){
    const prior=part.runs.findLast(r=>r.to===first.from);
    const delimiter=prior?.offsets&&/^\\[A-Za-z@]+(\s+)$/.exec(m.source.slice(prior.from,prior.to));
    if(delimiter){
      // Delimiter blanks belong to the control word. At paragraph end
      // they cease to be caret stops; before another blank they would
      // consume the separator which used to follow the deleted word.
      const wordEnd=first.from-delimiter[1].length;
      if(suffix===part.bodyTo){
        const tail=delimiter[1]+m.source.slice(suffix);
        const padding=/^[ \t]*(?:(?:\r\n?|\n)[ \t]*)?/.exec(tail)[0].length;
        at=wordEnd+(/^(?:$|\\end|[\r\n])/.test(tail.slice(padding))?0:padding);
      }
      else if(/\s/.test(m.source[suffix])){
        edits.unshift({from:wordEnd,to:wordEnd,insert:'{}'});
        at=wordEnd+2;
      }
    }
  }
  const op=settleSpaces(m,part,keepJoins(m.source,part,{edits,next:caret(at)}));
  if(newParagraph||!first.insert&&first.from===part.bodyFrom&&!part.stacked)
    leadingBreak(op,m.source,suffix,part.bodyTo);
  if(!first.insert&&optionalBoundary(m.source,block,part,first.from))
    guardSuffix(op,m.source,suffix,part.bodyTo,afterBreak(m.source,part,first.from),
      (!part.stacked||unwrap)&&rowStart(block,part,first.from));
  if(unwrap){
    // Unwrapping exposes the first character to the preceding rule or
    // row break. Guard the old prefix too, even when editing further in.
    const kept=first.from>part.bodyFrom;
    const next=kept?m.source[part.bodyFrom]:first.insert||m.source[first.to];
    const literal=kept&&next==='['?literalBracket:
      kept&&next==='*'&&rowStart(block,part,part.bodyFrom)?'{*}':'';
    const prefix=literal||controlPrefix(m.source,part,part.stackFrom,next);
    if(prefix===undefined)return;
    const to=part.bodyFrom+Number(!!literal);
    op.edits.push({from:part.stackFrom,to,insert:prefix},{from:part.bodyTo,to:part.stackTo});
    op.next=caret(op.next.head+prefix.length-(to-part.stackFrom));
  }
  return op;
}

// TeX collapses repeated paragraph breaks. Keep each empty clipboard line
// editable using the same placeholder as Enter on an empty paragraph.
function paragraphGap(part,s,nl){
  const gap=nl.repeat(2);
  if(part?.paragraphAttrs)return s.slice(part.frameTo,part.to)+gap+s.slice(part.from,part.frameFrom);
  return part?.wrapper?nl+'\\end{'+part.wrapper+'}'+gap+'\\begin{'+part.wrapper+'}'+nl:gap;
}
function pastedParagraphs(value,eol,left=false,right=false,part,source){
  const parts=value.split(/\r\n?|\n/);
  if(parts.length===1)return value;
  const separator=paragraphGap(part,source,eol);
  return parts.map((part,i)=>part||(!i&&left||i===parts.length-1&&right?'':empty)).join(separator);
}

function rowStart(block,part,at){
  return block.type==='table'&&at===part.bodyFrom&&block.rows.some((row,i)=>i&&row[0]===part);
}

function typingEnd(s,part,at){
  // The strut is part of the initial forced break, not printable content.
  return part.emptyTo??(at===part.bodyFrom&&part.runs[0]?.text==='\n'&&s.startsWith(empty+'\\\\',at)
    ?at+empty.length:at);
}

// A paper selection starts and ends at rendered stops, which can sit
// inside formatting braces. Enlarge it to complete paragraphs only when
// every run is accounted for and the intervening source is whitespace.
function spansParagraphs(m,a,b){
  const {blocks}=m.doc;
  return m.xe&&a<b&&blocks.length>1&&blocks[0].runs?.[0]?.from===a&&blocks.at(-1).runs?.at(-1)?.to===b;
}
export function wholeParagraphs(m,layout){
  const {blocks}=m.doc,[a,b]=bounds(m.selection);
  if(!spansParagraphs(m,a,b)||layout.inputOnly||layout.doc!==m.doc||layout.revision!==m.revision)return;
  const cells=new Map();
  for(const line of layout.lines){
    if(!cells.has(line.part))cells.set(line.part,[]);
    cells.get(line.part).push(...line.cells);
  }
  let to=m.doc.from;
  for(const p of blocks){
    if(p.type!=='paragraph'||p.wrapper||p.container||p.argument||p.paragraphAttrs||p.indentation||
       !p.runs.length||p.runs.some(r=>r.type!=='text'&&r.type!=='math')||
       m.source.slice(to,p.from).trim()||!coversRuns(p,cells.get(p)??[],p.bodyFrom,p.bodyTo))return;
    to=p.to;
  }
  const from=blocks[0].from,body=m.source.slice(from,to);
  if(!m.source.slice(to,m.doc.to).trim()&&!comment(body)&&!hasLabel(body))return {from,to,body,offset:b-from};
}

export function textChange(m,layout,text,marks=[],formatted){
  if(m.selection.grid)return formatted==null?pasteCells(m,layout,text):undefined;
  let [a,b]=bounds(m.selection);
  const s=m.source;
  // At a shared boundary, a selected display belongs to the object on
  // the right even when a plain caret would belong to the left paragraph.
  let {part,block}=inside(m.doc,a);
  if(a<b&&block?.to===a){
    const right=inside(m.doc,a+1);
    if(right.block?.from===a&&right.block.to===b&&['math','image'].includes(right.block.type))
      ({part,block}=right);
  }
  if(block?.type==='table'&&part&&part!==block.caption&&
    (text.includes('\t')||a!==b&&inside(m.doc,b).part!==part))
    return pasteCells(m,layout,text);
  let insert=escapeText(text);
  if(layout?.xe&&spansParagraphs(m,a,b)){
    const all=wholeParagraphs(m,layout);
    if(!all)return;
    insert=pastedParagraphs(encodeSpaces(insert),m.eol);
    return patch(all.from,all.to,insert||empty,all.from+typedLength(insert));
  }
  if(a===m.doc.from&&b===m.doc.to&&b>a){
    if(!m.xe){
      // Select All includes the padding next to the document delimiters.
      // Replace the visible blocks only. A raw command between words has
      // no guaranteed ink, unlike an explicitly selected whole object.
      const {blocks}=m.doc,first=blocks[0];
      const object=blocks.length===1&&first.type!=='paragraph'&&first.from===a&&first.to===b;
      if(!object&&fields(m.doc).some(part=>part.runs?.some(r=>protectedRun(s,r,a,b))))return;
      let end=first.from;
      for(const p of blocks){
        if(!/^(?:\s|\\par\b)*$/.test(s.slice(end,p.from))||
          p.type==='raw'&&!p.aligned&&!object)return;
        end=p.to;
      }
      if(!object&&comment(s.slice(first.from,end))){
        // The ordinary single-paragraph path below removes individual
        // glyphs, leaving intervening comments exactly where they were.
        if(blocks.length!==1||first.type!=='paragraph'||first.wrapper)return;
        part=block=first;a=first.bodyFrom;b=first.bodyTo;
      }else if((!layout?.xe||m.doc.blocks.length===1)&&(!part?.runs||b>part.bodyTo)){
        if(first.from===end&&comment(s.slice(a,b)))return;
        a=first.from;b=end;
        insert=pastedParagraphs(encodeSpaces(insert),m.eol);
        // Keep an adjacent prefix such as \noindent from eating the new word.
        if(/[a-zA-Z@]/.test(s[a-1]??'')&&/^[\p{L}@]/u.test(insert))insert=' '+insert;
        return settleSpaces(m,null,patch(a,b,insert||empty,a+typedLength(insert)));
      }
    }else if((!layout?.xe||m.doc.blocks.length===1)&&(!part?.runs||b>part.bodyTo)){
      insert=pastedParagraphs(encodeSpaces(insert),m.eol);
      const lead=a?m.eol:'',tail=b<s.length?m.eol:'';
      return settleSpaces(m,null,patch(a,b,lead+(insert||empty)+tail,a+lead.length+typedLength(insert)));
    }
  }
  if(!block||!part||block.aligned)return;
  if(!part.runs){
    insert=pastedParagraphs(encodeSpaces(insert),m.eol);
    const {lead,tail}=asParagraphs(m,block,'');
    if(a===block.from&&b===block.to){
      if(!insert)return replaceWithBlank(m,block);
      const op=patch(a,b,lead+insert+tail,a+lead.length+typedLength(insert));
      return settleSpaces(m,null,op);
    }
    if(a!==b||a!==block.from&&a!==block.to||!insert)return;
    const gap=m.eol.repeat(2),prefix=a===block.from?lead:gap,suffix=a===block.from?gap:tail;
    const op=patch(a,a,prefix+insert+suffix,a+prefix.length+typedLength(insert));
    return settleSpaces(m,null,op);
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
  // Copied spans are already escaped. Only an ungrouped paragraph can
  // receive paragraph boundaries through the ordinary paste path below.
  if(formatted!=null){
    if(last.part!==part||/[\r\t]/.test(text)||marks.length)return;
    if(text.includes('\n')&&(block!==part||part.type!=='paragraph'||part.argument||
      left.length||scopesAt(part,b)?.length))return;
    insert=formatted;
  }
  if(insert.startsWith('[')&&optionalBoundary(s,block,part,a))
    insert=literalBracket+insert.slice(1);
  if(insert.startsWith('*')&&(!part.stacked&&rowStart(block,part,a)||m.xe&&afterBreak(s,part,a)))
    insert=guardInitial(insert);
  if(formatted==null&&insert.includes(' '))insert=encodeSpaces(insert,
    s.slice(part.bodyFrom,beforeJoin(s,part,a)??a),
    s.slice(afterJoin(s,last.part,b)??b,last.part.bodyTo));
  if(a===b&&marks.some(k=>!markOpen(k)))return;
  if(/[\r\n]/.test(insert)){
    // A replacement inherits its first selected glyph's wrapper even
    // when the selection starts just before that wrapper's opener.
    const scoped=left.length||a!==b&&part.runs.find(r=>r.to>a)?.scopes?.length;
    if(part.type==='paragraph'&&!part.argument&&!scoped){
      if(a===b&&marks.length){
        const open=marks.map(markOpen).join(''),close='}'.repeat(marks.length);
        insert=insert.replace(/[^\r\n]+/g,line=>open+line+close);
        marks=[];
      }
      insert=pastedParagraphs(insert,m.eol,a>part.bodyFrom,b<last.part.bodyTo,part,s);
    }else insert=insert.replace(/\r\n?|\n/g,'\\space{}');
  }
  if(a===b){
    if(!insert)return;
    const prefix=itemSpace(s,block,part,a)+marks.map(markOpen).join('');
    const guard=controlPrefix(s,part,a,prefix+insert);
    if(guard===undefined)return;
    const content=guard+prefix+insert;
    const newParagraph=/[\r\n]$/.test(insert);
    const padding=newParagraph?Math.min(part.bodyTo,skipTrivia(s,a))-a:0;
    const end=newParagraph?part.emptyTo??a:typingEnd(s,part,a);
    const op=patch(a,end,content+'}'.repeat(marks.length),a+typedLength(content)+padding);
    return settleSpaces(m,part,keepJoins(s,part,newParagraph?leadingBreak(op,s,end,part.bodyTo):op));
  }
  if(last.part!==part){
    if(part.argument||last.part.argument||block.container!==last.block.container)return;
    if(block.type==='paragraph'&&last.block.type==='paragraph'&&!block.wrapper&&!last.block.wrapper&&!/[\\{}%$]/.test(s.slice(a,b))){
      if(!insert&&a===part.bodyFrom&&b===last.part.bodyTo)return patch(a,b,empty,a);
      const op=join(m,part,a,b,insert);
      if(!op)return;
      if(!op.edits[0].insert){
        if(b===last.part.bodyTo&&/\s/.test(s[a-1]))
          op.next=caret(a-s.slice(part.bodyFrom,a).match(/\s*$/)[0].length);
        else if(a===part.bodyFrom||/\s/.test(s[a-1]))
          op.next=caret(a+Math.min(skipTrivia(s,b),last.part.bodyTo)-b);
      }
      keepJoins(s,part,op,last.part);
      if(!/[\r\n]$/.test(insert))return op;
      op.next=caret(op.next.head+Math.min(last.part.bodyTo,skipTrivia(s,b))-b);
      return leadingBreak(op,s,b,last.part.bodyTo);
    }
    return replaceAcrossBlocks(m,layout,part,last.part,a,b,insert);
  }
  return replaceCells(m,block,part,cellsOf(layout,part),a,b,insert);
}

// The first paragraph owns the joined line. Close its active styles, then
// reopen only the styles of the surviving suffix. Never consume invisible
// material, including a later heading's label or short title.
function replaceAcrossBlocks(m,layout,first,last,a,b,insert,enter=false){
  const {source:s,doc:{blocks}}=m;
  const i=blocks.indexOf(first),j=blocks.indexOf(last);
  if(i<0||j<=i||!layout?.lines||layout.inputOnly||layout.doc&&layout.doc!==m.doc)return;
  const left=splitPoint(first,a),right=splitPoint(last,b);
  if(!left||!right)return;
  const cells=new Map();
  for(const line of layout.lines){
    if(!cells.has(line.part))cells.set(line.part,[]);
    cells.get(line.part).push(...line.cells);
  }
  const firstEnd=first.type==='heading'?headingEnd(s,first):first.to;
  for(let k=i;k<=j;k++){
    const p=blocks[k];
    if(k===i+1&&p.to===firstEnd&&k<j)continue;
    if(!['paragraph','heading'].includes(p.type)||!p.runs||p.wrapper||p.argument||p.paragraphAttrs||
        p.container!==first.container||k>i&&(p.indentation||!paragraphGapOnly.test(s.slice(k===i+1?firstEnd:blocks[k-1].to,p.from))))return;
    if(k>i&&p.type==='heading'){
      const h=headingAt(s,p.from,p.level===5?'subparagraph':'paragraph');
      if(!h||h.label!=null||h.short!=null)return;
    }
    if(!coversRuns(p,cells.get(p)??[],a,b)||p.runs.some(r=>protectedRun(s,r,a,b)))return;
  }
  const from=left.at,end=right.at;
  const suffix=s.slice(last.emptyTo??end,last.bodyTo);
  const close=closing(s,left.scopes),open=right.scopes.map(t=>opening(s,t)).join('');
  const tail=s.slice(first.emptyTo??first.bodyTo,firstEnd);
  const selected=s.slice(from,first.bodyTo)+s.slice(firstEnd,end);
  if(comment(selected)||hasLabel(selected))return;
  if(enter){
    const prefix=(from===first.bodyFrom?empty:close)+tail+m.eol.repeat(2);
    const padding=open?0:Math.min(skipTrivia(s,end),last.bodyTo)-end;
    return patch(from,last.to,prefix+(open+suffix||empty),from+prefix.length+padding);
  }
  if(first.type==='heading'&&/[\r\n]/.test(insert+suffix))return;
  const guard=controlPrefix(s,first,from,insert||close||open||suffix);
  if(guard===undefined)return;
  const content=guard+insert;
  const value=content+close+open+suffix;
  const body=!value&&from===first.bodyFrom?empty:value;
  return patch(from,last.to,body+tail,from+typedLength(content));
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

export function replaceWithBlank(m,block){
  const {insert,lead}=asParagraphs(m,block,empty);
  return patch(block.from,block.to,insert,block.from+lead.length);
}

export function blankAfter(m,block,count=1){
  const gap=m.eol.repeat(2);
  const rows=(block.from===block.to?empty:'')+(gap+empty).repeat(count);
  return patch(block.to,block.to,rows+asParagraphs(m,block,'').tail,block.to+rows.length-empty.length);
}

function headingEnd(s,p){
  return headingAt(s,p.from,p.level===5?'subparagraph':'paragraph')?.end??p.to;
}

// A generated paragraph after a heading or list is a real edit boundary.
// Joining a heading keeps any short title and label with the same heading.
const paragraphGapOnly=/^\s*(?:\\par\b\s*)*$/;
function joinHeading(m,title,right){
  if(right?.type!=='paragraph'||right.wrapper||right.paragraphAttrs||right.argument||
      right.container!==title.container||right.indentation)return;
  const s=m.source,end=headingEnd(s,title);
  if(!paragraphGapOnly.test(s.slice(end,right.from))||hasLabel(s.slice(right.from,right.to))||comment(s.slice(right.from,right.to)))return;
  if(right.emptyTo)return patch(end,right.to,'',title.bodyTo);
  if(right.runs.some(r=>r.type!=='text'&&r.type!=='math'||r.text==='\n'||r.display))return;
  const body=s.slice(right.bodyFrom,right.bodyTo);
  const guard=controlPrefix(s,title,title.bodyTo,body);
  if(guard===undefined)return;
  const suffix=s.slice(title.emptyTo??title.bodyTo,end);
  return patch(title.bodyTo,right.to,guard+body+suffix,title.bodyTo+guard.length);
}

function joinBeforeHeading(m,left,title){
  const s=m.source;
  if(left.wrapper||left.paragraphAttrs||left.argument||left.container!==title.container||
      !paragraphGapOnly.test(s.slice(left.to,title.from)))return;
  if(left.emptyTo){
    if(left.indentation)return;
    return patch(left.from,title.from,'',left.from+title.bodyFrom-title.from);
  }
  // The left paragraph survives. Never orphan a short title or a label
  // by removing the command that owns it.
  const h=headingAt(s,title.from,title.level===5?'subparagraph':'paragraph');
  if(!h||h.short!=null||h.label!=null||hasLabel(h.title)||comment(s.slice(title.from,title.to)))return;
  const text=title.emptyTo?'':h.title;
  const guard=controlPrefix(s,left,left.bodyTo,text);
  if(guard===undefined)return;
  const {tail}=asParagraphs(m,title,'');
  return patch(left.bodyTo,title.to,guard+text+tail,left.bodyTo+guard.length);
}

export function split(m,hard=false,layout){
  if(m.selection.grid)return;
  const [a,b]=bounds(m.selection),s=m.source,nl=m.eol,gap=nl+nl;
  if(!m.xe&&!hard&&a<b&&a===m.doc.from&&b===m.doc.to){
    const parts=proseRanges(m);
    if(!parts?.length||parts.length!==m.doc.blocks.length)return;
    const start=parts[0].part.from;
    let end=start;
    for(const {part,block} of parts){
      if(block.type!=='paragraph'||part!==block||part.wrapper||part.paragraphAttrs||part.container||
        !/^(?:\s|\\par\b)*$/.test(s.slice(end,part.from))||
        part.runs.some(r=>r.type!=='text'||r.scopes?.some(t=>t.link||t.internalLink||!Object.hasOwn(textMarks,t.mark))))return;
      end=part.to;
    }
    if(comment(s.slice(start,end))||start===end&&comment(s.slice(a,b)))return;
    return patch(start,end,empty,start);
  }
  const {part,block}=inside(m.doc,a);
  if(!block||!part||block.aligned||part.argument||part===block.caption)return;
  if(!hard&&a<b&&layout&&inside(m.doc,b).part!==part){
    const last=inside(m.doc,b).part;
    if(last?.runs&&(block.type==='heading'||last.type==='heading'||/[\\{}$]/.test(s.slice(a,b)))){
      return replaceAcrossBlocks(m,layout,part,last,a,b,'',true);
    }
  }
  if(!part.runs){
    if(a!==b||a!==block.from&&a!==block.to)return;
    return blankAfter(m,block);
  }
  if(block.type==='paragraph'&&(hard||a!==b&&!block.wrapper)||hard&&(block.type==='list'||m.xe&&block.type==='heading')){
    const last=inside(m.doc,b);
    if(last.part!==part||hard){
      if(last.block?.type!==block.type||block.type==='list'&&last.part!==part||last.block!==block&&(last.block.wrapper||block.wrapper)||
        !sameScopes(scopesAt(part,a),scopesAt(last.part,b))||/[\\{}%$]/.test(s.slice(a,b)))return;
      if(hard){
        // A TeX line break needs horizontal mode at the paragraph start.
        const line=(a===part.bodyFrom?empty:'')+'\\\\';
        const end=a===b?typingEnd(s,part,a):b;
        return guardSuffix(patch(a,end,line),s,end,last.part.bodyTo,true);
      }
      const prefix=(a===part.bodyFrom?empty:'')+gap;
      const padding=Math.min(skipTrivia(s,b),last.part.bodyTo)-b;
      return patch(a,b,prefix+(b===last.part.bodyTo?empty:''),a+prefix.length+padding);
    }
  }
  const left=splitPoint(part,a),right=splitPoint(part,b);
  if(!left||!right)return;
  const selected=s.slice(left.at,right.at);
  if(comment(selected)||hasLabel(selected))return;
  const at=a===b&&!left.scopes.length?afterLabels(s,part,left.at):left.at;
  const end=a===b?at:right.at;
  const close=closing(s,left.scopes);
  const open=right.scopes.map(t=>opening(s,t)).join('');
  const padding=open?0:Math.min(part.bodyTo,skipTrivia(s,end))-end;
  if(right.scopes.some(t=>comment(opening(s,t))&&!s.startsWith('\\href{',t.from)))return;
  if(block.type==='table'){
    if(!part.stackable||
      part.runs.some(r=>r.type!=='text'&&r.type!=='math'||r.display||!part.stacked&&r.text==='\n')||
      comment(s.slice(part.bodyFrom,part.bodyTo)))return;
    const separator=close+'\\\\'+empty+open;
    if(part.stacked)return patch(at,end,separator);
    const before='\\shortstack{'+empty+s.slice(part.bodyFrom,at)+separator;
    return patch(part.bodyFrom,part.emptyTo??part.bodyTo,before+s.slice(end,part.bodyTo)+'}',part.bodyFrom+before.length);
  }
  if(block.type==='list'){
    if(part.bodyFrom===part.bodyTo){
      const emptyTerm=m.xe&&part.group?.name==='description'&&!part.label&&
        !s.slice(part.from+5,part.bodyFrom).trim();
      if(part.custom&&!emptyTerm||itemAnchor(s,block,part))return;
      if(part.depth||part!==block.items.at(-1))return changeLevel(m,true);
      if(block.items.length===1){
        if(comment(s.slice(block.from,block.to)))return;
        return replaceWithBlank(m,block);
      }
      if(block.items.at(-1)===part){
        const suffix=gap+empty+asParagraphs(m,block,'').tail;
        return {edits:[{from:part.from,to:part.to},{from:block.to,insert:suffix}],
          next:caret(block.to-(part.to-part.from)+gap.length)};
      }
    }
    if(part.treeTo!==part.to&&at===part.bodyTo&&a===b){
      const suffix=nl+'\\item ';
      return patch(part.treeTo,part.treeTo,suffix);
    }
    const prefix=close+nl+'\\item '+open;
    const op=patch(at,end,prefix,at+prefix.length+padding);
    return open?op:guardSuffix(op,s,end,part.bodyTo,false);
  }
  if(m.xe&&block.paragraphAttrs){
    const leftEnd=s.slice(part.emptyTo??part.bodyTo,block.to);
    const rightStart=s.slice(block.from,part.bodyFrom);
    if(part.emptyTo)return blankAfter(m,block);
    const prefix=(at===part.bodyFrom?empty:close)+leftEnd+gap+rightStart+open;
    return patch(at,end,prefix+(end===part.bodyTo?empty:''),at+prefix.length+padding);
  }
  if(block.wrapper||block.paragraphAttrs){
    if(block.wrapper&&comment(s.slice(part.from,part.bodyFrom)+s.slice(part.emptyTo??part.bodyTo,part.to)))return;
    if(part.emptyTo)return hasLabel(s.slice(block.from,block.to))?undefined:replaceWithBlank(m,block);
    if(at===part.bodyTo&&!block.paragraphAttrs)return blankAfter(m,block);
    const prefix=(at===part.bodyFrom?empty:close)+paragraphGap(part,s,nl)+open;
    return patch(at,end,prefix+(end===part.bodyTo?empty:''),at+prefix.length+padding);
  }
  if(block.type==='heading'){
    if(a===b&&at===part.bodyFrom&&part.bodyFrom<part.bodyTo){
      const insert=asParagraphs(m,block,'').lead+empty+gap;
      return patch(block.from,block.from,insert,a+insert.length);
    }
    const to=headingEnd(s,block);
    const title=to===block.to?block:{...block,to};
    if(at===part.bodyTo)return blankAfter(m,title);
    if(comment(s.slice(part.bodyTo,block.to))||hasLabel(s.slice(end,part.bodyTo)))return;
    const prefix=close+s.slice(part.bodyTo,to)+gap+open;
    const {tail}=asParagraphs(m,title,'');
    return patch(at,to,prefix+(s.slice(end,part.bodyTo)||empty)+tail,at+prefix.length+padding);
  }
  if(m.xe&&block.type==='paragraph'&&part.from===part.to)
    return patch(at,at,empty+gap+empty,at+empty.length+gap.length);
  if(at===part.bodyTo){
    const p=part.emptyTo??at;
    return patch(p,p,gap+empty,p+gap.length);
  }
  if(at===part.bodyFrom&&end===part.bodyTo)return patch(at,end,empty,at);
  const prefix=(at===part.bodyFrom?empty:close)+gap+open;
  const op=patch(at,end,prefix+(end===part.bodyTo?empty:''),at+prefix.length+padding);
  return open?op:leadingBreak(op,s,end,part.bodyTo);
}

export function remove(m,layout,back){
  if(m.selection.grid)return pasteCells(m,layout,'');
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
  if(part.argument&&edge)return;
  if(block.type==='list'&&edge){
    const i=block.items.indexOf(part);
    const other=block.items[i+(back?-1:1)];
    if(back&&part.depth&&!m.xe)return changeLevel(m,true);
    if(other&&other.group===part.group&&!part.custom&&!other.custom){
      const left=back?other:part,right=back?part:other;
      if(itemAnchor(m.source,block,right))return;
      if(/^\s*\\item\s*$/.test(m.source.slice(left.to,right.bodyFrom)))
        return join(m,left,left.bodyTo,right.emptyTo??right.bodyFrom,itemSpace(m.source,block,left,left.bodyTo));
    }
    if(back&&(!i||part.depth))return changeLevel(m,true);
    return;
  }
  if(edge&&(block.type==='heading'||block.type==='paragraph')&&block===part){
    const blocks=m.doc.blocks,i=blocks.indexOf(block);
    let other=blocks[i+(back?-1:1)];
    // Lua can expose the external label as a separate, nonprinting part.
    // Skip only an exact label owned by this heading, not a labelled body.
    if(!m.xe&&other?.type==='paragraph'&&other.runs.length===1&&other.runs[0].type==='raw'){
      const title=back?blocks[i-2]:block;
      if(title?.type==='heading'&&headingEnd(m.source,title)===other.to)
        other=blocks[i+(back?-2:2)];
    }
    const left=back?other:block,right=back?block:other;
    if(left?.type==='heading'&&right?.type==='paragraph')return joinHeading(m,left,right);
    if(left?.type==='paragraph'&&right?.type==='heading')return joinBeforeHeading(m,left,right);
    if(back&&block.type==='heading')return blockStyle(m,'paragraph');
    if(m.xe&&back&&other?.type==='list'&&block.emptyTo&&!block.wrapper&&!block.indentation&&
        !block.paragraphAttrs&&block.container===other.container&&!m.source.slice(other.to,block.from).trim())
      return patch(other.to,block.to,'',other.items.at(-1).bodyTo);
  }
  if(part.type==='paragraph'&&edge){
    const siblings=block.prose??m.doc.blocks;
    const other=siblings[siblings.indexOf(part)+(back?-1:1)];
    if(other?.type==='paragraph'&&!other.wrapper&&!part.wrapper&&(!m.xe||!other.paragraphAttrs&&!part.paragraphAttrs)){
      const left=back?other:part,right=back?part:other;
      const indent=right.indentation;
      if(indent&&['indent','noindent'].includes(indent.name)){
        if(m.source.slice(left.to,indent.from).trim()||m.source.slice(indent.to,right.from).trim())return;
      }else if(m.source.slice(left.to,right.from).trim())return;
      if(left.paragraphAttrs||right.paragraphAttrs){
        // Do not consume invisible author material with a closing or opening frame.
        if([left,right].some(p=>p.paragraphAttrs&&(p.frameFrom!==p.bodyFrom||p.frameTo!==(p.emptyTo??p.bodyTo))))return;
        if(left.emptyTo)return patch(left.from,right.from,'');
        if(right.emptyTo)return patch(left.to,right.to,'');
        const op=join(m,left,left.bodyTo,right.bodyFrom);
        // Joining keeps the first paragraph's style, including its closing
        // commands. Never pair its opening group with the neighbour's suffix.
        const suffix=m.source.slice(left.bodyTo,left.to);
        if(op&&suffix!==m.source.slice(right.bodyTo,right.to))
          op.edits.push({from:right.bodyTo,to:right.to,insert:suffix});
        return op;
      }
      if(left.emptyTo&&right.emptyTo)return patch(left.from,right.from,'');
      return join(m,left,left.bodyTo,right.emptyTo??right.from);
    }
  }
  const cells=cellsOf(layout,part);
  const c=back?cells.findLast(c=>c.to<=a):cells.find(c=>c.from>=a);
  if(!c)return;
  const start=back?c.to:a,end=back?a:c.from;
  if(start<end&&part.runs.some(r=>r.from<end&&r.to>start))return;
  if(c.atom)return {next:{anchor:c.from,head:c.to}};
  return replaceCells(m,block,part,cells,c.from,c.to,'');
}

export function format(m,mark){
  const [a,b]=bounds(m.selection);
  if(!markOpen(mark)||a===b)return;
  const {part,block}=inside(m.doc,a);
  if(!m.xe&&Object.hasOwn(textMarks,mark)&&(a===m.doc.from&&b===m.doc.to||b>part?.bodyTo)){
    const ranges=proseRanges(m);
    if(!ranges?.length)return;
    if(ranges.length>1||ranges[0].block.type==='paragraph')
      return formatParagraphs(m,mark,ranges);
  }
  return formatPart(m,mark,block,part,a,b);
}

// A TeX text command cannot own a paragraph boundary. Toggle once for
// the whole selection, then change only text with a known common owner.
function formatParagraphs(m,mark,ranges){
  const profile=m.doc.inherited??declarations(m.doc.declarationPreamble??'');
  if(profile.shadowed?.has(textMarks[mark]))return;
  const spans=[];
  for(const {part,block,a,b} of ranges){
    if(block.type!=='paragraph'||part!==block||block.container)return;
    for(const r of part.runs){
      if(r.to<=a||r.from>=b)continue;
      const scopes=r.scopes??[];
      if(r.type!=='text'||scopes.some(t=>t.link||t.internalLink||!Object.hasOwn(textMarks,t.mark)))return;
      if(r.text==='\n')continue;
      const from=Math.max(a,r.from),to=Math.min(b,r.to),last=spans.at(-1);
      if(last?.part===part&&sameScopes(last.scopes,scopes)&&
         (last.to===from||physicalJoin(m.source,last.to,from)))last.to=to;
      else spans.push({part,scopes,from,to,active:r.marks?.includes(mark)});
    }
  }
  if(!spans.length)return;
  // Removing the outer command once keeps any interior style boundaries
  // (e.g. italic inside a bold phrase) in their original order.
  const remove=spans.every(r=>r.active);
  const changes=remove?ranges.filter(r=>r.a<r.b).map(({a,b})=>
    clearStyle({...m,selection:{anchor:a,head:b}},mark)):
    spans.map(({part,from,to,active})=>active?{edits:[],next:{anchor:from,head:to}}:
      formatPart(m,mark,part,part,from,to));
  const edits=[];
  let start,end,shift=0;
  for(const op of changes){
    if(!op)return;
    const [left,right]=bounds(op.next);
    start??=left+shift;
    end=right+shift;
    for(const edit of op.edits){
      edits.push(edit);
      shift+=edit.insert.length-(edit.to-edit.from);
    }
  }
  edits.sort((u,v)=>u.from-v.from);
  if(!edits.length||edits.some((e,i)=>i&&e.from<edits[i-1].to))return;
  return {edits,next:m.selection.anchor<m.selection.head?{anchor:start,head:end}:{anchor:end,head:start}};
}

function formatPart(m,mark,block,part,a,b){
  const s=m.source;
  if(part?.stacked&&part.runs.some(r=>r.text==='\n'&&r.from<b&&r.to>a))return;
  const left=scopesAt(part,a),right=scopesAt(part,b);
  if(!sameScopes(left,right))return;
  const active=left.at(-1);
  let from=a,to=b,prefix,suffix;
  if(active?.mark===mark){
    if(comment(opening(s,active))||s.startsWith('\\href',active.from))return;
    if(a===active.bodyFrom)from=active.from;
    if(b===active.bodyTo)to=active.to;
    prefix=from===a?'}':'';
    suffix=to===b?opening(s,active):'';
  }else{
    if(left.some(t=>t.mark===mark))return;
    prefix=markOpen(mark);
    suffix='}';
  }
  let text=s.slice(a,b);
  if(!prefix&&optionalBoundary(s,block,part,from)){
    const at=Math.min(b,skipTrivia(s,a));
    text=s.slice(a,at)+guardInitial(s.slice(at,b),rowStart(block,part,from)||m.xe&&afterBreak(s,part,from));
  }
  const guard=controlPrefix(s,part,from,prefix+text);
  if(!suffix)suffix=controlPrefix(s,part,b,s.slice(to,to+2));
  if(guard===undefined||suffix===undefined)return;
  prefix=guard+prefix;
  const start=from+prefix.length,end=start+text.length;
  return keepJoins(s,part,{edits:[{from,to,insert:prefix+text+suffix}],
    next:m.selection.anchor===a?{anchor:start,head:end}:{anchor:end,head:start}});
}

// Only a heading created by the current run of hashes can advance a
// level or consume its terminating space. Pasting bypasses this rule.
export function headingInput(m,value,previous){
  if(!previous&&value[0]!=='#')return;
  const {head,anchor}=m.selection;
  if(head!==anchor)return;
  const {block,part}=inside(m.doc,head);
  if(!block||part!==block||head!==part.bodyFrom||head!==part.bodyTo)return;
  const continuing=previous?.doc===m.doc&&previous.head===head&&block.type==='heading';
  if(continuing&&value===' ')return {next:m.selection};
  if(!/^#{1,3}$/.test(value)||!continuing&&(block.type!=='paragraph'||block.wrapper||
      block.paragraphAttrs||block.indentation||block.argument||block.from!==head))return;
  const kind=['section','subsection','subsubsection'][(continuing?block.level:0)+value.length-1];
  if(kind)return blockStyle(m,kind);
}

export function blockStyle(m,kind,toggle=false){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a),s=m.source,nl=m.eol;
  if(!block||part?.argument)return;
  if(toggle&&block.type==='heading'&&headingAt(s,block.from,'paragraph')?.name===kind)kind='paragraph';
  const list=['enumerate','itemize'].includes(kind);
  if(block.type==='list'){
    if(!list&&kind!=='paragraph'||b>block.to||block.items.some(p=>p.depth||p.custom||p.group.options))return;
    if(!list||block.ordered===(kind==='enumerate')){
      const source=s.slice(block.from,block.to);
      if(comment(source)||hasLabel(source)||/\\(?:begin\{(?:enumerate|itemize)\}|item)\s*\[/.test(source))return;
      const text=block.items.map(p=>s.slice(p.bodyFrom,p.bodyTo)||empty).join(nl+nl);
      const {insert,lead}=asParagraphs(m,block,text);
      const last=block.items.at(-1);
      return patch(block.from,block.to,insert,block.from+lead.length+text.length-
        (last.bodyFrom===last.bodyTo?empty.length:0));
    }
    if(block.items[0].group.format)return;
    const old=block.ordered?'enumerate':'itemize';
    const shift=kind.length-old.length;
    return {edits:[{from:block.from+7,to:block.from+7+old.length,insert:kind},
      {from:block.to-old.length-1,to:block.to-1,insert:kind}],
      next:{anchor:m.selection.anchor+shift,head:m.selection.head+shift}};
  }
  if(!part?.runs||part!==block)return;
  const selected=m.doc.blocks.filter(p=>p===block||p.from>=a&&p.from<b);
  if(selected.some(p=>p.container!==block.container||!['paragraph','heading'].includes(p.type)))return;
  if(!list&&!['paragraph','section','subsection','subsubsection','chapter','heading4'].includes(kind))return;
  if(kind==='heading4')kind='paragraphTitle';
  if(!list&&selected.length>1)return;
  function rewrap(insert,bodyStart,to=block.to){
    const shift=bodyStart-block.bodyFrom;
    return {edits:[{from:block.from,to,insert}],next:{
      anchor:Math.max(block.bodyFrom,Math.min(block.bodyTo,m.selection.anchor))+shift,
      head:Math.max(block.bodyFrom,Math.min(block.bodyTo,m.selection.head))+shift,
    }};
  }
  if(block.type==='heading'&&!list&&kind!=='paragraph'){
    const name=/^\\[A-Za-z]+/.exec(s.slice(block.from,block.to))[0];
    const command=kind==='paragraphTitle'?'paragraph':kind;
    return rewrap('\\'+command,block.bodyFrom+command.length+1-name.length,block.from+name.length);
  }
  const end=selected.at(-1).to;
  if(selected.some(p=>p.type==='heading'&&(headingEnd(s,p)!==p.to||hasLabel(s.slice(p.from,p.to)))))return;
  if(selected.some(p=>hasLabel(s.slice(p.from,p.bodyFrom))||hasLabel(s.slice(p.bodyTo,p.to))))return;
  if(comment(s.slice(block.from,end))||selected.some(p=>p.type==='heading'&&s.slice(p.from,p.bodyFrom).includes('[')))return;
  if(list){
    if(selected.some((p,i)=>i&&s.slice(selected[i-1].to,p.from).trim()))return;
    const open='\\begin{'+kind+'}'+nl+'\\item ';
    const items=selected.map(p=>s.slice(p.bodyFrom,p.bodyTo).replace(/^\[/,literalBracket)).join(nl+'\\item ');
    return patch(block.from,end,open+items+nl+'\\end{'+kind+'}',block.from+open.length);
  }
  const body=s.slice(block.bodyFrom,block.bodyTo);
  if(kind==='paragraph'){
    if(block.type!=='heading')return;
    const {insert,lead}=asParagraphs(m,block,body||empty);
    return rewrap(insert,block.from+lead.length);
  }
  const open='\\'+(kind==='paragraphTitle'?'paragraph':kind)+'{';
  return rewrap(open+body+'}',block.from+open.length);
}
export function cellMove(m,dir,layout){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table'||!part||part.argument||part===block.caption)return;
  const cells=slices(block),start=cells.indexOf(part);
  const mapped=layout?.views&&mappedCells(layout,block);
  if(start<0||mapped&&!mapped.has(part))return;
  for(let i=start+dir;cells[i];i+=dir){
    const cell=cells[i];
    if(!mapped||mapped.has(cell))return {next:{anchor:cell.bodyFrom,head:cell.bodyTo}};
  }
  // Skipping an unplaced suffix cannot authorize a structural edit.
  if(dir>0&&start===cells.length-1)return tableAction(m,'row');
}

// Leave a formatting group without rewriting it. A container without a
// writable successor needs one explicit paragraph, just like a trailing grid.
export function leaveEnvironment(m,all=false){
  const at=m.selection.head,{part,block}=inside(m.doc,at);
  if(!block)return;
  const container=['table','list'].includes(block.type)||block.wrapper||block.prose;
  if(!all||!container&&!block.container){
    // Just outside an inner closing brace there need not be a visible run.
    let enclosing;
    for(const run of part?.runs??[]){
      for(const scope of run.scopes??[]){
        if(scope.bodyFrom<=at&&at<=scope.bodyTo&&
          (!enclosing||(all?scope.from<enclosing.from:scope.from>enclosing.from)))enclosing=scope;
      }
    }
    if(enclosing)return {next:caret(enclosing.to)};
  }
  if(part?.argument&&!all){
    const owner=inside(m.doc,part.from-1).run;
    if(owner?.arguments?.includes(part))return {next:caret(owner.to)};
  }
  if(block.container&&(!container||all)){
    let env=block.container;
    if(all)while(env.parent)env=env.parent;
    const next=m.doc.blocks.find(b=>b.from>=env.to);
    if(next?.runs)return {next:caret(next.bodyFrom)};
    const gap=m.eol.repeat(2);
    return patch(env.to,env.to,gap+empty+(next?gap:''),env.to+gap.length);
  }
  if(!container&&block.type!=='heading'&&block.type!=='math')return;
  if(!all&&part?.depth){
    const parent=block.items.findLast(item=>item.depth===part.depth-1&&item.from<part.from);
    const next=block.items.find(item=>item.from>=parent.treeTo&&item.group===parent.group);
    if(next)return {next:caret(next.bodyFrom)};
    const prefix=m.eol+'\\item ';
    return patch(parent.treeTo,parent.treeTo,prefix+empty,parent.treeTo+prefix.length);
  }
  const next=m.doc.blocks[m.doc.blocks.indexOf(block)+1];
  if(next?.runs)return {next:caret(next.bodyFrom)};
  const gap=m.eol.repeat(2);
  return patch(block.to,block.to,gap+empty+(next?gap:''),block.to+gap.length);
}
export function tableAction(m,action,layout){
  const {part,block}=inside(m.doc,m.selection.head);
  if(block?.type!=='table'||part?.argument||m.selection.anchor<block.from||m.selection.anchor>block.to)return;
  if(action==='deleteTable')return replaceWithBlank(m,block);
  const grid=m.xe&&layout?.revision===m.revision&&layout.doc===m.doc&&!layout.inputOnly&&
    layout.lines.find(l=>l.part===part&&l.grid)?.grid;
  const result=tableEdit(m.source,block,part,action,m.eol,grid);
  if(!result)return;
  const op={edits:result.edits,next:caret(result.at)};
  return result.array?withPackages(m,op,['array']):op;
}
// Only the editor's own styled-text writer calls this with escaped
// prose and known marks. External clipboard text goes through textChange.
export function insertStyledText(m,layout,body){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  if(!part?.runs||!scopesAt(part,a)||!scopesAt(part,b)||block.aligned)return;
  if(body[0]==='['&&optionalBoundary(m.source,block,part,a))
    body=literalBracket+body.slice(1);
  if(body[0]==='*'&&(rowStart(block,part,a)||afterBreak(m.source,part,a)))body=guardInitial(body);
  if(a===b){
    const guard=controlPrefix(m.source,part,a,body);
    if(guard===undefined)return;
    return insertInline(m,block,part,a,b,guard+body,guard.length+body.length);
  }
  return replaceCells(m,block,part,cellsOf(layout,part),a,b,body);
}

function insertInline(m,block,part,a,b,body,offset){
  const prefix=itemSpace(m.source,block,part,a);
  return settleSpaces(m,part,keepJoins(m.source,part,
    patch(a,a===b?typingEnd(m.source,part,a):b,prefix+body,a+prefix.length+offset)));
}

export function insertObject(m,body,inline=false,offset=0){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a),s=m.source,gap=m.eol.repeat(2);
  if(block?.aligned||part?.argument&&!inline)return;
  if(!part?.runs){
    if(inline||!block||a!==b||a!==block.from&&a!==block.to)return;
    const {lead,tail}=asParagraphs(m,block,'');
    return a===block.from?patch(a,a,lead+body+gap,a+lead.length+offset):patch(a,a,gap+body+tail,a+gap.length+offset);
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
    return insertInline(m,block,part,a,b,body,offset);
  }
  if(block.paragraphAttrs){
    if(a!==b)return;
    if(a===part.bodyFrom)return patch(block.from,block.from,body+gap,block.from+offset);
    if(a===part.bodyTo)return patch(block.to,block.to,gap+body,block.to+gap.length+offset);
    return;
  }
  if(block.wrapper&&a!==b)return;
  if(block.type!=='paragraph'||block.wrapper||block.paragraphAttrs)return patch(block.to,block.to,gap+body+asParagraphs(m,block,'').tail,block.to+gap.length+offset);
  if(part.emptyTo)return patch(a,part.emptyTo,body,a+offset);
  const {at,scopes}=splitPoint(part,a),end=a===b?at:b;
  if(scopes.some(t=>comment(opening(s,t))&&!s.startsWith('\\href{',t.from)))return;
  const lead=at===part.bodyFrom?'':closing(s,scopes)+gap;
  const tail=end===part.bodyTo?'':gap+scopes.map(t=>opening(s,t)).join('');
  return patch(at,end,lead+body+tail,at+lead.length+offset);
}
export function resizeImage(m,node,ratio){
  if(node?.type!=='image')return;
  if(node.subWidthFrom!=null)return patch(node.subWidthFrom,node.subWidthTo,ratio.toFixed(3)+'\\textwidth',node.from);
  if(node.wrapWidth){
    const {from,to}=node.wrapWidth,width=ratio.toFixed(3)+'\\textwidth';
    const imageSource=m.source.slice(node.commandFrom,node.commandTo);
    const graphic=serializeImage({imageSource,width,height:null,totalheight:null});
    if(graphic)return patch(from,node.commandTo,width+m.source.slice(to,node.commandFrom)+graphic,node.from);
    return;
  }
  if(node.wrap){
    const src=m.source.slice(node.from,node.to),attrs=parseImageBlock(src)?.attrs;
    if(!attrs?.wrap)return;
    // Within a wrapfigure \linewidth refers to the narrowed column.
    const width=ratio.toFixed(3)+'\\textwidth';
    const next=serializeSourceFigure({...attrs,width,wrapWidth:width,height:null});
    if(next&&next!==src)return patch(node.from,node.to,next,node.from);
    return;
  }
  const dim='width='+ratio.toFixed(3)+'\\linewidth';
  const {optionsFrom:a,optionsTo:b,optionAt}=node;
  if(a==null)return patch(optionAt,optionAt,'['+dim+']',node.from);
  const old=m.source.slice(a,b);
  // graphicx applies the accumulated dimensions at each angle key.
  // A handle measures the final width, after these transformations.
  const width=imageWidth(old);
  const options=readOptionList(old);
  const angle=options.findLast(o=>o.key==='angle'&&Number(o.value)%180!==0)?.from??-1;
  const height=options.findLast(o=>o.from>angle&&(o.key==='height'||o.key==='totalheight'));
  const keep=options.findLast(o=>o.key==='keepaspectratio');
  if(height&&height.value!=='!'&&keep&&/^true$/i.test(keep.value??'true'))
    return patch(b,b,',height=!,'+dim,node.from);
  if(m.doc&&!m.xe&&height&&height.value!=='!'&&angle<0){
    // A free height would stretch the resized graphic instead of deriving
    // its new height from the image. Keep any crop and other literal options.
    const imageSource=m.source.slice(node.commandFrom,node.commandTo);
    const graphic=serializeImage({imageSource,width:dim.slice('width='.length),height:null,totalheight:null});
    if(graphic!==imageSource)return patch(node.commandFrom,node.commandTo,graphic,node.from);
    return;
  }
  if(width&&width.from>angle){
    const equal=skipTrivia(old,skipTrivia(old,width.from)+'width'.length);
    const start=skipTrivia(old,equal+1);
    const end=start+width.value.length;
    if(old[equal]==='='&&old.slice(start,end)===width.value&&skipTrivia(old,end)===width.to)
      return patch(a+start,a+end,dim.slice('width='.length),node.from);
  }
  // A value split by a comment has no single replaceable source range.
  return patch(b,b,(old?',':'')+dim,node.from);
}
const orderedBaselines=new WeakMap();
const baseline=line=>line.base??line.y;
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
  // Cells sharing a baseline can have different ascenders. Only use the
  // top edge for lines without a baseline (e.g. an unmeasured draft).
  let ordered=orderedBaselines.get(lines);
  if(ordered===undefined){
    ordered=lines.every((l,i)=>!i||baseline(lines[i-1])<=baseline(l));
    orderedBaselines.set(lines,ordered);
  }
  const beyond=l=>dir*(baseline(l)-baseline(line))>.01;
  let row;
  if(ordered&&index>=0){
    let i=index+dir;
    while(lines[i]&&!beyond(lines[i]))i+=dir;
    if(!lines[i])return at.pos;
    const y=baseline(lines[i]);
    let j=i+dir;
    while(lines[j]&&Math.abs(baseline(lines[j])-y)<=.01)j+=dir;
    row=dir>0?lines.slice(i,j):lines.slice(j+1,i+1);
  }else row=lines.filter(beyond);
  // Preserve source order for equidistant stops in adjacent table cells.
  if(row.length>1)row.sort((a,b)=>dir*(baseline(a)-baseline(b)));
  const targets=row.filter(l=>Math.abs(baseline(l)-baseline(row[0]))<=.01).flatMap(l=>l.stops);
  return targets.length?targets.reduce((a,b)=>Math.abs(b.x-goal)<Math.abs(a.x-goal)?b:a).pos:at.pos;
}
