import {scanDependencies, resolveMetadata} from '../project/dependencies.mjs';
import {sourceStructure,skipTrivia,groupEnd} from '../../latex/source-structure.mjs';
import {referenceAt} from '../../latex/reference-commands.mjs';
import {parseBib} from '../../bib/index.mjs';
import {stripTexComments} from '../../bib/tex-citations.mjs';

function diagnostic(from, to, severity, code, message, messageZh, detail, detailZh) {
  return {from, to, severity, code, source: 'project', message, messageZh, detail, detailZh};
}

function symbols(source) {
  const result={label:[],ref:[],cite:[],bibitem:[]};
  for(const token of sourceStructure(source,{groupMath:false})){
    if(token.value==='\\endinput'||token.value==='\\end{document}')break;
    if(token.kind!=='command')continue;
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
      const contents=stripTexComments(source.slice(from,to));
      let start=from;
      for(const part of list?contents.split(','):[contents]){
        const key=part.trim(),offset=start+part.search(/\S|$/);
        if(key&&!/[\\{}#]/.test(key))result[kind].push({key,from:offset,to:offset+key.length});
        start+=part.length+1;
      }
    }
  }
  return result;
}

function collectProjectSymbols(files, currentPath, currentSource, local) {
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
    if (!text) continue;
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

function caseCollision(files, path) {
  const lower = path.toLowerCase();
  return [...files.keys()].find(candidate => candidate !== path && candidate.toLowerCase() === lower) ?? null;
}

export function projectDiagnostics(source, {path = 'main.tex', files = null} = {}) {
  if (!files?.size) return [];
  const diagnostics = [];
  const scan = scanDependencies(source);
  const resolved = resolveMetadata(files, new Map([[path, scan]]));
  for (const dependency of resolved) {
    if (dependency.status !== 'missing' || dependency.from == null) continue;
    const expected = dependency.path;
    const collision = [...files.keys()].map(candidate => candidate).find(candidate =>
      candidate.toLowerCase() === (expected.endsWith('.tex') || expected.includes('.') ? expected : expected + '.tex').toLowerCase()
      || candidate.toLowerCase() === expected.toLowerCase());
    const cased = caseCollision(files, expected) ?? (collision && collision !== expected ? collision : null);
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
  const {labels, citations, incomplete} = collectProjectSymbols(files, path, source, local);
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
  const graph = includeGraph(files, path, source);
  for (const edge of graph.get(path) ?? []) {
    if (!reaches(graph, edge.target, path)) continue;
    diagnostics.push(diagnostic(edge.from, edge.to, 'error', 'circular-include',
      'Circular include of ' + edge.path, '循环引用 ' + edge.path,
      'This input chain eventually includes the current file again.',
      '这条引用链最终又回到了当前文件。'));
  }
  return diagnostics;
}

function fileText(file, currentPath, currentSource) {
  return file.path === currentPath ? currentSource : file.draft ?? file.saved ?? '';
}

function includeGraph(files, currentPath, currentSource) {
  const graph = new Map();
  const scans = new Map();
  for (const file of files.values()) {
    if (file.missing || (file.kind !== 'tex' && !/\.tex$/i.test(file.path))) continue;
    scans.set(file.path, scanDependencies(fileText(file, currentPath, currentSource)));
  }
  const resolved = resolveMetadata(files, scans);
  for (const dependency of resolved) {
    if (dependency.status !== 'resolved' || !['input', 'include'].includes(dependency.command)) continue;
    const owner = files.get(dependency.fileId) ?? [...files.values()].find(file => file.id === dependency.fileId);
    const ownerPath = owner?.path ?? dependency.fileId;
    const target = [...files.values()].find(file => file.id === dependency.targetId)?.path;
    if (!target) continue;
    const list = graph.get(ownerPath) ?? [];
    list.push({target, path: dependency.path, from: dependency.from, to: dependency.to});
    graph.set(ownerPath, list);
  }
  return graph;
}

function reaches(graph, from, goal, seen = new Set()) {
  if (from === goal) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (graph.get(from) ?? []).some(edge => reaches(graph, edge.target, goal, seen));
}
