import {mathSpan} from './math-delimiters.mjs';

export const BLOCK_3E_ENVIRONMENT_INFO = new Map([
  ['verbatim', {capture: 'literal', kernel: true, packages: ['verbatim'], required: 0, optional: 0}],
  ['verbatim*', {capture: 'literal', kernel: true, packages: ['verbatim'], required: 0, optional: 0}],
  ['lstlisting', {capture: 'literal', packages: ['listings'], required: 0, optional: 1}],
  // minted captures a verbatim body after its optional key-values and required
  // language argument. The argument line is not body, and the closing marker
  // must start at column zero as in fvextra's VerbatimBuffer (trailing spaces
  // are allowed), so an indented or prefixed marker inside code cannot truncate.
  ['minted', {capture: 'literal', packages: ['minted', 'minted2'], required: 1, optional: 1,
    strictEnd: true, argumentLine: true}],
  ['Verbatim', {capture: 'literal', packages: ['fancyvrb'], required: 0, optional: 1}],
  ['Verbatim*', {capture: 'literal', packages: ['fancyvrb'], required: 0, optional: 1}],
  ['BVerbatim', {capture: 'literal', packages: ['fancyvrb'], required: 0, optional: 1}],
  ['LVerbatim', {capture: 'literal', packages: ['fancyvrb'], required: 0, optional: 0, fallback: true}],
  ['VerbatimOut', {capture: 'literal', packages: ['fancyvrb'], required: 1, optional: 1}],
  ['SaveVerbatim', {capture: 'literal', packages: ['fancyvrb'], required: 1, optional: 1}],
  ['Example', {capture: 'literal', packages: ['fancyvrb-ex'], required: 0, optional: 1}],
  ['CenterExample', {capture: 'literal', packages: ['fancyvrb-ex'], required: 0, optional: 1}],
  ['SideBySideExample', {capture: 'literal', packages: ['fancyvrb-ex'], required: 0, optional: 1}],
  ['PCenterExample', {capture: 'literal', packages: ['fancyvrb-ex'], required: 0, optional: 1}],
  ['PSideBySideExample', {capture: 'literal', packages: ['fancyvrb-ex'], required: 0, optional: 1}],
  ['alltt', {capture: 'literal', packages: ['alltt'], required: 0, optional: 0}],
  ['lstquestion', {capture: 'literal', packages: ['exsheets-listings'], required: 0, optional: 1}],
  ['insDLJS', {capture: 'literal', packages: ['insdljs'], required: 2, optional: 1, fallback: true}],
  ['tcbverbatimwrite', {capture: 'literal', packages: ['tcolorbox'], required: 1, optional: 0}],
  ['lcode', {capture: 'literal', required: 0, optional: 0}],
  ['computercode', {capture: 'literal', required: 0, optional: 0}],
  ['lstcode', {capture: 'literal', classes: ['scrguide'], required: 0, optional: 1}],
  ['lstoutput', {capture: 'literal', classes: ['scrguide'], required: 0, optional: 1}],
  ['sourcecode', {capture: 'literal', classes: ['xsim-manual', 'cnltx-doc'], required: 0, optional: 0}],
  ['strings', {capture: 'opaque', required: 1, optional: 0}],
  ['source', {capture: 'opaque', required: 0, optional: 0}],
  ['noverb', {capture: 'opaque', required: 0, optional: 0}],
  ['algorithm', {capture: 'opaque', packages: ['algorithm', 'algorithm2e'], required: 0, optional: 1}],
  ['algorithmic', {capture: 'opaque', packages: ['algorithmicx', 'algpseudocode', 'algorithmic'], required: 0, optional: 1}],
  ['fulldocumentlisting', {capture: 'literal', required: 1, optional: 0}],
  ['MyVerbatim', {capture: 'literal', required: 0, optional: 1, fallback: true}],
  ['Xverbatim', {capture: 'literal', required: 1, optional: 0, fallback: true}],
  ['code', {capture: 'literal', required: 0, optional: 1, fallback: true}],
  ['exmyownlisting', {capture: 'literal', required: 2, optional: 1, fallback: true}],
  ['myjava', {capture: 'literal', required: 0, optional: 0, fallback: true}],
  ['myverbatim', {capture: 'literal', required: 0, optional: 0, fallback: true}],
  ['programlisting', {capture: 'literal', required: 0, optional: 0, fallback: true}],
  ['SourceCodeFrame', {capture: 'opaque', required: 0, optional: 0, fallback: true}],
]);
export const BLOCK_3E_BLOCK_ENVIRONMENTS = new Set(BLOCK_3E_ENVIRONMENT_INFO.keys());

