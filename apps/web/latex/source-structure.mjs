import {mathSpan} from './math-delimiters.mjs';
const literalEnvironments = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted']);
const opaqueLiteral = new Set(['comment', 'filecontents', 'filecontents*']);
const protectedEnvironments = new Set(['preamble','latexonly','htmlonly','thisone','countedcomment',
  'notthisone','conditional','redcomment','allversions*']);

export const isBlock1dOpaqueEnvironment = name => opaqueLiteral.has(name) || protectedEnvironments.has(name);

export function literalEnvironmentClose(source, name, from, namedComment=false) {
  if (!literalEnvironments.has(name) && !opaqueLiteral.has(name) && !namedComment) return null;
  const unbounded = {index: source.length, end: source.length, unbounded: true};
  if (name.startsWith('filecontents')) {
    let filename = skipTrivia(source, from);
    if (source[filename] === '[') {
      const options = groupEnd(source, filename);
      if (options < 0) return unbounded;
      filename = skipTrivia(source, options);
    }
    const content = source[filename] === '{' ? groupEnd(source, filename) : -1;
    if (content < 0) return unbounded;
    // The kernel writes any prefix on the matching line and discards its suffix.
    const index = source.indexOf('\\end{'+name+'}', content);
    if (index < 0) return unbounded;
    const suffix = source.slice(index).search(/[\r\n]/);
    return {index, end: suffix < 0 ? source.length : index+suffix};
  }
  // comment compares the entire closing line rather than looking for a substring.
  const strict = name === 'comment' || namedComment;
  const padding = strict ? '' : '[ \\t]*';
  const close = new RegExp('^' + padding + '\\\\end\\{' + name.replace('*', '\\*') + '\\}' + padding + '(?=\\r|\\n|$)', 'gm');
  close.lastIndex = from;
  const match = close.exec(source);
  return match ? {index: match.index, end: close.lastIndex} : unbounded;
}

export function maskOpaqueSource(source) {
  if (!/\\begin\{(?:comment|filecontents\*?|preamble|latexonly|htmlonly|thisone|countedcomment|notthisone|conditional|redcomment|allversions\*)\}/.test(source)) return source;
  const pieces = [];
  let start = null, cursor = 0;
  const nested = [];
  const mask = (from, end) => {
    pieces.push(source.slice(cursor, from), source.slice(from, end).replace(/[^\r\n]/g, ' '));
    cursor = end;
  };
  for (const token of sourceStructure(source)) {
    if (start !== null) {
      if (token.kind === 'begin') nested.push(token.value.slice(7, -1));
      if (token.kind === 'end') {
        if (nested.at(-1) !== token.value.slice(5, -1)) break;
        nested.pop();
        if (!nested.length) {
          mask(start, token.end);
          start = null;
        }
      }
    } else if (token.kind === 'opaque') {
      mask(token.index, token.end);
    } else if (token.kind === 'begin' && protectedEnvironments.has(token.value.slice(7, -1))) {
      start = token.index;
      nested.push(token.value.slice(7, -1));
    }
  }
  if (start !== null) mask(start, source.length);
  return pieces.join('') + source.slice(cursor);
}

export function plainCommentParagraphs(source) {
  const inner=/^\\begin\{([^{}]+)\}[ \t]*\r?\n([\s\S]*?)\r?\n\\end\{\1\}$/.exec(source.trim())?.[2];
  if (!inner) return null;
  const paragraphs=inner.trim().split(/\r?\n[ \t]*\r?\n/);
  // shortcut: render one short literal Latin line per paragraph, use the
  // paragraph layout engine before admitting wrapping, macros or mixed text.
  return paragraphs.every(p=>/^[A-Za-z0-9 .,!?():-]{1,38}$/.test(p)) ? paragraphs : null;
}

