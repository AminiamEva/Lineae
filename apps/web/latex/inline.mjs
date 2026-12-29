import {mathSpan} from './math-delimiters.mjs';
import {mathCommandCatalog} from './command-catalog.mjs';
import {immediateResult} from './package-extension.mjs';
import {packageCommandLabel} from './package-commands.mjs';
import {commandArguments} from './command-signature.mjs';
import {acronymAt} from './acronyms.mjs';
import {glossaryAt} from './glossaries.mjs';
import {inlineListingAt} from './source-structure.mjs';
import {columnBreakAt} from './multicols.mjs';
export const fontFamilies = { 'Latin Modern Roman': '\\rmfamily', 'Latin Modern Sans': '\\sffamily', monospace: '\\ttfamily' };
export const lipsumAt=source=>/^\\lipsum(?![A-Za-z])(?:\[([^\]]*)\])?/.exec(source);

const textSymbols = {
  textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textasciigrave: '`',
  textbar: '|', textless: '<', textgreater: '>', textunderscore: '_',
  textbraceleft: '{', textbraceright: '}', textdollar: '$', textpercent: '%',
  textampersand: '&', textsection: '§', textparagraph: '¶', textbullet: '•',
  textellipsis: '…', textendash: '–', textemdash: '—',
  textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”',
  textregistered: '®', texttrademark: '™',
  textdegree: '°', textcelsius: '℃', textmu: 'µ', textohm: 'Ω',
  textcent: '¢', textsterling: '£', textyen: '¥', texteuro: '€',
  textdagger: '†', textdaggerdbl: '‡', textperthousand: '‰', textnumero: '№',
  textlangle: '⟨', textrangle: '⟩', guillemotleft: '«', guillemotright: '»',
  S: '§', P: '¶',
};
const simpleCommands = { quad: '\u2003', qquad: '\u2003\u2003', space: ' ', LaTeX: 'LaTeX', TeX: 'TeX', copyright: '©', ldots: '…', dots: '…' };
export const textCommands = Object.freeze({ ...textSymbols, ...simpleCommands });
export const escapeText = text => text.replace(/[\u00A0\\{}%$&#_^~§¶•…–—‘’“”®™©]/g, char => ({
  '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '\u00A0': '~',
  '§': '\\textsection{}', '¶': '\\textparagraph{}', '•': '\\textbullet{}', '…': '\\ldots{}',
  '–': '\\textendash{}', '—': '\\textemdash{}', '‘': '\\textquoteleft{}', '’': '\\textquoteright{}',
  '“': '\\textquotedblleft{}', '”': '\\textquotedblright{}', '®': '\\textregistered{}',
  '™': '\\texttrademark{}', '©': '\\copyright{}',
}[char] ?? '\\' + char));
const textCommandPattern = /^\\([A-Za-z]+)(?:\{\}|[ \t]+)?/;
export function textCommandAt(source) {
  if(source[0]!=='\\')return null;
  const command=textCommandPattern.exec(source);
  if(command?.[1]==='S'||command?.[1]==='P'){
    // A control word consumes a continued physical line's delimiter. Leave
    // the last line ending to the enclosing paragraph's source boundary.
    return /^\\([SP])(?![\p{L}@])(?:\{\}|[ \t]*(?:(?:\r\n|\r|\n)[ \t]*(?=[^ \t\r\n]))?)/u.exec(source);
  }
  return command&&Object.hasOwn(textCommands,command[1])?command:null;
}
const plainPattern = /^\\(textup|textmd|textnormal|mbox|hbox)\{/;
const stylePattern = /^\\(textsc|fbox)\{/;
const scriptPattern = /^\\(textsuperscript|textsubscript)\{/;
// Read an optional square-bracket argument with balanced braces, e.g. the
// explicit mark in \footnote[1]{...}; the raw bytes are preserved.
function footnoteBracket(source, index) {
  if (source[index] !== '[') return null;
  let depth = 0;
  for (let cursor = index + 1; cursor < source.length; cursor++) {
    const char = source[cursor];
    if (char === '\\') { cursor++; continue; }
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ']' && depth === 0)
      return {value: source.slice(index + 1, cursor), end: cursor + 1};
  }
  return null;
}
// \footnote[<mark>]{<text>} and tablefootnote's \tablefootnote form. The
// optional argument and the command spelling stay in `source` for round trips.
export const footnoteAt = source => {
  const head = /^\\(footnote|tablefootnote)(?![A-Za-z])[ \t]*/.exec(source);
  if (!head) return null;
  let cursor = head[0].length;
  let number = null;
  if (source[cursor] === '[') {
    const bracket = footnoteBracket(source, cursor);
    if (!bracket) return null;
    number = bracket.value;
    cursor = bracket.end;
    cursor += /^[ \t]*/.exec(source.slice(cursor))[0].length;
  }
  const arg = balancedGroup(source, cursor);
  if (!arg) return null;
  return {
    content: arg.value,
    ...(number !== null && {number}),
    command: head[1],
    end: arg.end,
    source: source.slice(0, arg.end),
  };
};
// Keep math delimiters and their contents together during entry and layout.
export function footnoteParts(source) {
  const parts=[];
  const tokens=/\\[\s\S]|\$\$|\$/g;
  let start=0;
  for(let token;(token=tokens.exec(source));){
    const opener=token[0];
    if(opener!=='$'&&opener!=='$$'&&opener!=='\\('&&opener!=='\\[')continue;
    const span=mathSpan(source,token.index,opener);
    if(!span||!span.latex.trim())continue;
    if(token.index>start)parts.push({text:source.slice(start,token.index)});
    parts.push({...span,source:source.slice(token.index,span.end)});
    start=tokens.lastIndex=span.end;
  }
  if(start<source.length)parts.push({text:source.slice(start)});
  return parts;
}

// Remove TeX comments before detecting math, only when displaying saved TeX.
export function footnoteDisplaySource(source) {
  return source.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,token=>token[0]==='%'?'':token);
}

// Keep unsupported note content visible in its original spelling.
export function footnoteDisplayText(source) {
  source=footnoteDisplaySource(source);
  if (!source.includes('\\')) return source;
  const parts = parseInline(source);
  if (!parts.every(part => typeof part === 'string' || part.textCommand)) return source;
  return parts.map(part => typeof part === 'string' ? part : textCommands[part.textCommand]).join('');
}

export function serializeFootnote(attrs) {
  const command=attrs.command==='tablefootnote'?'tablefootnote':'footnote';
  const saved=typeof attrs.sourceCommand==='string'?footnoteAt(attrs.sourceCommand):null;
  const number=attrs.number==null?'':'['+attrs.number+']';
  if(!saved||saved.command!==command||saved.end!==attrs.sourceCommand.length)
    return '\\'+command+number+'{'+attrs.text+'}';
  // The balanced body is last; preserve the original gap on each side of [n].
  const prefix=saved.source.slice(0,saved.end-saved.content.length-2);
  const at=prefix.indexOf('[');
  const head=at<0?prefix+number:prefix.slice(0,at)+number+prefix.slice(at+saved.number.length+2);
  return head+'{'+attrs.text+'}';
}

function bracketGroup(source, index) {
  if (source[index] !== '[') return null;
  let cursor = index + 1;
  let depth = 0;
  while (cursor < source.length) {
    const char = source[cursor];
    if (char === '\\') { cursor += 2; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ']' && depth === 0)
      return {value: source.slice(index + 1, cursor), end: cursor + 1};
    cursor += 1;
  }
  return null;
}

export const marginNoteAt = source => {
  const head = /^\\(marginnote|marginpar)(?![A-Za-z])[ \t]*/.exec(source);
  if (!head) return null;
  let cursor = head[0].length;
  let left = null;
  if (source[cursor] === '[') {
    const bracket = bracketGroup(source, cursor);
    if (!bracket) return null;
    left = bracket.value;
    cursor = bracket.end;
    cursor += /^[ \t]*/.exec(source.slice(cursor))[0].length;
  }
  const arg = balancedGroup(source, cursor);
  if (!arg) return null;
  cursor = arg.end;
  let offset = null;
  const after = /^[ \t]*/.exec(source.slice(cursor))[0];
  cursor += after.length;
  if (source[cursor] === '[') {
    const bracket = bracketGroup(source, cursor);
    if (bracket) {
      offset = bracket.value;
      cursor = bracket.end;
    }
  }
  return {
    command: head[1],
    text: arg.value,
    ...(left != null && {left}),
    ...(offset != null && {offset}),
    end: cursor,
    source: source.slice(0, cursor),
  };
};
const ignoredPattern = /^\\(?:noindent|indent|smallskip|medskip|bigskip|newpage|clearpage|pagebreak|nolinebreak|hspace|vspace)(?![A-Za-z])(?:\{[^{}]*\})?[ \t]*/;
// A control word consumes its line delimiter and the next line's indentation.
export const ignoredInlineLayoutAt = source => ignoredPattern.exec(source)?.[0] ??
  /^\\relax[ \t]*(?:\r\n?|\n)[ \t]*(?=\S)/.exec(source)?.[0];

import {referenceAt} from './reference-commands.mjs';
import {readBreakableWord} from './breakable-word.mjs';
import {group as balancedGroup,trivia} from './tblr.mjs';
import {colorHex,inlineColorCommand,mixedColor,texColor,xcolorBaseColors} from './colors.mjs';
import {dateTimeCommandAt,dateTimePreview} from './date-time.mjs';

function highlightColorNumber(name,context){
  const color=texColor(name,context);
  if(color)return colorHex(color);
  return Object.hasOwn(xcolorBaseColors,name)?xcolorBaseColors[name]:null;
}

export function highlightAt(source,context=null){
  const text=String(source??'');
  if(text[0]==='{'){
    const outer=balancedGroup(text,0);
    if(!outer)return null;
    const content=outer.value;
    let cursor=trivia(content,0),definedName=null,color=null,colorName=null;
    let command=/^\\definecolor(?![A-Za-z])/.exec(content.slice(cursor));
    if(command){
      let at=trivia(content,cursor+command[0].length);
      const name=balancedGroup(content,at);
      if(!name)return null;
      at=trivia(content,name.end);
      const model=balancedGroup(content,at);
      if(!model)return null;
      at=trivia(content,model.end);
      const spec=balancedGroup(content,at);
      if(!spec||!/^[\w-]+$/.test(name.value.trim()))return null;
      const modelName=model.value.trim();
      color=modelName.toUpperCase()==='HTML'&&/^[0-9a-f]{6}$/i.test(spec.value.trim())
        ? '#'+spec.value.trim()
        : (()=>{const parsed=texColor(spec.value,context,modelName);return parsed?colorHex(parsed):null;})();
      if(!color)return null;
      definedName=name.value.trim();
      cursor=trivia(content,spec.end);
    }
    command=/^\\sethlcolor(?![A-Za-z])/.exec(content.slice(cursor));
    if(!command)return null;
    let at=trivia(content,cursor+command[0].length);
    const name=balancedGroup(content,at);
    if(!name||!/^[\w-]+$/.test(name.value.trim()))return null;
    const requested=name.value.trim();
    if(definedName){
      if(requested!==definedName)return null;
    }else{
      color=highlightColorNumber(requested,context);
      if(!color)return null;
      colorName=requested;
    }
    at=trivia(content,name.end);
    command=/^\\hl(?![A-Za-z])/.exec(content.slice(at));
    if(!command)return null;
    at=trivia(content,at+command[0].length);
    if(content[at]!=='{')return null;
    const body=balancedGroup(content,at);
    if(!body||trivia(content,body.end)!==content.length)return null;
    return {color,colorName,definedName,command:'soul',body:body.value,
      bodyStart:at+2,bodyEnd:1+body.end-1,end:outer.end,close:'}}'};
  }
  const head=/^\\hl(?![A-Za-z])[ \t]*/.exec(text);
  if(!head)return null;
  const at=head[0].length;
  if(text[at]!=='{')return null;
  const body=balancedGroup(text,at);
  if(!body)return null;
  return {color:'#ffff00',colorName:null,definedName:null,command:'soul-bare',body:body.value,
    bodyStart:at+1,bodyEnd:body.end-1,end:body.end,close:'}'};
}

const trailingSpace = /^(?:[ \t]+|\r?\n[ \t]*)/;
const sizeDeclarationPattern = /^\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])/;
const fontsizeDeclarationPattern = /^\\fontsize\{([\d.]+)(?:pt)?\}\{([\d.]+)(?:pt)?\}\\selectfont(?![A-Za-z])/;
const baselineskipDeclarationPattern = /^\\baselineskip\s*=\s*([\d.]+)pt(?![A-Za-z])/;
const commandDeclarationPattern = /^\\(bfseries|mdseries|itshape|slshape|sl|upshape|em|rmfamily|sffamily|ttfamily|selectfont)(?![A-Za-z])/;

