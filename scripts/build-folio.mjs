import {build} from 'esbuild';
import {access, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {buildProjectZip} from '../apps/web/src/editor/project-zip.mjs';

const web = 'apps/web/';
const portable = process.argv.includes('--portable');
try {
  await access(web + 'vendor/mathlive/mathlive.min.js');
} catch {
  throw new Error('Install the Lineae math runtime with npm run vendor:mathlive before building Folio.');
}
const {metafile} = await build({
  entryPoints:[web + 'folio/app.mjs'],
  outfile:web + 'folio/folio.js',
  platform:'browser', format:'iife', bundle:true,
  loader:{'.otf':'binary'}, metafile:portable, logLevel:'info',
});
const text = path => readFile(path, 'utf8');
// Under file: a browser can give sibling font URLs separate opaque origins.
// Register the same WOFF2 bytes locally before the first MathLive field.
const fontDir = web + 'vendor/mathlive/fonts/';
const families = new Set();
let css = ':root{--ML__static-fonts:1}\n';
for (const file of (await readdir(fontDir)).sort()) {
  if (!file.endsWith('.woff2')) continue;
  const [family, face] = file.split('-');
  families.add(family);
  const data = (await readFile(fontDir + file)).toString('base64');
  css += '@font-face{font-family:"' + family + '";font-weight:' + (face.includes('Bold') ? 'bold' : 'normal') +
    ';font-style:' + (face.includes('Italic') ? 'italic' : 'normal') +
    ';src:url(data:font/woff2;base64,' + data + ') format("woff2")}\n';
}
if (!families.has('KaTeX_Main')) throw new Error('Missing MathLive fonts');

// Register the same Computer Modern and Fandol faces on the web, file and
// standalone paths. Keep weights, the optical size adjustments and mappings
// in the shipping stylesheet rather than maintaining another copy of them.
const rules = await text(web + 'pages.css');
const faces = new Set();
for (const [rule] of rules.matchAll(/@font-face\s*\{[^{}]*\}/g)) {
  const file = /url\("\.\/(assets\/fonts\/[^"]+)"\)/.exec(rule)?.[1];
  if (!file || !/\/(?:computer-modern\/lineae-[\w-]+\.otf|fandol\/FandolSong-(?:Regular|Bold)\.woff2|latin-modern\/lmroman[56]-regular\.otf)$/.test(file)) continue;
  const data = (await readFile(web + file)).toString('base64');
  const format = file.endsWith('.woff2') ? 'woff2' : 'otf';
  css += rule.replace('./' + file, 'data:font/' + format + ';base64,' + data) + '\n';
  faces.add(/font-family:\s*"([^"]+)"/.exec(rule)[1]);
}
for (const face of ['FandolSong', 'Lineae Math Italic 10', 'Lineae Roman 12', 'Latin Modern Roman 6'])
  if (!faces.has(face)) throw new Error('Missing Folio typeface: ' + face);
await writeFile(web + 'folio/fonts.css', css);
if (portable) await pack(Object.keys(metafile.inputs));

