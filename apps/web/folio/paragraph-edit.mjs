import {paragraphInset,paragraphMetrics} from './layout.mjs';
import {selectedBlocks,withPackages} from './prose.mjs';
import {sortedParagraphs,wrapParagraph} from '../latex/paragraph-wrappers.mjs';

const align={center:'center',flushleft:'left',flushright:'right',justify:null};
const space=v=>['6pt','12pt',null,'0pt'].includes(v);
function updated(attrs,key,value){
  if(key==='border')return {...attrs,border:value};
  if(key==='shading'&&[null,'yellow','cyan','green','lightgray'].includes(value))return {...attrs,shading:value};
  if(key==='lineSpacing'&&[null,1,1.15,1.5,2].includes(value))return {...attrs,lineSpacing:value};
  if(key==='paragraphSpacing'&&Array.isArray(value)&&value.length===2&&value.every(space))
    return {...attrs,spaceBefore:value[0],spaceAfter:value[1]};
  if((key==='spaceBefore'||key==='spaceAfter')&&space(value))return {...attrs,[key]:value==='0pt'?null:value};
  if(Object.hasOwn(align,key))return {...attrs,align:align[key]};
}

// Move whole source spans. Separators, paragraph endings, and surrounding
// comments do not belong to either neighbour and must not be sorted as text.
function sort(m,blocks,mode){
  if(blocks.length<2||!['alphabet','pinyin','stroke'].includes(mode))return;
  if(blocks.some((b,i)=>b.indentation||b.runs.some(r=>r.type==='raw')||
    i&&!/^(?:\s|\\par\b)*$/.test(m.source.slice(blocks[i-1].to,b.from))))return;
  const keys=new Map(blocks.map(b=>[b,b.runs.map(r=>r.text??'').join('')]));
  const sorted=sortedParagraphs(blocks,mode,b=>keys.get(b));
  const edits=blocks.flatMap(({from,to},i)=>sorted[i]===blocks[i]?[]:
    [{from,to,insert:m.source.slice(sorted[i].from,sorted[i].to)}]);
  const first=sorted[0],last=sorted.at(-1);
  const a=blocks[0].from+first.bodyFrom-first.from,b=blocks.at(-1).to-(last.to-last.bodyTo);
  return {edits,next:m.selection.anchor<=m.selection.head?{anchor:a,head:b}:{anchor:b,head:a}};
}

export function paragraphEdit(m,key,value){
  const blocks=selectedBlocks(m);
  if(!blocks.length||blocks.some(b=>b.type!=='paragraph'||b.wrapper||b.argument||b.container!==blocks[0].container))return;
  if(key==='sort')return sort(m,blocks,value);
  if(key==='border')value=!blocks[0].paragraphAttrs?.border;
  const edits=[];
  for(const b of blocks){
    const attrs=updated(b.paragraphAttrs,key,value);
    if(!attrs)return;
    // A synthetic paragraph has no printable material yet. Keep a real,
    // writable strut in its box until the first text edit replaces it.
    const begin=b.frameFrom??b.bodyFrom,end=b.frameTo??b.emptyTo??b.bodyTo;
    const body=m.source.slice(begin,end)||'\\strut{}';
    const wrapped=wrapParagraph(body,attrs);
    const start=wrapParagraph('\0',attrs).indexOf('\0');
    const before=wrapped.slice(0,start),after=wrapped.slice(start+body.length);
    if(b.from===b.to){
      const insert=before+body+after;
      edits.push({from:b.from,to:b.to,insert,offset:start});
      continue;
    }
    if(m.source.slice(b.from,begin)!==before)edits.push({from:b.from,to:begin,insert:before});
    if(m.source.slice(end,b.to)!==after)edits.push({from:end,to:b.to,insert:after,trailing:true});
  }
  const map=pos=>edits.reduce((n,e)=>e.to<pos||e.to===pos&&!e.trailing?
    n+(e.offset??e.insert.length)-(e.to-e.from):n,pos);
  const op={edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)},preserveSourcePosition:true};
  return key==='shading'&&value?withPackages(m,op,['background:'+value]):op;
}

// Toggle first-line indentation, distinct from Tab's literal editing spaces.
// Keep trivia (including comments) after a pre-existing control word.
export function toggleFirstIndent(m,enabled){
  const blocks=selectedBlocks(m);
  if(!blocks.length||blocks.some(b=>b.type!=='paragraph'||b.wrapper||b.argument||b.container))return;
  const first=blocks[0],metrics=paragraphMetrics(m.source,m.doc);
  const currently=first.indentation?first.indentation.name==='indent':
    paragraphInset(m.source,m.doc,m.doc.blocks.indexOf(first),metrics)>0;
  const name=(enabled??!currently)?'indent':'noindent';
  const edits=blocks.flatMap(b=>{
    if(b.indentation?.name===name)return [];
    if(b.indentation){
      const {from,to}=b.indentation;
      return [{from,to,insert:'\\'+name}];
    }
    return [{from:b.from,to:b.from,insert:'\\'+name+' '+(b.from===b.to?'\\strut{}':'')}];
  });
  const map=at=>edits.reduce((x,e)=>at<e.to?x:x+e.insert.replace(/\\strut\{\}$/,'').length-e.to+e.from,at);
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}

export function toggleHeadingNumber(m,heading){
  if(heading?.type!=='heading'||Math.max(m.selection.anchor,m.selection.head)>heading.bodyTo)return;
  const match=/^\\(?:chapter|section|subsection|subsubsection|paragraph)(\*?)(?=[\s\[{])/.exec(m.source.slice(heading.from,heading.bodyFrom));
  if(!match||!!match[1]!==!!heading.starred)return;
  const to=heading.from+match[0].length,from=to-match[1].length;
  // The starred form cannot have an optional running title.
  if(!heading.starred&&m.source.slice(to,heading.bodyFrom).trim()!=='{')return;
  const shift=heading.starred?-1:1;
  return {edits:[{from,to,insert:heading.starred?'':'*'}],
    next:{anchor:m.selection.anchor+shift,head:m.selection.head+shift}};
}