export function neutralDeclaration() {
  return {size: null, family: null, bold: false, italic: false, baseline: null};
}

// One lexical font declaration plus its following whitespace run. Nothing is
// expanded: \em toggles and \selectfont baselines are resolved against the
// ambient state by applyDeclaration.
export function declarationStep(source) {
  const size = sizeDeclarationPattern.exec(source);
  const fontsize = size ? null : fontsizeDeclarationPattern.exec(source);
  const baselineskip = size || fontsize ? null : baselineskipDeclarationPattern.exec(source);
  const command = size || fontsize || baselineskip ? null : commandDeclarationPattern.exec(source);
  if (!size && !fontsize && !baselineskip && !command) return null;
  const length = (size ?? fontsize ?? baselineskip ?? command)[0].length;
  const step = size ? {size: {name: size[1]}}
    : fontsize ? {size: {pt: Number(fontsize[1]), baseline: Number(fontsize[2])}}
    : baselineskip ? {baseline: Number(baselineskip[1])}
    : /^(?:bfseries|mdseries)$/.test(command[1]) ? {bold: command[1] === 'bfseries'}
    : /^(?:itshape|slshape|sl|upshape)$/.test(command[1]) ? {italic: command[1] !== 'upshape'}
    : command[1] === 'em' ? {em: true}
    : command[1] === 'selectfont' ? {selectfont: true}
    : {family: {rmfamily: 'rm', sffamily: 'sf', ttfamily: 'tt'}[command[1]]};
  return {...step, end: length + (trailingSpace.exec(source.slice(length))?.[0].length ?? 0)};
}

// The environment forms LaTeX defines for font declarations (\begin{small},
// \begin{em}, ...); each is a group around the declaration.
export const declarationEnvironments = new Map([
  ['small', {size: {name: 'small'}}],
  ['footnotesize', {size: {name: 'footnotesize'}}],
  ['scriptsize', {size: {name: 'scriptsize'}}],
  ['large', {size: {name: 'large'}}],
  ['sl', {italic: true}],
  ['itshape', {italic: true}],
  ['bfseries', {bold: true}],
  ['ttfamily', {family: 'tt'}],
  ['em', {em: true}],
]);

export function applyDeclaration(state, step) {
  const next = {...neutralDeclaration(), ...state};
  if ('size' in step) next.size = step.size;
  if (step.bold !== undefined) next.bold = step.bold;
  if (step.italic !== undefined) next.italic = step.italic;
  if (step.em) next.italic = !next.italic;
  // Explicit roman type is an authored family selection. Inheriting the
  // surrounding family instead would erase the declaration on re-import.
  if ('family' in step) next.family = step.family;
  if (step.baseline !== undefined) next.baseline = step.baseline;
  else if ('size' in step || step.selectfont) next.baseline = null;
  return next;
}

