import { typesetProfile } from './typeset-layout.mjs';
import {groupEnd,staticCommands} from './source-structure.mjs';

const PAGE_TOKEN = '@@lineae-page@@';
const LEFTMARK_TOKEN = '@@lineae-leftmark@@';
const RIGHTMARK_TOKEN = '@@lineae-rightmark@@';
const START = '% lineae:furniture:start';
const END = '% lineae:furniture:end';
const SLOTS = ['left', 'center', 'right'];
const REGIONS = ['header', 'footer'];
const AMS_CLASS = /^(?:amsart|amsbook|amsproc)$/;

const formattingCommands = /\\(?:slshape|upshape|itshape|scshape|bfseries|mdseries|rmfamily|sffamily|ttfamily|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)\b/g;

export function furnitureTextKey(preamble){
  let key='',from=0;
  for(const token of staticCommands(preamble)){
    if(!/^\\(?:fancyhead|fancyfoot|[lcr](?:head|foot))$/.test(token.value))continue;
    const args=/^\s*(?:\[[^\]]*\]\s*)?\{/.exec(preamble.slice(token.end));
    if(!args)continue;
    const start=token.end+args[0].length,end=groupEnd(preamble,start-1);
    if(end<0||!/^(?:[^\\{}%]|\\(?:thepage|leftmark|rightmark)\b)*$/.test(preamble.slice(start,end-1)))continue;
    key+=preamble.slice(from,start);
    from=end-1;
  }
  return key+preamble.slice(from);
}

