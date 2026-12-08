import {getLanguage,localize,t} from './i18n.mjs';
import {listTexTemplates,texTemplateCard} from './tex-templates.mjs';
import {listProjectTemplates,loadProjectTemplate} from '../project/project-templates.mjs';

export function installTemplatePicker({createDocument,createProject,onClose}) {
  const dialog=document.createElement('dialog');
  dialog.id='template-picker';
  dialog.className='template-picker';
  dialog.setAttribute('aria-labelledby','template-picker-title');
  const title=document.createElement('h2');
  title.id='template-picker-title';
  title.dataset.zh='模板';title.dataset.en='Templates';
  const documents=document.createElement('div');
  documents.className='template-grid';
  const projectTitle=document.createElement('h3');
  projectTitle.dataset.zh='工程模板';projectTitle.dataset.en='Project templates';
  const projects=document.createElement('div');
  projects.id='project-templates';projects.className='template-grid';
  const status=document.createElement('p');
  status.setAttribute('role','status');status.hidden=true;
  const close=document.createElement('button');
  close.type='button';close.dataset.templateClose='';
  close.dataset.zh='关闭';close.dataset.en='Close';
  close.onclick=()=>{if(!busy)finish();};
  dialog.append(title,documents,projectTitle,projects,status,close);
  document.body.append(dialog);

  let busy=false;
  function report(error) {
    status.textContent=String(error?.message??error??'');
    status.hidden=!status.textContent;
  }
  async function run(action) {
    if(busy)return;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    report('');
    try {await action();}
    catch(error){if(error?.name!=='AbortError')report(error);}
    finally {busy=false;dialog.setAttribute('aria-busy','false');}
  }
  function render() {
    dialog.lang=getLanguage();
    localize(dialog);
    documents.replaceChildren(...listTexTemplates().map(template=>texTemplateCard(template,
      ()=>run(async()=>createDocument(await template.loadSource())))));
    void listProjectTemplates().then(catalog=>{
      if(!dialog.open)return;
      projects.replaceChildren(...catalog.map(template=>texTemplateCard({...template,cover:template.preview},
        ()=>run(()=>createProject(()=>loadProjectTemplate(template.id))))));
    }).catch(error=>{if(dialog.open)report(error);});
  }
  function show() {
    if(dialog.open)return;
    report('');
    dialog.showModal();
    render();
    close.focus();
  }
  function finish() {
    if(!dialog.open)return;
    dialog.close();
    onClose?.();
  }
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.isComposing)return;
    event.preventDefault();event.stopPropagation();
    if(!busy)finish();
  });
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)finish();});
  return {get open(){return dialog.open;},show,finish,report,relocalize:()=>{if(dialog.open)render();}};
}
