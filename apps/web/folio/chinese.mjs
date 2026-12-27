import {analyzeCtexSource,hasHanDocumentText,LUA_CTEX_FONTSET} from '../latex/ctex-source.mjs';

// Leave imported documents, custom fonts and snippets alone. For an existing
// English layout CTeX's plain scheme leaves heading styles and names in place.
export function chineseSupport(m,operation={edits:[],next:m.selection}){
  const {enabled,hasOtherCjkProvider,ownerRange}=analyzeCtexSource(m.source.slice(0,m.doc.from));
  if(!ownerRange||ownerRange.end>=m.doc.from||enabled||hasOtherCjkProvider)return;
  const from=ownerRange.end;
  const lead=from&&!/[\r\n]/.test(m.source[from-1])?m.eol:'';
  const insert=lead+LUA_CTEX_FONTSET+m.eol+'\\usepackage[UTF8,scheme=plain]{ctex}'+m.eol;
  const move=pos=>pos>=from?pos+insert.length:pos;
  return {edits:[{from,to:from,insert},...operation.edits],
    next:{anchor:move(operation.next.anchor),head:move(operation.next.head)}};
}

export function offerChineseSupport(m){
  return m.doc.from>0&&/\p{Script=Han}/u.test(m.source)&&!!chineseSupport(m)&&hasHanDocumentText(m.source);
}
