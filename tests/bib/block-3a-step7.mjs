#!/usr/bin/env node
/**
 * Block 3A step 7 acceptance: biblatex-chicago default, notes, author-date,
 * traditional author-date and 16th-edition variants P191/P718-P730 with real
 * Biber and XeLaTeX in external temp dirs. Browser code is only checked for
 * static configuration/raw boundaries.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step7.mjs [--out=<report.json>] [--only=<kind|id,...>] [--probe]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {
  compileBiblatex, expectContains, expectNotContains, flatten, deLigature,
  flatLines, readSafe, makeWorkDirectory,
} from './block-3a-step-common.mjs';
import {scanTexCitations} from '../../apps/web/bib/index.mjs';
import {citationConfiguration, formatCitation} from '../../apps/web/src/editor/references.js';
import {loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {Schema} from '@tiptap/pm/model';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const onlyArg = arg('only') ? new Set(arg('only').split(',')) : null;
const selected = (kind, id) => !onlyArg || onlyArg.has(kind) || onlyArg.has(id);
const probe = process.argv.includes('--probe');
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const BIB = [
  '@book{knuth, author={Knuth, Donald E.}, title={The Art of Computer Programming}, date={1984}, publisher={Addison-Wesley}, location={Reading, MA}, url={https://example.com/a/very/long/path/to/a/resource/that/needs/breaking}}',
  '@article{turing, author={Turing, Alan M.}, title={Computing Machinery and Intelligence}, journaltitle={Mind}, date={1950}, pages={433--460}, doi={10.1093/mind/LIX.236.433}}',
  '@book{zh, author={Zhang, Xuecheng}, title={中文题名}, date={2020}, publisher={中文出版社}, location={北京}}',
  '@book{mix, author={Zhang, Xuecheng and Ada Lovelace}, title={中英混排题名}, date={2021}, publisher={混合出版社}}',
  '@book{smithA, author={Smith, John}, title={Alpha Work}, date={2018}, publisher={Press}}',
  '@book{smithB, author={Smith, John}, title={Beta Work}, date={2018}, publisher={Press}}',
].join('\n') + '\n';

const CORPUS_DIR = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119') + '/data/paper/ctan/ctan-biblatex-chicago/package/biblatex-chicago/doc';
const visible = result => flatten(deLigature(result.text ?? ''));
const unwrap = value => flatten(deLigature(value)).replace(/([-\u2013\u2014])\s+/g, '$1');

const texDocument = ({options, body, cls = 'ctexart'}) => [
  `\\documentclass{${cls}}`,
  options === null
    ? '\\usepackage{biblatex-chicago}'
    : `\\usepackage[${options}]{biblatex-chicago}`,
  '\\addbibresource{refs.bib}',
  '\\begin{document}',
  body,
  '\\end{document}',
  '',
].join('\n');

const LOCAL_BODY = [
  'First \\autocite{knuth} then \\autocite{knuth} and \\autocite[p. 12]{knuth}.',
  'Second \\autocite{turing}. Third \\autocite{zh} and \\autocite{mix}.',
  '\\cite{smithA,smithB}.',
  '\\printbibliography',
].join('\n');

const LOCAL_CASES = [
  {
    id: 'P191', name: 'default', options: null,
    config: {style: 'chicago-notes', styleMode: 'notes', styleSource: 'default', edition: 17, optionValues: {}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, '1. Donald E. Knuth, The Art of Computer Programming (Reading, MA: Addison-Wesley, 1984)',
        'P191 default notes long footnote');
      expectContains(errors, text, '2. Knuth.', 'P191 default notes short repeat');
      expectContains(errors, text, '3. Knuth, p. 12.', 'P191 default notes repeat with page');
      expectContains(errors, text, '4. Alan M. Turing, “Computing Machinery and Intelligence,” Mind, 1950, 433–460',
        'P191 default notes article footnote');
      expectContains(errors, text, '5. Xuecheng Zhang, 中文题名 (北京: 中文出版社, 2020).',
        'P191 default notes Chinese footnote');
      expectContains(errors, text, '6. Xuecheng Zhang and Ada Lovelace, 中英混排题名 (混合出版社, 2021).',
        'P191 default notes mixed footnote');
      expectContains(errors, text, 'John Smith, Alpha Work (Press, 2018); John Smith, Beta Work (Press, 2018).',
        'P191 default notes plain cite');
      expectContains(errors, text, 'Knuth, Donald E. The Art of Computer Programming. Reading, MA: Addison-Wesley, 1984.',
        'P191 default notes bibliography');
      expectContains(errors, flat, '中文题名', 'P191 Chinese bibliography title');
      expectContains(errors, flat, '中英混排题名', 'P191 mixed bibliography title');
    },
  },
  {
    id: 'P718', name: 'authordate-trad', options: 'authordate-trad,backend=biber',
    config: {style: 'chicago-authordate-trad', styleMode: 'authordate-trad', styleSource: 'option', edition: 17,
      optionValues: {'authordate-trad': true, backend: 'biber'}},
    check(errors, result) {
      const text = unwrap(result.text);
      expectContains(errors, text,
        'First (Knuth 1984) then (Knuth 1984) and (p. 12). Second (Turing 1950). Third (Zhang 2020) and (Zhang and Lovelace 2021). Smith 2018a, 2018b.',
        'P718 authordate-trad inline citations');
      expectContains(errors, text, 'Knuth, Donald E. 1984. The art of computer programming. Reading, MA: Addison-Wesley.',
        'P718 authordate-trad sentence-style bibliography');
      expectContains(errors, text, 'Turing, Alan M. 1950. Computing machinery and intelligence. Mind, 433–460. https://doi.org/10.1093/mind/LIX.236.433.',
        'P718 authordate-trad article bibliography');
      expectNotContains(errors, text, '“Computing Machinery and Intelligence.”',
        'P718 authordate-trad must not quote title-case article');
      expectContains(errors, text, 'Zhang, Xuecheng. 2020. 中文题名. 北京: 中文出版社.',
        'P718 Chinese bibliography');
      expectContains(errors, text, 'Zhang, Xuecheng, and Ada Lovelace. 2021. 中英混排题名. 混合出版社.',
        'P718 mixed bibliography');
    },
  },
  {
    id: 'P721', name: 'authordate', options: 'authordate,backend=biber',
    config: {style: 'chicago-authordate', styleMode: 'authordate', styleSource: 'option', edition: 17,
      optionValues: {authordate: true, backend: 'biber'}},
    check(errors, result) {
      const text = unwrap(result.text);
      expectContains(errors, text,
        'First (Knuth 1984) then (Knuth 1984) and (p. 12). Second (Turing 1950). Third (Zhang 2020) and (Zhang and Lovelace 2021). Smith 2018a, 2018b.',
        'P721 authordate inline citations');
      expectContains(errors, text, 'Knuth, Donald E. 1984. The Art of Computer Programming. Reading, MA: Addison-Wesley.',
        'P721 authordate title-case bibliography');
      expectContains(errors, text, 'Turing, Alan M. 1950. “Computing Machinery and Intelligence.” Mind, 433–460. https://doi.org/10.1093/mind/LIX.236.433.',
        'P721 authordate article bibliography');
      expectNotContains(errors, text, 'The art of computer programming',
        'P721 authordate must not use trad sentence case');
      expectContains(errors, text, 'Zhang, Xuecheng. 2020. 中文题名. 北京: 中文出版社.',
        'P721 Chinese bibliography');
      expectContains(errors, text, 'Zhang, Xuecheng, and Ada Lovelace. 2021. 中英混排题名. 混合出版社.',
        'P721 mixed bibliography');
    },
  },
  {
    id: 'P724', name: 'authordate16', options: 'authordate16,backend=biber',
    config: {style: 'chicago-authordate16', styleMode: 'authordate16', styleSource: 'option', edition: 16,
      optionValues: {authordate16: true, backend: 'biber'}},
    check(errors, result) {
      const text = unwrap(result.text);
      expectContains(errors, text,
        'First (Knuth 1984) then (Knuth 1984) and (p. 12). Second (Turing 1950). Third (Zhang 2020) and (Zhang and Lovelace 2021). Smith 2018a, 2018b.',
        'P724 authordate16 inline citations');
      expectContains(errors, text, 'Knuth, Donald E. 1984. The Art of Computer Programming. Reading, MA: Addison-Wesley.',
        'P724 authordate16 bibliography');
      expectContains(errors, text, 'Turing, Alan M. 1950. “Computing Machinery and Intelligence.” Mind, 433–460. doi:10.1093/mind/LIX.236.433.',
        'P724 authordate16 DOI format');
      expectContains(errors, text, 'Zhang, Xuecheng. 2020. 中文题名. 北京: 中文出版社.',
        'P724 Chinese bibliography');
      expectContains(errors, text, 'Zhang, Xuecheng, and Ada Lovelace. 2021. 中英混排题名. 混合出版社.',
        'P724 mixed bibliography');
    },
  },
  {
    id: 'P725', name: 'notes', options: 'notes,backend=biber',
    config: {style: 'chicago-notes', styleMode: 'notes', styleSource: 'option', edition: 17,
      optionValues: {notes: true, backend: 'biber'}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, '1. Donald E. Knuth, The Art of Computer Programming (Reading, MA: Addison-Wesley, 1984)',
        'P725 notes long footnote');
      expectContains(errors, text, '2. Knuth.', 'P725 notes short repeat');
      expectContains(errors, text, '4. Alan M. Turing, “Computing Machinery and Intelligence,” Mind, 1950, 433–460',
        'P725 notes article footnote');
      expectContains(errors, text, 'John Smith, Alpha Work (Press, 2018); John Smith, Beta Work (Press, 2018).',
        'P725 notes plain cite');
      expectContains(errors, text, 'Knuth, Donald E. The Art of Computer Programming. Reading, MA: Addison-Wesley, 1984.',
        'P725 notes bibliography');
      expectContains(errors, flat, '中文题名', 'P725 Chinese bibliography title');
    },
  },
  {
    id: 'P726', name: 'notes-short', options: 'notes,short,backend=biber',
    config: {style: 'chicago-notes', styleMode: 'notes', styleSource: 'option', edition: 17,
      optionValues: {notes: true, short: true, backend: 'biber'}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, '1. Knuth, The Art of Computer Programming.',
        'P726 short note uses shortened first citation');
      expectContains(errors, text, '2. Knuth.', 'P726 short note repeat');
      expectContains(errors, text, '3. Knuth, p. 12.', 'P726 short note page');
      expectContains(errors, text, '5. Zhang, 中文题名.', 'P726 short note Chinese');
      expectContains(errors, text, '6. Zhang and Lovelace, 中英混排题名.', 'P726 short note mixed');
      expectContains(errors, text, 'Smith, Alpha Work; Smith, Beta Work.', 'P726 short plain cite');
      expectNotContains(errors, text, '1. Donald E. Knuth, The Art of Computer Programming',
        'P726 short option must shorten first note');
      expectContains(errors, text, 'Knuth, Donald E. The Art of Computer Programming. Reading, MA: Addison-Wesley, 1984.',
        'P726 short bibliography');
      expectContains(errors, flat, '中文题名', 'P726 Chinese bibliography title');
    },
  },
];

const CORPUS_CASES = [
  {
    id: 'P719', file: 'cms-trad-sample.tex', bib: 'dates-test.bib',
    config: {style: 'chicago-authordate-trad', styleMode: 'authordate-trad', edition: 17,
      optionValues: {'authordate-trad': true, backend: 'biber', autolang: 'none', booklongxref: 'false',
        postnotepunct: true, compresspages: true, strict: true}},
    adapt(source) {
      const from = '\\usepackage[german,french,american]{babel}';
      if (!source.includes(from)) throw new Error('babel line not found in cms-trad-sample');
      return source.replace(from, '\\usepackage[american]{babel}');
    },
    adaptation: 'Replaced unavailable babel-german/babel-french options with babel-american in the in-memory acceptance copy; corpus source unchanged.',
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'The Chicago authordate-trad Specification: Testing Only', 'P719 trad title');
      expectContains(errors, text, '(Adorno and Benjamin 1999)', 'P719 authordate citation');
      expectContains(errors, text, '(Batson 1990, 338)', 'P719 postnote citation');
      expectContains(errors, text, '(Browning 1996); (45)', 'P719 repeated citation on same page');
      expectContains(errors, text, 'Conley (1999)', 'P719 textcite');
      expectContains(errors, text, 'Pirumova (1977a, 37; 1977b)', 'P719 same-author multicite postnotes');
      expectContains(errors, text, 'Adorno, Theodor W., and Walter Benjamin. 1999. The complete correspondence',
        'P719 sentence-style bibliography');
      expectContains(errors, text, 'Psychologist 45 (March): 336–46.', 'P719 compressed page range');
      expectContains(errors, text, 'References', 'P719 bibliography heading');
      expectContains(errors, text, 'http://wardsix.blogspot.com/2008/06/squatters-rights.html.',
        'P719 URL bibliography');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P719 Gentium font');
    },
  },
  {
    id: 'P720', file: 'cms-trad-appendix.tex', bib: 'dates-test.bib',
    config: {style: 'chicago-authordate-trad', styleMode: 'authordate-trad', edition: 17,
      optionValues: {'authordate-trad': true, backend: 'biber', autolang: 'none', booklongxref: 'false',
        postnotepunct: true, compresspages: true, strict: true, annotation: true}},
    adapt(source) {
      const from = '\\usepackage[german,french,american]{babel}';
      if (!source.includes(from)) throw new Error('babel line not found in cms-trad-appendix');
      return source.replace(from, '\\usepackage[american]{babel}');
    },
    adaptation: 'Replaced unavailable babel-german/babel-french options with babel-american in the in-memory acceptance copy; corpus source unchanged.',
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'Appendix: authordate-trad References', 'P720 appendix heading');
      expectContains(errors, text, 'Barcott, Bruce. 2000. Review of The last marlin: The story of a family at sea',
        'P720 trad bibliography entry');
      expectContains(errors, text, '[barcott:review:15] Because of the absence of quotation marks around the title in the trad style',
        'P720 annotation output');
      expectContains(errors, text, 'Donne, John. 1995. The “Anniversaries” and the “Epicedes and obsequies.”',
        'P720 Donne bibliography');
      expectContains(errors, text, '[viv:amlen:15] An example of a blog comment presented without the commenton relatedtype.',
        'P720 viv annotation');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P720 Gentium font');
    },
  },
  {
    id: 'P722', file: 'cms-dates-intro.tex', bib: 'dates-test.bib',
    config: {style: 'chicago-authordate', styleMode: 'authordate', edition: 17,
      optionValues: {authordate: true, backend: 'biber', autolang: 'none', booklongxref: 'false',
        postnotepunct: true, compresspages: true, strict: true, annotation: true, cmsbreakurl: true,
        formatbib: 'minwo'}},
    adapt(source) {
      const from = '\\usepackage[german,french,american]{babel}';
      if (!source.includes(from)) throw new Error('babel line not found in cms-dates-intro');
      return source.replace(from, '\\usepackage[american]{babel}');
    },
    adaptation: 'Replaced unavailable babel-german/babel-french options with babel-american in the in-memory acceptance copy; corpus source unchanged.',
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'The Chicago Author-Date Specification', 'P722 intro title');
      expectContains(errors, text, '(Adorno and Benjamin 1999)', 'P722 authordate citation');
      expectContains(errors, text, '(Batson 1990, 338)', 'P722 postnote citation');
      expectContains(errors, text, '(Browning 1996); (45)', 'P722 repeated citation');
      expectContains(errors, text, 'Adorno, Theodor W., and Walter Benjamin. 1999. The Complete Correspondence, 1928–1940.',
        'P722 title-case bibliography');
      expectContains(errors, text, '[adorno:benj] A published collection of letters', 'P722 annotation output');
      expectContains(errors, text, 'References', 'P722 bibliography heading');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P722 Gentium font');
      expectUrlBreak(errors, result, 'P722 cmsbreakurl');
    },
  },
  {
    id: 'P723', file: 'cms-dates-sample.tex', bib: 'dates-test.bib',
    config: {style: 'chicago-authordate', styleMode: 'authordate', edition: 17,
      optionValues: {authordate: true, backend: 'biber', autolang: 'none', booklongxref: 'false',
        postnotepunct: true, compresspages: true, strict: true, cmsbreakurl: true, cmsnameparts: true}},
    adapt(source) {
      const from = '\\usepackage[german,french,american]{babel}';
      if (!source.includes(from)) throw new Error('babel line not found in cms-dates-sample');
      return source.replace(from, '\\usepackage[american]{babel}');
    },
    adaptation: 'Replaced unavailable babel-german/babel-french options with babel-american in the in-memory acceptance copy; the sample chinese-hant font/tag declarations remain unchanged. Corpus source unchanged.',
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'The Chicago Author-Date Specification: Testing Only', 'P723 sample title');
      expectContains(errors, text, '(Adorno and Benjamin 1999)', 'P723 authordate citation');
      expectContains(errors, text, 'Adorno, Theodor W., and Walter Benjamin. 1999. The Complete Correspondence',
        'P723 title-case bibliography');
      expectContains(errors, text, 'cmsnameparts example: (Hua 1999).', 'P723 cmsnameparts citation');
      expectContains(errors, text, 'Hua Linfu 華林甫. 1999. “Qingdai yilai Sanxia diqu shuihan zaihai de chubu yanjiu” 清代',
        'P723 Chinese nameparts bibliography');
      expectContains(errors, text, '以來三峽地區水旱災害的初步研究', 'P723 Chinese titleaddon');
      expectContains(errors, text, '中國社會科學', 'P723 Chinese journaltitleaddon');
      expectContains(errors, flat, '華林甫', 'P723 Chinese author glyphs');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P723 Gentium font');
      expectContains(errors, result.fonts?.raw, 'ShanHeiSun', 'P723 Chinese glyph font');
      expectContains(errors, text, '168–79', 'P723 compressed page range');
      expectUrlBreak(errors, result, 'P723 cmsbreakurl');
    },
  },
  {
    id: 'P727', file: 'cms-legal-sample.tex', bib: 'legal-test.bib',
    config: {style: 'chicago-notes', styleMode: 'notes', edition: 17,
      optionValues: {notes: true, strict: true, backend: 'biber', autolang: 'other', booklongxref: 'false',
        compresspages: true, related: 'true'}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'Jurisdiction Entries', 'P727 legal title');
      expectContains(errors, text, 'Long note forms', 'P727 long notes heading');
      expectContains(errors, text, '1. United States v. Christmas, 222 F.3d 141, 145 (4th Cir. 2000).',
        'P727 long case note');
      expectContains(errors, text, '11. The same, to show ibidem handling', 'P727 ibidem handling label');
      expectContains(errors, text, '425–46', 'P727 compressed page range');
      expectContains(errors, text, 'Treaty, supra note 50, at 46.', 'P727 short treaty note');
      expectContains(errors, text, 'The Bluebook: A Uniform System of Citation. 20th ed.',
        'P727 bibliography');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P727 Gentium font');
    },
  },
  {
    id: 'P728', file: 'cms-notes-intro.tex', bib: 'notes-test.bib',
    config: {style: 'chicago-notes', styleMode: 'notes', edition: 17,
      optionValues: {notes: true, strict: true, backend: 'biber', autolang: 'other', cmsbreakurl: true,
        booklongxref: 'false', annotation: true, compresspages: true, formatbib: 'min'}},
    adapt(source) {
      const marker = '\\usepackage{cmsdocs}';
      if (!source.includes(marker)) throw new Error('cmsdocs line not found in cms-notes-intro');
      return source.replace(marker,
        '\\makeatletter\n\\let\\show\\relax\n\\makeatother\n\\usepackage{cmsdocs}');
    },
    adaptation: 'Neutralized the stray \\show\\@theenvalue diagnostic in the installed TeX Live cmsdocs.sty before loading the helper package in the in-memory copy; document content and all bibliography semantics are unchanged.',
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'The Chicago Notes & Bibliography Specification', 'P728 notes intro title');
      expectContains(errors, text, 'Long-Note Style', 'P728 long note style heading');
      expectContains(errors, text, 'Book: Roland McHugh, Annotations to “Finnegans Wake” (Baltimore: Johns Hopkins University Press, 1980).',
        'P728 long note output');
      expectContains(errors, text, 'Bibliography Style (with annotations)', 'P728 annotated bibliography heading');
      expectContains(errors, text, '[ashbrook:brain] A typical InBook entry', 'P728 annotation output');
      expectContains(errors, text, 'Short-Note Style', 'P728 short note style heading');
      expectContains(errors, text, 'References', 'P728 references heading');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P728 Gentium font');
      expectUrlBreak(errors, result, 'P728 cmsbreakurl');
    },
  },
  {
    id: 'P729', file: 'cms-noteref-demo.tex', bib: 'notes-test.bib',
    config: {style: 'chicago-notes', styleMode: 'notes', edition: 17,
      optionValues: {notes: true, strict: true, backend: 'biber', autolang: 'other', cmsbreakurl: true,
        booklongxref: 'false', compresspages: true, noteref: 'section', noterefintro: 'introduction'}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'The noteref Option to the Notes & Bibliography Style', 'P729 noteref title');
      expectContains(errors, text, 'noteref=section,noterefintro=introduction', 'P729 noteref options shown');
      expectContains(errors, text, '16. Euripides, Orestes (see § 1, n. 6).', 'P729 noteref cross-reference');
      expectContains(errors, text, '20. Frede, “Nicomachean Ethics VII. 11–12.”', 'P729 short note without noteref');
      expectContains(errors, text, '25. McHugh, Annotations to “Finnegans Wake” (see § 1, n. 5).',
        'P729 new-page noteref');
      expectContains(errors, text, '26. Euripides, Orestes.', 'P729 shortcite* suppression');
      expectContains(errors, text, '37. Euripides, Orestes (see § 1, n. 6).', 'P729 noteref appears after suppression');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P729 Gentium font');
    },
  },
  {
    id: 'P730', file: 'cms-notes-sample.tex', bib: 'notes-test.bib',
    config: {style: 'chicago-notes', styleMode: 'notes', edition: 17,
      optionValues: {notes: true, strict: true, backend: 'biber', autolang: 'other', cmsbreakurl: true,
        booklongxref: 'false', compresspages: true, cmsnameparts: true}},
    check(errors, result, flat) {
      const text = unwrap(result.text);
      expectContains(errors, text, 'Note1 note2 note3', 'P730 short note markers');
      expectContains(errors, text, '1. AC, July 1, 2008, 10:18 a.m., comment on Rhian Ellis, “Squatters’ Rights,”',
        'P730 long note output');
      expectContains(errors, text, '7. Adorno and Benjamin, Complete Correspondence.', 'P730 short note output');
      expectContains(errors, text, '166. Hua Linfu 華林甫, “Qingdai yilai Sanxia diqu shuihan zaihai de chubu yanjiu” 清代以來三峽地區水旱災',
        'P730 Chinese nameparts long note');
      expectContains(errors, text, 'Hua Linfu 華林甫. “Qingdai yilai Sanxia diqu shuihan zaihai de chubu yanjiu” 清代以來三峽地',
        'P730 Chinese nameparts bibliography');
      expectContains(errors, flat, 'Bibliography', 'P730 bibliography heading');
      expectContains(errors, result.fonts?.raw, 'GentiumPlus', 'P730 Gentium font');
      expectContains(errors, result.fonts?.raw, 'ShanHeiSun', 'P730 Chinese font');
      expectUrlBreak(errors, result, 'P730 cmsbreakurl');
    },
  },
];

function configPreamble(options) {
  return options === null
    ? '\\usepackage{biblatex-chicago}'
    : `\\usepackage[${options}]{biblatex-chicago}`;
}

function verifyConfiguration(errors, label, options, expected, preamble = configPreamble(options)) {
  const configuration = citationConfiguration(preamble);
  if (!configuration) {
    errors.push(`${label} browser configuration missing`);
    return null;
  }
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'optionValues') continue;
    if (configuration[key] !== value) {
      errors.push(`${label} configuration ${key}=${JSON.stringify(configuration[key])} expected ${JSON.stringify(value)}`);
    }
  }
  const actual = configuration.optionValues ?? {};
  const expectedOptions = expected.optionValues ?? {};
  if (JSON.stringify(Object.keys(actual).sort()) !== JSON.stringify(Object.keys(expectedOptions).sort())) {
    errors.push(`${label} option keys ${JSON.stringify(Object.keys(actual).sort())} expected ${JSON.stringify(Object.keys(expectedOptions).sort())}`);
  }
  for (const key of Object.keys(expectedOptions)) {
    if (actual[key] !== expectedOptions[key]) {
      errors.push(`${label} option ${key}=${JSON.stringify(actual[key])} expected ${JSON.stringify(expectedOptions[key])}`);
    }
  }
  for (const key of ['supported', 'formatSupported']) {
    if (configuration[key] !== false) errors.push(`${label} browser ${key} claimed true`);
  }
  if (formatCitation({command: 'autocite', key: 'knuth'}, {preamble}) !== null) {
    errors.push(`${label} browser formatting produced approximate Chicago output`);
  }
  return configuration;
}

function commonChecks(errors, result, flat, label) {
  expectContains(errors, flat, '中文题名', `${label} Chinese text`);
  expectContains(errors, flat, '中英混排题名', `${label} mixed text`);
  expectContains(errors, result.fonts?.raw, 'KaiTi', `${label} KaiTi font`);
  expectContains(errors, result.fonts?.raw, 'SimSun', `${label} SimSun font`);
  expectContains(errors, result.fonts?.raw, 'LMRoman', `${label} Latin font`);
  if (!flatLines(result.bbox ?? {}).length) errors.push(`${label} bbox missing lines`);
  if (!(result.info?.parsed?.pages > 0)) errors.push(`${label} PDF pages missing`);
  if (!result.stable) errors.push(`${label} TeX output did not stabilise`);
  if (result.xelatexRuns < 3) errors.push(`${label} expected multiple XeLaTeX runs, got ${result.xelatexRuns}`);
  if (!result.steps.some(step => step.tool.toLowerCase().includes('biber') && step.exit === 0)) {
    errors.push(`${label} Biber success not recorded`);
  }
}

const stepRecord = step => ({
  tool: step.tool, phase: step.phase, command: step.command,
  exit: step.exit, stdout: step.stdout, stderr: step.stderr,
});

function expectUrlBreak(errors, result, label) {
  const lines = flatLines(result.bbox ?? {}).map(line => line.text.trim()).filter(Boolean);
  const broken = lines.some((line, index) => {
    if (index + 1 >= lines.length) return false;
    const next = lines[index + 1];
    return (/https?\s*:\s*$/.test(line) && next.startsWith('//')) ||
      (/https?(?:\s*:\s*\/\/|:\/\/)/.test(line) && !/[.,;:!?]$/.test(line) &&
        /^[A-Za-z0-9#?]/.test(next));
  });
  if (!broken) errors.push(`${label} no URL line break observed in PDF bbox`);
}

async function runLocalCase(item, root) {
  const directory = join(root, 'local-' + item.id);
  mkdirSync(directory, {recursive: true});
  const errors = [];
  const tex = texDocument({options: item.options, body: LOCAL_BODY});
  const configuration = verifyConfiguration(errors, item.id, item.options, item.config);
  const result = compileBiblatex(toolchain, directory, {tex, bib: BIB});
  errors.push(...result.errors);
  const flat = visible(result);
  if (!errors.length) {
    item.check(errors, result, flat);
    commonChecks(errors, result, flat, item.id);
  }
  const record = {
    id: item.id,
    name: item.name,
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    options: item.options,
    errors,
    configuration: configuration
      ? {
          family: configuration.family, style: configuration.style, styleSource: configuration.styleSource,
          styleMode: configuration.styleMode, mode: configuration.mode, edition: configuration.edition,
          styleSupported: configuration.styleSupported, backend: configuration.backend,
          backendExplicit: configuration.backendExplicit, executable: configuration.executable,
          optionValues: configuration.optionValues, supported: configuration.supported,
          formatSupported: configuration.formatSupported, reason: configuration.reason,
        }
      : null,
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps.map(stepRecord),
    artifacts: {bcf: result.artifacts.bcf, bbl: result.artifacts.bbl, blg: result.artifacts.blg},
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
    },
  };
  console.log(`${record.status}: ${item.id} ${item.name}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, errors};
}

async function runCorpusCase(item, root) {
  const source = readSafe(join(CORPUS_DIR, item.file));
  const directory = join(root, 'corpus-' + item.id + '-' + item.file.replace(/\.tex$/, ''));
  mkdirSync(directory, {recursive: true});
  const errors = [];
  if (!source) {
    errors.push('corpus source missing: ' + item.file);
    const record = {id: item.id, file: item.file, status: 'FAIL', directory, errors};
    console.log(`${record.status}: corpus ${item.id} ${item.file} - ${errors.join('; ')}`);
    return {record, errors};
  }
  const configuration = verifyConfiguration(errors, item.id, null, item.config, source);
  const adapted = Boolean(item.adapt);
  const tex = adapted ? item.adapt(source) : source;
  const bibContent = readSafe(join(CORPUS_DIR, item.bib));
  if (!bibContent) errors.push('corpus bib missing: ' + item.bib);
  const result = compileBiblatex(toolchain, directory, {
    tex, bib: bibContent ?? '', bibName: item.bib, maxPostRuns: 5,
  });
  errors.push(...result.errors);
  const flat = visible(result);
  if (!errors.length) {
    item.check(errors, result, flat);
    if (!flatLines(result.bbox ?? {}).length) errors.push(`${item.id} corpus bbox missing lines`);
    if (!result.stable) errors.push(`${item.id} corpus TeX output did not stabilise`);
    if (result.xelatexRuns < 3) errors.push(`${item.id} expected multiple XeLaTeX runs, got ${result.xelatexRuns}`);
    if (!result.steps.some(step => step.tool.toLowerCase().includes('biber') && step.exit === 0)) {
      errors.push(`${item.id} Biber success not recorded`);
    }
  }
  const scanned = scanTexCitations(tex);
  if (!scanned.citations.length) errors.push(`${item.id} corpus scanner found no citations`);
  const record = {
    id: item.id,
    file: item.file,
    bib: item.bib,
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    adapted,
    ...(adapted ? {adaptation: item.adaptation} : {}),
    errors,
    configuration: configuration
      ? {
          family: configuration.family, style: configuration.style, styleSource: configuration.styleSource,
          styleMode: configuration.styleMode, mode: configuration.mode, edition: configuration.edition,
          styleSupported: configuration.styleSupported, backend: configuration.backend,
          backendExplicit: configuration.backendExplicit, executable: configuration.executable,
          optionValues: configuration.optionValues, supported: configuration.supported,
          formatSupported: configuration.formatSupported, reason: configuration.reason,
        }
      : null,
    stable: result.stable,
    xelatexRuns: result.xelatexRuns,
    steps: result.steps.map(stepRecord),
    artifacts: {
      bcf: result.artifacts.bcf,
      bbl: result.artifacts.bbl,
      blg: result.artifacts.blg,
    },
    scannerCitations: scanned.citations.length,
    pdf: {
      pages: result.info?.parsed?.pages ?? null,
      text: result.text,
      fonts: result.fonts?.raw ?? null,
      bboxPages: result.bbox?.parsed?.pages?.length ?? 0,
    },
  };
  console.log(`${record.status}: corpus ${item.id} ${item.file}` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return {record, errors};
}

async function runRawBoundaries() {
  const errors = [];
  const duplicate = [
    '\\documentclass{ctexart}',
    '\\usepackage{biblatex-chicago}',
    '\\usepackage[authordate,backend=biber]{biblatex-chicago}',
    '\\begin{document}',
    'Text \\autocite{alpha}.',
    'Code: \\verb|\\usepackage[notes,short,backend=biber]{biblatex-chicago}|',
    '\\begin{verbatim}',
    '\\usepackage[authordate,backend=biber]{biblatex-chicago}',
    '\\end{verbatim}',
    '\\begin{cmscustom}',
    '\\cmsunknown{value}',
    '\\end{cmscustom}',
    '\\end{document}',
    '',
  ].join('\n');
  const duplicateConfig = citationConfiguration(duplicate);
  if (duplicateConfig?.style !== 'chicago-notes' || duplicateConfig?.styleSource !== 'default') {
    errors.push('duplicate Chicago declarations did not keep first effective default notes load');
  }
  if (duplicateConfig?.executable !== false || duplicateConfig?.backend !== null) {
    errors.push('duplicate Chicago option clash was not marked non-executable');
  }
  if (duplicateConfig?.optionValues?.authordate !== undefined) {
    errors.push('duplicate Chicago second load options leaked into effective configuration');
  }
  if (!/clash|conflict/i.test(duplicateConfig?.reason ?? '')) {
    errors.push('duplicate Chicago clash reason missing');
  }
  const duplicateBlocks = importBlocks(duplicate, {engine: 'xelatex'});
  const duplicateRoundtrip = duplicateBlocks.map(block => serialize(block)).join('');
  const duplicateSourcePreserved = duplicateRoundtrip === duplicate &&
    duplicate.includes('\\usepackage[authordate,backend=biber]{biblatex-chicago}') &&
    duplicate.includes('\\verb|\\usepackage[notes,short,backend=biber]{biblatex-chicago}|');
  if (!duplicateSourcePreserved) errors.push('duplicate Chicago/code snippet source roundtrip mismatch');
  const customRaw = duplicateBlocks.find(block => block.type === 'raw' && /cmscustom/.test(block.attrs.source));
  if (!customRaw) errors.push('unknown cmscustom environment not preserved as Raw');
  if (!duplicate.includes('\\cmsunknown{value}')) errors.push('unknown cms macro source lost');
  const reimported = importBlocks(duplicateRoundtrip, {engine: 'xelatex'});
  if (JSON.stringify(reimported) !== JSON.stringify(duplicateBlocks)) {
    errors.push('duplicate Chicago source reimport changed blocks');
  }

  const unknownPreamble = '\\usepackage[notes,unknown-option=value,backend=biber]{biblatex-chicago}';
  const unknown = citationConfiguration(unknownPreamble);
  if (unknown?.optionValues?.['unknown-option'] !== 'value') {
    errors.push('unknown Chicago option dropped');
  }
  if (unknown?.supported !== false || unknown?.formatSupported !== false) {
    errors.push('unknown Chicago option claimed browser support');
  }
  if (formatCitation({command: 'autocite', key: 'alpha'}, {preamble: unknownPreamble}) !== null) {
    errors.push('unknown Chicago option produced browser citation');
  }

  const missingStylePreamble = '\\usepackage[notes,style=chicago-missing,backend=biber]{biblatex-chicago}';
  const missingStyle = citationConfiguration(missingStylePreamble);
  if (missingStyle?.style !== 'chicago-missing' || missingStyle?.styleSupported !== false ||
      missingStyle?.styleMode !== null || missingStyle?.executable !== false) {
    errors.push('missing Chicago style was not rejected without approximate mapping');
  }
  if (formatCitation({command: 'autocite', key: 'alpha'}, {preamble: missingStylePreamble}) !== null) {
    errors.push('missing Chicago style produced browser citation');
  }

  const unknownMacro = '\\cmsunknown{alpha}';
  const unknownMacroBlocks = importBlocks(unknownMacro, {engine: 'xelatex'});
  if (!(unknownMacroBlocks.length === 1 && unknownMacroBlocks[0].type === 'raw' &&
        serialize(unknownMacroBlocks[0]) === unknownMacro)) {
    errors.push('unknown Chicago macro was not kept Raw with exact roundtrip');
  }
  const unknownEnv = '\\begin{cmscustom}\n\\autocite{alpha}\n\\end{cmscustom}';
  const unknownEnvBlocks = importBlocks(unknownEnv, {engine: 'xelatex'});
  if (!(unknownEnvBlocks.length === 1 && unknownEnvBlocks[0].type === 'raw' &&
        serialize(unknownEnvBlocks[0]) === unknownEnv)) {
    errors.push('unknown Chicago environment was not kept Raw with exact roundtrip');
  }
  const sourceUnknown = [
    '\\documentclass{ctexart}',
    unknownPreamble,
    '\\begin{document}',
    'Text \\autocite{alpha}.',
    '\\cmsunknown{value}',
    '\\end{document}',
    '',
  ].join('\n');
  const unknownBlocks = importBlocks(sourceUnknown, {engine: 'xelatex'});
  const unknownRoundtrip = unknownBlocks.map(block => serialize(block)).join('');
  if (unknownRoundtrip !== sourceUnknown) errors.push('unknown Chicago option/custom macro source roundtrip mismatch');

  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    browser: {
      duplicateStyle: duplicateConfig?.style, duplicateStyleSource: duplicateConfig?.styleSource,
      duplicateExecutable: duplicateConfig?.executable, duplicateReason: duplicateConfig?.reason,
      unknownOption: unknown?.optionValues,
      missingStyleSupported: missingStyle?.styleSupported,
      missingStyleMode: missingStyle?.styleMode,
    },
    duplicateSourcePreserved,
    customRawPreserved: Boolean(customRaw),
    unknownRoundtrip: unknownRoundtrip === sourceUnknown,
    errors,
  };
  console.log(`${report.status}: raw boundaries` + (errors.length ? ' - ' + errors.join('; ') : ''));
  return report;
}

async function runHistoryRoundtrip() {
  const errors = [];
  const preamble = '\\usepackage[notes,backend=biber]{biblatex-chicago}';
  const definitions = loadEnvironmentDefinitions(`\\documentclass{ctexart}\n${preamble}\n`);
  const scopeAttrs = Object.fromEntries(
    ['key', 'command', 'sourceCommand', 'starred', 'keys', 'args', 'options', 'parenOptions']
      .map(key => [key, {default: null}]));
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
  const fullSource = '\\documentclass{ctexart}\n' + preamble +
    '\n\\begin{document}\n' +
    'First \\autocite{alpha}. Second \\autocite{beta}.\n' +
    '\\end{document}\n';
  const fullParsed = parseDocument(fullSource);
  if (!fullParsed?.start?.includes('notes,backend=biber]{biblatex-chicago}')) {
    errors.push('step 7 document preamble roundtrip mismatch');
  }
  const source = 'First \\autocite{alpha}. Second \\autocite{beta}.';
  const imported = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  const roundtrip = imported.map(block => serialize(block)).join('');
  if (roundtrip.trim() !== source) errors.push('step 7 document initial roundtrip mismatch');
  const doc = spec.nodeFromJSON({type: 'doc', content: imported});
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const text = () => serialize(state.doc.toJSON());
  const before = text();
  const cites = [];
  state.doc.descendants((node, pos) => { if (node.type.name === 'cite') cites.push(pos); });
  if (cites.length < 2) errors.push('step 7 citations not imported');
  let edited = before;
  let undoRestored = false;
  let redoMatched = false;
  if (cites.length) {
    const node = state.doc.nodeAt(cites[0]);
    state = state.apply(state.tr.setNodeMarkup(cites[0], undefined,
      {...node.attrs, key: 'gamma'}).setMeta('addToHistory', true));
    edited = text();
    if (!edited.includes('First \\autocite{gamma}.')) errors.push('step 7 cite edit missing');
    if (!edited.includes('Second \\autocite{beta}.')) errors.push('step 7 edit touched sibling citation');
    let tr = null;
    if (!undo(state, next => { tr = next; })) errors.push('step 7 undo unavailable');
    else {
      state = state.apply(tr);
      undoRestored = text() === before;
      if (text() !== before) errors.push('step 7 undo did not restore source');
    }
    tr = null;
    if (!redo(state, next => { tr = next; })) errors.push('step 7 redo unavailable');
    else {
      state = state.apply(tr);
      redoMatched = text() === edited;
      if (text() !== edited) errors.push('step 7 redo mismatch');
    }
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    sourceRoundtrip: roundtrip.trim() === source,
    preambleRoundtrip: Boolean(fullParsed?.start?.includes('notes,backend=biber]{biblatex-chicago}')),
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
\usepackage[notes,backend=biber]{biblatex-chicago}
\addbibresource{refs.bib}
\begin{document}
Article text and inline math $E=mc^2$.
\begin{equation} a^2+b^2=c^2 \end{equation}
Citation: \autocite{knuth}.
\printbibliography
\end{document}
`;
  const result = compileBiblatex(toolchain, directory, {tex, bib: BIB});
  const errors = [...result.errors];
  const flat = unwrap(result.text);
  expectContains(errors, flat, 'Article text and inline math', 'article regression text');
  expectContains(errors, flat, 'Citation:', 'article regression citation lead');
  expectContains(errors, flat, '1. Donald E. Knuth, The Art of Computer Programming', 'article regression Chicago note');
  expectContains(errors, flat, 'The Art of Computer Programming. Reading, MA: Addison-Wesley, 1984.',
    'article regression bibliography');
  expectContains(errors, result.fonts?.raw, 'LMRoman', 'article regression Latin font');
  expectContains(errors, result.fonts?.raw, 'CMMI10', 'article regression math font');
  expectContains(errors, flat, 'E = mc2', 'article regression inline math');
  expectContains(errors, flat, '(1)', 'article regression displayed math');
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
  const work = makeWorkDirectory('lineae-3a-step7-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 7,
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions().versions,
    locale: {
      intl: Intl.DateTimeFormat().resolvedOptions().locale,
      lang: process.env.LANG ?? null,
      lcAll: process.env.LC_ALL ?? null,
    },
    cases: [],
    corpusExamples: [],
    rawBoundaries: null,
    history: null,
    articleRegression: null,
    failures: 0,
  };
  if (!probe) {
    for (const item of LOCAL_CASES.filter(item => selected('cases', item.id))) {
      const {record, errors} = await runLocalCase(item, work);
      report.cases.push(record);
      if (errors.length) report.failures += 1;
    }
    for (const item of CORPUS_CASES.filter(item => selected('corpus', item.id))) {
      const {record, errors} = await runCorpusCase(item, work);
      report.corpusExamples.push(record);
      if (errors.length) report.failures += 1;
    }
    if (selected('raw', null)) {
      report.rawBoundaries = await runRawBoundaries();
      if (report.rawBoundaries.status !== 'PASS') report.failures += 1;
    }
    if (selected('history', null)) {
      report.history = await runHistoryRoundtrip();
      if (report.history.status !== 'PASS') report.failures += 1;
    }
    if (selected('article', null)) {
      report.articleRegression = await runArticleRegression(work);
      if (report.articleRegression.status !== 'PASS') report.failures += 1;
    }
  } else {
    for (const item of LOCAL_CASES) await runLocalCase(item, work);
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
