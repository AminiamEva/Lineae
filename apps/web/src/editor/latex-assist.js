import {applicationCompletionOptions} from './application-commands.js';
import { Prec, StateEffect, StateField } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import {definitionEnd, groupEnd, literalArgumentEnd, literalEnvironmentClose, skipTrivia} from '../../latex/source-structure.mjs';
import { autocompletion, completionKeymap, acceptCompletion, snippetCompletion, snippet,
  nextSnippetField, prevSnippetField, closeBrackets, closeBracketsKeymap, startCompletion } from '@codemirror/autocomplete';
import { indentMore, indentLess, isolateHistory, invertedEffects } from '@codemirror/commands';
import { foldService, foldGutter, foldKeymap, indentService, indentUnit } from '@codemirror/language';
import { commandSnippets, environmentSnippet, environments } from './latex-snippets.js';

export function commentAt(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === '%') return i;
  }
  return -1;
}

const requiredBrace = new Set([
  'begin','end','label','ref','eqref','pageref','cite','citep','citet','citeauthor','citeyear',
  'usepackage','RequirePackage','documentclass','input','include','includegraphics','bibliography',
  'addbibresource','section','subsection','subsubsection','chapter','part','paragraph','subparagraph',
  'caption','textbf','textit','emph','texttt','textrm','textsf','underline',
]);
const displayMathEnvironments = new Set([
  'equation','equation*','align','align*','alignat','alignat*','flalign','flalign*',
  'gather','gather*','multline','multline*','displaymath','eqnarray','eqnarray*',
]);
const alignmentEnvironments = new Set([
  'align','align*','alignat','alignat*','flalign','flalign*','eqnarray','eqnarray*',
  'aligned','alignedat','split','cases','dcases','array',
  'tabular','tabular*','tabularx','matrix','pmatrix','bmatrix','Bmatrix','vmatrix','Vmatrix','smallmatrix',
]);
const listEnvironments = new Set(['itemize','enumerate','description','list','trivlist']);
const deprecatedFonts = new Map([
  ['bf','\\textbf'],['it','\\textit'],['rm','\\textrm'],['sf','\\textsf'],
  ['tt','\\texttt'],['sc','\\textsc'],['sl','\\textsl'],
]);

function syntaxDiagnostic(from, to, severity, code, message, messageZh, detail, detailZh, extra = {}) {
  return {from, to, severity, code, source:'latex', message, messageZh, detail, detailZh, ...extra};
}

function environmentDefinitionEnd(text, to) {
  let cursor = skipTrivia(text, to + (text[to] === '*' ? 1 : 0));
  if (text[cursor] !== '{') return -1;
  cursor = groupEnd(text, cursor);
  if (cursor < 0) return -1;
  cursor = skipTrivia(text, cursor);
  for (let option = 0; option < 2 && text[cursor] === '['; option++) {
    cursor = groupEnd(text, cursor);
    if (cursor < 0) return -1;
    cursor = skipTrivia(text, cursor);
  }
  if (text[cursor] !== '{') return -1;
  cursor = groupEnd(text, cursor);
  if (cursor < 0) return -1;
  cursor = skipTrivia(text, cursor);
  return text[cursor] === '{' ? groupEnd(text, cursor) : -1;
}

function texDefinitionEnd(text, to) {
  let cursor = skipTrivia(text, to);
  const name = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(text.slice(cursor));
  if (!name) return -1;
  cursor += name[0].length;
  while (cursor < text.length && text[cursor] !== '{') {
    if (text[cursor] === '%') {
      while (cursor < text.length && text[cursor] !== '\n' && text[cursor] !== '\r') cursor++;
    } else cursor++;
  }
  return text[cursor] === '{' ? groupEnd(text, cursor) : -1;
}

function missingRequiredArgument(text, command, to) {
  if (!requiredBrace.has(command)) return null;
  let cursor = to;
  if (text[cursor] === '*') cursor++;
  cursor = skipTrivia(text, cursor);
  if (cursor >= text.length || text[cursor] === '{' || text[cursor] === '[') return null;
  if (text[cursor] === '\n' || text[cursor] === '\r' || text[cursor] === '%') return null;
  return {from: to, to: cursor};
}

