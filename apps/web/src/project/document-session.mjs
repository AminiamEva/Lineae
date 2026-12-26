import {referenceResource} from './include-operations.mjs';
import {serialize} from '../editor/latex-codec.js';
import {Fragment} from '@tiptap/pm/model';
import {TextSelection} from '@tiptap/pm/state';
import {Transform} from '@tiptap/pm/transform';
import {composeProject,projectDocumentEdits,projectImportContextCurrent,regionProjection} from './include-document.mjs';

// A live typed space may reopen as an ordinary separator, \space{} or
// a control space. Compare only that provenance differently, and only
// when the entire textblock also writes exactly the same TeX.
function withoutSpaceOrigin(block){
  return Fragment.fromArray(block.content.content.map(child=>{
    if(!child.isText || !/^ +$/.test(child.text))return child;
    return child.mark(child.marks.filter(mark=>{
      if(mark.type.name==='typedSpace')return false;
      if(mark.type.name==='textCommand' && mark.attrs.name==='space')return false;
      const stack=mark.type.name==='latexStyle' && mark.attrs.stack;
      return !(stack?.length===1 && stack[0].command==='controlSpace');
    }));
  }));
}

function sameProjectContent(parsed,live){
  if(parsed.eq(live))return true;
  if(!parsed.sameMarkup(live) || parsed.isLeaf)return false;
  if(parsed.isTextblock)return live.content.content.some(child=>child.marks.some(m=>m.type.name==='typedSpace')) &&
    withoutSpaceOrigin(parsed).eq(withoutSpaceOrigin(live)) &&
    serialize(parsed.toJSON())===serialize(live.toJSON());
  return parsed.childCount===live.childCount &&
    parsed.content.content.every((child,i)=>sameProjectContent(child,live.child(i)));
}

