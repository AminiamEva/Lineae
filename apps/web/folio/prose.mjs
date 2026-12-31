import {resolvePackages,resolveTheoremDeclarations} from '../latex/packages.mjs';
import {bounds,caret,inside} from './model.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {namedColors} from './parse.mjs';

export const textMarks={bold:'textbf',italic:'textit',underline:'underline',strike:'sout',
  smallcaps:'textsc',mono:'texttt',sans:'textsf',roman:'textrm',
  superscript:'textsuperscript',subscript:'textsubscript',box:'fbox'};
export const fontSizes=[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72];
export function markOpen(mark){
  if(Object.hasOwn(textMarks,mark))return '\\'+textMarks[mark]+'{';
  const [key,value,height]=mark.split(':');
  if(['raise','width','resize'].includes(key)&&texDimension(value)!=null){
    if(key==='raise')return '\\raisebox{'+value+'}{';
    if(key==='width')return '\\makebox['+value+']{';
    if(height==='!'||texDimension(height)!=null)return '\\resizebox{'+value+'}{'+height+'}{';
  }
  if(key==='size'&&fontSizes.includes(+value))
    return '{\\fontsize{'+value+'pt}{'+Number((1.2*value).toFixed(2))+'pt}\\selectfont ';
  if(namedColors.has(value)){
    if(key==='color')return '\\textcolor{'+value+'}{';
    if(key==='background')return '\\colorbox{'+value+'}{';
    if(key==='highlight')return '{\\sethlcolor{'+value+'}\\hl{';
  }
  if(/^#[\dA-Fa-f]{6}$/.test(value??'')){
    const hex=value.slice(1).toUpperCase();
    if(key==='color')return '\\textcolor[HTML]{'+hex+'}{';
    if(key==='highlight')return '{\\definecolor{lineaehl}{HTML}{'+hex+'}\\sethlcolor{lineaehl}\\hl{';
  }
}

// Soul's colour setting and \hl share an outer group. Keep all generated
// splits and partial clears balanced instead of assuming one brace per mark.
export const markClose=mark=>mark.startsWith('highlight:')?'}}':'}';

export function withPackages(m,op,marks){
  if(!op?.edits||!m.doc.from)return op;
  const ps=m.source.slice(0,m.doc.from),at=ps.lastIndexOf('\\begin{document}');
  if(at<0)return op;
  const loaded=new Set();
  for(const match of ps.replace(/%[^\n\r]*/g,'').matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g)){
    for(const name of match[1].split(','))loaded.add(name.trim());
  }
  let insert='';
  for(const pkg of ['graphicx','amsmath','array','booktabs','float','wrapfig','caption']){
    if(marks.includes(pkg)&&!loaded.has(pkg))insert+='\\usepackage{'+pkg+'}'+m.eol;
  }
  if(marks.includes('strike')&&!loaded.has('ulem'))insert+='\\usepackage[normalem]{ulem}'+m.eol;
  if(marks.some(k=>/^(color|background|highlight):/.test(k))&&!loaded.has('xcolor'))insert+='\\usepackage{xcolor}'+m.eol;
  if(marks.some(k=>k.startsWith('highlight:'))&&!loaded.has('soul'))insert+='\\usepackage{soul}'+m.eol;
  if(!insert)return op;
  const shift=n=>n+insert.length;
  return {...op,edits:[{from:at,to:at,insert},...op.edits],
    next:{anchor:shift(op.next.anchor),head:shift(op.next.head)}};
}

