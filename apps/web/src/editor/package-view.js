import {createFormulaField,installMathFieldStyle} from './math-field-style.js';
import {onAssetsChanged,projectAssets} from './project-assets.js';
import {pdfjs} from '../typesetting/rtex/pdf.mjs';
import {texLengthToPx} from '../../latex/images.mjs';

function span(text='',part){
  const item=document.createElement('span');
  item.textContent=text;
  if(part)item.className='package-'+part;
  return item;
}

// Keep the unscaled type in normal font units. Reserve the actual transformed
// bounds for pagination and hit testing, including after a font or zoom change.
function transform(parent,view){
  const target=span(view.text,'transform'),bounds=span('','bounds');
  bounds.append(target);
  parent.append(bounds);
  const resize=()=>{
    const w=target.offsetWidth,h=target.offsetHeight;
    if(!w||!h)return;
    const angle=(view.angle??0)*Math.PI/180;
    const scale=view.width?Math.min(view.limit?1:Infinity,view.width/w):1;
    const cos=Math.abs(Math.cos(angle))*scale,sin=Math.abs(Math.sin(angle))*scale;
    bounds.style.width=(w*cos+h*sin)+'px';
    bounds.style.height=(h*cos+w*sin)+'px';
    target.style.transform='translate(-50%,-50%) rotate('+(-view.angle||0)+'deg) scale('+scale+')';
  };
  const observer=new ResizeObserver(resize);
  observer.observe(target);
  return ()=>observer.disconnect();
}

function equation(latex,editor){
  const field=createFormulaField(editor);
  field.readOnly=true;
  field.inert=true;
  field.tabIndex=-1;
  field.value=latex;
  field.addEventListener('mount',()=>installMathFieldStyle(field,{matchLineHeight:true}));
  return field;
}

function figure(dom,view){
  if(view.kind==='figure'){
    dom.parentElement.dataset.floatEnvironment='figure';
    dom.parentElement.dataset.placement=view.placement;
  }
  dom.append(span(view.text,'object'));
  if(view.subcaption){
    const box=span('','subfigure');
    box.append(dom.firstChild,span('(a) '+view.subcaption,'subcaption'));
    dom.append(box);
  }
  dom.append(span(view.caption,'caption'));
  if(view.kind==='wrap'){
    dom=dom.parentElement;
    dom.style.width=view.width+'px';
    dom.style.cssFloat=view.side==='r'?'right':'left';
    dom.style[view.side==='r'?'marginLeft':'marginRight']='1em';
  }
}

function molecule(dom,parts){
  for(const part of parts){
    const bond=['-','=','~'].indexOf(part);
    if(bond!==-1){
      const line=span('','bond');
      for(let i=0;i<=bond;i++)line.append(document.createElement('i'));
      dom.append(line);
    }else{
      const atom=span(part.replace(/\d+$/,''));
      const count=part.match(/\d+$/)?.[0];
      if(count){
        const sub=document.createElement('sub');
        sub.textContent=count;
        atom.append(sub);
      }
      dom.append(atom);
    }
  }
}

function render(dom,view,editor){
  switch(view.kind){
    case 'rotate':case 'scale':return transform(dom,view);
    case 'font':dom.style.fontFamily='"'+view.font+'"';dom.textContent=view.text;break;
    case 'geometry':{
      const shifted=span(view.text,'shifted');
      shifted.style.marginLeft='calc('+view.left+'px - var(--page-margin-left, 0px))';
      dom.append(shifted);
      break;
    }
    case 'frame':dom.append(span(view.title,'title'),span(view.text));break;
    case 'cell':{
      const box=span('','cell');
      box.style.textAlign=view.align;
      box.append(...view.rows.map(row=>span(row)));
      dom.append(box);
      break;
    }
    case 'table':{
      const grid=span('','grid');
      grid.style.width=view.width+'px';
      grid.style.gridTemplateColumns='repeat('+view.rows[0].length+',minmax(0,1fr))';
      grid.append(...view.rows.flat().map(cell=>span(cell)));
      dom.append(grid);
      break;
    }
    case 'pair':case 'equation':{
      const math=span('',view.framed?'boxed':'math');
      math.append(equation(view.latex,editor));
      dom.append(math);
      if(view.numbered)dom.append(span('','number'));
      break;
    }
    case 'figure':case 'wrap':figure(dom,view);break;
    case 'node':dom.append(span(view.text,view.circle?'circle':'boxed'));break;
    case 'molecule':molecule(dom,view.parts);break;
    case 'diagram':
      for(const item of view.nodes){
        dom.append(equation(item.value,editor));
        if(!item.direction)continue;
        const arrow=span('⟶','arrow');
        if(item.label){
          const label=span('','arrow-label');
          label.append(equation(item.label,editor));
          arrow.append(label);
        }
        dom.append(arrow);
      }
      break;
  }
}

