import {dependencyCommands} from '../project/dependency-commands.mjs';
import {scanLatex} from './latex-assist.js';
import {resolveKnownCommands, nearestKnownName, isKnownPrefix} from '../../latex/known-commands.mjs';

function diagnostic(from, to, code, message, messageZh, detail, detailZh, extra = {}) {
  return {from, to, severity: 'warning', code, source: 'latex', message, messageZh, detail, detailZh, ...extra};
}

function insideLiteral(literals, from, to) {
  return literals.some(range => from >= range.from && to <= range.to);
}

export function unknownCommandDiagnostics(source, options = {}) {
  const known = resolveKnownCommands(source, options.project ?? null);
  if (!known.complete) return [];
  const literals = options.literals ?? scanLatex(source).literals;
  const diagnostics = [];
  // Lex only up to a possible warning. Candidate starts are ordered, so
  // valid documents need no second complete walk to exclude inactive tokens.
  const tokens=dependencyCommands(source);
  let token;
  function active(from,to){
    if(insideLiteral(literals,from,to))return false;
    while(!token || token.index<from){
      token=tokens.next().value;
      if(!token)return false;
    }
    return token.index===from && !token.fromDefinition && !token.listing && token.kind!=='definition';
  }
  const pattern = /\\(?:begin|end)[ \t]*\{([^{}\r\n]+)\}|\\([A-Za-z@]+)/g;
  for(const match of source.matchAll(pattern)){
    const from=match.index,value=match[0];
    if (match[1]) {
      const name = match[1];
      const atEnd = from + value.length === source.length;
      if (known.environments.has(name) || (atEnd && isKnownPrefix(name, known.environments))) continue;
      if(!active(from,from+value.length))continue;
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
    const name = match[2];
    const atEnd = from + value.length === source.length;
    if (!name || known.commands.has(name) || (atEnd && isKnownPrefix(name, known.commands))) continue;
    if (['begin', 'end'].includes(name)||!active(from,from+value.length)) continue;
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
