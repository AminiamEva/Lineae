import {packageDeclarations, scientificPackageConfiguration} from './packages.mjs';
import {scientificMathAlphabets} from './math-symbols.mjs';
import {sourceStructure} from './source-structure.mjs';

const loadedFonts = new Map();
const pendingFonts = new Map();
let cachedAlphabets;
let fontManifest;

const alphabetRun = /^(?<prefix>(?:\s*(?<style>\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle)))?(?<before>[A-Za-z0-9\s]*))(?<opening>\\(?<command>mathcal|mathscr|mathrsfs|mathbcal|mathbfcal|mathbfscr|mathbscr|bm|boldsymbol|hm|heavysymbol)\s*\{\s*)(?<letters>[^{}]*?)(?<closing>\s*\})(?<after>[A-Za-z0-9\s]*)$/;

function alphabetProfile(preamble) {
  if (cachedAlphabets?.preamble === preamble) return cachedAlphabets;
  let article = false, changesMathStyle = false;
  let allocatedFamilies = 0;
  for (const token of sourceStructure(preamble ?? '')) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') break;
    if (token.kind !== 'command') continue;
    if (token.topLevel && token.value === '\\documentclass')
      article = /^\s*(?:\[\s*10pt\s*\])?\s*\{article\}/.test(preamble.slice(token.end));
    if (token.value === '\\newfam') {
      if (token.topLevel) allocatedFamilies++;
      else changesMathStyle = true;
    }
    if (/^\\(?:DeclareMathSizes|DeclareMathVersion|DeclareMathAlphabet|SetMathAlphabet|DeclareSymbolFont|SetSymbolFont|setmathfont|boldmath|mathversion)$/.test(token.value))
      changesMathStyle = true;
  }
  const configuration = scientificPackageConfiguration(preamble);
  const loads = packageDeclarations(preamble);
  const bmStock = loads.every(load => load.name === 'bm' && !load.opaque && !load.optionsRaw);
  // Stock LaTeX owns four families. mathrsfs declares one more at load time.
  // Extra allocations with other providers require their own family contract.
  const familyBudget = allocatedFamilies === 0 ||
    (loads.length === 1 && loads[0].name === 'mathrsfs' && 4 + 1 + allocatedFamilies <= 16);
  return cachedAlphabets = {preamble, eligible: article && !changesMathStyle && familyBudget,
    bmStock, commands: scientificMathAlphabets(configuration)};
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
  const atom = alphabetRun.exec(latex)?.groups;
  if (!atom) return null;
  const {style, before, command, letters, after} = atom;
  const profile = alphabetProfile(preamble);
  if (!profile.eligible) return null;
  const alphabet = (commands ?? profile.commands).get(command);
  const boldMath = alphabet?.owner === 'bm';
  if (boldMath && !profile.bmStock) return null;
  const adjacent = Boolean(before.trim() || after.trim());
  if (adjacent && (!boldMath || (style && style !== '\\textstyle' && style !== '\\displaystyle'))) return null;
  if (alphabet?.scale !== 1 && !(alphabet?.face?.family === 'urwchancal' && alphabet.scale === 1.15)) return null;
  const font = fontFiles(alphabet, style).map(file => loadedFonts.get(file))
    .find(face => face && hasGlyphs(face, letters));
  if (!font) return null;
  if (boldMath) return {command, style, editorCommand: 'mathnormal', variant: 'normal', adjacent, ...font};
  const isScript = /(?:scr|rsfs)$/.test(command);
  return {command, style, editorCommand: isScript ? 'mathscr' : 'mathcal',
    variant: isScript ? 'script' : 'calligraphic', ...font};
}

function hasGlyphs(font, latex) {
  const tokens = latex.match(/\\[A-Za-z]+ ?|[A-Za-z0-9+=<>-]/g);
  return Boolean(tokens?.length && (!font.single || tokens.length === 1) && tokens.join('') === latex &&
    tokens.every(token => Object.hasOwn(font.glyphs, token.startsWith('\\')
      ? font.commands?.[token.trim().slice(1)] : (font.characters?.[token] ?? token))));
}

export function replaceXeBoldAtom(source, edited) {
  // MathLive may drop the variant when a selected symbol is replaced.
  // Only reattach the owner's command if both neighboring runs match.
  const original = alphabetRun.exec(source)?.groups;
  if (!original || !/^(?:bm|boldsymbol|hm|heavysymbol)$/.test(original.command)) return null;
  const {prefix: before, opening, closing, after} = original;
  const prefix = before.replace(/\s/g, '');
  const suffix = after.replace(/\s/g, '');
  const value = edited.replace(/\s/g, '');
  if (!value.startsWith(prefix) || !value.endsWith(suffix) || value.length <= prefix.length + suffix.length)
    return null;
  const replacement = value.slice(prefix.length, value.length - suffix.length);
  return before + opening + replacement + closing + after;
}
