// Positions in this module count logical line breaks, as CodeMirror does.
export function sourceEndings(source) {
  return source.match(/\r\n|\r|\n/g) ?? [];
}

export function updateEndings(endings, changes) {
  const structural = changes.filter(change => change.from !== change.to || change.inserted);
  if (!structural.length) return endings;
  const result = [];
  let cursor = 0;
  for (const {from, to, inserted} of structural) {
    for (let index = cursor; index < from; index++) result.push(endings[index]);
    const nearby = endings[from] ?? endings[from - 1] ?? '\n';
    for (let index = 0; index < inserted; index++) result.push(from+index<to?endings[from+index]:nearby);
    cursor = to;
  }
  for (let index = cursor; index < endings.length; index++) result.push(endings[index]);
  return result;
}

export function serializeSource(document, endings) {
  let index = 0;
  const source = document.replace(/\n/g, () => {
    if (index >= endings.length) throw new RangeError('Missing source line ending');
    return endings[index++];
  });
  if (index !== endings.length) throw new RangeError('Extra source line endings');
  return source;
}

// Source offsets are UTF-16. Never send just half a code point or CRLF
// to an editor, the collaboration layer, or an external file writer.
function splitPair(text,index){
  return index>0&&index<text.length&&(
    text[index-1]==='\r'&&text[index]==='\n'||
    /[\uD800-\uDBFF]/.test(text[index-1])&&/[\uDC00-\uDFFF]/.test(text[index]));
}

export function minimalChange(original,next,offset=0){
  let a=0,b=original.length,c=next.length;
  while(a<b&&a<c&&original[a]===next[a])a++;
  if(splitPair(original,a)||splitPair(next,a))a--;
  while(b>a&&c>a&&original[b-1]===next[c-1]){b--;c--;}
  if(splitPair(original,b)||splitPair(next,c)){b++;c++;}
  return [{from:offset+a,to:offset+b,insert:next.slice(a,c)}];
}
