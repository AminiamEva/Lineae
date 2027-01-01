import {bounds} from './model.mjs';
import {markOpen,missingProjectPackage,paragraphStyle,proseRanges,scopesAt,textMarks,withPackages} from './prose.mjs';
import {replaceTextStyles,textStyleDelimiters} from './text-style-edit.mjs';
import {declarations} from './declarations.mjs';
import {namedColors,runStyles} from './package-text.mjs';

const alignments=['center','flushleft','flushright','justify'];
const link=t=>t.link||t.internalLink;

function paragraph(block){
  if(block.type!=='paragraph'||block.container||block.wrapper==='quote')return {};
  const align=block.paragraphAttrs?.align;
  return {align:({left:'flushleft',right:'flushright',center:'center'})[align]??block.wrapper??'justify',
    indent:block.indentation?.name??null};
}

// Resolve font resets and emphasis before taking the common properties.
// Never copy a URL, command spelling, package option or source identity.
export {styles as capturedMarks};
function styles(scopes){
  const stack=scopes.filter(t=>!link(t));
  const active=runStyles(stack);
  const marks=[];
  for(const k of ['roman','sans','mono','smallcaps','bold','italic','superscript','subscript','box','strike'])
    if(active.includes(k))marks.push(k);
  for(const prefix of ['size:','color:','background:']){
    const mark=active.findLast(k=>k.startsWith(prefix));
    if(!mark)continue;
    if(prefix==='background:'&&stack.some(t=>t.soul))marks.push('highlight:'+mark.slice(prefix.length));
    else marks.push(mark);
  }
  if(active.includes('underline')){
    const style=stack.findLast(t=>t.underlineStyle||t.mark==='underline')?.underlineStyle;
    marks.unshift(style&&style!=='single'?'underline:'+style:'underline');
  }
  return marks;
}

export function captureFormat(m){
  const parts=proseRanges(m);
  if(!parts?.length)return;
  let common;
  const attrs=paragraph(parts[0].block);
  function sample(stack){
    const marks=styles(stack);
    common=common?common.filter(k=>marks.includes(k)):marks;
  }
  for(const {block,part,a,b} of parts){
    const current=paragraph(block);
    for(const key of Object.keys(attrs))if(attrs[key]!==current[key])delete attrs[key];
    if(a===b){
      if(parts.length===1&&part.runs.some(r=>r.type==='text'&&r.from<=a&&a<=r.to))sample(scopesAt(part,a));
      continue;
    }
    for(const r of part.runs){
      if(r.to<=a||r.from>=b)continue;
      if(r.type==='raw')return;
      if(r.type==='text'&&r.text!=='\n')sample(r.scopes??[]);
    }
  }
  if(common)return {marks:common,...attrs};
}

