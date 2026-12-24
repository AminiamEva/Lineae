import {sourceStructure, groupEnd} from './source-structure.mjs';
import {algorithmicEnvironmentDescriptor} from './environment-definitions.mjs';
import {isUnicodeLatex} from './packages.mjs';

const DOUBLE_BACKSLASH = '\\' + '\\';

function skipTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

function commandName(value) {
  return value === DOUBLE_BACKSLASH ? DOUBLE_BACKSLASH : value.slice(1);
}

function descriptor(kind, args, fields = {}) {
  return {kind, args, ...fields};
}

const CORE_LINES = new Map([
  ['State', descriptor('state', 0, {step: true, prefix: ''})],
  ['Statex', descriptor('statex', 0, {step: false, prefix: ''})],
  [DOUBLE_BACKSLASH, descriptor('break', 0, {step: true, prefix: ''})],
]);

const KEYWORD_LINES = new Map([
  ['While', descriptor('while', 1, {step: true, prefix: 'while ', blockStart: 'while',
    betweenArgs: ['', ' do']})],
  ['EndWhile', descriptor('endwhile', 0, {step: true, prefix: 'end while',
    blockClose: 'while', suppressNoend: true})],
  ['For', descriptor('for', 1, {step: true, prefix: 'for ', blockStart: 'for',
    betweenArgs: ['', ' do']})],
  ['EndFor', descriptor('endfor', 0, {step: true, prefix: 'end for',
    blockClose: 'for', suppressNoend: true})],
  ['ForAll', descriptor('forall', 1, {step: true, prefix: 'for all ', blockStart: 'for',
    betweenArgs: ['', ' do']})],
  ['Loop', descriptor('loop', 0, {step: true, prefix: 'loop', blockStart: 'loop'})],
  ['EndLoop', descriptor('endloop', 0, {step: true, prefix: 'end loop',
    blockClose: 'loop', suppressNoend: true})],
  ['Repeat', descriptor('repeat', 0, {step: true, prefix: 'repeat', blockStart: 'repeat'})],
  ['Until', descriptor('until', 1, {step: true, prefix: 'until ', blockClose: 'repeat',
    betweenArgs: ['', '']})],
  ['If', descriptor('if', 1, {step: true, prefix: 'if ', blockStart: 'if',
    betweenArgs: ['', ' then']})],
  ['ElsIf', descriptor('elsif', 1, {step: true, prefix: 'else if ', blockContinue: 'if',
    betweenArgs: ['', ' then']})],
  ['Else', descriptor('else', 0, {step: true, prefix: 'else', blockContinue: 'if'})],
  ['EndIf', descriptor('endif', 0, {step: true, prefix: 'end if',
    blockClose: 'if', suppressNoend: true})],
  ['Procedure', descriptor('procedure', 2, {step: true, prefix: 'procedure ',
    blockStart: 'procedure', betweenArgs: ['', '(', ')']})],
  ['EndProcedure', descriptor('endprocedure', 0, {step: true, prefix: 'end procedure',
    blockClose: 'procedure', suppressNoend: true})],
  ['Function', descriptor('function', 2, {step: true, prefix: 'function ',
    blockStart: 'function', betweenArgs: ['', '(', ')']})],
  ['EndFunction', descriptor('endfunction', 0, {step: true, prefix: 'end function',
    blockClose: 'function', suppressNoend: true})],
  ['Require', descriptor('require', 0, {step: false, prefix: 'Require: '})],
  ['Ensure', descriptor('ensure', 0, {step: false, prefix: 'Ensure: '})],
]);

const RESERVED_COMMANDS = new Set([
  ...CORE_LINES.keys(), ...KEYWORD_LINES.keys(),
  'Comment', 'Return', 'Call', 'textproc', 'BState',
]);

function numericArity(value) {
  const text = String(value ?? '').trim();
  return /^[0-9]$/.test(text) ? Number(text) : null;
}