// Block 3E step 13: environments whose corpus occurrences have no proven owner.
// They keep their complete begin/body/end as an opaque source boundary even if
// another document defines a same-name environment; the loaded document must
// supply a real provider before any standard package step may claim them.
export const BLOCK_3E_UNRESOLVED_ENVIRONMENTS = new Set([
  'LVerbatim', 'Xverbatim', 'programlisting',
]);

// Block 3E step 12: environments whose real definitions write files,
// externalize examples, defer verbatim storage, start external tools/Pygments,
// freeze an externally compiled PDF, or embed executable PDF JavaScript. They
// are captured as complete Raw boundaries driven by their definition/provider.
export const BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS = new Set([
  'VerbatimOut', 'SaveVerbatim', 'sourcecode', 'fulldocumentlisting', 'code',
  'exmyownlisting', 'insDLJS', 'lstquestion', 'myjava', 'myverbatim',
  'Example', 'CenterExample', 'SideBySideExample',
  'PCenterExample', 'PSideBySideExample',
]);

const buildProviderMap = field => {
  const map = new Map();
  for (const [name, info] of BLOCK_3E_ENVIRONMENT_INFO) {
    for (const provider of info[field] ?? []) {
      if (!map.has(provider)) map.set(provider, new Set());
      map.get(provider).add(name);
    }
  }
  return map;
};
export const BLOCK_3E_PACKAGE_ENVIRONMENTS = buildProviderMap('packages');
export const BLOCK_3E_CLASS_ENVIRONMENTS = buildProviderMap('classes');

export function literalEnvironmentInfo(name) {
  return BLOCK_3E_ENVIRONMENT_INFO.get(name) ?? null;
}

const defaultLiteralEnvironments = new Map(BLOCK_3E_ENVIRONMENT_INFO);
defaultLiteralEnvironments.set('MyVerbatim*', {
  capture: 'literal', required: 0, optional: 1, fallback: true,
});
defaultLiteralEnvironments.set('algorithm*', {
  capture: 'opaque', packages: ['algorithm', 'algorithm2e'], required: 0, optional: 1,
});

export function activePackageNames(loaded) {
  const packages = loaded?.packages ?? [];
  const configuration = loaded?.packageConfiguration;
  let names;
  if (!Array.isArray(configuration?.packages)) names = packages.map(pkg => pkg.name);
  else {
    const effective = new Set(configuration.packages.map(entry => entry.name));
    names = packages
      .filter(pkg => (pkg.origin && pkg.origin !== 'document') || effective.has(pkg.name))
      .map(pkg => pkg.name);
  }
  const active = new Set(names);
  if (active.has('fancyvrb-ex')) active.add('fancyvrb');
  return active;
}

export function literalCaptureEnvironments(loaded) {
  if (loaded == null) return new Map(defaultLiteralEnvironments);
  const definitions = loaded.definitions ?? new Map();
  const packages = activePackageNames(loaded);
  const classes = new Set((loaded.documentClasses ?? [])
    .map(entry => String(entry.name ?? '').trim().toLowerCase())
    .filter(Boolean));
  const table = new Map();
  for (const [name, info] of BLOCK_3E_ENVIRONMENT_INFO) {
    const sideEffect = BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS.has(name);
    const definition = definitions.get?.(name);
    if (definition) {
      // A same-name local definition does not make an unresolved audit
      // environment safe to tokenize; keep its whole body opaque.
      if (info.capture === 'opaque' || definition.literal === true || sideEffect ||
          BLOCK_3E_UNRESOLVED_ENVIRONMENTS.has(name)) {
        table.set(name, sideEffect ? {...info, sideEffect: true} : info);
      }
      continue;
    }
    const active = info.kernel === true || (info.packages ?? []).some(pkg => packages.has(pkg)) ||
      (info.classes ?? []).some(cls => classes.has(cls));
    if (active || info.fallback === true || sideEffect) {
      table.set(name, sideEffect ? {...info, sideEffect: true} : info);
    }
  }
  if ((packages.has('algorithm') || packages.has('algorithm2e')) && !definitions.get?.('algorithm*')) {
    table.set('algorithm*', {capture: 'opaque', packages: ['algorithm', 'algorithm2e'], required: 0, optional: 1});
  }
  for (const [name, definition] of definitions) {
    if (!table.has(name) && definition?.literal === true) {
      table.set(name, {capture: 'literal', required: 0, optional: 0, definition: true});
    }
  }
  return table;
}

