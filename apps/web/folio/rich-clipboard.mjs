import {bounds,coversRuns,escapeText,inside} from './model.mjs';
import {textChange} from './operations.mjs';
import {encodeSpaces} from './spaces.mjs';
import {withPackages} from './prose.mjs';
import {capturedMarks,formatDelimiters} from './format-painter.mjs';

// Only this live manuscript's clipboard token can retrieve these runs.
// Inline math comes from the parsed atom. No clipboard string or markup
// can authorize inserting an arbitrary TeX fragment.
const inlineMath=Symbol('inlineMath');
export function copyTextRuns(m,layout,text){
  if(m.xe||!text||/[\r\t]/.test(text))return;
  const [a,b]=bounds(m.selection),{part:first}=inside(m.doc,a);
  if(!first?.runs)return;
  let parts=[first];
  if(b>first.bodyTo){
    const last=inside(m.doc,b).part;
    const start=m.doc.blocks.indexOf(first),end=m.doc.blocks.indexOf(last);
    if(start<0||end<=start||b>last.bodyTo)return;
    parts=m.doc.blocks.slice(start,end+1);
    if(parts.some(p=>p.type!=='paragraph'||p.argument||p.container))return;
  }
  const runs=[],cells=[];
  let i=0,previous,index=0,part=first;
  for(const line of layout.lines){
    if(line.part!==part){
      if(index+1>=parts.length||line.part!==parts[index+1])continue;
      if(!coversRuns(part,cells,a,b))return;
      cells.length=0;
      part=parts[++index];
      runs.push({marks:[],text:'\n'});
      i=0;
    }
    for(const c of line.cells){
      if(c.from<a||c.to>b)continue;
      cells.push(c);
      while(part.runs[i]?.to<=c.from)i++;
      const r=part.runs[i];
      if(r?.type==='math'&&!r.display&&c.atom?.type==='math'&&c.from===r.from&&c.to===r.to){
        const formula=m.source.slice(c.from,c.to);
        if(/[%\r\n\t]|\\label(?![A-Za-z@])/.test(formula))return;
        runs.push({marks:[],text:formula,[inlineMath]:true});
        previous=r;
        continue;
      }
      if(!r||c.atom||r.type!=='text'||c.from<r.from||c.to>r.to||c.text==='\n')return;
      if(r!==previous){
        runs.push({marks:capturedMarks(r.scopes??[]),text:''});
        previous=r;
      }
      runs.at(-1).text+=c.text;
    }
  }
  if(index===parts.length-1&&coversRuns(part,cells,a,b)&&runs.some(r=>r.marks.length||r[inlineMath])&&runs.map(r=>r.text).join('')===text)return runs;
}

const tags=new Map(Object.entries({b:'bold',strong:'bold',i:'italic',em:'italic',u:'underline',
  strike:'strike',s:'strike',del:'strike',code:'mono',sup:'superscript',sub:'subscript'}));

// External HTML can describe formatting, never document contents. Accept a
// complete match with the plain clipboard, including its paragraph breaks.
// The inert template never acquires a browsing context or loads resources.
export function externalTextRuns(text,html,mode){
  if(!text||!html||mode==='text'||text.includes('\t'))return;
  const template=document.createElement('template');
  template.innerHTML=html;
  const root=template.content;
  if(root.querySelector('script,iframe,img,svg,math,object,embed,table,form,video,audio,template,[hidden]'))return;
  const out=[];
  let offset=0;
  text=text.replace(/\r\n?/g,'\n');
  function append(value,marks){
    if(!value)return true;
    if(!text.startsWith(value,offset))return false;
    offset+=value.length;
    // Never let a style's braces cross a TeX paragraph boundary.
    for(const part of value.split(/(\n)/))if(part)out.push({marks:part==='\n'?[]:marks,text:part});
    return true;
  }
  function visit(parent,inherited,depth){
    if(depth>48)return false;
    for(const node of parent.childNodes){
      if(node.nodeType===Node.TEXT_NODE){
        if(!append(node.data,inherited))return false;
        continue;
      }
      if(node.nodeType!==Node.ELEMENT_NODE)continue;
      const name=node.localName;
      if(name==='style'||name==='title')continue;
      if(name==='br'){
        if(!append('\n',[]))return false;
        continue;
      }
      if((name==='p'||name==='div')&&offset&&text[offset-1]!=='\n'&&!append('\n',[]))return false;
      const marks=new Set(inherited);
      if(tags.has(name))marks.add(tags.get(name));
      if(mode!=='merge'){
        const style=node.style;
        if(style.fontWeight==='bold'||Number(style.fontWeight)>=600)marks.add('bold');
        else if(style.fontWeight==='normal'||Number(style.fontWeight)>0)marks.delete('bold');
        if(style.fontStyle==='italic')marks.add('italic');
        else if(style.fontStyle==='normal')marks.delete('italic');
        if(style.textDecorationLine.includes('underline'))marks.add('underline');
        if(style.textDecorationLine.includes('line-through'))marks.add('strike');
        for(const [color,kind] of [[style.color,'color'],[style.backgroundColor,'background']]){
          const rgb=/^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
          if(!rgb)continue;
          for(const mark of marks)if(mark.startsWith(kind+':'))marks.delete(mark);
          marks.add(kind+':#'+rgb.slice(1).map(c=>Number(c).toString(16).padStart(2,'0')).join(''));
        }
      }
      if(!visit(node,[...marks],depth+1))return false;
    }
    return true;
  }
  if(visit(root,[],0)&&offset===text.length&&out.some(r=>r.marks.length))return out;
}

const merge=new Set(['bold','italic','underline','strike']);
export function pasteTextRuns(m,layout,runs,mode){
  if(m.xe||mode==='text')return;
  const all=new Set(),chunks=[],wrappers=new Map();
  const [a,b]=bounds(m.selection);
  let math=false;
  for(const r of runs){
    if(r[inlineMath]){
      const adjacent=(!chunks.length&&m.source[a-1]==='$')||(r===runs.at(-1)&&m.source[b]==='$');
      chunks.push(adjacent&&r.text.startsWith('$')?'\\('+r.text.slice(1,-1)+'\\)':r.text);
      math=true;
      continue;
    }
    const marks=mode==='merge'?r.marks.filter(k=>merge.has(k)):r.marks;
    const key=marks.join(' ');
    let wrap=wrappers.get(key);
    if(!wrap){
      wrap=formatDelimiters(m,marks);
      wrappers.set(key,wrap);
    }
    if(!wrap||wrap.missing)return wrap;
    for(const mark of marks)all.add(mark);
    chunks.push(wrap.open+encodeSpaces(escapeText(r.text))+wrap.close);
  }
  if(!all.size&&!math)return;
  const text=runs.map(r=>r.text).join('');
  const op=textChange(m,layout,text,[],chunks.join(''));
  return withPackages(m,op,[...all]);
}
