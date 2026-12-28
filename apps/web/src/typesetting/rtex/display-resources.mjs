import {nativeFontFace} from './font-collection.mjs';
import {FontStore,inexactReason} from './upstream/webview/render.ts';
import {fontKey} from './upstream/src/fontKey.ts';
import {parseMapFile,parseEncFile,type1Outlines} from './upstream/src/type1.ts';

// Own outline and bitmap resources for one native document. A result arriving
// after disposal must never populate the next document's stores.
export function displayResources({getRaster,getFont,getTypeOneFont}){
  const fonts=new FontStore(),loaded=new Map();
  const imageResources=new Map(),imageLoads=new Map();
  const images={get:file=>imageResources.get(file)};
  let closed=false;
  async function prepare(dl,current) {
    for(const info of Object.values(dl.images_info??{})){
      if(closed||!current())return;
      if(info.cached_picture||info.page>1||info.pages>1)throw new Error('Native image requires PDF rendering');
      if(!imageLoads.has(info.file)){
        const resource=getRaster?.(info.file);
        if(!resource)throw new Error('Native image is not a raster asset in the current snapshot');
        imageLoads.set(info.file,createImageBitmap(resource instanceof Blob?resource:new Blob([resource.data],{type:resource.mime})).then(image=>{
          if(!closed)imageResources.set(info.file,{kind:'bitmap',image});
          else image.close();
        }));
      }
      await imageLoads.get(info.file);
    }
    if(closed||!current())return;
    const checkItems=items=>{
      for(const item of items){
        if(!['g','r','c','m','M','i'].includes(item[0]))throw new Error('Unsupported native drawing operation: '+item[0]);
        if(item[0]==='i'&&!Object.hasOwn(dl.images_info??{},item[1]))
          throw new Error('Native image requires a matching raster resource');
      }
    };
    checkItems(dl.other??[]);
    for(const line of dl.lines??[]){
      checkItems(line.items);
    }
    for(const desc of Object.values(dl.fonts??{})) {
      if(closed||!current())return;
      if(desc.squeeze&&desc.squeeze!==1000)throw new Error('Unsupported native font squeeze');
      const key=fontKey(desc);
      if(!loaded.has(key))loaded.set(key,(async()=>{
        if(!desc.filename&&desc.name){
          const {bytes,mapEntry,encoding}=await getTypeOneFont(key);
          if(closed)return;
          const entry=parseMapFile(mapEntry).get(desc.name),enc=encoding&&parseEncFile(encoding);
          if(!entry||encoding&&!enc.length)throw new Error('Invalid Type 1 font encoding');
          const {upem,glyphs}=type1Outlines(new Uint8Array(bytes),enc||undefined);
          if(!Number.isFinite(upem)||upem<=0||!Object.keys(glyphs).length)throw new Error('No usable Type 1 font outlines');
          fonts.add(key,{kind:'type1',upem,glyphs,slant:entry.slant,extend:entry.extend});
        }else {
          if(!/\.(?:otf|ttf|otc|ttc)$/i.test(desc.filename??''))throw new Error('Unsupported native font format');
          const bytes=await getFont(key);
          if(closed)return;
          fonts.add(key,{kind:'sfnt',data:nativeFontFace(new Uint8Array(bytes),desc.subfont)});
        }
      })());
      await loaded.get(key);
    }
    if(closed||!current())return;
    const reason=inexactReason(dl,fonts,images);
    if(reason)throw new Error('Inexact native display list: '+reason);
  }
  function close(){
    closed=true;
    for(const resource of imageResources.values())resource.image.close();
    imageResources.clear();imageLoads.clear();loaded.clear();
  }
  return {fonts,images,prepare,close};
}
