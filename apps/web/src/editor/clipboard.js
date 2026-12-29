import { EditorSelection } from '@codemirror/state';
import {plainPaste} from './prose-input.js';
import {serialize} from './latex-codec.js';
import {multipleContent, multipleRanges, replaceRanges} from './multi-selection.js';
import { Slice } from '@tiptap/pm/model';
import { enterEmptyOperatorBody } from './math-node.js';

// A matching string is not proof of origin. Keep at most the most recent
// local slice per view, and never deserialize raw commands from external HTML.
const copies = new WeakMap();

export function clipboardText({content}) {
  return content.textBetween(0,content.size,'\n\n',node =>
    node.type.spec.toText?.({node}) ?? serialize(node.toJSON()));
}

function selectedMath(field) {
  return field.selection.ranges.map(range => field.getValue(range)).join('');
}

function richSelection(view) {
  const {dom,text,slice}=view.serializeForClipboard(view.state.selection.content());
  const token=crypto.randomUUID();
  dom.firstElementChild?.setAttribute('data-lineae-copy',token);
  return {text,html:dom.innerHTML,token,slice};
}

export function localSlice(view,html,text) {
  const copy=copies.get(view);
  return copy && html?.includes('data-lineae-copy="'+copy.token+'"') &&
    (!text || text.replace(/\r\n/g,'\n')===copy.text.replace(/\r\n/g,'\n')) ? copy.slice : null;
}

// Raw nodes deliberately have no general HTML import rule. Preserve them on
// native copy/cut without making arbitrary pasted markup executable TeX.
export function copyProtected(view,event) {
  const {selection,doc}=view.state;
  if(selection.empty || !event.clipboardData || multipleRanges(view.state))return false;
  let raw=false;
  doc.nodesBetween(selection.from,selection.to,node=>{
    if(node.type.name==='rawInline'||node.type.name==='raw')raw=true;
    return !raw;
  });
  if(!raw)return false;
  const info=richSelection(view);
  event.preventDefault();
  event.clipboardData.setData('text/plain',info.text);
  event.clipboardData.setData('text/html',info.html);
  copies.set(view,info);
  if(event.type==='cut' && view.editable && !view.composing)
    view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent','cut'));
  return true;
}

async function writeText(text) {
  if (!navigator.clipboard?.writeText) throw new Error('当前浏览器不支持剪贴板写入');
  await navigator.clipboard.writeText(text);
}

async function writeRich(info) {
  if (navigator.clipboard?.write && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([info.text], { type: 'text/plain' }),
        'text/html': new Blob([info.html], { type: 'text/html' }),
      })]);
      return;
    } catch {
      // Some browsers expose ClipboardItem but reject non-text types.
    }
  }
  if(!info.text)throw new Error('当前浏览器无法写入所选内容');
  await writeText(info.text);
}

