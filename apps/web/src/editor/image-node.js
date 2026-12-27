import {localizedLabel,localizedPlaceholder} from '../ui/localized-control.mjs';
import { Node, mergeAttributes } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { t } from '../ui/i18n.mjs';
import { cellTikzPrefix, fitCellTikz, relativeImageWidth, tikzLooksCircuit, imageBoxGeometry, texLengthToPx, wrapPlacement, wrapParameters, isCaptionOnlyFigure, serializeImage } from '../../latex/images.mjs';
import { rememberAsset, resolveGraphicsAsset, resolveImageAsset, onAssetsChanged, persistProjectAsset } from './project-assets.js';
import { renderTikz, getTikzPreamble, openTikzStudio, tikzStagingFromPreamble } from '../ui/tikz-studio.js';
import { TikzEditor } from '../tikz/controllers/tikzEditor.js';
import { applyCaptionConfiguration, applySideCaptionLayout, captionMetrics, currentCaptionConfiguration, focusCaptionSource, renderCaptionPreview, calibrateXeCaptionMath } from './caption-preview.js';
import { sidecapConfiguration, sidecapLayout } from '../../latex/sidecap.mjs';
import { floatrowConfiguration, floatrowSidecapLayout, floatrowSeparator } from '../../latex/floatrow.mjs';
import { layoutScale, lineBoxAscent } from '../typesetting/layout-geometry.js';
import { inkMetrics } from '../typesetting/paragraph-layout.js';
import { isUnicodeLatex } from '../../latex/packages.mjs';
import { documentNumbers } from '../../latex/document-numbering.mjs';
import { subfigureConfiguration, subfigureCaptionConfig } from '../../latex/subfigure-model.mjs';

const rasterTypes = new Set(['image/png','image/jpeg','image/jpg','image/pjpeg','image/webp','image/gif','image/avif']);
let suppressImageClickUntil = 0;

function syncCaptionEmpty(caption,value){
  caption.dataset.captionEmpty=String(!String(value??'').trim());
}

function applyCaptionStyle(caption,captionLabel,captionText){
  if(!caption.getClientRects().length)return;
  const numbered=caption.dataset.captionNumbered==='true';
  const labelWidth=numbered?captionLabel.getBoundingClientRect().width:0;
  const gap=numbered?((Number.parseFloat(getComputedStyle(captionLabel).marginRight)||0)+
    (Number.parseFloat(getComputedStyle(caption).columnGap)||0)):0;
  const {lines,width}=captionMetrics(captionText);
  const single=caption.dataset.captionSinglelinecheck!=='false' &&
    (!captionText.textContent||(lines<=1&&labelWidth+gap+width<=caption.clientWidth+0.5));
  const next=single?'single':'multi';
  if(caption.dataset.captionStyle!==next)caption.dataset.captionStyle=next;
  // TeX format=hang indents continuation lines by the label box; plain and
  // newline separators never receive this indentation.
  if(caption.dataset.captionFormat==='hang'&&!single&&caption.dataset.captionLabelsep!=='newline'){
    const hang=labelWidth+gap;
    caption.style.paddingLeft=hang+'px';
    caption.style.textIndent=(-hang)+'px';
  }else{
    caption.style.removeProperty('padding-left');
    caption.style.removeProperty('text-indent');
  }
}

export function chooseImageFile(callback, {multiple=false}={}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = multiple;
  input.hidden = true;
  input.accept = [...rasterTypes].join(',');
  return new Promise((resolve,reject)=>{
    const close=()=>{input.remove();resolve();};
    input.addEventListener('cancel',close,{once:true});
    input.addEventListener('change',async()=>{
      const file=input.files[0];
      try{
        if(file&&multiple)await callback([...input.files]);
        else if(file&&(rasterTypes.has(file.type)||/\.(png|jpe?g|webp|gif|avif)$/i.test(file.name)))await callback(file);
        close();
      }catch(error){input.remove();reject(error);}
    },{once:true});
    document.body.append(input);
    input.click();
  });
}

function remember(path, file) {
  rememberAsset(path,file);
}

export function editTikzVisual(editor, position, commit) {
  const node = editor.state.doc.nodeAt(position);
  const source = node?.attrs?.tikzSource;
  if (!source) return false;
  const apply = code => {
    if (typeof code !== 'string' || !code.trim()) return false;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.attrs.tikzSource == null) return false;
    if(commit&&current!==node)return false;
    const tr=closeHistory(editor.state.tr).setNodeMarkup(position,undefined,{...current.attrs,tikzSource:code});
    if(commit)return commit(tr);
    editor.view.dispatch(tr);
    return true;
  };
  const circuit = node.attrs.tikzEditor === 'circuit' || (!node.attrs.tikzEditor && tikzLooksCircuit(source));
  if (circuit) {
    const width = editor.view.dom.clientWidth || 600;
    const tikz = new TikzEditor({ getTextwidthCm: () => width * 2.54 / 96 });
    tikz.open(code => { if (code) apply(code); }, source);
  } else {
    const fitted=source.startsWith(cellTikzPrefix)&&source.endsWith('}');
    openTikzStudio({
      initialBody: fitted?source.slice(cellTikzPrefix.length,-1):source,
      initialLibraries: tikzStagingFromPreamble(getTikzPreamble()),
      onInsert: ({body})=>apply(fitted?fitCellTikz(body):body)?undefined:{error:t('未能写回图形，请保留当前修改并核对源码。','The drawing could not be saved. Your edits are still available here.')},
    });
  }
  return true;
}

export function availableImagePath(file,previousPath,isOccupied=resolveImageAsset,directory=''){
  const prefix=directory?directory.replace(/\/+$/,'')+'/':'';
  const join=name=>prefix+name;
  let name=file.name;
  if (join(name) === previousPath || join(name.replace(/\.[^.]+$/,'')) === previousPath || isOccupied(join(name))) {
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0,dot) : name;
    const extension = dot > 0 ? name.slice(dot) : '';
    let version = 2;
    do { name = stem + '-' + version++ + extension; }
    while (join(name) === previousPath || isOccupied(join(name)));
  }
  return join(name);
}
async function registerImage(file, previousPath, fallbackName) {
  const persisted=await persistProjectAsset(file,previousPath);
  if(persisted)return persisted;
  const path=fallbackName??availableImagePath(file,previousPath);
  remember(path,file);
  return path;
}

// Resolve a new raster before inserting it, so its first visible layout and
// exported TeX use the same page-fitting size. Authored/replacement images keep
// their existing dimensions; small images retain their natural size.
export async function fittedImageAttributes(editor,file,{columns=1,position}={}) {
  const url=URL.createObjectURL(file),image=new Image();
  try{
    image.src=url;
    await image.decode();
    const page=editor.view.dom.closest('.document-page');
    if(!page||!image.naturalWidth||!image.naturalHeight)return {};
    const probe=document.createElement('div');
    probe.className='document-image';
    probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none;'+
      'height:calc(var(--page-height,11in) - var(--page-margin-top,44.027mm) - var(--page-margin-bottom,42.070mm));';
    page.append(probe);
    const style=getComputedStyle(probe);
    const lineHeight=parseFloat(getComputedStyle(editor.view.dom).lineHeight)||0;
    const height=parseFloat(style.height)-(parseFloat(style.marginTop)||0)-(parseFloat(style.marginBottom)||0)-lineHeight;
    probe.remove();
    // Match the grouping command's allowance for space between subfigures.
    const width=editor.view.dom.clientWidth*(columns>1?Math.min(.48,.94/columns):1);
    if(!(width>0&&height>0))return {};
    let scale=Math.min(1,width/image.naturalWidth,height/image.naturalHeight);
    if(position!=null && page.dataset.pagination==='pages'){
      const used=heightBeforeImage(editor,page,position);
      // A display stays with its preceding block. Allow a line plus its two skips.
      const remaining=height-used-2*lineHeight;
      // A small sliver at the foot of a sheet shouldn't turn a photo into a thumbnail.
      if(remaining>=image.naturalHeight*scale/2)scale=Math.min(scale,remaining/image.naturalHeight);
    }
    return scale<1?{width:(Math.floor(image.naturalWidth*scale*2.54/96*10000)/10000)+'cm'}:{};
  }catch{
    // Keep the asset and let the node's existing decode-error UI handle it.
    return {};
  }finally{URL.revokeObjectURL(url);}
}

function heightBeforeImage(editor,page,position){
  const {view}=editor,$pos=view.state.doc.resolve(position);
  const caret=view.coordsAtPos(position);
  const sheet=[...page.querySelectorAll('.document-sheet')].find(element=>{
    const rect=element.getBoundingClientRect();
    return caret.top>=rect.top && caret.top<rect.bottom;
  });
  if(!sheet)return 0;
  // An empty paragraph is replaced. Otherwise the current line remains above the image.
  const line=$pos.parent.isTextblock && !$pos.parent.content.size ? caret.top : caret.bottom;
  const origin=sheet.getBoundingClientRect().top;
  return Math.max(0,Math.ceil((line-origin)/layoutScale(page)-parseFloat(getComputedStyle(page).paddingTop)));
}

