import {mathSpan} from './math-delimiters.mjs';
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
};
const simpleCommands = { space: ' ', LaTeX: 'LaTeX', TeX: 'TeX', copyright: '©', ldots: '…', dots: '…' };
export const textCommands = Object.freeze({ ...textSymbols, ...simpleCommands });
export const escapeText = text => text.replace(/[\u00A0\\{}%$&#_^~§¶•…–—‘’“”®™©]/g, char => ({
  '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '\u00A0': '~',
  '§': '\\textsection{}', '¶': '\\textparagraph{}', '•': '\\textbullet{}', '…': '\\ldots{}',
  '–': '\\textendash{}', '—': '\\textemdash{}', '‘': '\\textquoteleft{}', '’': '\\textquoteright{}',
  '“': '\\textquotedblleft{}', '”': '\\textquotedblright{}', '®': '\\textregistered{}',
  '™': '\\texttrademark{}', '©': '\\copyright{}',
}[char] ?? '\\' + char));
const textCommandPattern = /^\\([A-Za-z]+)(?:\{\}|[ \t]+)?/;
const plainPattern = /^\\(textup|textmd|textnormal|mbox|hbox)\{/;
const stylePattern = /^\\(textsc|fbox)\{/;
const scriptPattern = /^\\(textsuperscript|textsubscript)\{/;
export const footnoteAt = source => {
  const head = /^\\footnote\{/.exec(source);
  if (!head) return null;
  const arg = balancedGroup(source, head[0].length - 1);
  return arg ? { content: arg.value, end: arg.end, source: source.slice(0, arg.end) } : null;
};
const ignoredPattern = /^\\(?:noindent|indent|smallskip|medskip|bigskip|newpage|clearpage|pagebreak|nolinebreak|hspace|vspace)(?![A-Za-z])(?:\{[^{}]*\})?[ \t]*/;
export const ignoredInlineLayoutAt = source => ignoredPattern.exec(source)?.[0];

import {referenceAt} from './reference-commands.mjs';
import {readBreakableWord} from './breakable-word.mjs';
import {group as balancedGroup,trivia} from './tblr.mjs';
import {colorHex,inlineColorCommand,mixedColor,texColor} from './colors.mjs';
import {dateTimeCommandAt,dateTimePreview} from './date-time.mjs';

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
  if (step.family) next.family = step.family === 'rm' ? null : step.family;
  if (step.baseline !== undefined) next.baseline = step.baseline;
  else if ('size' in step || step.selectfont) next.baseline = null;
  return next;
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
      const word=readBreakableWord(rest);
      if(word){emit({tag:'breakableWord',children:[word.text]});cursor+=word.end;continue;}
      const scoped=options.colors&&rest[0]==='{'&&balancedGroup(rest,0);
      const parsedStyle=options.colors&&inlineColorCommand(scoped?scoped.value:rest);
      if(parsedStyle&&(!scoped||parsedStyle.command==='color'&&parsedStyle.end===scoped.value.length)&&
          (options.colors.xxcolor||parsedStyle.model!=='HTML'||!['textcolor','colorbox'].includes(parsedStyle.command))){
        const context=options.colors,pass=parsedStyle.command==='textpdfrender'&&context.pdfrender;
        if(parsedStyle.command==='textpdfrender'&&!pass)return null;
        const color=pass?null:texColor(parsedStyle.spec,context,parsedStyle.model);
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
      if (comment) { cursor += comment[0].length; continue; }

      const escaped = rest.match(/^\\([%&_#${}])/);
      if (escaped) { emit(escaped[1]); cursor += escaped[0].length; continue; }

      const command = rest.match(textCommandPattern);
      if (command && Object.hasOwn(textCommands,command[1])) {
        emit({textCommand:command[1]}); cursor+=command[0].length; continue;
      }

      const dateTime = dateTimeCommandAt(rest);
      if (dateTime) {
        const text = dateTimePreview(dateTime.raw);
        if (text !== dateTime.raw) {
          emit({dateCommand:{source:dateTime.raw,text}});
          cursor += dateTime.end;
          continue;
        }
      }

      if (rest[0] === '~') { emit('\u00A0'); cursor += 1; continue; }

      const lineBreak = rest.match(/^\\\\(?:\[[^\]]*\])?[ \t]*(?:\r\n|\r|\n)?/);
      if (lineBreak) { emit({ hardBreak: true }); cursor += lineBreak[0].length; continue; }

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

      const text = rest.match(/^[^\\{}%$&#_^~\r\n]+/);
      const parens=rest.startsWith('\\(') && mathSpan(rest,0,'\\(');
      const math = rest.match(/^\$((?:\\[^\r\n]|[^\\$\r\n])+)\$/) ??
        (parens?[rest.slice(0,parens.end),parens.latex]:null);
      if (text || math) {
        emit(text ? text[0] : { math: math[1], delimiters: math[0].startsWith('$') ? ['$', '$'] : ['\\(', '\\)'] });
        cursor += (text ?? math)[0].length;
        continue;
      }

      const footnote = footnoteAt(rest);
      if (footnote) { emit({ footnote: footnote.content }); cursor += footnote.end; continue; }

      const reference=referenceAt(rest);
      if(reference && ['ref','cite','label','link'].includes(reference.kind)) {
        const {kind,key,keys,args,options:refOptions,command,starred,sourceCommand}=reference;
        if(kind==='link'){
          const display=command==='href'?args[1]??args[0]:command==='url'?args[0]:
            command==='hyperref'?args[0]:args[1]??args[0];
          const target=command==='hyperref'?refOptions[0]??'':key;
          nodes.push({ref:key,referenceAttrs:{command,starred,sourceCommand,link:true,
            display:display??'',target,...(refOptions.length&&{options:refOptions})}});
        }else{
          nodes.push({[kind]:key,referenceAttrs:{command,starred,sourceCommand,
            ...(kind==='ref'&&keys&&{keys}),...(args.length>1&&{args}),...(refOptions.length&&{options:refOptions})},
            ...(command==='eqref'&&{equation:true})});
        }
        cursor+=reference.end;continue;
      }

      // A declaration applies from here to the end of the enclosing group (or
      // paragraph); the flag lets its following brace groups parse as ordinary
      // groups even where plain braces are otherwise withheld.
      const step = declarationStep(rest);
      if (step) {
        state = nextState(step);
        sawDeclaration = true;
        cursor += step.end;
        continue;
      }

      const emphasis = rest.match(/^\\(textbf|textit|emph|textsl|sout|underline)\{/);
      const underline = rest.match(/^\\(uline|uuline|uwave)\{/);
      const circled = rest.match(/^\\textcircled\{/);
      const plain = rest.match(plainPattern);
      const style = rest.match(stylePattern);
      const script = rest.match(scriptPattern);
      const fontCommand = rest.match(/^\\(texttt|textsf|textrm)\{/);
      const color = rest.match(/^\\textcolor\[HTML\]\{([0-9a-f]{6})\}\{/i);
      const background = rest.match(/^\\colorbox\[HTML\]\{([0-9a-f]{6})\}\{/i);
      const points = rest.match(/^\{\\fontsize\{([\d.]+)(?:pt)?\}\{([\d.]+)(?:pt)?\}\\selectfont(?:[ \t]|\r?\n[ \t]*)?/);
      const group = rest.match(/^\{(\\[A-Za-z]+)(?:[ \t]|\r?\n[ \t]*)/);
      const groupStep = group ? declarationStep(rest.slice(1)) : null;
      if (!emphasis && !underline && !circled && !plain && !style && !script && !fontCommand && !color && !background && !groupStep && !points) return null;
      const start = points ? points[0].length : groupStep ? 1 + groupStep.end
        : (emphasis ?? underline ?? circled ?? plain ?? style ?? script ?? fontCommand ?? color ?? background)[0].length;
      let balance = 1;
      let end = start;
      for (; end < rest.length && balance; end++) {
        if (rest[end] === '\\' && /[{}\\]/.test(rest[end + 1] ?? '')) {
          end++;
        } else if (rest[end] === '{') balance++;
        else if (rest[end] === '}') balance--;
      }
      if (balance) return null;
      let childState = state;
      if (points) childState = nextState({size: {pt: Number(points[1]), baseline: Number(points[2])}});
      else if (groupStep) childState = nextState(groupStep);
      else if (plain) {
        const reset = {textup: {italic: false}, textmd: {bold: false},
          textnormal: {size: null, family: null, bold: false, italic: false}}[plain[1]];
        if (reset) childState = nextState(reset);
      }
      const children = parseInline(rest.slice(start, end - 1), depth + 1, {...options, state: childState, base});
      if (!children) return null;
      if (plain) { nodes.push(...children); cursor += end; continue; }
      if (points || groupStep) { nodes.push(...children); cursor += end; continue; }
      if (style) {
        nodes.push({ tag: style[1], children });
        cursor += end;
        continue;
      }
      if (underline) {
        nodes.push({tag:'u',underlineStyle:{uline:'single',uuline:'double',uwave:'wavy'}[underline[1]],children});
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
      const monospace = fontCommand?.[1] === 'texttt';
      nodes.push({
        tag: emphasis ? { textbf: 'strong', textit: 'em', emph: 'em', textsl: 'em', sout: 'strike', underline: 'u' }[emphasis[1]] : monospace ? 'code' : undefined,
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