function valid(k){
  if(typeof k!=='string')return false;
  if(Object.hasOwn(textMarks,k)||k==='underline:double'||k==='underline:wavy')return true;
  if(/^size:\d+(?:\.\d+)?$/.test(k))return !!markOpen(k);
  const color=/^(?:color|highlight|background):(.+)$/.exec(k)?.[1];
  return color&&(namedColors.has(color)||/^#[0-9a-f]{6}$/i.test(color));
}
function canRemove(t){
  if(link(t))return true;
  if(t.mark==='package')return t.soul||t.underlineStyle||t.styles.some(k=>k==='strike'||k==='underline');
  if(t.mark==='box'&&t.styles)return false;
  return valid(t.mark)||t.styles&&['font','normal','medium','upright','emphasis'].includes(t.mark);
}

function groups(source,part,a,b){
  const chunks=[];
  let current,owner;
  for(const r of part.runs){
    if(r.to<=a||r.from>=b)continue;
    if(r.type==='math'||r.text==='\n'){
      if(r.scopes?.length)return;
      current=null;
      continue;
    }
    if(r.type!=='text'||r.scopes?.some(t=>!canRemove(t)||!link(t)&&source.slice(t.from,t.bodyFrom).includes('%')))return;
    const target=r.scopes?.findLast(link);
    if(!current||owner!==target){
      current=[];chunks.push(current);owner=target;
    }
    current.push(r);
  }
  return chunks;
}

// Only transfer ordinary alignment and explicit indentation. A quote,
// heading, table cell or composite paragraph owns its own delimiters.
function paragraphEdges(m,block,part,format){
  const current=paragraph(block);
  const before=[],after=[];
  if(part!==block||!current.align||block.paragraphAttrs)return {before,after};
  if(format.align&&format.align!==current.align){
    const op=paragraphStyle({...m,selection:{anchor:block.bodyFrom,head:block.bodyTo}},format.align);
    if(op?.edits.length!==1)return;
    const {from,to,insert}=op.edits[0],start=op.next.anchor-from,end=op.next.head-from;
    if(insert.slice(start,end)!==m.source.slice(block.bodyFrom,block.bodyTo))return;
    before.push({from,to:block.bodyFrom,insert:insert.slice(0,start)});
    after.push({from:block.bodyTo,to,insert:insert.slice(end)});
  }
  if(format.indent!==undefined&&format.indent!==current.indent&&!block.wrapper&&
      (format.align??current.align)==='justify'){
    const {from,to}=block.indentation??{from:block.from,to:block.from};
    before.push({from,to,insert:format.indent?'\\'+format.indent+(from===to?' ':''):''});
  }
  return {before,after};
}

// Clipboard fragments also use these validated delimiters. Never accept
// raw TeX, user macro names or preamble snippets as captured attributes.
export function formatDelimiters(m,marks){
  if(m.xe||!Array.isArray(marks)||!marks.every(valid))return;
  if(marks.some(k=>k.startsWith('highlight:')&&k!==marks.at(-1)))return;
  const wrap=textStyleDelimiters(marks);
  const shadowed=(m.doc.inherited??declarations(m.doc.declarationPreamble??'')).shadowed;
  if(!m.doc.from&&!m.doc.inherited&&marks.some(k=>/^(?:highlight|underline):/.test(k)||k.includes(':#')))return;
  for(const [,name] of wrap.open.matchAll(/\\([a-zA-Z]+)/g))if(shadowed?.has(name))return;
  const missing=missingProjectPackage(m,marks);
  return missing?{missing}:wrap;
}

export function paintFormat(m,format){
  const parts=proseRanges(m),[a,b]=bounds(m.selection);
  if(!parts?.length||a===b||!format||format.align!==undefined&&!alignments.includes(format.align)||
     format.indent!=null&&!['indent','noindent'].includes(format.indent))return;
  const {marks}=format;
  const wrap=formatDelimiters(m,marks);
  if(!wrap||wrap.missing)return wrap;
  const edits=[];
  let first,last,shift=0;
  function append(changes){
    for(const e of changes){
      if(m.source.slice(e.from,e.to)===e.insert)continue;
      shift+=e.insert.length-(e.to-e.from);
      edits.push(e);
    }
  }
  for(const {block,part,a:start,b:stop} of parts){
    if(block.aligned||start>=stop)continue;
    const chunks=groups(m.source,part,start,stop);
    if(!chunks)return;
    if(!chunks.length)continue;
    const edges=paragraphEdges(m,block,part,format);
    if(!edges)return;
    append(edges.before);
    for(const runs of chunks){
      if(runs.every(r=>{
        const active=styles(r.scopes??[]);
        return active.length===marks.length&&active.every((k,i)=>marks[i]===k);
      })){
        first??=Math.max(start,runs[0].from)+shift;
        last=Math.min(stop,runs.at(-1).to)+shift;
        continue;
      }
      const op=replaceTextStyles(m,block,part,runs,wrap);
      if(!op)return;
      const [left,right]=bounds(op.next);
      first??=left+shift;
      last=right+shift;
      append(op.edits);
    }
    append(edges.after);
  }
  if(first==null||edits.some((e,i)=>i&&e.from<edits[i-1].to))return;
  const next=m.selection.anchor===a?{anchor:first,head:last}:{anchor:last,head:first};
  return withPackages(m,{edits,next},marks);
}