function insertImages(editor,range,content){
  editor.chain().focus().command(({tr})=>Boolean(closeHistory(tr)))
    .insertContentAt(range,content).command(({tr})=>{
      tr.setMeta('lineae-insert-image',true);
      // A split paragraph already has a text cursor in its right half. At a
      // block boundary Tiptap instead selects the last image for replacement.
      const {node,$to}=tr.selection;
      if(node?.type.name!=='documentImage'||node.attrs.path!==content.at(-1).attrs.path)return true;
      const paragraph=editor.schema.nodes.paragraph;
      if($to.nodeAfter?.type!==paragraph){
        if(!$to.parent.canReplaceWith($to.index(),$to.index(),paragraph))return false;
        tr.insert($to.pos,paragraph.create());
      }
      tr.setSelection(TextSelection.create(tr.doc,$to.pos+1));
      return true;
    }).run();
  // A keystroke immediately after the picker closes must undo independently.
  editor.view.dispatch(closeHistory(editor.state.tr));
}

export function installImageDrop(editor, paper) {
  paper.addEventListener('paste',async event=>{
    if (event.composedPath().some(node=>node?.tagName==='MATH-FIELD')) return;
    const data=event.clipboardData;
    // Preserve the richer Lineae HTML when a document image is copied with text.
    if (data?.getData('text/html').includes('data-document-image=')) return;
    const files=Array.from(data?.items??[])
      .filter(item=>item.kind==='file' && rasterTypes.has(item.type))
      .map(item=>item.getAsFile()).filter(Boolean);
    if (!files.length) return;
    event.preventDefault(); event.stopPropagation();
    const documentBefore=editor.state.doc;
    const range={from:editor.state.selection.from,to:editor.state.selection.to};
    const sizes=await Promise.all(files.map((file,index)=>
      fittedImageAttributes(editor,file,{position:index===0?range.from:undefined})));
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
    const content=[];
    for(const [index,file] of files.entries()){
      const named=new File([file],'clipboard-'+crypto.randomUUID()+'.'+extensions[file.type],{type:file.type});
      content.push({type:'documentImage',attrs:{path:await registerImage(named),...sizes[index]}});
    }
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    insertImages(editor,range,content);
  },true);
  paper.addEventListener('dragover',event=>{
    if(Array.from(event.dataTransfer?.items??[]).some(item=>item.kind==='file'&&rasterTypes.has(item.type)))event.preventDefault();
  },true);
  paper.addEventListener('drop',async event=>{
    const files=Array.from(event.dataTransfer?.files??[]).filter(file=>rasterTypes.has(file.type)&&/^[\p{L}\p{N}_. -]+$/u.test(file.name));
    if(!files.length)return;
    event.preventDefault();event.stopPropagation();
    const position=editor.view.posAtCoords({left:event.clientX,top:event.clientY})?.pos ?? editor.state.selection.from;
    const documentBefore=editor.state.doc;
    const sizes=await Promise.all(files.map((file,index)=>
      fittedImageAttributes(editor,file,{position:index===0?position:undefined})));
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    const content=[];
    for(const [index,file] of files.entries())content.push({type:'documentImage',attrs:{path:await registerImage(file),...sizes[index]}});
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    insertImages(editor,position,content);
  },true);
}

export function insertLocalImage(editor) {
  const documentBefore = editor.state.doc;
  const range = { from:editor.state.selection.from, to:editor.state.selection.to };
  chooseImageFile(async file => {
    if (editor.state.doc !== documentBefore) return;
    if (!/^[\p{L}\p{N}_. -]+$/u.test(file.name)) return;
    const size=await fittedImageAttributes(editor,file,{position:range.from});
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    const path = await registerImage(file);
    if(editor.isDestroyed||editor.state.doc!==documentBefore)return;
    insertImages(editor,range,[{type:'documentImage',attrs:{path,...size}}]);
  });
}

export function replaceLocalImage(editor, position) {
  const node = editor.state.doc.nodeAt(position);
  if (node?.type.name !== 'documentImage') return;
  chooseImageFile(async file => {
    if (!/^[\p{L}\p{N}_. -]+$/u.test(file.name) || editor.state.doc.nodeAt(position) !== node) return;
    const path = await registerImage(file,node.attrs.path);
    if(editor.state.doc.nodeAt(position)!==node)return;
    editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(position,undefined,{...node.attrs,path}));
  });
}

export function startImageCrop(editor, position) {
  if (editor.state.doc.nodeAt(position)?.attrs?.tikzSource) return false;
  const dom = editor.view.nodeDOM(position);
  if (!dom?.dispatchEvent) return false;
  const event = new CustomEvent('lineae-image-crop', { bubbles:false, cancelable:true });
  dom.dispatchEvent(event);
  return !event.defaultPrevented;
}

export function insertSubfigures(editor) {
  const sub = index => ({
    type:'documentImage',
    attrs:{figure:false,centered:false,width:'0.48\\textwidth',captionEnabled:true,caption:''},
  });
  editor.chain().focus().insertContent({type:'subfigures',content:[sub(0),sub(1)]}).run();
}

export function insertSubfigureImage(editor) {
  const selection=editor.state.selection;
  let position=null;
  if(selection.node?.type?.name==='subfigures')position=selection.from;
  else if(selection.node?.type?.name==='documentImage'){
    const $pos=editor.state.doc.resolve(selection.from);
    for(let depth=$pos.depth;depth>0;depth-=1)if($pos.node(depth).type.name==='subfigures'){position=$pos.before(depth);break;}
  }
  if(position===null)return false;
  const node=editor.state.doc.nodeAt(position);
  if(node?.type.name!=='subfigures')return false;
  chooseImageFile(async file=>{
    if(!/^[\p{L}\p{N}_. -]+$/u.test(file.name)||editor.state.doc.nodeAt(position)!==node)return;
    const path=await registerImage(file);
    if(editor.state.doc.nodeAt(position)!==node)return;
    const child=editor.schema.nodes.documentImage.create({figure:false,centered:true,align:'center',wrap:false,width:'0.48\\textwidth',pos:'c',captionEnabled:false,caption:null,path});
    const next=node.type.create(node.attrs,[...node.content.content,child]);
    editor.view.dispatch(closeHistory(editor.state.tr).replaceWith(position,position+node.nodeSize,next));
  });
  return true;
}

export const Subfigures = Node.create({
  name:'subfigures', group:'block', content:'documentImage+', defining:true,
  addAttributes:()=>({
    placement:{default:null},fixed:{default:false},
    caption:{default:null},captionEnabled:{default:false},captionNumbered:{default:true},
    captionShort:{default:null},captionCommand:{default:null},
    label:{default:null},spacing:{default:'\\quad'},
    separators:{default:null,rendered:false},prefix:{default:null,rendered:false},captionLead:{default:null,rendered:false},
    floatRow:{default:false},subfloatRow:{default:false},floatRowIndependent:{default:false},
    floatRowEnvironment:{default:null},floatRowColumns:{default:null},
    floatRowSeparator:{default:null},floatRowStyle:{default:null},
    floatRowCapposition:{default:null},floatStarred:{default:false},
    floatRowCaptionLead:{default:null},
    floatRowPrefix:{default:null},floatRowSuffix:{default:null},
    floatRowOpen:{default:null},floatRowClose:{default:null},
    floatRowSource:{default:null},floatRowOriginal:{default:null},
  }),
  parseHTML(){return [{tag:'div[data-subfigures]'}];},
  renderHTML({HTMLAttributes}){return ['div',mergeAttributes(HTMLAttributes,{'data-subfigures':'true'}),0];},
  addNodeView:()=>subfiguresView,
});

