import {addReference,includePath,includeEdges,referenceTarget,wouldCycle} from './include-operations.mjs';
import {t} from '../ui/i18n.mjs';

export function createCompositionController(port){
  const model=()=>port.explorer()?.model;
  const editable=()=>model()&&port.fileKind()==='tex'&&!port.composing();
  function show(){
    const project=model();
    if(!project||port.composing()||!port.sourceHidden()||port.fileKind()!=='tex')return;
    if(port.session.composition?.rootId===project.activeFileId)return;
    // Native hit testing can address every typeset occurrence. Its editing
    // model keeps one owner region per file so either hit writes the same file.
    const repeated=port.nativeWorkspace?.()?'first':'all';
    const composed=port.session.compose(project,project.activeFileId,{repeated,engine:port.engine?.()});
    if(composed.issues.length){port.report(composed.issues.join('; '));return;}
    if(composed.regions.length>1)port.present(composed);
  }
  function edit(transform,ownerId){
    if(!editable())return false;
    const project=model();
    const owner=ownerId??project.activeFileId;
    if(project.file(owner).kind!=='tex')return false;
    const before=owner===project.activeFileId?port.read():project.file(owner).draft,after=transform(before);
    if(after===before)return false;
    project.edit(owner,after);
    port.replace(before,after,show,owner);
    port.explorer().changed();
    return true;
  }
  function append(id,beforePath,command='input'){
    const project=model();
    if(!project)return false;
    const file=[...project.files.values()].find(file=>file.id===id);
    if(!file||file.missing)return false;
    if(file.kind!=='tex'||wouldCycle(project,project.activeFileId,id)){
      port.report(t('该引用会形成循环','This reference would create a cycle'));return false;
    }
    return edit(text=>{
      const index=beforePath?includeEdges(text).findIndex(edge=>referenceTarget(project,edge,project.file(project.activeFileId)?.path)?.path===beforePath):-1;
      return addReference(text,includePath(project,project.activeFileId,file,command),command,index<0?undefined:index);
    });
  }
  async function request(command){
    const project=model();
    if(!project){port.explorer()?.showIncludes();return;}
    const owner=project.activeFileId;
    const answer=await port.ask(t('引用 TeX 文件路径','TeX file to include'));
    const path=answer?.trim();
    if(!path||project!==model()||project.activeFileId!==owner)return;
    const target=referenceTarget(project,{path,command},project.file(owner).path);
    if(target)append(target.id,undefined,command);
    else port.report(t('项目中没有该 TeX 文件','No such TeX file in this project'));
  }
  return {show,edit,append,request};
}
