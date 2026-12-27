import {bodyTitleFields} from '../../latex/document-metadata.mjs';
import {parseDocument} from '../../latex/document.mjs';
import {loadEnvironmentDefinitions,staticMacroCommands} from '../../latex/environment-definitions.mjs';
import {colorContext,bodyColorContext} from '../../latex/colors.mjs';
import {isUnicodeLatex} from '../../latex/packages.mjs';
import {documentClassFromSource} from '../ui/style-presets.mjs';
import {eolAt} from '../../latex/eol.mjs';
import {editorSourceBlocks,importEditorBlocks,sourceProjection,prepareSourceTransaction} from '../editor/source-sync.js';
import {includeEdges,referenceResource,referenceTarget} from './include-operations.mjs';
import {staticCommands} from '../../latex/source-structure.mjs';
import {projectPageContext} from './page-context.mjs';
import {referenceFilePath} from './reference-paths.mjs';

// Replace the preamble of a computed draft with a rewritten one. The draft was
// computed from the compose-time source, so it must still begin with the old
// preamble; when it drifted the splice is refused instead of corrupting text.
export function splicePreamble(updated, oldPreamble, preamble) {
  if (typeof preamble !== 'string' || preamble === oldPreamble) return updated;
  return updated?.startsWith(oldPreamble) ? preamble + updated.slice(oldPreamble.length) : updated;
}

function projectResource(project,path){
  const file=project.files.get(path);
  return file&&!file.missing ? file.draft??file.bytes??null : null;
}

export function projectImportContextCurrent(context,project){
  return !context||[...context.resources].every(([path,value])=>projectResource(project,path)===value);
}

function rootImportContext(project,rootId,sourcePreamble,engine,previous){
  if(!isUnicodeLatex(engine))return null;
  const mainFileId=project.mainFileId??rootId;
  if(previous?.sourcePreamble===sourcePreamble&&previous.engine===engine&&previous.mainFileId===mainFileId&&
    projectImportContextCurrent(previous,project))return previous;
  const {preamble,inheritedPath}=projectPageContext({
    mainFileId,activeFileId:rootId,files:project.files,file:id=>project.file(id),
  },sourcePreamble,engine);
  if(!preamble&&!inheritedPath)return null;
  const resources=new Map();
  if(inheritedPath)resources.set(inheritedPath,projectResource(project,inheritedPath));
  const context={sourcePreamble,engine,mainFileId,resources};
  if(!preamble)return context;
  const environmentDefinitions=loadEnvironmentDefinitions(preamble,{engine,readFile:path=>{
    const value=projectResource(project,path);
    resources.set(path,value);
    return value===null||typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true}).decode(value);
  }});
  const options={engine,environmentDefinitions,documentClass:documentClassFromSource(preamble),
    macroCommands:staticMacroCommands(preamble,environmentDefinitions),colors:colorContext(preamble,environmentDefinitions.packages)};
  return {...context,options};
}

export function regionProjection(region,source,doc){
  const options={...region.importOptions,fragment:true,bodyTitle:region.bodyTitle};
  if(source.trim()||!(region.continuation||region.beforeReference))
    return sourceProjection(source,doc,options);
  const count=(source.match(/\r\n|\r|\n/g)??[]).length;
  const separated=source+region.eol.repeat(Math.max(0,2-count));
  const emptyPrefix=region.continuation?separated:'';
  const emptySuffix=region.beforeReference?(region.continuation?region.eol.repeat(2):separated):region.eol;
  return sourceProjection(source,doc,{...options,emptyPrefix,emptySuffix});
}

function populateRegion(region,source){
  const document=parseDocument(source,{fragment:true});
  let colors=region.importOptions?.colors;
  const nodes=(document&&editorSourceBlocks(document.blocks,region.importOptions?.macroCommands).flatMap(({raw:block,macroCommands,figureDefinition})=>{
    const nodes=importEditorBlocks(block,{...region.importOptions,macroCommands,figureDefinition,colors,bodyTitle:region.bodyTitle});
    colors=bodyColorContext(block,colors);
    return nodes;
  }))??[{type:'raw',attrs:{source}}];
  if(!nodes.length)nodes.push({type:'paragraph'});
  region.doc={type:'doc',content:nodes};
  region.projection=regionProjection(region,source,region.doc);
}

const importCommands=/^\\(sub)?(?:import|inputfrom)$/;

