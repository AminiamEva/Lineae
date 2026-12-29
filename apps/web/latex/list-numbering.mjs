import {groupEnd, skipTrivia, sourceStructure, staticCommands} from './source-structure.mjs';
import {listPackageConfiguration} from './packages.mjs';

const stems='甲乙丙丁戊己庚辛壬癸';
const chinese='一二三四五六七八九';
const counters = {
  decimal:'\\arabic*', 'lower-alpha':'\\protect\\alphalph{\\arabic*}', 'upper-alpha':'\\protect\\AlphAlph{\\arabic*}',
  'lower-roman':'\\roman*', 'upper-roman':'\\Roman*',
  'cjk-heavenly-stem':'\\protect\\lineaeStem{\\arabic*}',
  'cjk-ideographic':'\\protect\\zhnumber{\\arabic*}',
  'circled-decimal':'\\protect\\textcircled{\\arabic*}',
};
const bulletCommands = {
  '•':'\\textbullet',
  '◦':'\\ensuremath{\\circ}',
  '▪':'\\raisebox{.25ex}{\\rule{.45em}{.45em}}',
  '–':'\\textendash',
  '*':'\\textasteriskcentered',
};
const bulletGlyphs = Object.fromEntries(Object.entries(bulletCommands).map(([glyph,command]) => [command,glyph]));
bulletGlyphs['\\rule{.45em}{.45em}'] = '▪';
bulletGlyphs['\\rule[.25ex]{.45em}{.45em}'] = '▪';
export function bulletLabel(marker) {
  return marker ? (bulletCommands[marker] ?? marker) : null;
}
export function bulletMarker(label) {
  return bulletGlyphs[label] ?? label ?? null;
}
const forms={dot:['','.'],parens:['(',')'],paren:['',')'],comma:['','、'],bare:['','']};
const roman=/^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;

export function listMarker(match) {
  const [,open,raw,end]=match;
  const token=/^[①-⑳]$/u.test(raw) ? raw : raw.normalize('NFKC');
  if (!token) return null;
  if (open && ![')', '）'].includes(end)) return null;
  const suffix=open ? 'parens' : end===')'||end==='）' ? 'paren' : end==='、' ? 'comma' : end ? 'dot' : 'bare';
  let style='decimal', start=Number(token);
  if (/^[①-⑳]$/u.test(token)) {
    style='circled-decimal'; start=token.codePointAt(0)-'①'.codePointAt(0)+1;
  } else if (stems.includes(token)) {
    style='cjk-heavenly-stem'; start=stems.indexOf(token)+1;
  } else if (/^[一二三四五六七八九十]+$/.test(token)) {
    const digit=c=>c ? chinese.indexOf(c)+1 : 0;
    const [a,b]=token.split('十');
    start=b===undefined ? digit(a) : (digit(a)||1)*10+digit(b);
    style='cjk-ideographic';
  } else if (/^[A-Za-z]+$/.test(token)) {
    const upper=token===token.toUpperCase(), normalized=token.toUpperCase();
    if ((token.length>1 || normalized==='I') && roman.test(normalized)) {
      const values={I:1,V:5,X:10,L:50,C:100,D:500,M:1000};
      start=[...normalized].reduce((n,c,i)=>n+values[c]*(values[c]<values[normalized[i+1]]?-1:1),0);
      style=upper?'upper-roman':'lower-roman';
    } else if (/^([a-z])\1*$/i.test(token) && (upper || token===token.toLowerCase())) {
      start=[...normalized].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
      style=upper?'upper-alpha':'lower-alpha';
    } else return null;
  }
  if (!Number.isSafeInteger(start) || start<1) return null;
  if (suffix==='bare' && !['cjk-heavenly-stem','circled-decimal'].includes(style)) return null;
  return {start,labelStyle:suffix==='dot' ? (style==='decimal'?null:style) : style+'-'+suffix};
}

// Chromium may insert a non-breaking space after a list marker in contenteditable.
export const markerInput = /^([(（]?)([1-9１-９][0-9０-９]{0,8}|[A-Za-zＡ-Ｚａ-ｚ]{1,15}|[甲乙丙丁戊己庚辛壬癸]|[一二三四五六七八九]?(?:十[一二三四五六七八九]?)?|[①-⑳])([.．、)）]?)[ \u00A0\u3000]$/u;

function markerStyle(style) {
  if (!style) return null;
  const suffix=/-([a-z]+)$/.exec(style)?.[1];
  const form=forms[suffix];
  const name=form ? style.slice(0,-suffix.length-1) : style;
  if (!Object.hasOwn(counters,name)) return null;
  const [left,right]=form ?? forms.dot;
  return {name,left,right};
}

export function listLabel(style) {
  const marker=markerStyle(style);
  return marker && marker.left+counters[marker.name]+marker.right;
}

export function listMarkerCSS(style) {
  const marker=markerStyle(style);
  if (!marker) return null;
  return '--list-counter:'+marker.name+';--list-prefix:'+JSON.stringify(marker.left)+
    ';--list-suffix:'+JSON.stringify(marker.right+' ');
}

