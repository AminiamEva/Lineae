import {paragraphSpelling,mathSpelling,proseSpelling} from './source-spelling.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {serialize} from './latex-codec.js';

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
    });
    return doc.content.length;
  }
  const owner = blocks.findLast(block => block.count > 0);
  if (!owner?.editable&&!owner?.tableCells&&!owner?.tikz) {
    // The editor adds a typing paragraph after a terminal display or table.
    // It owns no source bytes and must not make the preceding block editable.
    if (!['mathBlock','table'].includes(doc.content[index-1]?.type)) return index;
    const at=text.length-parsed.end.length;
    blocks.push({from:at,to:at,index,count:tail.length,raw:'',editable:false,snapshot:JSON.stringify(tail)});
    return doc.content.length;
  }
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

// A source block may contain a heading and a paragraph separated by one newline.
// Split only where each canonical node is found verbatim and gaps are whitespace.
// Every original byte remains owned by exactly one of the resulting blocks.
export function splitEditableBoundaries(blocks,doc){
  return blocks.flatMap(block=>{
    if(block.editable||block.count<2)return [block];
    const nodes=doc.content.slice(block.index,block.index+block.count);
    // Source-isolated tables are patched only as a whole-block unit when a
    // node's spelling needs mapping; verbatim boundaries around them stay
    // splittable so neighbouring prose remains editable.
    const isolated=nodes.some(node=>node.type==='table'&&
      (node.attrs?.tblr||node.attrs?.longtable||node.attrs?.tabularx||node.attrs?.atomicTabular));
    const matches=[];let cursor=0;
    for(const node of nodes){
      const canonical=serialize(node).trim();
      if(!canonical)return [block];
      let start=block.raw.indexOf(canonical,cursor),spelling=null,length=canonical.length;
      if(start<0){
        const span=[...sourceStructure(block.raw)].find(span=>span.kind==='displayMath'&&span.topLevel&&
          span.index>=cursor&&!block.raw.slice(cursor,span.index).trim());
        if(span){
          const raw=block.raw.slice(span.index,span.end);
          spelling=mathSpelling(raw,[node]);
          if(spelling){start=span.index;length=raw.length;}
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
        if(!spelling)return [block];
        start=cursor+tail.length-tail.trimStart().length;length=body.length;
      }
      if(block.raw.slice(cursor,start).trim())return [block];
      matches.push({start,end:start+length,spelling});
      cursor=start+length;
    }
    if(block.raw.slice(cursor).trim())return [block];
    return nodes.map((node,index)=>{
      const from=index?matches[index].start:0;
      const to=matches[index+1]?.start??block.raw.length;
      return {spelling:matches[index].spelling,from:block.from+from,to:block.from+to,index:block.index+index,count:1,
        raw:block.raw.slice(from,to),editable:node.type!=='raw'&&!matches[index].spelling?.prose,snapshot:JSON.stringify([node])};
    });
  });
}