function unclosedOptionalArgument(text, command, to) {
  if (!requiredBrace.has(command)) return null;
  let cursor = to;
  if (text[cursor] === '*') cursor++;
  cursor = skipTrivia(text, cursor);
  if (text[cursor] !== '[') return null;
  let depth = 0;
  for (let index = cursor; index < text.length; index++) {
    const char = text[index];
    if (char === '\\') { index++; continue; }
    if (char === '[') depth++;
    else if (char === ']') {
      depth--;
      if (!depth) return null;
    } else if (char === '{' && depth === 1) return {from: cursor, to: index};
  }
  return {from: cursor, to: text.length};
}

function insideKnown(environments, allowed) {
  return environments.some(env => allowed.has(env.name));
}

function insideUnknown(environments) {
  return environments.some(env => env.name !== 'document' &&
    !alignmentEnvironments.has(env.name) && !listEnvironments.has(env.name) &&
    !displayMathEnvironments.has(env.name) &&
    !['figure','figure*','table','table*','center','quote','quotation','verse','abstract','minipage','document'].includes(env.name));
}

export function scanLatex(text) {
  const groups = [], environments = [], math = [], folds = [], diagnostics = [], literals = [];
  const labels = new Set();
  const pattern = /%[^\r\n]*|\\(?:begin|end)[ \t]*\{([^{}\r\n]+)\}|\\label\{([\w:./-]+)\}|\\verb\*?(?![a-zA-Z])([^\s])|\\[a-zA-Z@]+|\\[\s\S]|[{}$&]/g;
  let documentBegins = 0;
  function unmatched(from, to, token, extra = {}) {
    diagnostics.push(syntaxDiagnostic(from, to, 'error', extra.code ?? 'unmatched-delimiter',
      extra.message ?? 'Unmatched '+token, extra.messageZh ?? '没有匹配的起始符 '+token,
      extra.detail ?? 'Check the opening delimiter in this file.',
      extra.detailZh ?? '请检查本文件中对应的起始符。', extra.related ? {related: extra.related} : {}));
  }
  let match;
  while ((match = pattern.exec(text))) {
    const value = match[0], from = match.index, to = from + value.length;
    if (value[0] === '%') continue;
    if (match[3]) {
      let end = to;
      while (end < text.length && text[end] !== match[3] && text[end] !== '\n' && text[end] !== '\r') end++;
      const closed = text[end] === match[3];
      pattern.lastIndex = closed ? end+1 : end;
      literals.push({from,to:pattern.lastIndex});
      if (!closed) diagnostics.push(syntaxDiagnostic(from, to, 'error', 'unterminated-verb',
        'Unterminated \\verb', '\\verb 未闭合',
        'Repeat the delimiter on the same line.', '请在同一行用相同的分隔符结束。'));
      continue;
    }
    if (value === '\\url' || value === '\\href') {
      const end = literalArgumentEnd(text,to);
      if (end >= 0) pattern.lastIndex = end;
      continue;
    }
    if (/^\\(?:newcommand|renewcommand|providecommand)$/.test(value)) {
      const end = definitionEnd(text,to);
      if (end >= 0) pattern.lastIndex = end;
      continue;
    }
    if (/^\\(?:newenvironment|renewenvironment)$/.test(value)) {
      const end = environmentDefinitionEnd(text, to);
      if (end >= 0) {
        literals.push({from, to: end});
        pattern.lastIndex = end;
      }
      continue;
    }
    if (/^\\(?:def|gdef|edef|xdef)$/.test(value)) {
      const end = texDefinitionEnd(text, to);
      if (end >= 0) {
        literals.push({from, to: end});
        pattern.lastIndex = end;
      }
      continue;
    }
    if (match[2]) {
      if (labels.has(match[2])) diagnostics.push(syntaxDiagnostic(from, to, 'warning', 'repeated-label',
        'Repeated label '+match[2], '标签重复 '+match[2],
        'This label already appears in this file.', '本文件中已经出现过这个标签。'));
      labels.add(match[2]);
      continue;
    }
    if (match[1]) {
      const name = match[1];
      if (value.startsWith('\\begin')) {
        const close = literalEnvironmentClose(text,name,to);
        if (close) {
          literals.push({from,to:close.end + (close.unbounded ? 1 : 0)});
          pattern.lastIndex = close.end;
          if (!close.unbounded) { folds.push({from:to,to:close.index}); continue; }
        }
        if (name === 'document' && ++documentBegins > 1) diagnostics.push(syntaxDiagnostic(
          from, to, 'error', 'duplicate-document',
          'Duplicate \\begin{document}', '重复的 \\begin{document}',
          'A file can start the document body only once.', '一个文件只能开始一次正文。'));
        if (math.length && displayMathEnvironments.has(name)) diagnostics.push(syntaxDiagnostic(
          from, to, 'error', 'math-nesting',
          'Display math environment inside inline math', '行内数学中出现了显示数学环境',
          'Close the current math mode before starting this environment.', '请先结束当前数学模式，再开始该环境。'));
        environments.push({name,from,to});
      } else if (environments.at(-1)?.name === name) {
        folds.push({from:environments.pop().to,to:from});
        if (name === 'document') {
          const tail = /(?:\s|%[^\r\n]*)*/y;
          tail.lastIndex = to;
          tail.exec(text);
          const start = tail.lastIndex;
          const ignored = /^[^\s%]+/.exec(text.slice(start));
          if (ignored) diagnostics.push(syntaxDiagnostic(start, start+ignored[0].length, 'info', 'after-document',
            'Text after \\end{document}', '文档结束后还有内容',
            'LaTeX stops reading at \\end{document}.', 'LaTeX 在 \\end{document} 处停止读取。'));
          break;
        }
      } else {
        const openIndex = environments.findLastIndex(env => env.name === name);
        if (openIndex >= 0) {
          while (environments.length - 1 > openIndex) {
            const inner = environments.pop();
            unmatched(from, to, value, {
              code: 'environment-mismatch',
              message: 'Environment '+inner.name+' ended by \\end{'+name+'}',
              messageZh: '环境 '+inner.name+' 被 \\end{'+name+'} 结束',
              detail: 'The opening \\begin{'+inner.name+'} does not match this \\end{'+name+'}.',
              detailZh: '起始的 \\begin{'+inner.name+'} 与此处的 \\end{'+name+'} 不匹配。',
              related: [{from: inner.from, to: inner.to, message: '\\begin{'+inner.name+'}'}],
            });
          }
          folds.push({from: environments.pop().to, to: from});
        } else {
          const current = environments.at(-1);
          unmatched(from, to, value, current ? {
            code: 'environment-mismatch',
            message: 'Environment '+current.name+' ended by '+value,
            messageZh: '环境 '+current.name+' 被 '+value+' 结束',
            detail: 'The opening \\begin{'+current.name+'} does not match this closing command.',
            detailZh: '起始环境与此处的结束命令不匹配。',
            related: [{from: current.from, to: current.to, message: '\\begin{'+current.name+'}'}],
          } : {code: 'unmatched-end'});
          // Keep the open environment when a matching closer still appears later.
          if (current && text.indexOf('\\end{'+current.name+'}', to) < 0) environments.pop();
        }
      }
    } else if (value === '{') groups.push({from,to,name:value});
    else if (value === '}' && !groups.pop()) unmatched(from,to,value);
    else if (value === '&') {
      if (!insideUnknown(environments) && !insideKnown(environments, alignmentEnvironments))
        diagnostics.push(syntaxDiagnostic(from, to, 'error', 'misplaced-alignment',
          'Misplaced alignment tab character &', '对齐符 & 出现在错误位置',
          'Use & only inside a tabular, matrix, or alignment environment.',
          '请仅在表格、矩阵或对齐环境中使用 &。'));
    } else if (value === '$') {
      const env = environments.at(-1)?.name;
      if (displayMathEnvironments.has(env)) diagnostics.push(syntaxDiagnostic(
        from, to, 'error', 'math-nesting',
        'Inline math inside a display math environment', '显示数学环境中出现了行内数学',
        'Display math environments are already in math mode.', '显示数学环境本身已经处于数学模式。'));
      const open = math.at(-1);
      if (open?.name === '$') math.pop();
      else {
        const display = text[to] === '$';
        if (display) pattern.lastIndex++;
        if (display && open?.name === '$$') math.pop();
        else math.push({from,to:pattern.lastIndex,name:display?'$$':'$'});
      }
    } else if (value === '\\(' || value === '\\[') {
      if (math.length) diagnostics.push(syntaxDiagnostic(
        from, to, 'error', 'math-nesting',
        'Nested math delimiter', '数学定界符发生嵌套',
        'Close the current math mode before opening another.', '请先结束当前数学模式，再打开新的数学模式。'));
      math.push({from,to,name:value});
    }
    else if (value === '\\)' || value === '\\]') {
      if (math.at(-1)?.name === (value === '\\)' ? '\\(' : '\\[')) math.pop();
      else unmatched(from,to,value);
    } else if (value[0] === '\\' && /[A-Za-z@]/.test(value[1] ?? '')) {
      const command = value.slice(1);
      if (command === 'item' && !insideUnknown(environments) && !insideKnown(environments, listEnvironments))
        diagnostics.push(syntaxDiagnostic(from, to, 'error', 'misplaced-item',
          '\\item outside a list environment', '\\item 不在列表环境中',
          'Use \\item inside itemize, enumerate, or description.',
          '请在 itemize、enumerate 或 description 中使用 \\item。'));
      const replacement = deprecatedFonts.get(command);
      if (replacement) diagnostics.push(syntaxDiagnostic(from, to, 'suggestion', 'deprecated-command',
        value+' is deprecated', value+' 已废弃',
        'Use '+replacement+' instead.', '请改用 '+replacement+'。', {command: value}));
      const optional = unclosedOptionalArgument(text, command, to);
      if (optional) diagnostics.push(syntaxDiagnostic(optional.from, optional.to, 'error', 'unclosed-optional',
        value+' has an unclosed optional argument', value+' 的可选参数未闭合',
        'Close the optional argument with ].', '请用 ] 结束可选参数。'));
      const missing = missingRequiredArgument(text, command, to);
      if (missing) diagnostics.push(syntaxDiagnostic(from, missing.to, 'error', 'missing-argument',
        value+' is missing a required argument', value+' 缺少必要参数',
        'Add the required braced argument.', '请补上必需的花括号参数。'));
    }
  }
  for (const {from,to,name} of [...groups,...environments,...math]) diagnostics.push(syntaxDiagnostic(
    from, to, 'error', 'unclosed-delimiter', 'Unclosed '+name, '未闭合 '+name,
    'Check the closing delimiter in this file.', '请检查本文件中对应的结束符。'));
  return {folds,diagnostics,literals,errors:diagnostics.filter(entry=>entry.severity==='error')};
}

