#!/usr/bin/env node
/**
 * Block 3A step 2 acceptance: standard handwritten thebibliography in ordinary
 * article and elsarticle contexts, using the corpus Hefferon bib.tex and the
 * three elsarticle templates. Runs only real XeLaTeX and PDF extractors; no
 * BibTeX or Biber is required or allowed for these hand-written entries.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step2.mjs [--out=<report.json>] [--corpus=<root>]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {spawnSync} from 'node:child_process';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {bibliographyEntries} from '../../apps/web/src/editor/references.js';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const corpusArg = arg('corpus') ? resolve(arg('corpus')) : null;
const corpus = corpusArg ?? (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const hefferon = join(corpus, 'data/books/gitlab/hefferon-linear-algebra/src/bib/bib.tex');
const elsDir = join(corpus, 'data/paper/ctan/ctan-elsarticle/package/elsarticle');
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

if (!toolchain.commands.xelatex) {
  console.log('BLOCKED: xelatex unavailable; step 2 corpus/template verification is UNVERIFIED.');
  process.exitCode = 2;
} else if (!existsSync(hefferon)) {
  console.log(`BLOCKED: corpus sample missing: ${hefferon}`);
  process.exitCode = 2;
} else {
  const work = mkdtempSync(join(tmpdir(), 'lineae-3a-step2-'));
  const versionMap = toolchain.versions().versions;
  const report = {
    engine: 'xelatex',
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) =>
      [name, {command, version: versionMap[name]}])),
    corpus,
    cases: [],
  };
  let failures = 0;
  const compile = directory => {
    let runs = 0, previous = null, aux = '', stable = false;
    while (runs < 4) {
      const result = spawnSync(toolchain.commands.xelatex,
        ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'],
        {cwd: directory, encoding: 'utf8', env: toolchain.env});
      runs += 1;
      if (result.status !== 0) {
        throw new Error(`xelatex exit ${result.status}\n${result.stdout}${result.stderr}`);
      }
      aux = readFileSync(join(directory, 'main.aux'), 'utf8');
      if (previous !== null && aux === previous) { stable = true; break; }
      previous = aux;
    }
    return {runs, stable, aux};
  };
  const inspectCase = (name, directory, source, expectedText, bibSource, options = {}) => {
    const errors = [];
    let compiled;
    try { compiled = compile(directory); } catch (error) { errors.push(String(error.message)); }
    if (compiled && !compiled.stable) errors.push('aux did not stabilise within 4 runs');
    const info = compiled ? toolchain.readPdfInfo(directory) : null;
    const text = compiled ? toolchain.readPdfText(directory) : null;
    const fonts = compiled ? toolchain.readPdfFonts(directory) : null;
    const bbox = compiled ? toolchain.readPdfBbox(directory) : null;
    if (compiled) {
      if (!info || !info.parsed?.pages) errors.push('pdfinfo failed');
      if (text === null) errors.push('pdftotext failed');
      if (!fonts || !fonts.raw?.trim()) errors.push('pdffonts failed');
      if (!bbox || !bbox.parsed?.pages?.length) errors.push('bbox extraction failed');
      if (existsSync(join(directory, 'main.bbl'))) errors.push('unexpected main.bbl');
      if (existsSync(join(directory, 'main.blg'))) errors.push('unexpected main.blg');
      const flat = (text ?? '').replace(/\s+/g, ' ');
      for (const needle of expectedText ?? []) {
        if (!flat.includes(needle)) errors.push('PDF text missing: ' + needle);
      }
      if (options.fontPattern && fonts?.raw && !options.fontPattern.test(fonts.raw))
        errors.push('expected font family missing');
    }
    let roundtrip = null, entryInfo = null, rawItems = 0;
    try {
      const blocks = importBlocks(bibSource, {engine: 'xelatex'});
      const node = blocks[0];
      if (!node || node.type !== 'orderedList') errors.push('bibliography did not import as orderedList');
      else {
        const expected = bibSource.endsWith('\n') ? bibSource.trimEnd() + '\n\n' : bibSource + '\n\n';
        roundtrip = serialize(node) === expected;
        if (!roundtrip) errors.push('source roundtrip mismatch');
        const entries = bibliographyEntries({content: blocks});
        rawItems = node.content.filter(item => item.content?.some(child => child.type === 'raw')).length;
        entryInfo = {
          count: entries.length,
          rawItems,
          labels: Object.fromEntries(entries.filter(entry => !entry.ambiguous)
            .slice(0, 6).map(entry => [entry.key, entry.label])),
        };
      }
    } catch (error) { errors.push('import failed: ' + error.message); }
    if (errors.length) failures += 1;
    report.cases.push({
      name,
      status: errors.length ? 'FAIL' : 'PASS',
      runs: compiled?.runs ?? 0,
      auxStable: Boolean(compiled?.stable),
      auxBibcite: compiled ? [...compiled.aux.matchAll(/\\bibcite\{([^}]+)\}\{([\s\S]*?)\}\n/g)]
        .map(([, key, label]) => [key, label]) : null,
      pages: info?.parsed?.pages ?? null,
      fonts: fonts?.raw ?? null,
      bboxPages: bbox?.parsed?.pages?.length ?? 0,
      text,
      roundtrip,
      entries: entryInfo,
      rawItems,
      errors,
    });
    console.log(`${errors.length ? 'FAIL' : 'PASS'}: ${name}` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  };

  try {
    const hefferonSource = readFileSync(hefferon, 'utf8');
    const wrappers = [
      ['article-hefferon', `\\documentclass{article}
\\usepackage{hyperref}
\\providecommand{\\dash}{--}
\\providecommand{\\Dash}{---}
\\begin{document}
Citations: \\cite{Monthly55p721,Monthly31p355}.
\\input{bib.tex}
\\end{document}
`, ['Citations:', 'Ackerson', 'References', '[Ackerson]'], /lmroman|latin modern/i],
      ['elsarticle-hefferon', `\\documentclass[preprint,12pt]{elsarticle}
\\usepackage{hyperref}
\\providecommand{\\dash}{--}
\\providecommand{\\Dash}{---}
\\begin{document}
\\begin{frontmatter}
\\title{Hefferon bibliography}
\\author{Test}
\\end{frontmatter}
Citations: \\cite{Monthly55p721,Monthly31p355}.
\\input{bib.tex}
\\end{document}
`, ['Citations:', 'Ackerson', 'References', '[Ackerson]'], /lmroman|latin modern/i],
    ];
    for (const [name, main, expected, fontPattern] of wrappers) {
      const directory = join(work, name);
      mkdirSync(directory, {recursive: true});
      cpSync(hefferon, join(directory, 'bib.tex'));
      writeFileSync(join(directory, 'main.tex'), main);
      inspectCase(name, directory, main, expected, hefferonSource, {fontPattern});
    }
    const templates = [
      ['elsarticle-template-num', ['See [1].', 'References', '[1] Leslie Lamport'], null, '1'],
      ['elsarticle-template-harv', ['See Lamport (1994).', 'References'], "Lamport(1994)", "Lamport(1994)"],
      ['elsarticle-template-num-names', ['See Lamport [1].', 'References', '[1] Leslie Lamport'], "Lamport(1994)", "Lamport(1994)"],
    ];
    for (const [name, expected, rawLabel] of templates) {
      const file = join(elsDir, name + '.tex');
      if (!existsSync(file)) {
        report.cases.push({name, status: 'UNVERIFIED', errors: ['template missing: ' + file]});
        console.log(`UNVERIFIED: ${name}`);
        continue;
      }
      const source = readFileSync(file, 'utf8');
      const match = /\\begin\{thebibliography\}[\s\S]*?\\end\{thebibliography\}/.exec(source);
      const directory = join(work, name);
      mkdirSync(directory, {recursive: true});
      cpSync(file, join(directory, 'main.tex'));
      if (!match) {
        report.cases.push({name, status: 'FAIL', errors: ['no thebibliography block']});
        failures += 1;
        console.log(`FAIL: ${name} - no thebibliography block`);
        continue;
      }
      inspectCase(name, directory, source, expected, match[0], {fontPattern: /lmroman|latin modern/i});
      if (rawLabel) {
        const entry = bibliographyEntries({
          content: importBlocks(match[0], {engine: 'xelatex'}),
        })[0];
        if (entry?.label !== rawLabel) {
          failures += 1;
          report.cases.at(-1).status = 'FAIL';
          report.cases.at(-1).errors.push(`model explicit label ${entry?.label} !== ${rawLabel}`);
        }
      }
    }
  } finally {
    const reportJson = JSON.stringify(report, null, 2);
    if (outArg) {
      mkdirSync(dirname(outArg), {recursive: true});
      writeFileSync(outArg, reportJson);
      console.log(`Report: ${outArg}`);
    } else {
      console.log(reportJson);
    }
    rmSync(work, {recursive: true, force: true});
  }
  if (failures) process.exitCode = 1;
}
