import {packageDeclarations, scientificPackageConfiguration} from './packages.mjs';
import {scientificMathAlphabets} from './math-symbols.mjs';
import {sourceStructure} from './source-structure.mjs';

const loadedFonts = new Map();
const pendingFonts = new Map();
let cachedAlphabets;
let fontManifest;

function alphabetProfile(preamble) {
  if (cachedAlphabets?.preamble === preamble) return cachedAlphabets;
  let article = false, changesMathStyle = false;
  for (const token of sourceStructure(preamble ?? '')) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') break;
    if (token.kind !== 'command') continue;
    if (token.topLevel && token.value === '\\documentclass')
      article = /^\s*(?:\[\s*10pt\s*\])?\s*\{article\}/.test(preamble.slice(token.end));
    if (/^\\(?:DeclareMathSizes|DeclareSymbolFont|SetSymbolFont|setmathfont|boldmath|mathversion)$/.test(token.value))
      changesMathStyle = true;
  }
  const configuration = scientificPackageConfiguration(preamble);
  const bmStock = packageDeclarations(preamble).every(load => load.name === 'bm' && !load.opaque && !load.optionsRaw);
  return cachedAlphabets = {preamble, eligible: article && !changesMathStyle, bmStock,
    commands: scientificMathAlphabets(configuration)};
}

function fontFiles(alphabet, style) {
  const name = alphabet?.face?.[alphabet.series];
  if (!name) return [];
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
  // This path covers an isolated alphabet run at the 10pt article sizes.
  // Nested scripts and custom math sizes keep their source.
  const atom = /^\s*(?:(\\(?:textstyle|displaystyle|scriptstyle|scriptscriptstyle))\s*)?\\(mathcal|mathscr|mathrsfs|mathbcal|mathbfcal|mathbfscr|mathbscr|bm|boldsymbol)\s*\{\s*([^{}]*?)\s*\}\s*$/.exec(latex);
  if (!atom) return null;
  const [, style, command, letters] = atom;
  const profile = alphabetProfile(preamble);
  if (!profile.eligible) return null;
  const alphabet = (commands ?? profile.commands).get(command);
  const boldMath = alphabet?.owner === 'bm';
  if (boldMath && !profile.bmStock) return null;
  if (alphabet?.scale !== 1) return null;
  const font = fontFiles(alphabet, style).map(file => loadedFonts.get(file))
    .find(face => face && hasGlyphs(face, letters));
  if (!font) return null;
  if (boldMath) return {command, editorCommand: 'mathnormal', variant: 'normal', ...font};
  const isScript = /(?:scr|rsfs)$/.test(command);
  return {command, editorCommand: isScript ? 'mathscr' : 'mathcal',
    variant: isScript ? 'script' : 'calligraphic', ...font};
}

function hasGlyphs(font, latex) {
  const tokens = latex.match(/\\[A-Za-z]+ ?|[A-Za-z0-9+=<>-]/g);
  return Boolean(tokens?.length && (!font.single || tokens.length === 1) && tokens.join('') === latex &&
    tokens.every(token => Object.hasOwn(font.glyphs, token.startsWith('\\')
      ? font.commands?.[token.trim().slice(1)] : (font.characters?.[token] ?? token))));
}
