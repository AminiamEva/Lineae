import {paragraphSpelling,mathSpelling,proseSpelling} from './source-spelling.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {importBlocks,serialize} from './latex-codec.js';
import {eolAt} from '../../latex/eol.mjs';

export function textPatch(before, after) {
  if (before === after) return [];
  let from = 0;
  let to = before.length;
  let end = after.length;
  while (from < to && from < end && before[from] === after[from]) from++;
  while (to > from && end > from && before[to - 1] === after[end - 1]) { to--; end--; }
  return [{from,to,insert:after.slice(from,end)}];
}

const empty = node => node.type === 'paragraph' && !node.content?.length && !serialize(node).trim();
export function includeEmptyParagraphs(blocks,index,parsed,text,doc) {
  const tail = doc.content.slice(index);
  if (!tail.length || !tail.every(empty)) return index;
  if (!index) {
    blocks.splice(0,blocks.length,{
      from:parsed.start.length,to:text.length - parsed.end.length,index:0,count:doc.content.length,
      raw:parsed.blocks.join(''),editable:true,snapshot:JSON.stringify(doc.content),
      eol:eolAt(text,parsed.start.length),
    });
    return doc.content.length;
  }
  const owner = blocks.findLast(block => block.count > 0);
  if(owner && /\\par\s*$/.test(text.slice(owner.to,text.length-parsed.end.length)) && tail.length===1){
    const at=text.length-parsed.end.length;
    // Once the gap contains text, the document trailer still needs its own line.
    blocks.push({from:at,to:at,index,count:1,raw:'',editable:true,typingGap:true,
      emptyPrefix:'',emptySuffix:parsed.end?eolAt(text,at-1):'',eol:eolAt(text,at),snapshot:JSON.stringify(tail)});
    return doc.content.length;
  }
  if (!owner?.editable&&!owner?.tableCells&&!owner?.tikz) {
    // The editor adds a typing paragraph after a terminal display or table.
    // It owns no source bytes and must not make the preceding block editable.
    if (!['mathBlock','table'].includes(doc.content[index-1]?.type)) return index;
    const at=text.length-parsed.end.length;
    blocks.push({from:at,to:at,index,count:tail.length,raw:'',editable:false,eol:eolAt(text,at),snapshot:JSON.stringify(tail)});
    return doc.content.length;
  }
  // A heading or a closed list never owns the following typing line.
  // Let sourceProjection assign it an insertion point between separators.
  if(['heading','orderedList','bulletList'].includes(doc.content[index-1]?.type))return index;
  owner.count += tail.length;
  owner.snapshot = JSON.stringify(doc.content.slice(owner.index,owner.index + owner.count));
  return doc.content.length;
}
export function ownsEditedRange(block,first,last) {
  return block.editable && first >= block.index && last <= block.index + block.count && first <= block.index + block.count;
}
export function blockWhitespace(raw) {
  if (!raw.trim()) return ['',raw];
  const leading = raw.match(/^\s*/)[0];
  return [leading,raw.slice(leading.length).match(/\s*$/)[0]];
}

// The importer also splits a single physical block at each top-level \par.
// Keep the command and its delimiter out of both neighbouring paragraphs.
// Nested groups and commands in comments are handled by sourceStructure.
function explicitParagraphs(block,nodes){
  if(!block.raw.includes('\\par'))return null;
  const breaks=[...sourceStructure(block.raw)].filter(t=>t.topLevel&&t.value==='\\par');
  if(breaks.length!==nodes.length-1)return null;
  let start=0;
  const owners=[];
  for(const [i,node] of nodes.entries()){
    const index=block.index+i,stop=breaks[i]?.index??block.raw.length;
    const raw=block.raw.slice(start,stop),canonical=serialize(node);
    const placeholder=raw==='\\strut{}' && empty(node);
    // A paragraph can become a heading, list or table. Its preceding
    // delimiter still belongs to the document, never to the new wrapper.
    if(node.type==='paragraph'){
      if(!placeholder && !proseSpelling(raw,canonical.slice(0,-2),node.content))return null;
    }else{
      const [parsed,...rest]=importBlocks(raw,{colors:block.colors});
      if(rest.length||parsed?.type!==node.type||serialize(parsed)!==canonical)return null;
    }
    owners.push({...block,from:block.from+start,to:block.from+stop,index,count:1,
      raw,editable:placeholder || (node.type!=='raw' && raw.trim()===canonical.trim()),snapshot:JSON.stringify([node])});
    if(!breaks[i])break;
    const delimiter=/^[ \t\r\n]+/.exec(block.raw.slice(breaks[i].end));
    if(!delimiter)return null;
    start=breaks[i].end+delimiter[0].length;
    owners.push({from:block.from+stop,to:block.from+start,index:index+1,count:0,
      raw:block.raw.slice(stop,start),editable:false,snapshot:'[]'});
  }
  return owners;
}

