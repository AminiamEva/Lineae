#!/usr/bin/env node
/**
 * Block 3A step 5 acceptance: biblatex sorting, encoding, label and indexing
 * options P670-P687 with real Biber and XeLaTeX in external temp dirs.
 * Browser code is only checked for static configuration/raw boundaries.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step5.mjs [--out=<report.json>] [--probe]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  compileBiblatex, expectContains, expectNotContains, expectOrder, flatten, compact, deLigature,
  fontsSignature, bboxSignature, compareLayout, flatLines, readSafe, readBufferSafe,
  makeWorkDirectory,
} from './block-3a-step-common.mjs';
import {scanTexCitations} from '../../apps/web/bib/index.mjs';
import {citationConfiguration, formatCitation} from '../../apps/web/src/editor/references.js';
import {loadEnvironmentDefinitions, environmentOwner} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {Schema} from '@tiptap/pm/model';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const probe = process.argv.includes('--probe');
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}, doi={10.1000/alpha}, url={https://example.org/alpha}, isbn={9780201896831}, eprint={1234.5678}, eprinttype={arxiv}}',
  '@article{many, author={Alpha, Anna and Beta, Bob and Gamma, Carl and Delta, Dan and Epsilon, Eve and Zeta, Zoe and Eta, Hank and Theta, Ivy}, title={Many Authors}, year={2020}, journal={J2}, doi={10.1000/many}, url={https://example.org/many}, isbn={9780201896832}, eprint={8765.4321}, eprinttype={arxiv}}',
  '@article{beta, author={Turing, Alan M.}, title={Computing Machinery}, year={1950}, journal={Mind}}',
  '@article{yearA, author={Zeta, Zoe}, title={Alpha Title}, year={2001}, journal={J}}',
  '@article{yearB, author={Alpha, Anna}, title={Zeta Title}, year={2001}, journal={J}}',
  '@article{yearC, author={Beta, Bob}, title={Mid Title}, year={2002}, journal={J}}',
  '@article{smith1, author={Smith, John}, title={Beta Work}, year={2018}, journal={SJ}}',
  '@article{smith2, author={Smith, John}, title={Alpha Work}, year={2021}, journal={SJ}}',
  '@article{smith3, author={Smith, John}, title={Alpha Work}, year={2019}, journal={SJ}}',
  '@article{smith4, author={Smith, John}, title={Zeta Work}, year={2020}, journal={SJ}}',
  '@article{umlaut1, author={Älpler, Anton}, title={Zwei}, year={2018}, journal={J}}',
  '@article{umlaut2, author={Zander, Zoë}, title={Eins}, year={2019}, journal={J}}',
  '@book{read, author={Reader, Rita}, title={Reading Book}, year={2019}, publisher={Press}, annotation={Read annotation text}, abstract={Read abstract text}}',
  '@article{zh, author={张三}, title={中文题名}, year={2020}, journal={中文期刊}}',
  '@article{mix, author={张三 and Ada Lovelace}, title={中英混排题名}, year={2021}, journal={混合期刊}}',
].join('\n') + '\n';

const ASCII_BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}}',
  '@article{beta, author={Turing, Alan M.}, title={Computing Machinery}, year={1950}, journal={Mind}}',
].join('\n') + '\n';

const UTF8_BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}}',
  '@article{muller, author={Müller, Jörg}, title={Über die Analyse}, year={2019}, journal={Zeitschrift für Physik}}',
  '@article{zh, author={张三}, title={中文题名}, year={2020}, journal={中文期刊}}',
  '@article{mix, author={张三 and Ada Lovelace}, title={中英混排题名}, year={2021}, journal={混合期刊}}',
].join('\n') + '\n';

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119') + '/data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples';
const EXAMPLES_BIB = 'C:/texlive/2025/texmf-dist/bibtex/bib/biblatex/biblatex/biblatex-examples.bib';

const texDocument = ({options, body, ctex = true}) => [
  `\\documentclass{${ctex ? 'ctexart' : 'article'}}`,
  `\\usepackage[${options}]{biblatex}`,
  '\\addbibresource{refs.bib}',
  '\\begin{document}',
  body,
  '\\end{document}',
  '',
].join('\n');

const CASES = [
  {
    id: 'P670',
    options: 'backend=biber, style=alphabetic, sorting=ynt',
    body: [
      '\\cite{yearB,yearA,yearC,alpha}',
      '\\nocite{*}',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[Knu84]', 'P670 alphabetic cite');
      expectOrder(errors, flat, 'Computing Machinery', 'The Art of Computer Programming', 'P670 ynt 1950 before 1984');
      expectOrder(errors, flat, 'The Art of Computer Programming', 'Zeta Title', 'P670 ynt 1984 before 2001');
      expectOrder(errors, flat, 'Zeta Title', 'Alpha Title', 'P670 ynt year before name/title');
      expectOrder(errors, flat, 'Alpha Title', 'Mid Title', 'P670 ynt 2001 before 2002');
    },
  },
  {
    id: 'P671',
    options: 'backend=biber, style=authoryear-icomp, sortlocale=de_DE, natbib=true, url=false, doi=true, eprint=false',
    body: [
      '\\citep{alpha}',
      '\\citep[see][p.~2]{alpha}',
      '\\citep{yearA,yearB}',
      '\\nocite{*}',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '(Knuth, 1984)', 'P671 authoryear-icomp natbib cite');
      expectContains(errors, flat, '(see ibid., p. 2)', 'P671 prenote/postnote and icomp repeat');
      expectContains(errors, flat, '(Alpha, 2001; Zeta, 2001)', 'P671 icomp grouped cite');
      expectContains(errors, flat, 'doi', 'P671 DOI visible');
      expectContains(errors, flat, '10.1000/alpha', 'P671 DOI value');
      expectNotContains(errors, flat, 'https://example.org/alpha', 'P671 url=false');
      expectNotContains(errors, flat, '1234.5678', 'P671 eprint=false');
      expectOrder(errors, flat, 'Alpha, Anna', 'Älpler, Anton', 'P671 de_DE umlaut collation');
      expectOrder(errors, flat, 'Älpler, Anton', 'Beta, Bob', 'P671 de_DE umlaut before B');
      expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
        "locale 'de_DE'", 'P671 Biber sort locale');
    },
  },
  {
    id: 'P672',
    options: 'backend=biber,autolang=hyphen,sorting=none,style=numeric,maxbibnames=99,doi=false,isbn=false,maxcitenames=2',
    body: [
      '\\cite{many}',
      '\\cite{alpha}',
      '\\nocite{*}',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[1]', 'P672 numeric cite 1');
      expectContains(errors, flat, '[2]', 'P672 numeric cite 2');
      for (const author of ['Anna Alpha', 'Bob Beta', 'Carl Gamma', 'Dan Delta', 'Eve Epsilon', 'Zoe Zeta', 'Hank Eta', 'Ivy Theta']) {
        expectContains(errors, flat, author, 'P672 maxbibnames=99 author');
      }
      expectContains(errors, flat, 'Many Authors', 'P672 entry');
      expectNotContains(errors, flat, '10.1000/many', 'P672 doi=false');
      expectNotContains(errors, flat, '9780201896831', 'P672 isbn=false');
      expectOrder(errors, flat, 'Many Authors', 'The Art of Computer Programming', 'P672 sorting=none citation order');
    },
  },
  {
    id: 'P673',
    options: 'backref=true',
    body: [
      '\\cite{alpha,zh}',
      '\\newpage',
      '\\cite{beta,mix}',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'cit. on p. 1', 'P673 backref page 1');
      expectContains(errors, flat, 'cit. on p. 2', 'P673 backref page 2');
      expectContains(errors, flat, '中文题名', 'P673 Chinese entry');
      expectContains(errors, flat, '中英混排题名', 'P673 mixed entry');
    },
  },
  {
    id: 'P674',
    options: 'bibencoding=ascii',
    cjk: false,
    bib: ASCII_BIB,
    body: '\\cite{alpha,beta}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[1, 2]', 'P674 ascii citations');
      expectContains(errors, flat, 'The Art of Computer Programming', 'P674 ascii entry');
      expectContains(errors, flat, 'Computing Machinery', 'P674 ascii entry 2');
      expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
        'Reading ascii input as UTF-8', 'P674 Biber ascii decoding log');
      expectContains(errors, result.artifacts.log, "Data encoding 'ascii' specified", 'P674 biblatex encoding log');
      expectNotContains(errors, result.fonts?.raw, 'SimSun', 'P674 ASCII-only PDF has no CJK font');
    },
  },
  {
    id: 'P675',
    options: 'bibencoding=utf8',
    bib: UTF8_BIB,
    body: '\\cite{muller,zh,mix}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Müller', 'P675 UTF-8 author');
      expectContains(errors, flat, 'Über die Analyse', 'P675 UTF-8 title');
      expectContains(errors, flat, '中文题名', 'P675 UTF-8 Chinese title');
      expectContains(errors, flat, '中英混排题名', 'P675 UTF-8 mixed title');
      expectContains(errors, result.artifacts.log, "Data encoding 'utf8' specified", 'P675 biblatex encoding log');
      expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
        "Writing 'main.bbl' with encoding 'UTF-8'", 'P675 Biber UTF-8 bbl log');
    },
  },
  {
    id: 'P676',
    options: 'defernumbers=true',
    body: 'First: \\cite{beta}. Second: \\cite{alpha}.\n\\nocite{zh,mix}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'First: [2]. Second: [1].', 'P676 defernumbers citation labels');
      expectOrder(errors, flat, 'Knuth', 'Turing', 'P676 defernumbers bibliography order');
      expectContains(errors, flat, '[1] Donald E. Knuth', 'P676 alpha gets deferred 1');
      expectContains(errors, flat, '[2] Alan M. Turing', 'P676 beta gets deferred 2');
    },
  },
  {
    id: 'P677',
    options: 'indexing,style=authortitle,autolang=hyphen,backend=biber',
    extraFiles: ['idx', 'ind'],
    preambleExtra: '\\usepackage{makeidx}\n\\makeindex\n',
    body: [
      '\\cite{alpha,many,zh}',
      '\\newpage',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Knuth', 'P677 citation');
      expectContains(errors, result.artifacts.idx, 'Knuth', 'P677 index writes names');
      expectContains(errors, result.artifacts.idx, 'Art of Computer Programming', 'P677 index writes titles');
    },
  },
  {
    id: 'P678',
    options: 'indexing,style=authortitle,backend=biber',
    extraFiles: ['idx', 'ndx', 'tdx'],
    preambleExtra: [
      '\\usepackage{index}',
      '\\newindex{default}{idx}{ind}{Subject Index}',
      '\\newindex{names}{ndx}{nnd}{Name Index}',
      '\\newindex{titles}{tdx}{tnd}{Title Index}',
      '\\makeatletter',
      '\\@ifpackageloaded{biblatex_legacy}',
      '  {\\DeclareIndexNameFormat{default}{\\usebibmacro{index:name}{\\index[names]}{#1}{#3}{#5}{#7}}}',
      '  {\\DeclareIndexNameFormat{default}{\\usebibmacro{index:name}{\\index[names]}{\\namepartfamily}{\\namepartgiven}{\\namepartprefix}{\\namepartsuffix}}}',
      '\\makeatother',
      '\\DeclareIndexFieldFormat{indextitle}{\\usebibmacro{index:title}{\\index[titles]}{#1}}',
    ].join('\n'),
    body: [
      '\\cite{alpha,many,zh}',
      '\\newpage',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      expectContains(errors, result.artifacts.ndx, 'Knuth', 'P678 names index');
      expectContains(errors, result.artifacts.tdx, 'Art of Computer Programming', 'P678 titles index');
    },
  },
  {
    id: 'P679',
    options: 'indexing=cite,style=authortitle,autolang=hyphen,backend=biber',
    extraFiles: [['name-title.idx', 'name-title.idx'], ['year-title.idx', 'year-title.idx']],
    preambleExtra: [
      '\\usepackage{imakeidx}',
      '\\makeindex[name=name-title,title={Name and Title Index}]',
      '\\makeindex[name=year-title,title={Year and Title Index}]',
      '\\makeatletter',
      '\\@ifpackageloaded{biblatex_legacy}',
      '  {\\DeclareIndexNameFormat{name:title}{\\iffieldundef{title}{\\usebibmacro{index:name}{\\index[name-title]}{#1}{#3}{#5}{#7}}{\\usebibmacro{index:name:title}{\\index[name-title]}{#1}{#3}{#5}{#7}}}}',
      '  {\\DeclareIndexNameFormat{name:title}{\\iffieldundef{title}{\\usebibmacro{index:name}{\\index[name-title]}{\\namepartfamily}{\\namepartgiven}{\\namepartprefix}{\\namepartsuffix}}{\\usebibmacro{index:name:title}{\\index[name-title]}{\\namepartfamily}{\\namepartgiven}{\\namepartprefix}{\\namepartsuffix}}}}',
      '\\makeatother',
      '\\DeclareIndexFieldFormat{with:year}{\\iffieldundef{year}{\\usebibmacro{index:entry}{\\index[year-title]}{\\mkbibindexentry{0}{Not dated}\\subentryoperator\\mkbibindexfield{\\thefield{indexsorttitle}}{\\emph{#1}}}}{\\usebibmacro{index:entry}{\\index[year-title]}{\\thefield{year}\\subentryoperator\\mkbibindexfield{\\thefield{indexsorttitle}}{\\emph{#1}}}}}',
      '\\renewbibmacro*{citeindex}{\\ifciteindex{\\indexnames[name:title]{labelname}\\indexfield[with:year]{indextitle}}{}}',
    ].join('\n'),
    body: [
      '\\cite{alpha,many,zh}',
      '\\newpage',
      '\\printbibliography',
    ].join('\n'),
    check(errors, result) {
      const nameIdx = result.artifacts['name-title.idx'];
      const yearIdx = result.artifacts['year-title.idx'];
      if (!nameIdx) errors.push('P679 name-title idx missing');
      if (!yearIdx) errors.push('P679 year-title idx missing');
      expectContains(errors, nameIdx, 'Knuth', 'P679 cite indexing name-title');
      expectContains(errors, nameIdx, 'Art of Computer Programming', 'P679 name/title subentry');
      expectContains(errors, nameIdx, '张三', 'P679 cite indexing Chinese name');
      expectContains(errors, yearIdx, '1984', 'P679 cite indexing year-title');
      expectNotContains(errors, nameIdx, '}{2}', 'P679 indexing=cite excludes bibliography page');
      expectNotContains(errors, yearIdx, '}{2}', 'P679 indexing=cite excludes bibliography page');
    },
  },
  {
    id: 'P680',
    options: 'safeinputenc',
    body: '\\cite{alpha,many,zh,mix}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'The Art of Computer Programming', 'P680 entry');
      expectContains(errors, flat, 'Many Authors', 'P680 entry 2');
      expectContains(errors, result.artifacts.log, "Assuming data encoding 'utf8'", 'P680 safeinputenc log');
    },
  },
  {
    id: 'P681',
    options: 'sorting=nty',
    body: '\\nocite{*}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      const smithAlpha = flat.indexOf('Alpha Work');
      const smithAlphaSecond = flat.indexOf('Alpha Work', smithAlpha + 1);
      const smithBeta = flat.indexOf('Beta Work');
      const smithZeta = flat.indexOf('Zeta Work');
      if (!(smithAlpha >= 0 && smithAlphaSecond > smithAlpha && smithBeta > smithAlphaSecond && smithZeta > smithBeta)) {
        errors.push(`P681 nty Smith title order wrong: ${smithAlpha}, ${smithAlphaSecond}, ${smithBeta}, ${smithZeta}`);
      }
      expectOrder(errors, flat, 'Anna Alpha', 'Anton Älpler', 'P681 nty name ordering');
    },
  },
  {
    id: 'P682',
    options: 'sorting=nyt',
    body: '\\nocite{*}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      const smithBeta = flat.indexOf('Beta Work');
      const smithAlpha2019 = flat.indexOf('Alpha Work');
      const smithZeta = flat.indexOf('Zeta Work');
      const smithAlpha2021 = flat.indexOf('Alpha Work', smithAlpha2019 + 1);
      if (!(smithBeta >= 0 && smithAlpha2019 > smithBeta && smithZeta > smithAlpha2019 && smithAlpha2021 > smithZeta)) {
        errors.push(`P682 nyt Smith year order wrong: ${smithBeta}, ${smithAlpha2019}, ${smithZeta}, ${smithAlpha2021}`);
      }
      expectOrder(errors, flat, 'The Art of Computer Programming', 'Computing Machinery', 'P682 nyt name order');
    },
  },
  {
    id: 'P683',
    options: 'sorting=nyt,style=authoryear',
    body: '\\parencite{smith3}\n\\parencite{smith2}\n\\nocite{*}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '(Smith 2019)', 'P683 authoryear cite');
      expectContains(errors, flat, '(Smith 2021)', 'P683 authoryear cite 2');
      const alpha2019 = flat.indexOf('Alpha Work');
      const zeta2020 = flat.indexOf('Zeta Work');
      const alpha2021 = flat.indexOf('Alpha Work', alpha2019 + 1);
      if (!(alpha2019 >= 0 && zeta2020 > alpha2019 && alpha2021 > zeta2020)) {
        errors.push(`P683 nyt year order wrong: ${alpha2019}, ${zeta2020}, ${alpha2021}`);
      }
    },
  },
  {
    id: 'P684',
    options: 'sortlocale=auto',
    body: '\\nocite{*}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Älpler', 'P684 umlaut entry present');
      expectContains(errors, flat, '中文题名', 'P684 Chinese entry present');
    },
  },
  {
    id: 'P685',
    options: 'sortlocale=de',
    body: '\\nocite{*}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectOrder(errors, flat, 'Anna Alpha', 'Anton Älpler', 'P685 German locale umlaut');
      expectOrder(errors, flat, 'Anton Älpler', 'Bob Beta', 'P685 German locale umlaut before B');
      expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
        "locale 'de'", 'P685 Biber sort locale');
    },
  },
  {
    id: 'P686',
    options: 'style=alphabetic-verb,backend=biber',
    body: '\\cite{many,alpha,zh,mix}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Many Authors', 'P686 entry');
      expectContains(errors, flat, 'The Art of Computer Programming', 'P686 entry 2');
      expectContains(errors, flat, '[Alp+20]', 'P686 alphabetic-verb label');
      expectContains(errors, flat, '[Knu84]', 'P686 alphabetic-verb label 2');
      expectContains(errors, flat, ';', 'P686 alphabetic-verb separator');
    },
  },
  {
    id: 'P687',
    options: 'style=alphabetic,defernumbers,backend=biber',
    body: '\\cite{beta}\n\\cite{alpha}\n\\nocite{zh,mix}\n\\printbibliography',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'The Art of Computer Programming', 'P687 entry');
      expectContains(errors, flat, 'Computing Machinery', 'P687 entry 2');
      expectContains(errors, flat, '[Knu84]', 'P687 alpha label');
      expectContains(errors, flat, '[Tur50]', 'P687 deferred alphabetic label');
      expectOrder(errors, flat, 'Knuth', 'Turing', 'P687 alphabetic defernumbers order');
    },
  },
];

const unwrap = value => flatten(value).replace(/-\s+/g, '');
const CORPUS_EXAMPLE_BIB = readFileSync(EXAMPLES_BIB, 'utf8');

const CORPUS_CASES = [
  {
    file: '16-numeric-prefixed-1.tex',
    check(errors, result) {
      const flat = flatten(deLigature(result.text));
      expectContains(errors, flat, 'Prefixed numerical citations', 'example 16 heading');
      expectContains(errors, flat, '[A1, A7, B4, B13, O16, O8]', 'example 16 prefixed citations');
      expectContains(errors, flat, '[A1]', 'example 16 article label');
      expectContains(errors, flat, '[B10]', 'example 16 book label');
      expectContains(errors, flat, 'Other Sources', 'example 16 catch-all bibliography');
      expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
        "locale 'en-US'", 'example 16 Biber locale');
    },
  },
  {
    file: '17-numeric-prefixed-2.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[A1, A7, B4, B13, 16, 8]', 'example 17 unlabelled catch-all citations');
      expectContains(errors, flat, '[A1]', 'example 17 article label');
      expectContains(errors, flat, '[19]', 'example 17 reset numbers');
    },
  },
  {
    file: '18-numeric-hybrid.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Hybrid citations', 'example 18 heading');
      expectContains(errors, flat, 'Augustine 1995', 'example 18 author-year cite');
      expectContains(errors, flat, 'Online citations (numeric)', 'example 18 numeric section');
      expectContains(errors, flat, '[1], [2]', 'example 18 numeric cites');
      expectContains(errors, flat, '[1] CTAN', 'example 18 online bibliography label');
    },
  },
  {
    file: '19-alphabetic-prefixed.tex',
    check(errors, result) {
      const flat = flatten(deLigature(result.text));
      expectContains(errors, flat, '[A-Ang02; A-KH06; B-Aug95; B-GMS94; O-Jaf85; O-CTAN06]',
        'example 19 prefixed alphabetic citations');
      expectContains(errors, flat, '[A-Ang02]', 'example 19 article label');
      expectContains(errors, flat, 'Prefixed alphabetic citations', 'example 19 heading');
    },
  },
  {
    file: '20-indexing-single.tex',
    extraFiles: ['idx', 'ind'],
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Indexing with the makeidx package', 'example 20 heading');
      expectContains(errors, result.artifacts.idx, '\\indexentry{Piccato, Pablo}{1}', 'example 20 citation index');
      expectContains(errors, result.artifacts.idx, '\\indexentry{Example entry}{1}', 'example 20 explicit index');
      expectContains(errors, result.artifacts.idx, 'Almendro, José L.', 'example 20 bibliography index');
      expectContains(errors, result.artifacts.idx, '}{2}', 'example 20 bibliography index page');
    },
  },
  {
    file: '21-indexing-multiple.tex',
    extraFiles: ['idx', 'ind', 'ndx', 'nnd', 'tdx', 'tnd'],
    adapt(source) {
      // XeLaTeX/Babel needs the cited German/French/Spanish language patterns that
      // biblatex 3.20 checks during autolang=hyphen bibliography output.
      const patch = [
        '\\usepackage[american]{babel}',
        '\\makeatletter',
        '\\@namedef{l@german}{\\l@english}',
        '\\@namedef{l@french}{\\l@english}',
        '\\@namedef{l@spanish}{\\l@english}',
        '\\makeatother',
      ].join('\n');
      return source.replace('\\usepackage[american]{babel}', patch);
    },
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Indexing with the index package', 'example 21 heading');
      expectContains(errors, result.artifacts.idx, 'Example entry', 'example 21 subject index');
      expectContains(errors, result.artifacts.ndx, 'Piccato', 'example 21 name index');
      expectContains(errors, result.artifacts.tdx, 'City of Suspects', 'example 21 title index');
      expectContains(errors, result.artifacts.ndx, '}{2}', 'example 21 bibliography name index page');
      expectContains(errors, result.artifacts.tdx, '}{2}', 'example 21 bibliography title index page');
    },
  },
  {
    file: '22-indexing-subentry.tex',
    extraFiles: [['name-title.idx', 'name-title.idx'], ['year-title.idx', 'year-title.idx']],
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'Indexing with the imakeidx package', 'example 22 heading');
      expectContains(errors, flat, 'Knuth, Computers & Typesetting', 'example 22 citation');
      expectContains(errors, result.artifacts['name-title.idx'], 'Knuth, Donald E.!Computers & Typesetting',
        'example 22 name/title subentry');
      expectContains(errors, result.artifacts['name-title.idx'], 'Aristotle!De Anima',
        'example 22 second name/title subentry');
      expectContains(errors, result.artifacts['year-title.idx'], '1984!Computers & Typesetting',
        'example 22 year/title subentry');
    },
  },
  {
    file: '40-style-alphabetic.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'The alphabetic style', 'example 40 heading');
      expectContains(errors, flat, '[GMS94, p. 59]', 'example 40 cite note');
      expectContains(errors, flat, '[see GMS94, pp. 59–63]', 'example 40 pre/post note');
      expectContains(errors, flat, 'Goossens, Mittelbach, and Samarin [GMS94]', 'example 40 textcite');
      expectContains(errors, flat, '[GMS94; Aug95; BW96; Cot+99; Ham97; Mas04; Hos+98]',
        'example 40 multiple citations');
      expectContains(errors, flat, '[Alm+98]', 'example 40 bibliography label');
    },
  },
  {
    file: '41-style-alphabetic-verb.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[Ham97]; [Mas04]; [Aug95]; [Cot+99]; [Hos+98]; [BW96]',
        'example 41 verbose multiple citations');
      expectContains(errors, flat, '[Aug95] Robert L. Augustine', 'example 41 bibliography label');
    },
  },
  {
    file: '42-style-alphabetic-template.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '[WS10; Cic95; GMS94; KpV; KU; CMS03; CTAN06]',
        'example 42 custom alpha template citations');
      expectContains(errors, flat, '[WS10] Jan Wassenberg and Peter Sanders', 'example 42 bibliography label');
    },
  },
  {
    file: '91-sorting-schemes.tex',
    check(errors, result) {
      const flat = unwrap(result.text);
      expectOrder(errors, flat, 'Goossens, Mittelbach, and Samarin 1994', 'Cicero 1995',
        'example 91 cite sorting ynt');
      expectOrder(errors, flat, 'Cicero 1995', 'Angenendt 2002', 'example 91 cite sorting ynt 2');
      expectOrder(errors, flat, 'Angenendt 2002', 'Wassenberg and Sanders 2010',
        'example 91 cite sorting ynt 3');
      const bib = flat.slice(flat.lastIndexOf('References'));
      expectOrder(errors, bib, 'Angenendt, Arnold', 'Cicero, Marcus Tullius', 'example 91 bibliography nyt');
      expectOrder(errors, bib, 'Cicero, Marcus Tullius', 'Goossens, Michel', 'example 91 bibliography nyt 2');
      expectOrder(errors, bib, 'Goossens, Michel', 'Wassenberg, Jan', 'example 91 bibliography nyt 3');
    },
  },
  {
    file: '94-labelprefix.tex',
    check(errors, result) {
      const flat = flatten(result.text);
      expectContains(errors, flat, 'This is a publication by Aristotle: [R1]', 'example 94 assigned labelprefix R');
      expectContains(errors, flat, '[Q1]', 'example 94 category labelprefix Q');
      expectContains(errors, flat, '[S4]', 'example 94 keyword labelprefix S');
      expectContains(errors, flat, 'More Other publications [1]', 'example 94 resetnumbers');
      expectContains(errors, flat, '[T1]', 'example 94 refsection labelprefix T');
      expectContains(errors, flat, 'Aristotle Publications', 'example 94 refcontext bibliography title');
    },
  },
];

function formatCaseSource(item) {
  return [
    '\\documentclass{ctexart}',
    `\\usepackage[${item.options}]{biblatex}`,
    '\\addbibresource{refs.bib}',
    ...(item.preambleExtra ? [item.preambleExtra] : []),
    '\\begin{document}',
    item.body,
    '\\end{document}',
    '',
  ].join('\n');
}

async function runCase(item, root) {
  const directory = join(root, item.id);
  mkdirSync(directory, {recursive: true});
  const result = compileBiblatex(toolchain, directory, {
    tex: formatCaseSource(item),
    bib: item.bib ?? BIB,
    extraFiles: item.extraFiles ?? [],
  });
  const errors = [...result.errors];
  if (!errors.length) {
    if (item.cjk !== false) {
      const flat = flatten(result.text);
      expectContains(errors, flat, '中文题名', `${item.id} Chinese PDF text`);
      expectContains(errors, result.fonts?.raw, 'SimSun', `${item.id} CJK font glyph list`);
      const lines = flatLines(result.bbox);
      if (!lines.some(line => line.text.includes('中文题名'))) {
        errors.push(`${item.id} bbox missing Chinese title`);
      }
    }
    item.check(errors, result);
  }
  const citations = scanTexCitations(formatCaseSource(item)).citations.length;
  if (citations < 1) errors.push('scanner found no citations');
  const configuration = citationConfiguration(`\\usepackage[${item.options}]{biblatex}`);
  if (!configuration?.styleSupported) errors.push('browser configuration style not supported');
  if (configuration?.supported) errors.push('browser configuration claims biblatex format support');
  if (formatCitation({command: 'parencite', key: 'alpha'},
    {preamble: `\\usepackage[${item.options}]{biblatex}`}) !== null) {
    errors.push('browser formatCitation fabricated biblatex output');
  }
  const record = {
    id: item.id, status: errors.length ? 'FAIL' : 'PASS', directory,
    options: item.options, errors,
    steps: result.steps,
    stable: result.stable, xelatexRuns: result.xelatexRuns,
    artifacts: {
      bcfPrefix: result.artifacts.bcf?.slice(0, 400) ?? null,
      bbl: result.artifacts.bbl,
      blg: result.artifacts.blg,
      aux: result.artifacts.aux,
      idx: result.artifacts.idx ?? null,
      ndx: result.artifacts.ndx ?? null,
      tdx: result.artifacts.tdx ?? null,
      'name-title.idx': result.artifacts['name-title.idx'] ?? null,
      'year-title.idx': result.artifacts['year-title.idx'] ?? null,
    },
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxLines: flatLines(result.bbox).map(line => ({
        page: line.page, text: line.text, xMin: line.xMin, yMin: line.yMin, xMax: line.xMax, yMax: line.yMax,
      })),
    },
    browser: {
      configuration: {
        family: configuration?.family, style: configuration?.style,
        styleSupported: configuration?.styleSupported, styleMode: configuration?.styleMode,
        executable: configuration?.executable, supported: configuration?.supported,
        backend: configuration?.backend, optionValues: configuration?.optionValues,
      },
      scannerCitations: citations,
    },
  };
  if (probe) {
    console.log(`=== ${item.id} ${record.status} ${errors.join('; ')}`);
    console.log(record.pdf.text);
    for (const name of ['idx', 'ndx', 'tdx', 'name-title.idx', 'year-title.idx']) {
      if (record.artifacts[name]) console.log(`--- ${name}\n${record.artifacts[name]}`);
    }
    console.log('--- biber\n', result.steps.filter(step => step.tool.includes('biber')).map(step => step.stdout + step.stderr).join('\n'));
    console.log('--- fonts\n', record.pdf.fonts);
  } else {
    console.log(`${record.status}: ${item.id}${errors.length ? ' - ' + errors.join('; ') : ''}`);
  }
  return {record, errors};
}

async function runCorpusCase(item, root) {
  const source = readSafe(join(CORPUS, item.file));
  const directory = join(root, 'corpus-' + item.file.replace(/\.tex$/, ''));
  mkdirSync(directory, {recursive: true});
  const errors = [];
  if (!source) {
    errors.push('corpus source missing: ' + item.file);
    return {record: {file: item.file, status: 'FAIL', errors}, errors};
  }
  const adapted = Boolean(item.adapt);
  const tex = adapted ? item.adapt(source) : source;
  const extraFiles = ['bcf', 'bbl', 'blg', 'log', ...(item.extraFiles ?? [])];
  const result = compileBiblatex(toolchain, directory, {
    tex, bib: CORPUS_EXAMPLE_BIB, bibName: 'biblatex-examples.bib',
    extraFiles, maxPostRuns: 5,
  });
  errors.push(...result.errors);
  if (!errors.length) item.check(errors, result);
  const scanned = scanTexCitations(tex);
  if (!scanned.citations.length) errors.push('corpus scanner found no citations');
  const record = {
    file: item.file,
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    adapted,
    ...(adapted ? {adaptation: 'Added XeLaTeX/Babel l@german/l@french/l@spanish hyphenation aliases for biblatex autolang=hyphen bibliography entries.'} : {}),
    errors,
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps.map(step => ({
      tool: step.tool, phase: step.phase, command: step.command,
      exit: step.exit, stdout: step.stdout, stderr: step.stderr,
    })),
    artifacts: {
      bcf: result.artifacts.bcf,
      bbl: result.artifacts.bbl,
      blg: result.artifacts.blg,
      idx: result.artifacts.idx ?? null,
      ndx: result.artifacts.ndx ?? null,
      tdx: result.artifacts.tdx ?? null,
      'name-title.idx': result.artifacts['name-title.idx'] ?? null,
      'year-title.idx': result.artifacts['year-title.idx'] ?? null,
    },
    scannerCitations: scanned.citations.length,
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
    },
  };
  console.log(`${record.status}: corpus ${item.file}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, errors};
}

function makeInvalidBib() {
  return Buffer.concat([
    Buffer.from('@article{muller, author={M', 'utf8'),
    Buffer.from([0xff]),
    Buffer.from('ller, Jörg}, title={Bad bytes}, year={2020}, journal={J}}\n', 'utf8'),
  ]);
}

async function runEncodingSubcases(root) {
  const subcases = [
    {
      id: 'P674-ascii-valid-utf8',
      options: 'bibencoding=ascii',
      bib: UTF8_BIB,
      body: '\\cite{muller,zh}\n\\printbibliography',
      check(errors, result) {
        const flat = flatten(result.text);
        expectContains(errors, flat, 'Müller', 'P674 ascii-alias UTF-8 author');
        expectContains(errors, flat, '中文题名', 'P674 ascii-alias UTF-8 Chinese title');
        expectContains(errors, result.steps.map(step => step.stdout + step.stderr).join('\n'),
          'Reading ascii input as UTF-8', 'P674 ascii read-as-UTF-8 log');
        expectContains(errors, result.artifacts.bbl, 'Müller', 'P674 bbl preserves UTF-8 under ascii alias');
        expectContains(errors, result.fonts?.raw, 'SimSun', 'P674 valid UTF-8 PDF CJK font');
      },
    },
    {
      id: 'P674-ascii-invalid-utf8',
      options: 'bibencoding=ascii',
      bib: null,
      bibBytes: makeInvalidBib(),
      body: '\\cite{muller}\n\\printbibliography',
      check(errors, result) {
        const biber = result.steps.find(step => step.tool.includes('biber'));
        if (!biber || biber.exit !== 0) errors.push(`P674 invalid-byte Biber exit ${biber?.exit}`);
        if (!String(result.artifacts.bbl ?? '').includes('\uFFFD')) {
          errors.push('P674 invalid bytes did not record U+FFFD replacement in bbl');
        }
        expectContains(errors, result.artifacts.bbl, 'M\uFFFDller', 'P674 invalid-byte replacement form');
      },
    },
    {
      id: 'P675-utf8-invalid-bytes',
      options: 'bibencoding=utf8',
      bib: null,
      bibBytes: makeInvalidBib(),
      body: '\\cite{muller}\n\\printbibliography',
      check(errors, result) {
        const biber = result.steps.find(step => step.tool.includes('biber'));
        if (!biber || biber.exit !== 0) errors.push(`P675 invalid-byte Biber exit ${biber?.exit}`);
        if (!String(result.artifacts.bbl ?? '').includes('\uFFFD')) {
          errors.push('P675 invalid bytes did not record U+FFFD replacement in bbl');
        }
        expectContains(errors, result.artifacts.bbl, 'M\uFFFDller', 'P675 invalid-byte replacement form');
        expectContains(errors, result.artifacts.log, "Data encoding 'utf8' specified", 'P675 encoding log');
      },
    },
    {
      id: 'P680-safeinputenc-invalid-utf8',
      options: 'safeinputenc',
      bib: null,
      bibBytes: makeInvalidBib(),
      body: '\\cite{muller}\n\\printbibliography',
      check(errors, result) {
        const biber = result.steps.find(step => step.tool.includes('biber'));
        if (!biber || biber.exit !== 0) errors.push(`P680 invalid-byte Biber exit ${biber?.exit}`);
        if (!String(result.artifacts.bbl ?? '').includes('\uFFFD')) {
          errors.push('P680 invalid bytes did not record U+FFFD replacement in bbl');
        }
        expectContains(errors, result.artifacts.log, "Assuming data encoding 'utf8'", 'P680 safeinputenc encoding log');
      },
    },
  ];
  const records = [];
  for (const item of subcases) {
    const directory = join(root, item.id);
    mkdirSync(directory, {recursive: true});
    const result = compileBiblatex(toolchain, directory, {
      tex: texDocument({options: item.options, body: item.body}),
      bib: item.bib,
      bibBytes: item.bibBytes ?? null,
    });
    const errors = [...result.errors];
    if (!errors.length) item.check(errors, result);
    const biber = result.steps.find(step => step.tool.includes('biber'));
    const configuration = citationConfiguration(`\\usepackage[${item.options}]{biblatex}`);
    if (configuration?.supported !== false) errors.push('encoding subcase browser model must stay unsupported');
    if (formatCitation({command: 'parencite', key: 'muller'},
      {preamble: `\\usepackage[${item.options}]{biblatex}`}) !== null) {
      errors.push('encoding subcase browser fabricated citation');
    }
    const record = {
      id: item.id,
      status: errors.length ? 'FAIL' : 'PASS',
      directory,
      options: item.options,
      errors,
      steps: result.steps.map(step => ({
        tool: step.tool, phase: step.phase, command: step.command,
        exit: step.exit, stdout: step.stdout, stderr: step.stderr,
      })),
      biberExit: biber?.exit ?? null,
      bbl: result.artifacts.bbl,
      logEncoding: (result.artifacts.log ?? '').split('\n')
        .filter(line => /encoding|Encoding|Inputencoding/i.test(line)).slice(0, 10),
      replacementCharacterCount: [...String(result.artifacts.bbl ?? '')].filter(ch => ch === '\uFFFD').length,
      pdf: {
        pages: result.info?.parsed?.pages ?? null,
        text: result.text,
        fonts: result.fonts?.raw ?? null,
      },
    };
    console.log(`${record.status}: ${item.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
    records.push(record);
  }
  return records;
}

async function runRawBoundaries() {
  const errors = [];
  const source = [
    '\\documentclass{ctexart}',
    '\\usepackage[bibencoding=unknown-encoding,backend=biber,style=alphabetic-verb,sorting=ynt]{biblatex}',
    '\\addbibresource{refs.bib}',
    '\\begin{document}',
    'Text \\parencite{alpha} and \\mycite{beta}.',
    '\\printbibliography',
    '\\end{document}',
    '',
  ].join('\n');
  const config = citationConfiguration(
    '\\usepackage[bibencoding=unknown-encoding,backend=biber,style=alphabetic-verb,sorting=ynt]{biblatex}');
  if (config?.supported !== false || config?.formatSupported !== false)
    errors.push('unknown encoding configuration claims support');
  if (config?.optionValues?.bibencoding !== 'unknown-encoding')
    errors.push('unknown encoding option value was dropped');
  if (config?.styleSupported !== true || config?.styleMode !== 'alphabetic')
    errors.push('style alphabetic-verb not recognized alongside unknown encoding');
  if (formatCitation({command: 'parencite', key: 'alpha'},
    {preamble: '\\usepackage[bibencoding=unknown-encoding,backend=biber,style=alphabetic-verb,sorting=ynt]{biblatex}'}) !== null)
    errors.push('unknown encoding produced browser citation');
  const parsed = parseDocument(source);
  const sourcePreserved = parsed?.start?.includes('bibencoding=unknown-encoding') &&
    parsed?.blocks?.join('\n').includes('\\mycite{beta}');
  const blocks = importBlocks(source, {engine: 'xelatex'});
  const blocksRoundtrip = blocks.map(block => serialize(block)).join('');
  if (!sourcePreserved) errors.push('unknown encoding/custom macro source not preserved');
  if (blocksRoundtrip !== source) errors.push('unknown encoding/custom macro source roundtrip mismatch');
  for (const raw of ['\\myparencite{alpha}', '\\mycite{beta}']) {
    const rawBlocks = importBlocks(raw, {engine: 'xelatex'});
    if (!(rawBlocks.length === 1 && rawBlocks[0].type === 'raw'))
      errors.push('custom macro not kept raw: ' + raw);
    if (rawBlocks.map(block => serialize(block)).join('') !== raw)
      errors.push('custom macro roundtrip mismatch: ' + raw);
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    browser: {
      supported: config?.supported, formatSupported: config?.formatSupported,
      executable: config?.executable, styleSupported: config?.styleSupported,
      styleMode: config?.styleMode, optionValues: config?.optionValues,
    },
    sourcePreserved,
    blocksRoundtrip: blocksRoundtrip === source,
    errors,
  };
  console.log(`${report.status}: raw boundaries` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runHistoryRoundtrip() {
  const errors = [];
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{ctexart}\n\\usepackage[backend=biber,style=alphabetic-verb,sorting=ynt,bibencoding=utf8,backref=true]{biblatex}\n');
  const scopeAttrs = Object.fromEntries(
    ['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options'].map(key => [key, {default: null}]));
  const spec = new Schema({
    marks: {bold: {}, italic: {}},
    nodes: {
      doc: {content: 'block*'},
      text: {group: 'inline'},
      paragraph: {group: 'block', content: 'inline*'},
      cite: {group: 'inline', inline: true, atom: true, attrs: scopeAttrs},
    },
  });
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  const fullSource = '\\documentclass{ctexart}\n' +
    '\\usepackage[backend=biber,style=alphabetic-verb,sorting=ynt,bibencoding=utf8,backref=true]{biblatex}\n' +
    '\\begin{document}\n' +
    'First \\parencite{alpha}. Second \\textcite{beta}.\n' +
    '\\end{document}\n';
  const fullParsed = parseDocument(fullSource);
  if (!fullParsed?.start?.includes('bibencoding=utf8,backref=true')) {
    errors.push('step 5 document preamble roundtrip mismatch');
  }
  const source = 'First \\parencite{alpha}. Second \\textcite{beta}.';
  const imported = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  const roundtrip = imported.map(block => serialize(block)).join('');
  if (roundtrip.trim() !== source) errors.push('step 5 document initial roundtrip mismatch');
  const doc = spec.nodeFromJSON({type: 'doc', content: imported});
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const text = () => serialize(state.doc.toJSON());
  const before = text();
  const cites = [];
  state.doc.descendants((node, pos) => { if (node.type.name === 'cite') cites.push(pos); });
  if (cites.length < 2) errors.push('step 5 citations not imported');
  let edited = before;
  let undoRestored = false;
  let redoMatched = false;
  if (cites.length) {
    const node = state.doc.nodeAt(cites[0]);
    state = state.apply(state.tr.setNodeMarkup(cites[0], undefined,
      {...node.attrs, key: 'gamma'}).setMeta('addToHistory', true));
    edited = text();
    if (!edited.includes('First \\parencite{gamma}.')) errors.push('step 5 citation edit missing');
    if (!edited.includes('Second \\textcite{beta}.')) errors.push('step 5 edit touched sibling citation');
    let tr = null;
    if (!undo(state, next => { tr = next; })) errors.push('step 5 undo unavailable');
    else {
      state = state.apply(tr);
      undoRestored = text() === before;
      if (text() !== before) errors.push('step 5 undo did not restore source');
    }
    tr = null;
    if (!redo(state, next => { tr = next; })) errors.push('step 5 redo unavailable');
    else {
      state = state.apply(tr);
      redoMatched = text() === edited;
      if (text() !== edited) errors.push('step 5 redo mismatch');
    }
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    sourceRoundtrip: roundtrip.trim() === source,
    preambleRoundtrip: Boolean(fullParsed?.start?.includes('bibencoding=utf8,backref=true')),
    undoRestored,
    redoMatched,
    errors,
  };
  console.log(`${report.status}: source roundtrip and history` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runArticleRegression(root) {
  const directory = join(root, 'article-regression');
  mkdirSync(directory, {recursive: true});
  const tex = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage[backend=biber,style=numeric,sorting=ynt,backref=true]{biblatex}
\addbibresource{refs.bib}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Citation: \parencite{alpha}.
\printbibliography
\end{document}
`;
  const result = compileBiblatex(toolchain, directory, {tex, bib: BIB});
  const errors = [...result.errors];
  const flat = flatten(result.text ?? '');
  expectContains(errors, flat, 'Article text and inline math', 'article regression text');
  expectContains(errors, flat, 'Citation: [1].', 'article regression citation');
  expectContains(errors, flat, 'The Art of Computer Programming', 'article regression bibliography');
  expectContains(errors, flat, 'cit. on p. 1', 'article regression backref');
  expectContains(errors, result.fonts?.raw, 'LMRoman', 'article regression Latin font');
  const record = {
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    errors,
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps.map(step => ({
      tool: step.tool, phase: step.phase, command: step.command, exit: step.exit,
    })),
    artifacts: {bcf: result.artifacts.bcf, bbl: result.artifacts.bbl, blg: result.artifacts.blg},
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
    },
  };
  console.log(`${record.status}: article text/math regression` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return record;
}

async function main() {
  if (!toolchain.commands.xelatex || !toolchain.commands.biber) {
    console.log('BLOCKED: unavailable compiler or backend: xelatex / biber');
    process.exitCode = 2;
    return;
  }
  const work = makeWorkDirectory('lineae-3a-step5-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 5,
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions().versions,
    locale: {
      intl: Intl.DateTimeFormat().resolvedOptions().locale,
      lang: process.env.LANG ?? null,
      lcAll: process.env.LC_ALL ?? null,
    },
    cases: [],
    corpusExamples: [],
    encodingSubcases: [],
    rawBoundaries: null,
    history: null,
    articleRegression: null,
    failures: 0,
  };
  if (!probe) {
    for (const item of CASES) {
      const {record, errors} = await runCase(item, work);
      report.cases.push(record);
      if (errors.length) report.failures += 1;
    }
    for (const item of CORPUS_CASES) {
      const {record, errors} = await runCorpusCase(item, work);
      report.corpusExamples.push(record);
      if (errors.length) report.failures += 1;
    }
    report.encodingSubcases = await runEncodingSubcases(work);
    for (const record of report.encodingSubcases) if (record.status !== 'PASS') report.failures += 1;
    report.rawBoundaries = await runRawBoundaries();
    if (report.rawBoundaries.status !== 'PASS') report.failures += 1;
    report.history = await runHistoryRoundtrip();
    if (report.history.status !== 'PASS') report.failures += 1;
    report.articleRegression = await runArticleRegression(work);
    if (report.articleRegression.status !== 'PASS') report.failures += 1;
  } else {
    for (const item of CASES) await runCase(item, work);
  }
  if (outArg) {
    mkdirSync(resolve(outArg, '..'), {recursive: true});
    writeFileSync(outArg, JSON.stringify(report, null, 2));
    console.log(`Report written to ${outArg}`);
  }
  rmSync(work, {recursive: true, force: true});
  process.exitCode = report.failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
