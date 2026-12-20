import {scientificPackageConfiguration} from './packages.mjs';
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
    if (/^\\(?:DeclareMathSizes|setmathfont|boldmath|mathversion)$/.test(token.value)) changesMathStyle = true;
  }
  const configuration = scientificPackageConfiguration(preamble);
  return cachedAlphabets = {preamble, eligible: article && !changesMathStyle,
    commands: scientificMathAlphabets(configuration)};
}

function fontFile(alphabet) {
  const name = alphabet?.face?.[alphabet.series];
  return name === 'rsfs' ? 'rsfs10' : name;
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
  const files = new Set([...commands.values()].map(fontFile));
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
  // The first enabled path covers an isolated alphabet run at the 10pt
  // article text size. Nested styles and differently sized boxes stay Raw.
  const atom = /^\s*\\(mathcal|mathscr|mathrsfs|mathbcal|mathbfcal|mathbfscr|mathbscr)\s*\{\s*([A-Za-z]+)\s*\}\s*$/.exec(latex);
  if (!atom) return null;
  const [, command, letters] = atom;
  const profile = alphabetProfile(preamble);
  if (!profile.eligible) return null;
  const alphabet = (commands ?? profile.commands).get(command);
  const file = fontFile(alphabet);
  if (alphabet?.scale !== 1 || !loadedFonts.has(file)) return null;
  const font = loadedFonts.get(file);
  if (![...letters].every(letter => Object.hasOwn(font.glyphs, letter))) return null;
  const isScript = /(?:scr|rsfs)$/.test(command);
  return {command, editorCommand: isScript ? 'mathscr' : 'mathcal',
    variant: isScript ? 'script' : 'calligraphic', ...font};
}
