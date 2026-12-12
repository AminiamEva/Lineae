import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, posix} from 'node:path';
import {
  graphicsAssetFormat, graphicsReferenceConfiguration, literalGraphicsReferences,
  resolveGraphicsReference,
} from '../apps/web/src/project/reference-paths.mjs';
import * as assets from '../apps/web/src/editor/project-assets.js';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseImageBlock, serializeImage} from '../apps/web/latex/images.mjs';

const graphicx = '\\documentclass{article}\n\\usepackage{graphicx}\n';
const blob = (type = 'image/png') => new Blob(['asset'], {type});
const remember = entries => {
  assets.clearProjectAssets();
  const files = new Map();
  for (const [path, type] of entries) {
    const file = blob(type);
    files.set(path, file);
    assets.rememberAsset(path, file);
  }
  return files;
};
const resolve = (reference, options) =>
  resolveGraphicsReference(reference, {
    ...options, assets: options.assets ?? new Map(assets.projectAssets()),
  });

test('extensionless reference takes the first declared extension that exists', () => {
  remember([['figures/a.png']]);
  const config = graphicsReferenceConfiguration(graphicx, {ownerPath: 'main.tex'});
  const result = resolve('figures/a', {config});
  assert.equal(result.status, 'resolved');
  assert.equal(result.path, 'figures/a.png');
  assert.equal(result.rule.type, 'bmp');
});

test('multiple candidates without a usable extension order stay ambiguous', () => {
  remember([['figures/a.png'], ['figures/a.jpg']]);
  const legacy = assets.resolveGraphicsAsset('figures/a');
  assert.equal(legacy.status, 'ambiguous');
  assert.equal(assets.resolveImageAsset('figures/a'), null);
  const dynamic = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '\\DeclareGraphicsExtensions{\\dynamicextensions}\n', {ownerPath: 'main.tex'});
  assert.equal(dynamic.extensionsDynamic, true);
  const result = resolve('figures/a', {config: dynamic});
  assert.equal(result.status, 'ambiguous');
});

test('explicit extension wins and unknown dots fall back through the extension list', () => {
  remember([['figures/a.pdf', 'application/pdf'], ['figures/a.png'],
    ['plots/my figure.v1.2.png']]);
  const config = graphicsReferenceConfiguration(graphicx, {ownerPath: 'main.tex'});
  assert.equal(resolve('figures/a', {config}).path, 'figures/a.pdf');
  assert.equal(resolve('figures/a.png', {config}).path, 'figures/a.png');
  const dotted = resolve('plots/my figure.v1.2', {config});
  assert.equal(dotted.status, 'resolved');
  assert.equal(dotted.path, 'plots/my figure.v1.2.png');
});

test('DeclareGraphicsExtensions changes the order used for a shared stem', () => {
  remember([['figures/a.png'], ['figures/a.jpg']]);
  const config = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '\\DeclareGraphicsExtensions{.jpg,.png}\n', {ownerPath: 'main.tex'});
  assert.equal(resolve('figures/a', {config}).path, 'figures/a.jpg');
});

test('extension order is outer and graphicspath directory order is inner', () => {
  remember([['d1/x.jpg'], ['d2/x.png']]);
  const config = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '\\graphicspath{{d1/}{d2/}}\n', {ownerPath: 'main.tex'});
  assert.equal(resolve('x', {config}).path, 'd2/x.png');
  remember([['d1/x.png'], ['d2/x.png']]);
  assert.equal(resolve('x', {config}).path, 'd1/x.png');
  remember([['x.jpg'], ['d1/x.png']]);
  assert.equal(resolve('x', {config}).path, 'd1/x.png');
});

test('commented and non-literal graphics declarations are not guessed', () => {
  const commented = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '% \\graphicspath{{secret/}}\n\\begin{document}\n', {ownerPath: 'main.tex'});
  assert.deepEqual(commented.graphicspath, []);
  const dynamic = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\graphicspath{\\dynpath}\n',
    {ownerPath: 'main.tex'});
  assert.equal(dynamic.graphicspathDynamic, true);
  remember([['figures/a.png']]);
  assert.equal(resolve('a', {config: dynamic}).status, 'pending');
  const malformed = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\graphicspath{/figures}\n',
    {ownerPath: 'main.tex'});
  assert.equal(malformed.graphicspathDynamic, true);
});

