import {parseDocument} from '../../../latex/document.mjs';
import {importBlocks,serialize,paragraphTerminator} from '../../editor/latex-codec.js';

// All offsets originate in the source being sent to rtex. DOM and ProseMirror
// positions belong to this snapshot only. Empty editing paragraphs have no ink.
const encoder = new TextEncoder();
const serializedNodes = new WeakMap();

function serializedBlock(node) {
  if (!serializedNodes.has(node)) serializedNodes.set(node, serialize(node.toJSON()));
  return serializedNodes.get(node);
}

function generatedBlocks(source, doc) {
  const parsed = parseDocument(source);
  if (!parsed) return [];
  const explicit=source.includes('\\par\n\n');
  const blocks = [];
  let body = '';
  doc.forEach((node, _, index) => {
    const value=serializedBlock(node);
    const raw = value.trimEnd();
    blocks.push({from:body.length, to:body.length + raw.length, raw, index, count:1});
    body += explicit && node.type.name==='paragraph' && doc.maybeChild(index+1)?.type.name==='paragraph'
      ? paragraphTerminator(value) : value;
    if (node.type.name === 'raw' && index + 1 < doc.childCount && !/(?:\r?\n)[ \t]*(?:\r?\n)[ \t]*$/.test(value)) {
      const ending=value.match(/\r?\n[ \t]*$/)?.[0];
      body+=ending?(ending.startsWith('\r\n')?'\r\n':'\n'):'\n\n';
    }
  });
  const actual = source.slice(parsed.start.length, source.length - parsed.end.length);
  const separator = body && !body.endsWith('\n') ? parsed.eol : '';
  if (!actual.endsWith(body + separator)) return [];
  const prefix = actual.slice(0, actual.length - body.length - separator.length);
  if (prefix.trim() && prefix.trim() !== '\\maketitle') return [];
  const base = parsed.start.length + prefix.length;
  return blocks.map(block => ({...block, from:base + block.from, to:base + block.to}));
}

// A lossless block may contain several editor nodes. Recover positions
// from the original parse, including repeated text and explicit TeX
// paragraph breaks. Cache by immutable source block, never by spelling.
const proseRangeCache=new WeakMap();
function groupedProse(block,engine){
  const cached=proseRangeCache.get(block);
  if(cached && cached.engine===engine)return cached.prose;
  const ranges=new Map();
  const nodes=importBlocks(block.raw,{engine},(node,from,to)=>ranges.set(node,{from,to}));
  const prose=[];
  if(nodes.length===block.count)nodes.forEach((node,index)=>{
    const range=ranges.get(node);
    if(range && node.type==='paragraph')prose.push({index,canonical:serialize(node),...range});
  });
  proseRangeCache.set(block,{engine,prose});
  return prose;
}