const opaqueLiteral = new Set(['comment', 'filecontents', 'filecontents*']);
const protectedEnvironments = new Set(['preamble','latexonly','htmlonly','thisone','countedcomment',
  'notthisone','conditional','redcomment','allversions*']);
const defaultLiteralActive = new Map(defaultLiteralEnvironments);
// Block 3E step 11 environments are non-literal structures once their real
// definition is read (math array, minipage, flushleft text). Keep them in the
// capture record table, but let the lexer see their inner boundaries so the
// definition-driven importers can parse them instead of treating the whole
// body as one opaque literal.
for (const name of ['strings', 'source', 'noverb', 'SourceCodeFrame',
  'Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample']) {
  defaultLiteralActive.delete(name);
}

export const isBlock1dOpaqueEnvironment = name => opaqueLiteral.has(name) || protectedEnvironments.has(name);

// Parse the opening argument list on its own line(s) for environments whose
// verbatim scanner only starts after the arguments are read. Whitespace and
// comments between arguments are allowed as TeX allows; every argument's raw
// spelling is kept so callers never rewrite a language name or key list.
export function literalEnvironmentOpening(source, start, name, info = literalEnvironmentInfo(name)) {
  const marker = '\\begin{' + name + '}';
  if (!source.startsWith(marker, start)) return null;
  let cursor = start + marker.length;
  const args = [];
  const optionalLimit = Number.isInteger(info?.optional) ? info.optional : 0;
  const requiredLimit = Number.isInteger(info?.required) ? info.required : 0;
  let optionalUsed = 0, requiredUsed = 0;
  for (;;) {
    const next = skipTrivia(source, cursor);
    const char = source[next];
    if (char === '[' && optionalUsed < optionalLimit && requiredUsed === 0) {
      const end = groupEnd(source, next);
      if (end < 0) return {marker, markerEnd: start + marker.length, arguments: args,
        cursor, bodyStart: null, unterminated: true};
      const raw = source.slice(next, end);
      args.push({kind: 'optional', raw, value: raw.slice(1, -1)});
      cursor = end;
      optionalUsed++;
      continue;
    }
    if (char === '{' && requiredUsed < requiredLimit) {
      const end = groupEnd(source, next);
      if (end < 0) return {marker, markerEnd: start + marker.length, arguments: args,
        cursor, bodyStart: null, unterminated: true};
      const raw = source.slice(next, end);
      args.push({kind: 'required', raw, value: raw.slice(1, -1)});
      cursor = end;
      requiredUsed++;
      continue;
    }
    break;
  }
  const lineEnd = /^[ \t]*(?:%[^\r\n]*)?(?:\r\n|\r|\n)/.exec(source.slice(cursor));
  return {
    marker, markerEnd: start + marker.length, arguments: args, cursor,
    bodyStart: lineEnd ? cursor + lineEnd[0].length : null,
    ...(lineEnd ? {lineEnd: lineEnd[0]} : {}),
  };
}

const algorithmNames = new Set(['algorithm', 'algorithm*', 'algorithmic']);

