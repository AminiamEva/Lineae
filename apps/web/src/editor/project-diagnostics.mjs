import {scanDependencies, resolveMetadata} from '../project/dependencies.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';

const citeCommands = new Set(['\\cite', '\\citep', '\\citet', '\\citeauthor', '\\citeyear', '\\nocite']);
const refCommands = new Set(['\\ref', '\\eqref', '\\pageref', '\\autoref', '\\cref', '\\Cref']);

function diagnostic(from, to, severity, code, message, messageZh, detail, detailZh) {
  return {from, to, severity, code, source: 'project', message, messageZh, detail, detailZh};
}

function literalKeys(source, commands) {
  const keys = [];
  for (const token of sourceStructure(source)) {
    if (token.kind !== 'command' || !commands.has(token.value)) continue;
    const match = /^\{([^{}]+)\}/.exec(source.slice(token.end));
    if (!match) continue;
    for (const key of match[1].split(',').map(part => part.trim()).filter(Boolean)) {
      keys.push({key, from: token.end + 1 + match[1].indexOf(key), to: token.end + 1 + match[1].indexOf(key) + key.length});
    }
  }
  return keys;
}

function collectProjectSymbols(files, currentPath, currentSource) {
  const labels = new Map();
  const citations = new Set();
  let bibPresent = false;
  for (const file of files.values()) {
    if (file.missing) continue;
    if (file.kind === 'bib' || /\.bib$/i.test(file.path)) {
      bibPresent = true;
      const text = file.path === currentPath ? currentSource : file.draft ?? file.saved ?? '';
      for (const match of text.matchAll(/@\w+\s*\{\s*([^,\s]+)\s*,/g)) citations.add(match[1]);
      continue;
    }
    if (file.kind !== 'tex' && !/\.tex$/i.test(file.path)) continue;
    const text = file.path === currentPath ? currentSource : file.draft ?? file.saved ?? '';
    if (!text) continue;
    for (const {key, from, to} of literalKeys(text, new Set(['\\label']))) {
      const list = labels.get(key) ?? [];
      list.push({path: file.path, from, to});
      labels.set(key, list);
    }
    for (const {key} of literalKeys(text, new Set(['\\bibitem']))) citations.add(key);
  }
  return {labels, citations, bibPresent};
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

  const {labels, citations, bibPresent} = collectProjectSymbols(files, path, source);
  const localLabels = new Map();
  for (const {key, from, to} of literalKeys(source, new Set(['\\label']))) {
    if (localLabels.has(key)) continue;
    localLabels.set(key, {from, to});
    const copies = labels.get(key) ?? [];
    if (copies.length > 1) diagnostics.push(diagnostic(from, to, 'warning', 'repeated-label',
      'Repeated label ' + key, '标签重复 ' + key,
      'This label is defined more than once in the project.', '该标签在工程中定义了多次。'));
  }
  for (const {key, from, to} of literalKeys(source, refCommands)) {
    if (!labels.has(key)) diagnostics.push(diagnostic(from, to, 'warning', 'undefined-reference',
      'Undefined reference ' + key, '未定义的交叉引用 ' + key,
      'No matching \\label was found in the project.', '工程中没有对应的 \\label。'));
  }
  if (!bibPresent || citations.size) {
    for (const {key, from, to} of literalKeys(source, citeCommands)) {
      if (key === '*') continue;
      if (!citations.has(key)) diagnostics.push(diagnostic(from, to, 'warning', 'undefined-citation',
        'Undefined citation ' + key, '未定义的文献引用 ' + key,
        'No matching bibliography entry was found in the project.', '工程中没有对应的文献条目。'));
    }
  }
  return diagnostics;
}