test('owner file outside the project root and multiple graphicspath entries', () => {
  remember([['book/figures/local.png'], ['book/alt/other.jpg'], ['root.png']]);
  const preamble = '\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '\\graphicspath{{figures/}{alt/}}\n';
  const config = graphicsReferenceConfiguration(preamble, {ownerPath: 'book/ch.tex'});
  assert.deepEqual(config.searchDirectories, ['book', 'book/figures', 'book/alt']);
  const local = resolve('local', {ownerPath: 'book/ch.tex', config});
  assert.equal(local.status, 'resolved');
  assert.equal(local.path, 'book/figures/local.png');
  const other = resolve('other', {ownerPath: 'book/ch.tex', config});
  assert.equal(other.path, 'book/alt/other.jpg');
  assert.equal(resolve('root', {ownerPath: 'book/ch.tex', config}).status, 'missing');
});

test('DeclareGraphicsRule type and grffile-style names keep driver checks', () => {
  remember([['figures/a.foo'], ['figures/a.webp', 'image/webp'], ['figures/a.pdf', 'application/pdf']]);
  const config = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{grffile}\n' +
    '\\DeclareGraphicsRule{.foo}{bmp}{.foo}{}\n', {ownerPath: 'main.tex'});
  assert.equal(config.grffile, true);
  const custom = resolve('figures/a.foo', {config});
  assert.equal(custom.status, 'resolved');
  assert.equal(custom.rule.type, 'bmp');
  assert.equal(graphicsAssetFormat(custom.path, {config}).xetexLoadable, true);
  const webp = resolve('figures/a.webp', {config});
  assert.equal(webp.status, 'unsupported');
  const format = graphicsAssetFormat(webp.path, {mime: 'image/webp', config});
  assert.equal(format.browserDecodable, true);
  assert.equal(format.xetexLoadable, false);
  const pdf = graphicsAssetFormat('figures/a.pdf', {mime: 'application/pdf', config});
  assert.equal(pdf.browserDecodable, false);
  assert.equal(pdf.xetexLoadable, true);
});

test('explicit non-XeTeX graphics drivers stay unsupported without rewriting', () => {
  remember([['figures/a.png']]);
  const config = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage[pdftex]{graphicx}\n\\graphicspath{{figures/}}\n',
    {ownerPath: 'main.tex'});
  assert.equal(config.driver, 'pdftex');
  assert.equal(config.supported, false);
  assert.deepEqual(config.graphicspath, ['figures/']);
  assert.equal(resolve('a', {config}).status, 'unsupported');
});

test('missing and dynamic references never reach the asset layer as success', () => {
  remember([]);
  const config = graphicsReferenceConfiguration(
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\graphicspath{{figures/}}\n',
    {ownerPath: 'main.tex'});
  const missing = assets.resolveGraphicsAsset('figures/missing', {config});
  assert.equal(missing.status, 'missing');
  assert.equal(missing.file, null);
  const dynamic = assets.resolveGraphicsAsset('\\asydir gr004.pdf', {config});
  assert.equal(dynamic.status, 'pending');
  assert.equal(dynamic.file, null);
  const absolute = assets.resolveGraphicsAsset('/tmp/a.png', {config});
  assert.equal(absolute.status, 'missing');
  assert.equal(absolute.reason, 'absolute');
});

test('literal graphics references expose includegraphics and epsfig file keys', () => {
  const refs = [...literalGraphicsReferences(
    '\\includegraphics[width=2cm]{a b.v1.png}\n' +
    '\\epsfig{file=figs/a.eps,width=2cm}\n' +
    '\\includegraphics{\\dynamic}\\includegraphics{figs/b}\n')];
  assert.deepEqual(refs, [
    {command: 'includegraphics', path: 'a b.v1.png'},
    {command: 'epsfig', path: 'figs/a.eps'},
    {command: 'includegraphics', path: 'figs/b'},
  ]);
});

