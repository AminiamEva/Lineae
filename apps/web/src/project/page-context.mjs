import {parseDocument} from '../../latex/document.mjs';
import {isUnicodeLatex} from '../../latex/packages.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {referenceFilePath} from './reference-paths.mjs';

export function projectPageContext(project,current,engine='xelatex'){
  if(isUnicodeLatex(engine)){
    const declaration=[...sourceStructure(current)].find(token=>token.topLevel && token.value==='\\documentclass');
    const local=declaration && /^\\documentclass\s*(?:\[([^\]]*)\])?\s*\{(subfiles|standalone)\}/.exec(current.slice(declaration.index));
    if(local?.[2]==='standalone')return {preamble:current};
    if(local?.[2]==='subfiles'){
      const owner=project?.file(project.activeFileId);
      const option=local[1]?.trim();
      if(option && /^(?:\/|[a-z]:|\\\\)/i.test(option))return {preamble:current,status:'unsafe-path'};
      if(!option || !/^[\p{L}\p{N}_. /-]+$/u.test(option) || option==='...'){
        return {preamble:current,status:'unresolved-context'};
      }
      const path=referenceFilePath(owner?.path,option,'subfiles');
      if(!path)return {preamble:current,status:'unsafe-path'};
      const master=project?.files?.get(path);
      const parent=master && master!==owner && !master.missing && typeof master.draft==='string' && parseDocument(master.draft)?.start;
      if(!parent || !/\\documentclass\s*(?:\[[^\]]*\])?\s*\{(?!subfiles\})[^}]+\}/.test(parent)){
        return {preamble:current,status:'unresolved-context'};
      }
      const inherited=parent.slice(0,parent.lastIndexOf('\\begin{document}'));
      return {preamble:current.slice(0,declaration.index)+inherited+current.slice(declaration.index+local[0].length),
        inheritedPath:path};
    }
  }
  if(!project||project.activeFileId===project.mainFileId)return {preamble:current};
  const master=project.file(project.mainFileId);
  const inherited=master?.draft!==undefined ? parseDocument(master.draft,{fragment:true})?.start : undefined;
  return inherited===undefined?{preamble:current}:{preamble:inherited,inheritedPath:master.path};
}

export function projectLayoutPreamble(project,current,engine) {
  return projectPageContext(project,current,engine).preamble;
}