const structure = StateField.define({
  create: state => scanLatex(state.doc.toString()),
  update: (value, tr) => tr.docChanged ? scanLatex(tr.newDoc.toString()) : value,
});

export const latexSyntaxDiagnostics = state => state.field(structure).diagnostics;

function excluded(state, pos) {
  const line = state.doc.lineAt(pos), comment = commentAt(line.text);
  return (comment >= 0 && pos >= line.from + comment) ||
    state.field(structure).literals.some(range => pos > range.from && pos < range.to);
}

export function latexCompletion(context) {
  if (excluded(context.state, context.pos)) return null;
  const env = context.matchBefore(/\\begin\{[\w*]*\}?/);
  if (env) {
    const typed = env.text.slice(7).replace(/\}$/, '');
    return {from:env.from,to:context.pos,filter:false,options:environments
    .filter(name => name.startsWith(typed))
    .map(name => ({label:name,type:'type',detail:'Paired environment',apply(view, _option, from, to) {
      if (view.state.doc.sliceString(to, to + 1) === '}') to++;
      const begin = '\\begin{' + name + '}';
      const rest = view.state.doc.sliceString(to);
      const end = /^(\s*)\\end\{([^{}]+)\}/.exec(rest);
      if (end && typed && (end[2] === name || end[2].startsWith(typed))) {
        // The document may already contain a closer for the abbreviated name.
        // Rename it instead of inserting a second, unmatched environment.
        const endStart = to + end.index + end[1].length;
        const endEnd = endStart + end[0].length - end[1].length;
        const unit = view.state.facet(indentUnit);
        let body = view.state.doc.sliceString(to, endStart);
        let lead;
        const firstLine = /^(\r?\n)([ \t]*)/.exec(body);
        if (firstLine) {
          const indent = firstLine[2] || unit;
          const rest = body.slice(firstLine[0].length);
          body = firstLine[1] + indent + (rest.trim() ? rest : firstLine[1]);
          lead = firstLine[1].length + indent.length;
        } else {
          const eol = '\n';
          body = eol + unit + (body.trim() ? body : eol);
          lead = eol.length + unit.length;
        }
        view.dispatch({
          changes: {from,to:endEnd,insert:begin + body + '\\end{' + name + '}'},
          selection: {anchor:from + begin.length + lead},
          userEvent: 'input.complete',
        });
        return;
      }
      snippet(environmentSnippet(name))(view, null, from, to);
    }}))};
  }
  const word = context.matchBefore(/\\[a-zA-Z]*/);
  if (word) return {from:word.from, options:[...applicationCompletionOptions(),...Object.entries(commandSnippets).map(([name,[template,detail]]) =>
    snippetCompletion(template,{label:'\\' + name,type:'keyword',detail}))], validFor:/^\\[a-zA-Z]*$/};
  const reference = context.matchBefore(/\\(?:ref|eqref|cite)\{[^{}]*$/);
  if (reference) {
    const source = context.state.doc.toString();
    const cite = reference.text.startsWith('\\cite');
    const re = cite ? /\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g : /\\label\{([^}]+)\}/g;
    return {from:reference.from + reference.text.indexOf('{') + 1,
      options:[...new Set([...source.matchAll(re)].map(m => m[1]))].map(label => ({label,type:'variable'}))};
  }
  return null;
}