export class ProjectDocumentSession {
  #composition = null;
  #history = new WeakMap();
  get composition() { return this.#composition; }
  set composition(value) { this.#composition = value; }
  compose(project, id, options) {
    const previousImportContext=this.#composition?.rootId===id?this.#composition.importContext:null;
    return composeProject(project,id,{...options,previousImportContext});
  }
  clear() { this.#composition = null; }
  hydrate(composition, document) {
    for (const [index, region] of composition.regions.entries()) {
      const regionDoc = {type:'doc',content:document.content[index].content};
      const source = composition.sources.get(region.id).slice(region.from,region.to);
      region.doc = regionDoc;
      region.projection = regionProjection(region,source,regionDoc);
    }
    this.#composition = composition;
  }
  rebase(composition, document) {
    const current=this.#composition;
    if(!current||!composition||composition.rootId!==current.rootId||composition.importContext!==current.importContext||
      composition.regions.length!==document.content.length||composition.regions.length!==current.regions.length)return false;
    for(const [index,region] of composition.regions.entries()){
      const node=document.content[index],before=current.regions[index];
      if(node.type!=='projectRegion'||region.key!==node.attrs.regionKey||region.id!==before.id||
        region.path!==node.attrs.path)return false;
    }
    this.hydrate(composition,document);
    return true;
  }
  // Refresh external child revisions in place. Region keys are presentation
  // indices: a newly inserted nested include shifts every following key.
  refresh(project,state) {
    const current=this.#composition;
    const next=this.compose(project,current.rootId,{repeated:current.repeated,engine:current.engine});
    if(next.issues.length)return {issues:next.issues};
    const {doc,tr,selection}=state;
    const positions=[];
    doc.forEach((_,pos)=>positions.push(pos));
    positions.push(doc.content.size);
    const identities=composition=>{
      const counts=new Map();
      return composition.regions.map(({id,occurrence},i)=>{
        const key=JSON.stringify([id,occurrence,composition.content[i].attrs.trail]);
        const ordinal=counts.get(key)??0;
        counts.set(key,ordinal+1);
        return key+':'+ordinal;
      });
    };
    const previous=new Map(identities(current).map((key,i)=>[key,i]));
    const anchors=[],nodes=[],offsets=[];
    let last=-1,offset=0;
    for(const [i,key] of identities(next).entries()){
      const old=previous.get(key),region=next.regions[i];
      let node=state.schema.nodeFromJSON(next.content[i]);
      if(old>last){
        const before=current.regions[old];
        if(current.importContext===next.importContext&&
          current.sources.get(before.id).slice(before.from,before.to)===next.sources.get(region.id).slice(region.from,region.to))
          node=node.copy(doc.child(old).content);
        anchors.push([old,i]);last=old;
      }
      offsets.push(offset);offset+=node.nodeSize;nodes.push(node);
    }
    // Unaffected owners keep both their PM content and their undo mapping.
    let end=doc.childCount,limit=nodes.length;
    for(const [old,i] of [[-1,-1],...anchors].reverse()){
      if(old+1<end||i+1<limit)tr.replaceWith(positions[old+1],positions[end],nodes.slice(i+1,limit));
      if(old<0)break;
      const node=nodes[i],before=doc.child(old);
      if(!node.content.eq(before.content))tr.replaceWith(positions[old],positions[old+1],node);
      else if(!before.sameMarkup(node))tr.setNodeMarkup(positions[old],null,node.attrs);
      end=old;limit=i;
    }
    if(selection instanceof TextSelection){
      const follow=point=>{
        const old=point.index(0),match=anchors.find(([index])=>index===old);
        if(!point.depth||!match)return tr.doc.resolve(tr.mapping.map(point.pos));
        const i=match[1];
        const relative=Math.min(point.pos-positions[old],nodes[i].nodeSize-1);
        const position=tr.doc.resolve(offsets[i]+relative);
        if(position.parent.inlineContent)return position;
        const near=TextSelection.findFrom(position,relative===1?1:-1,true);
        return near?.$head.index(0)===i?near.$head:position;
      };
      tr.setSelection(TextSelection.between(follow(selection.$anchor),follow(selection.$head)));
    }
    return {composition:next,transaction:tr.setMeta('addToHistory',false)};
  }
  changes(document) {
    return this.#composition ? projectDocumentEdits(this.#composition,document) : null;
  }
  // Mirror repeated includes before ProseMirror validates and records the
  // transaction. A matching key or path alone does not prove ownership.
  mirror(tr) {
    const current=this.#composition;
    if(!current?.aliases.size || tr.doc.childCount!==current.regions.length ||
       tr.before.childCount!==tr.doc.childCount)return;
    const peers=new Map(), edits=new Map(), positions=[];
    tr.doc.forEach((node,position,index)=>{
      positions.push(position);
      if(!current.repeatedFiles.has(current.regions[index].id))return;
      const owner=current.aliases.get(index)??index;
      if(!peers.has(owner))peers.set(owner,[]);
      peers.get(owner).push(index);
      if(!node.content.eq(tr.before.child(index).content))edits.set(owner,node);
    });
    const patches=[];
    for(const [owner,edited] of edits){
      const base=tr.before.child(owner);
      for(const index of peers.get(owner)){
        const old=tr.before.child(index),node=tr.doc.child(index);
        if(!old.sameMarkup(node)||!old.content.eq(base.content))return;
        if(node.content.eq(edited.content))continue;
        if(!node.content.eq(old.content))return; // conflicting intentions
        const from=positions[index]+1;
        patches.push({from,to:from+node.content.size,content:edited.content});
      }
    }
    if(!patches.length)return;
    const mirror=new Transform(tr.doc);
    for(const {from,to,content} of patches.sort((a,b)=>b.from-a.from))mirror.replaceWith(from,to,content);
    return mirror;
  }
  current(project,composition=this.#composition) {
    return composition&&projectImportContextCurrent(composition.importContext,project)&&composition.bindings.every(({reference,owner,id})=>
      referenceResource(project,reference,owner)?.id===id) && composition.regions.every(({id,path})=>{
      const file=project.files.get(path);
      return file?.id===id&&!file.missing&&file.draft===composition.sources.get(id);
    });
  }
  prepare(project,transaction) {
    const current=this.#composition,regions=[];
    if(!this.current(project))return null;
    const mirror=this.mirror(transaction);
    const doc=mirror?.doc??transaction.doc;
    const document=doc.toJSON();
    const sources=projectDocumentEdits(current,document,regions);
    if(!sources)return null;
    const drafts=new Map([...sources].filter(([id,text])=>current.sources.get(id)!==text));
    return {composition:{...current,regions,sources,content:document.content},drafts,project,doc,mirror};
  }
  verify(project, document, drafts) {
    const current=this.#composition;
    if(!drafts.size||!this.current(project))return null;
    const files=new Map([...project.files.values()].map(file=>[file.id,file]));
    for(const [id,draft] of drafts){
      const file=files.get(id);
      if(!file||!current.sources.has(id))return null;
      files.set(id,{...file,draft});
    }
    // Lookup by file identity for edits; resolve include edges by path, exactly
    // as in the live project (a sibling may shadow a root-level basename).
    const paths=new Map([...files.values()].map(file=>[file.path,file]));
    const next=this.compose({files:paths,file:id=>files.get(id),mainFileId:project.mainFileId},
      current.rootId,{repeated:current.repeated,engine:current.engine});
    if(next.regions.length!==current.regions.length||next.regions.length!==document.childCount||
      JSON.stringify(next.issues)!==JSON.stringify(current.issues))return null;
    for(const [index,region] of next.regions.entries()){
      const node=document.child(index);
      if(region.id!==current.regions[index].id||region.path!==node.attrs.path||
        !sameProjectContent(document.type.schema.nodeFromJSON(next.content[index]),node))return null;
    }
    return next;
  }
  record(project, transition) {
    const history=this.#history.get(project)??[];
    const previous=history.at(-1);
    // Keep byte snapshots at the same event boundaries as ProseMirror.
    // A paragraph split and several keystrokes can be undone in one step.
    if(transition.grouped && previous?.after.doc===transition.before.doc){
      for(const [id,draft] of transition.before.drafts)
        if(!previous.before.drafts.has(id))previous.before.drafts.set(id,draft);
      previous.after={doc:transition.after.doc,drafts:new Map([...previous.after.drafts,...transition.after.drafts])};
    }else history.push(transition);
    if(history.length>120)history.shift();
    this.#history.set(project,history);
  }
  restore(project, transaction) {
    const history=this.#history.get(project);
    if(!history?.length)return null;
    const files=new Map([...project.files.values()].map(file=>[file.id,file]));
    const matches=(previous,next)=>previous.doc.eq(transaction.before)&&next.doc.eq(transaction.doc)&&
      [...previous.drafts].every(([id,draft])=>this.#composition?.sources.has(id)&&files.get(id)?.draft===draft);
    for(const transition of history.toReversed()){
      const forward=matches(transition.before,transition.after);
      const backward=matches(transition.after,transition.before);
      if(!forward&&!backward)continue;
      const next=forward?transition.after:transition.before;
      const composition=this.verify(project,transaction.doc,next.drafts);
      if(composition)return {composition,drafts:next.drafts};
    }
    return null;
  }
}