export function standardOpaquePresentation(preamble, body) {
  if (!/\\begin\{/.test(body)) return null;
  const declarations=preamble.replace(/^[ \t]*%[^\r\n]*/gm, '').trim();
  if (!/^\\documentclass(?:\[[\w ,.=-]*\])?\{(?:article|report|book)\}\s+(?:\\usepackage\{(?:comment|filecontents)\}\s+)*(?:\\(?:include|exclude)comment\{[A-Za-z]+\*?\}\s+)*\\begin\{document\}$/.test(declarations)) return null;
  const hasComment=declarations.includes('\\usepackage{comment}');
  const comments=new Map(hasComment?[['comment','discard']]:[]);
  for (const [,mode,name] of declarations.matchAll(/\\(include|exclude)comment\{([^{}]+)\}/g)) {
    if (!hasComment || opaqueLiteral.has(name) && name!=='comment' || !isBlock1dOpaqueEnvironment(name)) return null;
    comments.set(name,mode==='include'?'include':'discard');
  }
  const text=body.replace(/\r\n?/g,'\n');
  const modes=new Map();
  for (const token of sourceStructure(text,{commentEnvironments:comments})) {
    if (token.kind==='blank') continue;
    if (token.kind!=='opaque' || !token.topLevel || token.unbounded ||
        !/(?:^\s*|\n[ \t]*\n)$/.test(text.slice(0,token.index)) ||
        !/^(?:\s*$|\n[ \t]*\n)/.test(text.slice(token.end))) return null;
    const mode=comments.get(token.name);
    const content=text.slice(token.index+token.value.length);
    if (mode) {
      if ((token.index>0 && text[token.index-1]!=='\n') || !content.startsWith('\n') ||
          mode==='include' && !plainCommentParagraphs(text.slice(token.index,token.end))) return null;
    } else if (!token.name.startsWith('filecontents') || !/^[ \t]*(?:\[overwrite\])?\{[\w-]+\.txt\}[ \t]*\n/.test(content)) return null;
    modes.set(token.name,mode ?? 'discard');
  }
  return modes.size ? modes : null;
}

function skipTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

export function* staticCommands(source,{definitions=false}={}) {
  let conditional = 0, groups = 0, skip = 0;
  for (const token of sourceStructure(source)) {
    if (!token.topLevel || token.index < skip || !['command','definition'].includes(token.kind)) continue;
    const name = token.value.slice(1);
    const next = skipTrivia(source, token.end);
    if (name === 'newif' || name === 'let' || /^(?:[gex]?def)$/.test(name)) {
      if(definitions&&!conditional&&!groups&&/^(?:[gex]?def)$/.test(name))yield token;
      const target = /^\\(?:[A-Za-z]+|[^\r\n])/.exec(source.slice(next));
      if (target) {
        skip = skipTrivia(source, next + target[0].length);
        if (name === 'let') {
          if (source[skip] === '=') skip = skipTrivia(source, skip+1);
          skip += /^\\(?:[A-Za-z]+|[^\r\n])/.exec(source.slice(skip))?.[0].length ?? 1;
        } else if (name !== 'newif') {
          const replacement = /^(?:\\[^\r\n]|[^\\{%])*/.exec(source.slice(skip))[0];
          skip += replacement.length;
        }
      }
    } else if (name === 'fi') conditional = Math.max(0, conditional-1);
    else if (/^if(?:$|[A-Za-z])/.test(name) &&
        !/^(?:ifthenelse|ifboolexpr|ifdef|ifcsdef|ifundef|ifcsundef|if(?:cs)?defempty|ifstrequal|ifblank|ifstrempty|ifbool|iftoggle|ifnumcomp|ifdimcomp)$/.test(name)) {
      conditional++;
      if (/^(?:ifdefined|ifx|ifcat|if)$/.test(name)) {
        let start=next;
        const operands=name==='ifdefined'?1:2;
        for(let i=0;i<operands;i++){
          const operand=/^(?:\\[A-Za-z]+|\\[\s\S]|[\s\S])/.exec(source.slice(start));
          if(!operand)break;
          skip=start+operand[0].length;
          start=skipTrivia(source,skip);
        }
      }
    }
    else if (!conditional && /^(?:begingroup|bgroup)$/.test(name)) groups++;
    else if (!conditional && /^(?:endgroup|egroup)$/.test(name)) groups=Math.max(0,groups-1);
    else if (!conditional && !groups) {
      yield token;
      if (source[next] === '[') {
        const end = groupEnd(source,next);
        skip = end < 0 ? source.length : end;
      }
    }
  }
}

export function groupEnd(source, index) {
  const stack = [source[index]];
  const pattern = /%[^\r\n]*|\\[\s\S]|[{}\[\]]/g;
  pattern.lastIndex = index + 1;
  let match;
  while ((match = pattern.exec(source))) {
    const value = match[0], top = stack.at(-1);
    if (value === '{' || (value === '[' && top === '[')) stack.push(value);
    else if ((value === '}' && top === '{') || (value === ']' && top === '[')) {
      stack.pop();
      if (!stack.length) return pattern.lastIndex;
    }
  }
  return -1;
}

export function literalArgumentEnd(source,index) {
  let cursor=skipTrivia(source,index);
  if(source[cursor]!=='{')return -1;
  let depth=1;
  for(cursor++;cursor<source.length;cursor++){
    if(source[cursor]==='\\')cursor++;
    else if(source[cursor]==='{')depth++;
    else if(source[cursor]==='}'&&!--depth)return cursor+1;
  }
  return -1;
}

export function definitionEnd(source, index) {
  let cursor = skipTrivia(source, index + (source[index] === '*' ? 1 : 0));
  if (source[cursor] === '{') cursor = groupEnd(source,cursor);
  else {
    const name = /^\\(?:[A-Za-z@]+|[^\r\n])/.exec(source.slice(cursor));
    cursor = name ? cursor + name[0].length : -1;
  }
  if (cursor < 0) return -1;
  cursor = skipTrivia(source,cursor);
  for (let option=0; option<2 && source[cursor] === '['; option++) {
    cursor = groupEnd(source,cursor);
    if (cursor < 0) return -1;
    cursor = skipTrivia(source,cursor);
  }
  return source[cursor] === '{' ? groupEnd(source,cursor) : -1;
}

// Lexical boundaries only: never expand macros or interpret unknown syntax.
// A mismatched delimiter protects the remaining source instead of guessing a close.
export function* sourceStructure(source, {groupMath = true, commentEnvironments} = {}) {
  // Breaks are guarded so a single \r\n can never backtrack into \r + \n and
  // masquerade as a two-break blank line.
  const pattern = /%[^\r\n]*|\\(begin|end)\{([^{}\r\n]+)\}|\\verb\*?(?![A-Za-z])([^\sA-Za-z])|\\[A-Za-z]+|\\[\s\S]|\$\$|\$|[{}]|(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)(?:[ \t]*(?:\r\n|\r(?!\n)|\n))*/gu;
  const environments = [];
  let groups = 0, broken = false, match;
  while ((match = pattern.exec(source))) {
    const value = match[0], index = match.index;
    const literal = environments.at(-1);
    if (literalEnvironments.has(literal)) {
      // Listing contents are literal, including comments, braces and fake ends.
      const from = Math.max(source.lastIndexOf('\n',index-1), source.lastIndexOf('\r',index-1)) + 1;
      const end = literalEnvironmentClose(source, literal, from);
      if (end.unbounded) break;
      pattern.lastIndex = end.end;
      environments.pop();
      continue;
    }
    if (value.startsWith('%')) continue;
    // \url and \href read their arguments verbatim: a literal % is not a
    // comment and braces inside the URL must not disturb the outer structure.
    if (/^\\(?:url|href)$/.test(value)) {
      const args=value==='\\url'?1:2;
      let cursor=pattern.lastIndex;
      for(let n=0;n<args && cursor>=0;n++)cursor=literalArgumentEnd(source,cursor);
      if(cursor<0){broken=true;break;}
      pattern.lastIndex=cursor;
      continue;
    }
    if (match[3]) {
      const end = source.indexOf(match[3], pattern.lastIndex);
      const tail = source.slice(pattern.lastIndex);
      const lineBreak = tail.search(/[\r\n]/);
      if (end < 0 || (lineBreak >= 0 && end > pattern.lastIndex + lineBreak)) { broken = true; break; }
      pattern.lastIndex = end + 1;
      continue;
    }
    const topLevel = !broken && !groups && !environments.length;
    if (groupMath && (value==='$' || value==='$$' || value==='\\(' || value==='\\[')) {
      const span=mathSpan(source,index,value);
      if(!span){broken=true;break;}
      pattern.lastIndex=span.end;
      yield {index,...span,value,kind:value==='$$'||value==='\\['?'displayMath':'inlineMath',topLevel};
      continue;
    }
    let kind = 'command';
    if (/^\\(?:newcommand|renewcommand|providecommand)$/.test(value)) {
      const end = definitionEnd(source,pattern.lastIndex);
      if (end < 0) { broken = true; break; }
      pattern.lastIndex = end;
      kind = 'definition';
    } else if (match[1] && !groups) {
      kind = match[1];
      const namedComment=commentEnvironments?.has(match[2]);
      if (kind === 'begin' && (opaqueLiteral.has(match[2]) || namedComment)) {
        const close = literalEnvironmentClose(source, match[2], pattern.lastIndex,namedComment);
        pattern.lastIndex = close.end;
        yield {kind: 'opaque', value, name: match[2], index, end: close.end, unbounded: Boolean(close.unbounded), topLevel};
        continue;
      }
      if (kind === 'begin') environments.push(match[2]);
      else if (environments.at(-1) === match[2]) environments.pop();
      else broken = true;
    } else if (groupMath && !groups && (value === '\\]' || value === '\\)')) {
      kind = 'end'; broken = true;
    } else if (value === '{') { kind = 'group'; groups++; }
    else if (value === '}') {
      // A stray close outside any group degrades only its own block; it
      // must not poison the remaining structure of the document.
      kind = 'group';
      if (groups) groups--;
    } else if (/^[\r\n]/.test(value)) kind = 'blank';
    yield {index, end:pattern.lastIndex, value, kind, topLevel:topLevel && !broken};
  }
  if (broken || groups || environments.length) yield {kind:'invalid', index:source.length, end:source.length, topLevel:false};
}