const setPairs = StateEffect.define();
const pairs = StateField.define({
  create: () => [],
  update(value, tr) {
    let mapped = value.map(pair => ({...pair,from:tr.changes.mapPos(pair.from,1)}))
      .filter(pair => tr.newDoc.sliceString(pair.from,pair.from + pair.close.length) === pair.close);
    for (const effect of tr.effects) if (effect.is(setPairs)) mapped = effect.value;
    return mapped;
  },
});

function pairInput(view, from, to, text) {
  if (view.composing || view.state.selection.ranges.length > 1) return false;
  const {state} = view;
  if (excluded(state,from)) {
    // Consume normal input so the general bracket extension cannot pair here.
    view.dispatch(state.update({changes:{from,to,insert:text},selection:{anchor:from+text.length},userEvent:'input.type'}));
    return true;
  }
  const pair = state.field(pairs).find(p => p.from === from);
  if (pair && from === to && text === '$' && pair.open === '$' && pair.close === '$' && state.doc.sliceString(from-1,from) === '$') {
    view.dispatch({changes:{from,to,insert:'$$'},selection:{anchor:from+1},effects:setPairs.of([{from:from+1,close:'$$',open:'$$'}]),userEvent:'input.type'});
    return true;
  }
  if (pair && from === to && pair.close.startsWith(text)) {
    view.dispatch({selection:{anchor:from+text.length},effects:setPairs.of(state.field(pairs).filter(p=>p!==pair).concat(
      pair.close.length > text.length ? [{...pair,from:from+text.length,close:pair.close.slice(text.length),open:''}] : []))});
    return true;
  }
  const previous = state.doc.sliceString(Math.max(0,from-1),from);
  let open, close;
  if (text === '$' && previous !== '\\') {open='$';close='$';}
  if (previous === '\\' && (text === '(' || text === '[')) {open='\\'+text;close=text === '(' ? '\\)' : '\\]';}
  if (!close) return false;
  const selected = state.doc.sliceString(from,to);
  view.dispatch({changes:{from,to,insert:text+selected+close},selection:{anchor:from+text.length,head:from+text.length+selected.length},
    effects:setPairs.of(state.field(pairs).concat({from:from+text.length+selected.length,open,close})),userEvent:'input.type'});
  return true;
}

