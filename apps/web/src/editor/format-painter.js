const markNames = ['bold','italic','underline','strike','code','subscript','superscript','smallcaps','boxed'];
const paragraphAttributes = ['align','indent','indentLevel','explicitIndent'];

export function installFormatPainter(editor,{button,getField = () => null,prepareCapture,applyNative} = {}) {
  let captured = null;
  let armed = false;
  let sticky = false;
  let applying = false;
  let dragging=false,extending=false,pending=false,frame=0;

  function setArmed(value) {
    armed = value;
    if (!value) {
      captured = null;
      dragging=extending=pending=false;
      cancelAnimationFrame(frame);
      frame=0;
    }
    button?.setAttribute('aria-pressed',String(value));
    document.body.classList.toggle('format-painter-active',value);
  }

  function capture() {
    const marks = [];
    for (const name of markNames) {
      if (!editor.isActive(name)) continue;
      marks.push({name,attrs:{...editor.getAttributes(name)}});
    }
    const textStyle = {...editor.getAttributes('textStyle')};
    // Named xcolor wrappers carry their resolved colour in latexStyle.
    // Copy the colour only, never a source wrapper or its original owner.
    for(const style of editor.getAttributes('latexStyle').stack??[]){
      const name=/^\\(?:textcolor|colorbox)\{([\w-]+)\}\{$/.exec(style.before)?.[1];
      for(const attr of ['color','backgroundColor']){
        if(!/^#[\da-f]{6}$/i.test(style[attr]??''))continue;
        textStyle[attr]=style[attr];
        textStyle[attr+'Name']=name??null;
      }
    }
    const paragraph = {};
    const current = editor.getAttributes('paragraph');
    for (const key of paragraphAttributes) {
      if (Object.hasOwn(current,key)) paragraph[key] = current[key];
    }
    captured = {marks,textStyle,paragraph};
    return captured;
  }

  function apply() {
    if (!captured || applying) return false;
    const field = getField();
    if (field) return false;
    applying = true;
    try {
      const nativeResult=applyNative?.(captured);
      if(nativeResult!=null){
        if(nativeResult&&!sticky)setArmed(false);
        return nativeResult;
      }
      const chain = editor.chain().focus();
      chain.unsetAllMarks();
      for (const mark of captured.marks) chain.setMark(mark.name,mark.attrs);
      if (Object.keys(captured.textStyle).length) chain.setMark('textStyle',captured.textStyle);
      if (Object.keys(captured.paragraph).length) chain.updateAttributes('paragraph',captured.paragraph);
      const changed = chain.run();
      if (changed && !sticky) setArmed(false);
      return changed;
    } finally {
      applying = false;
    }
  }

  function activate(event) {
    if (armed) {
      if (event?.detail >= 2) { sticky = true; return; }
      setArmed(false);
      return;
    }
    if(prepareCapture?.()===false)return;
    capture();
    sticky = event?.detail >= 2;
    setArmed(true);
  }

  // A drag or Shift selection publishes many intermediate ranges.
  // Apply once to the final range, while a normal selection remains immediate.
  const onSelection = ({transaction}) => {
    if(!armed||applying)return;
    if(transaction.docChanged){pending=false;return;}
    pending=!editor.state.selection.empty;
    finish();
  };
  function finish(){
    if(!pending||dragging||extending||frame)return;
    pending=false;
    if(armed&&!editor.state.selection.empty)apply();
  }
  const down=event=>{if(armed&&event.button===0)dragging=true;};
  // DOM selectionchange can arrive after pointerup or the final keyup.
  const settle=()=>{
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=requestAnimationFrame(()=>{frame=0;finish();});
    });
  };
  const up=()=>{if(dragging){dragging=false;settle();}};
  const release=event=>{if(extending&&event.key==='Shift'){extending=false;settle();}};
  const cancel=()=>{if(armed)setArmed(false);};
  const onKey = event => {
    if(armed&&event.shiftKey&&editor.view.dom.contains(event.target))extending=true;
    if (event.key !== 'Escape' || !armed) return;
    event.preventDefault();
    setArmed(false);
  };
  editor.on('selectionUpdate',onSelection);
  editor.view.dom.addEventListener('pointerdown',down,true);
  document.addEventListener('pointerup',up,true);
  document.addEventListener('pointercancel',cancel,true);
  document.addEventListener('keyup',release,true);
  document.addEventListener('keydown',onKey,true);

  return {
    activate,
    cancel: () => setArmed(false),
    apply,
    get active() { return armed; },
    destroy() {
      editor.off('selectionUpdate',onSelection);
      editor.view.dom.removeEventListener('pointerdown',down,true);
      document.removeEventListener('pointerup',up,true);
      document.removeEventListener('pointercancel',cancel,true);
      document.removeEventListener('keyup',release,true);
      document.removeEventListener('keydown',onKey,true);
      setArmed(false);
    },
  };
}