function placeholderProblem(body, arity) {
  for (const match of String(body).matchAll(/#(.)/gs)) {
    const digit = match[1];
    if (!/^[1-9]$/.test(digit) || Number(digit) > arity) return true;
  }
  return false;
}

function substituteTemplate(body, args) {
  return String(body).replace(/#([1-9])/g, (_match, digit) => args[Number(digit) - 1] ?? '');
}

function customCommands(definitions, inline, inlineOptions) {
  const line = new Map();
  const inlineCommands = new Map();
  const unsafe = new Set();
  let overriddenBuiltin = false;
  for (const [name, entry] of definitions?.algorithmCommands ?? []) {
    if (entry?.redefined || entry?.redefinition || RESERVED_COMMANDS.has(name) ||
        name.startsWith('algorithmic')) {
      unsafe.add(name);
      if (RESERVED_COMMANDS.has(name) || name.startsWith('algorithmic')) overriddenBuiltin = true;
      continue;
    }
    const arity = numericArity(entry?.arity);
    const body = String(entry?.body ?? '');
    if (arity === null || placeholderProblem(body, arity)) {
      unsafe.add(name);
      continue;
    }
    const trimmed = body.trimStart();
    const leading = body.slice(0, body.length - trimmed.length);
    const head = /^\\(Statex|State)(?![A-Za-z])/.exec(trimmed);
    if (head) {
      const template = trimmed.slice(head[0].length);
      if (placeholderProblem(template, arity)) { unsafe.add(name); continue; }
      const check = substituteTemplate(template, Array.from({length: arity}, () => 'x'));
      const parsed = inline(check, false, inlineOptions);
      if (!parsed) { unsafe.add(name); continue; }
      line.set(name, descriptor(head[1] === 'Statex' ? 'statex' : 'state', arity, {
        step: head[1] !== 'Statex', prefix: '', custom: true, template, leading,
      }));
      continue;
    }
    const check = substituteTemplate(body, Array.from({length: arity}, () => 'x'));
    const parsed = inline(check, false, inlineOptions);
    if (!parsed) { unsafe.add(name); continue; }
    inlineCommands.set(name, {arity, body});
  }
  return {line, inlineCommands, unsafe, overriddenBuiltin};
}

function collectLabels(nodes, labels = []) {
  for (const node of nodes ?? []) {
    if (node?.type === 'label' && node.attrs?.key != null) labels.push(String(node.attrs.key));
    if (Array.isArray(node?.content)) collectLabels(node.content, labels);
  }
  return labels;
}

function findAlgorithmicClose(source, from) {
  const token = '\\end{algorithmic}';
  let depth = 0;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') {
      if (source.startsWith(token, index) && depth === 0)
        return {start: index, end: index + token.length};
      if (source[index + 1] === '\\') index++;
      continue;
    }
    if (char === '%') {
      while (index < source.length && source[index] !== '\r' && source[index] !== '\n') index++;
      continue;
    }
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
  }
  return null;
}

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
  const editableRange = (from, to, kind = 'editable', trim = true) => {
    if (from < cursor || to < from) { fail(); return false; }
    if (from > cursor && !literalTo(from)) return false;
    let contentFrom = from, contentTo = to;
    if (trim) {
      while (contentFrom < contentTo && /[ \t\r\n]/.test(source[contentFrom])) contentFrom++;
      while (contentTo > contentFrom && /[ \t\r\n]/.test(source[contentTo - 1])) contentTo--;
    }
    if (contentFrom === contentTo) return literalTo(to);
    if (!literalTo(contentFrom)) return false;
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
  return {parts, nodes, literalTo, editableRange, literalRange,
    get cursor() { return cursor; }, set cursor(value) { cursor = value; }};
}

function parseBracedArgument(source, from, fail) {
  const at = skipTrivia(source, from);
  if (source[at] !== '{') { fail(); return null; }
  const end = groupEnd(source, at);
  if (end < 0) { fail(); return null; }
  return {open: at, close: end - 1, end, raw: source.slice(at + 1, end - 1)};
}