export function createClipboard(editor,{getField = () => null, getSource = () => null,getNative = () => null,getGeneration=()=>0} = {}) {
  const canEdit=()=>!editor.isDestroyed&&editor.isEditable!==false&&!editor.view.composing&&!getField()&&!getSource()?.hasFocus&&!getNative();
  const currentSource=(view,state)=>getSource()===view&&view.hasFocus&&view.state===state&&!state.readOnly&&!view.composing;
  async function copy({cut = false} = {}) {
    const generation=getGeneration();
    const source=getSource();
    if(source?.hasFocus) {
      const state=source.state;
      if(!state.selection.ranges.some(range=>range.to>range.from))return false;
      const text=state.selection.ranges.map(range=>state.sliceDoc(range.from,range.to)).join('\n');
      if(!text)return false;
      await writeText(text);
      if(cut&&(generation!==getGeneration()||!currentSource(source,state)))return false;
      if(cut)source.dispatch({...state.replaceSelection(''),userEvent:'delete.cut'});
      return true;
    }
    const native=getNative();
    if(native){
      if(native.text===null)return false;
      if(native.html)await writeRich(native);
      else await writeText(native.text);
      return cut?generation===getGeneration()&&native.cut():true;
    }
    const field = getField();
    if (field) {
      const selected = selectedMath(field);
      if (!selected) return false;
      const value = field.value;
      const selection = structuredClone(field.selection);
      await writeText(selected);
      if (cut) {
        if (generation!==getGeneration()||!field.isConnected||getField()!==field||field.readOnly||
            field.value!==value||JSON.stringify(field.selection)!==JSON.stringify(selection))return false;
        if(field.executeCommand(['insert',''])===false)return false;
        field.dispatchEvent(new Event('input',{bubbles:true}));
      }
      return true;
    }
    const {doc,selection} = editor.state;
    const ranges=multipleRanges(editor.state);
    if(!ranges && selection.empty)return false;
    const info=ranges ? multipleContent(editor.view,ranges) : richSelection(editor.view);
    await writeRich(info);
    if(info.slice)copies.set(editor.view,info);
    if (cut) {
      if(generation!==getGeneration()||!canEdit()||editor.state.doc!==doc||!editor.state.selection.eq(selection)||
         multipleRanges(editor.state)!==ranges)return false;
      if(ranges)replaceRanges(editor.view,ranges,'','cut');
      else editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent','cut').scrollIntoView());
      editor.view.focus();
    }
    return true;
  }

  async function read() {
    if (window.lineaeDesktop?.readClipboard) return window.lineaeDesktop.readClipboard();
    let html = '', text = '';
    if (navigator.clipboard?.read && window.ClipboardItem) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          for (const type of ['text/html','text/plain']) {
            if(!item.types.includes(type))continue;
            try{
              const value=await (await item.getType(type)).text();
              if(type==='text/html')html=value;else text=value;
            }catch{ /* Another representation of this item may be readable. */ }
          }
          if(html||text)return {html,text};
        }
      } catch {
        // Fall back to readText below; permissions and formats vary by browser.
      }
    }
    if (!text) {
      if (!navigator.clipboard?.readText) throw new Error('当前浏览器不支持读取剪贴板');
      text = await navigator.clipboard.readText();
    }
    return {html,text};
  }

  const pasteContent = content => editor.chain().focus().setMeta('uiEvent','paste').insertContent(content).run();
  function insertPlain(text) {
    return pasteContent(plainPaste(editor.schema,text,editor.state.selection.$from.parent).map(node=>node.toJSON()));
  }

  function mergeHtml(html) {
    const document = new DOMParser().parseFromString(html,'text/html');
    for (const element of document.body.querySelectorAll('[style]')) element.removeAttribute('style');
    for (const element of [...document.body.querySelectorAll('font')]) element.replaceWith(...element.childNodes);
    return document.body.innerHTML;
  }

  function mergeJson(nodes) {
    const keep = new Set(['bold','italic','underline','strike','typedSpace']);
    const visit = node => {
      if (Array.isArray(node.marks)) node.marks = node.marks.filter(mark => keep.has(mark.type));
      node.content?.forEach(visit);
    };
    nodes.forEach(visit);
  }

  async function paste(mode = 'keep') {
    const generation=getGeneration();
    const source=getSource();
    if(source?.hasFocus) {
      const state=source.state;
      const {text}=await read();
      if(!text||generation!==getGeneration()||!currentSource(source,state))return false;
      const lines=text.split(/\r\n?|\n/);
      let index=0;
      const changes=lines.length>1 && lines.length===state.selection.ranges.length
        ?state.changeByRange(({from,to})=>{
          const insert=lines[index++];
          return {changes:{from,to,insert},range:EditorSelection.cursor(from+insert.length)};
        }):state.replaceSelection(text);
      source.dispatch({...changes,userEvent:'input.paste'});
      return true;
    }
    const native=getNative();
    if(native){
      const {text,html}=await read();
      return generation===getGeneration()&&native.paste({text,html:mode==='text'?'':html,mode});
    }
    const field = getField();
    if (field) {
      const value=field.value,selection=JSON.stringify(field.selection);
      const {text} = await read();
      if (generation!==getGeneration() || field.readOnly || !text || !field.isConnected || field!==getField() || field.value!==value || JSON.stringify(field.selection)!==selection) return false;
      field.focus();
      enterEmptyOperatorBody(field);
      if(field.executeCommand(['insert',text])===false)return false;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    }
    const {doc,selection}=editor.state;
    const ranges=multipleRanges(editor.state);
    const {html,text} = await read();
    if (editor.state.doc!==doc || !editor.state.selection.eq(selection) || generation!==getGeneration() || !canEdit()) return false;
    if(multipleRanges(editor.state)!==ranges)return false;
    if(ranges){
      if(!text)return false;
      replaceRanges(editor.view,ranges,text,'paste');
      editor.view.focus();
      return true;
    }
    if (mode === 'text'||selection.$from.parent.type.spec.code) {
      if (!text) return false;
      return insertPlain(text);
    }
    const internal=localSlice(editor.view,html,text);
    if(internal){
      let slice=internal;
      if(mode==='merge'){
        const json=internal.toJSON();
        mergeJson(json.content);
        slice=Slice.fromJSON(editor.schema,json);
      }
      editor.view.dispatch(editor.state.tr.replaceSelection(slice).setMeta('uiEvent','paste').scrollIntoView());
      editor.view.focus();
      return true;
    }
    if (html) {
      const formatted=mode==='merge'?mergeHtml(html):html;
      if(!editor.view.pasteHTML)return pasteContent(formatted);
      const data=new DataTransfer();
      data.setData('text/html',html);
      if(text)data.setData('text/plain',text);
      editor.view.focus();
      return editor.view.pasteHTML(formatted,new ClipboardEvent('paste',{clipboardData:data}));
    }
    if (!text) return false;
    return insertPlain(text);
  }

  return {copy, cut: () => copy({cut:true}), paste};
}