test('epsfig maps only its legacy graphics keys and keeps export bytes', () => {
  const source = '\\epsfig{figure=figs/my image.v1.2.eps,width=0.5\\textwidth}';
  const node = parseImageBlock(source);
  assert.equal(node.type, 'documentImage');
  assert.equal(node.attrs.path, 'figs/my image.v1.2.eps');
  assert.equal(node.attrs.width, '0.5\\textwidth');
  assert.equal(node.attrs.epsfig, true);
  assert.equal(serializeImage(node.attrs), source);
  node.attrs.width = '3cm';
  assert.equal(serializeImage(node.attrs), '\\epsfig{figure=figs/my image.v1.2.eps,width=3cm}');
  assert.equal(importBlocks(source)[0].type, 'documentImage');
  assert.equal(serialize(importBlocks(source)[0]), source);
  for (const raw of [
    '\\epsfig{file=a.eps,bb=0 0 10 10}',
    '\\epsfig{file=\\dynamic.eps}',
    '\\epsfig{file=}',
  ]) {
    const nodes = importBlocks(raw);
    assert.equal(nodes[0].type, 'raw', raw);
    assert.equal(serialize(nodes[0]), raw);
  }
});

test('grffile names in figures and standalone graphics keep export bytes', () => {
  const standalone = '\\includegraphics[width=3cm]{figs/my figure.v1.2.png}';
  const node = importBlocks(standalone)[0];
  assert.equal(node.type, 'documentImage');
  assert.equal(node.attrs.path, 'figs/my figure.v1.2.png');
  assert.equal(serialize(node).trimEnd(), standalone);
  const figure = '\\begin{figure}[H]\n\\centering\n' +
    '\\includegraphics[width=3cm]{figs/my figure.v1.2.png}\n\\caption{Spaced}\\end{figure}';
  const float = importBlocks(figure)[0];
  assert.equal(float.type, 'documentImage');
  assert.equal(float.attrs.path, 'figs/my figure.v1.2.png');
  assert.equal(serialize(float), figure);
});

test('graphics path and extension rules agree with a real XeLaTeX .log when available', {
  skip: (() => {
    try { execFileSync('xelatex', ['--version'], {stdio: 'ignore'}); return false; }
    catch { return 'xelatex not available'; }
  })(),
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-'));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64');
  try {
    for (const path of ['assets/cat.png', 'assets/cat.jpg', 'd1/b.png', 'd2/b.jpg',
      'spaces/my image.v1.2.png']) {
      const file = join(root, path);
      mkdirSync(join(file, '..'), {recursive: true});
      writeFileSync(file, png);
    }
    mkdirSync(join(root, 'owner'), {recursive: true});
    writeFileSync(join(root, 'owner', 'main.tex'), [
      '\\documentclass{article}',
      '\\usepackage{graphicx}',
      '\\graphicspath{{../assets/}{../d1/}{../d2/}{../spaces/}}',
      '\\begin{document}',
      '\\includegraphics{cat}',
      '\\includegraphics{cat.jpg}',
      '\\includegraphics{b}',
      '\\includegraphics{my image.v1.2}',
      '\\end{document}',
    ].join('\n'));
    execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
      cwd: join(root, 'owner'), stdio: 'pipe', timeout: 120_000,
    });
    const log = readFileSync(join(root, 'owner', 'main.log'), 'utf8');
    const chosen = [...log.matchAll(/^File: (.+?) Graphic file \(type /gm)]
      .map(match => posix.normalize(posix.join('owner', match[1].trim())));
    const config = graphicsReferenceConfiguration(
      '\\documentclass{article}\n\\usepackage{graphicx}\n' +
      '\\graphicspath{{../assets/}{../d1/}{../d2/}{../spaces/}}\n',
      {ownerPath: 'owner/main.tex'});
    const files = new Map([
      ['assets/cat.png', blob()], ['assets/cat.jpg', blob()],
      ['d1/b.png', blob()], ['d2/b.jpg', blob()],
      ['spaces/my image.v1.2.png', blob()],
    ]);
    const ours = ['cat', 'cat.jpg', 'b', 'my image.v1.2'].map(reference =>
      resolveGraphicsReference(reference, {ownerPath: 'owner/main.tex', config, assets: files}).path);
    assert.deepEqual(ours, ['assets/cat.png', 'assets/cat.jpg', 'd1/b.png', 'spaces/my image.v1.2.png']);
    assert.deepEqual(chosen, ours);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
