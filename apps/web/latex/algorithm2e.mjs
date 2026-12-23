import {isUnicodeLatex} from './packages.mjs';
import {sourceStructure, groupEnd} from './source-structure.mjs';
import {algorithm2eOptionProfile} from './algorithm2e-profile.mjs';

const DOUBLE_BACKSLASH = '\\' + '\\';
const SEMICOLON = '\\;';
const IDENTIFIER = /^[A-Za-z@][A-Za-z0-9@]*$/;
const SIMPLE_TEMPLATE = /^[^\\{}%#]*$/;

function skipTrivia(source, index, end = source.length) {
  let cursor = index;
  while (cursor < end) {
    const char = source[cursor];
    if (/\s/.test(char)) { cursor++; continue; }
    if (char === '%') {
      while (cursor < end && source[cursor] !== '\r' && source[cursor] !== '\n') cursor++;
      continue;
    }
    break;
  }
  return cursor;
}

function parseBracedArgument(source, from, limit = source.length) {
  const at = skipTrivia(source, from, limit);
  if (source[at] !== '{') return null;
  const end = groupEnd(source, at);
  if (end < 0 || end > limit) return null;
  return {open: at, close: end - 1, end, raw: source.slice(at + 1, end - 1)};
}

function parseBracketArgument(source, from, limit = source.length) {
  const at = skipTrivia(source, from, limit);
  if (source[at] !== '[') return null;
  let depth = 0, braces = 0;
  for (let index = at + 1; index < limit; index++) {
    const char = source[index];
    if (char === '\\') { index++; continue; }
    if (char === '{') { braces++; continue; }
    if (char === '}') { if (!braces) return null; braces--; continue; }
    if (braces) continue;
    if (char === '[') depth++;
    else if (char === ']' && depth-- === 0)
      return {open: at, close: index, end: index + 1, raw: source.slice(at + 1, index)};
  }
  return null;
}

function firstWord(value) {
  return String(value ?? '').trim().split(/\s+/)[0] ?? '';
}

function parsePreambleDefinitions(preamble) {
  const definitions = {
    io: new Map([
      ['KwIn', {keyword: 'Input'}],
      ['KwOut', {keyword: 'Output'}],
      ['KwData', {keyword: 'Data'}],
      ['KwResult', {keyword: 'Result'}],
    ]),
    comments: new Map([
      ['tcc', {start: '/* ', end: ' */'}],
      ['tcp', {start: '// ', end: ''}],
    ]),
    functions: new Map(),
    keywords: new Map([
      ['KwTo', {text: 'to'}],
    ]),
    inlineFunctions: new Map(),
  };
  const unsupported = [];
  const stripped = String(preamble ?? '').replace(/\\[%{}]|%[^\r\n]*/g, token =>
    token[0] === '%' ? '' : token);
  if (/\\(?:re)?newcommand\*?\s*\{?\s*\\(?:KwIn|KwOut|KwData|KwResult|If|For|While|ForEach|ForAll|Return|KwRet|KwTo|tcc|tcp)\b/.test(stripped) ||
      /\\(?:def|gdef|edef|xdef)\s*\\(?:KwIn|KwOut|KwData|KwResult|If|For|While|ForEach|ForAll|Return|KwRet|KwTo|tcc|tcp)\b/.test(stripped)) {
    unsupported.push('redefined-default');
  }
  for (const token of sourceStructure(preamble ?? '')) {
    if (!token.topLevel || token.kind !== 'command') continue;
    if (!token.value.startsWith('\\SetKw')) continue;
    const name = token.value.slice(1);
    if (name === 'SetKwProg') {
      const first = parseBracedArgument(preamble, token.end);
      const second = first && parseBracedArgument(preamble, first.end);
      const third = second && parseBracedArgument(preamble, second.end);
      const fourth = third && parseBracedArgument(preamble, third.end);
      if (!fourth || !IDENTIFIER.test(first.raw.trim()) ||
          ![second.raw, third.raw, fourth.raw].every(value => SIMPLE_TEMPLATE.test(value))) {
        unsupported.push(name);
        continue;
      }
      definitions.functions.set(first.raw.trim(), {
        title: second.raw, is: third.raw, end: fourth.raw,
      });
      continue;
    }
    const first = parseBracedArgument(preamble, token.end);
    if (!first || !IDENTIFIER.test(first.raw.trim())) { unsupported.push(name); continue; }
    const command = first.raw.trim();
    if (name === 'SetKwInput' || name === 'SetKwInOut') {
      const second = parseBracedArgument(preamble, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) { unsupported.push(name); continue; }
      definitions.io.set(command, {keyword: second.raw, aligned: name === 'SetKwInOut'});
      continue;
    }
    if (name === 'SetKwComment') {
      const second = parseBracedArgument(preamble, first.end);
      const third = second && parseBracedArgument(preamble, second.end);
      if (!third || ![second.raw, third.raw].every(value => SIMPLE_TEMPLATE.test(value))) {
        unsupported.push(name);
        continue;
      }
      definitions.comments.set(command, {start: second.raw, end: third.raw});
      continue;
    }
    if (name === 'SetKw') {
      const second = parseBracedArgument(preamble, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) { unsupported.push(name); continue; }
      definitions.keywords.set(command, {text: second.raw});
      continue;
    }
    if (name === 'SetKwFunction') {
      const second = parseBracedArgument(preamble, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) { unsupported.push(name); continue; }
      definitions.inlineFunctions.set(command, {text: second.raw});
      continue;
    }
    unsupported.push(name);
  }
  return unsupported.length ? null : definitions;
}

const LOOP_COMMANDS = new Map([
  ['For', {kind: 'for', prefix: 'for ', longEnd: 'end for'}],
  ['While', {kind: 'while', prefix: 'while ', longEnd: 'end while'}],
  ['ForEach', {kind: 'foreach', prefix: 'foreach ', longEnd: 'end foreach'}],
  ['ForAll', {kind: 'forall', prefix: 'forall ', longEnd: 'end forall'}],
]);

const CONTROL_COMMANDS = new Set([
  '\\DontPrintSemicolon', '\\PrintSemicolon', '\\LinesNumbered', '\\LinesNotNumbered',
  '\\SetAlgoLined', '\\SetLine', '\\SetAlgoVlined', '\\SetVline',
  '\\SetAlgoNoLine', '\\SetNoLine', '\\SetAlgoNoEnd', '\\SetAlgoShortEnd',
  '\\SetAlgoLongEnd', '\\RestyleAlgo', '\\SetEndCharOfAlgoLine',
]);

function createBuilder(source, start, inline, inlineOptions, fail) {
  const parts = [];
  const nodes = [];
  let cursor = start;
  const literalTo = to => {
    if (to < cursor) { fail(); return false; }
    if (to > cursor) parts.push({kind: 'source', raw: source.slice(cursor, to)});
    cursor = to;
    return true;
  };
  const editableRange = (from, to, kind = 'editable', trim = false) => {
    if (from < cursor || to < from) { fail(); return false; }
    let contentFrom = from, contentTo = to;
    if (trim) {
      while (contentFrom < contentTo && /[ \t\r\n]/.test(source[contentFrom])) contentFrom++;
      while (contentTo > contentFrom && /[ \t\r\n]/.test(source[contentTo - 1])) contentTo--;
    }
    if (from > cursor && !literalTo(from)) return false;
    if (contentFrom === contentTo) return literalTo(to);
    if (contentFrom > cursor && !literalTo(contentFrom)) return false;
    const raw = source.slice(contentFrom, contentTo);
    const parsed = inline(raw, false, inlineOptions);
    if (!parsed) { fail(); return false; }
    if (!parsed.length) return literalTo(to);
    const nodeFrom = nodes.length;
    parts.push({kind, raw, nodeFrom, nodeTo: nodeFrom + parsed.length,
      nodes: structuredClone(parsed)});
    nodes.push(...parsed);
    cursor = contentTo;
    return literalTo(to);
  };
  const literalRange = (from, to, rendered, kind = 'literal') => {
    if (from < cursor || to < from) { fail(); return false; }
    if (from > cursor && !literalTo(from)) return false;
    const nodeFrom = nodes.length;
    parts.push({kind, raw: source.slice(from, to), nodeFrom,
      nodeTo: nodeFrom + rendered.length, nodes: structuredClone(rendered)});
    nodes.push(...rendered);
    cursor = to;
    return true;
  };
  return {start, parts, nodes, literalTo, editableRange, literalRange,
    get cursor() { return cursor; }, set cursor(value) { cursor = value; }};
}

function parseAlgorithm2e(source, options, inline) {
  const profile = options.algorithm2eProfile ??
    algorithm2eOptionProfile(options.algorithm2eOptions ?? []);
  if (!profile.supported) return null;
  const preamble = options.preamble ?? options.environmentDefinitions?.preamble ?? '';
  const definitions = parsePreambleDefinitions(preamble);
  if (!definitions) return null;
  const inlineOptions = {
    colors: options.colors, declaration: options.declaration,
    acronym: options.acronym, glossary: options.glossary,
  };
  const state = {
    blockStyle: profile.blockStyle,
    endStyle: profile.endStyle,
    linesNumbered: profile.linesnumbered,
    printSemicolon: profile.semicolon,
    endChar: ';',
    style: profile.style,
  };
  let lineCounter = 0;
  let labelCounter = null;
  let failed = false;
  const fail = () => { failed = true; return null; };
  const lines = [];
  const lineAttrsList = [];
  const content = [];
  const blocks = [];
  const localOverrides = [];

  const recordOverride = (command, from, to) => {
    localOverrides.push({
      command, from, to,
      blockStyle: state.blockStyle, endStyle: state.endStyle,
      linesNumbered: state.linesNumbered, printSemicolon: state.printSemicolon,
      style: state.style, endChar: state.endChar,
    });
  };

  const buildInlineRange = (builder, from, to) => {
    if (failed || from < 0 || to < from) return fail();
    const labels = [];
    const slice = source.slice(from, to);
    const tokens = [...sourceStructure(slice)].map(token =>
      ({...token, index: from + token.index, end: from + token.end}));
    if (tokens.some(token => token.kind === 'invalid')) return fail();
    let cursor = from;
    for (const token of tokens) {
      if (!token.topLevel || token.index < cursor || token.index >= to) continue;
      if (token.kind !== 'command') continue;
      let special = null;
      if (token.value === '\\nllabel') special = 'label';
      else if (token.value === '\\Return' || token.value === '\\KwRet') special = 'return';
      else if (token.value === '\\KwTo' || definitions.keywords.has(token.value.slice(1)))
        special = 'keyword';
      else if (definitions.inlineFunctions.has(token.value.slice(1))) special = 'function';
      if (!special) continue;
      if (token.index > cursor && !builder.editableRange(cursor, token.index, 'editable', false))
        return fail();
      if (special === 'label') {
        const argument = parseBracedArgument(source, token.end, to);
        if (!argument) return fail();
        if (!builder.literalRange(token.index, argument.end, [], 'literal')) return fail();
        const key = argument.raw.trim();
        if (!key) return fail();
        labels.push(key);
        cursor = argument.end;
        continue;
      }
      if (special === 'keyword' || special === 'return') {
        const isReturn = special === 'return';
        const definition = isReturn ? {text: 'return'} : definitions.keywords.get(token.value.slice(1));
        if (!definition) return fail();
        const after = token.end;
        const space = /^[ \t]+/.exec(source.slice(after, to));
        const nextAt = after + (space ? space[0].length : 0);
        if (source[nextAt] === '{' && definitions.keywords.has(token.value.slice(1)) && !isReturn) {
          const argument = parseBracedArgument(source, after, to);
          if (!argument) return fail();
          const keyword = [{type: 'text', text: definition.text + ' ', marks: [{type: 'bold'}]}];
          if (!builder.literalRange(token.index, argument.open + 1, keyword, 'literal')) return fail();
          const labelResult = buildInlineRange(builder, argument.open + 1, argument.close);
          if (!labelResult) return fail();
          labels.push(...labelResult.labels);
          if (!builder.literalTo(argument.end)) return fail();
          cursor = argument.end;
          continue;
        }
        if (isReturn && source[nextAt] === '{') {
          const argument = parseBracedArgument(source, after, to);
          if (!argument) return fail();
          const keyword = [{type: 'text', text: 'return ', marks: [{type: 'bold'}]}];
          if (!builder.literalRange(token.index, argument.open + 1, keyword, 'literal')) return fail();
          const labelResult = buildInlineRange(builder, argument.open + 1, argument.close);
          if (!labelResult) return fail();
          labels.push(...labelResult.labels);
          if (!builder.literalTo(argument.end)) return fail();
          cursor = argument.end;
          continue;
        }
        const hasSpace = Boolean(space) || source[nextAt] === '$';
        const end = after + (space ? space[0].length : 0);
        const rendered = [{
          type: 'text', text: definition.text + (hasSpace ? ' ' : ''),
          marks: [{type: 'bold'}],
        }];
        if (!builder.literalRange(token.index, end, rendered, 'literal')) return fail();
        cursor = end;
        continue;
      }
      const definition = definitions.inlineFunctions.get(token.value.slice(1));
      if (!definition) return fail();
      const space = /^[ \t]+/.exec(source.slice(token.end, to));
      const nextAt = token.end + (space ? space[0].length : 0);
      if (source[nextAt] === '{') {
        const argument = parseBracedArgument(source, token.end, to);
        if (!argument) return fail();
        const rendered = inline('\\texttt{' + definition.text + '}(' + argument.raw + ')', false, inlineOptions);
        if (!rendered) return fail();
        if (!builder.literalRange(token.index, argument.end, rendered, 'literal')) return fail();
        cursor = argument.end;
        continue;
      }
      const rendered = inline('\\texttt{' + definition.text + '}', false, inlineOptions);
      if (!rendered) return fail();
      const end = token.end + (space ? space[0].length : 0);
      if (!builder.literalRange(token.index, end, rendered, 'literal')) return fail();
      cursor = end;
    }
    if (cursor < to && !builder.editableRange(cursor, to, 'editable', false)) return fail();
    if (!builder.literalTo(to)) return fail();
    return {labels};
  };

  const numberLine = numbered => {
    if (numbered && state.linesNumbered) {
      lineCounter += 1;
      labelCounter = lineCounter;
      return {lineNumber: lineCounter, number: lineCounter, showNumber: true, labelNumber: lineCounter};
    }
    return {lineNumber: lineCounter, number: null, showNumber: false, labelNumber: labelCounter};
  };

  const pushLine = (builder, meta) => {
    if (failed) return -1;
    if (builder.cursor < builder.start) return fail();
    if (builder.parts.map(part => part.raw).join('') !== source.slice(builder.start, builder.cursor))
      return fail();
    const numbering = numberLine(meta.numbered !== false);
    const labels = [...(meta.labels ?? [])];
    const rendered = {
      prefix: meta.prefix ?? '',
      ...(meta.prefixStyle && {prefixStyle: meta.prefixStyle}),
      ...(meta.suffix && {suffix: meta.suffix}),
      inserts: meta.inserts ?? [],
      commentIndexes: meta.commentIndexes ?? [],
    };
    const lineMeta = {
      from: builder.start, to: builder.cursor,
      kind: meta.kind,
      ...(meta.command && {command: meta.command}),
      depth: meta.depth ?? 0,
      lineNumber: numbering.lineNumber,
      number: numbering.number,
      showNumber: numbering.showNumber,
      labelNumber: numbering.labelNumber,
      labels,
      rendered,
      ...(meta.block && {block: meta.block}),
      ...(meta.semicolon && {semicolon: meta.semicolon}),
      parts: builder.parts,
    };
    const lineAttr = {
      kind: meta.kind,
      ...(meta.command && {command: meta.command}),
      depth: meta.depth ?? 0,
      lineNumber: numbering.lineNumber,
      number: numbering.number,
      showNumber: numbering.showNumber,
      labelNumber: numbering.labelNumber,
      suppressed: false,
      labels,
      prefix: rendered.prefix,
      ...(rendered.prefixStyle && {prefixStyle: rendered.prefixStyle}),
      ...(rendered.suffix && {suffix: rendered.suffix}),
      inserts: rendered.inserts,
      commentIndexes: rendered.commentIndexes,
      ...(meta.block && {block: meta.block}),
      ...(meta.semicolon && {semicolon: meta.semicolon}),
    };
    const paragraph = {
      type: 'paragraph', attrs: {indent: false, algorithmLine: lineAttr},
      ...(builder.nodes.length ? {content: builder.nodes} : {}),
    };
    lines.push(lineMeta);
    lineAttrsList.push(lineAttr);
    content.push(paragraph);
    return lines.length - 1;
  };

  const isConstruct = value => {
    const name = value.slice(1);
    if (definitions.io.has(name) || definitions.comments.has(name)) return true;
    if (definitions.functions.has(name)) return true;
    if (LOOP_COMMANDS.has(name)) return true;
    if (['If', 'uIf', 'eIf'].includes(name)) return true;
    if (CONTROL_COMMANDS.has(value)) return true;
    if (['\\SetKwProg', '\\SetKwInput', '\\SetKwInOut', '\\SetKwComment', '\\SetKw', '\\SetKwFunction'].includes(value))
      return true;
    return false;
  };

  const parseLocalDefinition = token => {
    const name = token.value.slice(1);
    if (name === 'SetKwProg') {
      const first = parseBracedArgument(source, token.end);
      const second = first && parseBracedArgument(source, first.end);
      const third = second && parseBracedArgument(source, second.end);
      const fourth = third && parseBracedArgument(source, third.end);
      if (!fourth || !IDENTIFIER.test(first.raw.trim()) ||
          ![second.raw, third.raw, fourth.raw].every(value => SIMPLE_TEMPLATE.test(value)))
        return fail();
      definitions.functions.set(first.raw.trim(), {title: second.raw, is: third.raw, end: fourth.raw});
      recordOverride(token.value, token.index, fourth.end);
      return {next: fourth.end};
    }
    const first = parseBracedArgument(source, token.end);
    if (!first || !IDENTIFIER.test(first.raw.trim())) return fail();
    const command = first.raw.trim();
    if (name === 'SetKwInput' || name === 'SetKwInOut') {
      const second = parseBracedArgument(source, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) return fail();
      definitions.io.set(command, {keyword: second.raw, aligned: name === 'SetKwInOut'});
      recordOverride(token.value, token.index, second.end);
      return {next: second.end};
    }
    if (name === 'SetKwComment') {
      const second = parseBracedArgument(source, first.end);
      const third = second && parseBracedArgument(source, second.end);
      if (!third || ![second.raw, third.raw].every(value => SIMPLE_TEMPLATE.test(value))) return fail();
      definitions.comments.set(command, {start: second.raw, end: third.raw});
      recordOverride(token.value, token.index, third.end);
      return {next: third.end};
    }
    if (name === 'SetKw') {
      const second = parseBracedArgument(source, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) return fail();
      definitions.keywords.set(command, {text: second.raw});
      recordOverride(token.value, token.index, second.end);
      return {next: second.end};
    }
    if (name === 'SetKwFunction') {
      const second = parseBracedArgument(source, first.end);
      if (!second || !SIMPLE_TEMPLATE.test(second.raw)) return fail();
      definitions.inlineFunctions.set(command, {text: second.raw});
      recordOverride(token.value, token.index, second.end);
      return {next: second.end};
    }
    return fail();
  };

  const parseControl = token => {
    const name = token.value;
    if (name === '\\DontPrintSemicolon') state.printSemicolon = false;
    else if (name === '\\PrintSemicolon') state.printSemicolon = true;
    else if (name === '\\LinesNumbered') state.linesNumbered = true;
    else if (name === '\\LinesNotNumbered') state.linesNumbered = false;
    else if (name === '\\SetAlgoLined' || name === '\\SetLine') state.blockStyle = 'lined';
    else if (name === '\\SetAlgoVlined' || name === '\\SetVline') state.blockStyle = 'vlined';
    else if (name === '\\SetAlgoNoLine' || name === '\\SetNoLine') state.blockStyle = 'noline';
    else if (name === '\\SetAlgoNoEnd') state.endStyle = 'noend';
    else if (name === '\\SetAlgoShortEnd') state.endStyle = 'shortend';
    else if (name === '\\SetAlgoLongEnd') state.endStyle = 'longend';
    else if (name === '\\SetEndCharOfAlgoLine') {
      const argument = parseBracedArgument(source, token.end);
      if (!argument || !SIMPLE_TEMPLATE.test(argument.raw)) return fail();
      state.endChar = argument.raw;
      recordOverride(name, token.index, argument.end);
      return {next: argument.end};
    } else if (name === '\\RestyleAlgo') {
      const argument = parseBracedArgument(source, token.end);
      if (!argument) return fail();
      const style = argument.raw.trim();
      if (!['plain', 'boxed', 'ruled', 'algoruled', 'boxruled', 'tworuled', 'plainruled'].includes(style))
        return fail();
      state.style = style;
      recordOverride(name, token.index, argument.end);
      return {next: argument.end};
    } else return fail();
    recordOverride(name, token.index, token.end);
    return {next: token.end};
  };

  const parseIo = token => {
    const name = token.value.slice(1);
    const definition = definitions.io.get(name);
    const argument = parseBracedArgument(source, token.end);
    if (!argument || !definition) return fail();
    const builder = createBuilder(source, token.index, inline, inlineOptions, fail);
    if (!builder.literalTo(argument.open + 1)) return fail();
    const result = buildInlineRange(builder, argument.open + 1, argument.close);
    if (!result) return fail();
    if (!builder.literalTo(argument.end)) return fail();
    const index = pushLine(builder, {
      kind: 'io',
      command: token.value,
      depth: contextDepth,
      numbered: false,
      labels: result.labels,
      prefix: definition.keyword + ': ',
    });
    if (index < 0) return fail();
    return {next: argument.end};
  };

  const parseComment = token => {
    const name = token.value.slice(1);
    const definition = definitions.comments.get(name);
    if (!definition) return fail();
    let cursor = token.end;
    let starred = false;
    if (source[cursor] === '*') { starred = true; cursor++; }
    let option = null;
    if (starred) {
      const at = skipTrivia(source, cursor);
      if (source[at] === '[') {
        option = parseBracketArgument(source, at);
        if (!option) return fail();
        cursor = option.end;
      }
    }
    const argument = parseBracedArgument(source, cursor);
    if (!argument) return fail();
    const builder = createBuilder(source, token.index, inline, inlineOptions, fail);
    if (!builder.literalTo(argument.open + 1)) return fail();
    const result = buildInlineRange(builder, argument.open + 1, argument.close);
    if (!result) return fail();
    if (!builder.literalTo(argument.end)) return fail();
    const index = pushLine(builder, {
      kind: 'comment',
      command: token.value,
      depth: contextDepth,
      numbered: false,
      labels: result.labels,
      prefix: definition.start,
      prefixStyle: 'comment',
      suffix: definition.end,
    });
    if (index < 0) return fail();
    return {next: argument.end};
  };

  const endTextFor = (longEnd, blockStyle, endStyle, explicitNoEnd = false) => {
    if (explicitNoEnd || blockStyle === 'vlined' || endStyle === 'noend') return null;
    if (!longEnd) return null;
    return endStyle === 'longend' ? longEnd : firstWord(longEnd);
  };

  const makeBlock = (kind, depth) => {
    const block = {
      id: blocks.length, kind, depth,
      style: state.blockStyle,
      endStyle: state.endStyle,
      startLine: null, endLine: null, elseLine: null,
      bodyStartLine: null, contentEndLine: null,
      empty: true, vline: null, hook: null,
    };
    blocks.push(block);
    return block;
  };

  const parseIf = (token, depth, continuation) => {
    const name = token.value.slice(1);
    const commandEnd = token.end;
    if (source[skipTrivia(source, commandEnd)] === '(') return fail();
    const condition = parseBracedArgument(source, commandEnd);
    const body = condition && parseBracedArgument(source, condition.end);
    if (!body) return fail();
    if (name === 'eIf') {
      const elseBody = parseBracedArgument(source, body.end);
      if (!elseBody) return fail();
      const block = makeBlock('if', depth);
      const startBuilder = createBuilder(source, token.index, inline, inlineOptions, fail);
      if (!startBuilder.literalTo(condition.open + 1)) return fail();
      const result = buildInlineRange(startBuilder, condition.open + 1, condition.close);
      if (!result) return fail();
      if (!startBuilder.literalTo(body.open + 1)) return fail();
      const inserts = [{nodeIndex: startBuilder.nodes.length, text: ' then', kind: 'keyword'}];
      const startLine = pushLine(startBuilder, {
        kind: 'if', command: token.value, depth, numbered: true, labels: result.labels,
        prefix: 'if ', inserts, block: {kind: 'if', role: 'start', id: block.id},
      });
      if (startLine < 0) return fail();
      block.startLine = startLine;
      block.bodyStartLine = startLine + 1;
      if (!parseSequence(body.open + 1, body.close, depth + 1, block)) return fail();
      const elseBuilder = createBuilder(source, body.close, inline, inlineOptions, fail);
      if (!elseBuilder.literalTo(elseBody.open + 1)) return fail();
      const elseLine = pushLine(elseBuilder, {
        kind: 'else', command: '\\else', depth, numbered: true,
        prefix: 'else', block: {kind: 'if', role: 'continue', id: block.id},
      });
      if (elseLine < 0) return fail();
      block.elseLine = elseLine;
      if (!parseSequence(elseBody.open + 1, elseBody.close, depth + 1, block)) return fail();
      block.contentEndLine = lines.length - 1;
      block.empty = block.bodyStartLine > block.contentEndLine;
      const endText = endTextFor('end if', block.style, block.endStyle);
      if (endText !== null) {
        const endBuilder = createBuilder(source, elseBody.close, inline, inlineOptions, fail);
        if (!endBuilder.literalTo(elseBody.end)) return fail();
        const endLine = pushLine(endBuilder, {
          kind: 'end', command: '\\end', depth, numbered: true, prefix: endText,
          block: {kind: 'if', role: 'end', id: block.id},
        });
        if (endLine < 0) return fail();
        block.endLine = endLine;
      }
      return {next: elseBody.end};
    }
    const block = makeBlock('if', depth);
    const startBuilder = createBuilder(source, token.index, inline, inlineOptions, fail);
    if (!startBuilder.literalTo(condition.open + 1)) return fail();
    const result = buildInlineRange(startBuilder, condition.open + 1, condition.close);
    if (!result) return fail();
    if (!startBuilder.literalTo(body.open + 1)) return fail();
    const inserts = [{nodeIndex: startBuilder.nodes.length, text: ' then', kind: 'keyword'}];
    const startLine = pushLine(startBuilder, {
      kind: 'if', command: token.value, depth, numbered: true, labels: result.labels,
      prefix: 'if ', inserts, block: {kind: 'if', role: 'start', id: block.id},
    });
    if (startLine < 0) return fail();
    block.startLine = startLine;
    block.bodyStartLine = startLine + 1;
    if (!parseSequence(body.open + 1, body.close, depth + 1, block)) return fail();
    block.contentEndLine = lines.length - 1;
    block.empty = block.bodyStartLine > block.contentEndLine;
    const endText = endTextFor('end if', block.style, block.endStyle, name === 'uIf');
    if (endText !== null) {
      const endBuilder = createBuilder(source, body.close, inline, inlineOptions, fail);
      if (!endBuilder.literalTo(body.end)) return fail();
      const endLine = pushLine(endBuilder, {
        kind: 'end', command: '\\end', depth, numbered: true, prefix: endText,
        block: {kind: 'if', role: 'end', id: block.id},
      });
      if (endLine < 0) return fail();
      block.endLine = endLine;
    }
    return {next: body.end};
  };

  const parseLoop = (token, depth) => {
    const name = token.value.slice(1);
    const descriptor = LOOP_COMMANDS.get(name);
    if (!descriptor) return fail();
    if (source[skipTrivia(source, token.end)] === '(') return fail();
    const condition = parseBracedArgument(source, token.end);
    const body = condition && parseBracedArgument(source, condition.end);
    if (!body) return fail();
    const block = makeBlock(descriptor.kind, depth);
    const startBuilder = createBuilder(source, token.index, inline, inlineOptions, fail);
    if (!startBuilder.literalTo(condition.open + 1)) return fail();
    const result = buildInlineRange(startBuilder, condition.open + 1, condition.close);
    if (!result) return fail();
    if (!startBuilder.literalTo(body.open + 1)) return fail();
    const inserts = [{nodeIndex: startBuilder.nodes.length, text: ' do', kind: 'keyword'}];
    const startLine = pushLine(startBuilder, {
      kind: descriptor.kind, command: token.value, depth, numbered: true, labels: result.labels,
      prefix: descriptor.prefix, inserts, block: {kind: descriptor.kind, role: 'start', id: block.id},
    });
    if (startLine < 0) return fail();
    block.startLine = startLine;
    block.bodyStartLine = startLine + 1;
    if (!parseSequence(body.open + 1, body.close, depth + 1, block)) return fail();
    block.contentEndLine = lines.length - 1;
    block.empty = block.bodyStartLine > block.contentEndLine;
    const endText = endTextFor(descriptor.longEnd, block.style, block.endStyle);
    if (endText !== null) {
      const endBuilder = createBuilder(source, body.close, inline, inlineOptions, fail);
      if (!endBuilder.literalTo(body.end)) return fail();
      const endLine = pushLine(endBuilder, {
        kind: 'end', command: '\\end', depth, numbered: true, prefix: endText,
        block: {kind: descriptor.kind, role: 'end', id: block.id},
      });
      if (endLine < 0) return fail();
      block.endLine = endLine;
    }
    return {next: body.end};
  };

  const parseFunction = (token, depth) => {
    const name = token.value.slice(1);
    const definition = definitions.functions.get(name);
    if (!definition) return fail();
    if (source[skipTrivia(source, token.end)] === '(') return fail();
    const signature = parseBracedArgument(source, token.end);
    const body = signature && parseBracedArgument(source, signature.end);
    if (!body) return fail();
    const block = makeBlock('function', depth);
    const startBuilder = createBuilder(source, token.index, inline, inlineOptions, fail);
    if (!startBuilder.literalTo(signature.open + 1)) return fail();
    const result = buildInlineRange(startBuilder, signature.open + 1, signature.close);
    if (!result) return fail();
    if (!startBuilder.literalTo(body.open + 1)) return fail();
    const inserts = definition.is ? [{nodeIndex: startBuilder.nodes.length, text: definition.is, kind: 'keyword'}] : [];
    const prefix = definition.title ? definition.title + ' ' : '';
    const startLine = pushLine(startBuilder, {
      kind: 'function', command: token.value, depth, numbered: true, labels: result.labels,
      prefix, inserts, block: {kind: 'function', role: 'start', id: block.id},
    });
    if (startLine < 0) return fail();
    block.startLine = startLine;
    block.bodyStartLine = startLine + 1;
    if (!parseSequence(body.open + 1, body.close, depth + 1, block)) return fail();
    block.contentEndLine = lines.length - 1;
    block.empty = block.bodyStartLine > block.contentEndLine;
    const endText = endTextFor(definition.end, block.style, block.endStyle);
    if (endText !== null) {
      const endBuilder = createBuilder(source, body.close, inline, inlineOptions, fail);
      if (!endBuilder.literalTo(body.end)) return fail();
      const endLine = pushLine(endBuilder, {
        kind: 'end', command: '\\end', depth, numbered: true, prefix: endText,
        block: {kind: 'function', role: 'end', id: block.id},
      });
      if (endLine < 0) return fail();
      block.endLine = endLine;
    }
    return {next: body.end};
  };

  let contextDepth = 0;

  const parseStatement = (start, contentEnd, terminator, depth) => {
    const builder = createBuilder(source, start, inline, inlineOptions, fail);
    const result = buildInlineRange(builder, start, contentEnd);
    if (!result) return fail();
    let semicolon = null;
    if (terminator) {
      if (terminator.value === SEMICOLON) {
        const printed = state.printSemicolon;
        const rendered = printed ? [{type: 'text', text: state.endChar}] : [];
        if (!builder.literalRange(terminator.index, terminator.end, rendered, 'literal')) return fail();
        semicolon = {source: SEMICOLON, printed, char: state.endChar};
      } else {
        if (!builder.literalRange(terminator.index, terminator.end, [], 'literal')) return fail();
        semicolon = {source: DOUBLE_BACKSLASH, printed: false, char: null};
      }
    }
    if (!builder.literalTo(terminator ? terminator.end : contentEnd)) return fail();
    if (!terminator && result.labels.length > 0 &&
        builder.nodes.every(node => node.type === 'text' && !String(node.text ?? '').trim())) {
      const previous = lines.at(-1);
      if (previous) {
        previous.labels = [...new Set([...(previous.labels ?? []), ...result.labels])];
        lineAttrsList[lineAttrsList.length - 1].labels = [...previous.labels];
      }
      return {next: contentEnd};
    }
    const payloadHead = source.slice(start, contentEnd).trimStart();
    const kind = /^\\(?:Return|KwRet)(?![A-Za-z])/.test(payloadHead) ? 'return' : 'statement';
    const index = pushLine(builder, {
      kind, command: terminator ? terminator.value : null, depth, numbered: true,
      labels: result.labels, semicolon,
    });
    if (index < 0) return fail();
    return {next: terminator ? terminator.end : contentEnd};
  };

  const parseConstruct = (token, depth) => {
    contextDepth = depth;
    const value = token.value;
    if (definitions.io.has(value.slice(1))) return parseIo(token);
    if (definitions.comments.has(value.slice(1))) return parseComment(token);
    if (definitions.functions.has(value.slice(1))) return parseFunction(token, depth);
    if (value === '\\If' || value === '\\uIf' || value === '\\eIf') return parseIf(token, depth);
    if (LOOP_COMMANDS.has(value.slice(1))) return parseLoop(token, depth);
    if (CONTROL_COMMANDS.has(value)) return parseControl(token);
    if (value.startsWith('\\SetKw')) return parseLocalDefinition(token);
    return fail();
  };

  const parseSequence = (start, end, depth, parentBlock) => {
    const slice = source.slice(start, end);
    const rawTokens = [...sourceStructure(slice)];
    if (rawTokens.some(token => token.kind === 'invalid')) return fail();
    const tokens = rawTokens
      .filter(token => token.topLevel && token.kind !== 'blank' && token.kind !== 'group')
      .map(token => ({...token, index: token.index + start, end: token.end + start}));
    let cursor = start;
    let tokenIndex = 0;
    while (cursor < end) {
      cursor = skipTrivia(source, cursor, end);
      if (cursor >= end) break;
      while (tokenIndex < tokens.length && tokens[tokenIndex].index < cursor) tokenIndex++;
      const token = tokens[tokenIndex];
      if (token && token.index === cursor && token.kind === 'command' &&
          (isConstruct(token.value) || token.value.startsWith('\\SetKw'))) {
        const result = parseConstruct(token, depth);
        if (!result) return fail();
        cursor = result.next;
        continue;
      }
      if (token && token.index === cursor &&
          ['begin', 'end', 'opaque', 'definition'].includes(token.kind)) return fail();
      let contentEnd = end;
      let terminator = null;
      for (let index = tokenIndex; index < tokens.length; index++) {
        const entry = tokens[index];
        if (entry.index < cursor) continue;
        if (entry.index >= end) break;
        if (['begin', 'end', 'opaque', 'definition'].includes(entry.kind)) return fail();
        if (entry.kind === 'command' &&
            (entry.value === SEMICOLON || entry.value === DOUBLE_BACKSLASH)) {
          contentEnd = entry.index;
          terminator = entry;
          break;
        }
        if (entry.kind === 'command' && entry.index > cursor &&
            (isConstruct(entry.value) || entry.value.startsWith('\\SetKw'))) {
          contentEnd = entry.index;
          break;
        }
      }
      if (contentEnd === cursor && !terminator) return fail();
      const result = parseStatement(cursor, contentEnd, terminator, depth);
      if (!result) return fail();
      cursor = result.next;
    }
    return true;
  };

  if (!parseSequence(0, source.length, 0, null)) return null;
  if (failed) return null;

  const vlines = [];
  const hooks = [];
  const addVlineSpan = (block, style, fromLine, toLine) => {
    const hook = style === 'vlined';
    vlines.push({blockId: block.id, depth: block.depth, style, fromLine, toLine, hook});
    for (let lineIndex = fromLine; lineIndex <= toLine; lineIndex++) {
      const line = lines[lineIndex];
      if (!line) continue;
      line.vlines ??= [];
      if (!line.vlines.includes(block.depth)) line.vlines.push(block.depth);
      lineAttrsList[lineIndex].vlines = [...line.vlines];
    }
    if (hook) {
      hooks.push({blockId: block.id, depth: block.depth, line: toLine});
      const line = lines[toLine];
      if (line) {
        line.hooks ??= [];
        if (!line.hooks.includes(block.depth)) line.hooks.push(block.depth);
        lineAttrsList[toLine].hooks = [...line.hooks];
      }
    }
    return {fromLine, toLine, hook};
  };
  for (const block of blocks) {
    if (block.startLine === null) continue;
    const style = block.style;
    const spans = [];
    const anchors = [];
    if (block.elseLine !== null) {
      const parts = [
        [block.startLine + 1, block.elseLine - 1],
        [block.elseLine + 1, block.contentEndLine],
      ];
      for (const [fromLine, toLine] of parts) {
        if (fromLine > toLine) continue;
        if (style === 'noline') continue;
        const span = addVlineSpan(block, style, fromLine, toLine);
        spans.push(span);
        if (span.hook) anchors.push(toLine);
      }
    } else {
      const hasContent = block.contentEndLine !== null &&
        block.contentEndLine >= block.startLine + 1;
      const vlineVisible = style === 'vlined' ? true : style === 'lined' ? hasContent : false;
      if (vlineVisible) {
        const fromLine = hasContent ? block.startLine + 1 : block.startLine;
        const toLine = hasContent ? block.contentEndLine : block.startLine;
        const span = addVlineSpan(block, style, fromLine, toLine);
        spans.push(span);
        if (span.hook) anchors.push(toLine);
      }
    }
    if (spans.length) {
      block.vline = {
        spans,
        hook: spans.some(span => span.hook),
        ...(spans.length === 1 ? {fromLine: spans[0].fromLine, toLine: spans[0].toLine} : {}),
      };
    }
    if (anchors.length) block.hook = anchors.length === 1 ? {line: anchors[0]} : {lines: anchors};
  }
  for (let index = 0; index < lines.length; index++) {
    if (lines[index].vlines) lines[index].vlines.sort((a, b) => a - b);
    if (lines[index].hooks) lines[index].hooks.sort((a, b) => a - b);
    if (lineAttrsList[index].vlines) lineAttrsList[index].vlines = [...lines[index].vlines];
    if (lineAttrsList[index].hooks) lineAttrsList[index].hooks = [...lines[index].hooks];
  }

  const profileForStyle = algorithm2eOptionProfile([state.style]);
  const captionRules = profileForStyle.rules;
  const caption = {
    position: profileForStyle.captionPosition,
    name: 'Algorithm',
    counter: 'algocf',
    numbered: true,
    style: state.style,
    topRule: captionRules.top,
    captionRule: captionRules.caption,
    bottomRule: captionRules.bottom,
    rules: [
      ...(captionRules.top ? [{kind: 'top'}] : []),
      ...(captionRules.caption ? [{kind: 'caption-separator'}] : []),
      ...(captionRules.bottom ? [{kind: 'bottom'}] : []),
    ],
  };

  return {
    type: 'blockquote',
    attrs: {
      latexEnvironment: 'algorithm2e',
      algorithm2eSource: {
        source,
        name: 'algorithm2e',
        package: 'algorithm2e',
        provider: {kind: 'package', package: 'algorithm2e'},
        options: [...profile.options],
        profile: {
          ...profile,
          packageBlockStyle: profile.blockStyle,
          packageEndStyle: profile.endStyle,
          packageLinesNumbered: profile.linesnumbered,
          packageSemicolon: profile.semicolon,
          finalBlockStyle: state.blockStyle,
          finalEndStyle: state.endStyle,
          finalLinesNumbered: state.linesNumbered,
          finalPrintSemicolon: state.printSemicolon,
          finalStyle: state.style,
        },
        style: state.style,
        lines,
        blocks,
        vlines,
        hooks,
        caption,
        localOverrides,
        count: content.length,
      },
    },
    content: content.length ? content : [{type: 'paragraph'}],
  };
}

export function importAlgorithm2eBlock(source, options, inline) {
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  const text = String(source ?? '');
  if (!text.trim()) return null;
  const result = parseAlgorithm2e(text, options ?? {}, inline);
  if (!result || result.type !== 'blockquote') return null;
  if (result.content.length !== result.attrs.algorithm2eSource.count) return null;
  return result;
}

export function serializeAlgorithm2eBlock(node, serialize) {
  const saved = node?.attrs?.algorithm2eSource;
  if (!saved || node.type !== 'blockquote' || node.attrs?.latexEnvironment !== 'algorithm2e')
    return null;
  const content = node.content ?? [];
  if (!saved.lines?.length) {
    if (content.length !== 1 || content[0]?.type !== 'paragraph' ||
        content[0]?.content?.length) return null;
    return saved.source;
  }
  if (content.length !== saved.lines.length) return null;
  const inlineSource = nodes => {
    if (!nodes?.length) return '';
    const paragraph = serialize({type: 'paragraph', content: nodes});
    return paragraph.endsWith('\n\n') ? paragraph.slice(0, -2) : paragraph;
  };
  const edits = [];
  for (let index = 0; index < saved.lines.length; index++) {
    const line = saved.lines[index];
    const paragraph = content[index];
    if (!paragraph || paragraph.type !== 'paragraph' ||
        paragraph.attrs?.algorithmLine?.kind !== line.kind) return null;
    const nodes = paragraph.content ?? [];
    const originalCount = line.parts.reduce((count, part) =>
      count + (Number.isInteger(part.nodeFrom) && Number.isInteger(part.nodeTo)
        ? part.nodeTo - part.nodeFrom : 0), 0);
    if (nodes.length !== originalCount) return null;
    let output = '';
    for (const part of line.parts) {
      if (part.kind === 'source') {
        output += part.raw;
        continue;
      }
      const current = nodes.slice(part.nodeFrom, part.nodeTo);
      const currentSource = inlineSource(current);
      const snapshotSource = inlineSource(part.nodes ?? []);
      if (part.kind === 'literal') {
        if (currentSource !== snapshotSource) return null;
        output += part.raw;
        continue;
      }
      output += currentSource === snapshotSource ? part.raw : currentSource;
    }
    const original = saved.source.slice(line.from, line.to);
    if (output !== original) edits.push({from: line.from, to: line.to, value: output});
  }
  edits.sort((a, b) => b.from - a.from);
  for (let index = 1; index < edits.length; index++) {
    if (edits[index].to > edits[index - 1].from) return null;
  }
  return edits.reduce((value, edit) =>
    value.slice(0, edit.from) + edit.value + value.slice(edit.to), saved.source);
}
