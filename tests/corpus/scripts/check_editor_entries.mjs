// Input is a gzipped JSONL of {id,entry,source}, with the original entry bytes
// encoded as base64. Exercise the production reader and lossless source patcher.
import {createReadStream, createWriteStream} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {isDeepStrictEqual} from 'node:util';
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {parseDocument} from '../../../apps/web/latex/document.mjs';
import {setHeadingBase} from '../../../apps/web/latex/blocks.mjs';
import {importBlocks,setSerializationClass} from '../../../apps/web/src/editor/latex-codec.js';
import {richSourceChanges,sourceProjection} from '../../../apps/web/src/editor/source-sync.js';
import {documentClassFromSource,isChapteredDocument} from '../../../apps/web/src/ui/style-presets.mjs';
import {projectMixedDocument} from '../../../apps/web/src/editor/native-text/projection.mjs';
import {decodeProse} from '../../../apps/web/src/editor/native-text/prose-runs.mjs';
import {cropsOutputPage} from '../../../apps/web/src/typesetting/rtex/project-snapshot.mjs';

function checkOwners(source,fragment,entry) {
  const start=performance.now();
  const map=projectMixedDocument(source,{fragment,filePath:entry,terminalCarets:true,measureDrawings:true});
  const elapsed=Math.round(performance.now()-start);
  if(!map)return {state:'no_direct_targets',elapsed};
  let invalid=0,glyphs=0,atoms=0,cells=0;
  for(const p of map.paragraphs){
    if(source.slice(p.from16,p.from16+p.text.length)!==p.text)invalid++;
    if(p.tableCell)cells++;
    for(const g of p.glyphs){
      glyphs++;
      const value=p.text.slice(g.from16,g.to16),owner=map.owners.get(g.tag);
      if(g.from16<0||g.to16>p.text.length||g.from16>g.to16||
          owner?.paragraph!==p||owner?.glyph!==g||decodeProse(value).text!==g.char)invalid++;
    }
  }
  for(const f of map.formulas){
    if(source.slice(f.from16,f.to16)!==f.math.source)invalid++;
    for(const a of f.math.atoms){
      atoms++;const owner=map.owners.get(a.tag);
      if(owner?.formula!==f||owner?.atom!==a)invalid++;
    }
  }
  return {state:invalid?'source_range_mismatch':'verified_source_ranges',elapsed,invalid,glyphs,atoms,cells,
    paragraphs:map.paragraphs.length,formulas:map.formulas.length,owners:map.owners.size};
}

function read(source,fragment) {
  const parts=parseDocument(source,{fragment});
  if(!parts)return null;
  const name=documentClassFromSource(parts.start);
  setSerializationClass(name);
  setHeadingBase(isChapteredDocument(name)?'chapter':null);
  const content=parts.blocks.flatMap(importBlocks);
  if(content[0]?.type==='pageBreak')content.unshift({type:'paragraph'});
  if(!content.length || content.at(-1)?.type==='pageBreak')content.push({type:'paragraph'});
  return {type:'doc',content};
}

function patch(source,changes){
  for(const change of changes.toSorted((a,b)=>b.from-a.from)){
    source=source.slice(0,change.from)+change.insert+source.slice(change.to);
  }
  return source;
}

function model(node){
  const result={...node};
  if(!result.marks?.length)delete result.marks;
  if(!node.content?.length){delete result.content;return result;}
  result.content=[];
  for(const child of node.content.map(model)){
    const previous=result.content.at(-1);
    if(child.type==='text'&&previous?.type==='text'&&isDeepStrictEqual(child.marks,previous.marks))previous.text+=child.text;
    else result.content.push(child);
  }
  return result;
}