function listStartValue(list) {
  return list.attrs.start ??
    (list.attrs.enumitem?.start?.kind === 'literal' ? list.attrs.enumitem.start.value : undefined) ??
    1;
}

// Counter value of the item at itemIndex. An explicit \item[...] label does
// not advance the counter, matching TeX's \item handling.
export function listOrdinalAt(list, itemIndex, start = listStartValue(list)) {
  let ordinal = start;
  for (let index = 0; index < itemIndex; index++) {
    if (list.child(index).attrs?.itemLabel != null) continue;
    ordinal++;
  }
  return ordinal;
}

// Ancestor enumerate counters, outermost first. The list at `position` itself
// is omitted when it is the current ordered list, so a parallel/pointless label
// composes only its real enclosing counters.
export function ancestorListOrdinals(doc, position, currentType = null) {
  // position is the list node itself, so position+1 sits at the boundary before
  // its first item: the path contains only the enclosing lists, never the
  // current one. currentType is kept for callers documenting the node kind.
  void currentType;
  const $pos = doc.resolve(Math.min(position + 1, doc.content.size));
  const ordinals = [];
  for (let depth = 1; depth < $pos.depth; depth++) {
    const node = $pos.node(depth);
    if (node.type.name === 'orderedList') {
      const settings = orderedListSettings(node,ordinals.length+1,parseEnumitemDeclarations(doc.attrs?.layoutPreamble ?? ''));
      ordinals.push(listOrdinalAt(node, $pos.index(depth), settings.ordinal));
    }
  }
  return ordinals;
}

const LABEL_ALPHA = 'abcdefghijklmnopqrstuvwxyz';
function formatLabelCounter(name, value) {
  const number = Math.max(0, Math.trunc(Number(value) || 0));
  if (name === 'decimal') return String(number);
  if (name === 'lower-alpha' || name === 'upper-alpha') {
    let n = Math.max(1, number), text = '';
    while (n > 0) { const digit = (n - 1) % 26; text = LABEL_ALPHA[digit] + text; n = Math.floor((n - 1) / 26); }
    return name === 'upper-alpha' ? text.toUpperCase() : text;
  }
  if (name === 'lower-roman' || name === 'upper-roman') {
    let n = Math.max(0, number), text = '';
    for (const [amount, symbol] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],
      [90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]) {
      while (n >= amount) { text += symbol; n -= amount; }
    }
    return name === 'upper-roman' ? text.toUpperCase() : text;
  }
  if (name === 'cjk-heavenly-stem') return stems[(Math.max(1, number) - 1) % 10];
  if (name === 'cjk-ideographic') {
    if (number <= 10) return number === 10 ? '十' : '一二三四五六七八九'[number - 1] ?? '';
    return String(number);
  }
  return String(number);
}

function templateLabelText(template, ordinal) {
  const text = String(template ?? '');
  const token = /\\(arabic|alph|Alph|roman|Roman|chinese)\s*\*/.exec(text);
  const literal = value => value.replace(/\\[A-Za-z@]+\*?/g, '').replace(/[{}]/g, '').replace(/\\/g, '');
  if (!token) return literal(text) || null;
  const names = {arabic:'decimal', alph:'lower-alpha', Alph:'upper-alpha', roman:'lower-roman',
    Roman:'upper-roman', chinese:'cjk-heavenly-stem'};
  return literal(text.slice(0, token.index)) +
    formatLabelCounter(names[token[1]], ordinal) +
    literal(text.slice(token.index + token[0].length));
}

// paralist label text. An optional local template wins over the package-wide
// \setdefaultenum, which in turn wins over pointlessenum/pointedenum. Returns
// null when the normal enumitem/class label path should be used instead.
export function listVariantLabel({variant, depth = 1, ordinal = 1, ancestors = []} = {}) {
  if (!variant) return null;
  if (variant.labelTemplate) {
    return templateLabelText(variant.labelTemplate, ordinal);
  }
  const custom = variant.enumLabels?.[depth - 1];
  if (custom) {
    const parsed = parseEnumerateTemplate(custom);
    return parsed ? templateLabelText(parsed.template, ordinal) : null;
  }
  if (variant.pointlessenum || variant.pointedenum) {
    const values = [...ancestors.map(value => Number(value) || 1), ordinal];
    return values.join('.') + (variant.pointedenum ? '.' : '');
  }
  return null;
}

export function listVariantMarker(variant, depth = 1) {
  if (!variant) return null;
  // lineitems replaces \item with a printed separator and the auto-item list
  // emits the item itself; neither paints a bullet.
  if (variant.suppressMarker || variant.autoItem) return '';
  if (variant.itemLabel) return variant.itemLabel;
  const custom = variant.itemLabels?.[depth - 1];
  return custom || null;
}

