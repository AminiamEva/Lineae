import {analyzeCtexSource,hasHanDocumentText,LUA_CTEX_FONTSET} from '../latex/ctex-source.mjs';

// Leave imported documents, custom fonts and snippets alone. For an existing
// English layout CTeX's plain scheme leaves heading styles and names in place.
function plainSupport(preamble,eol){
  const {enabled,hasOtherCjkProvider,ownerRange}=analyzeCtexSource(preamble);
  if(!ownerRange||ownerRange.end>=preamble.length||enabled||hasOtherCjkProvider)return;
  const from=ownerRange.end;
  const lead=from&&!/[\r\n]/.test(preamble[from-1])?eol:'';
  return {from,to:from,insert:lead+LUA_CTEX_FONTSET+eol+'\\usepackage[UTF8,scheme=plain]{ctex}'+eol};
}

// Only the exact plain-scheme addition (or its undo) may reuse the old
// body as a draft while TeX reloads fonts. Never reuse its source targets.
export function plainSupportChange(before,after,eol){
  if(before.length===after.length)return false;
  const [a,b]=before.length<after.length?[before,after]:[after,before];
  const edit=plainSupport(a,eol);
  return !!edit&&a.slice(0,edit.from)+edit.insert+a.slice(edit.from)===b;
}

export function chineseSupport(m,operation={edits:[],next:m.selection}){
  const edit=plainSupport(m.source.slice(0,m.doc.from),m.eol);
  if(!edit)return;
  const move=pos=>pos>=edit.from?pos+edit.insert.length:pos;
  return {edits:[edit,...operation.edits],
    next:{anchor:move(operation.next.anchor),head:move(operation.next.head)}};
}

export function offerChineseSupport(m){
  return m.doc.from>0&&/\p{Script=Han}/u.test(m.source)&&!!chineseSupport(m)&&hasHanDocumentText(m.source);
}