function importAlgorithmic(source, options, inline) {
  const definitions = options.environmentDefinitions;
  const descriptorInfo = algorithmicEnvironmentDescriptor('algorithmic', definitions);
  if (!descriptorInfo?.structured) return null;
  const start = source.length - source.trimStart().length;
  const marker = '\\begin{algorithmic}';
  if (!source.startsWith(marker, start)) return null;
  let cursor = start + marker.length;
  const optionAt = skipTrivia(source, cursor);
  let optionRaw = null;
  let bodyStart = cursor;
  if (source[optionAt] === '[') {
    const end = groupEnd(source, optionAt);
    if (end < 0) return null;
    optionRaw = source.slice(optionAt + 1, end - 1);
    bodyStart = end;
  }
  const close = findAlgorithmicClose(source, bodyStart);
  if (!close) return null;
  if (source.slice(close.end).trim()) return null;
  const token = optionRaw == null ? null : optionRaw.trim();
  if (token != null && !/^\d+$/.test(token)) return null;
  const numbering = {
    raw: optionRaw,
    token,
    step: token == null ? null : Number(token),
    display: token != null && token !== '0',
  };
  const noend = descriptorInfo.noend === true;
  const keywords = descriptorInfo.keywords === true;
  const custom = customCommands(definitions, inline, {
    colors: options.colors, declaration: options.declaration,
    acronym: options.acronym, glossary: options.glossary,
  });
  if (custom.overriddenBuiltin) return null;
  const lineMap = new Map([...CORE_LINES, ...(keywords ? KEYWORD_LINES : []), ...custom.line]);
  const body = source.slice(bodyStart, close.start);
  const bodyTokens = [...sourceStructure(body)];
  const lineTokens = bodyTokens.filter(entry => entry.topLevel && entry.kind === 'command' &&
    lineMap.has(commandName(entry.value)));
  const leadingTrivia = skipTrivia(body, 0);
  if (!lineTokens.length) {
    if (leadingTrivia !== body.length) return null;
    const leading = body;
    return {
      type: 'blockquote',
      attrs: {
        latexEnvironment: 'algorithmic',
        algorithmicSource: {
          source, name: 'algorithmic',
          provider: descriptorInfo.provider,
          family: descriptorInfo.family,
          keywords, keywordsProvider: descriptorInfo.keywordsProvider ?? null,
          noend, options: [...(descriptorInfo.options ?? [])],
          numbering,
          prefix: source.slice(0, bodyStart),
          leading,
          suffix: source.slice(close.start),
          lines: [], count: 1,
        },
      },
      content: [{type: 'paragraph'}],
    };
  }
  if (lineTokens[0].index !== leadingTrivia) return null;
  const leading = source.slice(bodyStart, bodyStart + lineTokens[0].index);
  let failed = false;
  const fail = () => { failed = true; };
  const lines = [];
  const content = [];
  const stack = [];
  let depth = 0;
  let counter = 0;
  let rem = 0;
  const inlineOptions = {
    colors: options.colors, declaration: options.declaration,
    acronym: options.acronym, glossary: options.glossary,
  };
  const isInlineMacro = name =>
    custom.inlineCommands.has(name) || custom.unsafe.has(name) ||
    (keywords && (name === 'Return' || name === 'Call' || name === 'textproc'));

  for (let index = 0; index < lineTokens.length && !failed; index++) {
    const entry = lineTokens[index];
    const name = commandName(entry.value);
    const def = lineMap.get(name);
    if (!def || custom.unsafe.has(name) && !lineMap.has(name)) { fail(); break; }
    const lineStart = bodyStart + entry.index;
    const lineEnd = index + 1 < lineTokens.length
      ? bodyStart + lineTokens[index + 1].index : close.start;
    const commandEnd = bodyStart + entry.end;
    const builder = createBuilder(source, lineStart, inline, inlineOptions, fail);
    builder.literalTo(commandEnd);
    let argParts = [];
    let afterArgs = commandEnd;
    if (def.custom) {
      const args = [];
      for (let arg = 0; arg < def.args && !failed; arg++) {
        const argument = parseBracedArgument(source, afterArgs, fail);
        if (!argument) break;
        builder.literalTo(argument.open + 1);
        if (!builder.editableRange(argument.open + 1, argument.close, 'argument', false)) break;
        builder.literalTo(argument.end);
        argParts.push(argument);
        args.push(argument.raw);
        afterArgs = argument.end;
      }
      if (failed) break;
      const renderedSource = substituteTemplate(def.template, args);
      const rendered = inline(renderedSource, false, inlineOptions);
      if (!rendered) { fail(); break; }
      const literalEnd = def.args === 0 ? Math.min(skipTrivia(source, afterArgs), lineEnd) : afterArgs;
      const commandRaw = source.slice(lineStart, literalEnd);
      if (def.args === 0) {
        // Replace the builder's literal command part with command + skipped trivia.
        builder.parts.length = 0;
        builder.parts.push({kind: 'literal', raw: commandRaw,
          nodeFrom: 0, nodeTo: rendered.length, nodes: structuredClone(rendered)});
        builder.nodes.length = 0;
        builder.nodes.push(...rendered);
        builder.cursor = literalEnd;
      } else {
        // Keep command/argument source as one protected rendered span.
        builder.parts.length = 0;
        builder.parts.push({kind: 'literal', raw: commandRaw,
          nodeFrom: 0, nodeTo: rendered.length, nodes: structuredClone(rendered)});
        builder.nodes.length = 0;
        builder.nodes.push(...rendered);
        builder.cursor = literalEnd;
      }
      afterArgs = literalEnd;
    } else {
      for (let arg = 0; arg < def.args && !failed; arg++) {
        const argument = parseBracedArgument(source, afterArgs, fail);
        if (!argument) break;
        builder.literalTo(argument.open + 1);
        const nodeFrom = builder.nodes.length;
        if (!builder.editableRange(argument.open + 1, argument.close, 'argument', true)) break;
        const nodeTo = builder.nodes.length;
        builder.literalTo(argument.end);
        argParts.push({...argument, nodeFrom, nodeTo});
        afterArgs = argument.end;
      }
      if (failed) break;
      if (def.args === 0) {
        const next = Math.min(skipTrivia(source, afterArgs), lineEnd);
        builder.literalTo(next);
        afterArgs = next;
      }
    }
    if (afterArgs > lineEnd) { fail(); break; }
    const payloadText = source.slice(afterArgs, lineEnd);
    const payloadTokens = [...sourceStructure(payloadText)].filter(entry =>
      entry.topLevel && entry.kind === 'command');
    let payloadCursor = afterArgs;
    for (const tokenEntry of payloadTokens) {
      if (failed) break;
      const tokenName = commandName(tokenEntry.value);
      const abs = afterArgs + tokenEntry.index;
      if (abs < payloadCursor) continue;
      const isComment = tokenName === 'Comment';
      const isBuiltinInline = keywords && (tokenName === 'Return' || tokenName === 'Call' ||
        tokenName === 'textproc');
      const isCustomInline = custom.inlineCommands.has(tokenName) || custom.unsafe.has(tokenName);
      if (!isComment && !isBuiltinInline && !isCustomInline) continue;
      if (abs > payloadCursor && !builder.editableRange(payloadCursor, abs)) break;
      if (failed) break;
      if (isComment) {
        const arg = parseBracedArgument(source, abs + tokenEntry.value.length, fail);
        if (!arg) break;
        builder.literalTo(arg.open + 1);
        if (!builder.editableRange(arg.open + 1, arg.close, 'comment', false)) break;
        builder.literalTo(arg.end);
        payloadCursor = arg.end;
        continue;
      }
      if (custom.unsafe.has(tokenName)) { fail(); break; }
      if (isCustomInline) {
        const definition = custom.inlineCommands.get(tokenName);
        const args = [];
        let at = abs + tokenEntry.value.length;
        for (let arg = 0; arg < definition.arity && !failed; arg++) {
          const argument = parseBracedArgument(source, at, fail);
          if (!argument) break;
          args.push(argument.raw);
          at = argument.end;
        }
        if (failed) break;
        const end = definition.arity === 0 ? Math.min(skipTrivia(source, at), lineEnd) : at;
        const rendered = inline(substituteTemplate(definition.body, args), false, inlineOptions);
        if (!rendered) { fail(); break; }
        if (!builder.literalRange(abs, end, rendered)) break;
        payloadCursor = end;
        continue;
      }
      if (tokenName === 'Return') {
        const end = Math.min(skipTrivia(source, abs + tokenEntry.value.length), lineEnd);
        const rendered = inline('\\textbf{return} ', false, inlineOptions);
        if (!rendered) { fail(); break; }
        if (!builder.literalRange(abs, end, rendered)) break;
        payloadCursor = end;
        continue;
      }
      if (tokenName === 'Call') {
        const first = parseBracedArgument(source, abs + tokenEntry.value.length, fail);
        const second = first && parseBracedArgument(source, first.end, fail);
        if (!second) { fail(); break; }
        const renderedSource = '\\textsc{' + first.raw + '}' +
          (second.raw.trim() ? '(' + second.raw + ')' : '');
        const rendered = inline(renderedSource, false, inlineOptions);
        if (!rendered) { fail(); break; }
        if (!builder.literalRange(abs, second.end, rendered)) break;
        payloadCursor = second.end;
        continue;
      }
      if (tokenName === 'textproc') {
        const argument = parseBracedArgument(source, abs + tokenEntry.value.length, fail);
        if (!argument) break;
        const rendered = inline('\\textsc{' + argument.raw + '}', false, inlineOptions);
        if (!rendered) { fail(); break; }
        if (!builder.literalRange(abs, argument.end, rendered)) break;
        payloadCursor = argument.end;
        continue;
      }
    }
    if (failed) break;
    if (!builder.editableRange(payloadCursor, lineEnd)) break;
    if (builder.cursor !== lineEnd) { fail(); break; }
    const rawLine = source.slice(lineStart, lineEnd);
    if (builder.parts.map(part => part.raw).join('') !== rawLine) { fail(); break; }

    let lineDepth = depth;
    let blockRole = null;
    let blockKind = null;
    if (def.blockStart) {
      lineDepth = depth;
      blockKind = def.blockStart;
      blockRole = 'start';
      stack.push(def.blockStart);
      depth++;
    } else if (def.blockContinue) {
      if (stack.at(-1) !== def.blockContinue) { fail(); break; }
      lineDepth = depth - 1;
      blockKind = def.blockContinue;
      blockRole = 'continue';
    } else if (def.blockClose) {
      if (stack.at(-1) !== def.blockClose) { fail(); break; }
      stack.pop();
      lineDepth = depth - 1;
      depth--;
      blockKind = def.blockClose;
      blockRole = 'end';
    }
    const suppressed = def.suppressNoend === true && noend;
    const counted = !suppressed && def.step !== false;
    let lineNumber = counter;
    let number = null;
    if (counted) {
      counter += 1;
      rem += 1;
      if (numbering.token != null && String(rem) === numbering.token) {
        number = counter;
        rem = 0;
      }
      lineNumber = counter;
    }
    const labelNumber = counter;
    const rendered = {prefix: suppressed ? '' : (def.prefix ?? ''), inserts: [], commentIndexes: []};
    if (!suppressed && def.betweenArgs && argParts.length) {
      for (let boundary = 1; boundary <= def.args; boundary++) {
        const text = def.betweenArgs[boundary] ?? '';
        if (!text) continue;
        const part = argParts[boundary - 1];
        rendered.inserts.push({nodeIndex: part?.nodeTo ?? builder.nodes.length,
          text, kind: 'keyword'});
      }
    }
    for (const part of builder.parts) {
      if (part.kind === 'comment' && part.nodeTo > part.nodeFrom)
        rendered.commentIndexes.push(part.nodeFrom);
    }
    const labels = collectLabels(builder.nodes);
    const lineMeta = {
      from: lineStart, to: lineEnd,
      kind: def.kind,
      command: source.slice(lineStart, commandEnd),
      custom: def.custom === true,
      depth: lineDepth, lineNumber, number, showNumber: number != null,
      labelNumber, suppressed,
      ...(blockKind && {block: {kind: blockKind, role: blockRole}}),
      labels,
      rendered,
      parts: builder.parts,
    };
    lines.push(lineMeta);
    const lineAttrs = {
      kind: def.kind,
      command: lineMeta.command,
      depth: lineDepth,
      lineNumber,
      number,
      showNumber: number != null,
      labelNumber,
      suppressed,
      labels,
      prefix: rendered.prefix,
      inserts: rendered.inserts,
      commentIndexes: rendered.commentIndexes,
      ...(blockKind && {block: {kind: blockKind, role: blockRole}}),
      ...(def.custom && {custom: true}),
    };
    content.push({type: 'paragraph', attrs: {indent: false, algorithmLine: lineAttrs},
      ...(builder.nodes.length ? {content: builder.nodes} : {})});
  }
  if (failed || stack.length) return null;
  return {
    type: 'blockquote',
    attrs: {
      latexEnvironment: 'algorithmic',
      algorithmicSource: {
        source, name: 'algorithmic',
        provider: descriptorInfo.provider,
        family: descriptorInfo.family,
        keywords, keywordsProvider: descriptorInfo.keywordsProvider ?? null,
        noend, options: [...(descriptorInfo.options ?? [])],
        numbering,
        prefix: source.slice(0, bodyStart),
        leading,
        suffix: source.slice(close.start),
        lines, count: content.length,
      },
    },
    content,
  };
}

export function importAlgorithmicBlock(source, options, inline) {
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  if (!options.environmentDefinitions) return null;
  const block = String(source ?? '');
  const start = block.length - block.trimStart().length;
  if (!block.startsWith('\\begin{algorithmic}', start)) return null;
  const result = importAlgorithmic(block, options, inline);
  return result;
}

export function serializeAlgorithmicBlock(node, serialize) {
  const saved = node?.attrs?.algorithmicSource;
  if (!saved || node.type !== 'blockquote' ||
      node.attrs?.latexEnvironment !== 'algorithmic') return null;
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
  const lines = [];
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
    lines.push(output);
  }
  const rebuilt = saved.prefix + saved.leading + lines.join('') + saved.suffix;
  if (rebuilt === saved.source) return rebuilt;
  return rebuilt;
}
