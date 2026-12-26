import {Plugin,PluginKey} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {mountDocumentFormulas} from './math-field-style.js';
import {compiledRuns} from '../typesetting/rtex/compiled-runs.mjs';

export const compiledLayoutKey=new PluginKey('lineaeCompiledLayout');

function attributes(run,offset){
  const {a,b,c,d,x,y,font,color,alpha,page}=run.first;
  // Subset faces have an 80/20 ascent/descent at 100px. Apply the PDF
  // matrix to that em, retaining fractional baselines across zoom changes.
  const left=Math.floor(x),top=Math.floor(offset[page]+y);
  const style='font-family:'+font.family+';color:'+color+';opacity:'+alpha+
    ';left:'+left+'px;top:'+top+'px;transform:matrix('+[a,b,c,d,x-left-80*c,offset[page]+y-top-80*d]+')';
  return {class:'compiled-run',style};
}

function typeset(doc,frame,gap){
  const {pages}=frame;
  let height=0,width=0;
  const offsets=[0],sheets=[];
  for(const sheet of pages){
    offsets.push(height);
    const region=document.createElement('div');
    region.className='document-sheet';
    region.dataset.physicalPage=String(sheets.length+1);
    region.style.cssText='position:absolute;top:'+height+'px;width:'+sheet.width+'px;height:'+sheet.height+'px';
    region.append(...sheet.parts);
    sheets.push(region);
    height+=sheet.height+gap;
    width=Math.max(width,sheet.width);
  }
  const {runs,editable,gaps}=compiledRuns(doc,pages.flatMap(sheet=>sheet.glyphs));
  if(!editable.length)throw new Error('No editable text could be located in this layout');
  const decorations=[];
  // Each non-text sequence is a single local widget between editable
  // regions. It supplies no character offsets and never owns input.
  let position=0,fragment;
  for(const run of runs){
    const attrs=attributes(run,offsets);
    if(run.record){
      decorations.push(Decoration.inline(run.from,run.to,attrs));
      position=run.to;
      fragment=null;
    }else{
      if(!fragment){
        fragment=document.createElement('span');
        fragment.className='compiled-fragment';
        decorations.push(Decoration.widget(position,fragment,{side:-1,ignoreSelection:true}));
      }
      const span=document.createElement('span');
      span.className=attrs.class;
      span.style.cssText=attrs.style;
      span.textContent=run.codes;
      span.setAttribute('aria-label',run.label);
      fragment.append(span);
    }
  }
  // The source of a generated fragment remains in its original PM range.
  // Drop this view for edits, including edits from keyboard navigation.
  for(const {from,to} of gaps)decorations.push(Decoration.inline(from,to,{class:'compiled-source'}));
  const pictures=new Map();
  pages.forEach((sheet,i)=>{
    for(const box of sheet.pictures)pictures.set(box.pos,{class:'compiled-image',
      style:'--native-left:'+box.x+'px;--native-top:'+(box.y+offsets[i+1])+'px;--native-width:'+box.width+'px;--native-height:'+box.height+'px'});
  });
  doc.descendants((node,pos)=>{
    if(!node.isText&&node.isAtom){
      decorations.push(Decoration.node(pos,pos+node.nodeSize,pictures.get(pos)??{class:'compiled-source'},{compiledSource:true}));
      return false;
    }
  });
  return {sheets,height:height-gap,width,faces:frame.faces,gaps,previews:pages.flatMap(sheet=>sheet.pictures),decorations:DecorationSet.create(doc,decorations)};
}

export function installCompiledLayout({page,sheets,editor,repaginate}){
  const active=()=>compiledLayoutKey.getState(editor.state);
  // Applying or clearing decorations can recreate many MathLive views.
  const set=value=>mountDocumentFormulas(editor,()=>
    editor.view.dispatch(editor.state.tr.setMeta(compiledLayoutKey,value).setMeta('addToHistory',false)));
  const clear=()=>{if(active())set(null);};
  // Generated TeX has no text position. Let the original NodeViews handle
  // editing once the user returns to the source-backed representation.
  editor.view.dom.addEventListener('pointerdown',event=>{
    if(active()&&event.target.closest('.compiled-fragment')&&!editor.view.composing){
      event.preventDefault();
      clear();
    }
  },true);
  let previous;
  editor.registerPlugin(new Plugin({
    key:compiledLayoutKey,
    state:{
      init:()=>null,
      apply(tr,old){
        if(tr.docChanged)return null;
        // Arrow-key and programmatic navigation must never strand a caret
        // inside a folded fragment. Restore the ordinary view atomically.
        if(old&&tr.selectionSet){
          const {head,node}=tr.selection;
          if(node||old.gaps.some(gap=>head>gap.from&&head<gap.to))return null;
        }
        const next=tr.getMeta(compiledLayoutKey);
        return next===undefined?old:next;
      },
    },
    props:{
      decorations:state=>compiledLayoutKey.getState(state)?.decorations,
      handleKeyDown(view,event){
        if(event.key!=='Escape'||view.composing||!active())return false;
        clear();
        return true;
      },
    },
    view(){
      const sources=new Map();
      function releaseImages(){
        for(const [image,url] of sources){
          if(image.srcset===url)image.removeAttribute('srcset');
          URL.revokeObjectURL(url);
        }
        sources.clear();
      }
      return {destroy(){
        releaseImages();
        for(const face of active()?.faces??[])document.fonts.delete(face);
      },update(view,prior){
        const old=compiledLayoutKey.getState(prior),layout=compiledLayoutKey.getState(view.state);
        if(old===layout)return;
        releaseImages();
        if(old)for(const face of old.faces)document.fonts.delete(face);
        if(layout){
          if(!old)previous={sheets:[...sheets.children],count:page.dataset.pageCount};
          for(const face of layout.faces)document.fonts.add(face);
          page.style.setProperty('--compiled-width',layout.width+'px');
          page.style.setProperty('--compiled-height',layout.height+'px');
          page.dataset.pageCount=String(layout.sheets.length);
          page.dataset.compiledLayout=layout.engine;
          sheets.replaceChildren(...layout.sheets);
          for(const {pos,preview} of layout.previews){
            const image=view.nodeDOM(pos)?.querySelector('.document-image-frame > img');
            if(!image||image.hasAttribute('srcset'))continue;
            const url=URL.createObjectURL(preview);
            sources.set(image,url);
            image.srcset=url;
          }
        }else if(previous){
          delete page.dataset.compiledLayout;
          page.dispatchEvent(new Event('lineae-compiled-layout-closed'));
          page.style.removeProperty('--compiled-width');
          page.style.removeProperty('--compiled-height');
          page.dataset.pageCount=previous.count;
          sheets.replaceChildren(...previous.sheets);
          previous=null;
          repaginate();
        }
      }};
    },
  }));
  return {
    active,clear,
    publish(doc,engine,frame){
      if(editor.state.doc!==doc||editor.view.composing||page.dataset.pagination==='flow')return false;
      const gap=parseFloat(getComputedStyle(page).getPropertyValue('--page-gap'))||0;
      const layout=typeset(doc,frame,gap);
      set({...layout,engine});
      return true;
    },
  };
}
