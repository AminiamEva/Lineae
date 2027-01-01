import {bounds,caret,inside,guardInitial} from './model.mjs';
import {groupEnd,skipTrivia} from '../latex/source-structure.mjs';
export {labelTaken} from './reference-choices.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {namedColors} from './parse.mjs';
import {amsmathProviders,packageDeclarations} from '../latex/packages.mjs';

const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
// Source selections can stop in the middle of a control sequence. A paper
// operation may only start or end at an actual glyph or object boundary.
export function scopesAt(part,at){
  if(!part?.runs||at<part.bodyFrom||at>part.bodyTo)return;
  if(at===part.bodyFrom||at===part.bodyTo)return [];
  const run=part.runs.find(r=>r.from<=at&&at<=r.to);
  if(!run){
    // Ctrl+J can land between two closing braces, or between adjacent
    // commands. Only a known scope boundary grants a text insertion point.
    for(const r of part.runs){
      const i=r.scopes?.findIndex(t=>t.from===at||t.to===at);
      if(i>=0)return r.scopes.slice(0,i);
    }
    return;
  }
  if(at!==run.from&&at!==run.to){
    const i=at-run.from;
    if(run.type!=='text'||run.offsets||graphemes.segment(run.text).containing(i)?.index!==i)return;
  }
  return run.scopes??[];
}
// Select All owns the body up to the document delimiters. Only move its
// endpoints over padding and comments, never over a hidden command.
export function proseRanges(m){
  if(m.xe)return;
  let [a,b]=bounds(m.selection);
  const {blocks,from,to}=m.doc;
  if(a===from&&b===to&&a<b&&blocks[0]?.type==='paragraph'&&blocks.at(-1).type==='paragraph'){
    const start=blocks[0].bodyFrom,end=blocks.at(-1).bodyTo;
    if(skipTrivia(m.source,a)===start&&skipTrivia(m.source,blocks.at(-1).emptyTo??end)===b){
      a=start;b=end;
    }
  }
  const first=inside(m.doc,a),last=inside(m.doc,b);
  if(!scopesAt(first.part,a)||!scopesAt(last.part,b))return;
  if(first.part===last.part)return [{...first,a,b}];
  if(first.block===last.block||first.part!==first.block||last.part!==last.block)return;
  const selected=blocks.slice(blocks.indexOf(first.block),blocks.indexOf(last.block)+1);
  if(selected.some(p=>p.type!=='paragraph'||p.container!==first.block.container))return;
  return selected.map(p=>({block:p,part:p,a:Math.max(a,p.bodyFrom),b:Math.min(b,p.bodyTo)}));
}
export const afterBreak=(s,part,at)=>part.runs.some(r=>r.text==='\n'&&r.to<=at&&
  s.endsWith('\\\\',r.to)&&skipTrivia(s,r.to)>=at);
// Removing a wrapper next to \item or \\ must not promote visible text
// to an optional label or row height. A starred break can also take [..].
export function optionalBoundary(s,block,part,at){
  return at===part.bodyFrom&&(block.type==='list'||block.type==='table')||
    // A leading \strut{} belongs to the same editing range as the break.
    // Its trailing control symbol determines whether TeX can read a length.
    part.runs.some(r=>r.text==='\n'&&r.to<=at&&
      (s.endsWith('\\\\',r.to)||s.endsWith('\\\\*',r.to))&&skipTrivia(s,r.to)>=at);
}

// Unicode TeX engines consume following letters as part of a control word. Terminate
// known literal commands before joining them with text. Unknown commands may
// use the next group as an argument, so never invent one on their behalf.
export function controlPrefix(s,part,at,next){
  if(next?.startsWith('*')&&afterBreak(s,part,at))return '[0pt]';
  if((part.afterControl&&at===part.from||part.group&&at===part.bodyFrom&&s.slice(part.from,at)==='\\item')&&
    /^[\p{L}@]/u.test(next??''))return ' ';
  // The shared math scanner deliberately rejects mixed $ and $$ delimiters.
  // A join must not turn two editable formulas into one ambiguous raw span.
  if(s[at-1]==='$'&&next?.startsWith('$')&&part.runs.some(r=>r.type==='math'&&r.to===at))return;
  if(!/[A-Za-z@]/.test(s[at-1]??'')||!/^[\p{L}@ ]/u.test(next??''))return '';
  const run=part.runs.find(r=>r.to===at);
  if(!run||!/^\\[A-Za-z@]+$/.test(s.slice(run.from,at)))return '';
  if(run.type==='text')return '{}';
}

export const textMarks={bold:'textbf',italic:'textit',underline:'underline',strike:'sout',
  smallcaps:'textsc',mono:'texttt',sans:'textsf',roman:'textrm',
  superscript:'textsuperscript',subscript:'textsubscript',box:'fbox'};
