import {footnoteParts} from '../../latex/inline.mjs';
import {footnoteFormula} from '../editor/footnote-math.js';
import {t} from './i18n.mjs';

// Keep the draft outside the disposable pagination layers. Accepting the
// argument inserts one node in one transaction, cancelling writes nothing.
export function editPageFootnote({editor,page,native,commit}){
  const caret=native?document.querySelector('.native-tex-caret:not([hidden])'):null;
  const anchor=caret?.getBoundingClientRect()??editor.view.coordsAtPos(editor.state.selection.head);
  const sheet=caret?.closest('.native-tex-page')??Array.from(page.querySelectorAll('.document-sheet'))
    .find(el=>{
      const box=el.getBoundingClientRect();
      return anchor.top>=box.top-1&&anchor.top<box.bottom;
    });
  const host=sheet?.matches('.native-tex-page')?sheet:page;
  const input=document.createElement('input');
  input.dir='auto';
  input.className='page-footnote-input';
  input.type='text';
  input.autocomplete='off';
  input.setAttribute('aria-label',t('脚注内容','Footnote text'));
  input.placeholder=input.getAttribute('aria-label');
  const frame=host.getBoundingClientRect(),bounds=sheet?.getBoundingClientRect()??frame;
  const scale=frame.width/host.offsetWidth||1;
  input.style.top=(bounds.bottom-frame.top)/scale+'px';
  const preview=document.createElement('div');
  preview.className='page-footnote-preview';
  preview.setAttribute('aria-hidden','true');
  preview.style.top=input.style.top;
  host.append(preview,input);
  return new Promise(resolve=>{
    let closed=false;
    function finish(accept,restore){
      if(closed)return;
      closed=true;
      if(accept&&input.value&&!commit(input.value)){
        closed=false;
        input.setCustomValidity(t('无法安全插入脚注，请先复制内容。','Cannot insert safely. Copy the note before closing.'));
        input.focus({preventScroll:true});
        input.reportValidity();
        return;
      }
      preview.remove();
      input.remove();
      if(restore&&!native){
        editor.view.focus();
        editor.view.dispatch(editor.state.tr.scrollIntoView());
      }
      resolve();
    }
    input.addEventListener('keydown',event=>{
      if(event.isComposing||event.keyCode===229)return;
      if(event.key==='Enter'||event.key==='Escape'){
        event.preventDefault();
        finish(event.key==='Enter',true);
      }else if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'){
        finish(true,true);
        return;
      }
      event.stopPropagation();
    });
    input.addEventListener('input',event=>{
      input.setCustomValidity('');
      if(event.isComposing)return;
      const parts=footnoteParts(input.value);
      preview.replaceChildren();
      if(!parts.some(part=>part.latex))return;
      for(const part of parts){
        preview.append(part.text?.replaceAll('\\$','$') ?? footnoteFormula(part) ?? part.source);
      }
    });
    input.addEventListener('blur',()=>finish(true,false));
    input.focus({preventScroll:true});
    input.scrollIntoView({block:'nearest',inline:'nearest'});
  });
}
