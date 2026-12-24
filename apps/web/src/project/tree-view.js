import {t} from '../ui/i18n.mjs';
import {icon} from '../editor/icons.js';

function texIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('tex-file-icon');
  [['T', 1.5, 16, 14], ['E', 9, 20, 9.5], ['X', 14.5, 16, 14]].forEach(([character, x, y, size]) => {
    const text = document.createElementNS(svg.namespaceURI, 'text');
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(y));
    text.setAttribute('font-size', String(size));
    text.setAttribute('font-family', "Georgia,'Times New Roman',serif");
    text.setAttribute('font-weight', '700');
    text.setAttribute('fill', 'currentColor');
    text.textContent = character;
    svg.append(text);
  });
  return svg;
}

function fileIcon(kind) {
  if (kind === 'tex') return texIcon();
  if (kind === 'bib') return icon('citation');
  if (kind === 'image') return icon('image');
  return icon('sourceFile');
}

export function installProjectTree({tree,panel,expanded,activate,run}){
  let signature='';const buttons=new Map();
  function clear(empty){tree.replaceChildren(empty);buttons.clear();signature='';}
  function render(project,selected=project.activeFileId){
    const next=JSON.stringify([project.directories,[...project.files.values()].map(file=>[file.id,file.path,file.kind])]);
    if(next!==signature){
      const focusKey=tree.contains(document.activeElement)?document.activeElement.dataset.focusKey:null,scroll=panel.scrollTop;
      tree.replaceChildren();buttons.clear();
      function append(node,parent){for(const child of node.children){
        if(child.kind==='directory'){
          const details=document.createElement('details'),summary=document.createElement('summary');
          details.open=expanded.has(child.path);summary.textContent=child.name;summary.title=child.path;summary.dataset.path=child.path;summary.dataset.focusKey='directory:'+child.path;summary.setAttribute('aria-haspopup','menu');
          details.ontoggle=()=>{if(details.isConnected)details.open?expanded.add(child.path):expanded.delete(child.path);};
          details.append(summary);parent.append(details);append(child,details);
        }else{
          const button=document.createElement('button');button.type='button';button.onclick=()=>run(()=>activate(child.fileId));button.className='project-file';button.dataset.path=child.path;button.dataset.fileId=child.fileId;button.dataset.focusKey='file:'+child.fileId;button.setAttribute('aria-haspopup','menu');
          const iconWrap=document.createElement('span');iconWrap.className='project-file-icon';iconWrap.setAttribute('aria-hidden','true');iconWrap.append(fileIcon(child.kind));
          const name=document.createElement('span');name.className='project-file-name';name.textContent=child.name;
          button.append(iconWrap,name);button.nameNode=name;
          button.draggable=project.file(child.fileId).kind==='tex';button.ondragstart=event=>{event.dataTransfer.setData('application/x-lineae-file',child.fileId);event.dataTransfer.effectAllowed='copy';};
          parent.append(button);buttons.set(child.fileId,button);
        }
      }}
      append(project.tree,tree);signature=next;
      if(focusKey)[...tree.querySelectorAll('[data-focus-key]')].find(node=>node.dataset.focusKey===focusKey)?.focus({preventScroll:true});panel.scrollTop=scroll;
    }
    for(const file of project.files.values()){
      const button=buttons.get(file.id);if(!button)continue;
      const label=file.path.split('/').at(-1)+(file.dirty?' ●':'')+(file.missing||file.externalChanged?' ⚠':'');
      if(button.nameNode&&button.nameNode.textContent!==label)button.nameNode.textContent=label;
      button.setAttribute('aria-current',String(file.id===selected));
      button.setAttribute('aria-label',file.path+(file.missing?' · '+t('磁盘文件缺失','Missing on disk'):file.externalChanged?' · '+t('磁盘文件已改变','Changed on disk'):''));
      button.title=file.path+(file.missing?' · '+t('磁盘文件缺失','Missing on disk'):file.externalChanged?' · '+t('磁盘文件已改变','Changed on disk'):'');
    }
  }
  return {clear,render,invalidate(){signature='';}};
}
