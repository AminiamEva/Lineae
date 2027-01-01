import {bounds,caret,inside,literalBracket,hasLabel} from './model.mjs';
import {alphaSequence} from '../latex/counter-profile.mjs';
import {labelDefinition,labelFormats,stems,legacyBullets,bullets,inputLabel,counterLabel,homeNumbers,bulletName,chineseNumbers,circled} from './list-formats.mjs';
import {toRoman} from '../latex/document-numbering.mjs';
import {asParagraphs,selectedBlocks} from './prose.mjs';
import {chineseNumber} from '../latex/chinese-numbering.mjs';
import {chineseSupport} from './chinese.mjs';
import {analyzeCtexSource} from '../latex/ctex-source.mjs';
import {around} from './ribbon-edits.mjs';
import {bulletLabel,markerInput,listMarker as readMarker} from '../latex/list-numbering.mjs';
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

// Lift a contiguous set of siblings without rebuilding any other item.
// Counter resets typed by the list rule travel with the remaining list.
function liftRoot(m,block,items,before,next){
  const s=m.source,g=items[0].group,first=items[0],last=items.at(-1),gap=m.eol.repeat(2);
  const header=s.slice(g.bodyFrom,block.items[0].from);
  const declared=g.format?labelDefinition(g.format):'';
  const counter=block.items[0].ordinal-1;
  if(header.replace(/\s/g,'')!==(declared+(counter?'\\setcounter{enumi}{'+counter+'}':'')).replace(/\s/g,''))return;
  if(g.name==='description'||!s.startsWith('\\begin{'+g.name+'}',g.from)||!s.endsWith('\\end{'+g.name+'}',g.to))return;
  const {lead,tail}=asParagraphs(m,block,'');
  const from=before?first.from:g.from,to=next?last.treeTo:g.to;
  let insert=before?'\\end{'+g.name+'}'+gap:lead;
  const offsets=[];
  for(const [i,p] of items.entries()){
    if(p.treeTo!==p.to||!/^\\item\s*$/.test(s.slice(p.from,p.bodyFrom))||
       s.slice(p.to,items[i+1]?.from??(next?last.treeTo:g.bodyTo)).trim())return;
    if(i)insert+=gap;
    offsets.push(from+insert.length-p.bodyFrom);
    insert+=s.slice(p.bodyFrom,p.bodyTo)||'\\strut{}';
  }
  insert+=next?gap+s.slice(g.from,block.items[0].from):tail;
  const map=pos=>pos+offsets[pos>first.bodyTo?offsets.length-1:0];
  return {edits:[{from,to,insert}],next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}

// Keep the exact \item body, including any nested list attached to it.
// The edits touch only the two list boundaries and optional delimiter space.
export function changeLevel(m,out){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a);
  if(block?.type!=='list'||!part?.group||a<part.bodyFrom||!m.xe&&b>part.bodyTo)return;
  const g=part.group,last=b<=part.bodyTo?part:inside(m.doc,b).part;
  if(last?.group!==g||b>last.bodyTo||hasOptions(g))return;
  const items=block.items.filter(it=>it.group===g&&it.from>=part.from&&it.from<=last.from);
  if(items.some(it=>it.custom))return;
  const s=m.source,nl=m.eol;
  const open='\\begin{'+g.name+'}'+nl,close=nl+'\\end{'+g.name+'}';
  const before=block.items.filter(it=>it.group===g&&it.from<part.from).at(-1);
  const next=block.items.find(it=>it.group===g&&it.from>last.from);
  if(hasLabel(s.slice(part.from,next?.from??g.bodyTo)))return;
  if(m.xe&&out&&!part.depth)return liftRoot(m,block,items,before,next);
  if(out&&g.options)return;
  const edits=[];
  const add=(from,to,insert)=>edits.push({from,to,insert});
  if(!out){
    if(!before||block.items.some(it=>it.from>=part.from&&it.from<last.treeTo&&it.depth>=3))return;
    // The deepest visible predecessor may be a grandchild. Reopen
    // the direct child's environment so its existing counter continues.
    const sub=block.items.findLast(it=>it.from>before.from&&it.from<part.from&&it.depth===part.depth+1)?.group;
    if(sub?.name===g.name&&!sub.options&&
        /^\s*$/.test(s.slice(sub.to,part.from))){
      add(sub.bodyTo,sub.to,'');
    }else add(part.from,part.from,open);
    add(last.treeTo,last.treeTo,close);
  }else{
    // Never remove comments, numbering directives or custom labels.
    if(!before&&!/^\s*$/.test(s.slice(g.bodyFrom,part.from))||
        !next&&!/^\s*$/.test(s.slice(last.treeTo,g.bodyTo)))return;
    const gaps=!part.depth&&asParagraphs(m,block,'');
    if(before)add(part.from,part.from,close+nl+(part.depth?'':nl));
    else add(g.from,part.from,gaps?gaps.lead:'');
    if(!part.depth){
      if(part.treeTo!==part.to||!/^(?:\\item)[ \t\r\n]*$/.test(s.slice(part.from,part.bodyFrom)))return;
      add(part.from,part.bodyFrom,part.bodyFrom===part.bodyTo&&!part.emptyTo?'\\strut{}':'');
    }
    if(next)add(last.treeTo,last.treeTo,nl+(part.depth?'':nl)+open.trimEnd()+
      (g.format?nl+labelDefinition(g.format,part.markerDepth)+nl:''));
    else add(last.treeTo,g.to,gaps?gaps.tail:'');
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
  if(block?.type!=='paragraph'||block.wrapper||block.argument||block.paragraphAttrs||head-block.bodyFrom>17)return;
  const s=m.source,trigger=s.slice(block.bodyFrom,head);
  // NFKC before the shared rule would turn ① into an ordinary, bare 1.
  const match=markerInput.exec(trigger+' ');
  const numbered=match&&(m.xe||/^\d+$/.test(match[2].normalize('NFKC')))&&readMarker(match);
  if(!numbered&&!/^[-+*•]$/.test(trigger.normalize('NFKC')))return;
  const nl=m.eol,name=numbered?'enumerate':'itemize';
  const start=numbered?numbered.start:1;
  if(start>2147483646)return;
  const style=numbered?.labelStyle,format=inputLabel(style,start);
  if(style&&!format)return;
  const at=Math.min(skipTrivia(s,head),block.bodyTo);
  const text=s.slice(head,at)+s.slice(at,block.bodyTo).replace(/^\[/,literalBracket);
  const close='\\end{'+name+'}';
  const previous=m.doc.blocks[m.doc.blocks.indexOf(block)-1];
  if(m.xe&&previous?.type==='list'&&previous.container===block.container&&!s.slice(previous.to,block.from).trim()){
    const last=previous.items.findLast(item=>!item.depth);
    const g=last.group;
    if(g.name===name&&!hasOptions(g)&&!previous.items.some(item=>!item.depth&&item.custom)&&
      (!numbered||last.ordinal+1===start)&&(g.format??null)===(format??null)&&s.endsWith(close,g.to)){
      const before=g.to-close.length;
      const prefix=/\s/.test(s[before-1])?'\\item ':nl+'\\item ';
      return {edits:[{from:before,to:before,insert:prefix+text+nl},{from:previous.to,to:block.to,insert:''}],
        next:caret(before+prefix.length+at-head)};
    }
  }
  const label=format?labelDefinition(format)+nl:'';
  const counter=start>1?'\\setcounter{enumi}{'+(start-1)+'}'+nl:'';
  const prefix='\\begin{'+name+'}'+nl+label+counter+'\\item ';
  const op={edits:[{from:block.from,to:block.to,insert:prefix+text+nl+close}],
    next:caret(block.from+prefix.length+at-head)};
  return m.xe&&format?numberSupport(m,op,format):op;
}

function counterText(kind,n){
  switch(kind){
    case 'lower-alpha':case 'upper-alpha':if(n>26)return n;return alphaSequence(n,kind==='upper-alpha');
    case 'lower-alphalph':case 'upper-alphalph':return alphaSequence(n,kind==='upper-alphalph');
    case 'lower-roman':return n<4000?toRoman(n):n;
    case 'upper-roman':return n<4000?toRoman(n).toUpperCase():n;
    case 'cjk-heavenly-stem':return stems[n-1]??n;
    case 'cjk-ideographic':return chineseNumber(n);
    case 'circled-decimal':return n<=20?String.fromCodePoint(0x245f+n):n;
    default:return n;
  }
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
  const label=counterLabel(format);
  if(label)return label.left+counterText(label.kind,ordinal)+label.right;
  if(format)return format.replace('\\arabic{enumi}',String(ordinal));
  if(depth===1&&ordinal<=26)return '('+String.fromCharCode(96+ordinal)+')';
  if(depth===2)return toRoman(ordinal)+'.';
  if(depth===3&&ordinal<=26)return String.fromCharCode(64+ordinal)+'.';
  return ordinal+'.';
}

// List formatting never rebuilds an item body. Local declarations leave
// counters, comments and the numbering of later lists in the user's hands.
export function homeListEdit(m,key,value){
  const ordered=key==='numberStyle';
  if(typeof value!=='string'||(ordered?!Object.hasOwn(homeNumbers,value):key!=='bulletStyle'||!bullets.includes(bulletLabel(value))))return;
  const format=ordered?homeNumbers[value]:bulletLabel(value);
  const op=listFormatEdit(m,null,null,{ordered,format});
  return op&&ordered?numberSupport(m,op,format):op;
}

function numberSupport(m,op,format){
  const {kind,right}=counterLabel(format);
  const cjk=kind.startsWith('cjk-')||right==='、';
  const inherited=m.doc.inherited?.loaded;
  const hasCtex=inherited?.has('ctex')||m.doc.inherited?.parsed?.documentClasses.some(c=>/^ctex(art|rep|book|beamer)$/.test(c.name));
  if(cjk&&!hasCtex){
    if(inherited&&!inherited.has('xeCJK'))return;
    op=chineseSupport(m,op)??op;
  }
  const pkg=kind.endsWith('alphalph')?'alphalph':kind==='cjk-ideographic'&&!hasCtex&&
    (inherited?.has('xeCJK')||analyzeCtexSource(m.source.slice(0,m.doc.from)).hasOtherCjkProvider)?'zhnumber':null;
  if(!pkg)return op;
  const extra=around(m,[],pkg);
  if(!extra)return;
  if(!extra.edits.length)return op;
  const delta=extra.edits[0].insert.length;
  return {edits:[...extra.edits,...op.edits],next:{anchor:op.next.anchor+delta,head:op.next.head+delta}};
}

export function listFormatEdit(m,style,marker,home){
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
  const bullet=!custom&&Object.hasOwn(legacyBullets,style);
  if(!home&&!custom&&!bullet&&!Object.hasOwn(labelFormats,style))return;
  const env=custom&&style==='desc'?'description':custom||bullet||home?.ordered===false?'itemize':'enumerate';
  const level=part?.markerDepth??0;
  const definition=custom?'':labelDefinition(home?.format??(bullet?legacyBullets[style]:labelFormats[style]),level);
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
      if(block.items.some(item=>m.xe&&item.depth||item.group===g&&item.custom)||g.name==='description')return;
      if(g.name!==env){
        // Changing the environment kind would renumber descendants.
        if(g.options||part.depth||block.items.some(item=>item.depth)||hasLabel(s.slice(g.from,g.to)))return;
        if(!s.startsWith('\\begin{'+g.name+'}',g.from)||!s.startsWith('\\end{'+g.name+'}',g.bodyTo))return;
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
    edits.push({from:last.to,to:last.to,insert:end,trailing:true});
  }
  const map=pos=>pos+edits.reduce((d,e)=>e.to<pos||e.to===pos&&!e.trailing?d+e.insert.length-(e.to-e.from):d,0);
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}
