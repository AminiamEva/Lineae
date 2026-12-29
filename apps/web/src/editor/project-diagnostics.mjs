import {dependencyCommands} from '../project/dependency-commands.mjs';
import {literalBinding,scanDependencies, resolveMetadata} from '../project/dependencies.mjs';
import {skipTrivia,groupEnd} from '../../latex/source-structure.mjs';
import {referenceAt} from '../../latex/reference-commands.mjs';
import {parseBib} from '../../bib/index.mjs';
import {stripTexComments} from '../../bib/tex-citations.mjs';

function diagnostic(from, to, severity, code, message, messageZh, detail, detailZh) {
  return {from, to, severity, code, source: 'project', message, messageZh, detail, detailZh};
}

function symbols(source) {
  const result={label:[],ref:[],cite:[],bibitem:[]};
  for(const token of dependencyCommands(source)){
    if(token.kind!=='command'||token.fromDefinition)continue;
    const keys=[];
    let kind;
    if(token.value==='\\bibitem'||token.value==='\\nocite'){
      kind=token.value==='\\bibitem'?'bibitem':'cite';
      let pos=skipTrivia(source,token.end);
      if(kind==='bibitem'&&source[pos]==='['){
        const end=groupEnd(source,pos);
        if(end<0)continue;
        pos=skipTrivia(source,end);
      }
      if(source[pos]!=='{')continue;
      const end=groupEnd(source,pos);
      if(end<0)continue;
      keys.push({from:pos+1,to:end-1,list:kind==='cite'});
    }else{
      kind=referenceAt(source,token.index,{keys})?.kind;
      if(!['ref','label','cite'].includes(kind))continue;
    }
    for(const {from,to,list} of keys){
      const raw=source.slice(from,to);
      const commented=raw.includes('%');
      const contents=commented?stripTexComments(raw):raw;
      let start=from;
      for(const part of list?contents.split(','):[contents]){
        const masked=part.trim(),offset=start+part.search(/\S|$/);
        if(masked&&!/[\\{}#]/.test(masked)){
          // Offset calculation uses the same-width mask, but the TeX key
          // joins across a comment and the next line's indentation.
          const end=offset+masked.length;
          const key=commented?source.slice(offset,end).replace(/%[^\r\n]*(?:\r\n?|\n)[ \t]*/g,''):masked;
          result[kind].push({key,from:offset,to:end});
        }
        start+=part.length+1;
      }
    }
  }
  return result;
}

function collectProjectSymbols(files, currentPath, currentSource, local, scope) {
  const labels = new Map();
  const citations = new Set();
  let incomplete = false;
  for (const file of files.values()) {
    if (file.missing) continue;
    if (file.kind === 'bib' || /\.bib$/i.test(file.path)) {
      const text = file.path === currentPath ? currentSource : file.draft ?? file.saved ?? '';
      const bib=parseBib(text);
      for(const entry of bib.entries)citations.add(entry.key);
      if(bib.diagnostics.some(d=>d.severity==='error'))incomplete=true;
      continue;
    }
    if (file.kind !== 'tex' && !/\.tex$/i.test(file.path)) continue;
    const text = file.path === currentPath ? currentSource : file.draft ?? file.saved ?? '';
    if (!text || (scope && !scope.has(file.path))) continue;
    const items=file.path===currentPath?local:symbols(text);
    for (const {key, from, to} of items.label) {
      const list = labels.get(key) ?? [];
      list.push({path: file.path, from, to});
      labels.set(key, list);
    }
    for (const {key} of items.bibitem) citations.add(key);
  }
  return {labels, citations, incomplete};
}

function caseIndex(files) {
  const index=new Map();
  for(const file of files.values()){
    if(file.missing)continue;
    const key=file.path.toLowerCase();
    index.set(key,index.has(key)?null:file);
  }
  return index;
}

export function projectDiagnostics(source, {path = 'main.tex', mainPath, files = null} = {}) {
  if (!files?.size) return [];
  const diagnostics = [];
  const main=mainPath && mainPath!==path ? files.get(mainPath) : null;
  const root=main && scanDependencies(main.draft??main.saved??'',{bareInputs:true});
  const scan=scanDependencies(source,{parent:root,bareInputs:true});
  const resolved = resolveMetadata(files, new Map([[path, scan]]));
  let folded;
  for (const dependency of resolved) {
    if (dependency.status !== 'missing' || dependency.from == null) continue;
    const expected = dependency.path;
    folded??=caseIndex(files);
    const cased=literalBinding(folded,path.toLowerCase(),{
      path:expected.toLowerCase(),command:dependency.command,
    },{graphicspath:scan.graphicspath?.map(dir=>dir.toLowerCase())}).target?.path;
    diagnostics.push(diagnostic(
      dependency.from, dependency.to, cased ? 'warning' : 'error',
      cased ? 'resource-case' : 'missing-resource',
      cased ? 'File name case does not match ' + cased : 'File not found: ' + expected,
      cased ? '文件名大小写与 ' + cased + ' 不一致' : '找不到文件 ' + expected,
      cased ? 'Use the exact project path, including letter case.' : 'Add the missing file to the project or correct the path.',
      cased ? '请使用工程中的准确路径，包括大小写。' : '请把缺失文件加入工程，或改正路径。',
    ));
  }

  const local=symbols(source);
  const {scope,cycles}=includeGraph(files,path,scan,mainPath,root);
  const {labels, citations, incomplete} = collectProjectSymbols(files, path, source, local, scope);
  const localLabels = new Map();
  for (const {key, from, to} of local.label) {
    if (localLabels.has(key)) continue;
    localLabels.set(key, {from, to});
    const copies = labels.get(key) ?? [];
    if (copies.length > 1) diagnostics.push(diagnostic(from, to, 'warning', 'repeated-label',
      'Repeated label ' + key, '标签重复 ' + key,
      'This label is defined more than once in the project.', '该标签在工程中定义了多次。'));
  }
  for (const {key, from, to} of local.ref) {
    if (!labels.has(key)) diagnostics.push(diagnostic(from, to, 'warning', 'undefined-reference',
      'Undefined reference ' + key, '未定义的交叉引用 ' + key,
      'No matching \\label was found in the project.', '工程中没有对应的 \\label。'));
  }
  if (!incomplete || citations.size) {
    for (const {key, from, to} of local.cite) {
      if (key === '*') continue;
      if (!citations.has(key)) diagnostics.push(diagnostic(from, to, 'warning', 'undefined-citation',
        'Undefined citation ' + key, '未定义的文献引用 ' + key,
        'No matching bibliography entry was found in the project.', '工程中没有对应的文献条目。'));
    }
  }
  for (const edge of cycles) {
    diagnostics.push(diagnostic(edge.from, edge.to, 'error', 'circular-include',
      'Circular include of ' + edge.path, '循环引用 ' + edge.path,
      'This input chain eventually includes the current file again.',
      '这条引用链最终又回到了当前文件。'));
  }
  return diagnostics;
}

function includeGraph(files,currentPath,currentScan,mainPath,root) {
  const include=dep=>dep.status==='literal' && ['input','include','subfile'].includes(dep.command);
  const incoming=new Map(),outgoing=new Map(),local=[];
  const documents=new Set();
  for(const file of files.values()){
    if(file.missing || (file.kind!=='tex' && !/\.tex$/i.test(file.path)))continue;
    const scan=file.path===currentPath ? currentScan : file.path===mainPath && root ? root :
      scanDependencies(file.draft ?? file.saved ?? '',{parent:root??currentScan,bareInputs:true});
    if(scan.document)documents.add(file.path);
    for(const dep of scan.dependencies){
      if(!include(dep))continue;
      const target=literalBinding(files,file.path,dep).target?.path;
      if(!target)continue;
      if(file.path===currentPath)local.push({...dep,target});
      if(!outgoing.has(file.path))outgoing.set(file.path,[]);
      outgoing.get(file.path).push(target);
      if(!incoming.has(target))incoming.set(target,[]);
      incoming.get(target).push(file.path);
    }
  }
  // Follow incoming edges once. Set iteration also visits newly added paths,
  // without one recursive traversal per include in the active file.
  const reachesCurrent=new Set([currentPath]);
  for(const target of reachesCurrent)
    for(const owner of incoming.get(target)??[])reachesCurrent.add(owner);
  // Prefer the selected main file when editing one of its included files.
  // Loose fragments without an identifiable root retain project-wide lookup.
  const owner=reachesCurrent.has(mainPath)?mainPath:currentScan.document?currentPath:
    [...documents].find(path=>reachesCurrent.has(path));
  const scope=owner?new Set([owner]):null;
  if(scope)for(const file of scope)
    for(const target of outgoing.get(file)??[])scope.add(target);
  return {scope,cycles:local.filter(edge=>reachesCurrent.has(edge.target))};
}
