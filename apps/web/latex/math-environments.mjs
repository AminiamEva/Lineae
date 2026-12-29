import {packageFormulaBindings,packageFormulaMacros} from './package-formulas.mjs';
import {sourceStructure,skipTrivia,groupEnd} from './source-structure.mjs';
import {scientificPackageConfiguration} from './packages.mjs';
import {scientificMathAlphabets} from './math-symbols.mjs';
import {scientificSourceCommands} from './scientific-symbols.mjs';
import {verifiedXeAlphabet} from './xe-alphabet-fonts.mjs';
import {verifiedPhysicsProvider,verifiedDerivativeFormula,scientificFormulaProjection} from './package-commands.mjs';
import {environmentEnd} from './tblr.mjs';

const standalone = /^(?:(?:align|alignat|flalign|gather|multline|equation|eqnarray)\*?|displaymath)$/;
const inner = /^(?:[pbBvV]?matrix|cases|array|smallmatrix|aligned|alignedat|split|gathered)$/;

const sourceOnlyCommands = new Map([
  ['siunitx', ['num', 'numlist', 'numrange', 'qty', 'qtylist', 'qtyrange', 'unit', 'SI', 'SIlist', 'SIrange', 'si', 'ang']],
  ['mhchem', ['ce', 'pu']],
  ['pbsifont', ['bsifamily']],
]);
const equationMetadata = new Set(['label', 'tag', 'notag', 'nonumber', 'intertext', 'shortintertext']);
const scientificMathContexts = new WeakMap();

function boldMacroUsers(definitions, alphabets) {
  const bold = new Set([...alphabets].filter(([, alphabet]) => alphabet.owner === 'bm').map(([name]) => name));
  if (!bold.size) return bold;
  const callers = new Map();
  for (const [name, definition] of definitions ?? []) {
    if (typeof definition?.body !== 'string') continue;
    for (const token of sourceStructure(definition.body, {groupMath: false})) {
      if (token.kind !== 'command') continue;
      const callee = token.value.slice(1);
      if (!callers.has(callee)) callers.set(callee, new Set());
      callers.get(callee).add(name);
    }
  }
  // Walk from the bold commands through their callers, visiting each name once.
  for (const name of bold) for (const caller of callers.get(name) ?? []) bold.add(caller);
  return bold;
}