async function pack(inputs) {
  const entries = [];
  const copy = async (path, name = path) => entries.push([name, new Blob([await readFile(path)])]);
  for (const path of ['folio/folio.js', 'folio/folio.css', 'folio/formula.css', 'folio/focus.css',
    'assets/brand/lineae-icon.svg', 'assets/brand/theme.css', 'vendor/mathlive/mathlive.min.js'])
    await copy(web + path, path);

  entries.push(['folio/fonts.css', css]);
  const html = await text(web + 'folio/index.html');
  entries.push(['index.html', html.replace('<head>', '<head>\n<base href="./folio/">')]);

  await copy(web + 'assets/fonts/computer-modern/LICENSE.txt', 'licenses/Computer-Modern.txt');
  for (const name of ['README', 'LICENSE'])
    await copy(web + 'assets/fonts/fandol/' + name + '.txt', 'licenses/Fandol-' + name + '.txt');
  await copy('LICENSE');
  const packages = new Set();
  for (const input of inputs) {
    const name = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)?.[1];
    if (name) packages.add(name);
  }
  // The distributed opentype.js module already embeds these two dependencies.
  if (packages.has('opentype.js')) {
    packages.add('tiny-inflate');
    packages.add('string.prototype.codepointat');
  }
  for (const name of [...packages].sort()) {
    const file = name === 'string.prototype.codepointat' ? 'LICENSE-MIT.txt' : 'LICENSE';
    await copy('node_modules/' + name + '/' + file, 'licenses/' + name + '.txt');
  }
  // The permission grant in MathLive v0.108.0 is the same MIT text.
  const mit = await text('node_modules/opentype.js/LICENSE');
  const ofl = await text(web + 'assets/fonts/computer-modern/LICENSE.txt');
  const grant = mit.indexOf('Permission is hereby granted');
  const terms = ofl.indexOf('SIL OPEN FONT LICENSE Version 1.1');
  if (grant < 0 || terms < 0) throw new Error('Missing licence text');
  entries.push(['licenses/MathLive.txt', 'MathLive 0.108.0 with Lineae modifications\n' +
    'https://github.com/arnog/mathlive/blob/v0.108.0/LICENSE.txt\n' +
    'Copyright (c) 2017 - present Arno Gourdol. All rights reserved.\n\n' + mit.slice(grant)]);
  entries.push(['licenses/KaTeX-fonts.txt', 'Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)\n' +
    'Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),\n' +
    'with Reserved Font Names ' + [...families].join(', ') + '.\n\n' + ofl.slice(terms)]);
  const latin = web + 'assets/fonts/latin-modern/';
  entries.push(['licenses/Latin-Modern.txt', inputs.filter(path => path.startsWith(latin)).join('\n') +
    '\nCopyright 2003, 2009 B. Jackowski and J. M. Nowacki (on behalf of TeX users groups).\n\n' +
    await text(latin + 'LICENSE.txt')]);

  await mkdir('artifacts/native-tex', {recursive:true});
  const archive = await buildProjectZip(entries);
  await writeFile('artifacts/native-tex/Lineae-Folio.zip', new Uint8Array(await archive.arrayBuffer()));
  await writeFile('artifacts/native-tex/Lineae-Folio.html', await standalone(html, entries));
}

// Keep both classic scripts deferred and in their original order. A data URL
// also avoids reinterpreting embedded HTML, comments or closing script tags.
async function standalone(html, entries) {
  const assets = new Map();
  const notices = [];
  const mime = {js:'text/javascript', css:'text/css', svg:'image/svg+xml'};
  for (const [path, data] of entries) {
    if (path === 'index.html' || path === 'folio/fonts.css') continue;
    if (path === 'LICENSE' || path.startsWith('licenses/')) {
      notices.push(path + '\n\n' + (typeof data === 'string' ? data : await data.text()));
      continue;
    }
    const type = mime[path.split('.').at(-1)];
    const bytes = Buffer.from(typeof data === 'string' ? data : await data.arrayBuffer());
    const relative = path.startsWith('folio/') ? './' + path.slice('folio/'.length) : '../' + path;
    assets.set(relative, 'data:' + type + ';charset=utf-8;base64,' + bytes.toString('base64'));
  }
  const licenses = notices.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  // The font data are already encoded. A second data URL around the entire
  // stylesheet forces the browser to parse an enormous URL at startup.
  return html
    .replace('<link rel="stylesheet" href="./fonts.css">', () => '<style>' + css + '</style>')
    .replace(/\b(src|href)="([^"]+)"/g, (_, attr, path) => {
      if (!assets.has(path)) throw new Error('Missing standalone resource: ' + path);
      return attr + '="' + assets.get(path) + '"';
    })
    .replace('</body>', () => '<template id="licenses"><pre>' + licenses + '</pre></template>\n</body>');
}