// pifont's mandatory character code. \char accepts decimal, octal ('74) and
// hexadecimal ("FF) forms; anything else is a runtime value that the browser
// cannot resolve and must stay out of the list model.
export function pifontSymbolCode(value) {
  const raw = String(value ?? '').trim();
  if (/^\d+$/.test(raw)) return {code: Number(raw), raw};
  if (/^'[0-7]+$/.test(raw)) return {code: Number.parseInt(raw.slice(1), 8), raw};
  if (/^"[0-9A-Fa-f]+$/.test(raw)) return {code: Number.parseInt(raw.slice(1), 16), raw};
  return null;
}

// Piautolist/dingautolist advance the character code with the item counter;
// Pilist/dinglist keep one fixed symbol. The font and code stay together so a
// label box is never painted from a guessed Unicode character.
export function pifontLabelCode(variant, ordinal = 1) {
  if (!variant || variant.kind !== 'pifont') return null;
  if (!variant.auto) return Number.isFinite(variant.symbolCode) ? variant.symbolCode : null;
  if (!Number.isFinite(variant.startCode)) return null;
  const step = Math.max(0, Math.trunc(Number(ordinal) || 1) - 1);
  return variant.startCode + step;
}

export function pifontLabelCommand(variant, ordinal = 1) {
  const code = pifontLabelCode(variant, ordinal);
  if (code == null) return null;
  return String.raw`\Pisymbol{` + variant.font + '}{' + code + '}';
}

// \newlist{todolist}{itemize}{2} uses label=$\square$: the square is the real
// math glyph, not a Dingbat substitute.
const MATH_BULLET_GLYPHS = new Map([
  ['\\square', '□'], ['\\Box', '□'], ['\\boxtimes', '⊠'], ['\\checkmark', '✓'],
]);
export function mathBulletMarker(template) {
  const text = String(template ?? '').trim();
  const match = /^\$\s*\\([A-Za-z]+)\s*\$$/.exec(text);
  if (!match) return null;
  return MATH_BULLET_GLYPHS.get('\\' + match[1]) ?? null;
}

const EXAM_GREEK = ['α','β','γ','δ','ε','ζ','η','θ','ι','κ','λ','μ','ν','ξ','o','π','ρ','σ','τ','υ','φ','χ','ψ','ω'];
function examLabel(level, ordinal) {
  const n = Math.max(1, Math.trunc(Number(ordinal) || 1));
  if (level === 0) return n + '.';
  if (level === 1) return '(' + formatLabelCounter('lower-alpha', n) + ')';
  if (level === 2) return formatLabelCounter('lower-roman', n) + '.';
  return (EXAM_GREEK[n - 1] ?? String(n)) + ')';
}

// Keep only local choices on the editor node. Preamble defaults may change
// during editing, and the schema supplies start=1 even when no start was set.
export function orderedListSettings(list, depth, declarations) {
  const attrs = list.attrs ?? {};
  const local = attrs.enumitemLocal ?? attrs.enumitem;
  const environment = attrs.latexEnvironment || 'enumerate';
  const globals = declarations?.setlists?.length
    ? enumitemModel(enumitemHierarchy(declarations, environment, depth, {numbering:true})) : null;
  const savedLabel = local?.label;
  const changed = attrs.labelStyle && !attrs.customListSource && attrs.labelStyle !== savedLabel?.style;
  const label = changed ? enumitemLabel(listLabel(attrs.labelStyle)) : savedLabel ?? globals?.label;
  const ref = changed ? label : local?.ref ?? globals?.explicitRef ?? label;
  const start = local?.start ?? globals?.start;
  const ordinal = attrs.start != null && attrs.start !== 1
    ? attrs.start : start?.kind === 'literal' ? start.value : 1;
  return {ordinal,label,ref};
}

// A labelled TeX item does not advance enumerate's counter. Enumeration
// and bullet depths are independent when the two environments alternate.
export function listPresentation(list, depth, {ancestors = [], declarations} = {}) {
  const ordered=list.type.name==='orderedList';
  const variant=list.attrs.listVariant;
  const defaults=['decimal','lower-alpha-parens','lower-roman','upper-alpha'];
  const enumitem=ordered ? orderedListSettings(list,depth,declarations) : null;
  const marker=ordered && (markerStyle(list.attrs.labelStyle) ??
    markerStyle(enumitem?.label?.style) ??
    markerStyle(defaults[Math.min(depth,defaults.length)-1]));
  const bullet=listVariantMarker(variant,depth) ?? list.attrs.marker ?? ['•','–','∗','·'][Math.min(depth,4)-1];
  const explicitLabel=ordered && (list.attrs.labelStyle ?? enumitem?.label?.style ?? null);
  let ordinal=enumitem?.ordinal ?? listStartValue(list);
  return Array.from({length:list.childCount},(_,index)=>{
    if(list.child(index).attrs?.itemLabel!=null)return null;
    if(!ordered)return {'data-list-bullet':bullet,style:'--lineae-marker:attr(data-list-bullet)'};
    if (variant?.kind === 'exam') {
      const text = examLabel(Number(variant.level) || 0, ordinal++);
      return {style:'--lineae-marker:'+JSON.stringify(text+' ')};
    }
    if (variant?.kind === 'exam-choices') {
      const index = ordinal++;
      const letter = formatLabelCounter('upper-alpha', index);
      const text = /checkbox/i.test(variant.mode ?? '')
        ? (list.child(index - 1).attrs?.choiceCorrect ? '☑' : '☐')
        : variant.inline ? '(' + letter + ')' : letter + '.';
      return {style:'--lineae-marker:'+JSON.stringify(text+' ')};
    }
    const text=variant?.labelTemplate || !explicitLabel
      ? listVariantLabel({variant,depth,ordinal,ancestors}) : null;
    if(text!=null){
      ordinal++;
      return {style:'--lineae-marker:'+JSON.stringify(text.endsWith(' ')?text:text+' ')};
    }
    const template = enumitem.label?.template?.replace(/\\theenum(i{1,3}|iv)\b/g,(token,level)=>{
      const i = ['i','ii','iii','iv'].indexOf(level);
      return ancestors[i] == null ? token : formatLabelCounter(['decimal','lower-alpha','lower-roman','upper-alpha'][i],ancestors[i]);
    });
    if (template && !variant && !/\\the[A-Za-z]+/.test(template)) {
      const token = /\\(arabic|alph|Alph|roman|Roman)\s*\*/.exec(template);
      if (token) {
        const literal = value => value.replace(/\\[A-Za-z@]+\*?/g, '').replace(/[{}]/g, '').replace(/\\/g, '');
        const left = literal(template.slice(0,token.index));
        const right = literal(template.slice(token.index+token[0].length));
        const content=JSON.stringify(left)+' counter(lineae-item,'+BASE_COUNTERS[token[1]]+') '+JSON.stringify(right);
        return {style:'counter-set:lineae-item '+ordinal+++';--lineae-marker:'+content};
      }
      if (!template.includes('\\')) {
        ordinal++;
        return {style:'--lineae-marker:'+JSON.stringify(template+' ')};
      }
    }
    const content=JSON.stringify(marker.left)+' counter(lineae-item,'+marker.name+') '+JSON.stringify(marker.right);
    return {style:'counter-set:lineae-item '+ordinal+++';--lineae-marker:'+content};
  });
}

export function listStyleForLabel(label) {
  if (label==='\\alph*' || label==='\\alph*.') return 'lower-alpha';
  if (label==='\\Alph*' || label==='\\Alph*.') return 'upper-alpha';
  if (label==='\\chinese*') return 'cjk-heavenly-stem';
  for (const name of Object.keys(counters)) {
    if (label===listLabel(name) ||
        (['decimal','lower-alpha','upper-alpha','lower-roman','upper-roman'].includes(name) && label===counters[name])) return name;
    for (const suffix of Object.keys(forms)) {
      if (label===listLabel(name+'-'+suffix)) return name+'-'+suffix;
    }
  }
  return null;
}

export const LIST_LENGTH_KEYS = new Set([
  'labelindent','labelindent*','labelwidth','labelsep','labelsep*','leftmargin',
  'itemindent','rightmargin','listparindent','topsep','partopsep','itemsep','parsep','parskip',
]);
const ADDITIVE_KEYS = new Set(['before','after','first']);
// enumitem resolves horizontal lengths by replaying key assignments in order.
const HORIZONTAL_KEYS = new Set([
  'labelindent','labelindent*','labelwidth','labelsep','labelsep*','leftmargin','itemindent','style',
]);
const KERNEL_LIST_LENGTHS = new Set([
  'labelwidth','labelsep','leftmargin','itemindent','rightmargin',
  'listparindent','topsep','partopsep','itemsep','parsep','parskip',
]);

// Kernel list environments accept literal length assignments after \begin and
// before the first \item. Keep them in the source-backed wrapper while recording
// their standard kernel order separately from enumitem length keys.
export function parseListLengthDeclarations(source) {
  const options = [];
  let cursor = 0;
  for (;;) {
    const start = skipTrivia(source, cursor);
    const command = /^\\(setlength|addtolength)(?![A-Za-z@])/.exec(source.slice(start));
    if (!command) break;
    let target = skipTrivia(source, start + command[0].length);
    let name = null, targetEnd = -1;
    if (source[target] === '{') {
      targetEnd = groupEnd(source, target);
      if (targetEnd < 0) break;
      name = /^\\([A-Za-z@]+)$/.exec(source.slice(target + 1, targetEnd - 1).trim())?.[1];
    } else {
      const control = /^\\([A-Za-z@]+)/.exec(source.slice(target));
      if (!control) break;
      name = control[1];
      targetEnd = target + control[0].length;
    }
    if (!KERNEL_LIST_LENGTHS.has(name)) break;
    const valueStart = skipTrivia(source, targetEnd);
    if (source[valueStart] !== '{') break;
    const valueEnd = groupEnd(source, valueStart);
    if (valueEnd < 0) break;
    options.push({
      key: name,
      value: source.slice(valueStart + 1, valueEnd - 1)
        .replace(/\\[\s\S]|%[^\r\n]*(?:\r\n?|\n)?[ \t]*/g, part => part[0] === '%' ? '' : part).trim(),
      operation: command[1] === 'addtolength' ? 'add' : 'set',
      kernel: true,
      raw: source.slice(start, valueEnd),
    });
    cursor = valueEnd;
  }
  return {end: cursor, options};
}

function skipSpace(source, index = 0) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

function bracedValue(source, index) {
  if (source[index] !== '{') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function unbrace(value) {
  let text = String(value ?? '').trim();
  while (text.startsWith('{') && text.endsWith('}')) {
    const end = groupEnd(text, 0);
    if (end !== text.length) break;
    text = text.slice(1, -1).trim();
  }
  return text;
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let start = 0, braces = 0, brackets = 0, environments = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '%') {
      while (index < text.length && !/[\r\n]/.test(text[index])) index++;
      continue;
    }
    if (character === '\\') {
      const environment = /^\\(begin|end)\{([^{}]+)\}/.exec(text.slice(index));
      if (environment) {
        environments += environment[1] === 'begin' ? 1 : -1;
        index += environment[0].length - 1;
        continue;
      }
      if (text[index + 1] === '(' || text[index + 1] === '[') {
        const close = text[index + 1] === '(' ? '\\)' : '\\]';
        const end = text.indexOf(close, index + 2);
        if (end < 0) return null;
        index = end + 1;
        continue;
      }
      index++;
      continue;
    }
    if (character === '$') {
      const delimiterMath = text[index + 1] === '$' ? '$$' : '$';
      let end = index + delimiterMath.length;
      while (end < text.length) {
        if (text[end] === '\\') { end += 2; continue; }
        if (text.startsWith(delimiterMath, end)) break;
        end++;
      }
      if (end >= text.length) return null;
      index = end + delimiterMath.length - 1;
      continue;
    }
    if (character === '{') { braces++; continue; }
    if (character === '}') { if (!braces) return null; braces--; continue; }
    if (braces) continue;
    if (character === '[') { brackets++; continue; }
    if (character === ']') { if (!brackets) return null; brackets--; continue; }
    if (!brackets && !environments && character === delimiter) {
      parts.push({from: start, to: index});
      start = index + 1;
    }
  }
  if (braces || brackets || environments) return null;
  parts.push({from: start, to: text.length});
  return parts;
}

function topLevelEquals(text) {
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '%') {
      while (index < text.length && !/[\r\n]/.test(text[index])) index++;
      continue;
    }
    if (character === '{' || character === '[') {
      const end = groupEnd(text, index);
      if (end < 0) return -1;
      index = end - 1;
      continue;
    }
    if (character === '\\') {
      const environment = /^\\(begin|end)\{([^{}]+)\}/.exec(text.slice(index));
      if (environment) {
        index += environment[0].length - 1;
        continue;
      }
      index++;
      continue;
    }
    if (character === '=') return index;
  }
  return -1;
}

