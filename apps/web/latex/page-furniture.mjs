import { namedFontSizes,typesetProfile } from './typeset-layout.mjs';
import {packageDeclarations,readOptionList} from './packages.mjs';
import {classMatch,optionSpans,withClassOptions} from './columns.mjs';
import {eolAt} from './eol.mjs';
import {groupEnd,staticCommands,documentOpening,skipTrivia} from './source-structure.mjs';
import {decodeDateTimeToken,expandDateTimeMacros,normalizeClock,readDateTimeProfile,tokenizeDateTimeMacros} from './date-time.mjs';

const PAGE_TOKEN = '@@lineae-page@@';
const LASTPAGE_TOKEN = '@@lineae-lastpage@@';
const LEFTMARK_TOKEN = '@@lineae-leftmark@@';
const RIGHTMARK_TOKEN = '@@lineae-rightmark@@';
const HEADMARK_TOKEN = '@@lineae-headmark@@';
const START = '% lineae:furniture:start';
const END = '% lineae:furniture:end';
const SLOTS = ['left', 'center', 'right'];
const REGIONS = ['header', 'footer'];
const AMS_CLASS = /^(?:amsart|amsbook|amsproc)$/;
const titleMark = /\\(?:(chapter|section|subsection)title|the(chapter|section|subsection))\b/g;

const formattingCommands = /\\(?:slshape|upshape|itshape|scshape|bfseries|mdseries|rmfamily|sffamily|ttfamily|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)\b/g;

export function furnitureTextKey(preamble){
  let key='',from=0;
  for(const token of staticCommands(preamble)){
    if(!/^\\(?:fancyhead|fancyfoot|[lcr](?:head|foot))$/.test(token.value))continue;
    const args=/^\s*(?:\[[^\]]*\]\s*)?\{/.exec(preamble.slice(token.end));
    if(!args)continue;
    const start=token.end+args[0].length,end=groupEnd(preamble,start-1);
    if(end<0||!/^(?:[^\\{}%]|\\(?:thepage|leftmark|rightmark|pageref\{LastPage\})\b)*$/.test(preamble.slice(start,end-1)))continue;
    key+=preamble.slice(from,start);
    from=end-1;
  }
  return key+preamble.slice(from);
}

