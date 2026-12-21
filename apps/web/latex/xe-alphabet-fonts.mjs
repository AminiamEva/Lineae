import {packageDeclarations, scientificPackageConfiguration} from './packages.mjs';
import {mathSymbols, scientificMathAlphabets} from './math-symbols.mjs';
import {sourceStructure} from './source-structure.mjs';
import {readBoldMathDeclaration} from './environment-definitions.mjs';

const loadedFonts = new Map();
const pendingFonts = new Map();
let cachedAlphabets;
let fontManifest;

const alphabetRun = /^(?<prefix>(?:\s*(?<style>\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle)))?(?<before>[A-Za-z0-9\s]*))(?<opening>\\(?<command>mathcal|mathscr|mathrsfs|mathbcal|mathbfcal|mathbfscr|mathbscr|bm|boldsymbol|hm|heavysymbol)\s*\{\s*)(?<letters>[\s\S]*?)(?<closing>\s*\})(?<after>[A-Za-z0-9\s]*)$/;
const unbracedBold = /^(?<prefix>(?:\s*(?<style>\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle)))?(?<before>[A-Za-z0-9\s]*))(?<opening>\\(?<command>bm|boldsymbol|hm|heavysymbol)(?![A-Za-z])\s*)(?<letters>\\[A-Za-z]+|[A-Za-z0-9+=<>-])(?<after>[A-Za-z0-9\s]*)$/;
const operatorScripts = /^(?<base>[\s\S]+?\})(?<tail>\s*(?:\\(?:limits|nolimits|displaylimits)\s*)?(?:[_^]\s*(?:[A-Za-z0-9]|\{\s*[A-Za-z0-9]\s*\})\s*){1,2})$/;
const boldOperatorScripts = /^(?<operator>\\[A-Za-z]+)(?<tail>\s*(?:\\(?:limits|nolimits|displaylimits)\s*)?(?:[_^]\s*(?:[A-Za-z0-9]|\{\s*[A-Za-z0-9]\s*\})\s*){1,2})$/;

function uniqueScripts(tail) {
  const placements = tail.match(/[_^]/g);
  return new Set(placements).size === placements.length;
}

function alphabetInScripts(latex) {
  let inner = latex, prefix = '', suffix = '', depth = 0;
  for (let script; (script = /^(\s*[A-Za-z]\s*[_^]\s*\{)([\s\S]*)(\}\s*)$/.exec(inner));) {
    if (depth === 2) return null;
    prefix += script[1];
    inner = script[2];
    suffix = script[3] + suffix;
    depth++;
  }
  const postfix = !depth && operatorScripts.exec(inner)?.groups;
  if (postfix) {
    if (!uniqueScripts(postfix.tail)) return null;
    inner = postfix.base;
    suffix = postfix.tail;
  }
  const atom = alphabetRun.exec(inner)?.groups;
  if (atom) return {atom, prefix, suffix, depth, operatorLimits: Boolean(postfix)};
  const unbraced = unbracedBold.exec(inner)?.groups;
  return unbraced && {atom: unbraced, prefix, suffix, depth, unbraced: true};
}

function alphabetProfile(preamble) {
  if (cachedAlphabets?.preamble === preamble) return cachedAlphabets;
  let article = false, changesMathStyle = false;
  let allocatedFamilies = 0;
  const loads = packageDeclarations(preamble);
  const bmLoad = loads.find(load => load.name === 'bm' && load.scope === 'document' && !load.opaque);
  const aliases = new Map();
  let aliasesOpaque = false;
  for (const token of sourceStructure(preamble ?? '')) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') break;
    // Literal declarations are authoritative here only without conditional
    // execution, external source or competing macro definitions.
    if ((token.kind === 'command' || token.kind === 'definition') &&
      /^\\(?:if[A-Za-z]*|input|include|RequirePackageWithOptions|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|DeclareRobustCommand|AtBeginDocument)$/.test(token.value))
      aliasesOpaque = true;
    if (token.kind !== 'command') continue;
    if (token.topLevel && token.value === '\\documentclass')
      article = /^\s*(?:\[\s*10pt\s*\])?\s*\{article\}/.test(preamble.slice(token.end));
    if (token.value === '\\newfam') {
      if (token.topLevel) allocatedFamilies++;
      else changesMathStyle = true;
    }
    if (/^\\(?:DeclareMathSizes|DeclareMathVersion|DeclareMathAlphabet|SetMathAlphabet|DeclareSymbolFont|SetSymbolFont|setmathfont|boldmath|mathversion|scriptspace)$/.test(token.value))
      changesMathStyle = true;
    if (/^\\(?:bmdefine|hmdefine|DeclareBoldMathCommand)$/.test(token.value)) {
      const alias = bmLoad && token.topLevel && token.index >= bmLoad.to && readBoldMathDeclaration(preamble, token);
      if (!alias) aliasesOpaque = true;
      else if (mathSymbols.includes(alias.command) || /^(?:mathnormal|hm|heavysymbol)$/.test(alias.command))
        changesMathStyle = true;
      else aliases.set(alias.command, alias.body);
    }
  }
  const configuration = scientificPackageConfiguration(preamble);
  const bmStock = loads.every(load => load.name === 'bm' && !load.opaque && !load.optionsRaw);
  // Stock LaTeX owns four families. mathrsfs declares one more at load time.
  // Extra allocations with other providers require their own family contract.
  const familyBudget = allocatedFamilies === 0 ||
    (loads.length === 1 && loads[0].name === 'mathrsfs' && 4 + 1 + allocatedFamilies <= 16);
  return cachedAlphabets = {preamble, eligible: article && !changesMathStyle && familyBudget,
    bmStock, aliases: aliasesOpaque ? new Map() : aliases, commands: scientificMathAlphabets(configuration)};
}

