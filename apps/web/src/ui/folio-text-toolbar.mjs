import {createTextFloatBar} from './text-float-toolbar.js';
import {selectionHoverVisibility} from './math-float-toolbar.js';
import {createFormatControls} from '../editor/format-controls.js';
import {openColorPalette} from './color-palette.js';
import {folioControl} from './folio-ribbon.mjs';

export function installFolioTextToolbar(getFolio){
  let frame,hover,controls,palette;
  const state=()=>getFolio()?.state;
  const ready=s=>s?.lua&&s.hasSelection&&!s.math&&!s.image&&!s.painter&&!s.composing&&
    !s.sourceFocused&&s.view!=='source'&&frame?.isConnected;
  const command=(key,value)=>{
    if(ready(state())&&!bar.hidden)getFolio().command(key,value);
  };
  const open=options=>{palette=openColorPalette(options);};
  const keys={bullets:'itemize',numbering:'enumerate',clearFormatting:'clear'};
  const actions={};
  for(const name of ['bold','italic','underline','strike','superscript','subscript',...Object.keys(keys)])
    actions[name]=()=>command(keys[name]??name);
  const refs={};
  for(const key of ['fontGrow','fontShrink'])actions[key]=()=>{
    if(!ready(state()))return;
    const action=folioControl('home',refs[key],refs,state());
    if(!action.disabled)command(action.key,action.value);
  };
  actions.highlight=event=>open({anchor:event.currentTarget,value:state().backgroundColor,allowAuto:true,
    autoLabel:['无突出显示','No highlight'],autoTitle:['移除突出显示','Remove highlight'],
    onPick:(hex,name)=>command('highlight',name??hex),onAuto:()=>command('highlight','')});

  const {bar,pressed,build}=createTextFloatBar(actions,slot=>{
    controls=createFormatControls(slot,{read:state,isUnavailable:()=>!ready(state()),palette:open,
      applyStyle:patch=>{
        if('fontSize' in patch)command('fontSize',patch.fontSize??state().defaultFontSize);
        else if('fontFamily' in patch)command('fontFamily',patch.fontFamily);
        else command('color',patch.colorName??patch.color??'');
      }});
  });
  bar.dataset.folioText='';
  function dismiss(){
    hover=null;
    palette?.close();
    palette=null;
    bar.hidden=true;
  }
  function refresh(s){
    if(!s){frame=null;bar.remove();}
    if(!ready(s))return dismiss();
    if(bar.hidden)return;
    controls.synchronize();
    for(const [key,button] of Object.entries(refs))
      button.disabled=folioControl('home',button,refs,s).disabled;
    controls.color.disabled=!s.canSetColor;
    controls.menus.get('fontSize').disabled=!s.canSetFontSize;
    controls.menus.get('fontFamily').disabled=!s.canSetFontFamily;
    pressed.get('highlight').disabled=!s.canHighlight;
    for(const [name,button] of pressed){
      const key=name==='highlight'?'backgroundColor':keys[name]??name;
      button.setAttribute('aria-pressed',String(!!s[key]));
    }
  }
  function show(){
    if(!hover||!ready(state()))return;
    if(!bar.isConnected)document.body.append(bar);
    if(!controls){
      build();
      for(const key of ['fontGrow','fontShrink'])refs[key]=bar.querySelector('.tft-'+key);
    }
    if(bar.hidden){
      bar.hidden=false;
      refresh(state());
    }
    const rect=frame.getBoundingClientRect();
    const above=rect.top+hover.top-bar.offsetHeight-8;
    const top=above>=rect.top?above:rect.top+hover.bottom+8;
    bar.style.top=Math.max(8,Math.min(top,innerHeight-bar.offsetHeight-8))+'px';
    bar.style.left=Math.max(8,Math.min(rect.left+hover.left,innerWidth-bar.offsetWidth-8))+'px';
  }
  const sync=selectionHoverVisibility(bar,()=>hover||bar.contains(document.activeElement)||palette?.element.isConnected,show);
  document.addEventListener('folio-text-hover',event=>{
    if(!getFolio()?.active||event.target!==document.getElementById('folio-workspace'))return;
    frame=event.target;
    if(event.detail===false)return dismiss();
    hover=event.detail;
    // Selection publication is coalesced by the child at the end of the gesture.
    queueMicrotask(sync);
  });
  bar.addEventListener('pointerleave',sync);
  document.addEventListener('pointerdown',event=>{
    if(!bar.hidden&&!bar.contains(event.target)&&!palette?.element.contains(event.target))dismiss();
  },true);
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||bar.hidden||palette?.element.isConnected)return;
    dismiss();
    getFolio()?.command('focus');
  });
  window.addEventListener('scroll',dismiss,true);
  window.addEventListener('resize',dismiss);
  window.addEventListener('blur',()=>{if(!document.hasFocus()||document.activeElement!==frame)dismiss();});
  return refresh;
}
