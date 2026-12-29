// A comment on the \begin{document} line is part of the opening trivia: TeX
// ignores it and the newline, so the first body block starts on the next line.
// Consume it with the opener instead of letting it become leading comment
// bytes of a body block (which the AST cannot represent).
const opener = String.raw`\\begin\{document\}[ \t]*(?:\r\n|\r|\n|%[^\r\n]*(?:\r\n|\r|\n|$)|(?=\S)|$)`;
export const plain = /^[^\\{}%$&#_^~\r\n]*$/;
import {environmentEnd} from './tblr.mjs';
import {documentOpening,maskOpaqueSource,sourceStructure,staticCommands} from './source-structure.mjs';
import {eolOf} from './eol.mjs';
import {xtabDeclaration,xtabSourceAt} from './xtab-source.mjs';

// Magazine fragments share box arrays across sections. A complete example
// inside a listing supplies no provider for the enclosing material. Keep
// that fragment together both here and when the block importer splits it.
export function isMagazineFragment(source) {
  if (!source.includes('\\newboxarray') || !source.includes('\\begin{tcblisting}') ||
      !source.includes('\\end{document}')) return false;
  let array = false, example = false;
  for (const token of staticCommands(source,{environments:true})) {
    if (token.value === '\\begin{document}') return false;
    if (token.value === '\\newboxarray') array = true;
    if (token.value !== '\\begin{tcblisting}' || example) continue;
    const close = environmentEnd(source,token.index,'tcblisting');
    if (!close) continue;
    const listing = source.slice(token.end,close.start);
    const open = documentOpening(listing);
    example = open >= 0 && Boolean(environmentEnd(listing,open,'document'));
  }
  return array && example;
}

// Find the first live pair. Manuals may contain example documents and
// everything following the closing line belongs to the unedited trailer.
const openingLine = new RegExp('^[ \\t]*'+opener,'m');
export function parseDocument(source, {fragment = false} = {}) {
  const fragmentOnly = () => {
    if (!fragment) return null;
    const blocks = isMagazineFragment(source) ? [source] : sliced('',source).blocks;
    return {start:'',blocks,end:'',eol:eolOf(source)};
  };
  const structure = maskOpaqueSource(source);
  const line = openingLine.exec(structure);
  if (!line) return fragmentOnly();
  let start = line.index+line[0].length;
  const first = line.index+line[0].indexOf('\\');
  // A lone, unindented opener following opaque package options must
  // still open, even when the optional arguments cannot be tokenized.
  const ambiguous = first !== line.index || /\\(?:begin|newcommand|renewcommand|providecommand)\b/.test(structure.slice(0,first)) ||
    structure.indexOf('\\begin{document}',start) >= 0;
  const command = ambiguous ? documentOpening(structure) : first;
  if (command !== first) {
    if (command < 0) return fragmentOnly();
    const lineStart = Math.max(structure.lastIndexOf('\n',command-1),structure.lastIndexOf('\r',command-1))+1;
    const actual = openingLine.exec(structure.slice(lineStart));
    if (!actual || actual.index || lineStart+actual[0].indexOf('\\') !== command) return fragmentOnly();
    start = lineStart+actual[0].length;
  }
  const closes = /^[ \t]*\\end\{document\}([^\r\n]*)/gm;
  closes.lastIndex = start;
  let close = closes.exec(structure);
  if (close && closes.test(structure)) {
    const actual = environmentEnd(structure,command,'document');
    while (actual && close && close.index+close[0].indexOf('\\') < actual.start) {
      closes.lastIndex = close.index+close[0].length;
      close = closes.exec(structure);
    }
  }
  if (close && !/^[ \t]*(?:%.*)?$/.test(close[1])) return fragmentOnly();
  if (!close && fragment && first === line.index) return fragmentOnly();
  const end = close?.index ?? source.length;
  return {...sliced(source.slice(0,start),source.slice(start,end)),end:source.slice(end),eol:eolOf(source)};
}

function sliced(start, body) {
  const blocks = [];
  let cursor = 0,xtabEnd=0;
  for (const token of sourceStructure(body)) {
    if(xtabEnd>token.index)continue;
    if(token.topLevel&&xtabDeclaration.test(token.value)){
      const combined=xtabSourceAt(body,token.index);
      if(combined){
        if(cursor<token.index)blocks.push(body.slice(cursor,token.index));
        blocks.push(body.slice(token.index,combined.end));
        cursor=xtabEnd=combined.end;
        continue;
      }
    }
    if (token.kind === 'blank' && token.topLevel) {
      blocks.push(body.slice(cursor, token.index), token.value);
      cursor = token.end;
    }
  }
  blocks.push(body.slice(cursor));
  return { start, blocks };
}

export function replacePlainDocumentText(parsed,changes){
  const [change]=changes;
  if(changes.length!==1||change.from<parsed.start.length||/[\r\n\\%{}$]/.test(change.insert))return null;
  let start=parsed.start.length;
  for(const [index,block] of parsed.blocks.entries()){
    const end=start+block.length;
    if(change.from>=start&&change.to<=end&&block.trim()&&!/[\\%{}$]/.test(block)&&
        !/[\r\n]/.test(block.slice(change.from-start,change.to-start))){
      const replacement=block.slice(0,change.from-start)+change.insert+block.slice(change.to-start);
      if(!replacement.trim()||/^\s*/.exec(block)[0]!==/^\s*/.exec(replacement)[0]||
          /\s*$/.exec(block)[0]!==/\s*$/.exec(replacement)[0]||sliced('',replacement).blocks.length!==1)return null;
      const blocks=parsed.blocks.slice();
      blocks[index]=replacement;
      return {...parsed,blocks};
    }
    start=end;
  }
  return null;
}
