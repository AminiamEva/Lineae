const documentPattern = /^(.*?^\\begin\{document\}[ \t]*(?:\r\n|\r|\n|(?=\S)|$))(.*)(^\\end\{document\}[ \t]*(?:%[^\r\n]*)?(?:\r\n|\r|\n|$).*)$/ms;
export const plain = /^[^\\{}%$&#_^~\r\n]*$/;
import {maskOpaqueSource,sourceStructure} from './source-structure.mjs';
import {eolOf} from './eol.mjs';

// A document without \end{document} is malformed but must still open; the
// trailer is empty and the whole remainder is body.
const openOnlyPattern = /^(.*?^\\begin\{document\}[ \t]*(?:\r\n|\r|\n|(?=\S)|$))([\s\S]*)$/ms;

export function parseDocument(source, {fragment = false} = {}) {
  const structure = maskOpaqueSource(source);
  const match = structure.match(documentPattern);
  if (!match) {
    if (!fragment) {
      // Only a document without any closing line may open in degraded mode;
      // a closing line with trailing junk stays invalid.
      if (!/^\\end\{document\}/m.test(structure)) {
        const open = structure.match(openOnlyPattern);
        if (!open) return null;
        const start = source.slice(0,open[1].length);
        const body = source.slice(start.length);
        return {...sliced(start, body), end: '', eol: eolOf(source)};
      }
      return null;
    }
    // Tokenize the fragment directly. Wrapping it in a synthetic document
    // would collide with user content that literally contains
    // \begin{document} lines, shifting it into parsed.start.
    return {...sliced('', source), start: '', end: '', eol: eolOf(source)};
  }
  const start = source.slice(0,match[1].length);
  const end = source.slice(match[1].length+match[2].length);
  const body = source.slice(start.length,source.length-end.length);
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