// A bracketed optional argument with balanced braces, used by \lettrine.
function bracketOptions(source, index) {
  if (source[index] !== '[') return null;
  let depth = 0;
  for (let cursor = index + 1; cursor < source.length; cursor++) {
    const char = source[cursor];
    if (char === '\\') { cursor++; continue; }
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ']' && depth === 0) {
      return {value: source.slice(index + 1, cursor), end: cursor + 1};
    }
  }
  return null;
}

// lettrine's local keys are the values that shape the parshape. Lengths stay
// as written so the layout can resolve them against the paragraph em.
const LETTRINE_COUNTS = new Set(['lines', 'depth']);
const LETTRINE_FRACTIONS = new Set(['lhang', 'loversize', 'lraise']);
const LETTRINE_LENGTHS = new Set(['findent', 'nindent', 'slope', 'novskip']);
function lettrineOptions(source) {
  const options = {}, unknown = [];
  for (const part of String(source ?? '').split(',')) {
    const text = part.trim();
    if (!text) continue;
    const equal = text.indexOf('=');
    const key = (equal < 0 ? text : text.slice(0, equal)).trim().toLowerCase();
    const value = equal < 0 ? '' : text.slice(equal + 1).trim();
    if (LETTRINE_COUNTS.has(key)) {
      if (/^[+-]?\d+$/.test(value)) options[key] = Number(value); else unknown.push(key);
    } else if (LETTRINE_FRACTIONS.has(key)) {
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) options[key] = Number(value);
      else unknown.push(key);
    } else if (LETTRINE_LENGTHS.has(key)) {
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:sp|pt|bp|pc|in|cm|mm|em|ex)$/.test(value)) options[key] = value;
      else unknown.push(key);
    } else unknown.push(key);
  }
  return {options, unknown};
}

// Read \lettrine[opts]{initial}{first-line-rest}. Only the first-line rest is
// editable text; the initial is rendered from the styled wrapper so the source
// keeps its exact command spelling.
function lettrineAt(source) {
  const head = /^\\lettrine(?![A-Za-z])/.exec(source);
  if (!head) return null;
  let cursor = head[0].length;
  let bracket = null;
  const options = bracketOptions(source, cursor);
  if (options) { bracket = options; cursor = options.end; }
  const initial = balancedGroup(source, cursor);
  if (!initial) return null;
  const rest = balancedGroup(source, initial.end);
  if (!rest) return null;
  const {options: parsed, unknown} = lettrineOptions(bracket?.value ?? '');
  return {
    initial: initial.value,
    text: rest.value,
    options: parsed,
    unknown,
    before: source.slice(0, rest.end - rest.value.length - 1),
    end: rest.end,
  };
}

function sizeBaseline(size, namedSizes, linespread) {
  if (size?.pt != null) return Number.isFinite(size.baseline) ? size.baseline * linespread : null;
  return namedSizes?.baselines?.[size?.name ?? 'normalsize'] ?? null;
}

const sizeValue = (size, namedSizes) =>
  size?.pt != null ? Number(size.pt) : namedSizes?.[size?.name ?? 'normalsize'];

function sameSize(a, b, namedSizes) {
  const left = sizeValue(a, namedSizes), right = sizeValue(b, namedSizes);
  if (left != null && right != null) return Math.abs(left - right) < 1e-9;
  return (a?.pt ?? null) === (b?.pt ?? null) && (a?.name ?? 'normalsize') === (b?.name ?? 'normalsize');
}

// The axes whose value at this run differs from the paragraph base. null means
// the difference turns a base series/shape off, which no mark can express.
function declarationDiff(state, base, namedSizes) {
  const axes = {};
  if (state.bold !== base.bold) {
    if (!state.bold) return null;
    axes.bold = true;
  }
  if (state.italic !== base.italic) {
    if (!state.italic) return null;
    axes.italic = true;
  }
  if ((state.family ?? null) !== (base.family ?? null)) axes.family = state.family ?? 'rm';
  if (!sameSize(state.size, base.size, namedSizes)) axes.size = state.size ?? {name: 'normalsize'};
  return axes;
}

function decorate(node, axes) {
  let value = node;
  if (axes.size) value = axes.size.pt != null
    ? {points: String(axes.size.pt), children: [value]}
    : {attribute: 'size', value: axes.size.name, children: [value]};
  if (axes.family === 'tt') value = {tag: 'code', children: [value]};
  else if (axes.family) value = {attribute: 'face', value: axes.family === 'sf' ? 'Latin Modern Sans' : 'Latin Modern Roman', children: [value]};
  if (axes.bold) value = {tag: 'strong', children: [value]};
  if (axes.italic) value = {tag: 'em', children: [value]};
  return value;
}

const cjkEdge=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60]/u;
// Only a comment attached to a visible run joins its continuation.
// Paragraph-leading trivia and existing space runs (including in cells)
// have their own editable source offsets.
// Indented comment-only lines belong to the same invisible source range.
export function inlineCommentEnd(source,start,end){
  if(start>0 && !/\s/.test(source[start-1])){
    while(/[ \t]/.test(source[end]))end++;
    while(source[end]==='%'){
      const line=/^%[^\r\n]*(?:\r\n?|\n|$)[ \t]*/.exec(source.slice(end));
      end+=line[0].length;
    }
  }
  return end;
}

export function cjkJoin(left,right){
  return cjkEdge.test(left.slice(-2).match(/.$/u)?.[0]??'') &&
    cjkEdge.test(right.slice(0,2).match(/^./u)?.[0]??'');
}
export function cjkLineStart(text,start,end){
  while(start>0&&/[ \t]/.test(text[start-1]))start--;
  return cjkJoin(text.slice(Math.max(0,start-2),start),text.slice(end,end+2)) ? start : -1;
}