export function parseEnumitemOptions(raw) {
  if (raw == null || !String(raw).trim()) return {options: [], byKey: {}, order: []};
  const parts = splitTopLevel(String(raw), ',');
  if (!parts) return null;
  const options = [];
  for (const part of parts) {
    const token = String(raw).slice(part.from, part.to).trim();
    if (!token) continue;
    const equals = topLevelEquals(token);
    const key = (equals < 0 ? token : token.slice(0, equals)).trim();
    if (!key) return null;
    const value = equals < 0 ? null : token.slice(equals + 1).trim();
    options.push({key, value, raw: token});
  }
  return {
    options,
    order: options.map(option => option.key),
    byKey: Object.fromEntries(options.map(option => [option.key, option.value])),
  };
}

// enumitem[shortlabels] rewrites a bare optional argument such as `(a)`, `a.`
// or `1)` into `label=<counter template>`. The five characters below are the
// only counter shorthands; everything else is literal. A shorthand may appear
// once: enumitem raises "Extra short label ignored" for a repeated one.
const SHORT_LABEL_COUNTERS = {
  '1': {token: '\\arabic*', base: 'decimal'},
  a: {token: '\\alph*', base: 'lower-alpha'},
  A: {token: '\\Alph*', base: 'upper-alpha'},
  i: {token: '\\roman*', base: 'lower-roman'},
  I: {token: '\\Roman*', base: 'upper-roman'},
};