function fontFiles(alphabet, style) {
  const name = alphabet?.face?.[alphabet.series];
  if (!name) return [];
  if (name === 'urwchancal' && alphabet.scale === 1.15) return ['urwchancal-115'];
  const size = style === '\\scriptstyle' ? '7' : style === '\\scriptscriptstyle' ? '5' : '10';
  if (alphabet.owner === 'bm') return ['cmmib', 'cmbx', 'cmbsy'].map(face => face + size);
  return [name === 'rsfs' ? name + size : name];
}

export async function loadXeAlphabetFonts(preamble) {
  if (!globalThis.MathfieldElement?.prototype.lineaeXeAlphabetRendering || !globalThis.FontFace) return;
  const {commands, eligible} = alphabetProfile(preamble);
  if (!eligible || !commands.size) return;
  const directory = new URL('assets/fonts/xe-alphabets/', document.baseURI);
  fontManifest ??= fetch(new URL('metrics.json', directory)).then(response =>
    response.ok ? response.json() : null).catch(() => null);
  const fontData = await fontManifest;
  if (!fontData) {
    fontManifest = null;
    return;
  }
  const files = new Set([...commands.values()].flatMap(alphabet => [
    ...fontFiles(alphabet), ...fontFiles(alphabet, '\\scriptstyle'), ...fontFiles(alphabet, '\\scriptscriptstyle'),
  ]));
  if (commands.get('bm')?.face) {
    for (const style of ['display', 'text', 'script', 'scriptscript']) files.add('cmex-pmb-' + style);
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

export function verifiedXeAlphabet(latex, preamble, commands) {
  // A single scoped alphabet run in a 10pt article. Bold atoms can also
  // sit beside ordinary identifiers and numbers without changing their class.
  const run = alphabetInScripts(latex);
  if (!run) {
    const alias = /^(?<before>[A-Za-z0-9\s]*)\\(?<name>[A-Za-z]+)(?<after>[A-Za-z0-9\s]*)$/.exec(latex)?.groups;
    if (!alias) return null;
    const {before, name, after} = alias;
    const body = alphabetProfile(preamble).aliases.get(name);
    if (!body || /[{}]/.test(body)) return null;
    const projected = verifiedXeAlphabet(before + '\\bm{' + body + '}' + after, preamble, commands);
    if (!projected) return null;
    return {...projected, aliasProjection: before + '\\' + projected.editorCommand + '{' + body + '}' + after};
  }
  const {atom, depth, operatorLimits} = run;
  const {style, before, command, letters, after} = atom;
  const nested = depth > 0;
  if (nested && (style || before.trim() || after.trim())) return null;
  const profile = alphabetProfile(preamble);
  if (!profile.eligible) return null;
  const alphabet = (commands ?? profile.commands).get(command);
  const boldMath = alphabet?.owner === 'bm';
  if (boldMath && !profile.bmStock) return null;
  const adjacent = Boolean(before.trim() || after.trim());
  if (adjacent && (!boldMath || (style && style !== '\\textstyle' && style !== '\\displaystyle'))) return null;
  if (alphabet?.scale !== 1 && !(alphabet?.face?.family === 'urwchancal' && alphabet.scale === 1.15)) return null;
  const mathStyle = nested ? (depth === 1 ? '\\scriptstyle' : '\\scriptscriptstyle') : style;
  const faces = fontFiles(alphabet, mathStyle).map(file => loadedFonts.get(file)).filter(Boolean);
  const inside = boldMath && !nested && !operatorLimits && !adjacent && !/^\\script/.test(style ?? '')
    && boldOperatorScripts.exec(letters)?.groups;
  let font = faces.find(face => hasGlyphs(face, letters)) ??
    (boldMath ? boldExpression(faces, letters) ?? (!nested && overprintedOperator(letters, style)) : null);
  if (!font && inside && uniqueScripts(inside.tail)) {
    const operator = overprintedOperator(inside.operator, style);
    const scriptFaces = fontFiles(alphabet, '\\scriptstyle').map(file => loadedFonts.get(file));
    if (operator && scriptFaces.every(Boolean))
      font = {...operator, scriptFont: {...mergeBoldFaces(scriptFaces), variant:'normal'}};
  }
  if (!font) return null;
  if (operatorLimits && (!font.overprint || adjacent || /^\\script/.test(style ?? ''))) return null;
  if (boldMath) return {command, style, editorCommand: 'mathnormal', variant: 'normal', adjacent, nested,
    operatorLimits: operatorLimits || Boolean(font.scriptFont), ...font};
  const isScript = /(?:scr|rsfs)$/.test(command);
  return {command, style, nested, editorCommand: isScript ? 'mathscr' : 'mathcal',
    variant: isScript ? 'script' : 'calligraphic', ...font};
}

function hasGlyphs(font, latex) {
  const tokens = latex.match(/\\[A-Za-z]+ ?|[A-Za-z0-9+=<>-]/g);
  return Boolean(tokens?.length && (!font.single || tokens.length === 1) && tokens.join('') === latex &&
    tokens.every(token => Object.hasOwn(font.glyphs, token.startsWith('\\')
      ? font.commands?.[token.trim().slice(1)] : (font.characters?.[token] ?? token))));
}

function overprintedOperator(latex, style) {
  const mode = style?.slice(1).replace(/style$/, '') ?? 'text';
  const face = loadedFonts.get('cmex-pmb-' + mode);
  if (!face || !/^\\[A-Za-z]+$/.test(latex) || !Object.hasOwn(face.commands, latex.slice(1))) return null;
  const displayFont = style ? null : loadedFonts.get('cmex-pmb-display');
  if (!style && !displayFont) return null;
  return {...face, overprint: true, displayFont};
}

function boldExpression(faces, latex) {
  const source = latex.match(/\\[A-Za-z]+|[A-Za-z0-9+=<>-]/g);
  if (!source || source.length < 2 || source.join('') !== latex.replace(/\s/g, '')) return null;
  const isOperator = token => /^[+=<>-]$/.test(token) ||
    faces.some(face => /^(?:bin|rel)$/.test(face.classes?.[token.slice(1)] ?? ''));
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
  const glyphs = {}, glyphFamilies = {}, kerning = {}, classes = {}, commands = {};
  for (const face of faces) {
    Object.assign(kerning, face.kerning);
    Object.assign(classes, face.classes);
    Object.assign(commands, face.commands);
    for (const [glyph, dimensions] of Object.entries(face.glyphs)) {
      glyphs[glyph] = dimensions;
      glyphFamilies[glyph] = face.name;
    }
  }
  return {name: [...faces].map(face => face.name).join(', '), glyphs, glyphFamilies, kerning, classes, commands};
}

export function replaceXeAlphabetAtom(source, edited) {
  // MathLive may drop the variant when a selected symbol is replaced.
  // Only reattach the owner's command if both neighboring runs match.
  const run = alphabetInScripts(source);
  if (!run) return null;
  const {atom: original, depth} = run;
  if (!depth && !/^(?:bm|boldsymbol|hm|heavysymbol)$/.test(original.command)) return null;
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
  return replaceXeAlphabetArgument(source, replacement);
}

export function replaceXeAlphabetArgument(source, replacement) {
  const run = alphabetInScripts(source);
  if (!run) return null;
  const {opening, closing = '', after, prefix} = run.atom;
  if (run.unbraced && !/^(?:\\[A-Za-z]+|[A-Za-z0-9+=<>-])$/.test(replacement)) return null;
  const leftSeparator = run.unbraced && /[A-Za-z]$/.test(opening) && /^[A-Za-z]/.test(replacement) ? ' ' : '';
  const rightSeparator = run.unbraced && /^\\[A-Za-z]+$/.test(replacement) && /^[A-Za-z]/.test(after) ? ' ' : '';
  return run.prefix + prefix + opening + leftSeparator + replacement + rightSeparator + closing + after + run.suffix;
}
