import {bounds,caret,inside,literalBracket,hasLabel} from './model.mjs';
import {labelDefinition,labelFormats,stems,bullets,bulletName,chineseNumbers,circled} from './list-formats.mjs';
import {toRoman} from '../latex/document-numbering.mjs';
import {asParagraphs,selectedBlocks} from './prose.mjs';
import {markerInput,listMarker as readMarker} from '../latex/list-numbering.mjs';
import {skipTrivia} from '../latex/source-structure.mjs';

// The parser also marks a recognized \setcounter as options. It stays
// on the parent when indenting an item, unlike an authored option list.
const hasOptions=g=>g.bodyFrom>g.from+8+g.name.length;

// A trailing \label is invisible and lies outside the last printed run.
// Do not move a list boundary past it or detach it from its owner.
export function itemAnchor(s,block,part){
  const next=block.items.find(it=>it.group===part.group&&it.from>part.from);
  return hasLabel(s.slice(part.from,next?.from??part.group.bodyTo));
}

// Keep the exact \item body, including any nested list attached to it.
// The edits touch only the two list boundaries and optional delimiter space.
export function changeLevel(m,out){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a);
  if(block?.type!=='list'||!part||b>part.bodyTo||part.custom)return;
  const {group:g}=part;
  if(!g||hasOptions(g)||out&&g.options||itemAnchor(m.source,block,part))return;
  const s=m.source,nl=m.eol;
  const open='\\begin{'+g.name+'}'+nl,close=nl+'\\end{'+g.name+'}';
  const before=block.items.filter(it=>it.group===g&&it.from<part.from).at(-1);
  const next=block.items.find(it=>it.group===g&&it.from>part.from);
  const edits=[];
  const add=(from,to,insert)=>edits.push({from,to,insert});
  if(!out){
    if(!before||block.items.some(it=>it.from>=part.from&&it.from<part.treeTo&&it.depth>=3))return;
    // The deepest visible predecessor may be a grandchild. Reopen
    // the direct child's environment so its existing counter continues.
    const sub=block.items.findLast(it=>it.from>before.from&&it.from<part.from&&it.depth===part.depth+1)?.group;
    if(sub?.name===g.name&&!sub.options&&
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
    if(next)add(part.treeTo,part.treeTo,nl+(part.depth?'':nl)+open.trimEnd()+
      (g.format?nl+labelDefinition(g.format,part.markerDepth)+nl:''));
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
  const at=Math.min(skipTrivia(m.source,head),block.bodyTo);
  const text=m.source.slice(head,at)+m.source.slice(at,block.bodyTo).replace(/^\[/,literalBracket);
  return {edits:[{from:block.from,to:block.to,insert:prefix+text+nl+'\\end{'+name+'}'}],
    next:caret(block.from+prefix.length+at-head)};
}

export function listMarker(part){
  const {markerDepth:depth=part.depth,ordinal,ordered}=part;
  if(part.label!=null)return part.label;
  if(!ordered)return bulletName(part.group?.format)??['•','–','∗','·'][depth]??'•';
  const format=part.group?.format;
  if(format===labelFormats['a.']||format===labelFormats['A.']){
    const base=format===labelFormats['a.']?96:64;
    return (ordinal<=26?String.fromCharCode(base+ordinal):ordinal)+'.';
  }
  if(format===labelFormats['I.'])return (ordinal<4000?toRoman(ordinal).toUpperCase():ordinal)+'.';
  if(format===labelFormats['i.'])return toRoman(ordinal)+'.';
  if(format===labelFormats['天干'])return stems[ordinal-1]??String(ordinal);
  if(format===labelFormats['中文'])return (chineseNumbers[ordinal-1]??ordinal)+'、';
  if(format===labelFormats['圈'])return circled[ordinal-1]??String(ordinal);
  if(format===labelFormats['甲'])return (stems[ordinal-1]??ordinal)+'、';
  if(format)return format.replace('\\arabic{enumi}',String(ordinal));
  if(depth===1&&ordinal<=26)return '('+String.fromCharCode(96+ordinal)+')';
  if(depth===2)return toRoman(ordinal)+'.';
  if(depth===3&&ordinal<=26)return String.fromCharCode(64+ordinal)+'.';
  return ordinal+'.';
}

// List formatting never rebuilds an item body. Local declarations leave
// counters, comments and the numbering of later lists in the user's hands.
export function listFormatEdit(m,style,marker){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  const s=m.source,nl=m.eol,edits=[];
  const add=(from,to,insert)=>edits.push({from,to,insert});
  const custom=style==='desc'||style==='•'&&marker!=null;
  if(custom&&!/^[^\\{}\[\]%$&#^_~\r\n]+$/u.test(marker??''))return;
  if(!block)return;
  if(style==='切换标记'){
    if(block.type==='list'&&!part?.ordered){
      const choices=['•','◦','▪'],current=bulletName(part.group?.format)??'•';
      style=choices[(choices.indexOf(current)+1)%choices.length];
    }else{
      const keys=Object.keys(labelFormats);
      const index=keys.findIndex(k=>labelFormats[k]===part?.group?.format);
      style=keys[(index<0&&part?.ordered?1:index+1)%keys.length];
    }
  }
  const bullet=!custom&&Object.hasOwn(bullets,style);
  if(!custom&&!bullet&&!Object.hasOwn(labelFormats,style))return;
  const env=custom&&style==='desc'?'description':custom||bullet?'itemize':'enumerate';
  const level=part?.markerDepth??0;
  const definition=custom?'':labelDefinition(bullet?bullets[style]:labelFormats[style],level);
  if(block.type==='list'){
    if(!part?.group||b>part.group.bodyTo||hasOptions(part.group))return;
    const g=part.group;
    if(custom){
      if(b>part.bodyTo||(style==='desc')!==(g.name==='description'))return;
      const start=part.from+5,option=skipTrivia(s,start);
      const explicit=part.custom&&s[option]==='[';
      const at=explicit?option:start;
      if(explicit&&(!s.startsWith('['+part.label+']',at)||/[\\{}%\r\n]/.test(part.label)))return;
      add(at,explicit?at+part.label.length+2:at,'['+marker+']');
    }else{
      if(block.items.some(item=>item.group===g&&item.custom)||g.name==='description')return;
      if(g.name!==env){
        // Changing the environment kind would renumber descendants.
        if(g.options||part.depth||block.items.some(item=>item.depth))return;
        add(g.from+7,g.bodyFrom-1,env);
        add(g.bodyTo+5,g.to-1,env);
      }
      if(g.format)add(g.formatFrom,g.formatFrom+labelDefinition(g.format,level).length,definition);
      else add(g.bodyFrom,g.bodyFrom,nl+definition+nl);
    }
  }else{
    const blocks=selectedBlocks(m);
    if(!blocks.length||custom&&blocks.length!==1||
      blocks.some((p,i)=>p.type!=='paragraph'||p.wrapper||p.from!==p.bodyFrom||
        i&&s.slice(blocks[i-1].to,p.from).trim()))return;
    const first=blocks[0],last=blocks.at(-1);
    const start='\\begin{'+env+'}'+nl+(definition?definition+nl:'');
    for(const p of blocks){
      add(p.from,p.from,(p===first?start:'')+'\\item'+(custom?'['+marker+']':'')+' ');
      if(!custom&&s[p.from]==='[')add(p.from,p.from+1,literalBracket);
    }
    const end=nl+'\\end{'+env+'}';
    if(last.from===last.to){
      const edit=edits.at(-1),at=last.from+edits.reduce((sum,e)=>sum+e.insert.length,0);
      edit.insert+=end;
      return {edits,next:caret(at)};
    }
    add(last.to,last.to,end);
  }
  const map=pos=>pos+edits.reduce((d,e)=>e.to<=pos&&
    !e.insert.startsWith(nl+'\\end{')?d+e.insert.length-(e.to-e.from):d,0);
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}
