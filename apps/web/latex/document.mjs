const documentPattern = /^(.*?^\\begin\{document\}[ \t]*(?:\r\n|\r|\n|(?=\S)|$))(.*)(^\\end\{document\}[ \t]*(?:%[^\r\n]*)?(?:\r\n|\r|\n|$).*)$/ms;
export const plain = /^[^\\{}%$&#_^~\r\n]*$/;
import {sourceStructure} from './source-structure.mjs';
import {eolOf} from './eol.mjs';

// A document without \end{document} is malformed but must still open; the
// trailer is empty and the whole remainder is body.
const openOnlyPattern = /^(.*?^\\begin\{document\}[ \t]*(?:\r\n|\r|\n|(?=\S)|$))([\s\S]*)$/ms;

// Leading spaces are legal TeX. Check the lexical context before accepting
// an indented example: class manuals contain whole documents inside listings.
function indentedDocument(source) {
  const line = /^[ \t]*\\begin\{document\}[ \t]*(?:\r\n|\r|\n|(?=\S)|$)/gm;
  const first = line.exec(source);
  if (!first) return null;
  const endOfOpen = line.lastIndex;
  const command = first.index + first[0].indexOf('\\');
  const valid = Array.from(sourceStructure(source.slice(0, endOfOpen))).some(
    token => token.index === command && token.kind === 'begin' && token.topLevel);
  if (!valid) return null;
  const closes = /^[ \t]*\\end\{document\}([^\r\n]*)/gm;
  closes.lastIndex = endOfOpen;
  let last, found;
  while ((found = closes.exec(source))) last = found;
  if (last && !/^[ \t]*(?:%.*)?$/.test(last[1])) return null;
  const end = last?.index ?? source.length;
  return {...sliced(source.slice(0,endOfOpen),source.slice(endOfOpen,end)),end:source.slice(end),eol:eolOf(source)};
}

export function parseDocument(source, {fragment = false} = {}) {
  const match = source.match(documentPattern);
  if (!match) {
    if (/^[ \t]+\\(?:begin|end)\{document\}/m.test(source)) {
      const parts = indentedDocument(source);
      if (parts) return parts;
      if (!fragment && /^[ \t]*\\end\{document\}/m.test(source)) return null;
    }
    if (!fragment) {
      // Only a document without any closing line may open in degraded mode;
      // a closing line with trailing junk stays invalid.
      if (!/^\\end\{document\}/m.test(source)) {
        const open = source.match(openOnlyPattern);
        if (!open) return null;
        const [, start, body] = open;
        return {...sliced(start, body), end: '', eol: eolOf(source)};
      }
      return null;
    }
    // Tokenize the fragment directly. Wrapping it in a synthetic document
    // would collide with user content that literally contains
    // \begin{document} lines, shifting it into parsed.start.
    return {...sliced('', source), start: '', end: '', eol: eolOf(source)};
  }
  const [, start, body, end] = match;
  return {...sliced(start, body), end, eol: eolOf(source)};
}

function sliced(start, body) {
  const blocks = [];
  let cursor = 0;
  for (const token of sourceStructure(body)) {
    if (token.kind === 'blank' && token.topLevel) {
      blocks.push(body.slice(cursor, token.index), token.value);
      cursor = token.end;
    }
  }
  blocks.push(body.slice(cursor));
  return { start, blocks };
}