function deletePair(view) {
  const {from,to} = view.state.selection.main;
  if (from !== to) return false;
  const pair = view.state.field(pairs).find(p=>p.from === from && p.open && view.state.doc.sliceString(from-p.open.length,from) === p.open);
  if (!pair) return false;
  view.dispatch({changes:{from:from-pair.open.length,to:from+pair.close.length},selection:{anchor:from-pair.open.length},userEvent:'delete.backward'});
  return true;
}

function environmentEnter(view) {
  const {from,to} = view.state.selection.main;
  if (from !== to || excluded(view.state,from)) return false;
  const line = view.state.doc.lineAt(from);
  const match = line.text.slice(0,from-line.from).match(/^(\s*)\\begin\{([\w*]+)\}(?:\[[^\]]*\])?\s*$/);
  if (!match || from !== line.to || view.state.field(structure).folds.some(f=>f.from <= from && f.from >= line.from)) return false;
  // An abbreviated name such as "enum" should be finished by the completion
  // popup instead of receiving a closer for the prefix itself.
  if (environments.some(name => name !== match[2] && name.startsWith(match[2]))) return false;
  const padding = match[1], unit = view.state.facet(indentUnit);
  view.dispatch({changes:{from,insert:'\n'+padding+unit+'\n'+padding+'\\end{'+match[2]+'}'},selection:{anchor:from+1+padding.length+unit.length},userEvent:'input.type',annotations:isolateHistory.of('full')});
  return true;
}

