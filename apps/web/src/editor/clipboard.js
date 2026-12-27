import { EditorSelection } from '@codemirror/state';
import {proseInput} from './prose-input.js';
import { DOMSerializer } from '@tiptap/pm/model';
import { enterEmptyOperatorBody } from './math-node.js';

let internalClipboard = null;

function selectedMath(field) {
  return field.selection.ranges.map(range => field.getValue(range)).join('');
}

function richSelection(editor) {
  const { from, to } = editor.state.selection;
  if (from === to) return null;
  const text = editor.state.doc.textBetween(from,to,'\n',node => node.attrs?.latex ?? '');
  const container = document.createElement('div');
  container.append(DOMSerializer.fromSchema(editor.state.schema)
    .serializeFragment(editor.state.selection.content().content));
  return {
    from,
    to,
    text,
    html: container.innerHTML,
    json: editor.state.selection.content().content.toJSON(),
  };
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
    const info = richSelection(editor);
    if (!info) return false;
    const {doc: docBefore, selection: selectionBefore} = editor.state;
    await writeRich(info);
    internalClipboard = {...info,time:Date.now()};
    if (cut) {
      if(generation!==getGeneration()||!canEdit()||editor.state.doc!==docBefore||!editor.state.selection.eq(selectionBefore))return false;
      return editor.chain().focus().setMeta('uiEvent','cut').deleteRange({from:info.from,to:info.to}).run();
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
    const lines = text.replace(/\r\n?/g,'\n').split('\n');
    if(editor.state.selection.$from.parent.type.spec.code)
      return pasteContent([{type:'text',text:lines.join('\n')}]);
    const content = [];
    lines.forEach((line,index) => {
      if (index) content.push({type:'hardBreak'});
      if (!line) return;
      for(const part of proseInput(editor.schema,line))content.push(part.toJSON());
    });
    return content.length>0&&pasteContent(content);
  }

  function mergeHtml(html) {
    const document = new DOMParser().parseFromString(html,'text/html');
    for (const element of document.body.querySelectorAll('[style]')) element.removeAttribute('style');
    for (const element of [...document.body.querySelectorAll('font')]) element.replaceWith(...element.childNodes);
    return document.body.innerHTML;
  }

  function mergeJson(nodes) {
    const keep = new Set(['bold','italic','underline','strike']);
    const visit = node => {
      if (Array.isArray(node.marks)) node.marks = node.marks.filter(mark => keep.has(mark.type));
      node.content?.forEach(visit);
      return node;
    };
    return nodes.map(visit);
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
    const {html,text} = await read();
    if (editor.state.doc!==doc || !editor.state.selection.eq(selection) || generation!==getGeneration() || !canEdit()) return false;
    if (mode === 'text'||selection.$from.parent.type.spec.code) {
      if (!text) return false;
      return insertPlain(text);
    }
    const internal = internalClipboard && (
      (text && internalClipboard.text === text) ||
      (!text && html && internalClipboard.html === html)
    ) ? internalClipboard : null;
    if (internal) {
      const json = mode === 'merge' ? mergeJson(structuredClone(internal.json)) : internal.json;
      return pasteContent(json);
    }
    if (mode === 'merge' && html) {
      return pasteContent(mergeHtml(html));
    }
    if (html) {
      return pasteContent(html);
    }
    if (!text) return false;
    return insertPlain(text);
  }

  return {copy, cut: () => copy({cut:true}), paste};
}
