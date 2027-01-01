import {createFormatControls} from '../editor/format-controls.js';
import {createTextFloatBar} from './text-float-toolbar.js';
import {selectionHoverVisibility} from './math-float-toolbar.js';
import {openColorPalette} from './color-palette.js';
import {fontSizes} from '../../folio/font-sizes.mjs';

// The host owns the shared controls and palettes. Only the paper frame can
// authorize a write to the selection that opened them.
export function xeTextToolbar(){
  let target,format,palette,over=false;
  function dismiss(){
    target=null;over=false;bar.hidden=true;
    palette?.close();palette=null;
  }
  function send(key,value){
    const owner=target;
    dismiss();
    if(owner?.current())owner.command(key,value);
  }
  function colors(anchor,key){
    const owner=target;
    if(!owner?.current())return;
    const apply=value=>{if(owner===target)send(key,value);};
    palette=openColorPalette({anchor,value:owner.state[key],allowAuto:true,
      ...(key==='highlight'?{autoLabel:['无突出显示','No highlight'],autoTitle:['移除突出显示','Remove highlight']}:{}),
      onPick:hex=>apply(hex),onAuto:()=>apply('auto')});
  }
  const actions={};
  const aliases={bullets:'itemize',numbering:'enumerate',clearFormatting:'clear'};
  for(const key of ['bold','italic','underline','strike','superscript','subscript',...Object.keys(aliases)])
    actions[key]=()=>send(aliases[key]??key);
  actions.highlight=e=>colors(e.currentTarget,'highlight');
  const {bar,pressed,build}=createTextFloatBar(actions,slot=>{
    format=createFormatControls(slot,{
      isUnavailable:()=>!target?.current(),
      read:()=>({...target.state,color:target.state.textColor||'currentColor'}),
      pickColor:anchor=>colors(anchor,'textColor'),
      applyStyle:patch=>send(...Object.entries(patch)[0]),
    });
  });
  bar.dataset.xe='';
  document.body.append(bar);
  build();
  const keep=()=>bar.contains(document.activeElement)||palette?.element.isConnected;
  const hover=selectionHoverVisibility(bar,()=>over||keep(),()=>{});
  bar.onpointerleave=hover;
  function outside(e){
    if(!bar.contains(e.target)&&!palette?.element.contains(e.target))dismiss();
  }
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside,true);
  window.addEventListener('blur',dismiss);
  bar.onkeydown=e=>{if(e.key==='Escape')send('focus');};
  return {
    dismiss,
    validate(){if(target&&!target.current())dismiss();},
    leave(){over=false;hover();},
    destroy(){
      dismiss();bar.remove();
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
      window.removeEventListener('blur',dismiss);
    },
    show(owner,box){
      over=true;
      if(!bar.hidden&&target?.current())return;
      target=owner;
      const {state}=owner;
      format.synchronize();
      format.menus.get('fontSize').disabled=!state.canSetFontSize;
      for(const [name,button] of pressed){
        button.setAttribute('aria-pressed',String(!!state[aliases[name]??name]));
        if(name==='numbering'||name==='bullets')button.disabled=!state.canParagraph&&state.kind!=='list';
      }
      const pt=parseFloat(state.fontSize);
      for(const [key,value] of [['fontGrow',fontSizes.find(n=>n>pt+.01)],['fontShrink',fontSizes.findLast(n=>n<pt-.01)]]){
        bar.querySelector('.tft-'+key).disabled=!state.canSetFontSize||!value;
        actions[key]=()=>send('fontSize',value+'pt');
      }
      bar.hidden=false;
      const top=box.top-bar.offsetHeight-8;
      bar.style.top=Math.max(box.min,Math.min(top<box.min?box.bottom+8:top,innerHeight-bar.offsetHeight-8))+'px';
      bar.style.left=Math.max(8,Math.min(box.left,innerWidth-bar.offsetWidth-8))+'px';
    },
  };
}