function pageText(value) {
  let text = String(value ?? '')
    .replace(/\\[\s\S]|%[^\r\n]*(?:\r\n?|\n)?[ \t]*/g, token => token[0] === '%' ? '' : token)
    .replace(/\\pageref\s*\{\s*LastPage\s*\}/g, LASTPAGE_TOKEN)
    .replace(/\\thepage\b/g, PAGE_TOKEN)
    .replace(/\\pagemark\b/g, PAGE_TOKEN)
    .replace(/\\leftmark\b/g, LEFTMARK_TOKEN)
    .replace(/\\rightmark\b/g, RIGHTMARK_TOKEN)
    .replace(/\\headmark\b/g, HEADMARK_TOKEN)
    .replace(/\\(?:textbf|textit|emph|textsl|textsc|textrm|textsf|texttt)\{([^{}]*)\}/g, '$1')
    .replace(formattingCommands, '')
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\ldots\{\}/g, '…')
    .replace(/\\,/g, ' ')
    .replace(/\\ /g, ' ')
    .replace(/\\([%&_#$])/g, '$1');
  // Date/time commands stay as reversible tokens so a later furniture write
  // restores the command instead of freezing today's sampled text.
  text = tokenizeDateTimeMacros(text);
  return text.replace(/\\[A-Za-z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// myheadings shows only explicit \markboth/\markright. Pagination has no
// source-offset-to-page map, so the first pair serves the whole document.
// shortcut: one mark pair per document, extend when offsets reach pagination.
export function explicitMarks(body = '') {
  const text = String(body);
  for (const token of staticCommands(text)) {
    if (!/^\\mark(?:both|right)$/.test(token.value)) continue;
    const first=skipTrivia(text,token.end);
    const end=text[first]==='{'?groupEnd(text,first):-1;
    if(end<0)continue;
    const mark=pageText(text.slice(first+1,end-1));
    if(token.value==='\\markright')return {left:'',right:mark};
    const second=skipTrivia(text,end);
    const close=text[second]==='{'?groupEnd(text,second):-1;
    if(close>=0)return {left:mark,right:pageText(text.slice(second+1,close-1))};
  }
  return null;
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
    namedStyles: {},
    emptyPage: false,
    rules: {headWidth: '0.4pt', headColor: '#000000', footWidth: '0pt', footColor: '#000000'},
  };
}

function* commandSlots(command, codes) {
  // A missing selector dimension means all values, e.g. [E] on all even slots.
  const regions = command === 'fancyhf' ? REGIONS : [command.endsWith('head') ? 'header' : 'footer'];
  for (const code of String(codes ?? '').toUpperCase().split(',')) {
    if (!/^[\sLCRHEOF]*$/.test(code)) continue;
    const parity = code.includes('E') === code.includes('O') ? 'both' : code.includes('E') ? 'even' : 'odd';
    for (const region of regions) {
      if (/[HF]/.test(code) && !code.includes(region[0].toUpperCase())) continue;
      for (const slot of SLOTS) {
        if (/[LCR]/.test(code) && !code.includes(slot[0].toUpperCase())) continue;
        yield {region, slot, parity};
      }
    }
  }
}

function assignSlot(region, slot, parity, value) {
  if (parity === 'odd' || parity === 'both') region[slot].odd = value;
  if (parity === 'even' || parity === 'both') region[slot].even = value;
}

function namedStyleBlocks(text) {
  const blocks = [];
  for (const token of staticCommands(text)) {
    if (token.value !== '\\fancypagestyle') continue;
    const start = skipTrivia(text, token.end);
    const end = text[start] === '{' ? groupEnd(text, start) : -1;
    if (end < 0) continue;
    let at = skipTrivia(text, end);
    if (text[at] === '[') {
      const optionEnd = groupEnd(text, at);
      if (optionEnd < 0) continue;
      at = skipTrivia(text, optionEnd);
    }
    const close = text[at] === '{' ? groupEnd(text, at) : -1;
    if (close < 0) continue;
    blocks.push({name:text.slice(start+1,end-1).trim(),start:token.index,end:close,body:text.slice(at+1,close-1)});
  }
  return blocks;
}

function assignCommands(text, state) {
  let footerTouched = false;
  for (const token of staticCommands(text)) {
    if (!/^\\(?:fancy(?:head|foot|hf)|[lcr](?:head|foot))$/.test(token.value)) continue;
    const command=token.value.slice(1);
    let at=skipTrivia(text,token.end),codes;
    if(text[at]==='['){
      const end=groupEnd(text,at);
      if(end<0)continue;
      codes=text.slice(at+1,end-1);
      at=skipTrivia(text,end);
    }
    const end=text[at]==='{'?groupEnd(text,at):-1;
    if(end<0)continue;
    const raw=text.slice(at+1,end-1);
    const short = !command.startsWith('fancy');
    for (const {region,slot,parity} of commandSlots(command, short ? command[0] : codes)) {
      if (region === 'footer') footerTouched = true;
      if (short && codes !== undefined) {
        state[region][slot] = {odd:pageText(raw),even:pageText(codes)};
        state.oddEven = true;
      } else {
        if (parity !== 'both') state.oddEven = true;
        assignSlot(state[region], slot, parity, pageText(raw));
      }
    }
  }
  return footerTouched;
}

function titlepsStyle(source,name,profile){
  if(!profile.titleStyles?.pagestyles||profile.titleStyles.diagnostics.some(value=>value.includes('conflicts with')))return null;
  const options=packageDeclarations(source).filter(record=>!record.opaque&&['titleps','titlesec'].includes(record.name))
    .flatMap(record=>readOptionList(record.optionsRaw??'').map(option=>option.semantic));
  let style=null;
  for(const token of staticCommands(source)){
    if(!/^\\(?:newpagestyle|renewpagestyle)$/.test(token.value))continue;
    const args=/^\s*\{([^{}]+)\}\s*(?:\[([^\]]*)\]\s*)?\{/.exec(source.slice(token.end));
    if(args?.[1].trim()!==name)continue;
    const start=token.end+args[0].length-1,end=groupEnd(source,start);
    if(end<0)continue;
    style=emptyState();
    style.style='titleps';
    style.oddEven=profile.twoside;
    style.titlepsMarks=options.findLast(value=>/^(top|bot|outer|inner)marks$/.test(value))??'innermarks';
    const font=args[2]??'';
    if(font){
      const name=/\\(small|footnotesize|scriptsize|normalsize|large|Large|LARGE)\b/.exec(font)?.[1];
      const metric=name==='normalsize'?'normal':name;
      const sizes=metric?namedFontSizes(source):null;
      style.titlepsFont={size:sizes?.[metric],baseline:sizes?.baselines[metric],
        sans:/\\sffamily\b/.test(font),oblique:/\\(?:itshape|slshape)\b/.test(font),bold:/\\bfseries\b/.test(font)};
    }
    style.rules.headWidth='0pt';
    const body=source.slice(start+1,end-1);
    style.titlepsLevels=profile.headingParameters?.chapter?['chapter','section']:['section','subsection'];
    for(const command of staticCommands(body)){
      if(command.value==='\\settitlemarks'){
        const marks=/^\s*\{([a-z,\s]+)\}/.exec(body.slice(command.end))?.[1].split(',').map(value=>value.trim());
        if(marks?.every(level=>['chapter','section','subsection'].includes(level)))style.titlepsLevels=marks;
      }
      const region={sethead:'header',setfoot:'footer'}[command.value.slice(1)];
      if(!region)continue;
      const slots=/^(\*)?\s*(?:\[([^\]]*)\]\s*\[([^\]]*)\]\s*\[([^\]]*)\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(body.slice(command.end));
      if(!slots)continue;
      const odd=slots.slice(5),even=slots[2]!==undefined?slots.slice(2,5):slots[1]?[...odd].reverse():odd;
      const field=value=>pageText(value.replace(/\\usepage\b/g,'\\thepage')
        .replace(titleMark,(_,title,number)=>'@@lineae-titleps-'+(title??number)+(number?'-number':'')+'@@'));
      SLOTS.forEach((slot,index)=>{style[region][slot]={odd:field(odd[index]),even:field(even[index])};});
    }
    if(/\\headrule\b/.test(body))style.rules.headWidth='0.4pt';
    if(/\\footrule\b/.test(body))style.rules.footWidth='0.4pt';
    style.headerEnabled=hasContent(style.header)||style.rules.headWidth!=='0pt';
    style.footerEnabled=hasContent(style.footer)||style.rules.footWidth!=='0pt';
  }
  return style;
}

function centeredPage(slots) {
  return slots.center.odd === PAGE_TOKEN && slots.center.even === PAGE_TOKEN &&
    !['left','right'].some(slot => slots[slot].odd || slots[slot].even);
}

function hasContent(slots) {
  return SLOTS.some(slot => slots[slot].odd || slots[slot].even);
}

// scrheadings and KOMA's native headings share one layer layout: the running
// mark sits in the outer head and the page number in the outer foot on
// two-sided pages; one-sided pages centre both. pagestyleset=standard instead
// prints the page number in the outer head (scrlayer-scrpage on stock classes).
function layerFurniture(state, profile, native) {
  const twoside = Boolean(profile.twoside);
  const komaSet = native || (profile.scrlayer ? profile.scrlayer.pagestyleset === 'KOMA-Script'
    : /^scr(?:artcl|reprt|book|guide)$/i.test(profile.baseClassName));
  state.oddEven = twoside;
  state.rules.headWidth = '0pt';
  state.rules.footWidth = '0pt';
  if (komaSet) {
    if (twoside) {
      assignSlot(state.header, 'left', 'even', HEADMARK_TOKEN);
      assignSlot(state.header, 'right', 'odd', HEADMARK_TOKEN);
      assignSlot(state.footer, 'left', 'even', PAGE_TOKEN);
      assignSlot(state.footer, 'right', 'odd', PAGE_TOKEN);
    } else {
      assignSlot(state.header, 'center', 'both', HEADMARK_TOKEN);
      assignSlot(state.footer, 'center', 'both', PAGE_TOKEN);
    }
  } else if (twoside) {
    assignSlot(state.header, 'left', 'odd', HEADMARK_TOKEN);
    assignSlot(state.header, 'right', 'even', HEADMARK_TOKEN);
    assignSlot(state.header, 'right', 'odd', PAGE_TOKEN);
    assignSlot(state.header, 'left', 'even', PAGE_TOKEN);
  } else {
    assignSlot(state.header, 'left', 'both', HEADMARK_TOKEN);
    assignSlot(state.header, 'right', 'both', PAGE_TOKEN);
  }
  state.headerEnabled = true;
  state.footerEnabled = hasContent(state.footer);
  // autooneside only special-cases one-sided \headmark selection; the native
  // headings style always shows the higher-level mark there.
  state.scrMarks = {
    autooneside: native ? true : profile.scrlayer?.autooneside ?? true,
    levels: profile.headingParameters?.chapter ? ['chapter', 'section'] : ['section', 'subsection'],
    // pagestyleset=standard runs marks through \MakeUppercase; KOMA-Script
    // keeps the authored case (measured on scrbook and article, 3.49.2).
    upper: !komaSet,
  };
  // scrlayer-scrpage keeps a paired plain style that chapter pages select.
  // The KOMA set installs the outer page number there through optional-
  // argument commands; the standard set leaves it empty (3.49.2 source and
  // measured scrbook pages: chapter openings print the outer number).
  state.plainSlots = {header: emptySlots(), footer: emptySlots()};
  if (komaSet) {
    if (twoside) {
      assignSlot(state.plainSlots.footer, 'left', 'even', PAGE_TOKEN);
      assignSlot(state.plainSlots.footer, 'right', 'odd', PAGE_TOKEN);
    } else {
      assignSlot(state.plainSlots.footer, 'center', 'both', PAGE_TOKEN);
    }
  }
}

const SCRLAYER_SIDES = {
  c: [['center', 'odd'], ['center', 'even']],
  i: [['left', 'odd'], ['right', 'even']],
  o: [['right', 'odd'], ['left', 'even']],
  le: [['left', 'even']], lo: [['left', 'odd']],
  re: [['right', 'even']], ro: [['right', 'odd']],
};

// scrlayer-scrpage's o/i/c and le/lo/re/ro declarations replace one layer
// each; an unstarred command with one argument fills both parities. Starred
// or optional-even forms also rewrite the paired plain style, which is why
// \clearpairofpagestyles (implemented with []{} forms) clears both.
function scrlayerCommands(text, state) {
  const pattern = /\\(clearpairofpagestyles|lehead|lohead|rehead|rohead|chead|ihead|ohead|lefoot|lofoot|refoot|rofoot|cfoot|ifoot|ofoot)\b/g;
  for (const match of String(text).matchAll(pattern)) {
    const name = match[1];
    if (name === 'clearpairofpagestyles') {
      state.header = emptySlots();
      state.footer = emptySlots();
      if (state.plainSlots) {
        state.plainSlots.header = emptySlots();
        state.plainSlots.footer = emptySlots();
      }
      continue;
    }
    const args = /^\s*(\*)?\s*(?:\[([^\]]*)\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(text.slice(match.index + match[0].length));
    if (!args) continue;
    const footer = name.endsWith('foot');
    const region = footer ? state.footer : state.header;
    const plain = footer ? state.plainSlots?.footer : state.plainSlots?.header;
    const paired = Boolean(args[1]) || args[2] !== undefined;
    const odd = pageText(args[3] ?? '');
    const even = args[1] || args[2] === undefined ? odd : pageText(args[2]);
    for (const [slot, parity] of SCRLAYER_SIDES[name.slice(0, -4)]) {
      assignSlot(region, slot, parity, parity === 'odd' ? odd : even);
      if (paired && plain) assignSlot(plain, slot, parity, parity === 'odd' ? odd : even);
    }
  }
  state.headerEnabled = hasContent(state.header);
  state.footerEnabled = hasContent(state.footer);
}

const managedBlock = /^% lineae:furniture:start(?:\r\n|\r|\n)[\s\S]*?^% lineae:furniture:end(?:\r\n|\r|\n|$)/m;

function readRuleWidths(source,rules) {
  for(const token of staticCommands(source)){
    if(token.value==='\\renewcommand'){
      const match=/^\\renewcommand\s*\{?\\(head|foot)rulewidth\}?\s*\{([^}]*)\}/.exec(source.slice(token.index,token.end));
      if(match)rules[match[1]+'Width']=match[2].trim();
    }else if(/^\\(?:head|foot)rulewidth$/.test(token.value)){
      const width=/^\s*=\s*([^;\r\n%]+)/.exec(source.slice(token.end));
      if(width)rules[token.value.slice(1,5)+'Width']=width[1].trim();
    }
  }
}

export function readPageFurniture(preamble = '', body = '', engine) {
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
  const profile = typesetProfile(source,undefined,engine);
  const style = profile.pageStyle;
  const custom=(engine==='xelatex'||engine==='lualatex')&&titlepsStyle(source,style,profile);
  if(custom)Object.assign(state,custom);
  else state.style = style === 'lineaeSection' ? 'fancy' : style;
  state.emptyPage = hasPackage(source,'emptypage');
  // Named styles run at shipout, after all global preamble assignments.
  readRuleWidths(source,state.rules);
  for(const block of named){
    if(block.name==='lineaeSection')continue;
    const namedState=emptyState();
    namedState.style='fancy';
    namedState.oddEven=Boolean(profile.twoside);
    readFancy(namedState);
    assignCommands(block.body,namedState);
    namedState.rules={...state.rules};
    readRuleWidths(block.body,namedState.rules);
    namedState.headerEnabled=hasContent(namedState.header)||namedState.rules.headWidth!=='0pt';
    namedState.footerEnabled=hasContent(namedState.footer)||namedState.rules.footWidth!=='0pt';
    state.namedStyles[block.name]=namedState;
  }
  // \thispagestyle only affects the current page; only a declaration at the
  // very start of the body describes page one.
  state.firstPage = /^\\thispagestyle\s*\{([^}]+)\}/.exec(String(body).slice(skipTrivia(String(body),0)))?.[1]?.trim()
    || '';
  if (!state.firstPage) {
    for (const token of staticCommands(source)) {
      if (token.value === '\\thispagestyle') {
        state.firstPage = /^\{([^}]+)\}/.exec(source.slice(skipTrivia(source,token.end)))?.[1]?.trim() || '';
      }
    }
  }
  if (state.firstPage) {
    const custom = state.namedStyles[state.firstPage];
    if (custom && !custom.headerEnabled && !custom.footerEnabled && state.firstPage !== 'plain') state.firstPage = 'empty';
  }
  state.maketitle = /\\maketitle\b/.test(source);
  state.scope = style === 'lineaeSection' || /\\fancypagestyle\s*\{lineaeSection\}/.test(source) ? 'section' : 'document';
  const headHex = /\\headrule[^%\n]*\\color(?:\[HTML\])?\{#?([\da-f]{6})\}/i.exec(source)?.[1];
  const footHex = /\\footrule[^%\n]*\\color(?:\[HTML\])?\{#?([\da-f]{6})\}/i.exec(source)?.[1];
  if (headHex) state.rules.headColor = '#' + headHex.toLowerCase();
  if (footHex) state.rules.footColor = '#' + footHex.toLowerCase();

  function readFancy(target) {
    assignSlot(target.footer, 'center', 'both', PAGE_TOKEN);
    assignCommands(source, target);
    target.headerEnabled = hasContent(target.header) || Number.parseFloat(target.rules.headWidth) > 0;
    target.footerEnabled = hasContent(target.footer) || Number.parseFloat(target.rules.footWidth) > 0;
  }
  // A single page may request fancy even when another style runs elsewhere.
  if (state.style !== 'fancy' && !state.namedStyles.fancy && hasPackage(source,'fancyhdr')) {
    const fancy = {...emptyState(), style:'fancy', rules:{...state.rules}};
    readFancy(fancy);
    state.namedStyles.fancy = fancy;
  }
  const active = Object.hasOwn(state.namedStyles,style) && state.namedStyles[style];
  if (active) {
    for (const key of ['style','oddEven','header','footer','headerEnabled','footerEnabled','rules']) state[key] = active[key];
  } else if (state.style === 'fancy') {
    readFancy(state);
  } else if (state.style === 'plain') {
    assignSlot(state.footer, 'center', 'both', PAGE_TOKEN);
    state.footerEnabled = true;
  } else if (state.style === 'headings' || state.style === 'myheadings') {
    const {twoside,baseClassName} = typesetProfile(source);
    if (/^scr(?:artcl|reprt|book|guide)$/i.test(baseClassName)) {
      // KOMA's native headings put the running mark in the head and the page
      // number in the foot, not the stock page-number-in-head layout.
      layerFurniture(state, profile, true);
      // myheadings resets the class mark commands: heads show only manual
      // \markboth content, never the automatic chapter/section marks.
      if (state.style === 'myheadings') state.scrMarks.levels = [];
    } else {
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
  } else if (state.style === 'scrheadings') {
    layerFurniture(state, profile, false);
    scrlayerCommands(source, state);
    // Without automark only scrbook keeps mark updates: its native default
    // headings style installs them at class load. Stock classes and the
    // plain-starting scrartcl/scrreprt install none (measured N1/N2/N3).
    // shortcut: a preamble \automark command is not detected, upgrade when the
    // corpus uses marks outside the package options.
    if (!profile.scrlayer?.automark && !/^scrbook$/i.test(profile.baseClassName))
      delete state.scrMarks;
  }
  state.dateTime = readDateTimeProfile(String(preamble));
  state.clock = normalizeClock();
  const serialized = /^% lineae:furniture:state (.+)$/m.exec(String(preamble).match(managedBlock)?.[0] ?? '')?.[1];
  if (serialized) {
    try {
      const {enabled, drafts, scope, oddEven} = JSON.parse(serialized);
      if (state.style === 'plain' || state.style === 'empty') {
        if (scope === 'section') state.scope = 'section';
        if (oddEven === true) state.oddEven = true;
      }
      for (const [region, prefix] of [['header','head'],['footer','foot']]) {
        if (typeof enabled?.[region] === 'boolean') state[region+'Enabled'] = enabled[region];
        const draft = drafts?.[region];
        if (!draft) continue;
        for (const slot of SLOTS) for (const parity of ['odd','even']) {
          const value = draft.slots?.[slot]?.[parity];
          if (typeof value === 'string') state[region][slot][parity] = value;
        }
        if (!state[region+'Enabled'] && (state.style === 'plain' || state.style === 'empty') &&
          SLOTS.some(slot => state[region][slot].odd !== state[region][slot].even)) state.oddEven = true;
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
    .replace(/@@lineae-date:[^@]*@@|\\[\s\S]|\$(?:\\.|[^$\\])*\$|[%&#_$]/g,
      token=>token.length===1?'\\'+token:token)
    .replaceAll(PAGE_TOKEN, '\\thepage')
    .replaceAll(LASTPAGE_TOKEN, '\\pageref{LastPage}')
    .replaceAll(LEFTMARK_TOKEN, '\\leftmark')
    .replaceAll(RIGHTMARK_TOKEN, '\\rightmark')
    .replaceAll(HEADMARK_TOKEN, '\\headmark')
    .replace(/@@lineae-date:[^@]*@@/g, token => decodeDateTimeToken(token) ?? token);
}

function titlepsField(value){
  return latexField(String(value??'').replaceAll(PAGE_TOKEN,'\\usepage')
    .replace(/@@lineae-titleps-(chapter|section|subsection)(-number)?@@/g,
      (_,level,number)=>'\\'+(number?'the'+level:level+'title')));
}

function titlepsCommand(region,state){
  const slots=state[region];
  const field=value=>titlepsField(value);
  const odd=SLOTS.map(slot=>'{'+field(slots[slot].odd)+'}').join('');
  const name=region==='header'?'head':'foot';
  if(!state.oddEven)return '\\set'+name+' '+odd;
  return '\\set'+name+'['+SLOTS.map(slot=>field(slots[slot].even)).join('][')+']'+odd;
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
  const match=classMatch(preamble);
  if(!match)return preamble;
  let raw=match.options??'';
  const spans=optionSpans(raw);
  for(const {from,to,text} of spans.reverse()){
    if(text==='oneside')raw=raw.slice(0,from)+'twoside'+raw.slice(to);
  }
  if(!spans.some(s=>s.text==='twoside'||s.text==='oneside'))raw+=(raw.trim()?', ':'')+'twoside';
  return withClassOptions(preamble,match,raw);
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
  if(packageName==='fancyhdr'&&hasPackage(preamble,'fancyheadings'))return true;
  return packageDeclarations(preamble).some(record=>record.name===packageName&&!record.opaque);
}

function insertFurniture(text,lines){
  const begin=documentOpening(text);
  // Keep indentation with the original opening line.
  const line=begin<0?text.length:Math.max(text.lastIndexOf('\r',begin-1),text.lastIndexOf('\n',begin-1))+1;
  const at=begin<0?text.length:/^[ \t]*$/.test(text.slice(line,begin))?line:begin;
  const eol=eolAt(text,at);
  const block=[START,...lines,END,''].join(eol);
  return text.slice(0,at)+(at&&!/[\r\n]/.test(text[at-1])?eol:'')+block+text.slice(at);
}

export function writePageFurniture(preamble = '', state = {}, engine) {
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
  if((engine==='xelatex'||engine==='lualatex')&&normalized.style==='titleps'&&(hasPackage(text,'titleps')||hasPackage(text,'titlesec'))){
    text=ensureTwoside(text,normalized.oddEven);
    const body=[];
    if(headerEnabled){
      body.push(titlepsCommand('header',normalized));
      if(normalized.rules.headWidth!=='0pt')body.push('\\headrule');
    }
    if(footerEnabled){
      body.push(titlepsCommand('footer',normalized));
      if(normalized.rules.footWidth!=='0pt')body.push('\\footrule');
    }
    // A document may already own the name (including earlier, unmarked
    // editor output). Never delete that definition or declare it twice.
    let name='lineaeTitleps';
    for(let n=1;text.includes('{'+name+'}');n++)name='lineaeTitleps'+n;
    return insertFurniture(text,body.length
      ? ['\\newpagestyle{'+name+'}{',...body.map(line=>'  '+line),'}','\\pagestyle{'+name+'}']
      : ['\\pagestyle{empty}']);
  }
  const lines = [];
  if (style === 'fancy') {
    const supplied=engine==='xelatex'?new Set(packageDeclarations(text).filter(record=>!record.opaque).map(record=>record.name)):null;
    const loaded=name=>supplied?supplied.has(name)||(name==='fancyhdr'&&supplied.has('fancyheadings')):hasPackage(text,name);
    text = ensureTwoside(text, normalized.oddEven);
    if (!loaded('fancyhdr')) lines.push('\\usepackage{fancyhdr}');
    if (((headerEnabled && normalized.rules.headColor !== '#000000') ||
      (footerEnabled && normalized.rules.footColor !== '#000000')) && !loaded('xcolor')) {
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
  // Plain/empty have no selectors to remember a deactivated named style.
  // Keep old comments byte-stable when distinct draft slots imply parity.
  const saved = {enabled: {header: headerEnabled, footer: footerEnabled}, drafts};
  if (style !== 'fancy') {
    if (normalized.scope === 'section') saved.scope = 'section';
    if (normalized.oddEven && !Object.values(drafts).some(draft =>
      SLOTS.some(slot => draft.slots[slot].odd !== draft.slots[slot].even))) saved.oddEven = true;
  }
  if (style === 'fancy' || Object.keys(drafts).length || saved.scope || saved.oddEven) {
    lines.push('% lineae:furniture:state ' + JSON.stringify(saved));
  }
  if (!lines.length) return text;
  return insertFurniture(text,lines);
}

export function pageFurnitureText(value, pageNumber, marks = {}) {
  const dateTime = marks.dateTime?.packages ? marks.dateTime : readDateTimeProfile('');
  const clock = marks.clock ?? normalizeClock();
  const values={[PAGE_TOKEN]:pageNumber,[LASTPAGE_TOKEN]:marks.total??pageNumber,
    [LEFTMARK_TOKEN]:marks.left,[RIGHTMARK_TOKEN]:marks.right,[HEADMARK_TOKEN]:marks.headmark};
  return String(value??'').replace(/@@lineae-(?:page|lastpage|leftmark|rightmark|headmark|titleps-(chapter|section|subsection)(-number)?|date:[^@]*)@@/g,
    (token,level,number)=>{
      if(level)return marks.titleps?.[level]?.[number?'number':'text']??'';
      if(Object.hasOwn(values,token))return values[token]??'';
      const source=decodeDateTimeToken(token);
      return source==null?token:expandDateTimeMacros(source,dateTime,clock);
    });
}

export function titlepsPageMarks(headings,count,mode,twoside,parity,levels=['chapter','section','subsection']){
  const pages=[];
  let index=0,bottom={};
  for(let page=0;page<count;page++){
    const previous=bottom;
    let first;
    while(headings[index]?.page===page){
      const heading=headings[index++];
      const level=levels.indexOf(heading.command);
      if(level<0||!heading.number)continue;
      bottom=Object.fromEntries(Object.entries(bottom).filter(([key])=>levels.indexOf(key)<level));
      bottom[heading.command]={text:heading.text,number:heading.number};
      first??=bottom;
    }
    const top=Object.keys(previous).length?previous:first??previous;
    const odd=!twoside||parity(page)==='odd';
    pages.push(mode==='topmarks'||mode==='outermarks'&&(!twoside||!odd)?top:
      mode==='innermarks'&&odd?first??bottom:bottom);
  }
  return pages;
}

// scrheadings/headings marks per page, measured on scrlayer 2025-05-13:
// \rightmark is the FIRST right-class mark on the page and \leftmark the last
// chapter-class mark; both carry the previous page's value forward. A chapter
// writes an empty right half on two-sided pages, so the odd head stays empty
// until the first section. One-sided pages centre \rightmark only: level-one
// marks write it always, deeper marks only when autooneside=false.
export function scrHeadingMarks(headings,count,twoside,autooneside,parity,levels=['chapter','section','subsection'],upper=false){
  const pages=[];
  let index=0,left='',right='';
  const format=entry=>(entry.number?entry.number+' ':'')+(upper?entry.text.toUpperCase():entry.text);
  for(let page=0;page<count;page++){
    let pageLeft=null,pageRight;
    while(headings[index]?.page===page){
      const heading=headings[index++];
      const level=levels.indexOf(heading.command);
      if(level<0||!heading.number)continue;
      const text=format(heading);
      if(level===0){
        pageLeft=left=text;
        if(twoside){pageRight??='';right='';}
        else{pageRight??=text;right=text;}
      }else if(twoside||!autooneside){
        pageRight??=text;right=text;
      }
    }
    pages.push(twoside&&parity(page)==='even'?left:pageRight??right);
  }
  return pages;
}

export function furnitureSlots(furniture, region, pageNumber) {
  const parity = pageNumber % 2 === 1 ? 'odd' : 'even';
  const slots = furniture?.[region+'Enabled'] ? furniture[region] : emptySlots();
  return Object.fromEntries(SLOTS.map(slot => [slot, slots[slot]?.[parity] ?? '']));
}

export { START as FURNITURE_START, END as FURNITURE_END, PAGE_TOKEN as PAGE_FIELD, LEFTMARK_TOKEN as LEFTMARK_FIELD, RIGHTMARK_TOKEN as RIGHTMARK_FIELD };