// Capture before awaiting asset reads. A subsequent transaction may reuse an
// element for its modified paragraph, so retain the immutable text as well.
export function richSourceMap(view, {path, source, projection, composition, prefix = ''}) {
  const files = new Map();
  function register(file, bytes, doc, position, blocks, base) {
    let group = files.get(file);
    if (!group) files.set(file, group = {source:bytes, entries:[]});
    if (group.source !== bytes) return;
    const index = new Map(blocks.filter(b => b.count > 0).map(b => [b.index,b]));
    for(const block of blocks){
      if(block.count<2 || !block.snapshot || bytes.slice(base+block.from,base+block.to)!==block.raw)continue;
      const nodes=Array.from({length:block.count},(_,i)=>doc.maybeChild(block.index+i));
      if(nodes.some(node=>!node) || JSON.stringify(nodes.map(node=>node.toJSON()))!==block.snapshot)continue;
      for(const range of groupedProse(block,view.dom?.dataset?.paragraphProfile)){
        const node=nodes[range.index];
        if(node.type.name!=='paragraph' || serializedBlock(node)!==range.canonical)continue;
        index.set(block.index+range.index,{from:block.from+range.from,to:block.from+range.to,
          raw:block.raw.slice(range.from,range.to)});
      }
    }
    doc.forEach((node, offset, i) => {
      const list=['orderedList','bulletList','descriptionList'].includes(node.type.name);
      const theorem=node.type.name==='theoremBlock';
      if (!list && !theorem && !['paragraph','heading','mathBlock','table','raw','blockquote'].includes(node.type.name)) return;
      const b = index.get(i);
      if (!b) return;
      // The lossless source codec can group a final paragraph and its empty
      // typing tail. The final paragraph still has exactly one ink owner.
      if (b.snapshot) {
        const group=Array.from({length:b.count},(_,n)=>doc.maybeChild(i+n));
        if(group.some(n=>!n) || group.slice(1).some(n=>n.type.name!=='paragraph'||n.content.size) ||
           JSON.stringify(group.map(n=>n.toJSON()))!==b.snapshot)return;
      }
      if (bytes.slice(base + b.from, base + b.to) !== b.raw) return;
      const raw = b.raw.trim();
      if (!raw) return;
      const from = base + b.from + b.raw.indexOf(raw);
      const element = view.nodeDOM(position + offset);
      if (element?.nodeType !== 1) return;
      if(node.type.name==='blockquote' && !element.querySelector('.lua-atom-proof'))return;
      const simple = node.isTextblock && node.content.content.every(child => child.isText || child.type.name === 'hardBreak');
      const members=[];
      if(list || theorem){
        node.descendants((child,relative,parent,index)=>{
          if(['orderedList','bulletList','listItem','descriptionList','descriptionItem'].includes(child.type.name))return true;
          const at=position+offset+1+relative,element=view.nodeDOM(at);
          const theoremHead=theorem&&parent===node&&index===0;
          const hasLabel=theoremHead || index===0 && ['listItem','descriptionItem'].includes(parent.type.name);
          const simple=element && child.type.name==='paragraph' &&
            (child.textContent.trim() || hasLabel && !child.content.size) &&
            child.content.content.every(n=>n.isText || n.type.name==='hardBreak');
          members.push({element,node:child,position:at,text:simple?child.textBetween(0,child.content.size,'','\n'):null,
            hasLabel,customLabel:theoremHead||parent.type.name==='descriptionItem'||parent.attrs.itemLabel!=null});
          return false;
        });
        if(!members.length)return;
      }
      group.entries.push({element,node,position:position+offset,listParagraphs:list?members:null,
        proseParagraphs:theorem?members:null, text:simple ? node.textBetween(0,node.content.size,'','\n') : null,
        heading:node.type.name === 'heading', table:node.type.name === 'table', start:from, end:from + raw.length});
    });
  }
  if (composition && view.state.doc.firstChild?.type.name === 'projectRegion') {
    view.state.doc.forEach((regionNode, offset, index) => {
      const region = composition.regions[index];
      if (!region?.projection || region.key !== regionNode.attrs.regionKey) return;
      const text = composition.sources.get(region.id);
      if (typeof text === 'string') register(region.path, text, regionNode, offset+1, region.projection.blocks, region.from);
    });
  } else {
    const src = prefix + source;
    const blocks = projection?.text === source ? projection.blocks : generatedBlocks(source, view.state.doc);
    register(path, src, view.state.doc, 0, blocks, prefix.length);
  }
  for (const group of files.values()) {
    const offsets = new Set(group.entries.flatMap(e => [e.start,e.end]));
    const bytes = new Map();
    let previous = 0, total = 0;
    for (const at of [...offsets].sort((a,b) => a-b)) {
      total += encoder.encode(group.source.slice(previous,at)).length;
      bytes.set(at,total); previous=at;
    }
    for (const e of group.entries) {e.start=bytes.get(e.start);e.end=bytes.get(e.end);}
    delete group.source;
  }
  return new Map([...files].filter(([,group]) => group.entries.length).map(([file,group]) => [file,group.entries]));
}

// A span can include a directive (e.g. \newpage). If several editable blocks
// share one body span, a complete page may disambiguate plain paragraphs by
// matching all their shaped rows. Other callers still require a unique owner.
export function bindRichSpans(files, spans, {groupProse=false}={}) {
  const owners = new Map();
  for (const [path,entries] of files ?? []) {
    const ranges = (spans?.[path] ?? []).filter(s => s.kind !== 'Preamble' && s.kind !== 'Trailer').sort((a,b)=>a.range.start-b.range.start);
    let i=0;
    for (const entry of [...entries].sort((a,b)=>a.start-b.start)) {
      while (i<ranges.length && ranges[i].range.end<=entry.start) i++;
      const span=ranges[i];
      if (!span || span.range.start>entry.start || span.range.end<entry.end) continue;
      if(!owners.has(span.id)){owners.set(span.id,entry);continue;}
      const previous=owners.get(span.id);
      const plain=e=>e?.node?.type.name==='paragraph' && typeof e.text==='string' && e.text.length>0;
      if(!groupProse || !['Body','Paragraph'].includes(span.kind) || !plain(entry))owners.set(span.id,null);
      else if(previous?.proseParagraphs&&!previous.node)previous.proseParagraphs.push(entry);
      else owners.set(span.id,plain(previous)?{proseParagraphs:[previous,entry]}:null);
    }
  }
  // The single-DOM renderer can use a complete inline formula as one PM
  // atom. Keep this out of warm, grouped, hit-testing and source-only paths.
  if(groupProse)for(const [id,entry] of owners){
    const node=entry?.node;
    if(entry?.text!==null || node?.type.name!=='paragraph' ||
        !node.content.content.every(n=>n.isText || (n.type.name==='math' && n.nodeSize===1)))continue;
    const text=node.textContent;
    if(!text.trim() || text.includes('\ufffc'))continue;
    owners.set(id,{...entry,inlineMath:true,text:node.textBetween(0,node.content.size,'','\ufffc')});
  }
  return owners;
}
