import {importBlocks,serialize} from './latex-codec.js';
import {textPatch} from './source-boundaries.mjs';
import {eolAt} from '../../latex/eol.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {theoremOpening,theoremParts} from '../../latex/theorem.mjs';
import {environmentEnd} from '../../latex/tblr.mjs';
import {insertTableSourceColumn,insertTableSourceRow,removeTableSourceColumn,
  removeTableSourceRow,mergeTableSourceCells,splitTableSourceCell} from '../../latex/tabularx.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const lists=new Set(['bulletList','orderedList','descriptionList']);
const commands=new Set(['ref','label','cite','footnote']);
const apply=(source,edits)=>edits.reduceRight((s,e)=>s.slice(0,e.from)+e.insert+s.slice(e.to),source);
const shift=(edits,base)=>edits.map(({from,to,insert})=>({from:base+from,to:base+to,insert}));

// The parser has already proved the command boundaries. Match its complete
// spellings to lexical tokens in order, never to a substring in a comment,
// formula, macro definition, or another command's arguments.
function inlineCommands(raw,before,after) {
  if(!before.content?.some(n=>commands.has(n.type))||before.content.length!==after.content?.length||
      !same(before.attrs,after.attrs))return null;
  const edits=[],tokens=sourceStructure(raw);
  let cursor=0;
  for(const [index,node] of before.content.entries()){
    const next=after.content[index];
    if(!commands.has(node.type)){
      if(!same(node,next))return null;
      continue;
    }
    if(next.type!==node.type||!same(node.marks,next.marks))return null;
    const source=serialize(node),target=serialize(next);
    let at;
    for(let step=tokens.next();!step.done;step=tokens.next()){
      const token=step.value;
      if(token.index>=cursor&&token.kind==='command'&&raw.startsWith(source,token.index)){
        at=token.index;break;
      }
    }
    if(at===undefined)return null;
    cursor=at+source.length;
    if(!same(node,next)){
      if(source===target)return null;
      edits.push(...shift(textPatch(source,target),at));
    }
  }
  if(!edits.length)return null;
  const [result,...rest]=importBlocks(apply(raw,edits));
  return !rest.length&&result?.type===after.type&&serialize(result)===serialize(after)?edits:null;
}

function noteChanges(raw,before,after) {
  if(before.attrs.title===after.attrs.title ||
     !same(before,{...after,attrs:{...after.attrs,title:before.attrs.title}}))return null;
  const parsed=theoremParts(raw,{kinds:new Set([before.attrs.kind])});
  const opening=theoremOpening(after.attrs);
  if(!parsed||!opening||parsed.begin!==theoremOpening(before.attrs))return null;
  const from=parsed.bodyFrom-parsed.begin.length;
  const edits=shift(textPatch(parsed.begin,opening),from);
  const result=theoremParts(apply(raw,edits),{kinds:new Set([before.attrs.kind])});
  return result?.title===(after.attrs.title??null)&&result.body===parsed.body?edits:null;
}

// A single splice can own a run of siblings. Do not derive an edit by text
// search: repeated items and equal cells are common.
function changedRange(before,after) {
  let left=0,right=before.length,end=after.length;
  while(left<right&&left<end&&same(before[left],after[left]))left++;
  while(left<right&&left<end&&same(before[right-1],after[end-1])){right--;end--;}
  return {left,right,end};
}

function listBody(raw) {
  const open=/^\s*\\begin\{(itemize|enumerate|description)\}/.exec(raw);
  const start=open&&open[0].length,close=open&&environmentEnd(raw,raw.indexOf('\\begin'),open[1]);
  if(!close||raw.slice(close.end).trim())return null;
  const items=[],nested=[];
  for(const token of sourceStructure(raw.slice(start,close.start))){
    if(!token.topLevel)continue;
    if(token.value==='\\item')items.push(start+token.index);
    if(token.kind==='begin'&&/^\\begin\{(itemize|enumerate|description)\}$/.test(token.value)){
      const from=start+token.index,end=environmentEnd(raw,from,token.value.slice(7,-1));
      if(!end)return null;
      nested.push({from,to:end.end,item:items.length-1});
    }
  }
  return {items,nested,end:close.start};
}

