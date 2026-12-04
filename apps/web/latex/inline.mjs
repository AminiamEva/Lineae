export const fontFamilies = { Georgia: '\\rmfamily', Arial: '\\sffamily', monospace: '\\ttfamily' };
const namedSizeCommands = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge']);
const sizeDeclarationPattern = new RegExp('^\\\\(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)(?![A-Za-z])(?:[ \\t]|\\r?\\n[ \\t]*)?');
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
const simpleCommands = { LaTeX: 'LaTeX', TeX: 'TeX', copyright: '©', ldots: '…', dots: '…' };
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

import {referenceAt} from './reference-commands.mjs';
import {group as balancedGroup} from './tblr.mjs';
import {colorHex,inlineColorCommand,mixedColor,texColor} from './colors.mjs';

export function parseInline(source, depth = 0, options = {}) {
  if (depth > 40) return null;
  const nodes = [];
  let cursor = 0;
  while (cursor < source.length) {
    const rest = source.slice(cursor);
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
    if(options.groups && rest[0]==='{') {
      const arg=balancedGroup(rest,0);if(!arg)return null;
      const children=parseInline(arg.value,depth+1,options);if(!children)return null;
      nodes.push(...children);cursor+=arg.end;continue;
    }

    const comment = rest.match(/^%[^\r\n]*(?:\r\n|\r|\n)?/);
    if (comment) { cursor += comment[0].length; continue; }

    const escaped = rest.match(/^\\([%&_#${}])/);
    if (escaped) { nodes.push(escaped[1]); cursor += escaped[0].length; continue; }

    const command = rest.match(textCommandPattern);
    if (command && Object.hasOwn(textCommands,command[1])) {
      nodes.push({textCommand:command[1]}); cursor+=command[0].length; continue;
    }

    if (rest[0] === '~') { nodes.push('\u00A0'); cursor += 1; continue; }

    const lineBreak = rest.match(/^\\\\(?:\[[^\]]*\])?[ \t]*(?:\r\n|\r|\n)?/);
    if (lineBreak) { nodes.push({ hardBreak: true }); cursor += lineBreak[0].length; continue; }

    const newlineCommand = rest.match(/^\\(?:newline|linebreak)\b[ \t]*(?:\r\n|\r|\n)?/);
    if (newlineCommand) { nodes.push({ hardBreak: true }); cursor += newlineCommand[0].length; continue; }

    const ignored = rest.match(ignoredPattern);
    if (ignored) { cursor += ignored[0].length; continue; }

    const newline = rest.match(/^[ \t]*(?:\r\n|\r|\n)[ \t]*/);
    if (newline) { nodes.push(' '); cursor += newline[0].length; continue; }

    const lipsum=lipsumAt(rest);
    if(lipsum){
      nodes.push({lipsum:lipsum[1]||'1-7'});
      cursor+=lipsum[0].length+(rest.slice(lipsum[0].length).match(/^[ \t]*/)?.[0].length??0);
      continue;
    }

    const text = rest.match(/^[^\\{}%$&#_^~\r\n]+/);
    const math = rest.match(/^\$((?:\\[^\r\n]|[^\\$\r\n])+)\$/) ?? rest.match(/^\\\(((?:\\[^)]|[^)\r\n])*)\\\)/);
    if (text || math) {
      nodes.push(text ? text[0] : { math: math[1], delimiters: math[0].startsWith('$') ? ['$', '$'] : ['\\(', '\\)'] });
      cursor += (text ?? math)[0].length;
      continue;
    }

    const footnote = footnoteAt(rest);
    if (footnote) { nodes.push({ footnote: footnote.content }); cursor += footnote.end; continue; }

    const reference=referenceAt(rest);
    if(reference && ['ref','cite','label','link'].includes(reference.kind)) {
      const {kind,key,keys,args,options,command,starred,sourceCommand}=reference;
      if(kind==='link'){
        const display=command==='href'?args[1]??args[0]:command==='url'?args[0]:
          command==='hyperref'?args[0]:args[1]??args[0];
        const target=command==='hyperref'?options[0]??'':key;
        nodes.push({ref:key,referenceAttrs:{command,starred,sourceCommand,link:true,
          display:display??'',target,...(options.length&&{options})}});
      }else{
        nodes.push({[kind]:key,referenceAttrs:{command,starred,sourceCommand,
          ...(kind==='ref'&&keys&&{keys}),...(args.length>1&&{args}),...(options.length&&{options})},
          ...(command==='eqref'&&{equation:true})});
      }
      cursor+=reference.end;continue;
    }

    // A size declaration applies from here to the end of the current group.
    const sizeDeclaration = rest.match(sizeDeclarationPattern);
    if (sizeDeclaration) {
      const children = parseInline(rest.slice(sizeDeclaration[0].length), depth + 1, options);
      if (!children) return null;
      nodes.push({ attribute: 'size', value: sizeDeclaration[1], children });
      cursor = source.length;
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
    const points = rest.match(/^\{\\fontsize\{([\d.]+)(?:pt)?\}\{[\d.]+(?:pt)?\}\\selectfont(?:[ \t]|\r?\n[ \t]*)?/);
    const group = rest.match(/^\{(\\[A-Za-z]+)(?:[ \t]|\r?\n[ \t]*)/);
    const family = group && Object.keys(fontFamilies).find(key => fontFamilies[key] === group[1]);
    const size = group && namedSizeCommands.has(group[1].slice(1)) ? group[1].slice(1) : undefined;
    if (!emphasis && !underline && !circled && !plain && !style && !script && !fontCommand && !color && !background && !family && !size && !points) return null;
    const start = (emphasis ?? underline ?? circled ?? plain ?? style ?? script ?? fontCommand ?? color ?? background ?? points ?? group)[0].length;
    let balance = 1;
    let end = start;
    for (; end < rest.length && balance; end++) {
      if (rest[end] === '\\' && /[{}\\]/.test(rest[end + 1] ?? '')) {
        end++;
      } else if (rest[end] === '{') balance++;
      else if (rest[end] === '}') balance--;
    }
    if (balance) return null;
    const children = parseInline(rest.slice(start, end - 1), depth + 1, options);
    if (!children) return null;
    if (plain) { nodes.push(...children); cursor += end; continue; }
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
      points: points?.[1],
      attribute: fontCommand && !monospace ? 'face' : color ? 'color' : background ? 'background' : family ? 'face' : size ? 'size' : null,
      value: fontCommand && !monospace ? { textsf: 'Arial', textrm: 'Georgia' }[fontCommand[1]] : color ? '#' + color[1] : background ? '#' + background[1] : family || size,
      children,
    });
    cursor += end;
  }
  return nodes;
}