// Only re-open wrappers whose complete prefix is understood. Preserve links,
// escaped literals and the spelling of arguments under retained marks.
export function clearStyle(m,family='all'){
  let [a,b]=bounds(m.selection);
  const {part}=inside(m.doc,a),s=m.source;
  if(!part?.runs||a===b||b>part.bodyTo)return;
  const all=new Set(part.runs.flatMap(r=>r.scopes??[]));
  const edits=[];
  const matching=mark=>family==='all'||(family==='font'?['roman','sans','mono'].includes(mark):
    mark===family||mark.startsWith(family+':'));
  // A visual selection often starts just inside several nested commands.
  // Lift complete wrappers before deciding which ones require splitting.
  for(const scope of [...all].reverse()){
    if(!matching(scope.mark)||scope.link)continue;
    if(a===scope.bodyFrom&&b>=scope.bodyTo)a=scope.from;
    if(b===scope.bodyTo&&a<=scope.bodyFrom)b=scope.to;
  }
  for(const scope of all){
    const {from,to,bodyFrom,bodyTo,mark}=scope;
    if(scope.link||!matching(mark)||a>=bodyTo||b<=bodyFrom)continue;
    const open=s.slice(from,bodyFrom);
    if(open.includes('%'))return;
    if(a<=bodyFrom&&b>=bodyTo){
      edits.push({from,to:bodyFrom,insert:''},{from:bodyTo,to,insert:''});
    }else{
      // Split the wrapper on either side without disturbing its siblings.
      // Do not cut through an inner wrapper with a different boundary.
      if([...all].some(inner=>inner!==scope&&from<inner.from&&inner.to<to&&
        (inner.from<a&&a<inner.to||inner.from<b&&b<inner.to)))return;
      edits.push(a<=bodyFrom?{from,to:bodyFrom,insert:''}:{from:a,to:a,insert:markClose(mark)});
      edits.push(b>=bodyTo?{from:bodyTo,to,insert:''}:{from:b,to:b,insert:open});
    }
  }
  const map=(p,left)=>p+edits.reduce((d,e)=>d+(e.from===e.to?
    (e.from<p||e.from===p&&left?e.insert.length:0):Math.max(0,Math.min(e.to,p)-e.from)*-1),0);
  const first=map(a,true),last=map(b,false);
  return {edits,next:m.selection.anchor<=m.selection.head?{anchor:first,head:last}:{anchor:last,head:first}};
}

export function paragraphStyle(m,name){
  const [a,b]=bounds(m.selection),s=m.source,nl=m.eol;
  const blocks=m.doc.blocks.filter(p=>p.from<=b&&p.to>=a);
  if(!blocks.length||blocks.some(p=>p.type!=='paragraph'))return;
  const edits=[];
  let delta=0;
  for(const p of blocks){
    const {from,to,bodyFrom,bodyTo,emptyTo}=p;
    if(p.wrapper&&(/%/.test(s.slice(from,bodyFrom))||/%/.test(s.slice(emptyTo??bodyTo,to))))return;
    const next=name==='justify'||name==='quote'&&p.wrapper==='quote'?null:name;
    if(next===p.wrapper)continue;
    const head=next?'\\begin{'+next+'}'+nl:'';
    const tail=next?nl+'\\end{'+next+'}':'';
    const text=s.slice(bodyFrom,emptyTo??bodyTo)||'\\strut{}';
    edits.push({from,to,insert:head+text+tail});
    if(p===blocks[0])delta=from+head.length-bodyFrom;
  }
  return {edits,next:caret(Math.max(blocks[0].from,a+delta))};
}

export function horizontalRule(m){
  const {head,anchor}=m.selection,{block}=inside(m.doc,head);
  if(!block||head!==anchor)return;
  const gap=m.eol.repeat(2);
  const insert=gap+'\\hrule'+gap+'\\strut{}';
  return {edits:[{from:block.to,to:block.to,insert}],next:caret(block.to+insert.length-8)};
}

// Match the regular editor's wrapIn command. Preserve the selected
// paragraph bodies byte for byte and add missing declarations once.
export function theoremWrap(m,kind){
  if(!['definition','theorem','lemma','proof'].includes(kind))return;
  const [a,b]=bounds(m.selection),s=m.source;
  const blocks=m.doc.blocks.filter(p=>p.from<=b&&p.to>=a);
  if(!blocks.length||blocks.some(p=>p.type!=='paragraph'||p.wrapper)||
      blocks.some((p,i)=>i&&s.slice(blocks[i-1].to,p.from).trim()))return;
  const first=blocks[0],last=blocks.at(-1);
  if(a<first.from||b>last.to)return;
  const open='\\begin{'+kind+'}'+m.eol,close=m.eol+'\\end{'+kind+'}';
  const edits=[{from:first.from,to:first.from,insert:open},{from:last.to,to:last.to,insert:close}];
  const at=s.lastIndexOf('\\begin{document}',m.doc.from);
  let delta=open.length;
  if(at>=0){
    const preamble=s.slice(0,at);
    const lines=resolvePackages(preamble,open).filter(p=>p.name==='amsthm').map(()=> '\\usepackage{amsthm}');
    lines.push(...resolveTheoremDeclarations(preamble,open));
    if(lines.length){
      const insert=lines.join(m.eol)+m.eol;
      edits.unshift({from:at,to:at,insert});
      delta+=insert.length;
    }
  }
  return {edits,next:{anchor:m.selection.anchor+delta,head:m.selection.head+delta}};
}