function listSplice(raw,before,after){
  if(!same(before.attrs,after.attrs)||!after.content?.length)return null;
  const range=listBody(raw);
  const a=before.content,b=after.content;
  if(!range||range.items.length!==a.length)return null;
  const {left,right,end}=changedRange(a,b);
  const at=i=>range.items[i]??range.end;
  const pad=i=>/[ \t]*$/.exec(raw.slice(0,at(i)))[0];
  const eol=eolAt(raw,at(left));
  if(left===right){
    // Keep the separator after a new bare \item. It is part of the
    // canonical list spelling when the next action splits the list.
    const insert=b.slice(left,end).map(item=>serialize(item).replace(/[\r\n]+$/,'').replace(/\r?\n/g,eol)+eol+pad(left)).join('');
    return [{from:at(left),to:at(left),insert}];
  }
  if(left===end){
    const from=at(left),to=at(right);
    if(/%/.test(raw.slice(from,to))||a.slice(left,right).some(hasRaw))return null;
    return [{from,to,insert:''}];
  }
  // Indenting wraps existing \item bytes. Outdenting removes only the
  // corresponding unadorned wrapper; options must not be thrown away.
  const old=a[left].content,newer=b[left].content;
  // A bare \item has no text span. Insert after the command, preserving
  // the original line ending and indentation. The caller reimports the list.
  if(right===left+1 && end===left+1 && old.length===1 && newer.length===1 &&
     old[0].type==='paragraph' && !old[0].content?.length && newer[0].type==='paragraph' &&
     newer[0].content?.length && raw.slice(at(left),at(right)).trim()==='\\item'){
    const start=at(left)+'\\item'.length;
    const from=start+/^[ \t]*/.exec(raw.slice(start))[0].length;
    return [{from,to:from,insert:(from===start?' ':'')+serialize(newer[0]).trimEnd().replace(/\r?\n/g,eol)}];
  }
  if(!old||!newer)return null;
  const child=newer.at(-1),last=old.at(-1);
  if(right-left>1&&end===left+1&&lists.has(child?.type)&&
     same(newer.slice(0,-1),old)&&same(child.content,a.slice(left+1,right))){
    const name={orderedList:'enumerate',bulletList:'itemize',descriptionList:'description'}[child.type];
    const from=at(left+1),to=at(right);
    return [{from,to:from,insert:'\\begin{'+name+'}'+eol+pad(left+1)},
      {from:to,to,insert:'\\end{'+name+'}'+eol+pad(right)}];
  }
  const children=range.nested.filter(r=>r.item===left);
  if(end-left>1&&right===left+1&&lists.has(last?.type)&&children.length&&
     same(old.slice(0,-1),newer)&&same(last.content,b.slice(left+1,end))){
    const {from,to}=children.at(-1);
    const source=raw.slice(from,to),inner=listBody(source);
    const open=/^\\begin\{[^{}]+\}/.exec(source);
    if(!inner||!open||source.slice(open[0].length,inner.items[0]).trim())return null;
    const tail=raw.slice(to,at(right));
    return [{from,to:from+inner.items[0],insert:''},
      {from:from+inner.end,to:tail.trim()?to:at(right),insert:''}];
  }
  // Descend by child ordinals, not byte equality; nested lists may repeat.
  if(right!==left+1||end!==left+1||old.length!==newer.length)return null;
  const diff=changedRange(old,newer);
  const index=diff.left;
  if(diff.right!==index+1||!lists.has(old[index]?.type)||old[index].type!==newer[index].type)return null;
  const nested=children[old.slice(0,index).filter(n=>lists.has(n.type)).length];
  if(!nested)return null;
  const edits=listSplice(raw.slice(nested.from,nested.to),old[index],newer[index]);
  return edits&&shift(edits,nested.from);
}
function hasRaw(n){return n.type==='raw'||n.content?.some(hasRaw);}

// Saved custom-list wrappers can intentionally return their original source
// for unsupported edits. Compare actual items, not that fallback string.
function listShape(node){
  if(lists.has(node.type))return [node.type,node.attrs?.start??1,node.attrs?.labelStyle??null,node.attrs?.marker??null,node.content.map(listShape)];
  if(['listItem','descriptionItem'].includes(node.type))
    return [node.type,node.attrs?.itemLabel??node.attrs?.term??null,node.content.map(listShape)];
  return [node.type,serialize(node)];
}

function tableChanges(raw,before,after) {
  const bare=before.attrs.atomicTabular&&after.attrs.atomicTabular;
  const floating=before.attrs.floatSource?.tabularLength&&after.attrs.floatSource?.tabularLength;
  if(!(bare||floating)||!after.content?.length)return null;
  const a=before.content,b=after.content;
  const {left,right,end}=changedRange(a,b);
  let edit;
  if(a.length!==b.length){
    if(left===right&&end===left+1)edit=insertTableSourceRow(raw,left-1);
    else if(left===end&&right===left+1)edit=removeTableSourceRow(raw,left);
  }else if(before.attrs.columns!==after.attrs.columns){
    const first=a[0].content,second=b[0].content;
    const diff=changedRange(first,second);
    if(diff.left===diff.right&&diff.end===diff.left+1)edit=insertTableSourceColumn(raw,0,diff.left-1);
    else if(diff.left===diff.end&&diff.right===diff.left+1)edit=removeTableSourceColumn(raw,0,diff.left);
  }else if(right===left+1&&end===left+1){
    const old=a[left].content,updated=b[left].content;
    if(old.length===updated.length)return null;
    const diff=changedRange(old,updated);
    if(diff.end===diff.left+1&&old.length>updated.length)
      edit=mergeTableSourceCells(raw,left,diff.left,diff.right-1);
    else if(diff.right===diff.left+1&&old.length<updated.length)
      edit=splitTableSourceCell(raw,left,diff.left,0);
  }
  if(!edit)return null;
  const draft=apply(raw,[edit]);
  const [result,...rest]=importBlocks(draft);
  if(rest.length||result?.type!=='table'||serialize(result)!==serialize(after))return null;
  return [edit];
}

export function structuredChanges(block,previous,nodes){
  const [before]=previous,[after]=nodes;
  if(!before||before.type!==after?.type||previous.length!==nodes.length||
    previous.slice(1).some((n,i)=>n.type!=='paragraph'||n.content?.length||!same(n,nodes[i+1])))return null;
  const raw=block.raw;
  let edits;
  if(before.type==='paragraph')edits=inlineCommands(raw,before,after);
  else if(before.type==='theoremBlock')edits=noteChanges(raw,before,after);
  else if(before.type==='table')edits=tableChanges(raw,before,after);
  else if(lists.has(before.type)){
    edits=listSplice(raw,before,after);
    if(!edits)return null;
    const [result,...rest]=importBlocks(apply(raw,edits));
    if(rest.length||result?.type!==before.type||!same(listShape(result),listShape(after)))return null;
  }
  return edits?.length?shift(edits,block.from):null;
}