export function ensureMathAt(source){
  const open=/^\\ensuremath[ \t]*\{/.exec(source)?.[0];
  const body=open&&balancedGroup(source,open.length-1);
  return body&&{delimiter:open,end:body.end,latex:body.value};
}

const mathSymbols=new Set(mathCommandCatalog.map(item=>item.name).concat(
  'sum prod coprod int iint iiint oint infty partial nabla pm mp times div cdot cdots ldots dots le ge ne forall exists neg land lor perp angle ell hbar zeta eta iota kappa omicron upsilon Upsilon varrho varsigma varkappa circ bullet otimes oplus'.split(' ')));
const mathArgument=/^(?:sqrt|mathbb|mathcal|mathscr|mathfrak|mathrm|mathbf|mathit|mathsf|mathtt|operatorname|overline|vec|hat|bar|dot|ddot|tilde|widehat|widetilde)$/;

// TeX substitutes tokens. When passing the result back to a string parser,
// terminate a control word before letters from another token list. Grouping
// the argument instead would change what a preceding command consumes.
function substituteParameters(body,values,budget){
  let expanded='',offset=0,controlWord=false;
  function append(part){
    if(!part)return;
    if(controlWord&&/^[A-Za-z@]/.test(part)){
      if(budget)budget.remaining--;
      expanded+=' ';
    }
    expanded+=part;
    controlWord=/(?:^|[^\\])(?:\\\\)*\\[A-Za-z@]+$/.test(part);
  }
  for(const match of body.matchAll(/#([1-9])/g)){
    const value=values[match[1]-1];
    if(value===undefined||budget&&(budget.remaining-=value.length)<0)return null;
    append(body.slice(offset,match.index));
    append(value);
    offset=match.index+2;
  }
  append(body.slice(offset));
  return budget&&budget.remaining<0?null:expanded;
}

// A control word consumes its separator, including when the word is the
// final unbraced argument. An explicit {} leaves following spaces visible.
function macroCallEnd(source,end,slots=[]){
  const last=slots.at(-1);
  if(last&&!(last.unbraced&&/^\\[A-Za-z]+$/.test(last.value)))return end;
  if(source.startsWith('{}',end))return end+2;
  return end+(/^[ \t]*(?:\r?\n[ \t]*)?(?=\S)/.exec(source.slice(end))?.[0].length??0);
}

// Expand only the arguments of a single, statically declared math wrapper.
// The raw atom still owns the macro call and its exact argument spelling.
function mathMacro(source,defined){
  const name=/^\\([A-Za-z]+)/.exec(source)?.[1];
  const command=name&&defined?.get?.(name);
  if(!command?.body || !Array.isArray(command.arity))return null;
  const body=command.body.trim();
  const math=ensureMathAt(body)??(body.startsWith('$')?mathSpan(body,0,'$'):
    body.startsWith('\\(')?mathSpan(body,0,'\\('):null);
  if(!math||math.end!==body.length||/\\#|##|#(?![1-9])/.test(math.latex))return null;
  const call=commandArguments(source,command,{requireEnd:false});
  if(!call||call.slots.some(slot=>!slot.present&&slot.defaultValue===undefined))return null;
  const values=call.slots.map(slot=>slot.present?slot.value:slot.defaultValue);
  const latex=substituteParameters(math.latex,values);
  if(latex===null)return null;
  const end=macroCallEnd(source,call.end,call.slots);
  return mathPreview(source.slice(0,end),latex);
}

// The expansion is for display only. Nested calls share the original budget.
export function expandStaticMacro(source,options,{requireEnd=false}={}){
  const name=/^\\([A-Za-z]+)/.exec(source)?.[1];
  const command=name&&options.macroCommands?.get(name);
  if(!command?.body||!['newcommand','renewcommand','providecommand','def'].includes(command.declaration))return null;
  const budget=options.macroBudget??{remaining:16384,calls:128};
  // A leading comment suppresses the definition's first line break.
  const body=requireEnd?command.body.replace(/^%[^\r\n]*\r?\n[ \t]*/,''):command.body;
  if(--budget.calls<0||body.length>budget.remaining||/%|\\#|#(?![1-9])/.test(body))return null;
  const call=commandArguments(source,command,{requireEnd});
  if(!call)return null;
  const values=call.slots.map(slot=>slot.present?slot.value:slot.defaultValue);
  // Charge substitutions before constructing a potentially amplified string.
  budget.remaining-=body.length;
  const expanded=substituteParameters(body,values,budget);
  return expanded===null?null:{expanded,call,budget};
}

// Default csquotes alternates outer and inner marks. Keep the whole call
// source-backed, including the spelling of the nested quotation.
function fixedQuotation(source){
  const opening=/^\\enquote[ \t]*(\*?)[ \t]*\{/.exec(source);
  if(!opening)return null;
  const arg=balancedGroup(source,opening[0].length-1);
  if(!arg)return null;
  const literal=/^[A-Za-z0-9]+$/.test(arg.value);
  const nested=!opening[1]&&/^([A-Za-z0-9]+(?: [A-Za-z0-9]+)* )?\\enquote[ \t]*\{([A-Za-z0-9]+(?: [A-Za-z0-9]+)*)\}((?: [A-Za-z0-9]+)*[.!?]?)$/.exec(arg.value);
  if(!literal&&!nested)return null;
  const body=nested?(nested[1]??'')+'‘'+nested[2]+'’'+(nested[3]??''):arg.value;
  return {source:source.slice(0,arg.end),label:opening[1]?'‘'+body+'’':'“'+body+'”'};
}

function packageInline(source,commands){
  const name=/^\\([A-Za-z]+)/.exec(source)?.[1];
  const command=name&&commands.get(name);
  if(command?.body?.endsWith('\\xspace')&&commands.get('xspace')?.package==='xspace'&&
    ['newcommand','providecommand'].includes(command.declaration)&&!Number(command.arity?.[0])){
    const text=command.body.slice(0,-'\\xspace'.length);
    const tail=source.slice(name.length+1);
    const separator=/^[ \t]*(?=[A-Za-z0-9.,:;!?)]|$)/.exec(tail);
    if(/^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/.test(text)&&(separator||tail.startsWith('{}'))){
      const end=name.length+1+(separator?separator[0].length:2);
      const space=separator&&/^[A-Za-z0-9]/.test(source.slice(end));
      return {source:source.slice(0,end),label:text+(space?' ':'')};
    }
  }
  if(command?.declaration==='NewDocumentCommand'&&/^s\s*m$/.test(command.signature.trim())){
    const conditional=/^\\IfBoolean(T|F)\{#1\}\{([A-Za-z0-9]+)\}#2$/.exec(command.body);
    const call=conditional&&commandArguments(source,command,{requireEnd:false});
    if(!call||!/^[A-Za-z0-9]+$/.test(call.slots[1].value))return null;
    const prefix=call.slots[0].present===(conditional[1]==='T')?conditional[2]:'';
    return {source:source.slice(0,call.end),label:prefix+call.slots[1].value};
  }
  if(!command?.package)return null;
  if(command.kind==='literal'){
    const head=name.length+1,delimiter=source[head];
    if(!delimiter||!/[!|+/:;=,?~-]/.test(delimiter))return null;
    const end=source.indexOf(delimiter,head+1);
    if(end<=head+1)return null;
    const label=source.slice(head+1,end);
    if(/[\r\n\\{}%$]/.test(label))return null;
    return {source:source.slice(0,end+1),label};
  }
  const call=commandArguments(source,command,{requireEnd:false});
  if(!call)return null;
  if(command.glyph){
    const end=source.startsWith('{}',call.end)?call.end+2:call.end;
    return {source:source.slice(0,end),label:command.glyph};
  }
  if(command.package==='tensor'&&name==='nuclide'){
    const [mass,atomic,symbol]=call.slots.map(slot=>slot.value);
    if(/^\d{1,3}$/.test(mass)&&/^\d{1,3}$/.test(atomic)&&/^[A-Z][a-z]?$/.test(symbol))
      return mathPreview(source.slice(0,call.end),'{}^{'+mass+'}_{'+atomic+'}\\mathrm{'+symbol+'}');
  }
  const label=packageCommandLabel(command,call);
  return label?{source:source.slice(0,call.end),label}:immediateResult(source,command,call,commands);
}

function textMacro(source,depth,options){
  const result=expandStaticMacro(source,options);
  if(!result)return null;
  const {expanded,call,budget}=result;
  const children=parseInline(expanded,depth+1,{macroCommands:options.macroCommands,macroBudget:budget,
    groups:true,namedSizes:options.namedSizes});
  if(!children?.length)return null;
  const end=macroCallEnd(source,call.end,call.slots);
  return {source:source.slice(0,end),children};
}

function mathPreview(source,latex=source){
  return {source,label:source,mathPreview:latex};
}

// Keep connected operands in one field so MathLive can space binary operators.
// The first atom must establish math syntax. Never consume a following word.
function bareExpression(source,defined){
  const first=bareMathAtom(source,defined);
  if(!first)return null;
  let end=first.length;
  while(/[+=*/<>-]/.test(source[end]??'')){
    const tail=source.slice(end+1);
    const next=bareMathAtom(tail,defined)??/^(?:\d+|[A-Za-z])(?![\w^])/.exec(tail)?.[0];
    if(!next)break;
    end+=1+next.length;
  }
  return source.slice(0,end);
}

// Recovery only. A math-only command in prose is not valid LaTeX.
// Isolate complete atoms for a read-only preview, never infer math mode
// from prose punctuation or absorb neighbouring words into the command.
function bareMathAtom(source,defined) {
  const command=/^\\([a-zA-Z]+)(?![a-zA-Z@])/.exec(source);
  const scripted=/^(?:[A-Za-z0-9]=[A-Za-z0-9]{1,3}|[A-Za-z0-9])(?=[_^])/.exec(source);
  if(!scripted&&(!command||defined?.has(command[1])))return null;
  const name=command?.[1];
  const args=/^(?:[dt]?frac|[dt]?binom|overset|underset)$/.test(name)?2:mathArgument.test(name)?1:0;
  if(!scripted&&!args&&!mathSymbols.has(name))return null;
  let at=(scripted??command)[0].length;
  if(name==='sqrt')at=trivia(source,at);
  if(name==='sqrt'&&source[at]==='['){
    const index=balancedGroup(source,at,'[',']');
    if(!index)return null;
    at=index.end;
  }
  for(let i=0;i<args;i++){
    const group=balancedGroup(source,trivia(source,at));
    if(!group)return null;
    at=group.end;
  }
  if(!args&&!scripted&&source.startsWith('{}',at))at+=2;
  if(!args&&source[at]==='{'&&mathCommandCatalog.some(item=>item.category==='operator'&&item.name===name)){
    const argument=balancedGroup(source,at);
    if(!argument)return null;
    at=argument.end;
  }
  const firstScript=source[at];
  for(let i=0;i<2&&/[_^]/.test(source[at]??'');i++){
    if(i&&source[at]===firstScript)return null;
    const begin=at+1;
    const group=balancedGroup(source,begin);
    const token=/^(?:\\[A-Za-z]+|[A-Za-z0-9])/.exec(source.slice(begin));
    if(!group&&!token)return null;
    at=group?.end??begin+token[0].length;
  }
  if(scripted&&/[a-zA-Z0-9]/.test(source[at]??''))return null;
  return source.slice(0,at);
}

export function parseInline(source, depth = 0, options = {}) {
  if (depth > 40) return null;
  const namedSizes = options.namedSizes ?? null;
  const linespread = options.linespread ?? 1;
  const resolveBaseline = size => sizeBaseline(size, namedSizes, linespread);
  let state = {...neutralDeclaration(), ...options.state};
  if (state.baseline == null) state.baseline = resolveBaseline(state.size);
  const base = options.base ?? state;
  let sawDeclaration = false;
  const nodes = [];
  const FAIL = Symbol('unrepresentable');
  const nextState = step => {
    const next = applyDeclaration(state, step);
    if (next.baseline == null) next.baseline = resolveBaseline(next.size);
    return next;
  };
  // Every emitted leaf carries the axes that differ from the paragraph base,
  // so runs before, between and after declarations stay independently marked.
  const emit = node => {
    const axes = declarationDiff(state, base, namedSizes);
    if (axes === null) throw FAIL;
    nodes.push(axes.bold || axes.italic || axes.family || axes.size ? decorate(node, axes) : node);
  };
  try {
    let cursor = 0;
    while (cursor < source.length) {
      const rest = source.slice(cursor);
      if(rest[0]==='\\'&&options.macroCommands?.size){
        const word=/^\\([A-Za-z@]+)/.exec(rest);
        if(word&&options.macroCommands.get(word[1])?.relax){
          const spelling=rest.slice(0,macroCallEnd(rest,word[0].length));
          if(!options.macroBudget)emit({rawInline:{source:spelling,label:''}});
          cursor+=spelling.length;
          continue;
        }
      }
      const word=readBreakableWord(rest);
      if(word){emit({tag:'breakableWord',children:[word.text]});cursor+=word.end;continue;}
      const highlight=highlightAt(rest,options.colors);
      if(highlight){
        const children=parseInline(highlight.body,depth+1,options);
        if(!children?.length)return null;
        nodes.push({highlight:{color:highlight.color,name:highlight.colorName,
          definedName:highlight.definedName,command:highlight.command},children});
        cursor+=highlight.end;
        continue;
      }
      const scoped=options.colors&&rest[0]==='{'&&balancedGroup(rest,0);
      const parsedStyle=options.colors&&inlineColorCommand(scoped?scoped.value:rest);
      if(parsedStyle&&(!scoped||parsedStyle.command==='color'&&parsedStyle.end===scoped.value.length)&&
          (options.colors.xxcolor||parsedStyle.model!=='HTML'||!['textcolor','colorbox'].includes(parsedStyle.command)||
           // Nested foregrounds require the ordered color stack, including
           // the current color (.). Keep simple HTML palette runs editable.
           parsedStyle.command==='textcolor'&&/\\(?:textcolor|color|f?colorbox)(?![A-Za-z])/.test(parsedStyle.body))){
        const context=options.colors,pass=parsedStyle.command==='textpdfrender'&&context.pdfrender;
        if(parsedStyle.command==='textpdfrender'&&!pass)return null;
        if(parsedStyle.fillModel!==undefined&&!context.xcolor)return null;
        const color=pass?null:texColor(parsedStyle.spec,context,parsedStyle.fillModel??parsedStyle.model);
        const border=parsedStyle.frame===null?null:texColor(parsedStyle.frame,context,parsedStyle.model);
        if(!pass&&(!color||parsedStyle.frame!==null&&!border))return null;
        const foreground=parsedStyle.command==='color'||parsedStyle.command==='textcolor';
        const children=parseInline(parsedStyle.body,depth+1,foreground?{...options,colors:{...context,current:color}}:options);
        if(!children?.length)return null;
        nodes.push({latexStyle:{id:depth+':'+cursor,
          before:(scoped?'{':'')+parsedStyle.prefix,after:parsedStyle.suffix+(scoped?'}':''),
          ...(foreground?{color:colorHex(mixedColor(color,context))}:pass?{}:{backgroundColor:colorHex(color)}),
          ...(border&&{borderColor:colorHex(border)})},children});
        cursor+=scoped?scoped.end:parsedStyle.end;
        continue;
      }
      const pdfContent=scoped?scoped.value:rest;
      const pdfDeclaration=options.colors?.pdfrender&&/^\\pdfrender\s*\{/.exec(pdfContent);
      if(pdfDeclaration){
        const settings=balancedGroup(pdfContent,pdfDeclaration[0].length-1);
        if(!settings)return null;
        const children=parseInline(pdfContent.slice(settings.end),depth+1,options);
        if(!children?.length)return null;
        nodes.push({latexStyle:{id:depth+':'+cursor,before:(scoped?'{':'')+pdfContent.slice(0,settings.end),after:scoped?'}':''},children});
        cursor+=scoped?scoped.end:rest.length;
        continue;
      }
      // A group after a declaration is an ordinary group: the declaration
      // continues after it and the braces add only their own scope.
      if ((options.groups || sawDeclaration) && rest[0] === '{') {
        const arg = balancedGroup(rest, 0); if (!arg) return null;
        const children = parseInline(arg.value, depth + 1, {...options, state, base});
        if (!children) return null;
        nodes.push(...children); cursor += arg.end; continue;
      }

      const comment = rest.match(/^%[^\r\n]*(?:\r\n|\r|\n)?/);
      if (comment) {
        cursor=inlineCommentEnd(source,cursor,cursor+comment[0].length);
        continue;
      }
      if(rest.startsWith("\\'")){
        const accent=/^\\'(?:\{([a-zA-Z])\}|([a-zA-Z]))/.exec(rest);
        if(accent){
          const label=((accent[1]??accent[2])+'\u0301').normalize('NFC');
          emit({rawInline:{source:accent[0],label}});
          cursor+=accent[0].length;
          continue;
        }
      }

      if(/^\\(?:mintinline|mint|lstinline)(?![A-Za-z@])/.test(rest)){
        const listing=inlineListingAt(rest);
        if(listing&&options.macroCommands?.get(listing.name)?.literalCode){
          emit({rawInline:{source:rest.slice(0,listing.end),label:rest.slice(listing.from,listing.to)}});
          cursor+=listing.end;
          continue;
        }
      }
      const verb=/^\\verb(\*)?([^A-Za-z\s])/u.exec(rest);
      if(verb){
        const end=rest.indexOf(verb[2],verb[0].length);
        if(end<0 || /[\r\n]/.test(rest.slice(verb[0].length,end)))return null;
        const literal=rest.slice(verb[0].length,end);
        emit({rawInline:{source:rest.slice(0,end+1),label:verb[1]?literal.replaceAll(' ','␣'):literal}});
        cursor+=end+1;
        continue;
      }
      const columnBreak=options.columnBreaks&&columnBreakAt(rest);
      if(columnBreak){
        emit({rawInline:{source:rest.slice(0,columnBreak.end),label:''}});
        cursor+=columnBreak.end;
        continue;
      }
      const fixedSpace=/^\\(qquad|quad)(?![A-Za-z@])(?:\{\}|[ \t]*(?:(?:\r\n|\r|\n)[ \t]*)?)/.exec(rest);
      if(fixedSpace&&!fixedSpace[0].endsWith('{}')){
        emit({rawInline:{source:fixedSpace[0],label:'\u2003'.repeat(fixedSpace[1]==='qquad'?2:1)}});
        cursor+=fixedSpace[0].length;
        continue;
      }
      const strut=/^\\rule\s*\{0(?:pt|bp|cm|mm|in)?\}\s*\{(?:\d+(?:\.\d*)?|\.\d+)(?:pt|bp|em|ex|cm|mm|in)\}/.exec(rest);
      if(strut){
        emit({rawInline:{source:strut[0],label:''}});
        cursor+=strut[0].length;
        continue;
      }
      const runIn=/^\\(?:paragraph|subparagraph)\*?\s*\{([^{}\\$%#&\r\n]+)\}[ \t]*(?:(?:\r\n|\r|\n)[ \t]*)?/.exec(rest);
      if(runIn && cursor===0){
        emit({rawInline:{source:runIn[0],label:runIn[1]}});
        cursor+=runIn[0].length;
        continue;
      }

      const controlSpace = rest.match(/^\\[ \t]/);
      if (controlSpace) {
        nodes.push({latexStyle:{id:depth+':'+cursor,before:'\\',after:'',command:'controlSpace'},children:[' ']});
        cursor += controlSpace[0].length;
        continue;
      }

      const thinSpace = rest.match(/^\\,/);
      if (thinSpace) {
        nodes.push({latexStyle:{id:depth+':'+cursor,before:'',after:'',command:'thinSpace'},children:['\u2009']});
        cursor += thinSpace[0].length;
        continue;
      }

      const atCommand = rest.match(/^\\@(?=.)/s);
      if (atCommand) {
        nodes.push({latexStyle:{id:depth+':'+cursor,before:'\\@',after:'',command:'at'},children:[rest[2]]});
        cursor += atCommand[0].length + 1;
        continue;
      }

      const escaped = rest.match(/^\\([%&_#${}])/);
      if (escaped) { emit(escaped[1]); cursor += escaped[0].length; continue; }

      const command = textCommandAt(rest);
      if (command) {
        if((command[1]==='S'||command[1]==='P')&&options.definedCommands?.has(command[1]))return null;
        emit({textCommand:command[1]}); cursor+=command[0].length; continue;
      }

      const dateTime = dateTimeCommandAt(rest);
      if (dateTime) {
        const text = dateTimePreview(dateTime.raw);
        // A fragment may arrive before its preamble. Keep a recognised
        // datetime2 field as source instead of turning the whole paragraph raw.
        // Weekday/month names require the separate calc module.
        const baseField=dateTime.name.startsWith('DTM')&&!dateTime.name.endsWith('name');
        if (text !== dateTime.raw || baseField) {
          emit({dateCommand:{source:dateTime.raw,text}});
          cursor += dateTime.end;
          continue;
        }
      }

      if (rest[0] === '~') { emit('\u00A0'); cursor += 1; continue; }

      const lineBreak = rest.match(/^\\\\(?:\[[^\]]*\])?[ \t]*(?:\r\n|\r|\n)?/);
      if (lineBreak) {
        let spelling=lineBreak[0];
        if(options.preserveBreakSource && /[\r\n]$/.test(spelling))spelling+=/^[ \t]*/.exec(rest.slice(spelling.length))[0];
        emit({hardBreak:true,...(options.preserveBreakSource&&{breakSource:spelling})});
        cursor+=spelling.length;
        continue;
      }

      const newlineCommand = rest.match(/^\\(?:newline|linebreak)\b[ \t]*(?:\r\n|\r|\n)?/);
      if (newlineCommand) { emit({ hardBreak: true }); cursor += newlineCommand[0].length; continue; }

      const ignored = ignoredInlineLayoutAt(rest);
      if (ignored) { cursor += ignored.length; continue; }

      const newline = rest.match(/^[ \t]*(?:\r\n|\r|\n)[ \t]*/);
      if (newline) {
        cursor += newline[0].length;
        // A final comment line cannot turn interword glue into an editable
        // trailing character. Inside a group or between words it still counts.
        if (depth === 0 && options.paragraphEnd && source[cursor] === '%' && trivia(source,cursor) === source.length) break;
        emit(' ');
        continue;
      }

      const lipsum=lipsumAt(rest);
      if(lipsum){
        emit({lipsum:lipsum[1]||'1-7'});
        cursor+=lipsum[0].length+(rest.slice(lipsum[0].length).match(/^[ \t]*/)?.[0].length??0);
        continue;
      }

      const ensured=ensureMathAt(rest);
      if(ensured&&!options.definedCommands?.has('ensuremath')){
        emit({math:ensured.latex,delimiters:[ensured.delimiter,'}']});
        cursor+=ensured.end;
        continue;
      }
      const text = rest.match(/^[^\\{}%$&#_^~\r\n]+/);
      if(options.previewBareMath && text && (rest[text[0].length]==='^'||
          options.previewSubscripts && rest[text[0].length]==='_')){
        const base=/(?:^|[^A-Za-z0-9])([A-Za-z0-9]=[A-Za-z0-9]{1,3}|[A-Za-z0-9])$/.exec(text[0])?.[1];
        const prefix=base&&text[0].slice(0,-base.length);
        const atom=base&&bareExpression(rest.slice(prefix.length),options.definedCommands);
        if(atom){
          if(prefix)emit(prefix);
          emit({rawInline:mathPreview(atom)});
          cursor+=prefix.length+atom.length;
          continue;
        }
      }
      const parens=rest.startsWith('\\(') && mathSpan(rest,0,'\\(');
      const math = rest.match(/^\$((?:\\[^\r\n]|[^\\$\r\n])+)\$/) ??
        (parens?[rest.slice(0,parens.end),parens.latex]:null);
      if (text || math) {
        if(text&&options.cjkLineJoin){
          const end=cursor+text[0].length;
          const line=/^(?:\r\n?|\n)[ \t]*/.exec(source.slice(end));
          if(line){
            const start=cjkLineStart(source,end,end+line[0].length);
            if(start>cursor){
              emit(source.slice(cursor,start));
              cursor=end+line[0].length;
              continue;
            }
          }
        }
        emit(text ? text[0] : { math: math[1], delimiters: math[0].startsWith('$') ? ['$', '$'] : ['\\(', '\\)'] });
        cursor += (text ?? math)[0].length;
        continue;
      }

      const footnote = footnoteAt(rest);
      if (footnote) {
        emit({
          footnote: footnote.content,
          footnoteSource: footnote.source,
          ...(footnote.number !== undefined && {footnoteNumber: footnote.number}),
          ...(footnote.command !== 'footnote' && {footnoteCommand: footnote.command}),
        });
        cursor += footnote.end;
        continue;
      }

      const quotation=options.fixedAmericanQuotes&&fixedQuotation(rest);
      const projected=quotation||(!options.macroBudget&&options.macroCommands&&packageInline(rest,options.macroCommands));
      if(projected){
        emit({rawInline:projected});
        cursor+=projected.source.length;
        continue;
      }

      const marginNote = marginNoteAt(rest);
      if (marginNote) {
        emit({marginNote});
        cursor += marginNote.end;
        continue;
      }

      const acronym = acronymAt(rest, options.acronym);
      if (acronym) {
        nodes.push({acronym: acronym.attrs});
        cursor += acronym.end;
        continue;
      }

      const glossary = glossaryAt(rest, options.glossary);
      if (glossary) {
        nodes.push({glossary: glossary.attrs});
        cursor += glossary.end;
        continue;
      }

      const reference=referenceAt(rest);
      if(reference && ['ref','cite','label','link','index'].includes(reference.kind)) {
        const {kind,key,keys,args,options:refOptions,parenOptions,command,starred,sourceCommand}=reference;
        if(kind==='link'){
          const display=command==='href'?args[1]??args[0]:command==='url'?args[0]:
            command==='hyperref'?args[0]:args[1]??args[0];
          const target=command==='hyperref'?refOptions[0]??'':key;
          nodes.push({ref:key,referenceAttrs:{command,starred,sourceCommand,link:true,
            display:display??'',target,...(refOptions.length&&{options:refOptions})}});
        }else if(kind==='index'){
          nodes.push({index:key,referenceAttrs:{command,starred,sourceCommand,
            ...(refOptions.length&&{options:refOptions})}});
        }else{
          nodes.push({[kind]:key,referenceAttrs:{command,starred,sourceCommand,
            ...(kind==='ref'&&keys&&{keys}),...(args.length>1&&{args}),
            ...(refOptions.length&&{options:refOptions}),
            ...(parenOptions?.length&&{parenOptions})},
            ...(command==='eqref'&&{equation:true})});
        }
        cursor+=reference.end;continue;
      }

      // A declaration applies from here to the end of the enclosing group (or
      // paragraph); the flag lets its following brace groups parse as ordinary
      // groups even where plain braces are otherwise withheld.
      const step = declarationStep(rest);
      if (step) {
        if(options.preserveBreakSource && step.size){
          const children=parseInline(rest.slice(step.end),depth+1,{...options,state,base});
          if(!children)return null;
          const points=sizeValue(step.size,namedSizes);
          if(children.length)nodes.push({latexStyle:{id:depth+':'+cursor,before:rest.slice(0,step.end),after:'',
            ...(Number.isFinite(points)&&{fontSize:points+'pt'})},children});
          cursor=source.length;
          continue;
        }
        state = nextState(step);
        sawDeclaration = true;
        cursor += step.end;
        continue;
      }

      // ragged2e and the kernel expose alignment as a declaration whose effect
      // runs to the end of the enclosing group. The wrapper keeps the bytes and
      // the layout reads the alignment from its mark. The trailing space/newline
      // belongs to the declaration, not to the type.
      const alignmentDeclaration = rest.match(
        /^\\(RaggedRight|Centering|FlushLeft|FlushRight|justifying|raggedright|raggedleft|centering)(?![A-Za-z])[ \t]*(?:\r?\n[ \t]*)?/);
      if (alignmentDeclaration) {
        const command = alignmentDeclaration[1];
        const align = {RaggedRight:'left',FlushLeft:'left',raggedright:'left',
          Centering:'center',centering:'center',FlushRight:'right',raggedleft:'right',
          justifying:'justify'}[command];
        const children = parseInline(source.slice(cursor + alignmentDeclaration[0].length),
          depth + 1, {...options, state, base});
        if (!children) return null;
        if (children.length) {
          nodes.push({latexStyle:{id:depth+':'+cursor,
            before:rest.slice(0, alignmentDeclaration[0].length), after:'', command, align}, children});
        }
        cursor = source.length;
        continue;
      }

      // hyphenat's \hyp typesets a literal hyphen and then allows a break after
      // it. The visible '-' stays editable; the style mark remembers the source
      // spelling so the exporter can write \hyp{} again.
      const hyp = rest.match(/^\\hyp(?![A-Za-z])(?:\{\}|[ \t]+|[ \t]*\r?\n[ \t]*)?/);
      if (hyp) {
        nodes.push({latexStyle:{id:depth+':'+cursor,before:'',after:'',command:'hyp'},children:['-']});
        cursor += hyp[0].length;
        continue;
      }

      // lettrine is a paragraph-leading construct: the initial is not part of
      // the editable text, and the rest of the first line is. Its options are
      // resolved by the layout into parshape indents.
      const lettrine = lettrineAt(rest);
      if (lettrine) {
        const children = parseInline(lettrine.text, depth + 1, {...options, state, base});
        if (!children) return null;
        nodes.push({latexStyle:{id:depth+':'+cursor,before:lettrine.before,after:'}',
          command:'lettrine',lettrine:{initial:lettrine.initial,options:lettrine.options,
            unknown:lettrine.unknown}},children});
        cursor += lettrine.end;
        continue;
      }

      // embrac's own commands wrap their argument in upright brackets. The
      // wrapper keeps the exact spelling; the layout consumes the metadata.
      const embracGeneric = rest.match(/^\\emb(?![A-Za-z])\s*\{/);
      if (embracGeneric) {
        let at = embracGeneric[0].length - 1;
        const open = balancedGroup(rest, at);
        const close = open && balancedGroup(rest, open.end);
        const body = close && balancedGroup(rest, close.end);
        if (!open || !close || !body) return null;
        const children = parseInline(body.value, depth + 1, {...options, state, base});
        if (!children) return null;
        nodes.push({latexStyle:{id:depth+':'+cursor,before:rest.slice(0,body.end-body.value.length-1),
          after:'}',command:'emb',embrace:{open:open.value,close:close.value}},children});
        cursor += body.end;
        continue;
      }

      // TeX consumes horizontal blanks after these control words before the
      // argument. The source projection keeps that spelling for local edits.
      const emphasis = rest.match(/^\\(textbf|textit|emph|textsl|sout|underline)[ \t]*\{/);
      const underline = rest.match(/^\\(uline|uuline|uwave|dashuline|dotuline)\{/);
      const strikethrough = rest.match(/^\\(xout)\{/);
      const noHyphens = rest.match(/^\\nohyphens\{/);
      const textnhtt = rest.match(/^\\textnhtt\{/);
      const soul = rest.match(/^\\(st|ul|so|caps)\{/);
      const embracPair = rest.match(/^\\(embparen|embbracket)\{/);
      const circled = rest.match(/^\\textcircled\{/);
      const plain = rest.match(plainPattern);
      const style = rest.match(stylePattern);
      const script = rest.match(scriptPattern);
      // threeparttable's \tnote{a} is an author-paired superscript marker. It is
      // not automatic numbering, so the tag is displayed exactly as written.
      const tnote = rest.match(/^\\tnote(?![A-Za-z])\s*\{/);
      const fontCommand = rest.match(/^\\(texttt|textsf|textrm)\{/);
      const color = rest.match(/^\\textcolor\[HTML\]\{([0-9a-f]{6})\}\{/i);
      const background = rest.match(/^\\colorbox\[HTML\]\{([0-9a-f]{6})\}\{/i);
      const points = rest.match(/^\{\\fontsize\{([\d.]+)(?:pt)?\}\{([\d.]+)(?:pt)?\}\\selectfont(?:[ \t]|\r?\n[ \t]*)?/);
      const group = rest.match(/^\{(\\[A-Za-z]+)(?:[ \t]|\r?\n[ \t]*)/);
      const groupStep = group ? declarationStep(rest.slice(1)) : null;
      if (!emphasis && !underline && !strikethrough && !noHyphens && !textnhtt && !soul &&
          !embracPair && !circled && !plain && !style && !script && !tnote && !fontCommand &&
          !color && !background && !groupStep && !points) {
        const macro=options.previewBareMath&&mathMacro(rest,options.definedCommands);
        if(macro){
          emit({rawInline:macro});
          cursor+=macro.source.length;
          continue;
        }
        const text=options.macroCommands&&textMacro(rest,depth,options);
        if(text){
          if(options.macroBudget)for(const child of text.children)emit(child);
          else emit({macroSource:text.source,children:text.children});
          cursor+=text.source.length;
          continue;
        }
        const atom=options.previewBareMath&&bareExpression(rest,options.definedCommands);
        if(!atom)return null;
        emit({rawInline:mathPreview(atom)});
        cursor+=atom.length;
        continue;
      }
      const start = points ? points[0].length : groupStep ? 1 + groupStep.end
        : (emphasis ?? underline ?? strikethrough ?? noHyphens ?? textnhtt ?? soul ??
          embracPair ?? circled ?? plain ?? style ?? script ?? tnote ?? fontCommand ??
          color ?? background)[0].length;
      let balance = 1;
      let end = start;
      for (; end < rest.length && balance; end++) {
        if (rest[end] === '\\' && /[{}\\]/.test(rest[end + 1] ?? '')) {
          end++;
        } else if (rest[end] === '{') balance++;
        else if (rest[end] === '}') balance--;
      }
      if (balance) return null;
      const body = rest.slice(start, end - 1);
      const ulForEm = options.ulem === 'ulforem' ||
        options.ulem && typeof options.ulem === 'object' && options.ulem.ulForEm &&
        options.ulem.normalem === false;
      // If a nested command changes font axes, compute the actual style of
      // each leaf. An outer mark would otherwise reapply a reset axis.
      const nestedFont = /\\(?:textnormal|textup|textmd|emph|em|mdseries|upshape)(?![A-Za-z])/.test(body);
      const font = emphasis?.[1] ?? fontCommand?.[1];
      const fontStep = font==='emph' && !ulForEm && (state.italic || nestedFont) ? {em:true}
        : nestedFont ? {
          textbf:{bold:true}, textit:{italic:true}, textsl:{italic:true},
          texttt:{family:'tt'}, textsf:{family:'sf'}, textrm:{family:'rm'},
        }[font] : null;
      let childState = state;
      if (fontStep) childState = nextState(fontStep);
      else if (points) childState = nextState({size: {pt: Number(points[1]), baseline: Number(points[2])}});
      else if (groupStep) childState = nextState(groupStep);
      else if (plain) {
        const reset = {textup: {italic: false}, textmd: {bold: false},
          textnormal: {family: null, bold: false, italic: false}}[plain[1]];
        if (reset) childState = nextState(reset);
      }
      const children = parseInline(body, depth + 1, {...options, state: childState, base});
      if (!children) return null;
      if (plain || fontStep || points || groupStep) { nodes.push(...children); cursor += end; continue; }
      if (style) {
        nodes.push({ tag: style[1], children });
        cursor += end;
        continue;
      }
      const styleId = depth + ':' + cursor;
      if (underline) {
        const command = underline[1];
        const underlineStyle = {uline:'single',uuline:'double',uwave:'wavy',
          dashuline:'dashed',dotuline:'dotted'}[command];
        nodes.push({latexStyle:{id:styleId,before:'\\'+command+'{',after:'}',
          command,decoration:'underline'},
          children:[{tag:'u',underlineStyle,children}]});
        cursor += end;
        continue;
      }
      if (strikethrough) {
        const command = strikethrough[1];
        nodes.push({latexStyle:{id:styleId,before:'\\'+command+'{',after:'}',
          command,decoration:'strike'},children:[{tag:'strike',children}]});
        cursor += end;
        continue;
      }
      if (noHyphens) {
        nodes.push({latexStyle:{id:styleId,before:'\\nohyphens{',after:'}',
          command:'nohyphens',noHyphenate:true},children});
        cursor += end;
        continue;
      }
      if (textnhtt) {
        // Keep the command spelling; the code mark supplies the monospaced
        // run. The exporter must not write a second \texttt inside it.
        nodes.push({latexStyle:{id:styleId,before:'\\textnhtt{',after:'}',
          command:'textnhtt',noHyphenate:true,family:'tt'},
          children:[{tag:'code',children}]});
        cursor += end;
        continue;
      }
      if (soul) {
        const command = soul[1];
        const meta = {id:styleId,before:'\\'+command+'{',after:'}',command:'soul-'+command,soul:command};
        let marked = children;
        if (command === 'st') marked = [{tag:'strike',children}];
        else if (command === 'ul') marked = [{tag:'u',underlineStyle:'single',children}];
        else if (command === 'caps') {
          marked = [{tag:'textsc',children}];
          Object.assign(meta,{decoration:'smallcaps',
            letterSpacing:{letter:0.028,inner:0.37,outer:0.37}});
        } else if (command === 'so') {
          Object.assign(meta,{letterSpacing:{letter:0.25,inner:0.65,outer:0.55}});
        }
        nodes.push({latexStyle:meta,children:marked});
        cursor += end;
        continue;
      }
      if (embracPair) {
        const command = embracPair[1];
        nodes.push({latexStyle:{id:styleId,before:'\\'+command+'{',after:'}',
          command,embrace:command==='embparen'?{open:'(',close:')'}:{open:'[',close:']'}},
          children});
        cursor += end;
        continue;
      }
      if (circled) {
        nodes.push({tag:'circled',children});
        cursor += end;
        continue;
      }
      if (script) {
        nodes.push({ tag: script[1] === 'textsuperscript' ? 'sup' : 'sub', children });
        cursor += end;
        continue;
      }
      if (tnote) {
        nodes.push({ tag: 'sup', children });
        cursor += end;
        continue;
      }
      if (emphasis) {
        const command = emphasis[1];
        let node = {tag:{textbf:'strong',textit:'em',emph:'em',textsl:'em',sout:'strike',underline:'u'}[command],children};
        // ulem's default (no normalem) replaces \emph with an underline and
        // leaves the surrounding font upright. A caller that knows the package
        // options asks for that here; the exporter keeps the \emph spelling.
        if (command === 'emph' && ulForEm) {
          node = {latexStyle:{id:styleId,before:emphasis[0],after:'}',command:'emph',ulforem:true},
            children:[{tag:'u',children:[node]}]};
        }
        nodes.push(node);
        cursor += end;
        continue;
      }
      const monospace = fontCommand?.[1] === 'texttt';
      nodes.push({
        tag: monospace ? 'code' : undefined,
        attribute: fontCommand && !monospace ? 'face' : color ? 'color' : background ? 'background' : null,
        value: fontCommand && !monospace ? { textsf: 'Latin Modern Sans', textrm: 'Latin Modern Roman' }[fontCommand[1]] : color ? '#' + color[1] : background ? '#' + background[1] : null,
        children,
      });
      cursor += end;
    }
    if (depth === 0 && options.track) options.track.end = state;
    return nodes;
  } catch (error) {
    if (error === FAIL) return null;
    throw error;
  }
}