function subfiguresView({node,editor,getPos}){
      const dom=document.createElement('div');
      dom.className='document-subfigures';
      dom.dataset.subfigures='true';
      const row=document.createElement('div');
      row.className='subfigures-row';
      const caption=document.createElement('figcaption');
      caption.className='document-subfigures-caption';
      caption.contentEditable='false';
      const captionLabel=document.createElement('span');
      captionLabel.className='document-caption-label';
      captionLabel.setAttribute('aria-hidden','true');
      const captionText=document.createElement('span');
      captionText.className='document-caption-text';
      captionText.contentEditable='true';
      captionText.spellcheck=false;
      localizedPlaceholder(captionText,'题注','Caption');
      caption.append(captionLabel,captionText);
      const groupHandle=document.createElement('button');
      groupHandle.type='button';
      groupHandle.className='subfigures-select-handle';
      groupHandle.textContent='⠿';
      groupHandle.setAttribute('aria-label',t('选择整体','Select group'));
      groupHandle.title=t('选择整体','Select group');
      groupHandle.addEventListener('mousedown',event=>{
        event.preventDefault();event.stopPropagation();
        const position=getPos();
        if(typeof position==='number')editor.commands.setNodeSelection(position);
      });
      dom.append(row,caption,groupHandle);
      const updateCaption=text=>{
        const position=getPos();
        if(typeof position!=='number')return;
        editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(position,undefined,{...node.attrs,caption:text,captionEnabled:true}));
      };
      const measureCaption=()=>applyCaptionStyle(caption,captionLabel,captionText);
      captionText.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();captionText.blur();}});
      captionText.addEventListener('focus',()=>{
        focusCaptionSource(captionText,node.attrs.caption??'');
        syncCaptionEmpty(caption,captionText.textContent);
      });
      captionText.addEventListener('blur',()=>{
        const text=captionText.textContent.trim();
        syncCaptionEmpty(caption,text);
        if(text!==(node.attrs.caption??''))updateCaption(text);
        else renderCaptionPreview(captionText,node.attrs.caption??'');
      });
      captionText.addEventListener('input',()=>{syncCaptionEmpty(caption,captionText.textContent);measureCaption();});
      captionText.addEventListener('click',()=>captionText.focus());
      const refresh=()=>{
        const enabled=node.attrs.captionEnabled ?? (node.attrs.caption!==null);
        const captionWasHidden=caption.hidden;
        caption.hidden=!enabled;
        if(captionWasHidden&&!caption.hidden)queueMicrotask(()=>{
          if(document.activeElement===captionText)captionText.blur();
        });
        dom.dataset.captionNumbered=String(Boolean(enabled&&node.attrs.captionNumbered!==false));
        caption.dataset.captionNumbered=dom.dataset.captionNumbered;
        const page=editor.view.dom.closest('.document-page');
        const zh=page?.dataset.captionLanguage==='zh';
        caption.dataset.captionName=page?.dataset.figureName||(zh?t('图','Figure'):'Figure');
        captionLabel.dataset.captionName=caption.dataset.captionName;
        captionText.setAttribute('data-placeholder',zh?t('题注','Caption'):'Caption');
        syncCaptionEmpty(caption,document.activeElement===captionText?captionText.textContent:node.attrs.caption??'');
        applyCaptionConfiguration(caption,currentCaptionConfiguration(),{kind:'figure'});
        if(document.activeElement!==captionText)renderCaptionPreview(captionText,node.attrs.caption??'');
        const spacing=node.attrs.spacing??'\\quad';
        dom.dataset.placement=node.attrs.placement??'';
        row.dataset.spacing=/hfill/.test(spacing)?'hfill':/qquad/.test(spacing)?'qquad':/quad/.test(spacing)?'quad':'other';
        dom.dataset.floatRow=String(Boolean(node.attrs.floatRow));
        dom.dataset.subfloatRow=String(Boolean(node.attrs.subfloatRow));
        dom.dataset.floatRowIndependent=String(Boolean(node.attrs.floatRowIndependent));
        dom.dataset.floatStarred=String(Boolean(node.attrs.floatStarred));
        if(node.attrs.floatRowEnvironment)dom.dataset.floatRowEnvironment=node.attrs.floatRowEnvironment;
        else delete dom.dataset.floatRowEnvironment;
        if(node.attrs.floatRowColumns!=null)dom.dataset.floatRowColumns=String(node.attrs.floatRowColumns);
        else delete dom.dataset.floatRowColumns;
        const gap=node.attrs.floatRowSeparator==='qquad'?'2em':
          node.attrs.floatRowSeparator==='quad'?'1em':
          node.attrs.floatRowSeparator==='none'?'0':null;
        if(gap)dom.style.setProperty('--floatrow-sep',gap);
        else dom.style.removeProperty('--floatrow-sep');
        requestAnimationFrame(measureCaption);
      };
      const selectGroup=event=>{
        if(event.target!==row&&event.target!==captionLabel)return;
        const position=getPos();
        if(typeof position!=='number')return;
        event.preventDefault();event.stopPropagation();
        editor.commands.setNodeSelection(position);
      };
      row.addEventListener('mousedown',selectGroup);
      captionLabel.addEventListener('mousedown',event=>{
        event.preventDefault();event.stopPropagation();
        captionText.focus();
      });
      const captionObserver=new ResizeObserver(()=>requestAnimationFrame(measureCaption));
      captionObserver.observe(caption);
      document.fonts?.ready.then(()=>{if(caption.isConnected)requestAnimationFrame(measureCaption);});
      refresh();
      return {dom,contentDOM:row,stopEvent:event=>caption.contains(event.target)||groupHandle.contains(event.target),
        ignoreMutation:mutation=>!row.contains(mutation.target),
        update(next){if(next.type!==node.type)return false;node=next;refresh();return true;},
        destroy(){captionObserver.disconnect();}};
}

// One source atom owns the entire group. The projected children have no
// editor positions, so they must never dispatch image or caption edits.
export function macroSubfiguresView({editor,getPos},node,resolveAsset){
  const group=subfiguresView({node,editor,getPos});
  const images=[];
  node.forEach((child,offset,index)=>{
    const image=imageView({node:child,editor,getPos},resolveAsset,index);
    images.push(image);
    group.contentDOM.append(image.dom);
  });
  // Keep captions and image alt text accessible to screen readers.
  for(const child of group.dom.children)child.style.pointerEvents='none';
  group.dom.querySelector('.subfigures-select-handle').remove();
  for(const caption of group.dom.querySelectorAll('.document-caption-text'))caption.contentEditable='false';
  return {dom:group.dom,destroy(){
    group.destroy();
    for(const image of images)image.destroy();
  }};
}

function cssDimension(value) {
  const match=/^(\d*(?:\.\d+)?)(\\textwidth|\\linewidth|\\columnwidth|cm|mm|pt|in)$/.exec(value??'');
  if(!match)return '';
  return match[2].startsWith('\\') ? Number(match[1]||1)*100+'%' : value;
}

function wrapCssWidth(value) {
  const pixels=texLengthToPx(value);
  return pixels===null?cssDimension(value):pixels+'px';
}

function ruleCssLength(value) {
  const pixels=texLengthToPx(value);
  return pixels===null?cssDimension(value):pixels+'px';
}

export const DocumentImage = Node.create({
  name:'documentImage', group:'block', atom:true, draggable:true,
  addOptions:()=>({resolveAsset:path=>resolveGraphicsAsset(path)}),
  addAttributes:()=>({
    rule:{default:null},ruleSource:{default:null},figureSource:{default:null},graphicsSource:{default:null},imageSource:{default:null},epsfig:{default:false},path:{default:''},tikzSource:{default:null},tikzEditor:{default:null},width:{default:null},height:{default:null},totalheight:{default:null},scale:{default:null},pos:{default:'c'},
    angle:{default:null},origin:{default:null},keepAspect:{default:null},keepaspectratio:{default:null},
    clip:{default:null},trim:{default:null},viewport:{default:null},bb:{default:null},
    graphicsOptions:{default:null},graphicsOpaqueKeys:{default:null},
    adjustboxOptions:{default:null},adjustboxMaxWidth:{default:null},adjustboxMinWidth:{default:null},
    adjustboxMaxHeight:{default:null},adjustboxMinHeight:{default:null},
    adjustboxMaxTotalHeight:{default:null},adjustboxMinTotalHeight:{default:null},
    adjustboxScale:{default:null},adjustboxValign:{default:null},adjustboxRaise:{default:null},
    adjustboxClip:{default:null},adjustboxOpaqueKeys:{default:null},imageWrappers:{default:null},
    graphboxAlign:{default:null},
    flipH:{default:false},flipV:{default:false},
    figure:{default:false},placement:{default:null},fixed:{default:false},floatType:{default:null},
    floatEnvironment:{default:null},floatStarred:{default:false},sideways:{default:false},
    sidecap:{default:false},sidecapEnvironment:{default:null},sidecapProvider:{default:null},
    sidecapRelWidth:{default:null},sidecapVpos:{default:null},sidecapPosition:{default:null},
    sidecapSep:{default:null},sidecapFrame:{default:false},besideOriginal:{default:null},
    floatRowBox:{default:null},floatRowWidth:{default:null},floatRowOptions:{default:null},
    floatRowCapbeside:{default:false},floatRowIndependent:{default:false},
    centered:{default:false},align:{default:null},caption:{default:null},
    captionEnabled:{default:false},captionNumbered:{default:true},
    captionShort:{default:null},captionCommand:{default:null},
    captionPosition:{default:'below'},label:{default:null},
    wrap:{default:false},wrapKind:{default:null},wrapFloatType:{default:null},parpicSource:{default:null},
    wrapSide:{default:'r'},wrapPosition:{default:null},wrapLogicalSide:{default:null},
    wrapMovable:{default:false},wrapLineCount:{default:null},wrapVerticalCorrection:{default:null},
    wrapWidth:{default:'0.4\\textwidth'},wrapOverhang:{default:null},wrapLines:{default:null},
    border:{default:false},borderWidth:{default:'0.4pt'},borderColor:{default:'#000000'},
    background:{default:null},cropLeft:{default:null},cropBottom:{default:null},
    cropRight:{default:null},cropTop:{default:null},
  }),
  parseHTML:()=>[{tag:'figure[data-document-image]',getAttrs:element=>{
    try {return {...JSON.parse(element.dataset.imageAttrs??'{}'),path:element.dataset.documentImage};}
    catch {return false;}
  }}],
  renderText:({node})=>isCaptionOnlyFigure(node.attrs)?serializeImage(node.attrs):
    node.attrs.tikzSource??('\\includegraphics{'+node.attrs.path+'}'),
  renderHTML:({node})=>node.attrs.tikzSource
    ? ['figure',{'data-document-image':'','data-image-attrs':JSON.stringify(node.attrs)},node.attrs.tikzSource]
    : ['figure',{'data-document-image':node.attrs.path,'data-image-attrs':JSON.stringify(node.attrs)},node.attrs.path],
  addNodeView() {
    return props=>imageView(props,this.options.resolveAsset);
  },
});