function importedReferences(source, commands, offset) {
  return commands.flatMap(token=>{
    const kind=importCommands.exec(token.value);
    if(!kind)return [];
    const args=/^\*?\s*\{([^{}]*)\}\s*\{([^{}]+)\}/.exec(source.slice(token.end));
    if(!args)return [];
    return [{command:'import',relative:Boolean(kind[1]),directory:args[1].trim(),path:args[2].trim(),
      start:offset+token.index,end:offset+token.end+args[0].length,status:'literal'}];
  });
}

export function composeProject(project, rootId, {boundariesOnly=false,repeated='reject',engine,previousImportContext}={}) {
  const root=project.file(rootId);
  const rootDocument=parseDocument(root.draft,{fragment:true});
  const preamble=rootDocument?.start??'';
  const importContext=rootImportContext(project,rootId,preamble,engine,previousImportContext);
  const importOptions=importContext?.options;
  const literalEnvironments=importOptions?.environmentDefinitions.literalEnvironments;
  const result = {rootId,repeated,engine,importContext,hasRepeated:false,repeatedFiles:new Set(),bindings:[],regions:[],sources:new Map(),issues:[],content:[]};
  const included = new Map();
  let expanded=0;
  // shortcut: cover the stock subfiles loader, check its import context before handling custom loaders or subfileinclude.
  const packages = engine==='xelatex'&&preamble ? [...staticCommands(preamble)].filter(token=>token.value==='\\usepackage') : [];
  const uses = name => packages.some(({end})=>new RegExp('^\\s*\\{'+name+'\\}').test(preamble.slice(end)));
  const subfiles=uses('subfiles'), imports=uses('import');
  function visit(id, ancestry, importOwner) {
    const file = project.file(id);
    if (ancestry.has(id)) { result.issues.push('Cycle: ' + file.path); return; }
    if(repeated==='all'&&++expanded>10000){
      if(expanded===10001)result.issues.push('Too many expanded includes');
      return;
    }
    const occurrence=included.get(id)??0;
    if(occurrence)result.hasRepeated=true;
    if(occurrence&&repeated!=='all'){
      if(repeated==='reject')result.issues.push('Repeated include: '+file.path);
      return;
    }
    included.set(id,occurrence+1);
    const source = file.draft;
    result.sources.set(id,source);
    const document=id===rootId?rootDocument:parseDocument(source,{fragment:true});
    if (!document) { result.issues.push('Invalid TeX: ' + file.path); return; }
    const start = document.start.length;
    const bodyTitle=id===rootId?bodyTitleFields(document):null;
    const limit = source.length - document.end.length;
    const commands = subfiles || imports ? [...staticCommands(source.slice(start,limit))] : [];
    const literalStarts = new Set(commands.map(token=>start+token.index));
    let position = start;
    const append = (end,beforeReference=false) => {
      const key=String(result.regions.length);
      const region={key,id:file.id,path:file.path,from:position,to:end,continuation:position>start,
        beforeReference,eol:eolAt(source,position),importOptions,bodyTitle:position===start?bodyTitle:null};
      if(!boundariesOnly)populateRegion(region,source.slice(position,end));
      if(repeated==='all')region.occurrence=occurrence;
      result.regions.push(region);
      result.content.push({type:'projectRegion',attrs:{regionKey:region.key,path:file.path,trail:[...ancestry].map(parent=>project.file(parent).path)},content:region.doc?.content??[]});
    };
    const nextAncestry = new Set(ancestry).add(id);
    const references=includeEdges(source,{subfiles,literalEnvironments});
    if(imports)references.push(...importedReferences(source.slice(start,limit),commands,start));
    for (const reference of references.sort((left,right)=>left.start-right.start)) {
      const end = reference.end ?? reference.to + 1;
      if (reference.start < position || end > limit) continue;
      const subfile=reference.command==='subfile', imported=reference.command==='import';
      if ((subfile||importOwner&&!imported) && !literalStarts.has(reference.start)) continue;
      if ((subfile||imported) &&
          (!/(?:^\s*|\r?\n[ \t]*\r?\n[ \t]*)$/.test(source.slice(start,reference.start)) ||
           !/^(?:\s*$|[ \t]*\r?\n[ \t]*\r?\n)/.test(source.slice(end,limit)))) continue;
      let child,childImportOwner=importOwner;
      if(imported){
        // Use a filename as the anchor because the resolver takes an owner path.
        const directory=reference.directory;
        const anchor=directory?directory.replace(/\/+$/,'')+'/main.tex':'main.tex';
        childImportOwner=referenceFilePath(reference.relative?importOwner:null,anchor);
        if(childImportOwner)child=referenceTarget(project,{...reference,command:'subfile'},childImportOwner);
        if(child&&parseDocument(child.draft)?.start)child=undefined;
      }else if(subfile){
        child=referenceTarget(project,reference,importOwner);
        if(child)childImportOwner=child.path;
      }else {
        const owner=importOwner??file.path;
        const resource=referenceResource(project,reference,owner);
        // A supplied bibliography belongs to the compiler. Keep its literal
        // input in the parent, without hiding unrelated editable chapters.
        if(reference.status==='literal'&&reference.command==='input'&&resource&&!resource.missing&&/\.bbl$/i.test(resource.path)){
          result.bindings.push({owner,reference,id:resource.id});
          continue;
        }
        if(resource?.kind==='tex')child=resource;
        // A new sibling can shadow a root fallback without changing the
        // parent's text. Recheck that binding before publishing a draft.
        if(child&&owner.includes('/')&&referenceFilePath(owner,reference.path,reference.command)!==child.path)
          result.bindings.push({owner,reference,id:child.id});
      }
      append(reference.start,true);
      if (reference.status === 'literal' && child && !child.missing) visit(child.id,nextAncestry,childImportOwner);
      else result.issues.push('Unresolved include: ' + reference.path);
      position = end;
    }
    append(limit);
  }
  visit(rootId,new Set());
  for (const [id, count] of included) if (count > 1) result.repeatedFiles.add(id);
  // A physical interval can have several visible occurrences, including
  // through different parents. Only identical owner intervals are aliases.
  result.aliases=new Map();
  if(result.repeatedFiles.size){
    const owners=new Map();
    for(const [index,region] of result.regions.entries()){
      if(!result.repeatedFiles.has(region.id))continue;
      const key=JSON.stringify([region.id,region.from,region.to]);
      if(!owners.has(key))owners.set(key,index);
      else result.aliases.set(index,owners.get(key));
    }
  }
  return result;
}