async function pdfPage(file,number){
  if(!file||file.size>64*1024*1024)return;
  const {api,base}=await pdfjs();
  const task=api.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
    enableXfa:false,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href});
  try{
    const pdf=await task.promise;
    if(number>pdf.numPages)return;
    const page=await pdf.getPage(number);
    const viewport=page.getViewport({scale:96/72});
    const ratio=Math.min(2,4096/Math.max(viewport.width,viewport.height));
    if(!Number.isFinite(ratio)||ratio<=0)return;
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width*ratio);
    canvas.height=Math.ceil(viewport.height*ratio);
    canvas.style.width=viewport.width+'px';
    await page.render({canvasContext:canvas.getContext('2d'),viewport:page.getViewport({scale:96/72*ratio}),annotationMode:0}).promise;
    return canvas;
  }finally{await task.destroy();}
}

// Resolve only project-owned attachments. A prepared Inkscape overlay is
// interpreted only when it consists of a single literal image and text.
async function illustration(view,read){
  if(view.kind==='pdfpages')return pdfPage(read(view.path),view.page);
  const path=view.path.replace(/\.svg$/i,'');
  const prefix=path.slice(0,path.lastIndexOf('/')+1);
  const exportName=prefix+'svg-inkscape/'+path.slice(prefix.length)+'_svg-tex.pdf';
  const overlay=read(exportName+'_tex');
  if(overlay){
    if(overlay.size>65536)return;
    const call=/^\s*\\includegraphics\[width=([^\]]+)\]\{([^{}]+)\}([^\\{}%$&#_^~]*)$/.exec(await overlay.text());
    if(!call||call[2]!==exportName)return;
    const width=texLengthToPx(call[1]);
    if(!(width>0&&width<=4096))return;
    const page=await pdfPage(read(exportName),1);
    if(!page)return;
    page.style.width=width+'px';
    const group=span();
    group.append(page,call[3].trim());
    return group;
  }
  const file=read(view.path);
  if(!file||file.size>8*1024*1024)return;
  const image=new Image();
  const url=URL.createObjectURL(file.slice(0,file.size,'image/svg+xml'));
  try{
    image.src=url;
    await image.decode();
    return image;
  }finally{URL.revokeObjectURL(url);}
}

export function packageNodeView({node,editor},project){
  const view=node.attrs.packagePreview;
  if(!view)return null;
  const dom=document.createElement('div');
  dom.dataset.raw='';
  dom.dataset.rawSource=JSON.stringify(node.attrs.source);
  dom.contentEditable='false';
  dom.setAttribute('aria-readonly','true');
  const surface=span('','surface');
  dom.setAttribute('aria-label',node.attrs.source);
  dom.append(surface);
  if(view.kind!=='svg'&&view.kind!=='pdfpages'){
    dom.dataset.packagePreview=view.kind;
    return {dom,destroy:render(surface,view,editor)};
  }
  let revision=0;
  const refresh=async()=>{
    const request=++revision;
    const model=project();
    const assets=model?null:new Map(projectAssets());
    const read=path=>{
      if(!model)return assets.get(path);
      const file=model.files.get(path);
      if(!file||file.missing)return;
      if(file.bytes instanceof Uint8Array)return new Blob([file.bytes]);
      if(typeof file.text==='string')return new Blob([file.text]);
    };
    let result;
    try{result=await illustration(view,read);}catch{/* Preserve the source on decode failure. */}
    if(request!==revision)return;
    if(result){
      dom.dataset.packagePreview=view.kind;
      surface.replaceChildren(result);
    }else{
      delete dom.dataset.packagePreview;
      surface.textContent=node.attrs.source;
    }
  };
  surface.textContent=node.attrs.source;
  const unsubscribe=onAssetsChanged(refresh);
  refresh();
  return {dom,destroy(){revision++;unsubscribe();}};
}