function imageView({node,editor,getPos},resolveAsset,previewIndex=-1){
      const dom=document.createElement('figure');
      dom.className='document-image';
      dom.contentEditable='false';
      if(node.attrs.rule&&node.attrs.wrap){
        const {rule,wrapSide,wrapWidth}=node.attrs;
        const wrapConfig=/[pv]/i.test(wrapSide??'')?wrapParameters(editor.state.doc.attrs?.layoutPreamble??''):null;
        const page=editor.view.dom.closest('.document-page');
        const resolved=wrapPlacement(wrapSide,{twoside:page?.dataset.twoside==='true',
          oddPage:dom.dataset.wrapPageParity!=='even',floatfltDefault:wrapConfig?.floatfltDefault??'vflt'});
        dom.dataset.wrap='true';
        dom.dataset.wrapKind=node.attrs.wrapKind??'wrapfigure';
        dom.dataset.wrapSide=wrapSide??'r';
        dom.dataset.wrapPosition=node.attrs.wrapPosition??wrapSide??'r';
        dom.dataset.wrapLogicalSide=resolved.logical;
        dom.dataset.wrapResolvedSide=resolved.side;
        dom.dataset.wrapMovable=String(node.attrs.wrapMovable??resolved.movable);
        dom.dataset.wrapOverhang=node.attrs.wrapOverhang??'';
        dom.dataset.wrapWidth=wrapWidth??'';
        if(node.attrs.wrapLines!==null&&node.attrs.wrapLines!==undefined&&node.attrs.wrapLines!=='')
          dom.dataset.wrapLinesExplicit=String(node.attrs.wrapLines);
        dom.style.float=resolved.side;
        dom.style.width=wrapCssWidth(wrapWidth);
        const rect=document.createElement('span');
        const length=value=>value.endsWith('bp')?parseFloat(value)*96/72+'px':
          value.endsWith('pt')?parseFloat(value)*96/72.27+'px':value;
        rect.className='document-fixed-rule';
        rect.style.width=length(rule.width);
        rect.style.height=length(rule.height);
        dom.append(rect);
        return {dom};
      }
      const image=document.createElement('img');
      const resourceStatus=document.createElement('div');
      resourceStatus.setAttribute('role','status');
      let previewAsset=null,previewURL=null,resourceState='missing',destroyed=false;
      const imageFrame=document.createElement('div');
      imageFrame.className='document-image-frame';
      const ruleRect=node.attrs.rule?document.createElement('span'):null;
      if(ruleRect){
        ruleRect.className='document-fixed-rule';
        ruleRect.hidden=true;
      }
      const tikzPreview=document.createElement('div');
      tikzPreview.className='document-image-tikz';
      if(ruleRect)imageFrame.append(ruleRect);
      imageFrame.append(image,tikzPreview);
      let tikzRendered=null,tikzToken=0;
      tikzPreview.addEventListener('dblclick',event=>{
        if(!node.attrs.tikzSource)return;
        event.preventDefault();event.stopPropagation();
        const position=getPos();
        if(typeof position==='number')editTikzVisual(editor,position);
      });
      tikzPreview.addEventListener('click',event=>{
        if(!node.attrs.tikzSource)return;
        event.preventDefault();event.stopPropagation();
        const position=getPos();
        if(typeof position==='number')editor.commands.setNodeSelection(position);
      });
      const syncHandleVisibility=()=>{dom.dataset.smallImage=String(image.naturalWidth>0&&image.naturalWidth<24);};
      image.addEventListener('load',()=>{
        syncHandleVisibility();
        window.dispatchEvent(new Event('lineae-image-layout'));
      });
      const resizeDirs=previewIndex<0?['nw','n','ne','e','se','s','sw','w']:[];
      const resizeHandles=resizeDirs.map(direction=>{
        const handle=document.createElement('span');
        handle.className='image-resize-handle';
        handle.dataset.resizeDir=direction;
        handle.addEventListener('pointerdown',event=>startResize(direction,event));
        imageFrame.append(handle);
        return handle;
      });
      const button=document.createElement('button');
      button.type='button';
      button.className='document-image-locate';
      if(previewIndex>=0)button.style.pointerEvents='auto';
      const caption=document.createElement('figcaption');
      const captionLabel=document.createElement('span');
      captionLabel.className='document-caption-label';
      captionLabel.setAttribute('aria-hidden','true');
      const captionText=document.createElement('span');
      captionText.className='document-caption-text';
      captionText.contentEditable='true';
      captionText.spellcheck=false;
      localizedPlaceholder(captionText,'题注','Caption');
      caption.append(captionLabel,captionText);
      captionText.addEventListener('keydown',event=>{
        if(event.key==='Enter'){event.preventDefault();captionText.blur();}
      });
      let renderedCaption;
      const renderCaption=()=>{
        const source=node.attrs.caption??'';
        syncCaptionEmpty(caption,source);
        if(source===renderedCaption)return;
        renderCaptionPreview(captionText,source);
        renderedCaption=source;
      };
      captionLabel.addEventListener('mousedown',event=>{
        event.preventDefault();event.stopPropagation();
        captionText.focus();
      });
      captionText.addEventListener('focus',()=>{
        renderedCaption=undefined;
        focusCaptionSource(captionText,node.attrs.caption??'');
        syncCaptionEmpty(caption,captionText.textContent);
        requestAnimationFrame(measureCaption);
      });
      captionText.addEventListener('blur',()=>{
        const text=captionText.textContent.trim();
        syncCaptionEmpty(caption,text);
        if(text!==(node.attrs.caption??''))update({caption:text},node);
        else {
          renderCaption();
          measureCaption();
          captionText.dispatchEvent(new CustomEvent('lineae-caption-layout',{bubbles:true}));
        }
      });
      const measureCaption = () => {
        const engine=editor.view.dom.dataset.paragraphProfile;
        calibrateXeCaptionMath(captionText,engine);
        applyCaptionStyle(caption,captionLabel,captionText);
        if(!isCaptionOnlyFigure(node.attrs))return;
        const text=captionText.textContent;
        const single=isUnicodeLatex(engine)&&caption.dataset.captionStyle==='single'&&!captionText.childElementCount;
        if(!text||!single||!caption.getClientRects().length){
          caption.style.removeProperty('--caption-ink-shift');
          caption.style.removeProperty('--caption-ink-height');
          return;
        }
        // A single-line TeX caption ships as an hbox inside the float.
        const sample=caption.dataset.captionNumbered==='true'?caption.dataset.captionName+' 1 '+text:text;
        const ink=inkMetrics(sample,getComputedStyle(caption));
        if(ink){
          caption.style.setProperty('--caption-ink-shift',(ink.a-lineBoxAscent(caption,sample)).toFixed(4)+'px');
          caption.style.setProperty('--caption-ink-height',(ink.a+ink.d).toFixed(4)+'px');
        }
      };
      captionText.addEventListener('input',()=>{syncCaptionEmpty(caption,captionText.textContent);measureCaption();});
      captionText.addEventListener('click',()=>captionText.focus());
      const cropLayer=document.createElement('div');
      cropLayer.className='image-crop-layer';
      cropLayer.hidden=true;
      const cropMasks={};
      for(const side of ['top','right','bottom','left']){
        const mask=document.createElement('div');
        mask.className='image-crop-mask';
        mask.dataset.cropMask=side;
        cropLayer.append(mask);
        cropMasks[side]=mask;
      }
      const cropBox=document.createElement('div');
      cropBox.className='image-crop-box';
      cropLayer.append(cropBox);
      for(const dir of ['nw','n','ne','e','se','s','sw','w']){
        const handle=document.createElement('span');
        handle.className='image-crop-handle';
        handle.dataset.cropDir=dir;
        handle.addEventListener('pointerdown',event=>startCropDrag(dir,event));
        cropBox.append(handle);
      }
      const cropActions=document.createElement('div');
      cropActions.className='image-crop-actions';
      const cropCancel=document.createElement('button');
      cropCancel.type='button';cropCancel.className='image-crop-cancel';cropCancel.textContent='✕';
      cropCancel.setAttribute('aria-label',t('取消','Cancel'));cropCancel.title=t('取消','Cancel');
      const cropApply=document.createElement('button');
      cropApply.type='button';cropApply.className='image-crop-apply';cropApply.textContent='✓';
      cropApply.setAttribute('aria-label',t('应用','Apply'));cropApply.title=t('应用','Apply');
      cropActions.append(cropCancel,cropApply);
      cropLayer.append(cropActions);
      imageFrame.append(cropLayer);
      let cropping=false,cropInsets=null,paperCrop=null,stopCropDrag=null;
      const cropPxPerCm=37.7952755906;
      const cropPx=value=>{
        const match=/^(\d+(?:\.\d+)?)(cm|mm|pt|in)$/.exec(String(value??'').trim());
        if(!match)return 0;
        const number=Number(match[1]);
        return match[2]==='cm'?number*cropPxPerCm:match[2]==='mm'?number*cropPxPerCm/10:match[2]==='pt'?number*96/72.27:number*96;
      };
      function cropSize(){
        if(paperCrop)return {width:paperCrop.frame.clientWidth,height:paperCrop.frame.clientHeight};
        return {width:imageFrame.clientWidth||image.offsetWidth||0,height:imageFrame.clientHeight||image.offsetHeight||0};
      }
      function currentCropInsets(){
        const {width,height}=cropSize();
        const min=16,zoom=paperCrop?.zoom??1;
        const left=Math.max(0,Math.min(cropPx(node.attrs.cropLeft)*zoom,Math.max(0,width-min)));
        const right=Math.max(0,Math.min(cropPx(node.attrs.cropRight)*zoom,Math.max(0,width-left-min)));
        const top=Math.max(0,Math.min(cropPx(node.attrs.cropTop)*zoom,Math.max(0,height-min)));
        const bottom=Math.max(0,Math.min(cropPx(node.attrs.cropBottom)*zoom,Math.max(0,height-top-min)));
        return {left,top,right,bottom};
      }
      function layoutCrop(){
        if(!cropInsets)return;
        const {width,height}=cropSize();
        const {left,top,right,bottom}=cropInsets;
        const innerWidth=Math.max(0,width-left-right),innerHeight=Math.max(0,height-top-bottom);
        Object.assign(cropMasks.top.style,{left:'0px',top:'0px',width:width+'px',height:top+'px'});
        Object.assign(cropMasks.bottom.style,{left:'0px',top:(top+innerHeight)+'px',width:width+'px',height:bottom+'px'});
        Object.assign(cropMasks.left.style,{left:'0px',top:top+'px',width:left+'px',height:innerHeight+'px'});
        Object.assign(cropMasks.right.style,{left:(left+innerWidth)+'px',top:top+'px',width:right+'px',height:innerHeight+'px'});
        Object.assign(cropBox.style,{left:left+'px',top:top+'px',width:innerWidth+'px',height:innerHeight+'px'});
      }
      function startCropDrag(direction,event){
        if(event.button!==0||!cropping)return;
        event.preventDefault();event.stopPropagation();
        const {width,height}=cropSize();
        const start={...cropInsets,width,height};
        const startX=event.clientX,startY=event.clientY;
        const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
        const move=pointer=>{
          const dx=pointer.clientX-startX,dy=pointer.clientY-startY;
          const min=16,next={left:start.left,top:start.top,right:start.right,bottom:start.bottom};
          if(direction.includes('w'))next.left=clamp(start.left+dx,0,width-start.right-min);
          if(direction.includes('e'))next.right=clamp(start.right-dx,0,width-start.left-min);
          if(direction.includes('n'))next.top=clamp(start.top+dy,0,height-start.bottom-min);
          if(direction.includes('s'))next.bottom=clamp(start.bottom-dy,0,height-start.top-min);
          cropInsets=next;layoutCrop();
        };
        stopCropDrag?.();
        const finish=()=>{
          window.removeEventListener('pointermove',move);
          window.removeEventListener('pointerup',finish,true);
          window.removeEventListener('pointercancel',finish,true);
          stopCropDrag=null;
        };
        stopCropDrag=finish;
        window.addEventListener('pointercancel',finish,{once:true,capture:true});
        window.addEventListener('pointermove',move);
        window.addEventListener('pointerup',finish,{once:true,capture:true});
      }
      function cropValue(px){px/=paperCrop?.zoom??1;return px>0.5?(px/cropPxPerCm).toFixed(2)+'cm':null;}
      function cropKeydown(event){
        if(!cropping)return;
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancelCrop();}
        else if(event.key==='Enter'){event.preventDefault();event.stopPropagation();applyCrop();}
      }
      function exitCropMode(){
        stopCropDrag?.();
        cropping=false;cropInsets=null;cropLayer.hidden=true;
        if(paperCrop){
          paperCrop.preview?.remove();
          imageFrame.append(cropLayer);
          for(const handle of paperCrop.frame.querySelectorAll('.image-resize-handle'))handle.hidden=false;
          paperCrop=null;
        }
        dom.classList.remove('is-cropping');
        document.removeEventListener('keydown',cropKeydown,true);
      }
      function applyCrop(){
        if(!cropping)return;
        const paper=paperCrop;
        if(paper && !paper.valid()){exitCropMode();return;}
        const values={...cropInsets};
        const expected=node;
        const patch={cropLeft:cropValue(values.left),cropBottom:cropValue(values.bottom),cropRight:cropValue(values.right),cropTop:cropValue(values.top)};
        exitCropMode();
        update(patch,expected);
        if(paper)editor.view.focus();
      }
      function cancelCrop(){
        if(!cropping)return;
        const paper=paperCrop;
        exitCropMode();
        if(paper)editor.view.focus();
        else refresh();
      }
      function enterCropMode(){
        if(cropping)return;
        cropping=true;
        if(!paperCrop)refresh();
        const {width,height}=cropSize();
        if(!width||!height){exitCropMode();return;}
        cropInsets=currentCropInsets();
        cropLayer.hidden=false;
        dom.classList.add('is-cropping');
        layoutCrop();
        document.addEventListener('keydown',cropKeydown,true);
        if(!paperCrop)requestAnimationFrame(()=>{if(cropping&&!paperCrop){cropInsets=currentCropInsets();layoutCrop();}});
      }
      dom.addEventListener('lineae-image-crop',event=>{event.preventDefault();enterCropMode();});
      cropActions.addEventListener('pointerdown',event=>{
        if(paperCrop){event.preventDefault();event.stopPropagation();}
      });
      cropApply.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();applyCrop();});
      cropCancel.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();cancelCrop();});
      function update(patch, expected) {
        if (!dom.isConnected || node !== expected) return;
        const position=getPos();
        if(typeof position==='number') editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(position,undefined,{...node.attrs,...patch}));
      }
      let cancelResize;
      // Keep the original NodeView in charge of the transaction. Only the
      // drag outline and its eight input targets live on the PDF sheet.
      if(resizeDirs.length)dom.nativeResize=({hit,canvas,scale,event:trigger},current)=>{
        const [a,b,c,d,e,f]=hit.transform,[x,y,w,h]=hit.box;
        if(b!==0 || c!==0 || a<=0 || d<=0 || !current())return;
        if(trigger.type!=='contextmenu')editor.view.focus();
        const selected=node;
        const frame=document.createElement('span');
        frame.className='native-image-handles';
        const left=(a*x+e)*scale,top=(d*y+f)*scale;
        Object.assign(frame.style,{position:'absolute',pointerEvents:'none',zIndex:'3',
          outline:'1px solid var(--lineae-focus)',width:a*w*scale+'px',height:d*h*scale+'px',
          left:'calc(var(--native-raster-x, 0px) + '+left+'px)',
          top:'calc(var(--native-raster-y, 0px) + '+top+'px)'});
        const valid=()=>node===selected && dom.isConnected && current() &&
          editor.state.selection.node===selected && getPos()===editor.state.selection.from;
        for(const direction of resizeDirs){
          const handle=document.createElement('span');
          handle.className='image-resize-handle';
          handle.dataset.resizeDir=direction;
          handle.style.pointerEvents='auto';handle.style.opacity='1';
          handle.addEventListener('pointerdown',event=>{
            if(valid())startResize(direction,event,frame,valid);
          });
          frame.append(handle);
        }
        canvas.parentElement.append(frame);
        // rtex records the uncut image rectangle, including the part
        // hidden by adjustbox. Reveal the original only during cropping.
        const attrs=selected.attrs;
        const trims=[attrs.cropLeft,attrs.cropRight,attrs.cropBottom,attrs.cropTop];
        const trimmed=trims.some(Boolean);
        const canRestore=resourceState==='ready' && image.naturalWidth>0 &&
          trims.every(value=>!value || /^\d+(?:\.\d+)?(?:cm|mm|pt|in)$/.test(value)) &&
          Math.abs(a*w*image.naturalHeight/image.naturalWidth-d*h)*scale<1;
        if(!trimmed || canRestore){
          dom.nativeCrop=zoom=>{
            if(!valid() || cropping || cancelResize)return;
            paperCrop={frame,valid,zoom};
            if(trimmed){
              const preview=document.createElement('img');
              preview.src=image.currentSrc;
              preview.alt='';
              Object.assign(preview.style,{position:'absolute',inset:'0',width:'100%',height:'100%',background:'white'});
              frame.append(preview);
              paperCrop.preview=preview;
            }
            for(const handle of frame.querySelectorAll('.image-resize-handle'))handle.hidden=true;
            frame.append(cropLayer);
            enterCropMode();
          };
        }
        const clear=()=>{
          if(!frame.parentNode)return;
          editor.off('transaction',check);
          if(paperCrop?.frame===frame)exitCropMode();
          delete dom.nativeCrop;
          cancelResize?.();
          frame.remove();
        };
        const check=()=>{if(!valid())clear();};
        editor.on('transaction',check);
        return clear;
      };
      function startResize(direction,event,frame=imageFrame,valid=null) {
        if(event.button!==0||cancelResize)return;
        event.preventDefault();event.stopPropagation();
        const handle=event.currentTarget;
        const {pointerId}=event;
        const expected=node;
        const wrap=node.attrs.wrap;
        const startRect=frame.getBoundingClientRect();
        const fraction=valid && /^(\d*\.?\d+)\\textwidth$/.exec(node.attrs.width??'');
        const pageWidth=fraction && Number(fraction[1])>0 ? startRect.width/Number(fraction[1]) :
          editor.view.dom.getBoundingClientRect().width||startRect.width;
        const startX=event.clientX,startY=event.clientY;
        const startWidth=startRect.width,startHeight=startRect.height||1;
        if(!startWidth)return;
        const edge=wrap?(/^l$/i.test(node.attrs.wrapSide)?'left':'right'):
          dom.dataset.align==='center'||dom.dataset.centered==='true'?'center':dom.dataset.align==='right'?'right':'left';
        const anchorOffset=wrap&&!valid?(dom.getBoundingClientRect()[edge]-startRect[edge])/layoutScale(dom):0;
        const session=new AbortController();
        const {signal}=session;
        let resized;
        const showDimensions=(width,wrapWidth)=>window.dispatchEvent(new CustomEvent('lineae-image-resize',{detail:{width,wrapWidth}}));
        const move=pointer=>{
          if(pointer.pointerId!==pointerId)return;
          const dx=pointer.clientX-startX,dy=pointer.clientY-startY;
          const horizontal=direction.includes('e')?dx:direction.includes('w')?-dx:0;
          const vertical=direction.includes('s')?dy:direction.includes('n')?-dy:0;
          let width=startWidth+horizontal;
          if(!horizontal&&vertical)width=startWidth*(startHeight+vertical)/startHeight;
          width=Math.max(24,Math.min(pageWidth,width));
          const factor=Math.max(.03,Math.min(1,width/pageWidth));
          resized=factor.toFixed(3)+'\\textwidth';
          // Scaling only the preview keeps the float and its caption in flow until release.
          frame.style.transformOrigin=`${edge} top`;
          frame.style.transform=`translateX(${anchorOffset}px) scale(${width/startWidth})`;
          showDimensions(resized,wrap?resized:undefined);
        };
        const finish=commit=>{
          session.abort();
          cancelResize=null;
          if(handle.hasPointerCapture(pointerId))handle.releasePointerCapture(pointerId);
          if(!resized)return;
          frame.style.transform='';
          frame.style.transformOrigin='';
          if(commit&&node===expected&&(!valid||valid())){
            update(wrap?{width:resized,wrapWidth:resized,height:null}:{width:resized,height:null},expected);
            if(valid)editor.view.focus();
          }else if(!destroyed){
            showDimensions(node.attrs.width,wrap?node.attrs.wrapWidth:undefined);
          }
        };
        cancelResize=()=>finish(false);
        handle.setPointerCapture(pointerId);
        if(valid){
          document.addEventListener('keydown',key=>{
            if(key.key==='Escape'){key.preventDefault();key.stopPropagation();finish(false);}
          },{capture:true,signal});
          handle.addEventListener('pointercancel',()=>finish(false),{signal});
        }
        dom.addEventListener('dragstart',event=>event.preventDefault(),{capture:true,signal});
        handle.addEventListener('pointermove',move,{signal});
        handle.addEventListener('pointerup',pointer=>{if(pointer.pointerId===pointerId)finish(true);},{signal});
        handle.addEventListener('lostpointercapture',pointer=>{if(pointer.pointerId===pointerId)finish(false);},{signal});
      }

      const showResourceState=()=>{
        dom.dataset.resourceState=resourceState;
        if(node.attrs.rule){
          image.hidden=true;
          button.hidden=true;
          resourceStatus.hidden=true;
          return;
        }
        image.hidden=resourceState!=='ready';
        button.hidden=resourceState==='ready';
        resourceStatus.hidden=resourceState==='ready'||resourceState==='missing';
        const labels={loading:['正在加载图片：','Loading image: '],
          error:['无法读取图片：','Cannot decode image: '],unsupported:['资源已保留，无法预览：','Resource retained; preview unavailable: ']};
        const label=labels[resourceState];
        if(label)localizedLabel(resourceStatus,label[0]+node.attrs.path,label[1]+node.attrs.path);
      };
      const refreshResource=captionOnly=>{
        if(node.attrs.rule){
          if(previewURL)URL.revokeObjectURL(previewURL);
          previewURL=null;previewAsset=null;image.removeAttribute('src');resourceState='ready';
          return;
        }
        const asset=captionOnly?null:resolveAsset(node.attrs.path,editor.state.doc.attrs.layoutPreamble??'');
        const file=asset?.file, key=file??asset?.path??null;
        if(key===previewAsset)return;
        if(previewURL)URL.revokeObjectURL(previewURL);
        previewURL=null;previewAsset=key;image.removeAttribute('src');
        resourceState=key?'unsupported':'missing';
        if(file && (rasterTypes.has(file.type) || ((!file.type || file.type==='application/octet-stream') && /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name??node.attrs.path)))) {
          previewURL=URL.createObjectURL(file);resourceState='loading';image.src=previewURL;
        }
        showResourceState();
      };
      let renderedSidecap=false;
      const refresh=()=>{
        const captionOnly=isCaptionOnlyFigure(node.attrs);
        refreshResource(captionOnly);
        showResourceState();
        imageFrame.hidden=captionOnly;
        if(captionOnly){
          dom.dataset.resourceState='ready';
          button.hidden=true;
        }
        let subIndex=previewIndex,subParent=null;
        if(previewIndex<0)try{
          const $pos=editor.state.doc.resolve(getPos());
          if($pos.parent.type.name==='subfigures'){
            subParent=$pos.parent;
            if(!(subParent.attrs?.floatRow&&subParent.attrs?.floatRowIndependent))subIndex=$pos.index();
          }
        }catch{}
        dom.dataset.subfigure=String(subIndex>=0);
        dom.dataset.floatRowBox=node.attrs.floatRowBox??'';
        dom.dataset.floatRowIndependent=String(Boolean(node.attrs.floatRowIndependent));
        const tikz=node.attrs.tikzSource;
        if(tikz){
          dom.classList.add('is-tikz');
          dom.dataset.resourceState='ready';
          image.hidden=true;button.hidden=true;resourceStatus.hidden=true;
          if(tikzRendered!==tikz){
            tikzRendered=tikz;
            const token=++tikzToken;
            tikzPreview.classList.remove('is-ready');
            tikzPreview.textContent=t('TikZ 渲染中…','TikZ rendering…');
            const circuitPreview=node.attrs.tikzEditor==='circuit'||/\\begin\{circuitikz\}/.test(tikz)||tikzLooksCircuit(tikz);
            const staging=tikzStagingFromPreamble(getTikzPreamble());
            const hasCircuitikzPackage=/\\usepackage(?:\[[^\]]*\])?\{[^}]*circuitikz[^}]*\}/.test(staging);
            const preamble=circuitPreview&&!hasCircuitikzPackage?`${staging}\n\\usepackage{circuitikz}`:staging;
            let drawing=tikz.trim();
            if(/^\\resizebox\{[^{}]*\}\{!\}\{%?\s*/.test(drawing))drawing=drawing.replace(/^\\resizebox\{[^{}]*\}\{!\}\{%?\s*/,'').replace(/%?\s*\}$/,'');
            drawing=drawing.trim()||tikz;
            renderTikz(drawing,preamble).then(result=>{
              if(token!==tikzToken||destroyed)return;
              if(!result.svg){tikzPreview.textContent=result.diagnostics?.map(item=>item.message).join('\n')||'TikZ';return;}
              const holder=document.createElement('div');holder.innerHTML=result.svg;
              tikzPreview.replaceChildren(...holder.childNodes);
              tikzPreview.classList.add('is-ready');
              window.dispatchEvent(new Event('lineae-image-layout'));
            }).catch(error=>{if(token===tikzToken)tikzPreview.textContent=String(error?.message||error);});
          }
        }else{
          dom.classList.remove('is-tikz');
          tikzRendered=null;
          tikzPreview.replaceChildren();
          tikzPreview.classList.remove('is-ready');
        }
        image.alt=node.attrs.path;
        syncHandleVisibility();
        if(document.activeElement!==captionText)renderCaption();
        const captionEnabled=node.attrs.captionEnabled;
        const captionWasHidden=caption.hidden;
        caption.hidden=!captionEnabled;
        if(captionWasHidden&&!caption.hidden)queueMicrotask(()=>{
          if(document.activeElement===captionText)captionText.blur();
        });
        caption.dataset.captionNumbered=String(Boolean(captionEnabled && node.attrs.captionNumbered!==false));
        const page=editor.view.dom.closest('.document-page');
        const captionLanguage=page?.dataset.captionLanguage==='zh'?'zh':'en';
        caption.dataset.captionName=page?.dataset.figureName||(captionLanguage==='zh'?t('图','Figure'):'Figure');
        captionText.setAttribute('data-placeholder',captionLanguage==='zh'?t('题注','Caption'):'Caption');
        captionLabel.dataset.captionName=caption.dataset.captionName;
        syncCaptionEmpty(caption,document.activeElement===captionText?captionText.textContent:node.attrs.caption??'');
        let subfigureNumber=null,subfigureConfig=null;
        if(subIndex<0)applyCaptionConfiguration(caption,currentCaptionConfiguration(),{kind:'figure'});
        else{
          subfigureConfig=subfigureConfiguration(editor.state.doc.attrs?.layoutPreamble??'');
          applyCaptionConfiguration(caption,subfigureCaptionConfig(subfigureConfig,node.attrs.floatKind??'figure'),{kind:'subfigure'});
          try{
            const number=documentNumbers(editor.state.doc).objects.get(getPos());
            subfigureNumber=previewIndex<0?number:number?.subfigures?.[previewIndex];
          }catch{}
        }
        dom.dataset.captionNumbered=caption.dataset.captionNumbered;
        dom.dataset.centered=String(node.attrs.centered);        dom.dataset.figure=String(Boolean(node.attrs.figure));
        dom.dataset.placement=node.attrs.placement??'';
        if(node.attrs.figureSource){
          const environment=/^\s*\\begin\{([^{}]+)\}/.exec(node.attrs.figureSource)?.[1];
          dom.dataset.floatEnvironment=environment??'figure';
        }else delete dom.dataset.floatEnvironment;
        dom.dataset.sideways=String(Boolean(node.attrs.sideways));
        if(node.attrs.figureSource)dom.dataset.figureSource=node.attrs.figureSource;
        else delete dom.dataset.figureSource;
        dom.dataset.wrap=String(Boolean(node.attrs.wrap));
        const wrapConfig=/[pv]/i.test(node.attrs.wrapSide??'')?wrapParameters(editor.state.doc.attrs?.layoutPreamble??''):null;
        const wrapSide=wrapPlacement(node.attrs.wrapSide,{twoside:page?.dataset.twoside==='true',
          oddPage:true,floatfltDefault:wrapConfig?.floatfltDefault??'vflt'});
        dom.dataset.wrapKind=node.attrs.wrapKind??'wrapfigure';
        dom.dataset.wrapSide=node.attrs.wrapSide??'r';
        dom.dataset.wrapPosition=node.attrs.wrapPosition??node.attrs.wrapSide??'r';
        dom.dataset.wrapLogicalSide=wrapSide.logical;
        dom.dataset.wrapResolvedSide=wrapSide.side;
        dom.dataset.wrapMovable=String(node.attrs.wrapMovable??wrapSide.movable);
        dom.dataset.wrapOverhang=node.attrs.wrapOverhang??'';
        dom.dataset.wrapWidth=node.attrs.wrapWidth??'';
        if(node.attrs.wrapFloatType)dom.dataset.wrapFloatType=node.attrs.wrapFloatType;
        else delete dom.dataset.wrapFloatType;
        if(node.attrs.wrapLines!==null&&node.attrs.wrapLines!==undefined&&node.attrs.wrapLines!=='')
          dom.dataset.wrapLinesExplicit=String(node.attrs.wrapLines);
        else delete dom.dataset.wrapLinesExplicit;
        const captionPosition=subfigureConfig?.position==='above'?'above':node.attrs.captionPosition??'below';
        dom.dataset.captionPosition=captionPosition;
        if(subIndex>=0){
          captionLabel.textContent=subfigureNumber?.subLabel?subfigureNumber.subLabel+' ':'';
          if(subfigureNumber?.subNumber)dom.dataset.subfigureNumber=subfigureNumber.subNumber;
          else delete dom.dataset.subfigureNumber;
          if(subfigureNumber?.anchor)dom.dataset.subfigureAnchor=subfigureNumber.anchor;
          else delete dom.dataset.subfigureAnchor;
          dom.dataset.subfigurePos=node.attrs.pos??'c';
          dom.dataset.subfigurePackage=subfigureConfig?.implementation??'';
          dom.dataset.subfigureCaptionskip=subfigureConfig?.captionskip??'';
          const skip=texLengthToPx(subfigureConfig?.captionskip);
          if(skip!=null)caption.style.setProperty('--caption-above-skip',skip+'px');
          else caption.style.removeProperty('--caption-above-skip');
          dom.dataset.subfigureFarskip=subfigureConfig?.farskip??'';
          dom.dataset.subfigureNearskip=subfigureConfig?.nearskip??'';
          dom.dataset.subfigurePosition=captionPosition;
        }
        else {delete dom.dataset.subfigurePos;delete dom.dataset.subfigureNumber;
          delete dom.dataset.subfigurePackage;delete dom.dataset.subfigureCaptionskip;
          delete dom.dataset.subfigureFarskip;delete dom.dataset.subfigureNearskip;delete dom.dataset.subfigurePosition;}
        if(node.attrs.wrap&&subIndex<0){
          // wrapfig's 0pt width means "use the figure's natural width", not a
          // zero-wide box.
          const zeroWidth=/^\s*0*(?:\.0*)?\s*(?:pt|bp|cm|mm|in|px)\s*$/.test(node.attrs.wrapWidth??'');
          dom.style.float=wrapSide.side;
          dom.style.width=zeroWidth?'':wrapCssWidth(node.attrs.wrapWidth||'0.4\\textwidth');
          dom.style.margin='';
        }else{
          dom.style.float='';dom.style.width='';dom.style.margin='';
        }        if(subIndex>=0)dom.style.width=cssDimension(node.attrs.width||'0.48\\textwidth');
        if(node.attrs.align)dom.dataset.align=node.attrs.align;
        else delete dom.dataset.align;
        localizedLabel(button,'定位图片 · '+node.attrs.path,'Locate image · '+node.attrs.path);
        const tikzFixedWidth=cssDimension(node.attrs.width);
        const naturalTikz=Boolean(tikz)&&subIndex<0&&!node.attrs.wrap&&!tikzFixedWidth;
        const imageWidth=tikz
          ? (subIndex>=0?'100%':node.attrs.wrap?'100%':tikzFixedWidth||'')
          : subIndex>=0
            ? '100%'
            : node.attrs.wrap
              ? relativeImageWidth(node.attrs.width,node.attrs.wrapWidth||'0.4\\textwidth')
              : cssDimension(node.attrs.width);
        tikzPreview.classList.toggle('natural-size',naturalTikz);
        // TeX box geometry comes from the authored keys and the image's natural
        // pixel size. It is never read back from a CSS transform rectangle.
        const layoutZoom=layoutScale(dom)||1;
        const viewStyle=getComputedStyle(editor.view.dom);
        const textwidth=editor.view.dom.clientWidth||1;
        // A multicolumn figure's containing box reflects either its column
        // or the full measure for a starred float. Keep textwidth independent.
        const lineWidth=(node.attrs.wrap||subIndex>=0)?(dom.clientWidth||textwidth)
          :dom.closest('[data-multicol]')?(parseFloat(getComputedStyle(dom).width)||textwidth)
          :textwidth;
        const fontSize=Number.parseFloat(viewStyle.fontSize)||16;
        const geometryContext={
          textwidth,linewidth:lineWidth,columnwidth:lineWidth,
          baselineskip:Number.parseFloat(viewStyle.lineHeight)||fontSize*1.2,
          ex:fontSize*0.43,em:fontSize,
        };
        const intrinsic={width:image.naturalWidth||0,height:image.naturalHeight||0};
        const geometry=!tikz&&intrinsic.width>0&&intrinsic.height>0
          ?imageBoxGeometry(node.attrs,intrinsic,geometryContext):null;
        dom.dataset.imageGeometry=geometry?(geometry.complete?'complete':'approximate'):'unknown';
        if(geometry){
          for(const [name,value] of Object.entries({width:geometry.width,height:geometry.height,
            depth:geometry.depth,baseline:geometry.baseline,totalheight:geometry.totalHeight,
            visiblewidth:geometry.visibleBBox.width,visibleheight:geometry.visibleBBox.height}))
            dom.dataset['image'+name[0].toUpperCase()+name.slice(1)]=value.toFixed(3);
        }else{
          for(const name of ['imageWidth','imageHeight','imageDepth','imageBaseline','imageTotalheight','imageVisiblewidth','imageVisibleheight'])
            delete dom.dataset[name];
        }
        // Clear any previous crop geometry before measuring the full image.
        imageFrame.style.height='';
        imageFrame.style.overflow='';
        image.style.position='';
        image.style.left='';
        image.style.top='';
        image.style.clipPath='';
        image.style.maxWidth='';
        image.style.transform='';
        image.style.transformOrigin='';
        image.style.width=imageWidth?'100%':'';
        image.style.height=cssDimension(node.attrs.height);
        if(geometry&&!cropping){
          imageFrame.style.width=geometry.width+'px';
          imageFrame.style.height=geometry.totalHeight+'px';
          imageFrame.style.overflow=node.attrs.clip||node.attrs.adjustboxClip?'hidden':'visible';
          image.style.position='absolute';
          image.style.left=(-geometry.render.offsetLeft)+'px';
          image.style.top=(-geometry.render.offsetTop)+'px';
          image.style.width=geometry.render.width+'px';
          image.style.height=geometry.render.height+'px';
          image.style.maxWidth='none';
          const cropTopPx=cropPx(node.attrs.cropTop),cropRightPx=cropPx(node.attrs.cropRight);
          const cropBottomPx=cropPx(node.attrs.cropBottom),cropLeftPx=cropPx(node.attrs.cropLeft);
          if([cropTopPx,cropRightPx,cropBottomPx,cropLeftPx].some(Boolean)){
            image.style.clipPath=`inset(${cropTopPx}px ${cropRightPx}px ${cropBottomPx}px ${cropLeftPx}px)`;
            imageFrame.style.overflow='visible';
          }
        }else{
          imageFrame.style.width=imageWidth||'max-content';
        }
        const transforms=[];
        const angle=Number.parseFloat(node.attrs.angle??'')||geometry?.rotated?.angle||0;
        if(angle)transforms.push(`rotate(${-angle}deg)`);
        if(!geometry&&node.attrs.scale && !node.attrs.width && !node.attrs.height && !node.attrs.totalheight)transforms.push(`scale(${node.attrs.scale})`);
        if(node.attrs.flipH)transforms.push('scaleX(-1)');
        if(node.attrs.flipV)transforms.push('scaleY(-1)');
        image.style.transform=transforms.join(' ');
        image.style.transformOrigin=(()=>{
          const origin=geometry?.rotated?.origin??node.attrs.origin;
          if(origin===null||origin===undefined)return 'left bottom';
          return ({c:'center',l:'left center',r:'right center',t:'center top',b:'center bottom',
            B:'left center',m:'center',M:'center',T:'center top'}[origin])??'center';
        })();
        tikzPreview.style.transform=tikz?image.style.transform:'';
        tikzPreview.style.transformOrigin=tikz?image.style.transformOrigin:'';
        if(geometry&&cropping){
          imageFrame.style.width=imageWidth||'max-content';
        }
        if(!geometry){
          const crops=[node.attrs.cropTop,node.attrs.cropRight,node.attrs.cropBottom,node.attrs.cropLeft];
          const cropLeft=cropPx(node.attrs.cropLeft),cropRight=cropPx(node.attrs.cropRight);
          const cropTop=cropPx(node.attrs.cropTop),cropBottom=cropPx(node.attrs.cropBottom);
          const fullWidth=imageFrame.clientWidth,fullHeight=imageFrame.clientHeight;
          if(!tikz&&!cropping&&crops.some(Boolean)&&fullWidth>0&&fullHeight>0){
            const visibleWidth=Math.max(1,fullWidth-cropLeft-cropRight);
            const visibleHeight=Math.max(1,fullHeight-cropTop-cropBottom);
            imageFrame.style.width=visibleWidth+'px';
            imageFrame.style.height=visibleHeight+'px';
            image.style.position='absolute';
            image.style.left=(-cropLeft)+'px';
            image.style.top=(-cropTop)+'px';
            image.style.width=fullWidth+'px';
            image.style.height=fullHeight+'px';
            image.style.maxWidth='none';
            image.style.clipPath=`inset(${cropTop}px ${cropRight}px ${cropBottom}px ${cropLeft}px)`;
          }
        }
        dom.style.border=node.attrs.border ? `${node.attrs.borderWidth||'0.4pt'} solid ${node.attrs.borderColor||'#000000'}` : '';
        dom.style.background=node.attrs.background||'';
        if(node.attrs.rule&&ruleRect){
          const width=ruleCssLength(node.attrs.rule.width),height=ruleCssLength(node.attrs.rule.height);
          dom.dataset.rule='true';
          ruleRect.hidden=false;
          ruleRect.style.width=width;ruleRect.style.height=height;
          imageFrame.style.width=width;imageFrame.style.height=height;imageFrame.style.overflow='visible';
          image.hidden=true;button.hidden=true;resourceStatus.hidden=true;
        }else{
          delete dom.dataset.rule;
          if(ruleRect)ruleRect.hidden=true;
        }
        if(!node.attrs.sidecap&&captionPosition==='above') dom.insertBefore(caption,imageFrame);
        else dom.append(caption);
        if(node.attrs.sidecap){
          const preamble=editor.state.doc.attrs?.layoutPreamble??'';
          const pageStyle=page?getComputedStyle(page):getComputedStyle(document.documentElement);
          const readPx=name=>{
            const value=pageStyle.getPropertyValue(name).trim();
            if(!value)return null;
            const number=Number.parseFloat(value);
            return Number.isFinite(number)?number:null;
          };
          const editorWidth=editor.view.dom.clientWidth||1;
          const columnWidth=readPx('--tex-column-width')??editorWidth;
          const textWidth=readPx('--tex-text-width')??editorWidth;
          const marginparWidth=readPx('--tex-marginpar-width')??0;
          const marginparSep=readPx('--tex-marginpar-sep')??0;
          const parity=(getComputedStyle(dom).getPropertyValue('--sidecap-page-parity')||'').trim();
          const oddPage=parity?parity==='odd':true;
          const twocolumn=getComputedStyle(editor.view.dom).columnGap!==''&&getComputedStyle(editor.view.dom).columnGap!=='normal';
          const objectWidth=geometry?.width??(imageFrame.getBoundingClientRect().width/layoutZoom||columnWidth);
          const floatrow=node.attrs.sidecapProvider==='floatrow'?floatrowConfiguration(preamble):null;
          const layout=floatrow
            ?floatrowSidecapLayout(floatrow,{
              twoside:page?.dataset.twoside==='true',oddPage,
              textWidth,columnWidth,marginparWidth,marginparSep,objectWidth,
              relWidth:node.attrs.sidecapRelWidth,
              em:Number.parseFloat(viewStyle.fontSize)||16,
              columnsep:readPx('--tex-columnsep')??(Number.parseFloat(viewStyle.fontSize)||16),
            })
            :sidecapLayout(sidecapConfiguration(preamble),{
              twoside:page?.dataset.twoside==='true',oddPage,starred:Boolean(node.attrs.floatStarred)||
                String(node.attrs.sidecapEnvironment??'').endsWith('*'),
              twocolumn,textWidth,columnWidth,marginparWidth,marginparSep,
              objectWidth,relWidth:node.attrs.sidecapRelWidth,
            });
          dom.dataset.sidecapVpos=floatrow?layout.vertical:node.attrs.sidecapVpos??'b';
          dom.dataset.sidecapProvider=node.attrs.sidecapProvider??'sidecap';
          dom.dataset.sidecapFrame=String(Boolean(floatrow?.capbesideframe));
          applySideCaptionLayout(dom,caption,layout,{body:imageFrame,mode:'figure'});
          renderedSidecap=true;
        }else if(renderedSidecap){
          applySideCaptionLayout(dom,caption,null,{body:imageFrame,mode:'figure',reset:true});
          delete dom.dataset.sidecapVpos;
          delete dom.dataset.sidecapProvider;
          delete dom.dataset.sidecapFrame;
          renderedSidecap=false;
        }
        requestAnimationFrame(measureCaption);
      };
      image.addEventListener('load',()=>{if(!destroyed && previewURL && image.currentSrc===previewURL){resourceState='ready';showResourceState();refresh();}});
      image.addEventListener('error',()=>{if(!destroyed && previewURL && image.getAttribute('src')===previewURL){resourceState='error';showResourceState();}});
      const unsubscribe=onAssetsChanged(refresh);
      button.addEventListener('click',()=>chooseImageFile(file=>{
        const path=node.attrs.path||file.name;
        remember(path,file);
        if(path!==node.attrs.path){update({path},node);return;}
        if(previewURL)URL.revokeObjectURL(previewURL);
        previewURL=URL.createObjectURL(file);
        previewAsset=file;
        image.src=previewURL;
        resourceState='loading';
        showResourceState();
      }));
      image.addEventListener('click',event=>{
        if(performance.now()<suppressImageClickUntil){event.preventDefault();return;}
        if(event.target!==image||event.defaultPrevented)return;
        const position=getPos();
        if(typeof position==='number')editor.commands.setNodeSelection(position);
      });
      imageFrame.addEventListener('mousedown',event=>{
        if(event.button!==0||cropping||node.attrs.tikzSource)return;
        if(event.target.closest?.('.image-resize-handle, .image-crop-layer'))return;
        const startPos=getPos();
        if(typeof startPos!=='number')return;
        event.preventDefault();event.stopPropagation();
        const startX=event.clientX,startY=event.clientY;
        const startAfter=startPos+node.nodeSize;
        const blocks=[];
        editor.state.doc.forEach((child,offset)=>{
          if(child.type.name!=='documentImage')return;
          const rect=editor.view.nodeDOM(offset)?.getBoundingClientRect?.();
          if(rect&&rect.height)blocks.push({position:offset,size:child.nodeSize,rect});
        });
        let moved=false,lastRange='',focused=false;
        const move=pointer=>{
          if(!moved&&Math.hypot(pointer.clientX-startX,pointer.clientY-startY)<4)return;
          if(!blocks.length)return;
          const upward=pointer.clientY<startY;
          let target=upward?blocks[0]:blocks.at(-1);
          if(upward){
            for(const block of blocks){
              if(pointer.clientY<=block.rect.bottom){target=block;break;}
            }
          }else{
            for(const block of blocks){
              if(pointer.clientY>=block.rect.top)target=block;
            }
          }
          const from=upward?Math.min(target.position,startPos):startPos;
          const to=upward?startAfter:Math.max(target.position+target.size,startAfter);
          if(from>=to)return;
          const key=from+':'+to;
          if(key===lastRange)return;
          lastRange=key;moved=true;
          if(!focused){editor.view.focus();focused=true;}
          editor.commands.setTextSelection({from,to});
        };
        const finish=()=>{
          document.removeEventListener('mousemove',move,true);
          document.removeEventListener('mouseup',finish,true);
          if(moved)suppressImageClickUntil=performance.now()+300;
        };
        document.addEventListener('mousemove',move,true);
        document.addEventListener('mouseup',finish,{once:true,capture:true});
      });
      dom.append(imageFrame,resourceStatus,button,caption);
      const captionObserver=new ResizeObserver(()=>requestAnimationFrame(measureCaption));
      captionObserver.observe(caption);
      document.fonts?.ready.then(()=>{if(dom.isConnected)requestAnimationFrame(measureCaption);});
      let layoutWidth=dom.clientWidth,layoutFrame=0;
      const layoutObserver=new ResizeObserver(()=>{
        const width=dom.clientWidth;
        if(Math.abs(width-layoutWidth)<.5)return;
        layoutWidth=width;
        if(layoutFrame)return;
        layoutFrame=requestAnimationFrame(()=>{
          layoutFrame=0;
          if(dom.isConnected)refresh();
        });
      });
      layoutObserver.observe(dom);
      const relayout=event=>{
        if(destroyed||!dom.isConnected)return;
        if(node.attrs.sidecap||renderedSidecap)refresh();
        else if(event.detail?.scope!=='paragraph'&&!node.attrs.tikzSource)refreshResource(isCaptionOnlyFigure(node.attrs));
      };
      window.addEventListener('lineae-layout',relayout);
      refresh();
      return {dom,stopEvent:event=>button.contains(event.target)||caption.contains(event.target)||cropLayer.contains(event.target)||resizeHandles.some(handle=>handle.contains(event.target)),update(next){if(next.type!==node.type)return false;node=next;refresh();return true;},destroy(){captionObserver.disconnect();layoutObserver.disconnect();window.removeEventListener('lineae-layout',relayout);if(layoutFrame)cancelAnimationFrame(layoutFrame);destroyed=true;cancelResize?.();stopCropDrag?.();document.removeEventListener('keydown',cropKeydown,true);unsubscribe();if(previewURL)URL.revokeObjectURL(previewURL);}};
}