export function projectDocumentEdits(composition, doc, revised) {
  if (doc.content?.length !== composition.regions.length) return null;
  // Native paragraph patches may carry an isolated owner projection and
  // additional read-only context sources. Only publish represented owners.
  const drafts=new Map();
  for (const [index, region] of composition.regions.entries()) {
    const node = doc.content[index];
    if (node.type !== 'projectRegion' || node.attrs?.regionKey !== region.key ||
        node.attrs.path!==region.path || JSON.stringify(node.attrs.trail)!==JSON.stringify(composition.content?.[index]?.attrs?.trail)) return null;
    const owner=composition.aliases?.get(index);
    if(owner!==undefined){
      // A single displayed edit must be mirrored by the transaction first.
      // Never choose one of two conflicting edits or apply a patch twice.
      if(JSON.stringify(node.content)!==JSON.stringify(doc.content[owner].content))return null;
      if(revised)revised.push({...revised[owner],key:region.key,occurrence:region.occurrence});
      continue;
    }
    if(region.occurrence>0)return null; // different expansion boundaries
    const next={type:'doc',content:node.content ?? []};
    const original=composition.sources.get(region.id);
    if(typeof original!=='string')return null;
    if(!drafts.has(region.id))drafts.set(region.id,original);
    const draft=drafts.get(region.id);
    const from=region.from+draft.length-original.length;
    const to=region.to??(region.projection&&region.from+region.projection.text.length);
    if(!Number.isInteger(region.from)||!Number.isInteger(to)||region.from<0||to<region.from||to>original.length)return null;
    const source=original.slice(region.from,to);
    if(region.projection&&region.projection.text!==source)return null;
    const unchanged=JSON.stringify(next.content)===JSON.stringify(region.doc?.content);
    // The live region may share its nodes with the caller. Its serialized
    // block snapshots remain authoritative even if the JSON mutated in place.
    const result=unchanged && !region.projection ? {draft:source,projection:null} :
      prepareSourceTransaction(region.projection,next,{project:(draft,doc)=>regionProjection(region,draft,doc)});
    if(!result)return null;
    const edited=result.draft;
    if(edited!==source)drafts.set(region.id,draft.slice(0,from)+edited+draft.slice(from+source.length));
    if(revised){
      // Shift later intervals in this file only. Rebuild the mapping of the
      // edited fragment, not all siblings or a flattened project document.
      revised.push({...region,from,to:from+edited.length,doc:next,projection:result.projection});
    }
  }
  return drafts;
}