function shortLabelStyle(base, prefix, suffix) {
  const form = affixForm(prefix, suffix);
  if (!form) return null;
  if (form === 'dot') return base + '-dot';
  if (form === 'bare') return base + '-bare';
  return base + '-' + form;
}

export function enumitemShortLabel(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  let template = '', firstFrom = 0, firstLength = 0, counterCount = 0;
  let first = null;
  const used = new Set();
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') {
      // An explicit starred counter (\alph*, \Roman*, ...) is already a valid
      // enumitem label and shortlabels leaves it untouched.
      const direct = /^\\(arabic|alph|Alph|roman|Roman|chinese)\s*\*/.exec(text.slice(index));
      if (direct) {
        if (!counterCount) { firstFrom = template.length; firstLength = direct[0].length; }
        first ??= {token: direct[0], base: BASE_COUNTERS[direct[1]]};
        counterCount++;
        template += direct[0];
        index += direct[0].length - 1;
        continue;
      }
      const command = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(text.slice(index));
      template += command[0];
      index += command[0].length - 1;
      continue;
    }
    const counter = SHORT_LABEL_COUNTERS[character];
    if (!counter) { template += character; continue; }
    if (used.has(character)) return null;
    used.add(character);
    if (!counterCount) { firstFrom = template.length; firstLength = counter.token.length; }
    first ??= counter;
    counterCount++;
    template += counter.token;
  }
  if (!counterCount) return null;
  const prefix = template.slice(0, firstFrom);
  const suffix = template.slice(firstFrom + firstLength);
  const style = counterCount === 1 ? shortLabelStyle(first.base, prefix, suffix) : null;
  return {
    source: text, template,
    style, base: first.base, token: first.token,
    prefix: counterCount === 1 ? prefix : '', suffix: counterCount === 1 ? suffix : '',
    // enumitem's ref defaults to the whole label, so a short label keeps its
    // punctuation; the enumerate package instead refs the last counter only.
    ref: template, refStyle: style,
  };
}

