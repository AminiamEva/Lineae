import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {buildProjectZip} from '../apps/web/src/editor/project-zip.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {openFiles, saveFiles, addImage, resolveImage} from '../apps/web/folio/files.mjs';

const file = (name, ...parts) => new File(parts, name);
const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
const reopen = ({name, blob}) => openFiles([file(name, blob)]);
const tex = '\uFEFF\\documentclass{article}\r\n\\usepackage{graphicx}\r\n\\graphicspath{{图像/}}\r\n' +
  '\\begin{document}\r\n\\includegraphics{实验}\r\n未改\r\n\\end{document}\r\n';
const included = '\\includegraphics[width=.5\\linewidth]{图像/实验-2.png}';
const raster = Uint8Array.from([137, 80, 78, 71, 0, 13, 255]);

test('UTF-8 TeX download preserves the BOM, CRLF and untouched code units byte for byte', async () => {
  const original = file('论文.tex', tex);
  const project = await openFiles([original]);
  assert.equal(project.source, tex.slice(1));
  const saved = await saveFiles(project, project.source);
  assert.equal(saved.name, original.name);
  assert.deepEqual(await bytes(saved.blob), await bytes(original));
  await assert.rejects(openFiles([file('bad.tex', Uint8Array.from([255]))]));
});

test('desktop standalone ZIP selects current dependencies and keeps the actual TeX filename', async () => {
  for (const name of ['main.tex', '论文.tex']) {
    const source = tex.slice(1);
    const project = {name, path:'main.tex', bom:true, source, assets:new Map([
      [name, file(name, 'old')], ['notes.txt', file('notes.txt', 'private')],
      ['图像/实验.png', file('实验.png', raster)], ['part.tex', file('part.tex', 'new reference')]
    ]), attachedSnapshot:(text, assets)=>nativeAttachedSnapshot(text, [...assets], {filename:name, engine:'lualatex'})};
    const path = addImage(project, file('figure.png', 'new image'));
    const revised = source.replace('未改', '\\input{part}\\includegraphics{' + path + '}');
    const result = await reopen(await saveFiles(project, revised, true));
    assert.equal(result.name, name);
    assert.equal(result.source, revised);
    assert.equal(result.bom, true);
    assert.deepEqual([...result.assets.keys()].sort(), ['part.tex', path, '图像/实验.png']);
    assert.equal(await result.assets.get(path).text(), 'new image');
    const undo = await reopen(await saveFiles(project, source, true));
    assert.deepEqual([...undo.assets.keys()], ['图像/实验.png']);
  }
});

test('nested ZIP keeps all original files, never exports a reverted image, and supports redo', async () => {
  const archive = await buildProjectZip([['项目/main.tex', tex], ['项目/图像/实验.png', new Blob([raster])],
    ['项目/refs.bib', 'unreferenced'], ['项目/part.tex','unchanged']]);
  const p = await openFiles([file('投稿.zip', archive)]);
  assert.equal(p.name, 'main.tex');
  assert.equal(resolveImage(p, '实验').type, 'image/png');
  assert.deepEqual(await bytes(resolveImage(p, '实验')), raster);
  const name = addImage(p, file('实验.png', 'new image'));
  assert.equal(name, '图像/实验-2.png');
  assert.equal(await resolveImage(p, name).text(), 'new image');
  const undo = await saveFiles(p, p.source + '% ' + included, true);
  assert.equal(undo.name, '投稿.zip');
  const reverted = await reopen(undo);
  assert.equal(reverted.assets.size, 3);
  assert.equal(resolveImage(reverted, name), null);
  assert.equal(await reverted.assets.get('项目/refs.bib').text(), 'unreferenced');
  assert.equal(await reverted.assets.get('项目/part.tex').text(), 'unchanged');
  const source = p.source.replace('未改', included);
  const redone = await reopen(await saveFiles(p, source, true));
  assert.equal(redone.source, source);
  assert.equal(redone.bom, true);
  assert.equal(await resolveImage(redone, name).text(), 'new image');
  assert.deepEqual(await bytes(resolveImage(redone, '实验')), raster);
});

