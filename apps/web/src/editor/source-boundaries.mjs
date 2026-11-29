import {paragraphSpelling,mathSpelling} from './source-spelling.mjs';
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
    const matches=[];let cursor=0;
    for(const node of nodes){
      const canonical=serialize(node).trim();
      if(!canonical)break;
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
        const tail=block.raw.slice(cursor),body=tail.trim();
        spelling=paragraphSpelling(body,canonical,[node]);
        if(!spelling)break;
        start=cursor+tail.length-tail.trimStart().length;length=body.length;
      }
      if(block.raw.slice(cursor,start).trim())break;
      matches.push({start,end:start+length,spelling});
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
        raw:block.raw.slice(from,to),editable:node.type!=='raw',snapshot:JSON.stringify([node])};
    });
    if(partial)parts.push({...block,from:block.from+boundary,index:block.index+matches.length,
      count:nodes.length-matches.length,raw:block.raw.slice(boundary),snapshot:JSON.stringify(nodes.slice(matches.length))});
    return parts;
  });
}
