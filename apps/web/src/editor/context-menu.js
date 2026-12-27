import { DOMSerializer } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { isInTable, selectedRect } from '@tiptap/pm/tables';
import { icon } from './icons.js';
import { promptDialog, askText } from './dialog.js';
import { toggleDisplayStyle } from './math-node.js';
import { startImageCrop, editTikzVisual } from './image-node.js';
import { tikzLooksCircuit } from '../../latex/images.mjs';
import { deleteTableKeepingScroll, isResizableGrid } from './table-utils.js';
import { distributeGridColumns } from '../../latex/table-styles.mjs';
import { popIn } from '../ui/motion.mjs';
import { localizeText, t } from '../ui/i18n.mjs';

function selectedMath(context) {
  const ranges = context.field.selection.ranges;
  return ranges.map(range => context.field.getValue(range)).join('');
}

function selectedImageRange(editor) {
  const selection = editor.state.selection;
  if (selection.empty || selection.node) return null;
  const images = [];
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === 'documentImage' && offset < selection.to && offset + node.nodeSize > selection.from) {
      images.push({ node, position: offset });
    }
  });
  return images.length >= 2 ? { images, from: selection.from, to: selection.to } : null;
}

async function copySelection(context, cut) {
  const { editor, field } = context;
  if (field) {
    const selected = selectedMath(context);
    const value = field.value;
    const selection = structuredClone(field.selection);
    await navigator.clipboard.writeText(selected);
    if (cut && field.isConnected && field.value === value) {
      field.selection = selection;
      field.executeCommand(['insert', '']);
    }
    return;
  }
  const { state } = editor;
  const { from, to } = state.selection;
  const text = state.doc.textBetween(from, to, '\n', node => node.attrs.latex ?? '');
  const container = document.createElement('div');
  container.append(DOMSerializer.fromSchema(state.schema).serializeFragment(state.selection.content().content));
  if (navigator.clipboard.write && window.ClipboardItem) {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'text/html': new Blob([container.innerHTML], { type: 'text/html' }),
    })]);
  } else await navigator.clipboard.writeText(text);
  if (cut && editor.state.doc.eq(state.doc)) editor.chain().focus().deleteRange({ from, to }).run();
}

