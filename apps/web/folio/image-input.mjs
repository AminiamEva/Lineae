import {addImage,imageReference} from './files.mjs';

const raster=/\.(png|jpe?g|webp|gif|avif)$/i;
const suffix={'image/png':'png','image/jpeg':'jpg','image/jpg':'jpg','image/pjpeg':'jpg',
  'image/webp':'webp','image/gif':'gif','image/avif':'avif'};
export const imageAccept=Object.keys(suffix).join(',');
export function imageFile(file){
  return file.type.startsWith('image/')||raster.test(file.name);
}
export function clipboardPictures(transfer){
  const files=Array.from(transfer.items??[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter(Boolean);
  return (files.length?files:Array.from(transfer.files??[])).filter(imageFile);
}

// graphicx has no default WebP, AVIF or GIF driver. Generate a PNG only
// when the decoder positively identifies one static frame. A browser with
// no frame metadata must not silently discard animation.
async function staticPNG(file,t){
  if(!globalThis.ImageDecoder||!await ImageDecoder.isTypeSupported(file.type))
    throw Error(t('Choose a PNG or JPEG on this device.','此设备请使用 PNG 或 JPEG 图片。'));
  const decoder=new ImageDecoder({data:await file.arrayBuffer(),type:file.type,preferAnimation:true});
  try{
    await decoder.tracks.ready;
    const track=decoder.tracks.selectedTrack;
    if(!track||track.animated||track.frameCount!==1)
      throw Error(t('Choose a still image instead of an animation.','请使用静态图片，不能插入动画。'));
    const {image}=await decoder.decode({frameIndex:0});
    const canvas=document.createElement('canvas');
    try{
      canvas.width=image.displayWidth;canvas.height=image.displayHeight;
      canvas.getContext('2d').drawImage(image,0,0);
    }finally{image.close();}
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error(t('Could not prepare this image.','无法处理这张图片。'));
    return new File([blob],file.name.replace(raster,'.png'),{type:'image/png'});
  }finally{decoder.close();}
}

async function prepare(file,t){
  const extension=file.name.match(raster)?.[1]?.toLowerCase()??suffix[file.type];
  if(!extension)throw Error(t('Choose a PNG, JPEG, or a static WebP, GIF or AVIF.','请选择 PNG、JPEG 或静态 WebP、GIF、AVIF 图片。'));
  const type=extension==='jpg'?'image/jpeg':'image/'+extension;
  const stem=file.name.replace(raster,'').replace(/[^\p{L}\p{M}\p{N}_.-]+/gu,'-').replace(/^[.-]+|[.-]+$/g,'')||'image';
  const name=stem+'.'+extension;
  const original=file.name===name&&file.type===type?file:new File([file],name,{type});
  if(!['image/png','image/jpeg'].includes(type))return {original,file:await staticPNG(original,t)};
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer());
  const signature=type==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255];
  if(!signature.every((b,i)=>header[i]===b))throw Error(t('Invalid PNG or JPEG file.','无效的 PNG 或 JPEG 图片。'));
  return {file:original};
}

// Validate the whole batch before the first persistent write. Keep the old
// asset map and source untouched until a single manuscript edit is ready.
export async function stagePictures(project,source,files,{current,t,persist,written,native}){
  const prepared=[];
  const limit=native?16*1024*1024:Infinity;
  const tooLarge=()=>Error(t('Each image must fit within 16 MB.','单张图片不能超过 16 MB。'));
  for(const file of files){
    if(file.size>limit)throw tooLarge();
    const item=await prepare(file,t);
    if(!current())return;
    if(item.file.size>limit)throw tooLarge();
    prepared.push(item);
  }
  // Attached standalone snapshots select just the dependencies. A full
  // project stages every asset; check its native budget before writing.
  if(native&&!project.attachedSnapshot){
    const resources=prepared.flatMap(item=>item.original?[item.file,item.original]:[item.file]);
    const main=project.entry?.mainFile??project.path;
    for(const [name,file] of project.assets)if(name!==main)resources.push(file);
    const sourceBytes=new Blob([source,project.entry?.source??'']).size;
    if(resources.length+(project.entry?2:1)>512||
       resources.reduce((size,file)=>size+file.size,sourceBytes)>64*1024*1024)
      throw Error(t('The project would exceed the 64 MB or 512 file limit.','工程将超过 64 MB 或 512 个文件的限制。'));
  }
  const staged={assets:new Map(project.assets),added:new Set(project.added),imageOriginals:new Map(project.imageOriginals)};
  const paths=[];
  if(!persist){
    const local={...project,...staged};
    for(const item of prepared)paths.push(addImage(local,item.file,source,item.original));
  }else{
    const save=async file=>{
      const path=await persist(file);
      if(!path)throw Error(t('Could not save the picture.','图片保存失败。'));
      written.push(path);
      if(!current())return;
      if(staged.assets.has(path))throw Error(t('Picture name already in use.','图片文件名已被占用。'));
      staged.assets.set(path,file);
      return path;
    };
    for(const {original,file} of prepared){
      if(original&&!await save(original))return;
      const path=await save(file);
      if(!path)return;
      paths.push(imageReference(project,path));
    }
  }
  return {paths,staged};
}
