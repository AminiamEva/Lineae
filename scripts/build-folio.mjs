import {build} from 'esbuild';
import opentype from 'opentype.js';
import {resolve,dirname} from 'node:path';
import {access, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {buildProjectZip} from '../apps/web/src/editor/project-zip.mjs';

const web = 'apps/web/';
const native = process.argv.includes('--native');
const portable = native || process.argv.includes('--portable');
try {
  await access(web + 'vendor/mathlive/mathlive.min.js');
} catch {
  throw new Error('Install the Lineae math runtime with npm run vendor:mathlive before building Folio.');
}
// Keep font parsing out of the editor. FandolHei and FandolSong have
// the same Han cmap except for 訁, present in regular Song only.
const regular=await readFile(web+'assets/fonts/fandol/FandolHei-Regular.otf');
const cmap=opentype.parse(regular.buffer.slice(regular.byteOffset,regular.byteOffset+regular.length)).tables.cmap.glyphIndexMap;
const covered=Object.keys(cmap).map(Number).filter(n=>n>=0x3400&&n<=0x9fff&&cmap[n]);
const {metafile} = await build({
  entryPoints:[web + 'folio/app.mjs'],
  outfile:web + 'folio/folio.js',
  platform:'browser', format:'iife', bundle:true,
  define:{LINEAE_FANDOL_HAN:JSON.stringify(String.fromCodePoint(...covered)+'訁')},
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
// The embedded editor uses the same math selection controls. Include only
// their rules, since the main application stylesheet also lays out the body.
for (const [rule] of rules.matchAll(/^\.(?:math-float-toolbar|mft-)[^{}]*\{[^{}]*\}/gm))
  css += rule + '\n';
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
  for (const path of ['folio/folio.js', 'assets/ui/source-code.css', 'folio/folio.css', 'folio/formula.css', 'folio/xe-table-tools.css', 'folio/focus.css', 'folio/find.css',
    'assets/brand/lineae-icon.svg', 'assets/brand/theme.css', 'vendor/mathlive/mathlive.min.js'])
    await copy(web + path, path);

  entries.push(['folio/fonts.css', css]);
  const html = await text(web + 'folio/index.html');
  entries.push(['index.html', html.replace('<head>', '<head>\n<base href="./folio/">')]);

  await copy(web + 'assets/fonts/computer-modern/LICENSE.txt', 'licenses/Computer-Modern.txt');
  for (const name of ['README', 'LICENSE'])
    await copy(web + 'assets/fonts/fandol/' + name + '.txt', 'licenses/Fandol-' + name + '.txt');
  await copy('LICENSE');
  await copy(web + 'src/typesetting/rtex/upstream/LICENSE','licenses/rtex-renderer.txt');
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
  if(native)await nativeArchive(html,entries);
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

// Windows research build. Use the existing Lineae distribution and runtime
// packages with their notices. Never include a user's TeX tree or browser data.
async function nativeArchive(html,entries){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Expected Windows x64.');
  await import('./install-pdfjs.mjs');
  const resources='apps/desktop/src-tauri/resources/rtex';
  const source=process.env.LINEAE_RTEX_PATH?resolve(dirname(process.env.LINEAE_RTEX_PATH),'..'):resources;
  await access(resolve(source,'bin','rtex.exe'));
  await access(resolve(source,'LICENSE'));
  const files=[[web+'folio/index.html',html]];
  for(const [name,content] of entries){
    if(name==='index.html')continue;
    files.push([name.startsWith('licenses/')||name==='LICENSE'?name:web+name,content]);
  }
  const include=async(path,name=path)=>files.push([name,new Blob([await readFile(path)])]);
  for(const name of ['scripts/folio-native.mjs','scripts/folio-rtex-host.mjs',web+'folio/native-session.mjs',
    web+'src/typesetting/rtex/frame-stream.mjs',web+'src/typesetting/rtex/page-deltas.mjs',web+'src/project/paths.mjs'])
    await include(name);
  async function tree(path,name=path){
    for(const item of await readdir(path,{withFileTypes:true})){
      if(item.name.startsWith('.'))continue;
      const key=name+'/'+item.name,child=resolve(path,item.name);
      if(item.isFile())await include(child,key);
      else if(item.isDirectory())await tree(child,key);
    }
  }
  for(const name of ['playwright','playwright-core'])await tree('node_modules/'+name);
  await tree(web+'vendor/pdfjs');
  await include(resolve(source,'LICENSE'),resources+'/LICENSE');
  await tree(resolve(source,'bin'),resources+'/bin');
  await tree(resolve(source,'share'),resources+'/share');
  files.push(['Lineae-Folio.cmd',[
    '@echo off','setlocal','cd /d "%~dp0"',
    'set "LINEAE_RTEX_PATH="','set "LINEAE_PLAYWRIGHT_ROOT="','set "RTEX_TEXDIR="',
    'node "%~dp0scripts\\folio-native.mjs"','if errorlevel 1 pause',''
  ].join('\r\n')]);
  files.push(['README.txt',[
    'Lineae Folio / Windows x64',
    'Extract the entire folder. Run Lineae-Folio.cmd. Keep the launcher open during editing.',
    'Requires Node.js 20+, LuaLaTeX and kpsewhich on PATH, and Chromium for the included Playwright.',
    'If Chromium is missing, run node node_modules/playwright/cli.js install chromium once.',
    'Only trust documents you are willing to execute locally. Declining leaves Draft available.',
    'Exports are saved under Downloads\\Lineae. PDF requires the current converged LuaLaTeX layout.',
    'The footer switches between the approximate Draft and LuaLaTeX. A pending page is provisional.',
    'Use Source for commands without a unique visual target. No third-party server is required.',''
  ].join('\r\n')]);
  const zip=await buildProjectZip(files);
  await writeFile('artifacts/native-tex/Lineae-Folio-Windows-x64.zip',new Uint8Array(await zip.arrayBuffer()));
}
