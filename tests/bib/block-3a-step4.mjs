#!/usr/bin/env node
/**
 * Block 3A step 4 acceptance: biblatex frontend, declared Biber/BibTeX backend
 * and refsection/refsegment scopes with real XeLaTeX in external temp dirs.
 * Browser code is only checked for static configuration/raw boundaries; it
 * never runs or claims backend success.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step4.mjs [--out=<report.json>]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {STEP4_BIBLATEX_CASES} from './compile/cases.mjs';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {parseBib, serializeBib, scanTexCitations} from '../../apps/web/bib/index.mjs';
import {citationConfiguration, formatCitation} from '../../apps/web/src/editor/references.js';
import {loadEnvironmentDefinitions, environmentOwner} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {Schema} from '@tiptap/pm/model';
import {referenceAt, serializeReference} from '../../apps/web/latex/reference-commands.mjs';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}, doi={10.1000/alpha}, url={https://example.org/alpha}, isbn={9780201896831}, eprint={1234.5678}, eprinttype={arxiv}}',
  '@article{many, author={Alpha, Anna and Beta, Bob and Gamma, Carl and Delta, Dan and Epsilon, Eve and Zeta, Zoe and Eta, Hank and Theta, Ivy}, title={Many Authors}, year={2020}, journal={J2}, doi={10.1000/many}, url={https://example.org/many}, isbn={9780201896832}, eprint={8765.4321}, eprinttype={arxiv}, annotation={Anno Many}, abstract={Abs Many}}',
  '@article{beta, author={Turing, Alan M.}, title={Computing Machinery}, year={1950}, journal={Mind}}',
  '@article{sort1, author={Smith, John}, title={Zeta Work}, year={2020}, journal={SJ}}',
  '@article{sort2, author={Smith, John}, title={Alpha Work}, year={2021}, journal={SJ}}',
  '@book{read, author={Reader, Rita}, title={Reading Book}, year={2019}, publisher={Press}, annotation={Read annotation text}, abstract={Read abstract text}}',
  '@article{zh, author={张三}, title={中文题名}, year={2020}, journal={中文期刊}}',
  '@article{mix, author={张三 and Ada Lovelace}, title={中英混排题名}, year={2021}, journal={混合期刊}}',
].join('\n') + '\n';

const LATIN1_BIB = [
  '@article{latin, author={Müller, Jörg}, title={Über die Analyse}, year={2019}, journal={Zeitschrift für Physik}}',
].join('\n') + '\n';

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119') + '/data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples';
const readSafe = path => existsSync(path) ? readFileSync(path, 'utf8') : null;
const readBufferSafe = path => existsSync(path) ? readFileSync(path) : null;
const normalize = value => String(value ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
const flatten = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const compact = value => String(value ?? '').replace(/\s+/g, '');
const deLigature = value => String(value ?? '')
  .replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl')
  .replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl');

function expectContains(errors, haystack, needle, label) {
  if (!String(haystack ?? '').includes(needle)) errors.push(`${label} missing: ${needle}`);
}
function expectNotContains(errors, haystack, needle, label) {
  if (String(haystack ?? '').includes(needle)) errors.push(`${label} unexpectedly contains: ${needle}`);
}
function expectOrder(errors, haystack, first, second, label) {
  const a = haystack.indexOf(first);
  const b = haystack.indexOf(second);
  if (a < 0 || b < 0 || a >= b) errors.push(`${label} order wrong: ${first} (${a}) before ${second} (${b})`);
}

function fontsSignature(raw) {
  const lines = String(raw ?? '').replace(/\r\n/g, '\n').split('\n');
  return lines.slice(2)
    .filter(line => line.trim())
    .map(line => line.trim().replace(/\b[A-Z]{6}\+/, '').replace(/\s+/g, ' '))
    .join('\n');
}

function bboxSignature(bbox) {
  return (bbox?.parsed?.pages ?? []).map(page => page.lines.map(line => ({
    text: line.text,
    xMin: Number(line.xMin),
    yMin: Number(line.yMin),
    xMax: Number(line.xMax),
    yMax: Number(line.yMax),
  })));
}

function compareLayout(left, right) {
  const errors = [];
  const a = bboxSignature(left);
  const b = bboxSignature(right);
  if (a.length !== b.length) {
    errors.push(`bbox page count differs: ${a.length} vs ${b.length}`);
    return errors;
  }
  for (let page = 0; page < a.length; page += 1) {
    if (a[page].length !== b[page].length) {
      errors.push(`bbox line count differs on page ${page + 1}: ${a[page].length} vs ${b[page].length}`);
      continue;
    }
    for (let index = 0; index < a[page].length; index += 1) {
      const x = a[page][index], y = b[page][index];
      if (x.text !== y.text) {
        errors.push(`bbox text differs page ${page + 1} line ${index}: ${x.text} vs ${y.text}`);
        break;
      }
      for (const key of ['xMin', 'yMin', 'xMax', 'yMax']) {
        if (Math.abs(x[key] - y[key]) > 0.2) {
          errors.push(`bbox ${key} differs page ${page + 1} line ${index}: ${x[key]} vs ${y[key]}`);
          break;
        }
      }
    }
  }
  return errors;
}

function lineBox(line) {
  return line ? ({
    page: line.page, xMin: line.xMin, yMin: line.yMin,
    xMax: line.xMax, yMax: line.yMax, text: line.text,
  }) : null;
}

function flatLines(bbox) {
  return (bbox?.parsed?.pages ?? []).flatMap((page, pageIndex) =>
    page.lines.map(line => ({page: pageIndex + 1, ...line})));
}

function run(directory, tool, args, phase, timeout = 120000) {
  const result = spawnSync(tool, args, {
    cwd: directory, encoding: 'utf8', env: toolchain.env, timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    tool, phase, command: `${tool} ${args.join(' ')}`,
    exit: result.status, signal: result.signal ?? null,
    error: result.error?.message ?? null,
    stdout: result.stdout ?? '', stderr: result.stderr ?? '',
  };
}

function compileArtifacts(directory, {tex, bib, backend, bibBytes = null}) {
  writeFileSync(join(directory, 'main.tex'), tex);
  if (bibBytes) writeFileSync(join(directory, 'refs.bib'), bibBytes);
  else writeFileSync(join(directory, 'refs.bib'), bib);
  const steps = [];
  const errors = [];
  const runXe = phase => {
    const step = run(directory, toolchain.commands.xelatex,
      ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], phase);
    steps.push(step);
    if (step.exit !== 0) errors.push(`xelatex ${phase} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
    return step;
  };
  runXe('initial');
  let backendStep = null;
  if (!errors.length) {
    if (backend === 'bibtex') {
      if (!toolchain.commands.bibtex) errors.push('bibtex unavailable');
      else {
        backendStep = run(directory, toolchain.commands.bibtex, ['main'], 'bibtex');
        steps.push(backendStep);
        if (backendStep.exit !== 0) errors.push(`bibtex exit ${backendStep.exit}`);
      }
    } else {
      if (!toolchain.commands.biber) errors.push('biber unavailable');
      else {
        backendStep = run(directory, toolchain.commands.biber, ['main'], 'biber');
        steps.push(backendStep);
        if (backendStep.exit !== 0) errors.push(`biber exit ${backendStep.exit}`);
      }
    }
  }
  let stable = false;
  let xelatexRuns = 1;
  if (!errors.length) {
    let previous = null;
    for (let index = 1; index <= 5; index += 1) {
      runXe(`post-backend-${index}`);
      xelatexRuns += 1;
      if (errors.length) break;
      const aux = readSafe(join(directory, 'main.aux'));
      if (previous !== null && aux === previous) { stable = true; break; }
      previous = aux;
    }
    if (!errors.length && !stable) errors.push('aux did not stabilise within 5 runs after backend');
  }
  const artifacts = {
    bcf: readSafe(join(directory, 'main.bcf')),
    bbl: readSafe(join(directory, 'main.bbl')),
    blg: readSafe(join(directory, 'main.blg')),
    aux: readSafe(join(directory, 'main.aux')),
    log: readSafe(join(directory, 'main.log')),
  };
  const info = toolchain.readPdfInfo(directory);
  const text = toolchain.readPdfText(directory);
  const fonts = toolchain.readPdfFonts(directory);
  const bbox = toolchain.readPdfBbox(directory);
  if (!info?.parsed?.pages) errors.push('pdfinfo failed');
  if (text === null) errors.push('pdftotext failed');
  if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
  if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
  return {
    directory, steps, backendStep, errors, stable, xelatexRuns,
    artifacts, info, text, fonts, bbox,
  };
}

function browserChecks(errors, {id, cls = 'article', options}) {
  const optionsPart = options ? `[${options}]` : '';
  const tex = `\\documentclass{${cls}}\n\\usepackage${optionsPart}{biblatex}\n\\addbibresource{refs.bib}\n\\begin{document}\nText.\n\\end{document}\n`;
  const preamble = `\\documentclass{${cls}}\n\\usepackage${optionsPart}{biblatex}\n`;
  const configuration = citationConfiguration(preamble, {engine: 'xelatex'});
  if (!configuration || configuration.family !== 'biblatex')
    errors.push(`${id} browser configuration family is not biblatex`);
  else {
    if (configuration.supported !== false || configuration.formatSupported !== false)
      errors.push(`${id} browser biblatex configuration claims supported/formatted labels`);
    if (configuration.executable !== true)
      errors.push(`${id} valid biblatex declaration marked non-executable`);
  }
  const formatted = formatCitation({command: 'parencite', key: 'alpha'}, {preamble});
  if (formatted !== null) errors.push(`${id} browser produced a fake citation model for biblatex`);
  const scan = scanTexCitations(tex);
  if (scan.resources.length !== 1 || scan.resources[0].path !== 'refs.bib' ||
      scan.resources[0].ownership !== 'local')
    errors.push(`${id} scanner did not record local refs.bib ownership`);
  return {configuration, noFakeCitationModel: formatted === null, scanResource: scan.resources[0] ?? null};
}

function citationRoundtripChecks(errors, body) {
  const results = [];
  const sources = [...new Set([...body.matchAll(/\\(?:parencite|citep)(?:\[[^\]]*\])?\{[^{}]+\}/g)].map(match => match[0]))];
  for (const source of sources) {
    const parsed = referenceAt(source);
    const roundtrip = parsed ? serializeReference({
      command: parsed.command,
      starred: parsed.starred,
      key: parsed.key,
      keys: parsed.keys,
      options: parsed.options,
      sourceCommand: source,
    }, 'cite') : null;
    if (roundtrip !== source) errors.push('citation source roundtrip mismatch: ' + source);
    results.push({source, roundtrip: roundtrip === source});
  }
  return results;
}

function caseAssertions(id, compiled, body) {
  const errors = [];
  const text = compiled.text ?? '';
  const layoutText = deLigature(text);
  const flat = flatten(layoutText);
  const noWs = compact(layoutText);
  const lines = flatLines(compiled.bbox);
  const lineBy = needle => lines.find(line => line.text.includes(needle)) ?? null;
  const citationBox = lineBy('Cite:') ?? lineBy('Alpha:') ?? lineBy('Many:') ??
    lineBy('Citep:') ?? lineBy('First:') ?? lineBy('S1:') ?? lineBy('Default:') ?? lineBy('中文引用:');
  const bibliographyBox = lineBy('References');
  const entryLine = lines.find(line => /^\[[^\]]+\]/.test(line.text.trim())) ??
    lines.find(line => line.text.includes('Donald E. Knuth')) ?? null;

  if (!compiled.backendStep) errors.push(`${id} backend step missing`);
  if (compiled.artifacts.bbl === null) errors.push(`${id} .bbl missing`);
  if (compiled.artifacts.log && !/Output written on main\.pdf/.test(compiled.artifacts.log))
    errors.push(`${id} final XeLaTeX log lacks Output written`);
  if (!citationBox) errors.push(`${id} bbox missing citation line`);
  if (!bibliographyBox) errors.push(`${id} bbox missing References heading`);
  if (citationBox && bibliographyBox) {
    if (citationBox.page > bibliographyBox.page ||
        (citationBox.page === bibliographyBox.page && citationBox.yMin > bibliographyBox.yMin))
      errors.push(`${id} citation appears after bibliography heading`);
  }
  if (bibliographyBox && entryLine && entryLine.page === bibliographyBox.page &&
      entryLine.yMin < bibliographyBox.yMin)
    errors.push(`${id} bibliography entry appears above heading`);

  if (id === 'P100') {
    expectContains(errors, flat, 'Default: [1].', 'P100 PDF');
    expectContains(errors, flat, 'Multi: [2].', 'P100 PDF');
    expectContains(errors, flat, 'The Art of Computer Programming', 'P100 bibliography');
    expectContains(errors, flat, 'Computing Machinery', 'P100 bibliography');
    expectContains(errors, compiled.artifacts.bcf, '<bcf:options', 'P100 .bcf');
    expectContains(errors, compiled.artifacts.bbl, '\\entry{alpha}', 'P100 .bbl');
  } else if (id === 'P172') {
    expectContains(errors, flat, 'Alpha: [Knu84].', 'P172 PDF');
    expectContains(errors, flat, 'Many: [Alp+20].', 'P172 PDF');
    expectContains(errors, flat, 'The Art of Computer Programming', 'P172 bibliography');
  } else if (id === 'P173') {
    expectContains(errors, flat, 'Alpha: (Knuth 1984).', 'P173 PDF');
    expectContains(errors, flat, 'Many: (Alpha et al. 2020).', 'P173 PDF');
    expectContains(errors, flat, 'Knuth, Donald E. (1984)', 'P173 bibliography');
  } else if (id === 'P217') {
    expectContains(errors, flat, 'Cite: (Knuth, “The Art of Computer Programming”).', 'P217 PDF');
    expectContains(errors, flat, 'Knuth, Donald E. “The Art of Computer Programming”', 'P217 bibliography');
  } else if (id === 'P369') {
    expectContains(errors, flat, 'Alpha: [1].', 'P369 PDF');
    expectContains(errors, flat, 'Multi: [2].', 'P369 PDF');
    expectContains(errors, compiled.artifacts.bcf, '<bcf:options', 'P369 .bcf');
    expectContains(errors, compact(compiled.backendStep?.stdout), 'Biber', 'P369 biber output');
  } else if (id === 'P370') {
    expectContains(errors, flat, 'Many: [ABG+20].', 'P370 citation label');
    expectContains(errors, flat, 'Anna Alpha', 'P370 bibliography');
    expectContains(errors, flat, 'Bob Beta', 'P370 bibliography');
    expectContains(errors, flat, 'Ivy Theta', 'P370 bibliography');
    expectContains(errors, noWs, 'doi:10.1000/alpha', 'P370 DOI');
    expectContains(errors, noWs, 'doi:10.1000/many', 'P370 DOI');
    expectContains(errors, noWs, 'url:https://example.org/alpha', 'P370 URL');
    expectContains(errors, noWs, 'url:https://example.org/many', 'P370 URL');
    expectNotContains(errors, noWs, '9780201896831', 'P370 ISBN');
    expectNotContains(errors, noWs, '9780201896832', 'P370 ISBN');
  } else if (id === 'P371') {
    expectContains(errors, flat, 'Many: [Alp+20].', 'P371 citation label');
    expectContains(errors, flat, 'Anna Alpha et al.', 'P371 bibliography truncation');
    expectNotContains(errors, flat, 'Ivy Theta', 'P371 maxnames truncation');
    expectNotContains(errors, flat, 'Bob Beta', 'P371 maxnames truncation');
  } else if (id === 'P372') {
    expectOrder(errors, flat, 'Zeta Work', 'Alpha Work', 'P372 sorting=nyt');
    expectContains(errors, flat, 'S1: [Smi20].', 'P372 PDF');
    expectContains(errors, flat, 'S2: [Smi21].', 'P372 PDF');
  } else if (id === 'P373') {
    expectContains(errors, flat, 'D. E. Knuth', 'P373 initials');
    expectContains(errors, flat, 'A. Alpha', 'P373 initials');
    expectContains(errors, flat, 'I. Theta', 'P373 initials');
    expectNotContains(errors, flat, 'Donald E. Knuth', 'P373 initials');
    expectNotContains(errors, flat, 'Anna Alpha', 'P373 initials');
    expectContains(errors, noWs, 'doi:10.1000/alpha', 'P373 DOI');
    expectContains(errors, noWs, 'url:https://example.org/alpha', 'P373 URL');
    expectContains(errors, noWs, 'arXiv:1234.5678', 'P373 eprint');
    expectNotContains(errors, noWs, '9780201896831', 'P373 ISBN');
  } else if (id === 'P374') {
    if (compiled.backendStep?.tool !== toolchain.commands.bibtex) errors.push('P374 did not use BibTeX');
    if (compiled.steps.some(step => step.tool === toolchain.commands.biber))
      errors.push('P374 invoked Biber for backend=bibtex');
    if (compiled.artifacts.bcf !== null) errors.push('P374 unexpectedly wrote .bcf');
    expectContains(errors, compiled.artifacts.blg, 'This is BibTeX', 'P374 .blg');
    expectContains(errors, compiled.artifacts.blg, 'biblatex.bst', 'P374 .blg');
    expectContains(errors, compiled.artifacts.blg, 'Biblatex version', 'P374 .blg');
    expectContains(errors, compiled.artifacts.bbl, 'biblatex bbl format', 'P374 .bbl');
    expectContains(errors, flat, 'Cite: [1].', 'P374 PDF');
  } else if (id === 'P375') {
    expectContains(errors, flat, '中文引用: [2].', 'P375 PDF');
    expectContains(errors, flat, '混合: [3].', 'P375 PDF');
    expectContains(errors, flat, 'English: [1].', 'P375 PDF');
    expectContains(errors, flat, '中文题名', 'P375 bibliography');
    expectContains(errors, flat, '中英混排题名', 'P375 bibliography');
    expectContains(errors, flat, '中文期刊', 'P375 bibliography');
    expectContains(errors, flat, '张三 and Ada Lovelace', 'P375 mixed author');
    if (!/SimSun|KaiTi/.test(compiled.fonts?.raw ?? '') || !/LMRoman/.test(compiled.fonts?.raw ?? ''))
      errors.push('P375 fonts missing CJK/Latin embedded fonts');
    const bboxText = flatten(lines.map(line => line.text).join(' '));
    expectContains(errors, bboxText, '中文题名', 'P375 bbox Chinese glyphs');
    expectContains(errors, bboxText, '中英混排题名', 'P375 bbox mixed glyphs');
  } else if (id === 'P376') {
    expectContains(errors, flat, 'Müller', 'P376 Latin-1 conversion');
    expectContains(errors, flat, 'Über die Analyse', 'P376 Latin-1 conversion');
    expectContains(errors, flat, 'Zeitschrift für Physik', 'P376 Latin-1 conversion');
    expectContains(errors, compiled.artifacts.bcf, 'latin1', 'P376 .bcf encoding');
  } else if (id === 'P377') {
    if (compiled.backendStep?.tool !== toolchain.commands.bibtex) errors.push('P377 did not use BibTeX');
    if (compiled.steps.some(step => step.tool === toolchain.commands.biber))
      errors.push('P377 invoked Biber for backend=bibtex');
    if (compiled.artifacts.bcf !== null) errors.push('P377 unexpectedly wrote .bcf');
    expectContains(errors, compiled.artifacts.blg, 'This is BibTeX', 'P377 .blg');
    expectContains(errors, compiled.artifacts.blg, 'biblatex.bst', 'P377 .blg');
    expectContains(errors, flat, 'A. Alpha', 'P377 giveninits');
    expectContains(errors, flat, 'I. Theta', 'P377 maxbibnames/maxnames all authors');
    expectNotContains(errors, flat, 'Anna Alpha', 'P377 giveninits');
    expectOrder(errors, flat, 'Many Authors', 'Zeta Work', 'P377 sorting=nyt');
    expectOrder(errors, flat, 'Zeta Work', 'Alpha Work', 'P377 sorting=nyt');
    const headingIndex = lines.findIndex(line => line.text.trim() === 'References');
    const bibLines = headingIndex >= 0 ? lines.slice(headingIndex + 1)
      .filter(line => !/^\d+$/.test(line.text.trim())) : [];
    const gaps = [];
    for (let index = 1; index < bibLines.length; index += 1) {
      if (bibLines[index].page !== bibLines[index - 1].page) continue;
      const gap = bibLines[index].yMin - bibLines[index - 1].yMin;
      if (gap > 0) gaps.push({gap, from: bibLines[index - 1].text, to: bibLines[index].text});
    }
    const minGap = gaps.length ? Math.min(...gaps.map(item => item.gap)) : 0;
    const maxGap = gaps.length ? Math.max(...gaps.map(item => item.gap)) : 0;
    if (!gaps.length || maxGap <= minGap * 1.2)
      errors.push(`P377 block=space geometry not visible (min=${minGap}, max=${maxGap})`);
    compiled.extra = {...(compiled.extra ?? {}), blockSpacing: {minGap, maxGap, gaps}};
  } else if (id === 'P378') {
    expectContains(errors, flat, 'A. Alpha', 'P378 giveninits');
    expectContains(errors, flat, 'I. Theta', 'P378 maxnames=99');
    expectContains(errors, flat, 'D. E. Knuth', 'P378 giveninits');
    expectNotContains(errors, flat, 'Anna Alpha', 'P378 giveninits');
    expectNotContains(errors, flat, 'Donald E. Knuth', 'P378 giveninits');
    expectOrder(errors, flat, 'Many Authors', 'The Art of Computer Programming', 'P378 sorting=nyt');
    expectOrder(errors, flat, 'The Art of Computer Programming', 'Zeta Work', 'P378 sorting=nyt');
    expectOrder(errors, flat, 'Zeta Work', 'Alpha Work', 'P378 sorting=nyt');
    expectOrder(errors, flat, 'Alpha Work', 'Computing Machinery', 'P378 sorting=nyt');
  } else if (id === 'P379') {
    expectContains(errors, flat, 'Citep: [Knu84].', 'P379 natbib citep label');
    expectContains(errors, flat, 'Many: [Alp+20].', 'P379 natbib citep label');
    expectContains(errors, flat, 'Anna Alpha', 'P379 maxbibnames=99');
    expectContains(errors, flat, 'Ivy Theta', 'P379 maxbibnames=99');
    expectNotContains(errors, noWs, '10.1000', 'P379 doi=false');
    expectNotContains(errors, noWs, 'example.org', 'P379 url=false');
    expectNotContains(errors, noWs, '9780201', 'P379 isbn=false');
    expectNotContains(errors, noWs.toLowerCase(), 'arxiv', 'P379 eprint=false');
  } else if (id === 'P380') {
    expectContains(errors, flat, 'Cite: [Knu84].', 'P380 PDF');
    expectContains(errors, flat, 'Many: [Alp+20].', 'P380 PDF');
    expectContains(errors, flat, 'The Art of Computer Programming', 'P380 bibliography');
  } else if (id === 'P381') {
    expectContains(errors, flat, 'Cite: [Knu84].', 'P381 PDF');
    expectContains(errors, flat, 'Many: [Alp+20].', 'P381 PDF');
    expectContains(errors, flat, 'D. E. Knuth', 'P381 giveninits');
    expectContains(errors, flat, 'I. Theta', 'P381 maxnames=10');
    const backrefs = (flat.match(/\(cit\. on p\. 1\)/g) ?? []).length;
    if (backrefs < 2) errors.push(`P381 backref annotations missing (${backrefs})`);
    expectNotContains(errors, noWs, 'example.org', 'P381 url=false');
    expectNotContains(errors, noWs, '9780201', 'P381 isbn=false');
    expectContains(errors, noWs, 'doi:10.1000/alpha', 'P381 DOI');
  } else if (id === 'P382') {
    expectContains(errors, flat, 'First: [2].', 'P382 defernumbers citation');
    expectContains(errors, flat, 'Second: [1].', 'P382 defernumbers citation');
    expectOrder(errors, flat, '[1] Donald E. Knuth', '[2] Alan M. Turing', 'P382 bibliography numbering');
  } else if (id === 'P383') {
    expectContains(errors, flat, 'Cite: (Reader, Reading Book).', 'P383 reading citation');
    expectContains(errors, flat, 'Reader: Reading Book', 'P383 reading entry');
    expectContains(errors, flat, 'Annotations: Read annotation text.', 'P383 reading annotation');
    expectContains(errors, flat, 'Abstract: Read abstract text.', 'P383 reading abstract');
  }
  if (body.includes('\\citep')) {
    expectContains(errors, noWs, 'Citep:', 'P379 citep output');
  }
  return {flat, noWs, citationBox: lineBox(citationBox), bibliographyBox: lineBox(bibliographyBox)};
}

if (!toolchain.commands.xelatex || !toolchain.commands.biber || !toolchain.commands.bibtex ||
    !toolchain.commands.pdftotext || !toolchain.commands.pdffonts || !toolchain.commands.pdfinfo) {
  console.log('BLOCKED: xelatex/biber/bibtex/poppler unavailable; step 4 verification is UNVERIFIED.');
  process.exitCode = 2;
} else {
  const work = mkdtempSync(join(tmpdir(), 'lineae-3a-step4-'));
  const versionMap = toolchain.versions().versions;
  const report = {
    engine: 'xelatex',
    pipeline: 'xelatex -> declared biber or bibtex -> xelatex until .aux stabilises',
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) =>
      [name, {command, version: versionMap[name]}])),
    cases: [],
    p276: null,
    corpusScopes: [],
    rawBoundaries: null,
    scopeIsolation: null,
    articleRegression: null,
    browserPreview: 'not-run: browser preview does not invoke or claim Biber/BibTeX results',
    unverified: [],
  };
  let failures = 0;

  for (const spec of STEP4_BIBLATEX_CASES) {
    const directory = join(work, spec.id);
    mkdirSync(directory, {recursive: true});
    const cls = spec.class ?? 'article';
    const optionsPart = spec.options ? `[${spec.options}]` : '';
    const tex = `\\documentclass{${cls}}\n` +
      `${spec.id === 'P100' ? '\\usepackage{amsmath}\n' : ''}` +
      `\\usepackage${optionsPart}{biblatex}\n\\addbibresource{refs.bib}\n` +
      `\\begin{document}\n${spec.body}\n\\printbibliography\n\\end{document}\n`;
    const bib = spec.latin1 ? LATIN1_BIB : BIB;
    const bibBytes = spec.latin1 ? Buffer.from(bib, 'latin1') : null;
    if (spec.latin1) {
      if (!bibBytes.includes(0xfc)) failures += 1;
    }
    const compiled = compileArtifacts(directory, {
      tex, bib, bibBytes, backend: spec.backend === 'bibtex' ? 'bibtex' : 'biber',
    });
    const errors = [...compiled.errors];
    const browser = browserChecks(errors, {id: spec.id, cls, options: spec.options});
    const roundtrips = citationRoundtripChecks(errors, spec.body);
    const geometry = compiled.errors.length === 0
      ? caseAssertions(spec.id, compiled, spec.body) : {flat: '', noWs: ''};
    if (spec.id !== 'P376' && !spec.latin1) {
      if (spec.backend !== 'bibtex' && spec.backend !== 'auto' && compiled.backendStep?.tool !== toolchain.commands.biber)
        errors.push(`${spec.id} did not use declared Biber backend`);
    }
    if (browser.configuration) {
      const expectedBackend = spec.options?.includes('backend=bibtex') ? 'bibtex' : 'biber';
      if (browser.configuration.backend !== expectedBackend)
        errors.push(`${spec.id} browser backend ${browser.configuration.backend} != ${expectedBackend}`);
      const parts = (spec.options ?? '').split(',').map(item => item.trim()).filter(Boolean);
      for (const part of parts) {
        const [key, value] = part.split('=');
        if (key === 'backend' || key === 'style') continue;
        const actual = browser.configuration.optionValues?.[key.toLowerCase()];
        const expected = value === undefined ? true : value;
        if (actual !== expected) errors.push(`${spec.id} browser option ${key}=${actual} != ${expected}`);
      }
    }
    let roundtripCompare = null;
    if (spec.id === 'P375' && !errors.length) {
      const roundDir = join(work, 'P375-roundtrip');
      mkdirSync(roundDir, {recursive: true});
      const roundBib = serializeBib(parseBib(bib));
      const round = compileArtifacts(roundDir, {tex, bib: roundBib, backend: 'biber'});
      const roundErrors = [...round.errors];
      if (normalize(round.text) !== normalize(compiled.text))
        roundErrors.push('P375 round-trip PDF text differs');
      if (fontsSignature(round.fonts?.raw) !== fontsSignature(compiled.fonts?.raw))
        roundErrors.push('P375 round-trip PDF fonts differ');
      const layoutErrors = compareLayout(compiled.bbox, round.bbox);
      if (layoutErrors.length) roundErrors.push(...layoutErrors);
      errors.push(...roundErrors.map(error => 'P375 roundtrip: ' + error));
      roundtripCompare = {
        status: roundErrors.length ? 'FAIL' : 'PASS',
        bibRoundTripBytesEqual: roundBib === bib,
        pdfTextEqual: normalize(round.text) === normalize(compiled.text),
        fontsEqual: fontsSignature(round.fonts?.raw) === fontsSignature(compiled.fonts?.raw),
        bboxEqual: layoutErrors.length === 0,
        errors: roundErrors,
      };
      if (roundErrors.length) failures += 1;
    }
    const status = errors.length ? 'FAIL' : 'PASS';
    if (errors.length) failures += 1;
    report.cases.push({
      id: spec.id, name: spec.id, status, options: spec.options,
      backend: spec.backend, backendTool: compiled.backendStep?.tool ?? null,
      class: cls, xelatexRuns: compiled.xelatexRuns, auxStable: compiled.stable,
      steps: compiled.steps.map(step => ({
        tool: step.tool, phase: step.phase, command: step.command,
        exit: step.exit, signal: step.signal, error: step.error,
        stdout: step.stdout, stderr: step.stderr,
      })),
      artifacts: {
        bcf: compiled.artifacts.bcf,
        bbl: compiled.artifacts.bbl,
        blg: compiled.artifacts.blg,
        log: compiled.artifacts.log,
      },
      pdf: {
        pages: compiled.info?.parsed?.pages ?? null,
        text: compiled.text,
        fonts: compiled.fonts?.raw ?? null,
        bboxPages: compiled.bbox?.parsed?.pages?.length ?? 0,
        citationBox: geometry.citationBox ?? null,
        bibliographyBox: geometry.bibliographyBox ?? null,
      },
      browserModel: {
        configuration: browser.configuration,
        noFakeCitationModel: browser.noFakeCitationModel,
        scanResource: browser.scanResource,
      },
      citationRoundtrips: roundtrips,
      ...(compiled.extra ?? {}),
      ...(roundtripCompare ? {roundtripCompare} : {}),
      errors,
    });
    console.log(`${status}: ${spec.id} ${spec.options ?? '(default)'}` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // P276: compile only when the apa style and its dependencies actually exist.
  {
    const styleQuery = spawnSync('kpsewhich', ['biblatex-apa.sty'], {encoding: 'utf8', env: toolchain.env});
    const bbxQuery = spawnSync('kpsewhich', ['apa.bbx'], {encoding: 'utf8', env: toolchain.env});
    const styPath = (styleQuery.stdout ?? '').trim();
    const bbxPath = (bbxQuery.stdout ?? '').trim();
    const available = Boolean(styPath && existsSync(styPath) && bbxPath && existsSync(bbxPath));
    const apaConfig = citationConfiguration('\\documentclass{article}\n\\usepackage[style=apa]{biblatex}\n');
    const browserApa = {
      executable: apaConfig?.executable ?? null,
      style: apaConfig?.style ?? null,
      styleSupported: apaConfig?.styleSupported ?? null,
      styleMode: apaConfig?.styleMode ?? null,
      supported: apaConfig?.supported ?? null,
      noFakeCitationModel: formatCitation({command: 'parencite', key: 'alpha'},
        {preamble: '\\documentclass{article}\n\\usepackage[style=apa]{biblatex}\n'}) === null,
    };
    if (!available) {
      report.p276 = {
        id: 'P276', options: 'style=apa', status: 'UNVERIFIED',
        reason: 'biblatex-apa style/dependencies are not installed; not treated as generic author-year.',
        availability: {
          'biblatex-apa.sty': {queryExit: styleQuery.status, path: styPath, exists: Boolean(styPath) && existsSync(styPath)},
          'apa.bbx': {queryExit: bbxQuery.status, path: bbxPath, exists: Boolean(bbxPath) && existsSync(bbxPath)},
        },
        browserModel: browserApa,
      };
      report.unverified.push({id: 'P276', reason: 'biblatex-apa.sty / apa.bbx unavailable'});
      console.log('UNVERIFIED: P276 style=apa - biblatex-apa style/dependencies are not installed.');
    } else {
      const directory = join(work, 'P276');
      mkdirSync(directory, {recursive: true});
      const tex = '\\documentclass{article}\n\\usepackage[style=apa]{biblatex}\n' +
        '\\addbibresource{refs.bib}\n\\begin{document}\nAPA: \\parencite{alpha}.\n\\printbibliography\n\\end{document}\n';
      const compiled = compileArtifacts(directory, {tex, bib: BIB, backend: 'biber'});
      const errors = [...compiled.errors];
      if (browserApa.styleSupported !== false || browserApa.styleMode !== null)
        errors.push('P276 browser config treats apa as generic author-year');
      if (!errors.length) {
        expectContains(errors, deLigature(compiled.text ?? ''), 'Knuth', 'P276 PDF');
      }
      if (errors.length) failures += 1;
      report.p276 = {
        id: 'P276', options: 'style=apa', status: errors.length ? 'FAIL' : 'PASS',
        availability: {
          'biblatex-apa.sty': {queryExit: styleQuery.status, path: styPath, exists: true},
          'apa.bbx': {queryExit: bbxQuery.status, path: bbxPath, exists: true},
        },
        backendTool: compiled.backendStep?.tool ?? null,
        steps: compiled.steps.map(step => ({tool: step.tool, phase: step.phase, exit: step.exit})),
        artifacts: {bcf: compiled.artifacts.bcf, bbl: compiled.artifacts.bbl, blg: compiled.artifacts.blg},
        browserModel: browserApa,
        errors,
      };
      console.log(`${errors.length ? 'FAIL' : 'PASS'}: P276 style=apa` + (errors.length ? ' - ' + errors.join('; ') : ''));
    }
  }

  // Corpus E170 refsection vs E437 refsegment.
  {
    const bibSource = readSafe('C:/texlive/2025/texmf-dist/bibtex/bib/biblatex/biblatex/biblatex-examples.bib');
    const examples = [
      {id: 'E170', file: '10-references-per-section.tex', kind: 'refsection'},
      {id: 'E170', file: '11-references-by-section.tex', kind: 'refsection'},
      {id: 'E437', file: '12-references-by-segment.tex', kind: 'refsegment'},
    ];
    for (const example of examples) {
      const source = readSafe(join(CORPUS, example.file));
      const directory = join(work, example.file.replace(/\.tex$/, ''));
      mkdirSync(directory, {recursive: true});
      const errors = [];
      if (!source) {
        errors.push('corpus source missing: ' + example.file);
        report.corpusScopes.push({...example, status: 'FAIL', errors});
        failures += 1;
        continue;
      }
      writeFileSync(join(directory, 'main.tex'), source);
      if (bibSource) writeFileSync(join(directory, 'biblatex-examples.bib'), bibSource);
      const xelatexSteps = [];
      const errorsFromTools = [];
      const runXe = phase => {
        const step = run(directory, toolchain.commands.xelatex,
          ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], phase);
        xelatexSteps.push(step);
        if (step.exit !== 0) errorsFromTools.push(`xelatex ${phase} exit ${step.exit}`);
      };
      runXe('initial');
      let biberStep = null;
      if (!errorsFromTools.length) {
        biberStep = run(directory, toolchain.commands.biber, ['main'], 'biber');
        if (biberStep.exit !== 0) errorsFromTools.push(`biber exit ${biberStep.exit}`);
      }
      let stable = false;
      let previous = null;
      if (!errorsFromTools.length) {
        for (let index = 1; index <= 5; index += 1) {
          runXe(`post-biber-${index}`);
          if (errorsFromTools.length) break;
          const aux = readSafe(join(directory, 'main.aux'));
          if (previous !== null && aux === previous) { stable = true; break; }
          previous = aux;
        }
        if (!stable) errorsFromTools.push('aux did not stabilise for corpus example');
      }
      const info = toolchain.readPdfInfo(directory);
      const text = toolchain.readPdfText(directory);
      const fonts = toolchain.readPdfFonts(directory);
      const bbox = toolchain.readPdfBbox(directory);
      const artifacts = {
        bcf: readSafe(join(directory, 'main.bcf')),
        bbl: readSafe(join(directory, 'main.bbl')),
        blg: readSafe(join(directory, 'main.blg')),
        log: readSafe(join(directory, 'main.log')),
      };
      errors.push(...errorsFromTools);
      if (!info?.parsed?.pages) errors.push('pdfinfo failed');
      if (text === null) errors.push('pdftotext failed');
      if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
      if (!bbox?.parsed?.pages?.length) errors.push('bbox failed');
      const scan = scanTexCitations(source);
      const scopeSummary = scan.scopes.map(scope => ({
        id: scope.id, kind: scope.kind, depth: scope.depth, parentId: scope.parentId,
        localBibliography: scope.localBibliography, citationLabels: scope.citationLabels,
        optionRaw: scope.optionRaw, resources: scope.resources,
        start: scope.start, end: scope.end,
      }));
      if (scan.scopes.length !== 3) errors.push(`expected 3 scopes, got ${scan.scopes.length}`);
      if (!scan.scopes.every(scope => scope.kind === example.kind && scope.end !== null))
        errors.push('scope kind/end mismatch');
      if (!scan.scopes.every(scope => scope.localBibliography === (example.kind === 'refsection')))
        errors.push('scope localBibliography mismatch');
      if (!scan.scopes.every(scope => scope.citationLabels === (example.kind === 'refsection' ? 'local' : 'global')))
        errors.push('scope citationLabels mismatch');
      if (!scan.citations.every(citation => scan.scopes.some(scope => scope.id === citation.scopeId)))
        errors.push('citation missing scopeId');
      const flat = flatten(deLigature(text ?? ''));
      if (example.file.startsWith('10-')) {
        if (!flat.includes('Crystal structure determination')) errors.push('missing Massa entry');
        if (!flat.includes('Gromov invariants')) errors.push('missing Bertram entry');
        if (!flat.includes('Advanced inorganic chemistry')) errors.push('missing Cotton entry');
        const segments = flat.split(/Title of (?:ﬁ|fi)rst chapter|Title of second chapter|Title of third chapter/).slice(1);
        if (segments.length !== 3) errors.push(`expected 3 chapter segments, got ${segments.length}`);
        for (const segment of segments) {
          for (const number of ['[1]', '[2]', '[3]', '[4]']) {
            if (!segment.includes(number)) errors.push('chapter bibliography missing local label ' + number);
          }
        }
        expectNotContains(errors, flat, 'This is just filler text ()', 'E170 numeric citations');
      } else if (example.file.startsWith('11-')) {
        expectContains(errors, flat, 'Chapter 1: Title of', 'E170 section bibliography heading');
        expectContains(errors, flat, 'Chapter 2: Title of', 'E170 section bibliography heading');
        expectContains(errors, flat, 'Chapter 3: Title of', 'E170 section bibliography heading');
        expectContains(errors, flat, 'True Frontier', 'E170 entry');
        expectContains(errors, flat, 'Space and Beyond', 'E170 entry');
        expectContains(errors, flat, 'De Anima', 'E170 entry');
        expectContains(errors, flat, 'Epistle', 'E170 entry');
        expectNotContains(errors, flat, '1988a', 'E170 local labels');
        expectNotContains(errors, flat, '1988b', 'E170 local labels');
        expectNotContains(errors, flat, '2000a', 'E170 local labels');
        expectNotContains(errors, flat, '2000b', 'E170 local labels');
      } else {
        expectContains(errors, flat, '1988a', 'E437 global labels');
        expectContains(errors, flat, '1988b', 'E437 global labels');
        expectContains(errors, flat, '2000a', 'E437 global labels');
        expectContains(errors, flat, '2000b', 'E437 global labels');
        expectContains(errors, flat, 'Chapter 3: Title of', 'E437 segment bibliography heading');
      }
      const status = errors.length ? 'FAIL' : 'PASS';
      if (errors.length) failures += 1;
      report.corpusScopes.push({
        ...example, status, stable, xelatexSteps: xelatexSteps.map(step => ({
          tool: step.tool, phase: step.phase, command: step.command, exit: step.exit,
          stdout: step.stdout, stderr: step.stderr,
        })),
        biber: biberStep ? {command: biberStep.command, exit: biberStep.exit,
          stdout: biberStep.stdout, stderr: biberStep.stderr} : null,
        scan: {
          scopes: scopeSummary,
          citationCount: scan.citations.length,
          printCommands: scan.printBibliography.map(item => item.command),
        },
        artifacts,
        pdf: {
          pages: info?.parsed?.pages ?? null,
          text,
          fonts: fonts?.raw ?? null,
          bboxPages: bbox?.parsed?.pages?.length ?? 0,
        },
        errors,
      });
      console.log(`${status}: ${example.file}` + (errors.length ? ' - ' + errors.join('; ') : ''));
    }
  }

  // Raw boundaries and the browser model.
  {
    const errors = [];
    const placeholder = '\\documentclass{article}\n\\usepackage[...]{biblatex}\n\\begin{document}\nText.\n\\end{document}\n';
    const placeholderConfig = citationConfiguration('\\usepackage[...]{biblatex}');
    if (placeholderConfig?.executable !== false || placeholderConfig?.supported !== false ||
        placeholderConfig?.placeholder !== true || placeholderConfig?.backend !== null)
      errors.push('P368 placeholder not detected as non-executable');
    if (formatCitation({command: 'parencite', key: 'one'},
      {preamble: '\\usepackage[...]{biblatex}'}) !== null)
      errors.push('P368 placeholder produced a citation model');
    const placeholderParsed = parseDocument(placeholder);
    const placeholderSource = placeholderParsed.start?.includes('\\usepackage[...]{biblatex}') &&
      placeholderParsed.blocks?.join('\n').includes('Text.');
    if (!placeholderSource) errors.push('P368 source not preserved');

    const placeholderDefs = loadEnvironmentDefinitions(placeholder);
    const placeholderScope = '\\begin{refsection}[refs.bib]\nText \\parencite{one}.\n\\end{refsection}';
    const placeholderBlocks = importBlocks(placeholderScope,
      {engine: 'xelatex', environmentDefinitions: placeholderDefs});
    const placeholderStructured = placeholderBlocks.some(block =>
      block.type === 'blockquote' && block.attrs?.environmentSource?.scope);
    const placeholderRoundtrip = placeholderBlocks.map(block => serialize(block)).join('');
    if (placeholderStructured) errors.push('P368 placeholder refsection was structured instead of Raw');
    if (!placeholderRoundtrip.includes('\\begin{refsection}') ||
        !placeholderRoundtrip.includes('\\parencite{one}'))
      errors.push('P368 placeholder scope source lost');
    if (environmentOwner('refsection', placeholderDefs).owner !== 'unresolved')
      errors.push('P368 placeholder environment owner not unresolved');

    const datamodelPreamble = '\\usepackage[style=authoryear,datamodel=unknown-model,backend=biber]{biblatex}';
    const datamodelConfig = citationConfiguration(datamodelPreamble);
    if (datamodelConfig?.supported !== false || datamodelConfig?.executable !== false ||
        datamodelConfig?.datamodelSupported !== false)
      errors.push('unknown datamodel is not kept non-executable');
    if (formatCitation({command: 'parencite', key: 'one'}, {preamble: datamodelPreamble}) !== null)
      errors.push('unknown datamodel produced a citation model');
    const datamodelDefs = loadEnvironmentDefinitions('\\documentclass{article}\n' + datamodelPreamble + '\n');
    if (environmentOwner('refsection', datamodelDefs).owner !== 'unresolved')
      errors.push('unknown datamodel refsection owner not unresolved');
    const datamodelBlocks = importBlocks(placeholderScope,
      {engine: 'xelatex', environmentDefinitions: datamodelDefs});
    if (datamodelBlocks.some(block => block.type === 'blockquote' && block.attrs?.environmentSource?.scope))
      errors.push('unknown datamodel scope was structured instead of Raw');

    const missingStylePreamble = '\\usepackage[style=apa]{biblatex}';
    const missingStyleConfig = citationConfiguration(missingStylePreamble);
    if (missingStyleConfig?.styleSupported !== false || missingStyleConfig?.styleMode !== null ||
        missingStyleConfig?.supported !== false)
      errors.push('missing/unsupported style accepted as executable style mode');
    if (formatCitation({command: 'parencite', key: 'one'},
      {preamble: missingStylePreamble}) !== null)
      errors.push('missing style produced a citation model');
    const missingStyleSource = parseDocument(
      '\\documentclass{article}\n\\usepackage[style=apa]{biblatex}\n\\begin{document}\nText.\n\\end{document}\n');
    if (!missingStyleSource.start?.includes('\\usepackage[style=apa]{biblatex}'))
      errors.push('missing style preamble was rewritten');

    const rawSamples = [];
    for (const source of ['\\myparencite{one}', '\\mycite{one}']) {
      const parsed = referenceAt(source);
      const blocks = importBlocks(source, {engine: 'xelatex'});
      const roundtrip = blocks.length === 1 && blocks[0].type === 'raw' && serialize(blocks[0]) === source;
      if (parsed !== null) errors.push('non-executable macro parsed as citation: ' + source);
      if (!roundtrip) errors.push('non-executable macro raw mismatch: ' + source);
      rawSamples.push({source, parsedIsNull: parsed === null,
        type: blocks[0]?.type ?? null, roundtrip});
    }
    report.rawBoundaries = {
      status: errors.length ? 'FAIL' : 'PASS',
      p368: {supported: placeholderConfig?.supported, executable: placeholderConfig?.executable,
        placeholder: placeholderConfig?.placeholder, backend: placeholderConfig?.backend,
        sourcePreserved: placeholderSource, structured: placeholderStructured,
        roundtripPreserved: placeholderRoundtrip.includes('\\begin{refsection}')},
      unknownDatamodel: {supported: datamodelConfig?.supported, executable: datamodelConfig?.executable,
        datamodel: datamodelConfig?.datamodel, datamodelSupported: datamodelConfig?.datamodelSupported,
        owner: environmentOwner('refsection', datamodelDefs).owner},
      missingStyle: {supported: missingStyleConfig?.supported, styleSupported: missingStyleConfig?.styleSupported,
        styleMode: missingStyleConfig?.styleMode, sourcePreserved: missingStyleSource.start?.includes('\\usepackage[style=apa]{biblatex}')},
      rawSamples,
      errors,
    };
    if (errors.length) failures += 1;
    console.log(`${errors.length ? 'FAIL' : 'PASS'}: raw boundaries` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // Scope edit, undo/redo and sibling isolation through ProseMirror history.
  {
    const errors = [];
    const definitions = loadEnvironmentDefinitions(
      '\\documentclass{article}\n\\usepackage[backend=biber,style=alphabetic]{biblatex}\n');
    const scopeAttrs = Object.fromEntries(
      ['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options'].map(key => [key, {default: null}]));
    const spec = new Schema({
      marks: {bold: {}, italic: {}},
      nodes: {
        doc: {content: 'block*'},
        text: {group: 'inline'},
        paragraph: {group: 'block', content: 'inline*'},
        cite: {group: 'inline', inline: true, atom: true, attrs: scopeAttrs},
        blockquote: {group: 'block', content: 'block*', attrs: {
          latexEnvironment: {default: null},
          environmentParameters: {default: null},
          environmentSource: {default: null},
        }},
      },
    });
    const {EditorState} = await import('@tiptap/pm/state');
    const {history, undo, redo} = await import('@tiptap/pm/history');
    const source = String.raw`\begin{refsection}[refs.bib]
First \parencite{one}.

\begin{refsegment}
Inner \textcite{two}.
\end{refsegment}
\end{refsection}`;
    const imported = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
    const doc = spec.nodeFromJSON({type: 'doc', content: imported});
    let state = EditorState.create({schema: spec, doc, plugins: [history()]});
    const text = () => serialize(state.doc.toJSON());
    const before = text();
    if (before.trim() !== source) errors.push('scope initial import roundtrip mismatch');
    const citePositions = [];
    state.doc.descendants((node, pos) => { if (node.type.name === 'cite') citePositions.push(pos); });
    if (citePositions.length < 2) errors.push('scope cites not imported');
    if (citePositions.length >= 1) {
      const citeNode = state.doc.nodeAt(citePositions[0]);
      state = state.apply(state.tr.setNodeMarkup(citePositions[0], undefined,
        {...citeNode.attrs, key: 'three'}).setMeta('addToHistory', true));
      const edited = text();
      if (!edited.includes('First \\parencite{three}.')) errors.push('outer edit missing');
      if (!edited.includes('Inner \\textcite{two}.')) errors.push('outer edit touched inner segment');
      let tr = null;
      if (!undo(state, next => { tr = next; })) errors.push('outer undo unavailable');
      else { state = state.apply(tr); if (text() !== before) errors.push('outer undo did not restore source'); }
      tr = null;
      if (!redo(state, next => { tr = next; })) errors.push('outer redo unavailable');
      else { state = state.apply(tr); if (text() !== edited) errors.push('outer redo mismatch'); }
      if (!undo(state, next => { tr = next; })) errors.push('undo before inner edit unavailable');
      else state = state.apply(tr);
      const positions = [];
      state.doc.descendants((node, pos) => { if (node.type.name === 'cite') positions.push(pos); });
      const innerNode = state.doc.nodeAt(positions[1]);
      state = state.apply(state.tr.setNodeMarkup(positions[1], undefined,
        {...innerNode.attrs, key: 'four'}).setMeta('addToHistory', true));
      const innerEdited = text();
      if (!innerEdited.includes('Inner \\textcite{four}.')) errors.push('inner edit missing');
      if (!innerEdited.includes('First \\parencite{one}.')) errors.push('inner edit touched outer section');
      if (!innerEdited.includes('\\begin{refsection}[refs.bib]') ||
          !innerEdited.includes('\\end{refsegment}') || !innerEdited.includes('\\end{refsection}'))
        errors.push('inner edit lost scope delimiters');
      tr = null;
      if (!undo(state, next => { tr = next; })) errors.push('inner undo unavailable');
      else { state = state.apply(tr); if (text() !== before) errors.push('inner undo did not restore source'); }
    }
    report.scopeIsolation = {
      status: errors.length ? 'FAIL' : 'PASS',
      sourceRoundtrip: before.trim() === source,
      errors,
    };
    if (errors.length) failures += 1;
    console.log(`${errors.length ? 'FAIL' : 'PASS'}: scope edit/undo/roundtrip isolation` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  // Article text/math regression with biblatex and real backend.
  {
    const directory = join(work, 'article-regression');
    mkdirSync(directory, {recursive: true});
    const tex = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{biblatex}
\addbibresource{refs.bib}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Citation: \parencite{alpha}.
\printbibliography
\end{document}
`;
    const compiled = compileArtifacts(directory, {tex, bib: BIB, backend: 'biber'});
    const errors = [...compiled.errors];
    const flat = flatten(deLigature(compiled.text ?? ''));
    expectContains(errors, flat, 'Article text and inline math', 'article text');
    expectContains(errors, flat, 'Citation: [1].', 'article citation');
    expectContains(errors, flat, 'The Art of Computer Programming', 'article bibliography');
    if (errors.length) failures += 1;
    report.articleRegression = {
      status: errors.length ? 'FAIL' : 'PASS',
      browserModel: citationConfiguration('\\usepackage{biblatex}')?.supported === false,
      steps: compiled.steps.map(step => ({tool: step.tool, phase: step.phase, exit: step.exit})),
      artifacts: {bcf: compiled.artifacts.bcf, bbl: compiled.artifacts.bbl, blg: compiled.artifacts.blg},
      pdf: {pages: compiled.info?.parsed?.pages ?? null, text: compiled.text,
        fonts: compiled.fonts?.raw ?? null, bboxPages: compiled.bbox?.parsed?.pages?.length ?? 0},
      errors,
    };
    console.log(`${errors.length ? 'FAIL' : 'PASS'}: article text/math regression` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  }

  const reportJson = JSON.stringify(report, null, 2);
  try {
    if (outArg) {
      mkdirSync(dirname(outArg), {recursive: true});
      writeFileSync(outArg, reportJson);
      console.log(`Report: ${outArg}`);
    } else {
      console.log(reportJson);
    }
  } finally {
    rmSync(work, {recursive: true, force: true});
  }
  if (failures) process.exitCode = 1;
}
