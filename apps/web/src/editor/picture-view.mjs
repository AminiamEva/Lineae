import {parsePicture,pictureLabelChange} from '../../latex/picture.mjs';
import {mathDocumentSource,mathEditorSource} from '../../latex/math-environments.mjs';
import {installMathFieldStyle} from './math-field-style.js';

const svgNamespace='http://www.w3.org/2000/svg';
const texPoint=96/72.27;
// The glyph atlas uses Poppler's SVG units, measured on its 25 TeX pt grid.
const glyphScale=texPoint*25/24.87149;
const rendered=new WeakMap();
const edits=new WeakMap();

export function pictureNodeView({node,editor,getPos}){
  if(!/^\s*\\begin\{picture\}/.test(node.attrs.source))return null;
  const dom=document.createElement('pre'),source=document.createElement('span'),preview=document.createElement('span');
  dom.dataset.raw='';
  dom.dataset.rawSource=JSON.stringify(node.attrs.source);
  dom.dataset.kernelPicture='';
  source.dataset.pictureSource='';
  source.textContent=node.attrs.source;
  preview.dataset.picturePreview='';
  dom.append(source,preview);
  edits.set(dom,(part,value,unit)=>{
    const position=getPos(), current=typeof position==='number'&&editor.state.doc.nodeAt(position);
    if(!current||current.attrs.source!==node.attrs.source)return false;
    const original=node.attrs.source;
    const next=original.slice(0,part.from)+value+original.slice(part.to);
    if(!pictureLabelChange(original,next,unit))return false;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(position,null,{source:next}));
    return editor.state.doc.nodeAt(position)?.attrs.source===next;
  });
  return {dom,ignoreMutation:()=>true,stopEvent:event=>Boolean(event.target.closest?.('[data-picture-editable]'))};
}

function pictureLabel(preview,item,coord,commit){
  const label=document.createElement('span'), baseline=document.createElement('i');
  label.dataset.pictureMathLabel='';
  label.style.left=coord(item.x)+'px';
  label.style.top=coord(item.y)+'px';
  const align=()=>{
    if(!label.isConnected)return;
    const zoom=preview.getBoundingClientRect().width/parseFloat(preview.style.width);
    const offset=(baseline.getBoundingClientRect().bottom-label.getBoundingClientRect().top)/zoom;
    const y=item.vertical==='top'?0:item.vertical==='bottom'?-100:item.vertical? -50:null;
    const x=item.anchor==='middle'?-50:item.anchor==='end'?-100:0;
    if(Number.isFinite(offset))label.style.transform='translate('+x+'%,'+(y===null?-offset+'px':y+'%')+')';
  };
  for(const part of item.label){
    const editable=commit&&part.from!==undefined;
    if(part.math===undefined){
      const text=part.text.replace(/\s+/g,' ');
      if(!editable){label.append(text);continue;}
      const span=document.createElement('span');
      span.textContent=text;
      span.contentEditable='plaintext-only';
      span.dataset.pictureEditable='';
      span.addEventListener('keydown',event=>{
        if(event.key==='Enter'&&!event.isComposing){event.preventDefault();span.blur();}
        if(event.key==='Escape'){span.textContent=text;span.blur();}
      });
      span.addEventListener('blur',()=>{
        if(span.textContent!==text&&!commit(part,span.textContent))span.textContent=text;
      });
      label.append(span);
      continue;
    }
    const inline=document.createElement('span'), field=document.createElement('math-field');
    inline.className='math-inline';
    if(editable){
      field.dataset.pictureEditable='';
      field.addEventListener('change',()=>{
        const value=mathDocumentSource(field.value,part.math,{inline:true});
        if(value!==part.math&&!commit(part,value))field.value=mathEditorSource(part.math,{inline:true});
      });
    }else field.setAttribute('read-only','');
    field.setAttribute('default-mode','inline-math');
    field.textContent=mathEditorSource(part.math,{inline:true});
    field.addEventListener('mount',()=>{
      installMathFieldStyle(field);
      requestAnimationFrame(align);
    },{once:true});
    inline.append(field);
    label.append(inline);
  }
  label.append(baseline);
  preview.append(label);
  align();
  document.fonts?.ready.then(align);
}

export function updateKernelPictures(editable,unit) {
  for(const wrapper of editable.querySelectorAll(':scope > [data-kernel-picture]')){
    if(rendered.get(wrapper)===unit)continue;
    rendered.set(wrapper,unit);
    const preview=wrapper.querySelector('[data-picture-preview]');
    const edit=edits.get(wrapper);
    const picture=unit===null?null:parsePicture(JSON.parse(wrapper.dataset.rawSource),unit,Boolean(edit));
    wrapper.toggleAttribute('data-picture-visible',Boolean(picture));
    preview.replaceChildren();
    if(!picture)continue;
    const coord=value=>value*unit*texPoint;
    const labelStyle=getComputedStyle(wrapper);
    const context=document.createElement('canvas').getContext('2d');
    context.font=labelStyle.fontSize+' '+labelStyle.fontFamily;
    preview.style.width=coord(picture.width)+'px';
    preview.style.height=coord(picture.height)+'px';
    for(const item of picture.objects){
      if(item.label){pictureLabel(preview,item,coord,edit&&((part,value)=>edit(part,value,unit)));continue;}
      if(item.x2!==undefined){
        const rule=document.createElement('span');
        const stroke=item.stroke*texPoint, vertical=item.x===item.x2;
        rule.style.left=(coord(Math.min(item.x,item.x2))-(vertical?stroke/2:0))+'px';
        rule.style.top=(coord(Math.min(item.y,item.y2))-(vertical?0:stroke/2))+'px';
        rule.style.width=(vertical?stroke:coord(Math.abs(item.x2-item.x)))+'px';
        rule.style.height=(vertical?coord(Math.abs(item.y2-item.y)):stroke)+'px';
        preview.append(rule);
        continue;
      }
      const svg=document.createElementNS(svgNamespace,'svg');
      svg.setAttribute('width','1');
      svg.setAttribute('height','1');
      svg.style.left=coord(item.x)+'px';
      svg.style.top=coord(item.y)+'px';
      const paint=document.createElementNS(svgNamespace,item.path?'path':'text');
      if(item.path){
        paint.setAttribute('d',item.path);
        paint.setAttribute('transform','scale('+glyphScale+')');
      }else{
        paint.textContent=item.text;
        if(item.anchor){
          paint.setAttribute('text-anchor',item.anchor);
          const {actualBoundingBoxAscent:height,actualBoundingBoxDescent:depth}=context.measureText(item.text);
          const offset=item.vertical==='top'?height:item.vertical==='bottom'?-depth:(height-depth)/2;
          paint.setAttribute('y',offset);
        }
      }
      svg.append(paint);
      preview.append(svg);
    }
  }
}
