
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import test from 'node:test';
import {nativeAttachedSnapshot} from '../../apps/web/src/typesetting/rtex/project-snapshot.mjs';

function compile(engine, directory, stem, {prepareMinted = false} = {}) {
  // TeX Live's stock restricted allowlist covers latexminted for the
  // synthetic cache producer. The shipped-input check always disables it.
  const security = prepareMinted ? '-shell-restricted' : '-no-shell-escape';
  const result = spawnSync(engine, [
    security, '-halt-on-error', '-interaction=nonstopmode', '-recorder', stem + '.tex',
  ], {cwd: directory, encoding:'utf8', timeout:90000, maxBuffer:4*1024*1024, windowsHide:true});
  if (result.error) throw result.error;
  const errors = (result.stdout + '\n' + result.stderr).split(/\r?\n/)
    .filter(line=>/^!|Package .* Error/.test(line)).slice(0,5).join('\n');
  assert.equal(result.status,0,engine+' '+stem+'\n'+errors);
  assert.equal(readFileSync(join(directory,stem+'.pdf')).subarray(0,5).toString(),'%PDF-');
  return readFileSync(join(directory,stem+'.fls'),'utf8').replaceAll('\\','/');
}

function write(directory, path, contents) {
  const target=join(directory,path);
  mkdirSync(dirname(target),{recursive:true});
  writeFileSync(target,contents);
}

async function stage(source, inputs, directory, engine) {
  const attachments=inputs.map(([path,bytes])=>[path,new File([bytes],path)]);
  const snapshot=await nativeAttachedSnapshot(source,attachments,{engine});
  assert.equal(snapshot.source,source);
  for (const {path,bytes} of snapshot.files) write(directory,path,Uint8Array.from(bytes));
  write(directory,snapshot.mainFile,snapshot.source);
  return snapshot.files.map(file=>file.path);
}

function loaded(log, filename) {
  return log.split(/\r?\n/).some(line=>line.startsWith('INPUT ') &&
    (line.endsWith('/'+filename) || line === 'INPUT '+filename));
}

for (const engine of ['xelatex','lualatex']) {
  test(engine+' uses prepared SVG overlays and frozen minted highlights without shell escape', async ()=>{
    const scratch=mkdtempSync(join(tmpdir(),'lineae-native-resource-'));
    try {
      const sourceDirectory=join(scratch,'reference');
      const prepared=join(scratch,'prepared');
      const preamble=[
        '\\documentclass{article}',
        '\\usepackage[cachedir=code-cache]{minted}',
        '\\begin{document}',
        '\\begin{minted}{python}',
        'def package_witness():',
        '    return 42',
        '\\end{minted}',
        '\\end{document}',
        '',
      ].join('\n');
      write(sourceDirectory,'main.tex',preamble);
      compile(engine,sourceDirectory,'main',{prepareMinted:true});
      const frozenInputs=readdirSync(join(sourceDirectory,'code-cache'),{withFileTypes:true})
        .filter(entry=>entry.isFile())
        .map(({name})=>['code-cache/'+name,readFileSync(join(sourceDirectory,'code-cache',name))]);
      assert.ok(frozenInputs.some(([name])=>name.endsWith('.highlight.minted')));

      write(sourceDirectory,'asset.tex','\\documentclass{article}\n\\begin{document}Vector illustration.\\end{document}\n');
      compile(engine,sourceDirectory,'asset');
      const svg='figures/example.svg', pdf='svg-inkscape/example_svg-tex.pdf', overlay=pdf+'_tex';
      const svgInputs=[
        [svg,'<svg xmlns="http://www.w3.org/2000/svg" width="25" height="12"><rect width="25" height="12"/></svg>'],
        [pdf,readFileSync(join(sourceDirectory,'asset.pdf'))],
        [overlay,'\\includegraphics[width=25mm]{'+pdf+'}\\typeout{Lineae SVG overlay}'],
      ];
      const source=preamble.replace('cachedir=code-cache','frozencache,cachedir=code-cache')
        .replace('\\begin{document}','\\usepackage{svg}\n\\begin{document}')
        .replace('\\end{document}','\\includesvg[inkscape=false]{figures/example}\n\\end{document}');
      const staged=await stage(source,[...frozenInputs,...svgInputs],prepared,engine);
      assert.ok(staged.includes(pdf) && staged.includes(overlay));
      assert.ok(staged.every(path=>!path.endsWith('.data.minted') && !path.endsWith('.config.minted')));
      const recorder=compile(engine,prepared,'main');
      assert.ok(loaded(recorder,pdf) && loaded(recorder,overlay));
      assert.ok(staged.some(path=>path.endsWith('.highlight.minted') && loaded(recorder,path)));
    } finally {
      const path=resolve(scratch);
      if (dirname(path)===resolve(tmpdir()) && basename(path).startsWith('lineae-native-resource-'))
        rmSync(path,{recursive:true,force:true});
    }
  });
}

for (const engine of ['xelatex','lualatex']) {
  test(engine+' resolves literal package attachments from the Lineae snapshot', async ()=>{
    const scratch=mkdtempSync(join(tmpdir(),'lineae-native-resource-'));
    try {
      const drawing=join(scratch,'drawing');
      const prepared=join(scratch,'prepared');
      write(drawing,'asset.tex','\\documentclass{article}\n\\begin{document}Vector illustration.\\end{document}\n');
      compile(engine,drawing,'asset');
      const source=[
        '\\documentclass{article}',
        '\\usepackage{xr,fancyvrb,svg}',
        '\\svgpath{{figures/}}',
        '\\svgsetup{inkscapepath=svgsubdir}',
        '\\externaldocument[external-]{references/book}',
        '\\def\\resourceListing{\\VerbatimInput{listings/example.tex}}',
        '\\begin{document}',
        '\\input{sections/example}',
        '\\resourceListing',
        '\\ifcsname r@external-probe\\endcsname',
        'External result: \\ref{external-probe}.',
        '\\else\\PackageError{resource-test}{Missing external label}{}\\fi',
        '\\end{document}',
        '',
      ].join('\n');
      const pdf='figures/svg-inkscape/example_svg-tex.pdf';
      const files=[
        ['sections/example.tex','\\includesvg[inkscape=false]{example}\n'],
        ['figures/example.svg','<svg xmlns="http://www.w3.org/2000/svg" width="25" height="12"><rect width="25" height="12"/></svg>'],
        [pdf,readFileSync(join(drawing,'asset.pdf'))],
        [pdf+'_tex','\\includegraphics[width=25mm]{example_svg-tex.pdf}'],
        ['listings/example.tex','Literal data: \\input{not-a-dependency}\n'],
        ['references/book.aux','\\@input{chapter/main.aux}\n'],
        ['references/chapter/main.aux','\\@input{labels.aux}\n'],
        ['references/labels.aux','\\newlabel{probe}{{12}{1}}\n'],
      ];
      assert.deepEqual((await stage(source,files,prepared,engine)).sort(),files.map(([path])=>path).sort());
      const recorder=compile(engine,prepared,'main');
      for (const [path] of files.filter(([path])=>!path.endsWith('.svg')))assert.ok(loaded(recorder,path),path);
    } finally {
      const path=resolve(scratch);
      if (dirname(path)===resolve(tmpdir()) && basename(path).startsWith('lineae-native-resource-'))
        rmSync(path,{recursive:true,force:true});
    }
  });
}