// enumerate.sty parses its optional argument as a template: the characters
// `1 a A i I` outside groups are counters, and all other bytes are printed
// literally. `\theenum` (the ref value) is the last counter seen. Command
// control sequences and braced groups are appended verbatim, never expanded.
const ENUM_TEMPLATE_COUNTERS = {
  '1': {token: '\\arabic*', base: 'decimal'},
  a: {token: '\\alph*', base: 'lower-alpha'},
  A: {token: '\\Alph*', base: 'upper-alpha'},
  i: {token: '\\roman*', base: 'lower-roman'},
  I: {token: '\\Roman*', base: 'upper-roman'},
};

export function parseEnumerateTemplate(value) {
  const text = String(value ?? '');
  if (!text.trim()) return null;
  let template = '', depth = 0, last = null;
  const counters = [];
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') {
      const command = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(text.slice(index));
      template += command[0];
      index += command[0].length - 1;
      continue;
    }
    if (character === '{') { depth++; template += character; continue; }
    if (character === '}') { depth = Math.max(0, depth - 1); template += character; continue; }
    const counter = depth === 0 ? ENUM_TEMPLATE_COUNTERS[character] : null;
    if (!counter) { template += character; continue; }
    template += counter.token;
    counters.push({...counter, from: template.length - counter.token.length});
    last = counter;
  }
  if (!counters.length) return {source: text, template, label: template, ref: null,
    style: null, refStyle: null, counters: 0};
  const first = counters[0];
  const only = counters.length === 1;
  const prefix = only ? template.slice(0, first.from) : '';
  const suffix = only ? template.slice(first.from + first.token.length) : '';
  return {
    source: text, template, label: template,
    ref: last.token, refStyle: last.base + '-bare',
    style: only ? shortLabelStyle(first.base, prefix, suffix) : null,
    counters: counters.length,
  };
}

// paralist's global defaults are ordinary preamble declarations, not package
// options. Keep their literal lengths and label templates so the list layout
// can apply them without ever rewriting the source.
function bracesAfter(source, index, count) {
  const values = [];
  let cursor = index;
  for (let item = 0; item < count; item++) {
    const value = bracedValue(source, skipSpace(source, cursor));
    if (!value) return null;
    values.push(value.value);
    cursor = value.end;
  }
  return values;
}

export function parseParalistDeclarations(source) {
  const lengths = {}, enumLabels = [], itemLabels = [], leftMargins = [];
  for (const token of sourceStructure(String(source ?? ''))) {
    if (!token.topLevel || token.kind !== 'command') continue;
    const after = token.index + token.value.length;
    if (token.value === '\\setlength') {
      const target = bracedValue(source, skipSpace(source, after));
      const value = target && bracedValue(source, skipSpace(source, target.end));
      const name = /^\\(pl(?:topsep|partopsep|itemsep|parsep))$/.exec(target?.value.trim() ?? '')?.[1];
      if (name && value) lengths[name] = value.value.trim();
    } else if (token.value === '\\setdefaultenum') {
      const values = bracesAfter(source, after, 4);
      if (values) enumLabels.splice(0, enumLabels.length, ...values);
    } else if (token.value === '\\setdefaultitem') {
      const values = bracesAfter(source, after, 4);
      if (values) itemLabels.splice(0, itemLabels.length, ...values);
    } else if (token.value === '\\setdefaultleftmargin') {
      const values = bracesAfter(source, after, 6);
      if (values) leftMargins.splice(0, leftMargins.length, ...values);
    }
  }
  return {lengths, enumLabels, itemLabels, leftMargins};
}

// The list packages are resolved from the merged declaration list. Cache it
// per definitions object because every list block asks the same question.
const listConfigurationCache = new WeakMap();
export function listConfiguration(definitions) {
  if (!definitions || typeof definitions !== 'object') {
    return listPackageConfiguration([]);
  }
  if (!listConfigurationCache.has(definitions)) {
    const configuration = listPackageConfiguration(definitions.packages ?? []);
    configuration.paralist = {
      ...configuration.paralist,
      ...parseParalistDeclarations(definitions.preamble ?? ''),
    };
    listConfigurationCache.set(definitions, configuration);
  }
  return listConfigurationCache.get(definitions);
}