export function scientificMathSourceOnly(latex, {engine, environmentDefinitions} = {}, inline = false) {
  if (!environmentDefinitions) return false;
  // MathLive has no optional order argument. In either profile, only
  // project a call whose complete ordered form can be restored.
  if (/\\(?:dv|derivative)\s*\[/.test(latex) &&
      environmentDefinitions.packages?.some(pkg=>pkg.name==='physics')) {
    for (const token of sourceStructure(latex)) {
      if (!['\\dv','\\derivative'].includes(token.value) ||
          !/^\s*\[/.test(latex.slice(token.end)) || environmentDefinitions.commands.has(token.value.slice(1))) continue;
      if (!inline || !environmentDefinitions.orderedDifferentials || !verifiedDerivativeFormula(latex,environmentDefinitions.commands)) return true;
    }
  }
  if (engine !== 'xelatex') return false;
  let context = scientificMathContexts.get(environmentDefinitions);
  if (!context) {
    const configuration = scientificPackageConfiguration(environmentDefinitions.preamble);
    const packages = new Set(configuration.declarations.map(load => load.name));
    for (const load of environmentDefinitions.packages ?? []) {
      if (sourceOnlyCommands.has(load.name)) packages.add(load.name);
    }
    const commands = new Set([...packages].flatMap(name => sourceOnlyCommands.get(name) ?? []));
    const alphabets = scientificMathAlphabets(configuration, environmentDefinitions.packages);
    for (const name of alphabets.keys()) commands.add(name);
    for (const name of scientificSourceCommands(configuration, environmentDefinitions.packages))
      commands.add(name);
    for (const name of boldMacroUsers(environmentDefinitions.commands, alphabets)) commands.add(name);
    const physics=configuration.providers.find(pkg=>pkg.name==='physics');
    const derivatives=physics&&packages.size===1&&verifiedPhysicsProvider(configuration,physics,environmentDefinitions.preamble);
    context = {packages, commands, alphabets, derivatives};
    scientificMathContexts.set(environmentDefinitions, context);
  }
  if (!context.packages.size && !context.commands.size) return false;
  if (verifiedXeAlphabet(latex, environmentDefinitions.preamble, context.alphabets)) return false;
  if (context.packages.has('mathabx') && latex.includes('+') && /^[A-Za-z0-9+.\s]+$/.test(latex)) return true;
  if (!latex.includes('\\')) return false;
  if(context.packages.has('mathe'))return true;
  const formula=inline&&packageFormulaMacros(latex,packageFormulaBindings(environmentDefinitions));
  if(context.packages.has('mathtext'))return !formula?.letter;
  if(formula)return false;
  if(inline&&context.derivatives&&verifiedDerivativeFormula(latex,environmentDefinitions.commands))return false;
  let numericOnly = false;
  for (const token of sourceStructure(latex)) {
    if (token.kind !== 'command' || !context.commands.has(token.value.slice(1))) continue;
    if (inline && token.value === '\\num' && context.packages.has('siunitx')) {
      numericOnly = true;
      continue;
    }
    return true;
  }
  if (numericOnly) return !scientificFormulaProjection(latex, {siunitx:true});
  const errors = globalThis.MathLive?.validateLatex?.(latex) ?? [];
  return errors.some(error => {
    if (error.code !== 'unknown-command') return false;
    const name = /^\\([A-Za-z]+)$/.exec(error.arg ?? '')?.[1];
    return name && !equationMetadata.has(name) && !environmentDefinitions.commands?.has(name);
  });
}

export function displayEnvironment(latex) {
  const name = /^\s*\\begin\{([^{}]+)\}/.exec(latex)?.[1];
  return name && standalone.test(name) ? name : null;
}

export function supportedMathBody(latex,definitions) {
  const environments = [];
  let groups = 0;
  for (const token of sourceStructure(latex)) {
    if (token.kind === 'invalid' ||
        token.topLevel && (token.kind === 'displayMath' || token.kind === 'inlineMath')) return false;
    if (token.kind === 'command' &&
        (/^\\(?:sphat|spcheck|sptilde|spdot|spddot|spdddot|spbreve|fracwithdelims|accentedsymbol)$/.test(token.value) ||
          /^\\[A-Za-z]+$/.test(token.value) && latex[token.end] === '@' ||
          token.value === '\\@' && /^[A-Za-z]/.test(latex[token.end]??''))) return false;
    if (token.kind === 'group') {
      if (token.value === '{') groups++;
      else if (!groups) return false;
      else groups--;
    }
    const environment = /^\\(begin|end)\{([^{}]+)\}$/.exec(token.value);
    if (!environment) continue;
    const [, boundary, name] = environment;
    if (boundary === 'end') {
      const open = environments.pop();
      if (open?.name !== name || open.groups !== groups) return false;
      continue;
    }
    environments.push({name, groups});
    const rest = latex.slice(token.end).replace(/^(?:\s|%[^\r\n]*)*/, '');
    if(name==='dcases'){
      if(!definitions?.packages?.some(p=>p.name==='mathtools'&&p.origin==='document')||
        definitions.definitions?.has(name)||definitions.files?.includes('mathtools.sty')||latex.includes('\\begin{cases}'))return false;
    }else if (!inner.test(name)) return false;
    if (name === 'array' && !/^(?:\[[tcb]\]\s*)?\{[lcr|]+\}/.test(rest)) return false;
    if (name === 'alignedat' && !/^(?:\[[tcb]\]\s*)?\{[1-9]\d*\}/.test(rest)) return false;
    if (/^(?:aligned|gathered)$/.test(name) && /^\[(?![tcb]\])/.test(rest)) return false;
  }
  return environments.length === 0;
}

export function supportedDisplayBody(name, body) {
  return (!/^alignat\*?$/.test(name) || /^(?:\s|%[^\r\n]*)*\{[1-9]\d*\}/.test(body)) &&
    supportedMathBody(body);
}

function alignmentParts(latex) {
  const parts = /^(\s*\\begin\{((?:align|alignat|flalign)\*?|alignedat)\})([\s\S]*?)(\\end\{\2\}\s*)$/.exec(latex);
  if (parts && /^align(?:ed)?at/.test(parts[2])) {
    const argument = /^(?:\s|%[^\r\n]*)*(?:\[[tcb]\]\s*)?\{[1-9]\d*\}/.exec(parts[3])?.[0];
    if (argument) {
      parts[1] += argument;
      parts[3] = parts[3].slice(argument.length);
    } else return null;
  }
  return parts;
}

// The common amsmath wrapper preserves its parent label and counter, while
// MathLive edits the one alignment inside it.
export function subequationsParts(latex) {
  const open=/^\s*\\begin\{subequations\}/.exec(latex);
  if(!open)return null;
  let start=skipTrivia(latex,open[0].length);
  const label=/^\\label\s*\{([^{}\s]+)\}/.exec(latex.slice(start));
  if(label)start=skipTrivia(latex,start+label[0].length);
  const environment=displayEnvironment(latex.slice(start));
  if(!environment || !/^(?:align|flalign|alignat)$/.test(environment))return null;
  const close=environmentEnd(latex,start,environment);
  if(!close || !/^\\end\{subequations\}\s*$/.test(latex.slice(skipTrivia(latex,close.end))))return null;
  const inner=latex.slice(start,close.end);
  if(!supportedDisplayBody(environment,latex.slice(start+environment.length+8,close.start)))return null;
  return {prefix:latex.slice(0,start),inner,suffix:latex.slice(close.end),label:label?.[1]??null};
}

function alignmentRows(body) {
  const rows = [];
  let start = 0, depth = 0, braces = 0, columns = 1;
  for (const match of body.matchAll(/%[^\r\n]*|\\(begin|end)\{[^{}]+\}|\\\\\*?(?:\[[^\]]*\])?|\\.|[{}&]/g)) {
    const [token, boundary] = match;
    if (boundary) depth += boundary === 'begin' ? 1 : -1;
    else if (token === '{') braces++;
    else if (token === '}') braces--;
    else if (!depth && !braces && token === '&') columns++;
    else if (!depth && !braces && token.startsWith('\\\\')) {
      rows.push({ start, end: match.index, columns });
      start = match.index + token.length;
      columns = 1;
    }
  }
  rows.push({ start, end: body.length, columns });
  return rows;
}

const LIMIT_OPERATORS = 'limsup|liminf|lim|sum|prod|coprod|bigcup|bigcap|bigvee|bigwedge|bigoplus|bigotimes|bigodot|biguplus|bigsqcup|max|min|sup|inf|det|gcd|Pr';
const limitOperator = new RegExp('^\\\\(?:'+LIMIT_OPERATORS+')$');

// Record only real operators. A comment, a row break followed by letters,
// or a different operator's explicit modifier must not affect this one.
function operatorLimits(latex,pattern=limitOperator) {
  const result = [];
  for (const token of sourceStructure(latex,{groupMath:false})) {
    if (token.kind !== 'command' || !pattern.test(token.value)) continue;
    const at = skipTrivia(latex,token.end);
    const modifier = /^\\(?:limits|nolimits|displaylimits)(?![A-Za-z])/.exec(latex.slice(at))?.[0];
    result.push({name:token.value,end:token.end,at,modifier});
  }
  return result;
}

// intlimits is a per-integral default. An explicit modifier on one
// integral must neither disable the others nor be removed on export.
export function integralLimits(latex, previous) {
  const pattern=/^\\(?:i{1,3}nt|oint|idotsint)$/;
  const operators=operatorLimits(latex,pattern);
  const original=previous===undefined?null:operatorLimits(previous,pattern);
  if(original && (original.length!==operators.length ||
      original.some((op,i)=>op.name!==operators[i].name)))return latex;
  for(let i=operators.length-1;i>=0;i--){
    const {end,at,modifier}=operators[i];
    if(!original&&!modifier)latex=latex.slice(0,end)+'\\displaylimits'+latex.slice(end);
    if(original&&!original[i].modifier&&modifier==='\\displaylimits')
      latex=latex.slice(0,at)+latex.slice(at+modifier.length);
  }
  return latex;
}

function inlineLimits(latex, previous) {
  const editing = previous === undefined;
  if (!editing && !latex.includes('\\nolimits')) return latex;
  const operators = operatorLimits(latex);
  const original = editing ? [] : operatorLimits(previous);
  for (let i=operators.length-1;i>=0;i--) {
    const {name,end,at,modifier} = operators[i];
    if (editing && !modifier) latex = latex.slice(0,end)+'\\nolimits'+latex.slice(end);
    if (!editing && modifier === '\\nolimits' && original[i]?.name === name && !original[i].modifier)
      latex = latex.slice(0,at)+latex.slice(at+modifier.length);
  }
  return latex;
}

// Tag previews are plain text. Only decode literal groups and escaped text
// punctuation; keep math and unknown macros opaque for the source editor.
function displayTag(value) {
  if (/[$]|\\(?![%&#_{}$])/.test(value)) return value;
  return value.replace(/\\([%&#_{}$])|[{}]/g,(_,literal)=>literal??'');
}

function annotations(body, labels = true) {
  const items = [], environments = [];
  let depth = 0;
  for (const token of sourceStructure(body)) {
    if (token.kind === 'group') depth += token.value === '{' ? 1 : -1;
    if (token.kind === 'begin') environments.push(token.value.slice(7,-1));
    if (token.kind === 'end') environments.pop();
    if (token.kind !== 'command') continue;
    // An inner math array cannot own a counter. Its label belongs to the
    // surrounding equation or alignment row. Keep command arguments opaque.
    if (!token.topLevel && !(labels && token.value === '\\label' && !depth &&
        environments.length && environments.every(name=>inner.test(name)))) continue;
    const {index:at,value:name} = token;
    if (name === '\\notag' || name === '\\nonumber') {
      items.push({at,text:name});
    } else if (name === '\\tag' || (labels && name === '\\label')) {
      let open = skipTrivia(body,token.end);
      const star = name === '\\tag' && body[open] === '*';
      if (star) open = skipTrivia(body,open+1);
      if (body[open] !== '{') continue;
      const end = groupEnd(body,open);
      if (end < 0) continue;
      const value = body.slice(open+1,end-1).replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,
        token=>token[0]==='%'?'':token);
      const data = name === '\\tag' ? {tag:displayTag(value.trim()),...(star ? {tagStar:true} : {})} : {label:value};
      items.push({at,text:body.slice(at,end),...data});
    }
  }
  return items;
}

export function formulaLabelOffsets(body) {
  return annotations(body).filter(item=>item.label !== undefined).map(item=>item.at);
}

function stripRowAnnotations(latex, { labels = true } = {}) {
  return annotations(latex, labels).reduceRight((text, {at, text: annotation}) =>
    text.slice(0, at) + text.slice(at + annotation.length), latex);
}

// A field may return a row with comments omitted as well as the row
// metadata. Resolve a contiguous visible edit inside a single physical run,
// leaving hidden commands (which need not be at the row end) where authored.
function localRowEdit(source, text) {
  const comments = /\\[\s\S]|%[^\r\n]*(?:\r\n|\r|\n|$)/g;
  const hidden = annotations(source);
  if (![...text.matchAll(comments)].some(m => m[0][0] === '%')) {
    for (const m of source.matchAll(comments)) {
      if (m[0][0] === '%') hidden.push({at:m.index, text:m[0]});
    }
  }
  if (!hidden.length) return null;
  hidden.sort((a,b) => a.at-b.at);
  let start = 0, visible = '';
  for (const item of hidden) {
    if (item.at < start) return null;
    visible += source.slice(start, item.at);
    start = item.at + item.text.length;
  }
  visible += source.slice(start);
  const old = visible.trim(), next = text.trim();
  if (old === next) return source;
  let left = 0, right = old.length, end = next.length;
  while (left < right && left < end && old[left] === next[left]) left++;
  while (right > left && end > left && old[right-1] === next[end-1]) {right--;end--;}
  let from = visible.length - visible.trimStart().length + left;
  const length = right-left;
  for (const {at,text} of hidden) {
    if (at < from || (length && at === from)) from += text.length;
    else if (at < from + length) return null;
    else break;
  }
  const result = source.slice(0,from) + next.slice(left,end) + source.slice(from+length);
  // A new letter after an unbraced control word may extend the command.
  const metadata = row => annotations(row).map(item => item.text).join('\n');
  return metadata(result) === metadata(source) ? result : null;
}

// MathLive does not implement equation metadata such as \tag, \notag, and
// \label. The editing source omits those commands and the document source
// restores their exact spelling from the previous LaTeX value.
function applyRowAnnotations(body, previous) {
  const rows = alignmentRows(body);
  const original = alignmentRows(previous);
  const visible = (text, row) => stripRowAnnotations(text.slice(row.start, row.end)).trim();
  let head = 0, tail = 0;
  while (head < Math.min(rows.length, original.length) &&
      visible(body, rows[head]) === visible(previous, original[head])) head++;
  while (tail < Math.min(rows.length, original.length) - head &&
      visible(body, rows.at(-1-tail)) === visible(previous, original.at(-1-tail))) tail++;
  let output = '';
  let cursor = 0;
  rows.forEach(({ start, end }, index) => {
    const text = body.slice(start, end);
    const trailing = index >= rows.length - tail;
    const originalIndex = trailing ? original.length - (rows.length - index) : index;
    const before = original[originalIndex];
    const unchanged = index < head || trailing;
    const separatorIndex = index > 0 && index <= head ? index
      : index > 0 && before && (rows.length === original.length || index > rows.length - tail) ? originalIndex : 0;
    const separator = separatorIndex && original[separatorIndex]
      ? previous.slice(original[separatorIndex-1].end, original[separatorIndex].start) : body.slice(cursor, start);
    if (unchanged) {
      output += separator + previous.slice(before.start, before.end);
      cursor = end;
      return;
    }
    const content = text.replace(/\s+$/, '');
    const prior = before && index < original.length - tail ? previous.slice(before.start, before.end) : '';
    const local = prior ? localRowEdit(prior, text) : null;
    if (local !== null) output += separator + local;
    else {
      const suffix = annotations(prior).map(item => item.text).join('');
      output += separator + content + suffix + text.slice(content.length);
    }
    cursor = end;
  });
  return output + body.slice(cursor);
}

function environmentBody(latex) {
  const match = /^(\s*\\begin\{([^{}]+)\})([\s\S]*)(\\end\{\2\}\s*)$/.exec(latex);
  return match ? { open: match[1], body: match[3], close: match[4] } : null;
}

function restoreTrailingAnnotation(value, previous) {
  if (annotations(value).length) return value;
  const suffix = annotations(previous).map(item => item.text).join('');
  if (!suffix) return value;
  const end = /\\end\{[^{}]+\}\s*$/.exec(value);
  return end ? value.slice(0, end.index) + suffix + value.slice(end.index) : value + suffix;
}

export function mathEditorSource(latex, { inline = false, macros } = {}) {
  if(!inline)latex=subequationsParts(latex)?.inner??latex;
  if(!inline&&latex.includes('\\begin{dcases}'))
    latex=latex.replace(/\\(begin|end)\{dcases\}/g,'\\$1{cases}');
  latex = latex.replace(/\\textasciicircum(?:\{\})?(?![a-zA-Z])/g, '\\text{ˆ}');
  // MathLive renders \textcolor{#rrggbb} but ignores xcolor's [HTML] model.
  latex = latex.replace(/\\textcolor\s*\[HTML\]\s*\{([0-9a-f]{6})\}/gi, '\\textcolor{#$1}');
  if (inline && !/\\(?:displaystyle|textstyle)\b/.test(latex)) {
    // MathLive always stacks limits under these operators. TeX uses side
    // limits in inline math, so force that layout for the editing view.
    latex = inlineLimits(latex);
  }
  if(!inline&&macros?.Aboxed?.def==='\\boxed{#1}')latex=latex.replace(/\\Aboxed\{([A-Za-z])&=/g,'\\Aboxed{$1=');
  const parts = alignmentParts(latex);
  if (!parts) {
    const name=displayEnvironment(latex);
    const environment = name && environmentBody(latex);
    if (!environment) return stripRowAnnotations(latex, { labels:!inline });
    const {open,body,close}=environment;
    return name==='eqnarray*'
      ? open.replace('{eqnarray*}','{eqnarray}')+stripRowAnnotations(body)+close.replace('{eqnarray*}','{eqnarray}')
      : open+stripRowAnnotations(body)+close;
  }
  const [, , , body] = parts;
  const editable = alignmentRows(body).reduceRight((source,{end}) =>
    source.startsWith('\\\\*',end) ? source.slice(0,end+2)+source.slice(end+3) : source,body);
  return '\\begin{aligned}' + stripRowAnnotations(editable) + '\\end{aligned}';
}

export function numberedAlignment(latex) {
  return /^\s*\\begin\{(?:align|alignat|flalign)\}/.test(latex);
}

// End/Home can place MathLive's caret outside its aligned atom. A glyph typed
// there is still an edit of the owning align, not a request to remove numbering.
// Fold those root siblings into the last/first cell before mapping the edit.
// Match the wrapper structurally so nested matrices/aligned groups stay intact.
export function alignmentEditorValue(value, previous, {ownedField=false}={}) {
  if (!numberedAlignment(previous) &&
      !(ownedField && /^\s*\\begin\{(?:align|alignat|flalign)\*\}/.test(previous))) return value;
  let start = -1, bodyStart = -1, depth = 0;
  for (const match of value.matchAll(/%[^\n]*|\\(begin|end)\{([^{}]+)\}|\\./g)) {
    if (!match[1]) continue;
    if (match[1] === 'begin') {
      if (depth === 0) {
        if (match[2] !== 'aligned' || start !== -1) return value;
        start = match.index;
        bodyStart = start + match[0].length;
      }
      depth++;
    } else if (--depth === 0) {
      if (match[2] !== 'aligned') return value;
      const prefix = value.slice(0, start), suffix = value.slice(match.index + match[0].length);
      if (/\\(?:begin|end)\{aligned\}/.test(suffix)) return value;
      return '\\begin{aligned}' + prefix + value.slice(bodyStart, match.index) + suffix + '\\end{aligned}';
    }
  }
  return value;
}

export function mathDocumentSource(value, previous, { inline = false, macros } = {}) {
  const group=!inline&&subequationsParts(previous);
  if(group)return group.prefix+mathDocumentSource(value,group.inner,{macros})+group.suffix;
  value = value.replace(/\\text\{ˆ\}/g, '\\textasciicircum{}');
  // Store xcolor's explicit HTML model; MathLive's CSS form cannot be typeset.
  value = value.replace(/\\textcolor\s*\{#([0-9a-f]{6})\}/gi,
    (_, hex) => `\\textcolor[HTML]{${hex.toUpperCase()}}`);
  if (inline) value = inlineLimits(value, previous);
  if (!inline) value = alignmentEditorValue(value, previous);
  if(!inline&&macros?.Aboxed?.def==='\\boxed{#1}'&&/\\Aboxed\{[A-Za-z]&=/.test(previous))
    value=value.replace(/\\Aboxed\{([A-Za-z])=/g,'\\Aboxed{$1&=');
  if(!inline&&previous.includes('\\begin{dcases}')&&!previous.includes('\\begin{cases}')&&
    previous.split('\\begin{dcases}').length===value.split('\\begin{cases}').length)
    value=value.replace(/\\(begin|end)\{cases\}/g,'\\$1{dcases}');
  const body = /^\\begin\{aligned\}([\s\S]*)\\end\{aligned\}$/.exec(value)?.[1];
  const parts = alignmentParts(previous);
  if (body !== undefined && parts) {
    return parts[1] + applyRowAnnotations(body, parts[3]) + parts[4];
  }
  const current = environmentBody(value);
  const source = environmentBody(previous);
  if (current && source && current.open.trim() === source.open.replace('{eqnarray*}','{eqnarray}').trim()) {
    return source.open + applyRowAnnotations(current.body, source.body) + source.close;
  }
  if (!inline && !source && !current && !annotations(value).length) {
    const local = localRowEdit(previous,value);
    if (local !== null) return local;
  }
  return restoreTrailingAnnotation(value, previous);
}

export function appendAlignmentPair(latex) {
  const parts = alignmentParts(latex);
  if (!parts) return null;
  let [, open, environment, body, close] = parts;
  for (const { end, columns } of alignmentRows(body).reverse()) {
    const slots = ' & \\placeholder{}'.repeat(2 + columns % 2);
    body = body.slice(0, end) + slots + body.slice(end);
  }
  if (environment.startsWith('alignat')) open = open.replace(/\{(\d+)\}$/, (_, count) => '{' + (Number(count) + 1) + '}');
  return open + body + close;
}

export function alignmentLabel(latex, index, key) {
  const group=subequationsParts(latex);
  if(group)return group.prefix+alignmentLabel(group.inner,index,key)+group.suffix;
  const parts = alignmentParts(latex);
  if (!parts || !key) return latex;
  const [, open, , body, close] = parts;
  const row = alignmentRows(body)[index];
  if (!row) return latex;
  const line = body.slice(row.start, row.end);
  const trimmed = line.trimEnd();
  const last = [...trimmed.matchAll(/\\[\s\S]|%[^\r\n]*/g)].at(-1);
  const end = last?.[0].startsWith('%') && last.index+last[0].length === trimmed.length
    ? row.end : row.start+trimmed.length;
  return open + body.slice(0, end) + '\\label{' + key + '}' + body.slice(end) + close;
}

export function alignmentLabelRange(latex,index) {
  const group=subequationsParts(latex);
  if(group){
    const range=alignmentLabelRange(group.inner,index), offset=group.prefix.length;
    return range?{from:offset+range.from,to:offset+range.to}:null;
  }
  const parts=alignmentParts(latex);
  if(!parts||!numberedMathRows({latex}).some(row=>row.index===index&&!row.unnumbered))return null;
  const [,open,,body]=parts;
  const row=alignmentRows(body)[index];
  return row?{from:open.length+row.start,to:open.length+row.end}:null;
}

export function numberedMathRows({ latex, delimiter }) {
  const group=subequationsParts(latex);
  if(group)return numberedMathRows({latex:group.inner});
  const environment = displayEnvironment(latex);
  if (delimiter === 'equation' || delimiter === 'equation*' || delimiter === '\\[' && !environment) {
    const commands = annotations(latex);
    const tag = commands.find(item => item.tag !== undefined);
    if (!tag && (delimiter !== 'equation' || commands.some(item => /^\\(?:notag|nonumber)$/.test(item.text)))) return [];
    return [{
      index: 0,
      label: commands.find(item => item.label !== undefined)?.label ?? null,
      ...(tag ? { tag: tag.tag, ...(tag.tagStar ? { tagStar: true } : {}) } : {}),
    }];
  }
  if (!environment || !/^(?:align|alignat|flalign|gather|eqnarray|multline)\*?$/.test(environment)) return [];
  const starred = environment.endsWith('*');
  const body = latex.slice(latex.indexOf('}') + 1, latex.lastIndexOf('\\end{'));
  const inputs = environment.startsWith('multline') ? [{start:0,end:body.length}] : alignmentRows(body);
  const rows = inputs.map(({start,end}, index) => {
    const row = {index, label:null};
    for (const {tag,tagStar,label} of annotations(body.slice(start,end))) {
      if (tag !== undefined) {
        row.tag = tag;
        if (tagStar) row.tagStar = true;
      } else if (label !== undefined) row.label = label;
      else row.unnumbered = true;
    }
    if (row.tag !== undefined) delete row.unnumbered;
    return row;
  });
  if (starred) {
    if (rows.every(row => row.tag === undefined)) return [];
    for (const row of rows) if (row.tag === undefined) row.unnumbered = true;
  }
  return rows;
}