// A source block may contain a heading and a paragraph separated by one newline.
// Split only where each canonical node is found verbatim and gaps are whitespace.
// Every original byte remains owned by exactly one of the resulting blocks.
export function splitEditableBoundaries(blocks,doc){
  return blocks.flatMap(block=>{
    if(block.count<2)return [block];
    const nodes=doc.content.slice(block.index,block.index+block.count);
    const explicit=explicitParagraphs(block,nodes);
    if(explicit)return explicit;
    if(block.editable)return [block];
    // Source-isolated tables are patched only as a whole-block unit when a
    // node's spelling needs mapping; verbatim boundaries around them stay
    // splittable so neighbouring prose remains editable.
    const isolated=nodes.some(node=>node.type==='table'&&
      (node.attrs?.tblr||node.attrs?.longtable||node.attrs?.tabularx||node.attrs?.atomicTabular));
    const matches=[];let cursor=0;
    let displays,nextDisplay;
    for(const node of nodes){
      const canonical=serialize(node).trim();
      if(!canonical)break;
      let start=block.raw.indexOf(canonical,cursor),spelling=null,length=canonical.length,sourceMapped=false;
      if(start>=0 && block.raw.slice(cursor,start).trim())start=-1;
      // A proof serializes with LF even when its source uses CRLF. Use the
      // original extent to locate the next node and preserve the proof bytes.
      if(start<0 && node.type==='theoremBlock' && block.raw.includes('\r\n')){
        const crlf=canonical.replace(/\r?\n/g,'\r\n');
        start=block.raw.indexOf(crlf,cursor);
        if(start>=0 && !block.raw.slice(cursor,start).trim()){
          length=crlf.length;
          sourceMapped=true;
        }else start=-1;
      }
      if(start<0){
        displays??=sourceStructure(block.raw);
        while(!nextDisplay || nextDisplay.index<cursor){
          const next=displays.next();
          if(next.done){nextDisplay=null;break;}
          if(next.value.topLevel && next.value.kind==='displayMath')nextDisplay=next.value;
        }
        if(nextDisplay && node.type==='mathBlock' && !block.raw.slice(cursor,nextDisplay.index).trim()){
          const raw=block.raw.slice(nextDisplay.index,nextDisplay.end);
          spelling=mathSpelling(raw,[node]);
          if(spelling){start=nextDisplay.index;length=raw.length;}
        }else if(nextDisplay && node.type==='paragraph' && nodes[matches.length+1]?.type==='mathBlock'){
          // A prose run before a display can span comments and contain inline
          // math. Only mapped text edits may touch it. Keep every comment and
          // formula byte owned by this original range.
          const raw=block.raw.slice(cursor,nextDisplay.index);
          if(proseSpelling(raw,serialize(node).slice(0,-2),node.content)){
            start=cursor;length=raw.length;sourceMapped=true;
          }
        }
      }
      if(start<0){
        if(isolated)return [block];
        // Locate a mid-segment paragraph by anchoring on the next node found
        // verbatim. The gap must then map onto this paragraph alone.
        const following=nodes.slice(nodes.indexOf(node)+1)
          .map(next=>serialize(next).trim()).filter(Boolean)
          .map(next=>block.raw.indexOf(next,cursor)).filter(at=>at>=0).sort((a,b)=>a-b)[0];
        const tail=block.raw.slice(cursor,following??block.raw.length),body=tail.trim();
        // Equivalently-spelled prose (\emph ↔ \textit, unicode glyphs) keeps
        // its own source map; the split stays non-editable so typing goes
        // through the spelling-preserving prose patch instead of a rewrite.
        spelling=paragraphSpelling(body,canonical,[node]) ??
          (node.type==='paragraph'?proseSpelling(body,canonical,node.content):null);
        if(!spelling)break;
        start=cursor+tail.length-tail.trimStart().length;length=body.length;
      }
      if(block.raw.slice(cursor,start).trim())break;
      matches.push({start,end:start+length,spelling,sourceMapped});
      cursor=start+length;
    }
    // A single TeX paragraph can begin with an exactly identified heading
    // followed by an environment or a macro with no editable spelling. Keep
    // that remainder together. Never attach unrecognized bytes to an editable
    // node, even if its spelling occurs elsewhere in the same source block.
    if(matches.length===nodes.length && block.raw.slice(cursor).trim())matches.pop();
    if(!matches.length)return [block];
    const partial=matches.length<nodes.length;
    const boundary=partial?matches.at(-1).end:block.raw.length;
    const parts=matches.map((match,index)=>{
      const node=nodes[index];
      const from=index?matches[index].start:0;
      const to=matches[index+1]?.start??boundary;
      return {spelling:match.spelling,from:block.from+from,to:block.from+to,index:block.index+index,count:1,
        raw:block.raw.slice(from,to),editable:node.type!=='raw'&&!match.sourceMapped&&!match.spelling?.prose,snapshot:JSON.stringify([node])};
    });
    if(partial)parts.push({...block,from:block.from+boundary,index:block.index+matches.length,
      count:nodes.length-matches.length,raw:block.raw.slice(boundary),snapshot:JSON.stringify(nodes.slice(matches.length))});
    return parts;
  });
}
