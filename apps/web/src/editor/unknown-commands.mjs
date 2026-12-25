import {definitionEnd, groupEnd, skipTrivia} from '../../latex/source-structure.mjs';
import {scanLatex} from './latex-assist.js';
import {resolveKnownCommands, nearestKnownName, isKnownPrefix} from '../../latex/known-commands.mjs';

function diagnostic(from, to, code, message, messageZh, detail, detailZh, extra = {}) {
  return {from, to, severity: 'warning', code, source: 'latex', message, messageZh, detail, detailZh, ...extra};
}

function insideLiteral(literals, from, to) {
  return literals.some(range => from >= range.from && to <= range.to);
}

function skipGroup(source, start) {
  const from = skipTrivia(source, start);
  return source[from] === '{' || source[from] === '[' ? groupEnd(source, from) : -1;
}

function definitionRanges(source) {
  const ranges = [];
  const pattern = /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand)\*?\b/g;
  let match;
  while ((match = pattern.exec(source))) {
    let end = definitionEnd(source, match.index + match[0].length);
    if (/DocumentCommand$/.test(match[0].replace(/^\*/, ''))) {
      let cursor = skipTrivia(source, match.index + match[0].length);
      cursor = skipGroup(source, cursor);
      if (cursor > 0) cursor = skipGroup(source, cursor);
      if (cursor > 0) cursor = skipGroup(source, cursor);
      if (cursor > 0) end = cursor;
    }
    if (end > 0) ranges.push({from: match.index, to: end});
  }
  return ranges;
}

export function unknownCommandDiagnostics(source, options = {}) {
  const known = resolveKnownCommands(source, options.project ?? null);
  if (!known.complete) return [];
  const literals = [...(options.literals ?? scanLatex(source).literals), ...definitionRanges(source)];
  const diagnostics = [];
  const pattern = /%[^\r\n]*|\\(?:begin|end)[ \t]*\{([^{}\r\n]+)\}|\\verb\*?(?![a-zA-Z])([^\s])|\\([A-Za-z@]+)/g;
  let match;
  while ((match = pattern.exec(source))) {
    const from = match.index, value = match[0];
    if (value[0] === '%') continue;
    if (match[2]) {
      let end = from + value.length;
      while (end < source.length && source[end] !== match[2] && source[end] !== '\n' && source[end] !== '\r') end++;
      pattern.lastIndex = source[end] === match[2] ? end + 1 : end;
      continue;
    }
    if (insideLiteral(literals, from, from + value.length)) continue;
    if (match[1]) {
      const name = match[1];
      const atEnd = from + value.length === source.length;
      if (known.environments.has(name) || (atEnd && isKnownPrefix(name, known.environments))) continue;
      const suggestion = nearestKnownName(name, known.environments);
      diagnostics.push(diagnostic(
        from, from + value.length, 'unknown-environment',
        'Unknown environment ' + name, '未知环境 ' + name,
        suggestion ? 'No loaded class, package, or definition provides this environment. Did you mean ' + suggestion + '?'
          : 'No loaded class, package, or definition provides this environment.',
        suggestion ? '已加载的文档类、宏包和定义都没有提供该环境。是否想写 ' + suggestion + '？'
          : '已加载的文档类、宏包和定义都没有提供该环境。',
        {environment: name, ...(suggestion ? {suggestion} : {})},
      ));
      continue;
    }
    const name = match[3];
    const atEnd = from + value.length === source.length;
    if (!name || known.commands.has(name) || (atEnd && isKnownPrefix(name, known.commands))) continue;
    if (['begin', 'end'].includes(name)) continue;
    const suggestion = nearestKnownName(name, known.commands);
    diagnostics.push(diagnostic(
      from, from + value.length, 'unknown-command',
      'Unknown command \\' + name, '未知命令 \\' + name,
      suggestion ? 'No loaded class, package, or definition provides this command. Did you mean \\' + suggestion + '?'
        : 'No loaded class, package, or definition provides this command.',
      suggestion ? '已加载的文档类、宏包和定义都没有提供该命令。是否想写 \\' + suggestion + '？'
        : '已加载的文档类、宏包和定义都没有提供该命令。',
      {command: '\\' + name, ...(suggestion ? {suggestion: '\\' + suggestion} : {})},
    ));
  }
  return diagnostics;
}