export {fontSizes} from './font-sizes.mjs';
export function markOpen(mark){
  if(mark==='underline:double')return '\\uuline{';
  if(mark==='underline:wavy')return '\\uwave{';
  if(Object.hasOwn(textMarks,mark))return '\\'+textMarks[mark]+'{';
  const [key,value,height]=mark.split(':');
  if(['raise','width','resize'].includes(key)&&texDimension(value)!=null){
    if(key==='raise')return '\\raisebox{'+value+'}{';
    if(key==='width')return '\\makebox['+value+']{';
    if(height==='!'||texDimension(height)!=null)return '\\resizebox{'+value+'}{'+height+'}{';
  }
  // A document default (e.g. 10.95pt) may fall between the ribbon presets.
  if(key==='size'&&/^\d+(?:\.\d+)?$/.test(value)&&+value>=5&&+value<=100)
    return '{\\fontsize{'+value+'pt}{'+Number((1.2*value).toFixed(2))+'pt}\\selectfont ';
  if(/^(?:color|background):#[0-9a-f]{6}$/i.test(mark)&&['color','background'].includes(key))
    return (key==='color'?'\\textcolor':'\\colorbox')+'[HTML]{'+value.slice(1).toUpperCase()+'}{';
  if(namedColors.has(value)){
    if(key==='color')return '\\textcolor{'+value+'}{';
    if(key==='background')return '\\colorbox{'+value+'}{';
  }
}

// Only a fragment with a known parent lacks an editable preamble. A mark
// already active on the selection is being removed, not introduced.
export function missingProjectPackage(m,marks){
  const {from,inherited}=m.doc;
  if(from||!inherited?.loaded)return;
  const {loaded,shadowed}=inherited;
  for(const mark of marks){
    if(mark.endsWith(':auto'))continue;
    if(mark.startsWith('underline:')&&!loaded.has('ulem'))return 'ulem';
    if(mark.startsWith('highlight:')||/^(?:color|background):#/.test(mark)){
      if(!['xcolor','xxcolor','tikz','pgf','tcolorbox'].some(pkg=>loaded.has(pkg)))return 'xcolor';
      if(mark.startsWith('highlight:')&&!loaded.has('soul'))return 'soul';
    }else if(mark==='listings'&&!loaded.has('listings'))return 'listings';
    else if(mark==='array'){
      if(!loaded.has('array')&&!loaded.has('tabularx'))return 'array';
    }else if(mark==='graphicx'){
      if(!loaded.has('graphicx')&&!loaded.has('graphics')&&!shadowed?.has('resizebox'))return 'graphicx';
    }else if(mark==='amsmath'||mark==='mathEnvironment'){
      if(!loaded.has('amsmath')&&!amsmathProviders.some(p=>loaded.has(p))&&
        (mark==='mathEnvironment'||!shadowed?.has('eqref')))return 'amsmath';
    }else if(mark==='hyperref'){
      if(!loaded.has('hyperref')&&!shadowed?.has('href'))return 'hyperref';
    }else if(mark==='strike'||/^(color|background):/.test(mark)){
      const [a,b]=bounds(m.selection);
      if(a!==b&&scopesAt(inside(m.doc,a).part,a)?.at(-1)?.mark===mark)continue;
      if(mark==='strike'){
        if(!loaded.has('ulem')&&!shadowed?.has('sout'))return 'ulem';
      }else if(!['xcolor','xxcolor','tikz','pgf','tcolorbox'].some(p=>loaded.has(p))&&
        !(loaded.has('color')&&!mark.includes('#'))&&
        !shadowed?.has(mark.startsWith('color:')?'textcolor':'colorbox'))return 'xcolor';
    }
  }
}
export function withPackages(m,op,marks){
  if(!op?.edits?.length||!marks.length)return op;
  if(!m.doc.from)return missingProjectPackage(m,marks)?undefined:op;
  const ps=m.doc.declarationPreamble;
  if(ps==null)return;
  const at=ps.length;
  const declared=packageDeclarations(ps).filter(p=>p.scope==='document');
  const loaded=new Set(declared.map(p=>p.name));
  let insert='';
  for(const pkg of ['graphicx','amsmath','array','listings']){
    if(marks.includes(pkg)&&!loaded.has(pkg))insert+='\\usepackage{'+pkg+'}'+m.eol;
  }
  if(marks.some(k=>k==='strike'||k==='underline:double'||k==='underline:wavy')&&!loaded.has('ulem'))insert+='\\usepackage[normalem]{ulem}'+m.eol;
  const highlight=marks.some(k=>k.startsWith('highlight:'));
  if((highlight||marks.some(k=>/^(color|background):/.test(k)&&!k.endsWith(':auto')))&&!loaded.has('xcolor'))insert+='\\usepackage{xcolor}'+m.eol;
  if(highlight&&!loaded.has('soul'))insert+='\\usepackage{soul}'+m.eol;
  if(!insert)return op;
  const shift=n=>n+insert.length;
  const before=highlight?declared.find(p=>p.name==='soul')?.from??at:at;
  return {...op,edits:[{from:before,to:before,insert},...op.edits],
    next:{anchor:shift(op.next.anchor),head:shift(op.next.head)}};
}

// Only re-open wrappers whose complete prefix is understood. Preserve links,
// escaped literals and the spelling of arguments under retained marks.
export function clearStyle(m,family='all'){
  let [a,b]=bounds(m.selection);
  const {part,block}=inside(m.doc,a),s=m.source;
  if(a===b||!scopesAt(part,a)||!scopesAt(part,b))return;
  const all=new Set(part.runs.flatMap(r=>r.scopes??[]));
  const edits=[];
  const matching=mark=>family==='all'||(family==='font'?['roman','sans','mono'].includes(mark):
    mark===family||mark.startsWith(family+':'));
  // A visual selection often starts just inside several nested commands.
  // Lift complete wrappers before deciding which ones require splitting.
  for(const scope of [...all].reverse()){
    if(!matching(scope.mark)||scope.link||scope.internalLink)continue;
    if(a===scope.bodyFrom&&b>=scope.bodyTo)a=scope.from;
    if(b===scope.bodyTo&&a<=scope.bodyFrom)b=scope.to;
  }
  for(const scope of all){
    const {from,to,bodyFrom,bodyTo,mark}=scope;
    if(scope.link||scope.internalLink||!matching(mark)||a>=bodyTo||b<=bodyFrom)continue;
    const open=s.slice(from,bodyFrom);
    if(open.includes('%'))return;
    if(a<=bodyFrom&&b>=bodyTo){
      edits.push({from,to:bodyFrom,insert:''},{from:bodyTo,to,insert:''});
    }else{
      // Repeating a fixed-width box would assign its whole width to both
      // remnants. Only clear that property from the complete box.
      if(/^(?:width|resize):/.test(mark))return;
      // Split the wrapper on either side without disturbing its siblings.
      // Do not cut through an inner wrapper with a different boundary.
      if([...all].some(inner=>inner!==scope&&from<inner.from&&inner.to<to&&
        (inner.from<a&&a<inner.to||inner.from<b&&b<inner.to)))return;
      edits.push(a<=bodyFrom?{from,to:bodyFrom,insert:''}:{from:a,to:a,insert:s.slice(bodyTo,to)});
      if(b>=bodyTo)edits.push({from:bodyTo,to,insert:''});
      else{
        // Control words consume the next ordinary space when a declaration
        // reopens in the middle of a sentence. Preserve authored line ends.
        const space=/\\[a-zA-Z@]+\s*$/.test(open)&&/\s/.test(s[b])&&
          part.runs.find(r=>r.from===b&&r.text===' '&&/^\s+$/.test(s.slice(b,r.to)));
        const eol=space&&s.slice(b,space.to).match(/[\r\n][\s\S]*/)?.[0];
        const insert=space?open+'\\space{}'+(eol?'%'+eol:''):open;
        edits.push({from:b,to:space?space.to:b,insert});
      }
    }
  }
  // Removing several nested braces can create a single new token boundary.
  const merged=[];
  for(const edit of edits.sort((x,y)=>x.from-y.from)){
    const prev=merged.at(-1);
    if(prev&&!prev.insert&&!edit.insert&&prev.to===edit.from)prev.to=edit.to;
    else merged.push(edit);
  }
  const literals=[];
  for(const edit of merged){
    if(edit.insert)continue;
    const guard=controlPrefix(s,part,edit.from,s.slice(edit.to,edit.to+2));
    if(guard===undefined)return;
    edit.insert=guard;
    if(!guard&&optionalBoundary(s,block,part,edit.from)){
      const from=skipTrivia(s,edit.to);
      if(from>=part.bodyTo)continue;
      const insert=guardInitial(s[from]??'',block.type!=='list'||edit.from!==part.bodyFrom);
      if(insert&&insert!==s[from])literals.push({from,to:from+1,insert});
    }
  }
  if(literals.length){
    merged.push(...literals);
    merged.sort((a,b)=>a.from-b.from);
  }
  const map=(p,left)=>p+merged.reduce((d,e)=>d+(e.from<p||e.from===p&&left?
    e.insert.length-Math.min(e.to-e.from,p-e.from):0),0);
  const first=map(a,true),last=map(b,false);
  return {edits:merged,next:m.selection.anchor<=m.selection.head?{anchor:first,head:last}:{anchor:last,head:first}};
}

// Removing a block delimiter must not merge its neighbours into the text.
export function asParagraphs(m,block,text,previousUnwrapped=false){
  const blocks=m.doc.blocks,i=blocks.indexOf(block);
  const gap=(p,from,to,unwrap=false)=>p?.type==='paragraph'&&(!p.wrapper||unwrap)&&
    /^[ \t]*(?:(?:\r\n?|\n)[ \t]*)?$/.test(m.source.slice(from,to))?m.eol.repeat(2):'';
  const before=i<0?blocks.findLast(p=>p.to<=block.from):blocks[i-1];
  const after=i<0?blocks.find(p=>p.from>=block.to):blocks[i+1];
  const lead=gap(before,before?.to,block.from,previousUnwrapped);
  const tail=gap(after,block.to,after?.from);
  return {lead,tail,insert:lead+text+tail};
}

export function selectedBlocks(m){
  const [a,b]=bounds(m.selection);
  const {part,block}=inside(m.doc,a);
  if(part?.argument||a!==b&&inside(m.doc,b).part?.argument)return [];
  return a===b?[block].filter(Boolean):m.doc.blocks.filter(p=>p.from<b&&p.to>a);
}

export function paragraphStyle(m,name){
  const {anchor,head:focus}=m.selection,s=m.source,nl=m.eol;
  let blocks=selectedBlocks(m);
  if(!blocks.length||blocks.some(p=>p.type!=='paragraph'||p.argument))return;
  // Xe exposes a shared environment as paragraph children. Only consume
  // its delimiters when the selection covers every enclosed block.
  const first=blocks[0],last=blocks.at(-1),owner=first.container;
  if(['center','flushleft','flushright','quote'].includes(owner?.name)){
    if(blocks.some(p=>p.container!==owner||p.wrapper)||
       m.doc.blocks.some(p=>p.from>=owner.from&&p.to<=owner.to&&(p.from<first.from||p.to>last.to)))return;
    blocks=[{...owner,wrapper:owner.name,bodyFrom:first.from,bodyTo:last.to}];
  }
  const edits=[];
  let previousUnwrapped=false;
  const ranges=[];
  for(const p of blocks){
    const {from,to,bodyFrom,bodyTo,emptyTo}=p;
    if((p.wrapper||p.paragraphAttrs)&&(/%/.test(s.slice(from,bodyFrom))||/%/.test(s.slice(emptyTo??bodyTo,to))))return;
    const next=name==='justify'||name==='quote'&&p.wrapper==='quote'?null:name;
    if(next===(p.wrapper??null)){previousUnwrapped=false;continue;}
    const head=next?'\\begin{'+next+'}'+nl:'';
    const tail=next?nl+'\\end{'+next+'}':'';
    // The editable range omits zero-width source commands such as labels.
    // Change only the environment delimiters and surrounding whitespace.
    // Paragraph declarations belong to the content of the new environment.
    let start=p.paragraphAttrs?from:bodyFrom,end=p.paragraphAttrs?to:emptyTo??bodyTo;
    if(p.wrapper){
      const open=groupEnd(s,skipTrivia(s,from+'\\begin'.length)),close=s.lastIndexOf('\\end',to-1);
      if(open<0||open>bodyFrom||close<end)return;
      start=open+s.slice(open,bodyFrom).match(/^\s*/)[0].length;
      end=close-s.slice(end,close).match(/\s*$/)[0].length;
    }
    const text=s.slice(start,end)||'\\strut{}';
    const unwrapped=!next&&asParagraphs(m,p,text,previousUnwrapped);
    previousUnwrapped=!!unwrapped;
    edits.push({from,to,insert:unwrapped?unwrapped.insert:head+text+tail});
    ranges.push({start,end,leading:unwrapped?unwrapped.lead.length:head.length});
  }
  const map=pos=>{
    let delta=0;
    for(const [i,{from,to,insert}] of edits.entries()){
      if(pos<from)break;
      if(pos<=to){
        const {start,end,leading}=ranges[i];
        return from+delta+leading+Math.max(0,Math.min(pos,end)-start);
      }
      delta+=insert.length-(to-from);
    }
    return pos+delta;
  };
  return {edits,next:{anchor:map(anchor),head:map(focus)}};
}

export function horizontalRule(m){
  const {head,anchor}=m.selection,{block,part}=inside(m.doc,head);
  if(!block||head!==anchor||block.argument||block.aligned||part?.argument)return;
  const gap=m.eol.repeat(2);
  const insert=gap+'\\hrule'+gap+'\\strut{}';
  return {edits:[{from:block.to,to:block.to,insert}],next:caret(block.to+insert.length-8)};
}