function contextCommandGroups(context) {
  const { editor, field, imagePosition = null, actions, multiImages } = context;
  const image=imagePosition!==null||Boolean(multiImages);
  const prose=!field&&!image;
  const code=prose&&editor.isActive('codeBlock');
  const list=prose&&editor.isActive('listItem');
  const heading=prose&&editor.isActive('heading');
  const contents=prose&&editor.isActive('tableOfContents');
  const text=prose&&!code&&!contents&&editor.state.selection.$from.parent.inlineContent;
  const table = prose && isInTable(editor.state) && selectedRect(editor.state).table;
  const grid = Boolean(table && isResizableGrid(table.attrs));
  const columns = grid && distributeGridColumns(table.attrs.columns);
  const imageNode = imagePosition !== null ? editor.state.doc.nodeAt(imagePosition) : null;
  const tikzSource = imageNode?.attrs?.tikzSource ?? null;
  const circuitTikz = Boolean(tikzSource) && (imageNode.attrs.tikzEditor === 'circuit' ||
    (!imageNode.attrs.tikzEditor && tikzLooksCircuit(tikzSource)));
  const selectionEmpty = field ? field.selection.ranges.every(([from, to]) => from === to) : editor.state.selection.empty;
  const specific=[
    {id:'list-indent',icon:'indentIncrease',labels:['列表降一级','Indent list item'],visible:list,
      enabled:list&&actions.canIndent(),run:actions.indent},
    {id:'list-outdent',icon:'indentDecrease',labels:['列表升一级','Outdent list item'],visible:list,
      run:()=>editor.chain().focus().liftListItem('listItem').run()},
    {id:'list-marker',icon:'numberedList',labels:['切换标记','Cycle marker'],visible:list,run:actions.marker},
    {id:'code-language',icon:'code',labels:['设置代码语言','Set code language'],
      visible:code&&!/^\\begin\{verbatim\*?\}/.test(editor.getAttributes('codeBlock').listingSource??''),run:actions.language},
    {id:'copy-code',icon:'copy',labels:['复制代码','Copy code'],visible:code,
      run:()=>navigator.clipboard.writeText(editor.state.selection.$from.parent.textContent)},
    {id:'quote-exit',icon:'exit',labels:['移出引用','Lift from quote'],
      visible:text&&editor.isActive('blockquote')&&!editor.getAttributes('blockquote').environmentSource,
      run:()=>editor.chain().focus().lift('blockquote').run()},
    {id:'math-frac',icon:'frac',labels:['分式','Fraction'],visible:Boolean(field),run:()=>actions.formula('frac',field)},
    {id:'math-root',icon:'sqrt',labels:['根式','Square root'],visible:Boolean(field),run:()=>actions.formula('sqrt',field)},
    {id:'image-tools',icon:'image',labels:['图片工具','Image tools'],visible:image,run:()=>actions.ribbon('image')},
    {id:'table-tools',icon:'table',labels:['表格工具','Table tools'],visible:Boolean(table),run:()=>actions.ribbon('table')},
    {id:'column-tools',icon:'columns',labels:['分栏设置','Column layout'],visible:prose&&editor.isActive('multiColumn'),run:()=>actions.ribbon('layout')},
    {id:'theorem-tools',icon:'theorem',labels:['定理与证明','Theorems and proofs'],visible:prose&&editor.isActive('theoremBlock'),run:()=>actions.ribbon('insert')},
    {id:'convert-tied-spaces',icon:'replaceAll',labels:['将选中的不换行空格转为普通空格','Convert selected nonbreaking spaces to ordinary spaces'],
      visible:text && !selectionEmpty && editor.view.dom.hasAttribute('data-lua-document') &&
        editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to).includes('\u00a0'),
      run:()=>{
        const {state,view}=editor,{from,to}=state.selection,tr=state.tr;
        const space=state.schema.marks.textCommand.create({name:'space'});
        state.doc.nodesBetween(from,to,(node,pos,parent)=>{
          if(!node.isText||parent.type.spec.code||node.marks.some(m=>m.type.spec.code))return;
          for(let i=Math.max(0,from-pos);i<Math.min(node.nodeSize,to-pos);i++){
            if(node.text[i]==='\u00a0')tr.replaceWith(pos+i,pos+i+1,state.schema.text(' ',space.addToSet(node.marks)));
          }
        });
        if(tr.docChanged)view.dispatch(tr);
      }},
    ...[['addRowAfter','在下方插入矩阵行','Insert matrix row'], ['addColumnAfter','在右侧插入矩阵列','Insert matrix column'],
      ['removeRow','删除矩阵行','Delete matrix row'], ['removeColumn','删除矩阵列','Delete matrix column']].map(([id,zh,en]) => ({
        id, labels:[zh,en],icon:({addRowAfter:'row',addColumnAfter:'column',removeRow:'removeRow',removeColumn:'removeColumn'})[id], visible:Boolean(field?.value.match(/\\begin\{(?:[pbBvV]?matrix|array|cases)/)),
        run:()=>{field.focus();field.executeCommand(id);},
      })),
    ...[
      ['pmatrix','圆括号','Parentheses'], ['bmatrix','方括号','Brackets'], ['Bmatrix','花括号','Braces'],
      ['vmatrix','单竖线','Bars'], ['Vmatrix','双竖线','Double bars'], ['matrix','无括号','None'],
    ].map(([target,zh,en]) => ({
      id:'matrix-'+target, labels:[zh,en],
      visible:Boolean(field?.value.match(/\\begin\{(?:[pbBvV]?matrix)\}/)),
      run:()=>{
        // Operate on the matrix containing the caret, not the first source match.
        // This preserves sibling/nested matrices and the math editor's selection.
        field.focus();
        const previous=field.value;
        if(field.executeCommand(['setEnvironment',target])) {
          // MathLive 0.108 can retain the old verbatim environment source after
          // changing its array model. Re-serialize that model before persisting.
          const updated=field.getValue('latex-expanded');
          if(updated!==previous) {
            const selection=structuredClone(field.selection);
            field.value=updated;field.selection=selection;
            field.dispatchEvent(new Event('input',{bubbles:true}));
          }
          return;
        }
        // A click on the bracket can select the whole formula. Only when there
        // is exactly one simple matrix is entering its first cell unambiguous.
        if(/^\\begin\{([pbBvV]?matrix)\}(?:(?!\\(?:begin|end)\{)[\s\S])*\\end\{\1\}$/.test(field.value)) {
          field.position=1;
          field.executeCommand(['setEnvironment',target]);
        }
      },
    })),
    { id:'matrix-custom', labels:['自定义左右括号','Custom delimiters'],
      visible:Boolean(field?.value.match(/\\begin\{(?:[pbBvV]?matrix)\}/)),
      run:async()=>{
        const left=await askText(t('左括号','Left delimiter'),'(');
        if(left===null)return;
        const right=await askText(t('右括号','Right delimiter'),')');
        if(right===null)return;
        const value=field.value;
        const match=value.match(/\\begin\{(pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix)\}([\s\S]*?)\\end\{\1\}/);
        if(!match)return;
        const next=value.slice(0,match.index)+'\\left'+left+'\\begin{matrix}'+match[2]+'\\end{matrix}\\right'+right+value.slice(match.index+match[0].length);
        field.focus();field.value=next;field.dispatchEvent(new Event('input',{bubbles:true}));
      },
    },
    { id:'display-style', labels:['切换公式显示样式','Toggle display style'], visible:Boolean(field), run:()=>{
      toggleDisplayStyle(field);
    }},
    { id:'image-crop', labels:['裁剪图片','Crop image'], icon:'crop',
      visible:!field && imagePosition !== null && !tikzSource,
      run:()=>{ startImageCrop(editor, imagePosition); },
    },
    { id:'edit-tikz', labels:['编辑 TikZ','Edit TikZ'], icon:'drawing',
      visible:!field && Boolean(tikzSource) && !circuitTikz,
      run:()=>{ editTikzVisual(editor, imagePosition); },
    },
    { id:'edit-circuitikz', labels:['编辑 CircuiTikZ','Edit CircuiTikZ'], icon:'circuit',
      visible:!field && Boolean(tikzSource) && circuitTikz,
      run:()=>{ editTikzVisual(editor, imagePosition); },
    },
  ];
  const groups=[[
    { id: 'undo', labels: ['撤销', 'Undo'], enabled: editor.can().undo(), run: () => editor.chain().focus().undo().run() },
    { id: 'redo', labels: ['重做', 'Redo'], enabled: editor.can().redo(), run: () => editor.chain().focus().redo().run() },
  ], [
    { id: 'cut', labels: ['剪切', 'Cut'], enabled: !selectionEmpty, run: () => copySelection(context, true) },
    { id: 'copy', labels: ['复制', 'Copy'], enabled: !selectionEmpty, run: () => copySelection(context, false) },
    {
      id: 'paste', labels: ['粘贴文本', 'Paste text'], enabled: Boolean(navigator.clipboard?.readText),
      run: async () => {
        const snapshot = editor.state.doc;
        const selection = editor.state.selection;
        const value=field?.value,range=field&&structuredClone(field.selection);
        const text = await navigator.clipboard.readText();
        if(!editor.state.doc.eq(snapshot)||!editor.state.selection.eq(selection))return;
        if(field&&(!field.isConnected||field.value!==value))return;
        if (field?.isConnected) {
          field.focus();
          field.selection=range;
          field.executeCommand(['insert', text]);
        } else {
          editor.view.focus();
          editor.view.pasteText(text);
        }
      },
    },
    { id: 'select-all', labels: ['全选', 'Select all'], run: () => {
      if (field) { field.focus(); field.executeCommand('selectAll'); }
      else editor.chain().focus().selectAll().run();
    }},
  ], [
    { id: 'bold', labels: ['粗体', 'Bold'], visible: text, run: () => editor.chain().focus().toggleBold().run() },
    { id: 'italic', labels: ['斜体', 'Italic'], visible: text, run: () => editor.chain().focus().toggleItalic().run() },
    { id: 'heading-number', labels: ['切换标题编号', 'Toggle heading numbering'],
      visible: heading,
      run: () => editor.chain().focus().updateAttributes('heading', { numbered: !editor.getAttributes('heading').numbered }).run(),
    },
    { id: 'heading-short-title',icon:'short', labels: ['设置短标题', 'Set short title'],
      visible: heading,
      run: async () => {
        const current = editor.getAttributes('heading').shortTitle ?? '';
        const value = await promptDialog({ title: t('短标题','Short title'), value: current });
        if (value === null) return;
        editor.chain().focus().updateAttributes('heading', { shortTitle: value.trim() || null }).run();
      },
    },
  ], [
    { id: 'heading-label', icon: 'citation', labels: ['设置标签', 'Set label'],
      visible: text&&!table&&!editor.isActive('label'),
      run: async () => {
        if (editor.isActive('heading')) {
          const current = editor.getAttributes('heading').label ?? '';
          const value = await promptDialog({ title: t('标签键','Label key'), value: current });
          if (value === null) return;
          editor.chain().focus().updateAttributes('heading', { label: value.trim() || null }).run();
        } else {
          const value = await promptDialog({ title: t('标签键','Label key'), value: '' });
          if (value === null || !value.trim()) return;
          editor.chain().focus().insertContent({ type: 'label', attrs: { key: value.trim() } }).run();
        }
      },
    },
    { id: 'edit-label', icon: 'citation', labels: ['编辑标签', 'Edit label'],
      visible: !field && editor.isActive('label'),
      run: async () => {
        const current = editor.getAttributes('label').key ?? '';
        const value = await promptDialog({ title: t('标签键','Label key'), value: current });
        if (value === null || !value.trim()) return;
        editor.chain().focus().updateAttributes('label', { key: value.trim() }).run();
      },
    },
    { id: 'description-term',icon:'desc', labels: ['编辑术语', 'Edit term'],
      visible: !field && editor.isActive('descriptionItem'),
      run: async () => {
        const current = editor.getAttributes('descriptionItem').term ?? '';
        const value = await promptDialog({ title: t('术语','Term'), value: current });
        if (value === null) return;
        editor.chain().focus().updateAttributes('descriptionItem', { term: value.trim() }).run();
      },
    },
    { id: 'insert-ref', icon: 'link', labels: ['插入引用', 'Insert reference'],
      visible: text&&!editor.isActive('ref')&&!table,
      run: async () => {
        const value = await promptDialog({ title: t('引用标签','Reference label'), value: '' });
        if (value === null || !value.trim()) return;
        editor.chain().focus().insertContent({ type: 'ref', attrs: { key: value.trim() } }).run();
      },
    },
    { id: 'edit-ref', icon: 'link', labels: ['编辑引用', 'Edit reference'],
      visible: !field && editor.isActive('ref'),
      run: async () => {
        const current = editor.getAttributes('ref').key ?? '';
        const value = await promptDialog({ title: t('引用标签','Reference label'), value: current });
        if (value === null) return;
        editor.chain().focus().updateAttributes('ref', { key: value.trim() }).run();
      },
    },
    { id: 'table-of-contents', icon: 'stylePane', labels: ['插入或删除目录', 'Insert or remove contents'],
      visible: contents||(text&&!table&&!heading&&!list&&editor.state.selection.$from.depth===1),
      run: () => {
        if (editor.isActive('tableOfContents')) editor.chain().focus().deleteSelection().run();
        else editor.chain().focus().insertContent({ type: 'tableOfContents' }).run();
      },
    },
  ], [
    { id: 'row-before', labels: ['在上方插入行', 'Insert row above'], visible: grid,
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).addRowBefore().run() },
    { id: 'row-after', labels: ['在下方插入行', 'Insert row below'], visible: Boolean(table),
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).addRowAfter().run() },
    { id: 'column-before', labels: ['在左侧插入列', 'Insert column left'], visible: grid,
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).addColumnBefore().run() },
    { id: 'column-after', labels: ['在右侧插入列', 'Insert column right'], visible: Boolean(table),
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).addColumnAfter().run() },
    { id: 'distribute-columns', labels: ['等分列宽', 'Distribute columns'], visible: Boolean(columns),
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).command(({state,tr})=>{
        if(!isInTable(state))return false;
        const {tableStart,table:current}=selectedRect(state);
        if(current!==table)return false;
        closeHistory(tr).setNodeAttribute(tableStart-1,'columns',columns);
        return true;
      }).run() },
    { id: 'delete-row', labels: ['删除行', 'Delete row'], visible: Boolean(table),
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).deleteRow().run() },
    { id: 'delete-column', labels: ['删除列', 'Delete column'], visible: Boolean(table),
      run: () => editor.chain().focus(undefined,{scrollIntoView:false}).deleteColumn().run() },
    { id: 'delete-table', labels: ['删除表格', 'Delete table'], visible: Boolean(table),
      run: () => deleteTableKeepingScroll(editor) },
  ], [
    { id: 'delete-formula', labels: ['删除公式', 'Delete formula'], visible: Boolean(field), run: () => {
      const position = field.closest('[data-math-view]')?.getMathPosition();
      if (typeof position !== 'number') return;
      const node = editor.state.doc.nodeAt(position);
      editor.chain().focus().deleteRange({ from: position, to: position + node.nodeSize }).run();
    }},
  ]];
  const [history,clipboard,format,links,cells,remove]=groups;
  return [specific,cells,clipboard,history,format,links,remove];
}