function affixForm(prefix, suffix) {
  if (prefix === '(' && suffix === ')') return 'parens';
  if (prefix === '' && suffix === ')') return 'paren';
  if (prefix === '' && suffix === '、') return 'comma';
  if (prefix === '' && suffix === '.') return 'dot';
  if (prefix === '' && suffix === '') return 'bare';
  return null;
}

const BASE_COUNTERS = {
  arabic: 'decimal', alph: 'lower-alpha', Alph: 'upper-alpha',
  roman: 'lower-roman', Roman: 'upper-roman', chinese: 'cjk-heavenly-stem',
};

export function enumitemLabel(value) {
  const template = unbrace(value);
  if (!template) return null;
  const exact = listStyleForLabel(template);
  if (exact) return {template, style: exact, base: exact, token: null, prefix: '', suffix: ''};
  const counter = /\\(arabic|alph|Alph|roman|Roman|chinese)\s*\*/.exec(template);
  if (!counter) return {template, style: null, base: null, token: null, prefix: '', suffix: ''};
  const prefix = template.slice(0, counter.index);
  const suffix = template.slice(counter.index + counter[0].length);
  const base = BASE_COUNTERS[counter[1]];
  const form = affixForm(prefix, suffix);
  const style = form === 'dot'
    ? `${base}-dot`
    : form && form !== 'bare' ? `${base}-${form}` : base;
  return {template, style, base, token: counter[0], prefix, suffix};
}

export function enumitemRef(value) {
  const parsed = enumitemLabel(value);
  return parsed && {...parsed, ref: true};
}

export function parseListCounter(value) {
  const text = unbrace(value);
  if (!text) return {kind: 'auto', source: ''};
  if (/^[+-]?\d+$/.test(text)) return {kind: 'literal', value: Number(text), source: text};
  return {kind: 'expression', source: text};
}

function parseLength(value) {
  const raw = String(value ?? '').trim();
  const primary = raw.startsWith('!');
  const body = primary ? raw.slice(1).trim() : raw;
  return {raw, value: body, primary, auto: body === '*', computed: primary || body === '*', source: raw};
}

function modelFromOptions(options) {
  const values = {}, lengths = {}, unknown = [], order = [];
  let label = null, labelStar = null, ref = null, start = null, resume = null, series = null;
  let font = null, format = null, align = null, before = null, after = null, first = null;
  let widest = null, itemjoin = null, itemjoinStar = null;
  for (const option of options) {
    const key = option.key;
    order.push(key);
    if (key === 'label' || key === 'label*') {
      const parsed = enumitemLabel(option.value);
      if (key === 'label') label = parsed; else labelStar = parsed;
      values[key] = option.value;
    } else if (key === 'ref') {
      ref = enumitemRef(option.value);
      values[key] = option.value;
    } else if (key === 'start') {
      start = parseListCounter(option.value);
      values[key] = option.value;
    } else if (key === 'resume' || key === 'resume*') {
      resume = {star: key === 'resume*', name: unbrace(option.value) || null};
      values[key] = option.value;
    } else if (key === 'series') {
      series = unbrace(option.value) || null;
      values[key] = option.value;
    } else if (key === 'font' || key === 'format') {
      const parsed = unbrace(option.value);
      if (key === 'font') font = parsed; else format = parsed;
      values[key] = option.value;
    } else if (key === 'align') {
      align = unbrace(option.value);
      values[key] = option.value;
    } else if (key === 'before' || key === 'before*') {
      const code = unbrace(option.value);
      before = before == null ? code : key === 'before' ? code : `${before} ${code}`.trim();
      values[key] = option.value;
    } else if (key === 'after' || key === 'after*') {
      const code = unbrace(option.value);
      after = after == null ? code : key === 'after' ? code : `${after} ${code}`.trim();
      values[key] = option.value;
    } else if (key === 'first' || key === 'first*') {
      const code = unbrace(option.value);
      first = first == null ? code : key === 'first' ? code : `${first} ${code}`.trim();
      values[key] = option.value;
    } else if (key === 'widest' || key === 'widest*') {
      widest = {template: unbrace(option.value), star: key === 'widest*'};
      values[key] = option.value;
    } else if (key === 'itemjoin' || key === 'itemjoin*') {
      const code = unbrace(option.value);
      if (key === 'itemjoin') itemjoin = code; else itemjoinStar = code;
      values[key] = option.value;
    } else if (key === 'noitemsep' || key === 'nosep') {
      lengths.itemsep = parseLength('0pt');
      lengths.parsep = parseLength('0pt');
      if (key === 'nosep') {
        lengths.topsep = parseLength('0pt');
        lengths.partopsep = parseLength('0pt');
      }
      values[key] = option.value;
    } else if (LIST_LENGTH_KEYS.has(key)) {
      lengths[key] = parseLength(option.value);
      values[key] = option.value;
    } else {
      unknown.push(key);
      values[key] = option.value;
    }
  }
  const effectiveRef = ref ?? (label ? {...label, ref: true} : null);
  return {
    keys: order, values, label, labelStar, ref: effectiveRef, explicitRef: ref,
    font, format, align, before, after, first, start, resume, series, widest,
    itemjoin, itemjoinStar, lengths, unknown,
  };
}

