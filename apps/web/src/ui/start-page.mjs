import {icon} from '../editor/icons.js';
import {getLanguage,t} from './i18n.mjs';
import {listDocumentTemplates} from './start-templates.mjs';

export function installStartPage({createDocument,openFile,importFile,openProject,createProject,onClose,onShow}) {
  const dialog = document.createElement('dialog');
  dialog.id = 'start-page';
  dialog.className = 'start-page';
  dialog.setAttribute('aria-labelledby','start-page-title');

  const identity = document.createElement('div');
  identity.className = 'start-identity';
  const logo = document.createElement('img');
  logo.src = './assets/brand/lineae-logo.png';
  logo.alt = '';
  const title = document.createElement('h1');
  title.id = 'start-page-title';
  title.textContent = 'Lineae';
  identity.append(logo,title);

  const actions = document.createElement('div');
  actions.className = 'start-actions';
  const actionsTitle = document.createElement('h2');
  actions.append(actionsTitle);
  const controls = [];
  function button(parent, key, glyph, zh, en, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.dataset.startAction = key;
    const label = document.createElement('span');
    if(glyph)node.append(icon(glyph));
    node.append(label);
    node.addEventListener('click',action);
    parent.append(node);
    controls.push({node,label,zh,en});
    return node;
  }
  const blank = button(actions,'blank','sourceFile','新建空白文档','Blank document',()=>run(createDocument));
  let filePicker;
  function pickFile() {
    filePicker?.remove();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.tex';
    input.hidden = true;
    const clear = ()=>{input.remove();if(filePicker===input)filePicker=undefined;};
    input.addEventListener('cancel',clear,{once:true});
    input.addEventListener('change',()=>{
      const file=input.files[0];
      clear();
      if(file&&dialog.open)void run(()=>importFile(file));
    },{once:true});
    dialog.append(input);
    filePicker=input;
    input.click();
  }
  button(actions,'file','folderOpen','打开 .tex','Open .tex',()=>run(()=>openFile(pickFile)));
  button(actions,'project','folder','打开工程','Open project',()=>run(openProject));
  button(actions,'new-project','folderPlus','新建工程','New project',()=>run(createProject));

  const library = document.createElement('section');
  library.className = 'start-library';
  library.setAttribute('aria-labelledby','start-library-title');
  const libraryTitle = document.createElement('h2');
  libraryTitle.id = 'start-library-title';
  const templates = document.createElement('div');
  templates.className = 'start-templates';
  const empty = document.createElement('p');
  empty.className = 'start-library-empty';
  empty.append(icon('layout'),document.createElement('span'));
  library.append(libraryTitle,templates,empty);

  const main = document.createElement('div');
  main.className = 'start-content';
  main.append(actions,library);
  const bottom = document.createElement('footer');
  bottom.className = 'start-bottom';
  const status = document.createElement('p');
  status.className = 'start-status';
  status.setAttribute('role','status');
  bottom.append(status);
  button(bottom,'back','chevronRight','返回编辑器','Back to editor',()=>close());
  dialog.append(identity,main,bottom);
  document.body.append(dialog);

  let busy = false;
  function renderTemplates() {
    const catalog = listDocumentTemplates();
    templates.replaceChildren(...catalog.map(template=>{
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'start-template';
      tile.disabled = busy;
      tile.dataset.template = template.id;
      tile.append(icon('sourceFile'),t(template.name.zh,template.name.en));
      tile.addEventListener('click',()=>run(async()=>createDocument(await template.loadSource())));
      return tile;
    }));
    empty.hidden = catalog.length>0;
  }
  function relocalize() {
    dialog.lang=getLanguage();
    actionsTitle.textContent = t('开始','Start');
    libraryTitle.textContent = t('模板库','Templates');
    empty.lastElementChild.textContent = t('暂无模板','No templates yet');
    for(const {label,zh,en} of controls)label.textContent=t(zh,en);
    if(dialog.open)renderTemplates();
  }
  function report(message) {
    status.textContent = message || '';
  }
  function setBusy(value) {
    busy = value;
    dialog.setAttribute('aria-busy',String(busy));
    for(const {node} of controls)node.disabled=busy;
    for(const tile of templates.children)tile.disabled=busy;
  }
  async function run(action) {
    if(busy)return;
    report('');
    const focused = document.activeElement;
    setBusy(true);
    try {await action();}
    catch(error){if(error?.name!=='AbortError')report(String(error?.message??error));}
    finally {
      setBusy(false);
      if(dialog.open&&focused instanceof HTMLElement)focused.focus();
    }
  }
  function show({initial=false}={}) {
    if(dialog.open)return;
    dialog.toggleAttribute('data-cold-start',initial);
    report('');
    renderTemplates();
    dialog.showModal();
    onShow?.();
    blank.focus();
  }
  function close() {
    if(!busy)finish();
  }
  function finish() {
    if(!dialog.open)return;
    filePicker?.remove();
    filePicker=undefined;
    dialog.close();
    onClose?.();
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if(!event.altKey&&!event.shiftKey&&(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='n'){
      event.preventDefault();
      void run(createDocument);
    }
  });
  relocalize();
  return {dialog,get open(){return dialog.open;},show,finish,report,relocalize};
}
