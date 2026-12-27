import {packageConfiguration, scientificPackageConfiguration} from './packages.mjs';
import {mathSymbols, scientificMathAlphabets} from './math-symbols.mjs';
import {groupEnd, skipTrivia, sourceStructure} from './source-structure.mjs';
import {parseEnvironmentDefinitions, readBoldMathDeclaration} from './environment-definitions.mjs';
import {classDeclaration} from './counter-profile.mjs';

const loadedFonts = new Map();
const pendingFonts = new Map();
let cachedAlphabets;
let fontManifest;

const alphabetOpening = /^(?<prefix>(?:\s*(?<style>\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle)))?(?<before>[A-Za-z0-9\s]*))(?<opening>\\(?<command>[A-Za-z]+)\s*\{)/;
const alphabetCommands = new Set(['mathcal', 'mathscr', 'mathrsfs', 'mathbcal', 'mathbfcal', 'mathbfscr',
  'mathbscr', 'mathbb', 'mathds', 'bm', 'boldsymbol', 'hm', 'heavysymbol']);
const boldArgumentWrapper = /^\\(bm|boldsymbol|hm|heavysymbol)\s*\{\s*#1\s*\}$/;
const unbracedBold = /^(?<prefix>(?:\s*(?<style>\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle)))?(?<before>[A-Za-z0-9\s]*))(?<opening>\\(?<command>bm|boldsymbol|hm|heavysymbol)(?![A-Za-z])\s*)(?<letters>\\(?:[A-Za-z]+|[{}|])|[-A-Za-z0-9+=<>!?:;,.*/()[\]|])(?<after>[A-Za-z0-9\s]*)$/;
const operatorScripts = /^\s*(?:\\(?:limits|nolimits|displaylimits)\s*)?(?:[_^]\s*(?:[A-Za-z0-9]|\{\s*[A-Za-z0-9]\s*\})\s*){1,2}$/;
const boldScriptedAtom = /^(?<base>\\[A-Za-z]+|[A-Za-z0-9])(?<tail>\s*(?:\\(?:limits|nolimits|displaylimits)\s*)?(?:[_^]\s*(?:[A-Za-z0-9]|\{\s*[A-Za-z0-9]\s*\})\s*){1,2})$/;
const boldAccentedAtom = /^\\(?<accent>[A-Za-z]+)(?![A-Za-z])\s*(?:\{(?<braced>[^{}]+)\}|(?<token>\\[A-Za-z]+|[A-Za-z0-9]))$/;
const macroDefinition = /^\\(?:def|gdef|edef|xdef|let|futurelet|mathchardef|Umathchardef|newcommand|renewcommand|providecommand|DeclareRobustCommand)$/;
const stockMathInternals = /^(?:bm@.*|bmmax|hmmax|mathnormal|mathrsfs|mathbcal|mathbfcal|mathbfscr|mathbscr|hm|heavysymbol|mapstochar|joinrel|relbar|Relbar|lhook|rhook|@vereq|c@ncel)$/;
const amsBoldPackages = new Set(['amsmath', 'amsbsy', 'mathtools']);
const amsExtensionPackages = new Set(['amsmath', 'amsfonts', 'amssymb', 'mathtools']);
const rsfsSymbolPackages = new Set(['mathrsfs', 'calrsfs']);
const stockBoldPackages = new Set(['bm', ...amsBoldPackages, ...amsExtensionPackages, ...rsfsSymbolPackages,
  'dutchcal', 'graphicx', 'xcolor', 'hyperref', 'booktabs', 'amsthm']);
const boldTokens = /\\(?:[A-Za-z]+|[{}|])|[-A-Za-z0-9+=<>!?:;,.*/()\[\]|]/g;

function uniqueScripts(tail) {
  const placements = tail.match(/[_^]/g);
  return new Set(placements).size === placements.length;
}

function alphabetInScripts(latex, isWrapper) {
  let inner = latex, prefix = '', suffix = '', depth = 0;
  for (let script; (script = /^\s*[A-Za-z]\s*[_^]\s*\{/.exec(inner));) {
    if (depth === 2) return null;
    const start = script[0].length;
    const end = groupEnd(inner, start - 1);
    if (end < 0 || inner.slice(end).trim()) return null;
    prefix += script[0];
    suffix = inner.slice(end - 1) + suffix;
    inner = inner.slice(start, end - 1);
    depth++;
  }
  const head = alphabetOpening.exec(inner);
  if (head && (alphabetCommands.has(head.groups.command) || isWrapper?.(head.groups.command))) {
    const start = head[0].length;
    const end = groupEnd(inner, start - 1);
    if (end < 0) return null;
    const tail = inner.slice(end);
    const operatorLimits = !depth && operatorScripts.test(tail);
    if (operatorLimits ? !uniqueScripts(tail) : !/^[A-Za-z0-9\s]*$/.test(tail)) return null;
    const body = inner.slice(start, end - 1);
    const letters = body.trim();
    const first = body.indexOf(letters);
    const atom = {...head.groups, letters,
      opening: head.groups.opening + body.slice(0, first),
      closing: body.slice(first + letters.length) + '}',
      after: operatorLimits ? '' : tail};
    return {atom, prefix, suffix: operatorLimits ? tail : suffix, depth, operatorLimits};
  }
  const unbraced = unbracedBold.exec(inner)?.groups;
  return unbraced && {atom: unbraced, prefix, suffix, depth, unbraced: true};
}

function alphabetProfile(preamble = '') {
  if (cachedAlphabets?.preamble === preamble) return cachedAlphabets;
  let articleSize = null, changesMathStyle = false;
  let allocatedFamilies = 0;
  const {loads, passedOptions} = packageConfiguration(preamble, {includeLoadInputs: true});
  const bmLoad = loads.find(load => load.name === 'bm' && load.scope === 'document' && !load.opaque);
  const aliases = new Map();
  const macroTargets = new Map();
  let aliasesOpaque = false;
  let wrappersOpaque = false;
  for (const token of sourceStructure(preamble ?? '')) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') break;
    if (token.kind !== 'command' && token.kind !== 'definition') continue;
    // Literal declarations are authoritative here only without conditional
    // execution, external source or competing macro definitions.
    if (macroDefinition.test(token.value)) {
      aliasesOpaque = true;
      let start = skipTrivia(preamble, token.index + token.value.length);
      if (preamble[start] === '*') start = skipTrivia(preamble, start + 1);
      if (preamble[start] === '{') start = skipTrivia(preamble, start + 1);
      const target = /^\\([A-Za-z@]+|[{}|])/.exec(preamble.slice(start))?.[1];
      if (target) macroTargets.set(target, (macroTargets.get(target) ?? 0) + 1);
      if (!target || !token.topLevel || token.kind !== 'definition') wrappersOpaque = true;
      // A replacement can affect compound symbols through their parts even
      // when the authored formula never names the replaced control word.
      if (target && (mathSymbols.includes(target) || stockMathInternals.test(target) || /^[{}|]$/.test(target)))
        changesMathStyle = true;
    } else if (/^\\(?:if[A-Za-z]*|input|include|RequirePackageWithOptions|AtBeginDocument)$/.test(token.value)) {
      aliasesOpaque = true;
      wrappersOpaque = true;
    }
    if (token.kind !== 'command') continue;
    if (token.topLevel && token.value === '\\documentclass') {
      const article = classDeclaration(preamble.slice(token.index));
      if (article.rawClassName === 'article' && !article.unsupportedClassOptions.length) {
        // article.cls runs the size declarations in class order.
        articleSize = [12, 11].find(size => article.options.includes(size + 'pt')) ?? 10;
      }
    }
    if (token.value === '\\newfam') {
      if (token.topLevel) allocatedFamilies++;
      else changesMathStyle = true;
    }
    if (/^\\(?:DeclareMathSizes|DeclareMathVersion|DeclareMathAlphabet|SetMathAlphabet|DeclareSymbolFont|SetSymbolFont|DeclareMathSymbol|DeclareMathDelimiter|DeclareMathAccent|DeclareMathRadical|mathcode|Umathcode|delcode|Udelcode|setmathfont|boldmath|mathversion|scriptspace)$/.test(token.value))
      changesMathStyle = true;
    if (/^\\(?:bmdefine|hmdefine|DeclareBoldMathCommand)$/.test(token.value)) {
      const alias = bmLoad && token.topLevel && token.index >= bmLoad.to && readBoldMathDeclaration(preamble, token);
      if (!alias) {
        aliasesOpaque = true;
        wrappersOpaque = true;
      } else if (mathSymbols.includes(alias.command) || stockMathInternals.test(alias.command))
        changesMathStyle = true;
      else {
        aliases.set(alias.command, alias.body);
        macroTargets.set(alias.command, (macroTargets.get(alias.command) ?? 0) + 1);
      }
    }
  }
  const configuration = scientificPackageConfiguration(preamble);
  const optionsPassed = new Set(passedOptions.filter(load => load.semanticOptions.length).map(load => load.name));
  const stockLoad = load => load.scope === 'document' && !load.opaque && !load.semanticOptions.length &&
    !load.releaseRaw && !optionsPassed.has(load.name);
  const bmStock = loads.every(load => stockBoldPackages.has(load.name) && stockLoad(load));
  const wrappers = new Map();
  if (bmLoad && bmStock && !wrappersOpaque && preamble.includes('#1')) {
    for (const [name, definition] of parseEnvironmentDefinitions(preamble).commands) {
      if (macroTargets.get(name) !== 1 || !/^\\newcommand(?![A-Za-z])/.test(definition.source) ||
        definition.arity.length !== 1 || definition.arity[0].trim() !== '1') continue;
      const command = boldArgumentWrapper.exec(definition.body.trim())?.[1];
      if (command) wrappers.set(name, command);
    }
  }
  const amsBold = loads.findIndex(load => amsBoldPackages.has(load.name));
  const bmOwnsBoldsymbol = amsBold < 0 || amsBold < loads.indexOf(bmLoad);
  const amsExtensions = loads.some(load => amsExtensionPackages.has(load.name));
  // Each RSFS package eagerly declares its own family, even when the
  // outlines come from the same font. Repeated loads use the same slot.
  const symbolOwners = new Set(loads.map(load => load.name));
  const familyBudget = allocatedFamilies === 0 || (symbolOwners.size > 0 &&
    loads.every(load => rsfsSymbolPackages.has(load.name) && stockLoad(load)) &&
    4 + symbolOwners.size + allocatedFamilies <= 16);
  return cachedAlphabets = {preamble, articleSize, eligible: articleSize !== null && !changesMathStyle && familyBudget,
    bmStock, bmOwnsBoldsymbol, amsExtensions, wrappers, aliases: aliasesOpaque ? new Map() : aliases,
    commands: scientificMathAlphabets(configuration)};
}

function fontFiles(alphabet, style, articleSize = 10) {
  const name = alphabet?.face?.[alphabet.series];
  if (!name) return [];
  if (name === 'urwchancal' && alphabet.scale === 1.15) return ['urwchancal-115'];
  if (name === 'dsrom' || name === 'dsss') {
    // Udsrom.fd selects the 8pt design below 10pt, the 10pt design up to
    // 12pt and the 12pt design at 12pt. NFSS scales each design to the
    // requested script size, so the stored metrics stay em-relative.
    const size = style === '\\scriptstyle' || style === '\\scriptscriptstyle' ? '8'
      : articleSize === 12 ? '12' : '10';
    return [name + size];
  }
  if (name === 'bbold') {
    // Ubbold.fd selects bbold5/6/7/8/10/12. The math map aliases the missing
    // 6pt, 8pt and 12pt outlines to the checked 5pt, 7pt and 10pt Type 1
    // files, so each design keeps its own TFM metrics.
    const size = style === '\\scriptstyle' ? (articleSize === 10 ? 7 : 8)
      : style === '\\scriptscriptstyle' ? (articleSize === 10 ? 5 : 6)
      : articleSize === 12 ? 12 : 10;
    return ['bbold' + size];
  }
  if (alphabet.owner === 'bm') {
    const size = style === '\\scriptstyle' ? (articleSize === 10 ? 7 : 8) :
      style === '\\scriptscriptstyle' ? (articleSize === 10 ? 5 : 6) : 10;
    const faces = ['cmmib' + size, 'cmbx' + (size === 10 && articleSize === 12 ? 12 : size), 'cmbsy' + size];
    if (articleSize === 10) faces.push('cm-bold-relations-' + (size === 7 ? 'script' : size === 5 ? 'scriptscript' : 'text'));
    return faces;
  }
  const size = style === '\\scriptstyle' && articleSize === 10 ? '7' : style === '\\scriptscriptstyle' ? '5' : '10';
  return [name === 'rsfs' ? name + size : name];
}

function boldExtensionFace(style, amsExtensions) {
  const size = style === '\\scriptstyle' ? 7 : style === '\\scriptscriptstyle' ? 5 : 10;
  const optical = amsExtensions && size < 10;
  const face = loadedFonts.get((optical ? 'cmex7' : 'cmex10') + '-extension');
  return face && {...face, glyphScale: optical ? 1 : 10 / size};
}

export async function loadXeAlphabetFonts(preamble, engine = 'xelatex') {
  if (!globalThis.MathfieldElement?.prototype.lineaeXeAlphabetRendering || !globalThis.FontFace) return;
  const {commands, eligible, articleSize, amsExtensions} = alphabetProfile(preamble);
  if (!eligible || !commands.size) return;
  const directory = new URL('assets/fonts/xe-alphabets/', document.baseURI);
  fontManifest ??= fetch(new URL('metrics.json', directory)).then(response =>
    response.ok ? response.json() : null).catch(() => null);
  const fontData = await fontManifest;
  if (!fontData) {
    fontManifest = null;
    return;
  }
  const requested = [...commands.values()].filter(alphabet => engine === 'xelatex' || ['mathrsfs','calrsfs','dutchcal','dsfont'].includes(alphabet.owner));
  const files = new Set(requested.flatMap(alphabet => [
    ...fontFiles(alphabet, undefined, articleSize), ...fontFiles(alphabet, '\\scriptstyle', articleSize),
    ...fontFiles(alphabet, '\\scriptscriptstyle', articleSize),
  ]));
  if (engine === 'xelatex' && articleSize === 10 && commands.get('bm')?.face) {
    for (const style of ['display', 'text', 'script', 'scriptscript']) files.add('cmex-pmb-' + style);
    files.add('cmex10-extension');
    if (amsExtensions) {
      files.add('cmex7-pmb-script');
      files.add('cmex7-extension');
    }
  }
  await Promise.all([...files].filter(file => Object.hasOwn(fontData, file)).map(file => {
    if (loadedFonts.has(file)) return;
    if (pendingFonts.has(file)) return pendingFonts.get(file);
    const {name} = fontData[file];
    const url = new URL(file + '.otf', directory);
    const font = new FontFace(name, 'url(' + JSON.stringify(url.href) + ')');
    const pending = font.load().then(face => {
      document.fonts.add(face);
      loadedFonts.set(file, fontData[file]);
    }).catch(() => {}).finally(() => pendingFonts.delete(file));
    pendingFonts.set(file, pending);
    return pending;
  }));
}

// RSFS has identical TeX advances, heights and depths in stock Lua and Xe
// article math. Keep the Lua input policy and other font providers intact.
export function luaScriptAlphabet(latex, preamble) {
  if (!latex.includes('\\mathscr') || alphabetProfile(preamble).commands.get('mathscr')?.owner !== 'mathrsfs') return null;
  const run = verifiedXeAlphabet(latex, preamble);
  return run?.command === 'mathscr' ? run : null;
}

export function verifiedXeAlphabet(latex, preamble, commands) {
  // A scoped alphabet run in a stock article. The fixed-size bold overlay
  // and attachment metrics below apply to its 10pt math setup.
  const profile = alphabetProfile(preamble);
  const run = alphabetInScripts(latex, name => profile.wrappers.has(name));
  if (!run) {
    const alias = /^(?<before>[A-Za-z0-9\s]*)\\(?<name>[A-Za-z]+)(?<after>[A-Za-z0-9\s]*)$/.exec(latex)?.groups;
    if (!alias) return verifiedCompoundBold(latex, preamble, commands);
    const {before, name, after} = alias;
    const body = profile.aliases.get(name);
    if (!body || /[{}]/.test(body)) return null;
    const projected = verifiedXeAlphabet(before + '\\bm{' + body + '}' + after, preamble, commands);
    if (!projected) return null;
    return {...projected, aliasProjection: before + '\\' + projected.editorCommand + '{' + body + '}' + after};
  }
  const {atom, depth, operatorLimits} = run;
  const {style, before, command, letters, after} = atom;
  const nested = depth > 0;
  if (nested && (style || before.trim() || after.trim())) return null;
  if (!profile.eligible) return null;
  const wrapped = profile.wrappers.get(command);
  const alphabet = (commands ?? profile.commands).get(wrapped ?? command);
  const boldMath = alphabet?.owner === 'bm';
  if (boldMath && (!profile.bmStock || (wrapped ?? command) === 'boldsymbol' && !profile.bmOwnsBoldsymbol)) return null;
  const adjacent = Boolean(before.trim() || after.trim());
  if (profile.articleSize !== 10 && (nested || adjacent || operatorLimits))
    return null;
  if (adjacent && (!boldMath || (style && style !== '\\textstyle' && style !== '\\displaystyle'))) return null;
  if (alphabet?.scale !== 1 && !(alphabet?.face?.family === 'urwchancal' && alphabet.scale === 1.15)) return null;
  const mathStyle = nested ? (depth === 1 ? '\\scriptstyle' : '\\scriptscriptstyle') : style;
  const faces = fontFiles(alphabet, mathStyle, profile.articleSize).map(file => loadedFonts.get(file)).filter(Boolean);
  const extension = boldMath && profile.articleSize === 10 && boldExtensionFace(mathStyle, profile.amsExtensions);
  if (extension) faces.push(extension);
  const overprintAvailable = boldMath && profile.articleSize === 10 && !nested;
  const inside = overprintAvailable && !operatorLimits && !adjacent && !/^\\script/.test(style ?? '')
    && boldScriptedAtom.exec(letters)?.groups;
  let font = faces.find(face => hasGlyphs(face, letters)) ??
    (boldMath ? boldExpression(faces, letters) ??
      (overprintAvailable && overprintedOperator(letters, style, profile.amsExtensions)) : null);
  if (!font && boldMath && !nested && !adjacent && !operatorLimits) font = boldAccent(faces, letters);
  if (!font && inside && uniqueScripts(inside.tail)) {
    const operator = overprintedOperator(inside.base, style, profile.amsExtensions);
    const ordinary = !inside.tail.includes('\\') && faces.find(face => ordinaryBoldGlyph(face, inside.base));
    const scriptFaces = fontFiles(alphabet, '\\scriptstyle').map(file => loadedFonts.get(file));
    if ((operator || ordinary) && scriptFaces.every(Boolean)) {
      font = {...(operator || ordinary), sideScripts: Boolean(ordinary),
        scriptFont: {...mergeBoldFaces(scriptFaces), variant: 'normal'}};
    }
  }
  if (!font) return null;
  if (operatorLimits) {
    if (!boldMath || adjacent || /^\\script/.test(style ?? '')) return null;
    if (!font.overprint) {
      if (run.suffix.includes('\\') || !ordinaryBoldGlyph(font, letters)) return null;
      font = {...font, sideScripts: true};
    }
  }
  // NFSS uses the nominal 11pt class at 10.95pt and requests 8pt/6pt
  // math scripts in both larger stock article classes.
  const nominal = profile.articleSize === 11 ? 10.95 : profile.articleSize;
  const explicitScript = profile.articleSize !== 10 && (style === '\\scriptstyle' || style === '\\scriptscriptstyle');
  const inkScale = explicitScript ? (style === '\\scriptstyle' ? 8 / .7 : 6 / .5) / nominal : 1;
  if (boldMath) return {command, wrapped: Boolean(wrapped), style, inkScale,
    editorCommand: 'mathnormal', variant: 'normal', adjacent, nested,
    operatorLimits: operatorLimits || Boolean(font.scriptFont), ...font};
  const isScript = /(?:scr|rsfs)$/.test(command);
  const doubleStruck = ['dsrom', 'dsss', 'bbold'].includes(alphabet?.face?.family);
  return {command, style, nested, inkScale,
    editorCommand: doubleStruck ? 'mathbb' : isScript ? 'mathscr' : 'mathcal',
    variant: doubleStruck ? 'double-struck' : isScript ? 'script' : 'calligraphic', ...font};
}

function verifiedCompoundBold(latex, preamble, commands) {
  if (!/\\(?:bm|boldsymbol|hm|heavysymbol)(?![A-Za-z])/.test(latex)) return null;
  const profile = alphabetProfile(preamble);
  if (!profile.eligible || !profile.bmStock || profile.articleSize !== 10) return null;
  const ordinary = /^[A-Za-z0-9+=<>\s-]*$/;
  const fonts = [];
  let offset = 0;
  for (const token of sourceStructure(latex)) {
    if (token.index < offset || !token.topLevel || token.kind !== 'command') continue;
    if (!/^\\(?:bm|boldsymbol|hm|heavysymbol)$/.test(token.value) ||
      !ordinary.test(latex.slice(offset, token.index))) return null;
    const opening = token.end + /^\s*/.exec(latex.slice(token.end))[0].length;
    if (latex[opening] !== '{') return null;
    const end = groupEnd(latex, opening);
    if (end < 0) return null;
    const font = verifiedXeAlphabet(latex.slice(token.index, end), preamble, commands);
    if (!font || font.overprint || font.operatorLimits || font.nested || font.accent) return null;
    fonts.push(font);
    offset = end;
  }
  if (fonts.length < 2 || !ordinary.test(latex.slice(offset))) return null;
  return {...mergeBoldFaces(fonts), editorCommand: 'mathnormal', variant: 'normal', mixed: true, compound: true};
}

function hasGlyphs(font, latex) {
  const tokens = latex.match(boldTokens);
  return Boolean(tokens?.length && (!font.single || tokens.length === 1) && tokens.join('') === latex &&
    tokens.every(token => Object.hasOwn(font.glyphs, token.startsWith('\\')
      ? font.commands?.[token.slice(1)] : (font.characters?.[token] ?? token))));
}

function ordinaryBoldGlyph(font, token) {
  return /^(?:[A-Za-z0-9]|\\[A-Za-z]+)$/.test(token) && hasGlyphs(font, token) &&
    (font.classes?.[token.slice(1)] ?? 'ord') === 'ord';
}

function boldAccent(faces, latex) {
  const match = boldAccentedAtom.exec(latex)?.groups;
  if (!match) return null;
  const body = match.braced ?? match.token;
  const tokens = body.match(boldTokens);
  if (!tokens || tokens.join('') !== body.replace(/\s/g, '')) return null;
  const nucleus = [];
  for (const base of tokens) {
    const face = faces.find(candidate => ordinaryBoldGlyph(candidate, base));
    if (!face) return null;
    const glyph = face.commands?.[base.slice(1)] ?? base;
    if (!/^[\p{Script=Greek}A-Za-z0-9ıȷ]$/u.test(glyph)) return null;
    nucleus.push({face, glyph});
  }
  let baseHeight = 0, baseWidth = 0;
  for (const [index, {face, glyph}] of nucleus.entries()) {
    const [, height, italic, width] = face.glyphs[glyph];
    const next = nucleus[index + 1];
    baseHeight = Math.max(baseHeight, height);
    baseWidth += width + italic + (face === next?.face ? face.kerning?.[glyph]?.[next.glyph] ?? 0 : 0);
  }
  const accentFont = faces.find(face => Object.hasOwn(face.accents ?? {}, match.accent));
  const variants = accentFont?.accents?.[match.accent];
  const fixed = typeof variants === 'string';
  if (!variants || fixed && nucleus.length !== 1) return null;
  const scale = accentFont.glyphScale ?? 1;
  const glyph = fixed ? variants :
    variants.findLast(candidate => accentFont.glyphs[candidate][3] * scale <= baseWidth) ?? variants[0];
  const [depth, height, italic, width] = accentFont.glyphs[glyph];
  const {face: baseFont, glyph: baseGlyph} = nucleus[0];
  const skew = nucleus.length === 1 ? baseFont.accentSkew?.[baseGlyph] ?? 0 : 0;
  // XeTeX centers the accent over the clean nucleus, including its
  // italic correction, after choosing a variant by the nucleus width.
  const accent = {command: '\\' + match.accent, name: accentFont.name, glyph, scale,
    depth: depth * scale, height: height * scale, width: width * scale,
    shift: (baseWidth - (width + italic) * scale) / 2 + skew,
    overlap: Math.min(baseHeight, accentFont.accentXHeight * scale)};
  if (nucleus.length === 1) return {...baseFont, accent};
  return {...mergeBoldFaces(new Set(nucleus.map(({face}) => face))), mixed: true, accent};
}

function overprintedOperator(latex, style, amsExtensions) {
  const mode = style?.slice(1).replace(/style$/, '') ?? 'text';
  const name = amsExtensions && mode.endsWith('script') ? 'cmex7-pmb-script' : 'cmex-pmb-' + mode;
  const face = loadedFonts.get(name);
  if (!face || !/^\\[A-Za-z]+$/.test(latex) || !Object.hasOwn(face.commands, latex.slice(1))) return null;
  const displayFont = style ? null : loadedFonts.get('cmex-pmb-display');
  if (!style && !displayFont) return null;
  return {...face, overprint: true, displayFont};
}

function boldExpression(faces, latex) {
  const source = latex.match(boldTokens);
  if (!source || source.length < 2 || source.join('') !== latex.replace(/\s/g, '')) return null;
  const isOperator = token => faces.some(face => /^(?:bin|rel)$/.test(face.classes?.[token.replace(/^\\/, '')] ?? ''));
  if (source.some((token, index) => isOperator(token) &&
    (index === 0 || index === source.length - 1 || isOperator(source[index - 1])))) return null;
  const used = new Set();
  for (const token of source) {
    const face = faces.find(candidate => hasGlyphs(candidate, token));
    if (!face) return null;
    used.add(face);
  }
  return {...mergeBoldFaces(used), mixed: true};
}

function mergeBoldFaces(faces) {
  const glyphs = {}, glyphFamilies = {}, glyphScales = {}, kerning = {}, classes = {}, commands = {}, characters = {};
  for (const face of faces) {
    Object.assign(kerning, face.kerning);
    Object.assign(classes, face.classes);
    Object.assign(commands, face.commands);
    Object.assign(characters, face.characters);
    for (const [glyph, dimensions] of Object.entries(face.glyphs)) {
      glyphs[glyph] = dimensions;
      glyphFamilies[glyph] = face.glyphFamilies?.[glyph] ?? face.name;
      const scale = face.glyphScales?.[glyph] ?? face.glyphScale;
      if (scale) glyphScales[glyph] = scale;
    }
  }
  return {name: [...faces].map(face => face.name).join(', '), glyphs, glyphFamilies, glyphScales,
    kerning, classes, commands, characters};
}

export function replaceXeAlphabetAtom(source, edited, wrapper) {
  // MathLive may drop the variant when a selected symbol is replaced.
  // Only reattach the owner's command if both neighboring runs match.
  const run = alphabetInScripts(source, name => name === wrapper);
  if (!run) return null;
  const {atom: original, depth} = run;
  if (!depth && original.command !== wrapper && !/^(?:bm|boldsymbol|hm|heavysymbol)$/.test(original.command)) return null;
  const {prefix: before, after} = original;
  const prefix = (run.prefix + before).replace(/\s/g, '');
  const suffix = (after + run.suffix).replace(/\s/g, '');
  // MathLive may omit the final pair of braces around a one-token script.
  let value = edited.replace(/\s/g, '');
  if (depth && !value.startsWith(prefix) && value.startsWith(prefix.slice(0, -1)) &&
    value.endsWith(suffix.slice(1))) {
    const start = prefix.length - 1;
    const end = value.length - suffix.length + 1;
    value = value.slice(0, start) + '{' + value.slice(start, end) + '}' + value.slice(end);
  }
  if (!value.startsWith(prefix) || !value.endsWith(suffix) || value.length <= prefix.length + suffix.length)
    return null;
  const replacement = value.slice(prefix.length, value.length - suffix.length);
  return replaceXeAlphabetArgument(source, replacement, wrapper);
}

export function replaceXeAlphabetArgument(source, replacement, wrapper) {
  const run = alphabetInScripts(source, name => name === wrapper);
  if (!run) return null;
  const {opening, closing = '', after, prefix} = run.atom;
  if (run.unbraced && !/^(?:\\(?:[A-Za-z]+|[{}|])|[-A-Za-z0-9+=<>!?:;,.*/()[\]|])$/.test(replacement)) return null;
  const leftSeparator = run.unbraced && /[A-Za-z]$/.test(opening) && /^[A-Za-z]/.test(replacement) ? ' ' : '';
  const rightSeparator = run.unbraced && /^\\[A-Za-z]+$/.test(replacement) && /^[A-Za-z]/.test(after) ? ' ' : '';
  return run.prefix + prefix + opening + leftSeparator + replacement + rightSeparator + closing + after + run.suffix;
}
