import {geometryColumnOption} from './geometry.mjs';

// Byte-preserving reads and edits of the class onecolumn/twocolumn options.
// Keep every unrelated option in its original order and whitespace.
import {staticCommands,skipTrivia,groupEnd} from './source-structure.mjs';

export function classMatch(source) {
  for(const token of staticCommands(source)){
    if(token.value==='\\endinput')break;
    if(token.value!=='\\documentclass')continue;
    const start=skipTrivia(source,token.end);
    const end=source[start]==='['?groupEnd(source,start):start;
    if(end<0)return null;
    const brace=skipTrivia(source,end);
    if(source[brace]!=='{')return null;
    const close=groupEnd(source,brace);
    if(close<0)return null;
    return {index:token.index, end:close, before:source.slice(token.end,start),
      options:start===end?undefined:source.slice(start+1,end-1),
      after:source.slice(end,brace),name:source.slice(brace+1,close-1)};
  }
  return null;
}

export function withClassOptions(source,match,options){
  const {index,end,before,after,name}=match;
  return source.slice(0,index)+'\\documentclass'+before+(options.trim()?'['+options+']':'')+
    after+'{'+name+'}'+source.slice(end);
}

export function optionSpans(raw) {
  const spans = [];
  let depth = 0, start = 0;
  for (let i = 0; i <= raw.length; i++) {
    const c = raw[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    if (i === raw.length || (c === ',' && depth === 0)) {
      let from = start, to = i;
      while (from < to && /\s/.test(raw[from])) from++;
      while (to > from && /\s/.test(raw[to - 1])) to--;
      if (to > from) spans.push({ start, end: i, from, to, text: raw.slice(from, to) });
      start = i + 1;
    }
  }
  return spans;
}
function layoutSpans(raw) {
  return optionSpans(raw).filter(span => span.text === 'twocolumn' || span.text === 'onecolumn');
}
export function readGlobalColumns(preamble = '', engine) {
  const override=geometryColumnOption(preamble);
  if(override)return override.count;
  const match = classMatch(preamble);
  const spans = layoutSpans(match?.options ?? '');
  const standard = (engine==='xelatex'||engine==='lualatex') &&
    /^(?:article|report|book|extarticle|extbook|exam)$/.test(match?.name?.trim());
  return (standard ? spans.some(span=>span.text==='twocolumn') : spans.at(-1)?.text==='twocolumn') ? 2 : 1;
}
export function writeGlobalColumns(preamble = '', count = 1, engine) {
  const source = String(preamble ?? '');
  const columns = Number(count) === 2 ? 2 : 1;
  if (readGlobalColumns(source,engine) === columns) return source;
  const override=geometryColumnOption(source);
  if(override){
    const prefix=override.keyword==='twocolumn'?'one':'two';
    return source.slice(0,override.at)+prefix+source.slice(override.at+3);
  }
  const match = classMatch(source);
  if (!match) return source;
  const raw=match.options??'';
  if (columns === 2) {
    const last = layoutSpans(raw).at(-1);
    const next = last
      ? raw.slice(0, last.from) + 'twocolumn' + raw.slice(last.to)
      : raw + (/^\s*$/.test(raw) || /,\s*$/.test(raw) ? 'twocolumn' : ', twocolumn');
    return withClassOptions(source,match,next);
  }
  let options = raw ?? '';
  for (const span of layoutSpans(options).reverse()) {
    if (span.end < options.length) options = options.slice(0, span.start) + options.slice(span.end + 1);
    else if (span.start > 0) options = options.slice(0, span.start - 1) + options.slice(span.end);
    else options = options.slice(span.end);
  }
  return withClassOptions(source,match,options);
}
