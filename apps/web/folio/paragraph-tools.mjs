import {bounds} from './model.mjs';
import {paragraphStyle,selectedBlocks} from './prose.mjs';
import {around} from './ribbon-edits.mjs';
import {wrapParagraph,sortedParagraphs} from '../latex/paragraph-style.mjs';

function order(m,blocks,mode){
  if(blocks.length<2||!['stroke','alphabet','pinyin'].includes(mode))return;
  const text=new Map();
  for(const p of blocks){
    if(p.runs.some(r=>r.type!=='text'))return;
    text.set(p,p.runs.map(r=>r.text).join(''));
  }
  const sorted=sortedParagraphs(blocks,mode,p=>text.get(p));
  const edits=blocks.map((p,i)=>({from:p.from,to:p.to,insert:m.source.slice(sorted[i].from,sorted[i].to)}));
  const from=blocks[0].from+sorted[0].bodyFrom-sorted[0].from;
  const to=blocks.at(-1).to+sorted.at(-1).bodyTo-sorted.at(-1).to;
  return {edits,next:m.selection.anchor<m.selection.head?{anchor:from,head:to}:{anchor:to,head:from}};
}

export function alignParagraph(m,key){
  const blocks=selectedBlocks(m);
  if(m.xe&&key!=='quote'&&blocks.some(p=>p.paragraphAttrs)&&!blocks.some(p=>p.container||p.wrapper))
    return paragraphEdit(m,'align',key);
  return paragraphStyle(m,key);
}

export function paragraphEdit(m,key,value){
  const blocks=selectedBlocks(m),s=m.source,[a,b]=bounds(m.selection);
  if(!m.xe||!blocks.length||blocks.some((p,i)=>p.type!=='paragraph'||p.argument||
      p.container!==blocks[0].container||p.indentation||p.from===p.to||
      i&&!/^\s+$/.test(s.slice(blocks[i-1].to,p.from)))||
      a<blocks[0].bodyFrom||b>blocks.at(-1).bodyTo)return;
  if(key==='sort')return blocks.some(p=>p.wrapper)?undefined:order(m,blocks,value);
  const edits=[];
  for(const p of blocks){
    const attrs={...p.paragraphAttrs};
    const at=p.emptyTo??p.bodyTo,from=p.wrapper?p.bodyFrom:p.from,to=p.wrapper?at:p.to;
    const content=s.slice(p.bodyFrom,at);
    // Only change wrappers owned by the editor. Never normalize a custom
    // declaration, inner comment or author-supplied spacing argument.
    if(wrapParagraph(content,attrs)!==s.slice(from,to))return;
    if(key==='align'&&['center','flushleft','flushright','justify'].includes(value))
      attrs.align=({center:'center',flushleft:'left',flushright:'right'})[value];
    else if(key==='lineSpacing'&&[null,1,1.15,1.5,2].includes(value))attrs.lineSpacing=value;
    else if(key==='paragraphSpacing'&&Array.isArray(value)&&value.length===2&&
        value.every(v=>[null,'6pt','12pt'].includes(v))) [attrs.spaceBefore,attrs.spaceAfter]=value;
    else if((key==='spaceBefore'||key==='spaceAfter')&&['0pt','6pt','12pt'].includes(value))attrs[key]=value==='0pt'?null:value;
    else if(key==='paragraphBorder')attrs.border=!blocks[0].paragraphAttrs?.border;
    else if(key==='paragraphShading'&&[null,'yellow','lightgray','cyan','green'].includes(value))attrs.shading=value;
    else return;
    const [open,close]=wrapParagraph('\0',attrs).split('\0');
    if(open!==s.slice(from,p.bodyFrom))edits.push({from,to:p.bodyFrom,insert:open});
    if(close!==s.slice(at,to))edits.push({from:at,to,insert:close,trailing:true});
  }
  return edits.length?around(m,edits,key==='paragraphShading'&&value?'xcolor':null):{next:m.selection};
}