export function insertLatexSnippet(view, {text, selectionStart, selectionEnd}) {
  const {from,to} = view.state.selection.main;
  if (selectionStart === undefined) {
    // Parse only the fixed template. Keep selected source in place so its
    // literal syntax and per-separator EOL metadata never need reconstruction.
    if (from !== to && text.includes('${1}')) {
      snippet(text)({state:view.state, dispatch(tr) {
        const field = tr.newSelection.main;
        const end = tr.newDoc.length - (view.state.doc.length - to);
        const prefix = tr.newDoc.sliceString(from,field.from);
        const suffix = tr.newDoc.sliceString(field.to,end);
        const fill = tr.state.changes({from:field.from,to:field.to,insert:view.state.doc.slice(from,to)});
        view.dispatch({changes:[{from,insert:prefix},{from:to,insert:suffix}],
          selection:{anchor:from+prefix.length,head:to+prefix.length},
          effects:StateEffect.mapEffects(tr.effects,fill),
          annotations:isolateHistory.of('full'),userEvent:'input'});
      }},null,from,to);
      view.focus();
      return;
    }
    view.dispatch({annotations:isolateHistory.of('before')});
    snippet(text)(view,null,from,to);
    view.dispatch({annotations:isolateHistory.of('after')});
  } else view.dispatch({changes:{from,to,insert:text},selection:{anchor:from+selectionStart,head:from+(selectionEnd??selectionStart)},annotations:isolateHistory.of('full'),userEvent:'input'});
  view.focus();
}

export function latexAssist({configurableKeys=false}={}) {
  return [structure, pairs, invertedEffects.of(tr=>tr.docChanged?[setPairs.of(tr.startState.field(pairs))]:[]), indentUnit.of('    '),
    autocompletion({override:[latexCompletion],activateOnTyping:true,defaultKeymap:false}),
    EditorStateLanguageData(), closeBrackets(),
    Prec.highest(EditorView.inputHandler.of(pairInput)),
    Prec.high(keymap.of([
      ...(!configurableKeys ? [
        {key:'Tab',run:view=>acceptCompletion(view)||nextSnippetField(view)||indentMore(view)},
        {key:'Shift-Tab',run:view=>prevSnippetField(view)||indentLess(view)},
      ] : []),
      {key:'Backspace',run:deletePair}, {key:'Enter',run:environmentEnter},
      ...completionKeymap.filter(binding=>!configurableKeys||binding.run!==startCompletion),...closeBracketsKeymap,...foldKeymap,
    ])),
    foldGutter(), foldService.of((state,from,to)=>state.field(structure).folds.find(f=>f.from>=from && f.from<=to && state.doc.lineAt(f.to).number>state.doc.lineAt(from).number)),
    indentService.of((context,pos)=>{
      const line=context.state.doc.lineAt(pos), before=context.state.doc.sliceString(0,line.from);
      if (excluded(context.state,pos)) return null;
      let depth=0;
      for (const raw of before.split('\n')) {
        const at=commentAt(raw), text=at<0?raw:raw.slice(0,at);
        depth += [...text.matchAll(/\\begin\{(?!document\})[^}]+\}/g)].length - [...text.matchAll(/\\end\{(?!document\})[^}]+\}/g)].length;
      }
      if (/^\s*\\end\{(?!document\})/.test(line.text)) depth--;
      return Math.max(0,depth)*context.unit;
    }),
  ];
}

// Keep language data independent of the legacy stream parser's token state.
import { EditorState } from '@codemirror/state';
function EditorStateLanguageData() {
  return EditorState.languageData.of(() => [{closeBrackets:{brackets:['(','[','{']},commentTokens:{line:'%'}}]);
}
