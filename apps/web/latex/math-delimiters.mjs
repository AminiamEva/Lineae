// MathLive nests optional root indices with square brackets alone. TeX stops
// at the first ungrouped ], so protect only indices containing another one.
function groupRootIndices(latex) {
  const indices=[], parts=[];
  let depth=0, cursor=0;
  for(const match of latex.matchAll(/%[^\r\n]*|\\sqrt\s*\[|\\[\s\S]|[{}\]]/g)){
    const token=match[0], index=indices.at(-1);
    if(token==='{')depth++;
    else if(token==='}')depth--;
    else if(token.startsWith('\\sqrt')){
      if(index?.depth===depth)parts[index.open]='{';
      const start=match.index+token.length;
      parts.push(latex.slice(cursor,start),'');
      indices.push({depth,open:parts.length-1});
      cursor=start;
    }else if(token===']' && index?.depth===depth){
      parts.push(latex.slice(cursor,match.index),parts[index.open]?'}]':']');
      indices.pop();
      cursor=match.index+1;
    }
  }
  return indices.length?latex:parts.join('')+latex.slice(cursor);
}

// MathLive placeholders belong to the live field, never to a TeX patch.
export function withoutPlaceholders(latex) {
  const clean=latex.replace(/%[^\r\n]*|\\placeholder\{[^{}]*\}|\\[\s\S]/g,
    token=>token.startsWith('\\placeholder{')?'':token);
  return clean.includes('\\sqrt')?groupRootIndices(clean):clean;
}
// TeX reads two adjacent dollar signs as a display opener. A space inside
// empty inline dollar math produces no ink and keeps both delimiters editable.
export function inlineMathBody(latex,delimiter) {
  latex=withoutPlaceholders(latex);
  return latex==='' && (!delimiter || delimiter==='$') ? ' ' : latex;
}

// The caller supplies a lexically unescaped opener. Consume a whole math span
// so comments, commands and blank lines inside it cannot become block syntax.
export function mathSpan(source,index,opener) {
  const closer={'$':'$','$$':'$$','\\(':'\\)','\\[':'\\]'}[opener];
  if(!closer)return null;
  const pattern=/%[^\r\n]*|\\[\s\S]|\$\$|\$|[{}]/g;
  pattern.lastIndex=index+opener.length;
  let depth=0,match;
  while((match=pattern.exec(source))) {
    const value=match[0];
    if(value.startsWith('%'))continue;
    if(value==='{'){depth++;continue;}
    if(value==='}') {if(!depth)return null;depth--;continue;}
    if(depth)continue;
    if(value===closer)return {end:pattern.lastIndex,latex:source.slice(index+opener.length,match.index),delimiter:opener};
    // Mixed or nested delimiters are ambiguous; preserve their source as Raw.
    if(value==='$'||value==='$$'||value==='\\['||value==='\\]'||value==='\\('||value==='\\)')return null;
  }
  return null;
}