function mergeLists(groups) {
  const merged = new Map();
  for (const options of groups) {
    for (const option of options) {
      const key = option.key;
      if (key.endsWith('*') && ADDITIVE_KEYS.has(key.slice(0, -1))) {
        const base = key.slice(0, -1);
        const previous = merged.get(base);
        const value = previous?.value == null ? option.value
          : `${previous.value} ${option.value ?? ''}`.trim();
        merged.set(base, {...option, key: base, value});
      } else {
        // The last assignment must also follow any intervening spacing preset.
        merged.delete(key);
        merged.set(key, option);
      }
    }
  }
  return [...merged.values()];
}

export function enumitemModel(options) {
  const list = options ?? [];
  const kernelLengths = list.filter(option => option.kernel)
    .map(option => ({key: option.key, value: option.value,
      operation: option.operation === 'add' ? 'add' : 'set'}));
  const regular = list.filter(option => !option.kernel);
  const model = modelFromOptions(mergeLists([regular]));
  model.kernelLengths = kernelLengths;
  model.lengthSteps = regular
    .filter(option => HORIZONTAL_KEYS.has(option.key))
    .map(option => ({key: option.key, value: option.value}));
  return model;
}

export function parseEnumitemDeclarations(source) {
  const setlists = [], lists = new Map();
  let setlistdepth = null;
  for (const token of staticCommands(String(source ?? ''))) {
    if (!token.topLevel || token.kind !== 'command') continue;
    const name = token.value;
    if (name === '\\setlist' || name === '\\setlist*') {
      const star = source[token.index + name.length] === '*';
      let cursor = skipSpace(source, token.index + name.length + (star ? 1 : 0));
      const names = [], levels = [];
      if (source[cursor] === '[') {
        const end = groupEnd(source, cursor);
        if (end < 0) continue;
        const inner = source.slice(cursor + 1, end - 1);
        const parts = splitTopLevel(inner, ',');
        if (!parts) continue;
        for (const part of parts) {
          const item = unbrace(inner.slice(part.from, part.to).trim());
          if (!item) continue;
          if (/^\d+$/.test(item)) levels.push(Number(item));
          else names.push(item);
        }
        cursor = skipSpace(source, end);
      }
      const body = bracedValue(source, cursor);
      if (!body) continue;
      const parsed = parseEnumitemOptions(body.value);
      if (!parsed) continue;
      setlists.push({
        names, levels: levels.length ? levels : [0], star,
        options: parsed.options, raw: body.value, source: source.slice(token.index, body.end),
      });
    } else if (name === '\\newlist' || name === '\\renewlist') {
      const listName = bracedValue(source, skipSpace(source, token.index + name.length));
      const base = listName && bracedValue(source, skipSpace(source, listName.end));
      const depth = base && bracedValue(source, skipSpace(source, base.end));
      if (!depth) continue;
      const envName = listName.value.trim();
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(envName)) continue;
      lists.set(envName, {
        name: envName, base: base.value.trim(), depth: depth.value.trim(),
        declaration: name.slice(1), source: source.slice(token.index, depth.end),
      });
    } else if (name === '\\setlistdepth') {
      const depth = bracedValue(source, skipSpace(source, token.index + name.length));
      if (depth && /^\d+$/.test(depth.value.trim())) setlistdepth = Number(depth.value.trim());
    }
  }
  return {setlists, lists, setlistdepth};
}

export function enumitemHierarchy(declarations, environment, depth = 1, {numbering=false} = {}) {
  if (!declarations?.setlists?.length) return [];
  const matches = declaration => {
    const nameMatch = declaration.names.length === 0 || declaration.names.includes(environment);
    const levelMatch = declaration.levels.includes(0) || declaration.levels.includes(depth);
    return nameMatch && levelMatch;
  };
  const group = (namesEmpty, levelEmpty) => {
    const selected = declarations.setlists
    .filter(declaration => matches(declaration) &&
      (namesEmpty ? declaration.names.length === 0 : declaration.names.length > 0) &&
      (declaration.levels.includes(0) ? levelEmpty : !levelEmpty))
    // A new non-starred assignment replaces the previous counter defaults
    // for the same name/level. Spacing presets retain their own merge rules.
    const from = numbering ? Math.max(0,selected.findLastIndex(item=>!item.star)) : 0;
    return selected.slice(from).flatMap(declaration => declaration.star
      ? declaration.options.map(option => ADDITIVE_KEYS.has(option.key)
        ? {...option, key: `${option.key}*`} : option)
      : declaration.options);
  };
  return [
    ...group(true, true),
    ...group(true, false),
    ...group(false, true),
    ...group(false, false),
  ];
}