// Pseudocode has ordinary TeX delimiters, including inline closes. Keep it
// opaque to callers while using the lexer to ignore comments and literal code.
export function algorithmEnd(source, name, from, table = defaultLiteralActive) {
  const inner = new Map(table);
  for (const key of algorithmNames) inner.delete(key);
  let groups = 0, depth = 0;
  for (const token of sourceStructure(source.slice(from), {literalEnvironments: inner})) {
    if (token.kind === 'group') groups = Math.max(0, groups + (token.value === '{' ? 1 : -1));
    if (groups) continue;
    if (token.value === '\\begin{' + name + '}') depth++;
    if (token.value === '\\end{' + name + '}' && depth-- === 0)
      return {index: from + token.index, end: from + token.end};
  }
  return null;
}

export function literalEnvironmentClose(source, name, from, namedComment=false, literalEnvironments) {
  const literalTable = literalEnvironments ?? defaultLiteralActive;
  if (!literalTable.has(name) && !opaqueLiteral.has(name) && !namedComment) return null;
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
  // Strict verbatim providers (minted/minted2) likewise require the marker at
  // column zero, while allowing the horizontal padding fvextra accepts after it.
  const strict = name === 'comment' || namedComment;
  const strictEnd = literalTable.get?.(name)?.strictEnd === true ||
    literalEnvironmentInfo(name)?.strictEnd === true;
  const leading = strict || strictEnd ? '' : '[ \\t]*';
  const trailing = strict ? '' : '[ \\t]*';
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const close = new RegExp('^' + leading + '\\\\end\\{' + escaped + '\\}' + trailing + '(?=\\r|\\n|$)', 'gm');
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

export function skipTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

export function documentOpening(source) {
  for(const token of staticCommands(source,{environments:true})){
    if(token.value==='\\begin{document}')return token.index;
    if(token.value==='\\endinput')break;
  }
  return -1;
}

// A caller may recognize literal engine tests. Unknown conditions still
// suppress both branches, including any nested known test.
export function* staticCommands(source,{definitions=false,environments=false,branchValue,includeUnknown=false}={}) {
  const branches=branchValue?[]:null;
  let conditional = 0, groups = 0, skip = 0;
  for (const token of sourceStructure(source)) {
    if (environments && token.kind==='begin' && token.topLevel && token.index>=skip && !conditional && !groups) yield token;
    if (!token.topLevel || token.index < skip || !['command','definition'].includes(token.kind)) continue;
    const name = token.value.slice(1);
    const next = skipTrivia(source, token.end);
    if (name === 'newif' || name === 'let' || /^(?:[gex]?def)$/.test(name)) {
      if(definitions&&!conditional&&!groups&&name!=='newif')yield token;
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
    } else if (name === 'fi') {
      if (branches?.pop() !== true) conditional = Math.max(0, conditional-1);
    } else if (name === 'else' && branches?.length) {
      const active=branches.at(-1);
      if (active!=null) {
        conditional+=active?1:-1;
        branches[branches.length-1]=!active;
      }
    } else if (/^if(?:$|[A-Za-z])/.test(name) &&
        !/^(?:ifthenelse|ifboolexpr|ifdef|ifcsdef|ifundef|ifcsundef|if(?:cs)?defempty|ifstrequal|ifblank|ifstrempty|ifbool|iftoggle|ifnumcomp|ifdimcomp)$/.test(name)) {
      const active=branchValue?.(token.value);
      branches?.push(active);
      if (active!==true) conditional++;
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
    else if (!groups && (!conditional || (includeUnknown && !branches?.includes(false)))) {
      // Option readers need to distinguish an uncertain assignment from
      // an inactive one. Never expose the latter as an effective command.
      yield conditional ? {...token,conditional:true} : token;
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

// An inline lexer consumes TeX-looking text literally, including % and \input.
// Retain offsets so the code editor can replace just the body or lexer name.
export function inlineListingAt(source, index = 0) {
  const name = /^\\(mintinline|mint|lstinline)(?![A-Za-z@])/.exec(source.slice(index))?.[1];
  if (!name) return null;
  let at = index + name.length + 1;
  const optionAt = at;
  at = skipTrivia(source, at);
  let options = null;
  if (source[at] === '[') {
    const end = groupEnd(source, at);
    if (end < 0) return null;
    options = {from: at + 1, to: end - 1};
    at = skipTrivia(source, end);
  }
  let lexer = null;
  if (name !== 'lstinline') {
    const language = /^\{[A-Za-z0-9+_.#-]+\}/.exec(source.slice(at));
    if (!language) return null;
    lexer = {from: at + 1, to: at + language[0].length - 1};
    at = skipTrivia(source, lexer.to + 1);
  }
  const delimiter = source[at];
  if (!delimiter || /[\\}\s]/.test(delimiter)) return null;
  const from = at + 1;
  const to = delimiter === '{' ? literalArgumentEnd(source, at) - 1 : source.indexOf(delimiter, from);
  if (to < from || /[\r\n]/.test(source.slice(at, to))) return null;
  return {name, optionAt, options, lexer, from, to, end: to + 1};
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
export function* sourceStructure(source, {groupMath = true, commentEnvironments, literalEnvironments, onLiteral} = {}) {
  const literalTable = literalEnvironments ?? defaultLiteralActive;
  // Breaks are guarded so a single \r\n can never backtrack into \r + \n and
  // masquerade as a two-break blank line.
  const pattern = /%[^\r\n]*|\\(begin|end)\{([^{}\r\n]+)\}|\\verb\*?(?![A-Za-z])([^\sA-Za-z])|\\[A-Za-z]+|\\[\s\S]|\$\$|\$|[{}]|(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)(?:[ \t]*(?:\r\n|\r(?!\n)|\n))*/gu;
  const environments = [];
  let groups = 0, broken = false, match;
  while ((match = pattern.exec(source))) {
    const value = match[0], index = match.index;
    const literal = environments.at(-1);
    if (literalTable.has(literal)) {
      const from = Math.max(source.lastIndexOf('\n',index-1), source.lastIndexOf('\r',index-1)) + 1;
      const end = literalEnvironmentClose(source, literal, from, false, literalTable);
      onLiteral?.(index,end.end);
      if (end.unbounded) break;
      pattern.lastIndex = end.end;
      environments.pop();
      continue;
    }
    if (value.startsWith('%')) continue;
    if (/^\\(?:mintinline|mint|lstinline)$/.test(value)) {
      const listing = inlineListingAt(source, index);
      if (listing) {
        pattern.lastIndex = listing.end;
        yield {kind:'command', index, value, end:listing.end, listing, topLevel:!broken && !groups && !environments.length};
        continue;
      }
    }
    // \url and \href read their arguments verbatim: a literal % is not a
    // comment and braces inside the URL must not disturb the outer structure.
    if (/^\\(?:url|href)$/.test(value)) {
      const args=value==='\\url'?1:2;
      let cursor=pattern.lastIndex;
      for(let n=0;n<args && cursor>=0;n++){
        cursor=literalArgumentEnd(source,cursor);
        if(n===0&&cursor>=0)onLiteral?.(index,cursor);
      }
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
      onLiteral?.(index,pattern.lastIndex);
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
        const close = literalEnvironmentClose(source, match[2], pattern.lastIndex,namedComment,literalTable);
        pattern.lastIndex = close.end;
        yield {kind: 'opaque', value, name: match[2], index, end: close.end, unbounded: Boolean(close.unbounded), topLevel};
        continue;
      }
      const literalInfo = kind === 'begin' ? literalTable.get(match[2]) : null;
      if (literalInfo && algorithmNames.has(match[2])) {
        yield {index, end: pattern.lastIndex, value, kind, topLevel};
        const close = algorithmEnd(source, match[2], pattern.lastIndex, literalTable);
        if (!close) { broken = true; break; }
        pattern.lastIndex = close.end;
        continue;
      }
      if (literalInfo?.argumentLine === true || literalInfo?.strictEnd === true) {
        // Advance past the argument line before searching for the closing
        // marker so a fake \end inside multi-line options cannot truncate.
        const opening = literalEnvironmentOpening(source, index, match[2], literalInfo);
        yield {index, end: pattern.lastIndex, value, kind, topLevel: topLevel && !broken};
        if (!opening || opening.bodyStart == null) { broken = true; break; }
        const close = literalEnvironmentClose(source, match[2], opening.bodyStart, false, literalTable);
        if (close.unbounded) { broken = true; break; }
        pattern.lastIndex = close.end;
        onLiteral?.(index,close.end);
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
