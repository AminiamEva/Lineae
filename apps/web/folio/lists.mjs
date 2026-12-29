import {bounds,caret,inside,literalBracket} from './model.mjs';
import {asParagraphs} from './prose.mjs';
import {markerInput,listMarker as readMarker} from '../latex/list-numbering.mjs';

// Keep the exact \item body, including any nested list attached to it.
// The edits touch only the two list boundaries and optional delimiter space.
export function changeLevel(m,out){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a);
  if(block?.type!=='list'||!part||b>part.bodyTo||part.custom)return;
  const {group:g}=part;
  if(!g||g.options)return;
  const s=m.source,nl=m.eol;
  const open='\\begin{'+g.name+'}'+nl,close=nl+'\\end{'+g.name+'}';
  const before=block.items.filter(it=>it.group===g&&it.from<part.from).at(-1);
  const next=block.items.find(it=>it.group===g&&it.from>part.from);
  const edits=[];
  const add=(from,to,insert)=>edits.push({from,to,insert});
  if(!out){
    if(!before||part.depth>=3)return;
    const last=block.items[block.items.indexOf(part)-1];
    const sub=last.group;
    if(sub!==g&&sub.name===g.name&&last.depth===part.depth+1&&!sub.options&&
        /^\s*$/.test(s.slice(sub.to,part.from))){
      add(sub.bodyTo,sub.to,'');
    }else add(part.from,part.from,open);
    add(part.treeTo,part.treeTo,close);
  }else{
    // Never remove comments, numbering directives or custom labels.
    if(!before&&!/^\s*$/.test(s.slice(g.bodyFrom,part.from))||
        !next&&!/^\s*$/.test(s.slice(part.treeTo,g.bodyTo)))return;
    const gaps=!part.depth&&asParagraphs(m,block,'');
    if(before)add(part.from,part.from,close+nl+(part.depth?'':nl));
    else add(g.from,part.from,gaps?gaps.lead:'');
    if(!part.depth){
      if(part.treeTo!==part.to||!/^(?:\\item)[ \t\r\n]*$/.test(s.slice(part.from,part.bodyFrom)))return;
      add(part.from,part.bodyFrom,part.bodyFrom===part.bodyTo&&!part.emptyTo?'\\strut{}':'');
    }
    if(next)add(part.treeTo,part.treeTo,nl+(part.depth?'':nl)+open.trimEnd());
    else add(part.treeTo,g.to,gaps?gaps.tail:'');
  }
  const move=pos=>pos+edits.reduce((d,e)=>e.from<=part.from?
    d+e.insert.length-e.to+e.from:d,0);
  const offset=out&&!part.depth&&part.bodyFrom===part.bodyTo&&!part.emptyTo?8:0;
  return {edits,next:{anchor:move(m.selection.anchor)-offset,head:move(m.selection.head)-offset}};
}

export function autoList(m){
  const {anchor,head}=m.selection;
  if(anchor!==head)return;
  const {block}=inside(m.doc,head);
  if(block?.type!=='paragraph'||block.wrapper||head-block.bodyFrom>11)return;
  const trigger=m.source.slice(block.bodyFrom,head).normalize('NFKC');
  const match=markerInput.exec(trigger+' ');
  const numbered=match&&/^\d+$/.test(match[2])&&readMarker(match);
  if(!numbered&&!/^[-+*•]$/.test(trigger))return;
  const nl=m.eol,name=numbered?'enumerate':'itemize';
  const start=numbered?numbered.start:1;
  // A definition inside enumerate is local to this list and needs no
  // preamble change, even when the project uses a custom list package.
  const style=numbered?.labelStyle;
  const format=style==='decimal-parens'?'(\\arabic{enumi})':
    style==='decimal-paren'?'\\arabic{enumi})':style==='decimal-comma'?'\\arabic{enumi}、':'';
  const label=format?'\\renewcommand{\\labelenumi}{'+format+'}'+nl:'';
  const counter=start>1?'\\setcounter{enumi}{'+(start-1)+'}'+nl:'';
  const prefix='\\begin{'+name+'}'+nl+label+counter+'\\item ';
  const text=m.source.slice(head,block.bodyTo).replace(/^(\s*)\[/,'$1'+literalBracket);
  return {edits:[{from:block.from,to:block.to,insert:prefix+text+nl+'\\end{'+name+'}'}],
    next:caret(block.from+prefix.length)};
}

export function listMarker(part){
  const {markerDepth:depth=part.depth,ordinal,ordered}=part;
  if(part.label!=null)return part.label;
  if(!ordered)return ['•','–','∗','·'][depth]??'•';
  if(part.group?.format)return part.group.format.replace('\\arabic{enumi}',String(ordinal));
  if(depth===1&&ordinal<=26)return '('+String.fromCharCode(96+ordinal)+')';
  if(depth===2&&ordinal<40){
    return 'x'.repeat(Math.floor(ordinal/10))+['','i','ii','iii','iv','v','vi','vii','viii','ix'][ordinal%10]+'.';
  }
  if(depth===3&&ordinal<=26)return String.fromCharCode(64+ordinal)+'.';
  return ordinal+'.';
}