export function installContextMenu(editor, paper, language, reportError, actions) {
  const menu = document.createElement('div');
  menu.className = 'editor-context-menu';
  menu.setAttribute('role', 'menu');
  menu.tabIndex = -1;
  menu.hidden = true;
  document.body.append(menu);
  let activeField = null, openingAnimation = null;

  function close(restoreFocus = false) {
    menu.hidden = true;
    if (restoreFocus) {
      if (activeField?.isConnected) activeField.focus();
      else editor.view.focus();
    }
  }
  paper.addEventListener('mousedown', event => {
    if (event.button !== 2) return;
    if (event.composedPath().some(element => element?.tagName === 'MATH-FIELD')) return;
    if (!event.target.closest?.('figure.document-image')||!selectedImageRange(editor)) return;
    // Keep the multi-image range when the user opens the context menu on it.
    event.preventDefault();
    event.stopPropagation();
  }, true);
  paper.addEventListener('contextmenu', event => open(event), true);
  // A native sheet already resolved its pointer through the displayed
  // geometry. Never reinterpret those coordinates on the hidden DOM.
  function open(event, resolved=false, resolvedFigure=null, zoom=1) {
    if(event.target.closest?.('.inline-block-source,.cm-editor,textarea,input,select,[contenteditable=true]:not(.ProseMirror)') &&
       !event.composedPath().some(e=>e?.tagName==='MATH-FIELD'))return;
    const blockCommands=event.target.closest?.('[data-raw],[data-raw-inline]')?.sourceBlockCommands?.();
    event.preventDefault();
    event.stopPropagation();
    activeField = event.composedPath().find(element => element?.tagName === 'MATH-FIELD') ?? null;
    let imagePosition = null;
    const figure=resolvedFigure??event.target?.closest?.('figure.document-image');
    let multiImages=figure&&!activeField ? selectedImageRange(editor) : null;
    if (!activeField && !blockCommands) {
      if (figure) {
        try {
          const position = editor.view.posAtDOM(figure, 0);
          const node = editor.state.doc.nodeAt(position);
          if (node?.type.name === 'documentImage') {
            imagePosition = position;
            // Right-clicking inside a multi-image selection must not collapse it.
            if (!multiImages?.images.some(item=>item.position===position)){
              multiImages=null;
              editor.commands.setNodeSelection(position);
            }else imagePosition=null;
          }
        } catch {}
      }
      if (!multiImages) {
        if (!resolved && imagePosition === null) {
          const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
          const { from, to } = editor.state.selection;
          if (hit && (hit.pos < from || hit.pos > to || editor.state.selection.node?.type.name==='documentImage')) editor.commands.setTextSelection(hit.pos);
        }
      }
    }
    menu.replaceChildren();
    menu.scrollTop=0;
    const groups = blockCommands ? [blockCommands] : contextCommandGroups({ editor, field: activeField, imagePosition, multiImages, actions });
    for (const commands of groups) {
      const visible = commands.filter(command => command.visible !== false);
      if (!visible.length) continue;
      if (menu.childElementCount) {
        const divider = document.createElement('div');
        divider.setAttribute('role', 'separator');
        menu.append(divider);
      }
      for (const command of visible) {
        const control = document.createElement('button');
        control.type = 'button';
        control.setAttribute('role', 'menuitem');
        control.dataset.command = command.id;
        control.tabIndex = -1;
        const label = document.createElement('span');
        label.textContent = localizeText(command.labels[0], command.labels[1], language.value);
        control.append(label);
        control.prepend(icon(command.icon ?? (command.id.startsWith('delete') || command.id.startsWith('remove') ? 'delete' :
          command.id.toLowerCase().includes('column') ? 'column' : command.id.toLowerCase().includes('row') ? 'row' : command.id)));
        const shortcut={cut:'X',copy:'C',paste:'V','select-all':'A',bold:'B',italic:'I'}[command.id];
        if(shortcut){
          const hint=document.createElement('kbd');
          hint.textContent=(/Mac/.test(navigator.platform)?'⌘':'Ctrl+')+shortcut;
          control.append(hint);
        }
        const paperCrop=resolvedFigure && command.id==='image-crop';
        control.disabled = command.enabled === false || Boolean(paperCrop && !resolvedFigure.nativeCrop);
        control.addEventListener('mousedown', event => event.preventDefault());
        control.addEventListener('click', async () => {
          close();
          try {
            if(paperCrop)resolvedFigure.nativeCrop?.(zoom);
            else await command.run();
          }
          catch (error) {
            reportError(localizeText('操作未完成。剪贴板操作也可使用 Ctrl+C、Ctrl+X 或 Ctrl+V。',
              'The action could not finish. You can also use Ctrl+C, Ctrl+X or Ctrl+V.', language.value));
          }
        });
        menu.append(control);
      }
    }
    // Reopening during the previous scale animation must measure the full menu.
    openingAnimation?.cancel();
    menu.hidden = false;
    const bounds = menu.getBoundingClientRect();
    const left = event.clientX + bounds.width + 8 <= window.innerWidth ? event.clientX : event.clientX - bounds.width;
    const top = event.clientY + bounds.height + 8 <= window.innerHeight ? event.clientY : event.clientY - bounds.height;
    menu.style.left = Math.max(8, Math.min(left, window.innerWidth - bounds.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8)) + 'px';
    openingAnimation = popIn(menu, { prefersReducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false });
    menu.focus({ preventScroll: true });
  }
  menu.addEventListener('keydown', event => {
    const controls = [...menu.querySelectorAll('button:not(:disabled)')];
    const index = controls.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const forward = event.key === 'ArrowDown';
      let next = (index + (forward ? 1 : -1) + controls.length) % controls.length;
      if (event.key === 'Home' || (index < 0 && forward)) next = 0;
      if (event.key === 'End' || (index < 0 && event.key === 'ArrowUp')) next = controls.length - 1;
      controls[next]?.focus();
    }
    if (event.key === 'Tab') close();
  });
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) close(); }, true);
  document.addEventListener('click', event => {
    if (menu.hidden) return;
    const inside = menu.contains(event.target);
    if (!inside || !event.target.closest?.('[role="menuitem"]')) close(inside);
  }, true);
  window.addEventListener('resize', () => close());
  document.addEventListener('scroll', event => { if (!menu.contains(event.target)) close(); }, true);
  return (event,figure,zoom)=>open(event,true,figure,zoom);
}
