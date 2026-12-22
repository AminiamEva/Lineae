#!/usr/bin/env node
/**
 * Block 3A step 3 acceptance: classic cite and natbib citation commands via
 * real XeLaTeX + BibTeX + XeLaTeX stabilisation. External tools run only in
 * this test process; browser code never invokes or claims BibTeX success.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step3.mjs [--out=<report.json>]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {createCitationLibrary} from '../../apps/web/src/editor/citation-library.js';
import {citationConfiguration, formatCitation} from '../../apps/web/src/editor/references.js';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {referenceAt, serializeReference} from '../../apps/web/latex/reference-commands.mjs';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const BIB = [
  '@article{one, author={Ada Lovelace}, title={Analytical Engine Notes}, year={1843}}',
  '@article{two, author={Alan Turing}, title={Computing Machinery}, year={1950}}',
  '@article{three, author={Grace Hopper}, title={Compiler Design}, year={1952}}',
  '@article{four, author={Donald Knuth}, title={The TeXbook}, year={1984}}',
  '@article{five, author={Leslie Lamport}, title={Document Preparation}, year={1986}}',
  '@article{six, author={Edsger Dijkstra}, title={Shortest Paths}, year={1959}}',
  '@article{seven, author={Barbara Liskov}, title={Data Abstraction}, year={1974}}',
  '@article{team, author={Ada Lovelace and Alan Turing and Grace Hopper}, title={Team Paper}, year={2002}}',
  '@article{zh, author={张三}, title={中文条目}, year={2020}}',
  '@article{mix, author={张三 and Ada Lovelace}, title={中英混排条目}, year={2021}}',
].join('\n') + '\n';

const readSafe = path => existsSync(path) ? readFileSync(path, 'utf8') : null;

if (!toolchain.commands.xelatex || !toolchain.commands.bibtex) {
  console.log('BLOCKED: xelatex or bibtex unavailable; step 3 verification is UNVERIFIED.');
  process.exitCode = 2;
} else {
  const library = createCitationLibrary();
  await library.addFile(new File([BIB], 'refs.bib', {type: 'text/plain'}));
  const work = mkdtempSync(join(tmpdir(), 'lineae-3a-step3-'));
  const versionMap = toolchain.versions().versions;
  const report = {
    engine: 'xelatex',
    pipeline: 'xelatex -> bibtex -> xelatex -> xelatex until .aux stabilises',
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) =>
      [name, {command, version: versionMap[name]}])),
    cases: [],
    rawBoundaries: null,
    articleRegression: null,
  };
  let failures = 0;

  const citationCommandsFromBody = body => {
    const commands = [];
    const pattern = /\\[A-Za-z]*cite[A-Za-z]*\*?(?:\[[^\]]*\])*(?:\{[^{}]*\})+?(?=\s|[.,;])/g;
    for (const match of body.matchAll(pattern)) commands.push(match[0]);
    return [...new Set(commands)];
  };

  const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matchesText = (haystack, needle, thinComma) => {
    if (!thinComma) return haystack.includes(needle);
    const pattern = needle.split(', ').map(escapeRegex).join(', ?');
    return new RegExp(pattern).test(haystack);
  };
  const parseAuxCitations = source => {
    const map = new Map();
    for (const match of (source ?? '').matchAll(/\\bibcite\{([^}]+)\}\{/g)) {
      const valueStart = match.index + match[0].length;
      let cursor = valueStart;
      let depth = 1;
      for (; cursor < source.length; cursor++) {
        if (source[cursor] === '{') depth++;
        else if (source[cursor] === '}') {
          depth--;
          if (depth === 0) break;
        }
      }
      const value = source.slice(valueStart, cursor);
      const label = value.startsWith('{') ? value.slice(1, value.indexOf('}')) : value;
      map.set(match[1], label);
    }
    return map;
  };
  const isRunningHeader = (line, pages) => {
    const page = pages[line.page - 1];
    if (!page) return false;
    const width = page.width ?? 0;
    return page.lines.some(other => other !== line && /^\d+$/.test(other.text.trim()) &&
      Math.abs(other.yMin - line.yMin) <= 5 && other.xMax > width * 0.7);
  };
  const inspectCase = (name, {id = null, main, style, expectedTexts = [], checks = [],
    spacingCheck = null, bibliographyText = [], citationNeedle = null, assertNoPackage = false,
    thinComma = false}) => {
    const directory = join(work, name);
    mkdirSync(directory, {recursive: true});
    writeFileSync(join(directory, 'main.tex'), main);
    writeFileSync(join(directory, 'refs.bib'), BIB);
    const errors = [];
    const steps = [];
    const runXe = phase => {
      const result = spawnSync(toolchain.commands.xelatex,
        ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'],
        {cwd: directory, encoding: 'utf8', env: toolchain.env, timeout: 120000});
      steps.push({tool: 'xelatex', phase, exit: result.status,
        signal: result.signal ?? null, error: result.error?.message ?? null,
        tail: (result.stdout ?? '').split(/\r?\n/).slice(-4).join('\n')});
      if (result.status !== 0)
        errors.push(`xelatex ${phase} exit ${result.status}${result.error ? ': ' + result.error.message : ''}`);
      return result;
    };
    let stable = false, xelatexRuns = 0, bibtexExit = null;
    runXe('initial');
    xelatexRuns += 1;
    if (!errors.length) {
      const bib = spawnSync(toolchain.commands.bibtex, ['main'],
        {cwd: directory, encoding: 'utf8', env: toolchain.env, timeout: 120000});
      bibtexExit = bib.status;
      steps.push({tool: 'bibtex', phase: 'bibliography', exit: bib.status,
        stdout: (bib.stdout ?? '').trim(), stderr: (bib.stderr ?? '').trim()});
      if (bib.status !== 0) errors.push(`bibtex exit ${bib.status}`);
    }
    if (!errors.length) {
      let previous = null;
      for (let run = 1; run <= 4; run++) {
        runXe(`post-bibtex-${run}`);
        xelatexRuns += 1;
        if (errors.length) break;
        const aux = readSafe(join(directory, 'main.aux'));
        if (previous !== null && aux === previous) { stable = true; break; }
        previous = aux;
      }
      if (!errors.length && !stable) errors.push('aux did not stabilise within 4 runs after bibtex');
    }
    const aux = readSafe(join(directory, 'main.aux'));
    const bbl = readSafe(join(directory, 'main.bbl'));
    const blg = readSafe(join(directory, 'main.blg'));
    const bstQuery = spawnSync('kpsewhich', [style + '.bst'], {encoding: 'utf8', env: toolchain.env});
    const bstPath = (bstQuery.stdout ?? '').trim();
    const bstExists = Boolean(bstPath) && existsSync(bstPath);
    if (!bstExists) errors.push(`style file missing: ${style}.bst`);
    if (!aux?.includes(`\\bibstyle{${style}}`)) errors.push('aux missing \\bibstyle');
    if (!aux?.includes('\\bibdata{refs}')) errors.push('aux missing \\bibdata');
    if (!aux || !/\\bibcite\{/.test(aux)) errors.push('aux missing \\bibcite');
    if (!/\\bibitem(?:\[[^\]]*\])?\{/.test(bbl ?? '')) errors.push('bbl missing \\bibitem');
    if (!blg?.trim()) errors.push('blg missing');
    else if (!blg.includes(style)) errors.push('blg does not mention style ' + style);

    const info = toolchain.readPdfInfo(directory);
    const text = toolchain.readPdfText(directory);
    const fonts = toolchain.readPdfFonts(directory);
    const bbox = toolchain.readPdfBbox(directory);
    if (!info?.parsed?.pages) errors.push('pdfinfo failed');
    if (text === null) errors.push('pdftotext failed');
    if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
    if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
    const flat = (text ?? '').replace(/\s+/g, ' ');
    for (const needle of expectedTexts)
      if (!matchesText(flat, needle, thinComma)) errors.push('PDF missing expected text: ' + needle);
    for (const needle of bibliographyText)
      if (!flat.includes(needle)) errors.push('PDF missing bibliography text: ' + needle);

    const numbers = parseAuxCitations(aux);
    const preamble = main.slice(0, main.indexOf('\\begin{document}'));
    if (assertNoPackage) {
      if (citationConfiguration(preamble, {style}) !== null)
        errors.push('article baseline unexpectedly has a citation package configuration');
    }
    const modelChecks = [];
    for (const check of checks) {
      const formatted = formatCitation(check.attrs, {preamble, style, library, numbers});
      if (!formatted) {
        errors.push(`model returned null for ${check.label}`);
        modelChecks.push({label: check.label, text: null});
        continue;
      }
      const expected = check.label + ': ' + formatted.text + '.';
      if (!matchesText(flat, expected, thinComma)) errors.push('PDF missing model text: ' + expected);
      modelChecks.push({label: check.label, text: formatted.text});
    }
    if (spacingCheck) {
      const formatted = formatCitation(spacingCheck, {preamble, style, library, numbers});
      if (!formatted) errors.push('model returned null for spacing check');
      else {
        const tight = `Tight: Word${formatted.adjust ? ' ' : ''}${formatted.text}.`;
        const spaced = `Spaced: Word ${formatted.text}.`;
        if (!matchesText(flat, tight, thinComma)) errors.push('PDF missing adjusted spacing: ' + tight);
        if (!matchesText(flat, spaced, thinComma)) errors.push('PDF missing existing spaced citation: ' + spaced);
        modelChecks.push({label: 'Tight', text: formatted.text, adjust: formatted.adjust});
        modelChecks.push({label: 'Spaced', text: formatted.text});
      }
    }

    const body = main.slice(main.indexOf('\\begin{document}'));
    const roundtrip = citationCommandsFromBody(body).map(source => {
      const parsed = referenceAt(source);
      const result = parsed ? serializeReference({
        command: parsed.command,
        starred: parsed.starred,
        key: parsed.key,
        options: parsed.options,
        sourceCommand: source,
      }, 'cite') : null;
      if (result !== source) errors.push('citation source roundtrip mismatch: ' + source);
      return {source, roundtrip: result === source};
    });

    const pageLines = (bbox?.parsed?.pages ?? []).flatMap((page, pageIndex) =>
      page.lines.map(line => ({page: pageIndex + 1, ...line})));
    const lineBox = line => line ? ({
      page: line.page, xMin: line.xMin, yMin: line.yMin,
      xMax: line.xMax, yMax: line.yMax, text: line.text,
    }) : null;
    const referenceLine = pageLines.find(line =>
      /^(References|参考文献)\s*$/.test(line.text.trim()) &&
      !isRunningHeader(line, bbox?.parsed?.pages ?? []));
    const citationLine = citationNeedle
      ? pageLines.find(line => line.text.includes(citationNeedle)) : null;
    const firstEntryLine = referenceLine
      ? pageLines[pageLines.indexOf(referenceLine) + 1] ?? null : null;
    if (!referenceLine) errors.push('bbox missing References heading');
    if (citationNeedle && !citationLine) errors.push('bbox missing citation line: ' + citationNeedle);
    if (citationLine && referenceLine) {
      if (citationLine.page > referenceLine.page)
        errors.push('citation appears after bibliography page');
      else if (citationLine.page === referenceLine.page &&
        citationLine.yMin > referenceLine.yMin)
        errors.push('citation appears below bibliography heading');
    }

    const status = errors.length ? 'FAIL' : 'PASS';
    if (errors.length) failures += 1;
    report.cases.push({
      id, name, status, style, xelatexRuns, auxStable: stable, bibtexExit, steps,
      aux: {
        hasBibstyle: Boolean(aux?.includes(`\\bibstyle{${style}}`)),
        hasBibdata: Boolean(aux?.includes('\\bibdata{refs}')),
        bibcite: [...(aux ?? '').matchAll(/\\bibcite\{[^}]+\}(?:\{[^}]*\})?/g)].map(match => match[0]),
        raw: aux,
      },
      bbl, blg,
      bst: {queryExit: bstQuery.status, path: bstPath, exists: bstExists},
      pdf: {
        pages: info?.parsed?.pages ?? null,
        fonts: fonts?.raw ?? null,
        bboxPages: bbox?.parsed?.pages?.length ?? 0,
        citationBox: lineBox(citationLine),
        bibliographyBox: lineBox(referenceLine),
        firstBibliographyEntryBox: lineBox(firstEntryLine),
        text,
      },
      modelChecks,
      roundtrip,
      errors,
    });
    console.log(`${status}: ${id ? id + ' ' : ''}${name}` +
      (errors.length ? ' - ' + errors.join('; ') : ''));
  };

  const citeBody = options => String.raw`
\begin{document}
中文说明：cite 宏包默认排序、压缩与间距调整。
All: \cite{one,two,three,four,five,six,seven}.
Sample: \cite{seven,one,two,three}.
Pair: \cite{one,two}.
Gap: \cite{one,three}.
Note: \cite[p.~3]{one}.
Tight: Word\cite{seven,one,two,three}.
Spaced: Word \cite{seven,one,two,three}.
Chinese: \cite{zh,mix}.
\bibliographystyle{unsrt}
\bibliography{refs}
\end{document}
`;
  const citeMain = options => `\\documentclass{ctexart}\n\\usepackage${options}{cite}\n` + citeBody(options);
  const citeChecks = [
    {label: 'All', attrs: {command: 'cite', key: 'one,two,three,four,five,six,seven'}},
    {label: 'Sample', attrs: {command: 'cite', key: 'seven,one,two,three'}},
    {label: 'Pair', attrs: {command: 'cite', key: 'one,two'}},
    {label: 'Gap', attrs: {command: 'cite', key: 'one,three'}},
    {label: 'Note', attrs: {command: 'cite', key: 'one', options: ['p.~3']}},
    {label: 'Chinese', attrs: {command: 'cite', key: 'zh,mix'}},
  ];
  inspectCase('cite-default', {
    id: 'P122', main: citeMain(''), style: 'unsrt',
    expectedTexts: ['All: [1–7].', 'Sample: [1–3, 7].', 'Pair: [1, 2].', 'Gap: [1, 3].',
      'Note: [1, p. 3].', 'Tight: Word [1–3, 7].', 'Spaced: Word [1–3, 7].', 'Chinese: [8, 9].'],
    checks: citeChecks,
    spacingCheck: {command: 'cite', key: 'seven,one,two,three'},
    bibliographyText: ['中文条目', '中英混排条目', '张三', 'Analytical engine notes'],
    citationNeedle: 'Sample:', thinComma: true,
  });
  inspectCase('cite-noadjust', {
    id: 'P397', main: citeMain('[noadjust]'), style: 'unsrt',
    expectedTexts: ['All: [1–7].', 'Sample: [1–3, 7].', 'Tight: Word[1–3, 7].',
      'Spaced: Word [1–3, 7].', 'Note: [1, p. 3].'],
    checks: citeChecks,
    spacingCheck: {command: 'cite', key: 'seven,one,two,three'},
    bibliographyText: ['中文条目', '张三'],
    citationNeedle: 'Sample:', thinComma: true,
  });

  const authorYearBody = String.raw`
\begin{document}
中文说明：natbib 作者年与圆括号模式。
Default: \citep{one}.
Text: \citet{one}.
Multiple: \citep{one,two}.
Notes: \citep[see][p.~3]{one,seven}.
Team: \citeauthor{team}.
Full: \citet*{team}.
Chinese: \citep{zh,mix}.
\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}
`;
  const authorYearMain = options => `\\documentclass{ctexart}\n\\usepackage${options}{natbib}\n` + authorYearBody;
  const authorYearChecks = [
    {label: 'Default', attrs: {command: 'citep', key: 'one'}},
    {label: 'Text', attrs: {command: 'citet', key: 'one'}},
    {label: 'Multiple', attrs: {command: 'citep', key: 'one,two'}},
    {label: 'Notes', attrs: {command: 'citep', key: 'one,seven', options: ['see', 'p.~3']}},
    {label: 'Team', attrs: {command: 'citeauthor', key: 'team'}},
    {label: 'Full', attrs: {command: 'citet', starred: true, key: 'team'}},
    {label: 'Chinese', attrs: {command: 'citep', key: 'zh,mix'}},
  ];
  const plainnatTexts = ['Default: [Lovelace, 1843].', 'Text: Lovelace [1843].',
    'Multiple: [Lovelace, 1843, Turing, 1950].',
    'Notes: [see Lovelace, 1843, Liskov, 1974, p. 3].',
    'Team: Lovelace et al.', 'Full: Lovelace, Turing, and Hopper [2002].',
    'Chinese: [张三, 2020, 张三 and Lovelace, 2021].'];
  for (const [id, name, options] of [
    ['P181', 'natbib-default', ''],
    ['P948', 'natbib-authoryear', '[authoryear]'],
  ]) {
    inspectCase(name, {
      id, main: authorYearMain(options), style: 'plainnat',
      expectedTexts: plainnatTexts, checks: authorYearChecks,
      bibliographyText: ['中文条目', '中英混排条目', '张三 and Ada Lovelace'],
      citationNeedle: 'Default:',
    });
  }
  inspectCase('natbib-round', {
    id: 'P949', main: authorYearMain('[round]'), style: 'plainnat',
    expectedTexts: ['Default: (Lovelace, 1843).', 'Text: Lovelace (1843).',
      'Multiple: (Lovelace, 1843; Turing, 1950).',
      'Notes: (see Lovelace, 1843; Liskov, 1974, p. 3).',
      'Team: Lovelace et al.', 'Full: Lovelace, Turing, and Hopper (2002).',
      'Chinese: (张三, 2020; 张三 and Lovelace, 2021).'],
    checks: authorYearChecks,
    bibliographyText: ['中文条目', '张三 and Ada Lovelace'],
    citationNeedle: 'Default:',
  });

  const numericBody = String.raw`
\begin{document}
中文说明：natbib 数字模式。
All: \cite{one,two,three,four,five,six,seven}.
Order: \cite{seven,one,two,three}.
Pair: \citep{one,two}.
Gap: \citep{one,three}.
Note: \citep[see][p.~3]{seven,one,two,three}.
Chinese: \citep{zh,mix}.
TextNum: \citet{one}.
\bibliographystyle{unsrtnat}
\bibliography{refs}
\end{document}
`;
  const numericMain = options => `\\documentclass{ctexart}\n\\usepackage${options}{natbib}\n` + numericBody;
  const numericChecks = [
    {label: 'All', attrs: {command: 'cite', key: 'one,two,three,four,five,six,seven'}},
    {label: 'Order', attrs: {command: 'cite', key: 'seven,one,two,three'}},
    {label: 'Pair', attrs: {command: 'citep', key: 'one,two'}},
    {label: 'Gap', attrs: {command: 'citep', key: 'one,three'}},
    {label: 'Note', attrs: {command: 'citep', key: 'seven,one,two,three', options: ['see', 'p.~3']}},
    {label: 'Chinese', attrs: {command: 'citep', key: 'zh,mix'}},
    {label: 'TextNum', attrs: {command: 'citet', key: 'one'}},
  ];
  const numericCases = [
    ['P544', 'natbib-numbers', '[numbers]',
      ['Order: [7, 1, 2, 3].', 'Pair: [1, 2].', 'Gap: [1, 3].',
        'Note: [see 7, 1, 2, 3, p. 3].', 'Chinese: [8, 9].', 'TextNum: Lovelace [1].']],
    ['P545', 'natbib-numbers-sort', '[numbers,sort]',
      ['Order: [1, 2, 3, 7].', 'Pair: [1, 2].', 'Gap: [1, 3].',
        'Note: [see 1, 2, 3, 7, p. 3].', 'Chinese: [8, 9].', 'TextNum: Lovelace [1].']],
    ['P316', 'natbib-numbers-sort-compress', '[numbers,sort&compress]',
      ['Order: [1–3, 7].', 'Pair: [1, 2].', 'Gap: [1, 3].',
        'Note: [see 1–3, 7, p. 3].', 'Chinese: [8, 9].', 'TextNum: Lovelace [1].']],
  ];
  for (const [id, name, options, expected] of numericCases) {
    inspectCase(name, {
      id, main: numericMain(options), style: 'unsrtnat',
      expectedTexts: expected, checks: numericChecks,
      bibliographyText: ['中文条目', '张三'],
      citationNeedle: 'Order:',
    });
  }

  inspectCase('article-unsrt-text-math', {
    main: String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Citation: \cite{one}.
\bibliographystyle{unsrt}
\bibliography{refs}
\end{document}
`, style: 'unsrt', assertNoPackage: true,
    expectedTexts: ['Article text', 'Citation: [1].', 'References'],
    bibliographyText: ['Lovelace', 'Analytical engine notes'],
    citationNeedle: 'Citation:',
  });

  const rawErrors = [];
  const placeholderPreamble = '\\documentclass{ctexart}\n\\usepackage[...]{natbib}\n\\begin{document}\nSee \\citep{one}.\n\\end{document}\n';
  const placeholderConfig = citationConfiguration('\\usepackage[...]{natbib}', {style: 'plainnat'});
  if (placeholderConfig.supported !== false || placeholderConfig.executable !== false)
    rawErrors.push('P947 placeholder treated as executable');
  if (formatCitation({command: 'citep', key: 'one'},
    {preamble: '\\usepackage[...]{natbib}', style: 'plainnat', library}) !== null)
    rawErrors.push('P947 placeholder produced citation model');
  const parsedPlaceholder = parseDocument(placeholderPreamble);
  const placeholderSource = parsedPlaceholder.start.includes('\\usepackage[...]{natbib}') &&
    parsedPlaceholder.blocks.join('\n').includes('\\citep{one}');
  if (!placeholderSource) rawErrors.push('P947 placeholder preamble/source was not preserved');
  const unknownStyleConfig = citationConfiguration('\\usepackage{natbib}', {style: 'customstyle'});
  if (unknownStyleConfig.supported !== false) rawErrors.push('unknown bibliography style accepted');
  if (formatCitation({command: 'citep', key: 'one'},
    {preamble: '\\usepackage{natbib}', style: 'customstyle', library}) !== null)
    rawErrors.push('unknown bibliography style produced citation model');
  const rawSamples = [];
  for (const source of ['\\citetalias{one}', '\\citetext{note}', '\\mycite{one}', '\\bibliographystyle{customstyle}']) {
    const blocks = importBlocks(source, {engine: 'xelatex'});
    const roundtrip = blocks.length === 1 && blocks[0].type === 'raw' && serialize(blocks[0]) === source;
    if (!roundtrip) rawErrors.push('raw boundary mismatch: ' + source);
    rawSamples.push({source, type: blocks[0]?.type ?? null, roundtrip});
  }
  report.rawBoundaries = {
    status: rawErrors.length ? 'FAIL' : 'PASS',
    p947: {supported: placeholderConfig.supported, executable: placeholderConfig.executable,
      model: null, sourcePreserved: placeholderSource},
    unknownStyle: {supported: unknownStyleConfig.supported, source: '\\bibliographystyle{customstyle}'},
    rawSamples,
    errors: rawErrors,
  };
  if (rawErrors.length) failures += 1;
  console.log(`${rawErrors.length ? 'FAIL' : 'PASS'}: raw boundaries (P947, unknown style/macro)` +
    (rawErrors.length ? ' - ' + rawErrors.join('; ') : ''));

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