function pageText(value) {
  return String(value ?? '')
    .replace(/\\thepage\b/g, PAGE_TOKEN)
    .replace(/\\leftmark\b/g, LEFTMARK_TOKEN)
    .replace(/\\rightmark\b/g, RIGHTMARK_TOKEN)
    .replace(/\\(?:textbf|textit|emph|textsl|textsc|textrm|textsf|texttt)\{([^{}]*)\}/g, '$1')
    .replace(formattingCommands, '')
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\ldots\{\}/g, '…')
    .replace(/\\,/g, ' ')
    .replace(/\\([%&_#$])/g, '$1')
    .replace(/\\[A-Za-z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// myheadings shows only explicit \markboth/\markright. Pagination has no
// source-offset-to-page map, so the first pair serves the whole document.
// shortcut: one mark pair per document, extend when offsets reach pagination.
export function explicitMarks(body = '') {
  const text = String(body);
  const both = /\\markboth\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(text);
  if (both) return {left: pageText(both[1]), right: pageText(both[2])};
  const one = /\\markright\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(text);
  return one ? {left: '', right: pageText(one[1])} : null;
}

function emptySlots() {
  return Object.fromEntries(SLOTS.map(slot => [slot, {odd: '', even: ''}]));
}

function emptyState() {
  return {
    style: 'plain',
    headerEnabled: false,
    footerEnabled: false,
    oddEven: false,
    maketitle: false,
    firstPage: '',
    scope: 'document',
    header: emptySlots(),
    footer: emptySlots(),
    rules: {headWidth: '0.4pt', headColor: '#000000', footWidth: '0pt', footColor: '#000000'},
  };
}

function commandSlots(codes) {
  const values = String(codes ?? '').split(',').map(code => code.trim().toUpperCase()).filter(Boolean);
  if (!values.length) return [{slot: 'center', parity: 'both'}];
  const result = [];
  for (const code of values) {
    const slot = code.includes('L') ? 'left' : code.includes('R') ? 'right' : code.includes('C') ? 'center' : null;
    if (!slot) continue;
    result.push({slot, parity: code.includes('E') ? 'even' : code.includes('O') ? 'odd' : 'both'});
  }
  return result;
}

function assignSlot(region, slot, parity, value) {
  if (parity === 'odd' || parity === 'both') region[slot].odd = value;
  if (parity === 'even' || parity === 'both') region[slot].even = value;
}

function namedStyleBlocks(text) {
  const blocks = [];
  const pattern = /\\fancypagestyle\s*\{([^}]*)\}\s*(?:\[[^\]]*\]\s*)?\{/g;
  for (let match; (match = pattern.exec(text));) {
    let depth = 0;
    let index = pattern.lastIndex - 1;
    for (; index < text.length; index++) {
      if (text[index] === '\\') { index++; continue; }
      if (text[index] === '{') depth++;
      else if (text[index] === '}' && --depth === 0) break;
    }
    if (depth !== 0) continue;
    blocks.push({ name: match[1].trim(), start: match.index, end: index + 1, body: text.slice(pattern.lastIndex, index) });
    pattern.lastIndex = index + 1;
  }
  return blocks;
}

function assignCommands(text, state) {
  let footerTouched = false;
  const commandPattern = /\\(fancyhead|fancyfoot|fancyhf|lhead|chead|rhead|lfoot|cfoot|rfoot)\s*(?:\[([^\]]*)\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  for (const match of text.matchAll(commandPattern)) {
    const [, command, codes, raw] = match;
    if (command === 'fancyhf') {
      state.header = emptySlots();
      state.footer = emptySlots();
      footerTouched = true;
      continue;
    }
    const region = command.startsWith('fancyhead') || command.endsWith('head') ? state.header : state.footer;
    if (region === state.footer) footerTouched = true;
    const slots = !codes && /^fancy(?:head|foot)$/.test(command)
      ? SLOTS.map(slot => ({slot, parity: 'both'})) : commandSlots(codes ?? command[0].toUpperCase());
    for (const {slot, parity} of slots) {
      if (parity !== 'both') state.oddEven = true;
      assignSlot(region, slot, parity, pageText(raw));
    }
  }
  return footerTouched;
}

function centeredPage(slots) {
  return slots.center.odd === PAGE_TOKEN && slots.center.even === PAGE_TOKEN &&
    !['left','right'].some(slot => slots[slot].odd || slots[slot].even);
}

function hasContent(slots) {
  return SLOTS.some(slot => slots[slot].odd || slots[slot].even);
}

const managedBlock = /^% lineae:furniture:start\r?\n[\s\S]*?^% lineae:furniture:end(?:\r?\n|$)/m;

export function readPageFurniture(preamble = '', body = '') {
  const state = emptyState();
  // Commands inside a named \fancypagestyle only apply to that style. The
  // editor's own lineaeSection is the document style, so its body is inlined.
  const named = namedStyleBlocks(String(preamble));
  let source = String(preamble);
  for (const block of [...named].reverse()) {
    source = source.slice(0, block.start) + (block.name === 'lineaeSection' ? block.body : '') + source.slice(block.end);
  }
  // \pagestyle is a state command: the last declaration before the document
  // body decides, matching typesetProfile.
  const style = [...source.matchAll(/\\pagestyle\s*\{([^}]+)\}/g)].at(-1)?.[1]?.trim() || typesetProfile(source).pageStyle;
  state.style = style === 'lineaeSection' ? 'fancy' : style;
  // \thispagestyle only affects the current page; only a declaration at the
  // very start of the body describes page one.
  state.firstPage = /^\s*\\thispagestyle\s*\{([^}]+)\}/.exec(String(body))?.[1]?.trim()
    || /\\thispagestyle\s*\{([^}]+)\}/.exec(source)?.[1]?.trim() || '';
  if (state.firstPage) {
    const custom = named.find(block => block.name === state.firstPage);
    if (custom) {
      const probe = emptyState();
      assignCommands(custom.body, probe);
      const filled = REGIONS.some(region => SLOTS.some(slot => probe[region][slot].odd || probe[region][slot].even));
      if (!filled && state.firstPage !== 'plain') state.firstPage = 'empty';
    }
  }
  state.maketitle = /\\maketitle\b/.test(source);
  state.scope = style === 'lineaeSection' || /\\fancypagestyle\s*\{lineaeSection\}/.test(source) ? 'section' : 'document';
  state.rules.headWidth = /\\renewcommand\s*\{?\\headrulewidth\}?\s*\{([^}]*)\}/.exec(source)?.[1]?.trim()
    || /\\headrulewidth\s*=\s*([^;\n]+)/.exec(source)?.[1]?.trim()
    || '0.4pt';
  state.rules.footWidth = /\\renewcommand\s*\{?\\footrulewidth\}?\s*\{([^}]*)\}/.exec(source)?.[1]?.trim()
    || /\\footrulewidth\s*=\s*([^;\n]+)/.exec(source)?.[1]?.trim()
    || '0pt';
  const headHex = /\\headrule[^%\n]*\\color(?:\[HTML\])?\{#?([\da-f]{6})\}/i.exec(source)?.[1];
  const footHex = /\\footrule[^%\n]*\\color(?:\[HTML\])?\{#?([\da-f]{6})\}/i.exec(source)?.[1];
  if (headHex) state.rules.headColor = '#' + headHex.toLowerCase();
  if (footHex) state.rules.footColor = '#' + footHex.toLowerCase();

  if (state.style === 'fancy') {
    if (!assignCommands(source, state)) assignSlot(state.footer, 'center', 'both', PAGE_TOKEN);
    state.headerEnabled = hasContent(state.header) || Number.parseFloat(state.rules.headWidth) > 0;
    state.footerEnabled = hasContent(state.footer) || Number.parseFloat(state.rules.footWidth) > 0;
  } else if (state.style === 'plain') {
    assignSlot(state.footer, 'center', 'both', PAGE_TOKEN);
    state.footerEnabled = true;
  } else if (state.style === 'headings' || state.style === 'myheadings') {
    const {twoside,baseClassName} = typesetProfile(source);
    if (AMS_CLASS.test(baseClassName)) {
      // amsclass \ps@headings centres the mark; the page number stays in the
      // outer margin, where .document-page-number already sits.
      assignSlot(state.header, 'center', 'odd', RIGHTMARK_TOKEN);
      assignSlot(state.header, 'center', 'even', twoside ? LEFTMARK_TOKEN : RIGHTMARK_TOKEN);
    } else {
      assignSlot(state.header, 'right', 'odd', PAGE_TOKEN);
      assignSlot(state.header, twoside ? 'left' : 'right', 'even', PAGE_TOKEN);
    }
    state.headerEnabled = true;
    state.oddEven = twoside;
    state.rules.headWidth = '0pt';
  }
  const serialized = /^% lineae:furniture:state (.+)$/m.exec(String(preamble).match(managedBlock)?.[0] ?? '')?.[1];
  if (serialized) {
    try {
      const {enabled, drafts} = JSON.parse(serialized);
      for (const [region, prefix] of [['header','head'],['footer','foot']]) {
        if (typeof enabled?.[region] === 'boolean') state[region+'Enabled'] = enabled[region];
        const draft = drafts?.[region];
        if (!draft) continue;
        for (const slot of SLOTS) for (const parity of ['odd','even']) {
          const value = draft.slots?.[slot]?.[parity];
          if (typeof value === 'string') state[region][slot][parity] = value;
        }
        if (typeof draft.width === 'string') state.rules[prefix+'Width'] = draft.width;
        if (typeof draft.color === 'string') state.rules[prefix+'Color'] = draft.color;
      }
    } catch { /* An edited metadata comment does not change LaTeX's page style. */ }
  }
  return state;
}

function ruleCommand(region, width, color) {
  const widthName = region + 'rulewidth';
  const lines = ['\\renewcommand{\\' + widthName + '}{' + width + '}'];
  if (width === '0pt') return lines;
  const custom = region + 'rule';
  const colour = /^#[\da-f]{6}$/i.test(color) && color.toLowerCase() !== '#000000'
    ? '\\color[HTML]{' + color.slice(1).toUpperCase() + '}'
    : '';
  lines.push('\\renewcommand{\\' + custom + '}{\\hbox to\\headwidth{' + colour + '\\leaders\\hrule height \\' + widthName + '\\hfill}}');
  return lines;
}

function latexField(value) {
  return String(value ?? '')
    .replaceAll(PAGE_TOKEN, '\\thepage')
    .replaceAll(LEFTMARK_TOKEN, '\\leftmark')
    .replaceAll(RIGHTMARK_TOKEN, '\\rightmark');
}

function slotCommands(state, defaultFooter, resetFooter, untouched) {
  const lines = [];
  for (const region of REGIONS) {
    if (untouched(region)) continue;
    const name = region === 'header' ? 'head' : 'foot';
    if (region === 'footer' && defaultFooter) {
      if (resetFooter) lines.push('\\fancyfoot{}', '\\fancyfoot[C]{\\thepage}');
      continue;
    }
    lines.push('\\fancy' + name + '{}');
    if (!state[region+'Enabled']) continue;
    for (const slot of SLOTS) {
      const pair = state[region][slot];
      const code = slot[0].toUpperCase();
      if (!state.oddEven) {
        if (pair.odd || pair.even) lines.push('\\fancy' + name + '[' + code + ']{' + latexField(pair.odd || pair.even) + '}');
        continue;
      }
      if (pair.odd) lines.push('\\fancy' + name + '[' + code + 'O]{' + latexField(pair.odd) + '}');
      if (pair.even) lines.push('\\fancy' + name + '[' + code + 'E]{' + latexField(pair.even) + '}');
    }
  }
  return lines;
}

function ensureTwoside(preamble, enabled) {
  if (!enabled) return preamble;
  return preamble.replace(/\\documentclass(?:\[([^\]]*)\])?\{([^{}]+)\}/, (match, rawOptions, className) => {
    const options = String(rawOptions ?? '').split(',').map(option => option.trim()).filter(Boolean);
    if (!options.includes('twoside')) options.push('twoside');
    return '\\documentclass' + (options.length ? '[' + options.join(', ') + ']' : '') + '{' + className + '}';
  });
}

function managedCommands(state, defaultFooter, resetFooter, untouched) {
  const commands = [
    ...slotCommands(state, defaultFooter, resetFooter, untouched),
    ...(!untouched('header') ? ruleCommand('head', state.headerEnabled ? state.rules.headWidth : '0pt', state.rules.headColor) : []),
    ...(!untouched('footer') ? ruleCommand('foot', state.footerEnabled ? state.rules.footWidth : '0pt', state.rules.footColor) : []),
  ];
  if (state.scope === 'section') {
    return ['\\fancypagestyle{lineaeSection}{%', ...commands.map(line => '  ' + line), '}', '\\pagestyle{lineaeSection}'];
  }
  return ['\\pagestyle{fancy}', ...commands];
}

function hasPackage(preamble, packageName) {
  return new RegExp('\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b' + packageName + '\\b[^}]*\\}').test(preamble);
}

export function writePageFurniture(preamble = '', state = {}) {
  const current = state;
  const normalized = {
    ...emptyState(),
    ...current,
    header: {...current.header},
    footer: {...current.footer},
    rules: {...emptyState().rules, ...current.rules},
  };
  for (const region of REGIONS) {
    for (const slot of SLOTS) normalized[region][slot] = {...emptySlots()[slot], ...(normalized[region][slot] ?? {})};
  }
  let text = String(preamble ?? '').replace(managedBlock, '');
  const base = readPageFurniture(text);
  const {headerEnabled, footerEnabled} = normalized;
  const defaultFooter = footerEnabled && centeredPage(normalized.footer) && normalized.rules.footWidth === '0pt';
  const style = !headerEnabled && defaultFooter ? 'plain' : !headerEnabled && !footerEnabled ? 'empty' : 'fancy';
  const lines = [];
  if (style === 'fancy') {
    text = ensureTwoside(text, normalized.oddEven);
    if (!hasPackage(text, 'fancyhdr')) lines.push('\\usepackage{fancyhdr}');
    if (((headerEnabled && normalized.rules.headColor !== '#000000') ||
      (footerEnabled && normalized.rules.footColor !== '#000000')) && !hasPackage(text, 'xcolor')) {
      lines.push('\\usepackage{xcolor}');
    }
    let authored = text;
    for (const block of namedStyleBlocks(text).reverse()) authored = authored.slice(0,block.start) + authored.slice(block.end);
    const existing = emptyState();
    const resetFooter = defaultFooter && assignCommands(authored, existing) && !centeredPage(existing.footer);
    const untouched = region => {
      const prefix = region === 'header' ? 'head' : 'foot';
      return normalized.scope === 'document' && base.style === 'fancy' && base.oddEven === normalized.oddEven &&
        base[region+'Enabled'] === normalized[region+'Enabled'] && JSON.stringify(base[region]) === JSON.stringify(normalized[region]) &&
        base.rules[prefix+'Width'] === normalized.rules[prefix+'Width'] && base.rules[prefix+'Color'] === normalized.rules[prefix+'Color'];
    };
    lines.push(...managedCommands(normalized, defaultFooter, resetFooter, untouched));
  } else if (style !== base.style) {
    lines.push('\\pagestyle{' + style + '}');
  }
  const drafts = {};
  const defaults = emptyState().rules;
  for (const [region, prefix] of [['header','head'],['footer','foot']]) {
    if (normalized[region+'Enabled']) continue;
    const width = normalized.rules[prefix+'Width'], color = normalized.rules[prefix+'Color'];
    if ((hasContent(normalized[region]) && !(region === 'footer' && centeredPage(normalized.footer))) ||
      width !== defaults[prefix+'Width'] || color !== defaults[prefix+'Color']) {
      drafts[region] = {slots: normalized[region], width, color};
    }
  }
  if (style === 'fancy' || Object.keys(drafts).length) {
    lines.push('% lineae:furniture:state ' + JSON.stringify({enabled: {header: headerEnabled, footer: footerEnabled}, drafts}));
  }
  if (!lines.length) return text;
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const block = [START, ...lines, END, ''].join(eol);
  const begin = text.search(/\\begin\{document\}/);
  const before = begin < 0 ? text : text.slice(0, begin);
  return before + (before && !before.endsWith('\n') ? eol : '') + block + (begin < 0 ? '' : text.slice(begin));
}

export function pageFurnitureText(value, pageNumber, marks = {}) {
  return String(value ?? '')
    .replaceAll(PAGE_TOKEN, String(pageNumber))
    .replaceAll(LEFTMARK_TOKEN, marks.left ?? '')
    .replaceAll(RIGHTMARK_TOKEN, marks.right ?? '');
}

export function furnitureSlots(furniture, region, pageNumber) {
  const parity = pageNumber % 2 === 1 ? 'odd' : 'even';
  const slots = furniture?.[region+'Enabled'] ? furniture[region] : emptySlots();
  return Object.fromEntries(SLOTS.map(slot => [slot, slots[slot]?.[parity] ?? '']));
}

export { START as FURNITURE_START, END as FURNITURE_END, PAGE_TOKEN as PAGE_FIELD, LEFTMARK_TOKEN as LEFTMARK_FIELD, RIGHTMARK_TOKEN as RIGHTMARK_FIELD };