test('a chapter uses the project entry’s graphics paths even beside a namesake image', () => {
  const expected=file('实验.png',raster);
  const chapter={path:'项目/章/正文.tex',source:'\\includegraphics{实验}',
    entry:{mainFile:'项目/main.tex',source:tex.slice(1)},
    assets:new Map([['项目/图像/实验.png',expected],['项目/章/实验.png',file('实验.png','wrong')]])};
  assert.equal(resolveImage(chapter,'实验'),expected);
  assert.equal(resolveImage(chapter,'实验.png',chapter.source+' More.'),expected);
});

test('loose sources resolve added images against the current preamble and isolate duplicate paths', async () => {
  const p = await openFiles([file('article.tex', 'Hello\n'), file('a.PNG', 'first')]);
  assert.equal(addImage(p, file('a.png', 'second')), 'a-2.png');
  assert.equal(await resolveImage(p, 'a-2.png').text(), 'second');
  const source = '\\graphicspath{{images/}}\n\\includegraphics{user-1}';
  assert.equal(addImage(p, file('user%1.png', 'third'), source), 'images/user-1.png');
  assert.equal(await resolveImage(p, 'user-1', source).text(), 'third');
  assert.equal(resolveImage(p, 'user-1'), null);
  assert.equal(resolveImage(p, '../a.PNG'), null);
  assert.equal(resolveImage(p, 'https://example.org/a.PNG'), null);
  assert.throws(() => addImage(p, file('file.exe', 'x')));
  const saved = await saveFiles(p, source, true);
  assert.equal(saved.name, 'article.zip');
  assert.deepEqual([...(await reopen(saved)).assets.keys()], ['a.PNG','images/user-1.png']);
});

test('invalid or ambiguous projects fail before any user data is replaced', async () => {
  await assert.rejects(openFiles([file('a.tex'), file('b.tex')]), /main\.tex/);
  await assert.rejects(openFiles([file('a.tex'), file('A.tex')]), /Duplicate/);
  await assert.rejects(openFiles([file('../outside.tex')]), /Invalid/);
  await assert.rejects(openFiles([file('empty.zip')]), /ZIP/);
  const archive = await buildProjectZip([['ok/p.tex', 'source']]);
  const buffer = Buffer.from(await archive.arrayBuffer());
  const badPath = buffer.toString('latin1').replaceAll('ok/p.tex', '../p.tex');
  await assert.rejects(openFiles([file('path.zip', Buffer.from(badPath,'latin1'))]), /Invalid/);
  buffer[30 + 'ok/p.tex'.length] ^= 1;
  await assert.rejects(openFiles([file('corrupt.zip', buffer)]), /ZIP/);
});

test('deflated ZIPs use directory sizes and enforce integrity and decompression bounds', async () => {
  const original = await buildProjectZip([['a.tex', tex]]);
  const raw = Buffer.from(await original.arrayBuffer());
  const head = raw.subarray(0, 35);
  const end = raw.subarray(-22);
  const data = deflateRawSync(Buffer.from(tex));
  const record = raw.subarray(end.readUInt32LE(16), -22);
  head.writeUInt16LE(8, 8);
  record.writeUInt16LE(8, 10);
  head.writeUInt32LE(data.length, 18);
  record.writeUInt32LE(data.length, 20);
  end.writeUInt32LE(head.length + data.length, 16);
  const open = () => openFiles([file('archive.zip', head, data, record, end)]);
  assert.equal((await open()).source, tex.slice(1));
  record.writeUInt32LE(1, 24);
  await assert.rejects(open(), /ZIP/);
  record.writeUInt32LE(0xffffffff, 24);
  await assert.rejects(open(), /ZIP/);
});

test('a renamed root remains discoverable alongside chapter sources, and cannot overwrite a chapter', async () => {
  const project = await openFiles([file('paper.tex', tex), file('appendix.tex', '% \\documentclass{article}\nAppendix')]);
  assert.equal(project.name, 'paper.tex');
  const saved = await saveFiles(project, project.source, true);
  assert.equal((await reopen(saved)).name, 'paper.tex');
  project.path = project.name = 'Appendix.tex';
  await assert.rejects(saveFiles(project, project.source, true), /Duplicate/);
});