function check(row){
  if(row.source==null)return {editor:'no_entry'};
  let source;
  try {source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.from(row.source,'base64'));}
  catch {return {editor:'non_utf8'};}
  let fragment=false;
  let doc=read(source,false);
  if(!doc){fragment=true;doc=read(source,true);}
  if(!doc)return {editor:'not_standalone'};
  const original=sourceProjection(source,doc,{fragment});
  if(!original)return {editor:'no_projection'};
  const initial=richSourceChanges(original,doc);
  if(!initial || patch(source,initial)!==source)return {editor:'unchanged_mismatch'};
  const outcomes={};
  for(const kind of ['paragraph','heading','table']){
    const index=doc.content.findIndex(node=>node.type===kind && (kind!=='table' || node.content?.[0]?.content?.length));
    if(index<0)continue;
    const edited=structuredClone(doc);
    let target=edited.content[index];
    if(kind==='table')target=target.content[0].content[0].content?.find(child=>child.type==='paragraph');
    if(!target){outcomes[kind]='no_text_cell';continue;}
    target.content??=[];
    const last=target.content.at(-1);
    if(last?.type==='text'&&!last.marks?.length)last.text+='Lineae';
    else target.content.push({type:'text',text:'Lineae'});
    const changes=richSourceChanges(original,edited,{editProse:true});
    if(!changes){outcomes[kind]='protected';continue;}
    const changed=patch(source,changes),restored=read(changed,fragment);
    // An imported float records the original body and its physical byte
    // range for subsequent lossless writes. Check that the ONLY change
    // inside that source is the same insertion, then compare the entire
    // editable table including all cells, spans, rules and outer metadata.
    const prior=edited.content[index].attrs?.floatSource,rebased=restored?.content[index]?.attrs?.floatSource;
    if(kind==='table' && prior && rebased && changes.length===1 && changes[0].from===changes[0].to &&
        changes[0].insert==='Lineae' && rebased.tabularLength===prior.tabularLength+6){
      const start=source.indexOf(prior.body,original.blocks.find(b=>b.count && b.index<=index && index<b.index+b.count)?.from);
      const offset=changes[0].from-start;
      if(start>=0 && offset>=0 && offset<=prior.body.length &&
          rebased.body===prior.body.slice(0,offset)+'Lineae'+prior.body.slice(offset)){
        prior.body=rebased.body;
        prior.tabularLength=rebased.tabularLength;
      }
    }
    if(!restored||!isDeepStrictEqual(model(restored),model(edited))){
      outcomes[kind]='reimport_mismatch';
      if(process.env.LINEAE_CORPUS_DIAG===row.id){
        const expected=JSON.stringify(model(edited.content[index])),actual=JSON.stringify(model(restored?.content[index]??{}));
        let at=0;while(expected[at]===actual[at]&&at<Math.max(expected.length,actual.length))at++;
        console.error('attributes',Object.keys(edited.content[index].attrs??{}),'patch',changes.map(c=>({at:c.from,to:c.to,insert:c.insert.slice(0,40)})),
          'original',JSON.stringify(original.blocks.find(b=>index===b.index)?.raw?.slice(0,90)));
        console.error(kind,expected.slice(Math.max(0,at-45),at+90),actual.slice(Math.max(0,at-45),at+90));
      }
      continue;
    }
    const undoBase=sourceProjection(changed,restored,{fragment});
    const reverse=structuredClone(restored);
    if(kind==='table')reverse.content[index].content=doc.content[index].content;
    else reverse.content[index]=doc.content[index];
    const inverse=undoBase&&richSourceChanges(undoBase,reverse,{editProse:true});
    outcomes[kind]=inverse && patch(changed,inverse)===source?'exact':'inverse_differs';
  }
  return {editor:fragment?'fragment_unchanged_exact':'unchanged_exact',cropped:cropsOutputPage(source),
    edits:outcomes,targets:checkOwners(source,fragment,row.entry)};
}

if(!isMainThread){
  parentPort.on('message',row=>{
    try {parentPort.postMessage(check(row));}
    catch(error){parentPort.postMessage({editor:'exception',error:error.name});}
  });
}else{
  const [input,output]=process.argv.slice(2);
  if(!input||!output)throw new Error('usage: node check_editor_entries.mjs entries.jsonl.gz report.jsonl');
  const out=createWriteStream(output);
  let worker;
  for await(const line of createInterface({input:createReadStream(input).pipe(createGunzip())})){
    const row=JSON.parse(line);
    if(process.env.LINEAE_CORPUS_DIAG&&process.env.LINEAE_CORPUS_DIAG!==row.id)continue;
    worker??=new Worker(new URL(import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:400}});
    const result=await new Promise(resolve=>{
      const finish=result=>{clearTimeout(timer);worker?.off('message',message);worker?.off('error',error);resolve(result);};
      const message=result=>finish(result);
      const error=reason=>{finish({editor:'worker_error',error:reason.name});worker=null;};
      const timer=setTimeout(()=>{finish({editor:'timeout'});void worker.terminate();worker=null;},30000);
      worker.once('message',message);worker.once('error',error);worker.postMessage(row);
    });
    const hash=row.source==null?null:createHash('sha256').update(Buffer.from(row.source,'base64')).digest('hex');
    out.write(JSON.stringify({id:row.id,source_sha256:hash,...result})+'\n');
  }
  await worker?.terminate();out.end();
}
