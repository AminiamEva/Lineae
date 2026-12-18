#!/usr/bin/env node
/**
 * Block 3A step 6 acceptance: biblatex author-title, author-year, verbose,
 * reading, draft/debug and data-model variants P688-P717 with real Biber and
 * XeLaTeX in external temp dirs. Browser code is only checked for static
 * configuration/raw boundaries.
 *
 * Usage (from the repository root):
 *   node tests/bib/block-3a-step6.mjs [--out=<report.json>] [--probe]
 */

import {createToolchain} from './compile/lib/tools.mjs';
import {cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {
  compileBiblatex, expectContains, expectNotContains, expectOrder, flatten, deLigature,
  flatLines, readSafe, makeWorkDirectory,
} from './block-3a-step-common.mjs';
import {scanTexCitations} from '../../apps/web/bib/index.mjs';
import {citationConfiguration, formatCitation} from '../../apps/web/src/editor/references.js';
import {loadEnvironmentDefinitions} from '../../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {Schema} from '@tiptap/pm/model';
import {STEP6_BIBLATEX_CASES} from './compile/cases.mjs';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const onlyArg = arg('only') ? new Set(arg('only').split(',')) : null;
const selected = (kind, id) => !onlyArg || onlyArg.has(kind) || onlyArg.has(id);
const probe = process.argv.includes('--probe');
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}, pages={1--10}}',
  '@article{beta, author={Turing, Alan M.}, title={Computing Machinery}, year={1950}, journal={Mind}, pages={433--460}}',
  '@article{gamma, author={Dijkstra, Edsger W.}, title={Notes on Structured Programming}, year={1972}, journal={EWD}, pages={11--22}}',
  '@article{delta, author={Hoare, C. A. R.}, title={An Axiomatic Basis}, year={1969}, journal={CACM}, pages={3--5}}',
  '@article{smithA, author={Smith, John}, title={Alpha Work}, year={2018}, journal={SJ}, pages={1--2}}',
  '@article{smithB, author={Smith, John}, title={Beta Work}, year={2018}, journal={SJ}, pages={3--4}}',
  '@article{smithC, author={Smith, John}, title={Gamma Work}, year={2021}, journal={SJ}, pages={5--6}}',
  '@article{twoA, author={Smith, John}, title={One Work}, year={2018}, journal={SJ}}',
  '@article{twoB, author={Smith, John}, title={Two Work}, year={2021}, journal={SJ}}',
  '@article{sortA, author={Zulu, Zoe}, title={Alpha Title}, year={2001}, journal={J}}',
  '@article{sortB, author={Alpha, Anna}, title={Zeta Title}, year={2001}, journal={J}}',
  '@article{sortC, author={Beta, Bob}, title={Mid Title}, year={2002}, journal={J}}',
  '@article{dateTime, author={Curie, Marie}, title={Time Work}, date={2004-04-25T14:34:00}, journal={J}}',
  '@article{dateCirca, author={Noether, Emmy}, title={Circa Work}, date={1934-02~}, journal={J}}',
  '@article{dateUncertain, author={Gauss, Carl}, title={Uncertain Work}, date={1976?}, journal={J}}',
  '@article{dateEra, author={Euler, Leonhard}, title={Ancient Work}, date={0600-05-04}, journal={J}}',
  '@article{dateBCE, author={Fermat, Pierre}, title={BCE Work}, date={-0043-03-13}, journal={J}}',
  '@book{zhparts, author={family=Zhang, cjk=章學成, given=Xuecheng}, title={Nameparts Work}, date={2017}, publisher={Press}}',
  '@book{read, author={Reader, Rita}, title={Reading Book}, year={2019}, publisher={Press}, annotation={Read annotation text}, abstract={Read abstract text}}',
  '@set{setFather, entryset={childA,childB}}',
  '@article{childA, author={Alpha, Anna}, title={Child One}, year={2020}, journal={J}}',
  '@article{childB, author={Beta, Bob}, title={Child Two}, year={2021}, journal={J}}',
  '@article{zh, author={张三}, title={中文题名}, year={2020}, journal={中文期刊}}',
  '@article{mix, author={张三 and Ada Lovelace}, title={中英混排题名}, year={2021}, journal={混合期刊}}',
].join('\n') + '\n';

const LATIN1_BIB = [
  '@article{alpha, author={Knuth, Donald E.}, title={The Art of Computer Programming}, year={1984}, journal={Addison}}',
  '@article{muller, author={Müller, Jörg}, title={Über die Analyse}, year={2019}, journal={Zeitschrift für Physik}}',
  '@article{many, author={Alpha, Anna and Beta, Bob and Gamma, Carl and Delta, Dan and Epsilon, Eve and Zeta, Zoe and Eta, Hank and Theta, Ivy}, title={Many Authors}, year={2020}, journal={J}}',
  '@article{beta, author={Turing, Alan M.}, title={Computing Machinery}, year={1950}, journal={Mind}}',
].join('\n') + '\n';

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119') + '/data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples';
const EXAMPLES_BIB = 'C:/texlive/2025/texmf-dist/bibtex/bib/biblatex/biblatex/biblatex-examples.bib';
const EXAMPLES_BIB_CONTENT = readFileSync(EXAMPLES_BIB, 'utf8');

const visible = result => flatten(deLigature(result.text ?? ''));
const unwrap = value => flatten(deLigature(value)).replace(/-\s+/g, '');

const SPEC = Object.fromEntries(STEP6_BIBLATEX_CASES.map(item => [item.id, item]));
function spec(id, extra = {}) {
  const item = SPEC[id];
  if (!item) throw new Error(`Missing Step 6 compile spec: ${id}`);
  return {id, options: item.options, body: item.body, ...extra};
}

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
  spec('P688', {
    check(errors, result, flat) {
      expectContains(errors, flat,
        'Knuth, “The Art of Computer Programming”; Smith, “One Work”, “Two Work”',
        'P688 authortitle-comp grouped citation');
      expectContains(errors, flat, 'Smith, “One Work”, p. 12', 'P688 postnote citation');
      expectContains(errors, flat, '— “Two Work”. In: SJ (2021)', 'P688 recurrent author bibliography');
    },
  }),
  spec('P689', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Knuth, “The Art of Computer Programming”, p. 12', 'P689 first full citation');
      expectContains(errors, flat, 'ibid., p. 12', 'P689 repeated citation ibid');
      expectContains(errors, flat, 'Turing, “Computing Machinery”', 'P689 intervening citation');
      const full = flat.match(/Knuth, “The Art of Computer Programming”/g)?.length ?? 0;
      if (full < 2) errors.push(`P689 expected full Knuth before and after ibid, got ${full}`);
    },
  }),
  spec('P690', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Smith, “One Work”, “Two Work”', 'P690 icomp grouped citation');
      expectContains(errors, flat, 'Smith, “One Work”', 'P690 separate first work');
      expectContains(errors, flat, 'Smith, “Two Work”', 'P690 separate second work');
      expectContains(errors, flat, 'Knuth, “The Art of Computer Programming”', 'P690 other author');
    },
  }),
  spec('P691', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Smith, “One Work”, “Two Work”', 'P691 tcomp grouped citation');
      expectContains(errors, flat, 'Smith, “One Work”', 'P691 single citation');
      expectContains(errors, flat, 'Smith, “Two Work”', 'P691 single citation 2');
    },
  }),
  spec('P692', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Smith, “One Work”', 'P692 terse title first');
      expectContains(errors, flat, 'Smith, “Two Work”', 'P692 terse title second');
      expectContains(errors, flat, 'Knuth', 'P692 single work author without title');
      expectNotContains(errors, flat, 'Knuth, “The Art of Computer Programming”', 'P692 terse omits unique title');
    },
  }),
  spec('P693', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Smith, “One Work”, “Two Work”', 'P693 ticomp grouped citation');
      expectContains(errors, flat, 'Smith, “One Work”', 'P693 single citation');
      expectContains(errors, flat, 'Smith, “Two Work”', 'P693 single citation 2');
    },
  }),
  spec('P694', {
    check(errors, result, flat) {
      expectContains(errors, flat, '(Smith 2018a,b, 2021a)', 'P694 comp grouped same author/year');
      expectContains(errors, flat, '(Smith 2018c, 2021b)', 'P694 comp separate works');
      expectContains(errors, flat, '(Smith 2021a)', 'P694 single citation');
      expectContains(errors, flat, 'Alpha Work', 'P694 bibliography entry');
    },
  }),
  spec('P695', {
    check(errors, result, flat) {
      expectContains(errors, flat, '(Knuth 1984, p. 12)', 'P695 first full citation');
      expectContains(errors, flat, '(ibid., p. 12)', 'P695 ibid repeat');
      expectContains(errors, flat, '(Turing 1950)', 'P695 intervening citation');
      expectContains(errors, flat, '(Knuth 1984)', 'P695 full citation after other');
    },
  }),
  spec('P696', {
    check(errors, result, flat) {
      expectContains(errors, flat, '(Smith 2018a,b, 2021a)', 'P696 icomp grouped');
      expectContains(errors, flat, '(Smith 2021a)', 'P696 single citation');
      expectContains(errors, flat, '(Smith 2018c, 2021b)', 'P696 other works');
    },
  }),
  spec('P697', {
    check(errors, result, flat) {
      expectContains(errors, flat,
        '(Curie 4/25/2004 2:34 PM; Noether ca. 2/1934; Gauss 1976?; Euler 5/4/600; Fermat 3/13/44 BCE)',
        'P697 short dates, times, era, circa and uncertain citation');
      expectContains(errors, flat, 'Curie, Marie (4/25/2004 2:34 PM)', 'P697 time bibliography');
      expectContains(errors, flat, 'Noether, Emmy (ca. 2/1934)', 'P697 circa bibliography');
      expectContains(errors, flat, 'Gauss, Carl (1976?)', 'P697 uncertain bibliography');
      expectContains(errors, flat, 'Euler, Leonhard (5/4/600)', 'P697 secular era under threshold');
      expectContains(errors, flat, 'Fermat, Pierre (3/13/44 BCE)', 'P697 secular era BCE above threshold');
    },
  }),
  spec('P698', {
    copyFiles: ['93-nameparts.dbx'],
    check(errors, result, flat) {
      expectContains(errors, flat,
        '(Zhang 2017; Knuth 1984; 张三 2020; 张三 and Lovelace 2021)',
        'P698 datamodel citation');
      expectContains(errors, flat, 'Zhang, Xuecheng (2017). Nameparts Work. Press.',
        'P698 custom nameparts bibliography');
      expectContains(errors, result.artifacts.bcf,
        '<bcf:constant type="list" name="nameparts">prefix,family,suffix,given,patronymic,papponymic,cjk</bcf:constant>',
        'P698 custom nameparts data model loaded');
    },
  }),
  spec('P699', {
    copyFiles: ['95-customlists.dbx'],
    check(errors, result, flat) {
      expectContains(errors, flat, '(Knuth 1984; 张三 2020; 张三 and Lovelace 2021)',
        'P699 customlists citation');
      expectContains(errors, result.artifacts.bcf, '<bcf:entrytype>coauthor</bcf:entrytype>',
        'P699 custom coauthor entry type loaded');
      expectContains(errors, result.artifacts.bcf,
        '<bcf:field fieldtype="list" datatype="name" label="true">coauthor</bcf:field>',
        'P699 custom coauthor list field loaded');
    },
  }),
  spec('P700', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'First (Turing 1950). Second (Knuth 1984).',
        'P700 labelnumber/defernumbers citation output');
      expectContains(errors, flat, 'Knuth, Donald E. (1984)', 'P700 defernumbers bibliography');
      expectContains(errors, flat, 'Turing, Alan M. (1950)', 'P700 defernumbers bibliography 2');
      expectContains(errors, result.artifacts.bcf, 'labelnumber', 'P700 labelnumber option in bcf');
    },
  }),
  spec('P701', {
    check(errors, result, flat) {
      expectContains(errors, flat, '(Knuth 1984; Alpha 2001; Zulu 2001; Beta 2002)',
        'P701 sortcites with sorting=ynt');
    },
  }),
  spec('P702', {
    check(errors, result, flat) {
      expectContains(errors, flat, '[cite key=alpha]', 'P702 debug cite');
      expectContains(errors, flat, '[parencite post=30 key=alpha]', 'P702 debug parencite');
      expectContains(errors, flat, '[footcite pre=see key=alpha]', 'P702 debug footcite');
      expectContains(errors, flat, '[cite pre=see post=30 key=alpha]', 'P702 debug pre/post');
      expectContains(errors, flat, '[multi pre=see [cite post=30 key=alpha]]',
        'P702 debug plural parenthesized citation');
      expectContains(errors, flat, '[author]', 'P702 debug author field');
      expectContains(errors, flat, '[given]', 'P702 debug given field');
      expectContains(errors, flat, '[family]', 'P702 debug family field');
      expectContains(errors, flat, '[inits]', 'P702 debug inits field');
      expectContains(errors, flat, '[title] 中文题名', 'P702 debug Chinese title');
      expectContains(errors, flat, '[title] 中英混排题名', 'P702 debug mixed title');
    },
  }),
  spec('P703', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'beta; alpha; zh mix; gamma', 'P703 draft citations');
      expectContains(errors, flat, 'References alpha', 'P703 draft bibliography sorted by key first');
      expectOrder(errors, flat, 'References alpha', 'zh 张三', 'P703 draft sorted order');
    },
  }),
  spec('P704', {
    bib: null,
    bibBytes: Buffer.from(LATIN1_BIB, 'latin1'),
    cjk: false,
    check(errors, result, flat) {
      expectContains(errors, flat, '[1–4]', 'P704 numeric-comp citation');
      expectContains(errors, flat, 'Jörg Müller', 'P704 latin1 author');
      expectContains(errors, flat, 'Über die Analyse', 'P704 latin1 title');
      for (const author of ['Anna Alpha', 'Bob Beta', 'Carl Gamma', 'Dan Delta', 'Eve Epsilon', 'Zoe Zeta', 'Hank Eta', 'Ivy Theta']) {
        expectContains(errors, flat, author, 'P704 maxnames/minnames/abbreviate=false author');
      }
      expectOrder(errors, flat, '[1] Anna Alpha', '[2] Donald E. Knuth', 'P704 nyt bibliography 1');
      expectOrder(errors, flat, '[2] Donald E. Knuth', '[3] Jörg Müller', 'P704 nyt bibliography 2');
      expectOrder(errors, flat, '[3] Jörg Müller', '[4] Alan M. Turing', 'P704 nyt bibliography 3');
      if (!/^[\x00-\x7f]*$/.test(result.artifacts.bbl ?? ''))
        errors.push('P704 texencoding=ascii bbl is not ASCII-only');
      expectContains(errors, result.artifacts.bbl, 'family={M\\"{u}ller}', 'P704 ascii bbl escaped author');
      expectContains(errors, result.artifacts.bbl, '\\field{title}{\\"{U}ber die Analyse}', 'P704 ascii bbl escaped title');
      const steps = result.steps.map(step => step.stdout + step.stderr).join('\n');
      expectContains(errors, steps, "Writing 'main.bbl' with encoding 'ascii'", 'P704 Biber ascii bbl log');
      expectContains(errors, result.artifacts.log, "Input encoding 'ascii' specified.", 'P704 texencoding ascii log');
      expectContains(errors, result.artifacts.log, "Data encoding 'latin1' specified.", 'P704 bibencoding latin1 log');
      expectNotContains(errors, result.fonts?.raw, 'SimSun', 'P704 ASCII texencoding omits CJK font');
    },
  }),
  spec('P705', {
    check(errors, result, flat) {
      expectContains(errors, flat, '[1a,b, 2]', 'P705 numeric-comp subentry labels');
      expectContains(errors, flat, '[1] (a) Anna Alpha', 'P705 subentry bibliography parent');
      expectContains(errors, flat, '(b) Bob Beta', 'P705 subentry bibliography member');
    },
  }),
  spec('P706', {
    check(errors, result, flat) {
      expectContains(errors, flat, '[1a], [1b], [2]', 'P706 numeric-verb subentry labels');
      expectContains(errors, flat, '[1] (a) Anna Alpha', 'P706 subentry bibliography parent');
      expectContains(errors, flat, '(b) Bob Beta', 'P706 subentry bibliography member');
    },
  }),
  spec('P707', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'First: [1]. Second: [2].', 'P707 sorting=none defernumbers labels');
      expectOrder(errors, flat, '[1] Alan M. Turing', '[2] Donald E. Knuth', 'P707 citation-order bibliography');
      expectContains(errors, flat, '[3] 张三', 'P707 deferred Chinese label');
      expectContains(errors, flat, '[4] 张三 and Ada Lovelace', 'P707 deferred mixed label');
    },
  }),
  spec('P708', {
    check(errors, result, flat) {
      expectContains(errors, flat, '[2, 1, 3, 4]', 'P708 numeric citation order');
      expectContains(errors, flat, '[1] Donald E. Knuth', 'P708 sorted bibliography 1');
      expectContains(errors, flat, '[2] Alan M. Turing', 'P708 sorted bibliography 2');
      expectContains(errors, flat, '[3] 张三', 'P708 sorted bibliography 3');
      expectContains(errors, flat, '[4] 张三 and Ada Lovelace', 'P708 sorted bibliography 4');
    },
  }),
  spec('P709', {
    check(errors, result, flat) {
      expectContains(errors, flat, '[1a, 1b, 2]', 'P709 numeric subentry labels');
      expectContains(errors, flat, '[1] (a) Anna Alpha', 'P709 subentry bibliography parent');
      expectContains(errors, flat, '(b) Bob Beta', 'P709 subentry bibliography member');
    },
  }),
  spec('P710', {
    check(errors, result, flat) {
      expectContains(errors, flat, 'Reader: Reading Book read', 'P710 reading header');
      expectContains(errors, flat, 'Annotations: Read annotation text.', 'P710 reading annotation');
      expectNotContains(errors, flat, 'Read abstract text', 'P710 abstract=false');
      expectContains(errors, flat, '张三: 中文题名 zh', 'P710 Chinese reading header');
      expectContains(errors, flat, '张三 et al.: 中英混排题名 mix', 'P710 mixed reading header');
    },
  }),
  spec('P711', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: ibid.', 'P711 verbose-ibid same page');
      expectContains(errors, unwrapped, 'Again: Knuth, “The Art of Computer Programming”.',
        'P711 verbose-ibid short re-cite');
      expectContains(errors, unwrapped, 'Cross page: Knuth, “The Art of Computer Programming”.',
        'P711 verbose-ibid cross page resets');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P711 footnote full citation');
    },
  }),
  spec('P712', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: ibid.', 'P712 verbose-inote same page');
      expectContains(errors, unwrapped, 'Again: Knuth, “The Art of Computer Programming”.',
        'P712 verbose-inote short re-cite');
      expectContains(errors, unwrapped, 'Cross page: Knuth, “The Art of Computer Programming”.',
        'P712 verbose-inote cross page resets');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P712 footnote full citation');
    },
  }),
  spec('P713', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: Knuth, “The Art of Computer Programming”. Other:',
        'P713 verbose-note same page short pointer');
      expectNotContains(errors, unwrapped, 'Same: ibid.', 'P713 verbose-note no ibid');
      expectContains(errors, unwrapped, 'Cross page: Knuth, “The Art of Computer Programming”.',
        'P713 verbose-note cross page short');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P713 footnote full citation');
    },
  }),
  spec('P714', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: ibid.', 'P714 verbose-trad1 same page');
      expectContains(errors, unwrapped, 'Again: Knuth, op. cit.', 'P714 verbose-trad1 op. cit.');
      expectContains(errors, unwrapped, 'Cross page: ibid.', 'P714 verbose-trad1 cross page ibid');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P714 footnote full citation');
    },
  }),
  spec('P715', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: ibid.', 'P715 verbose-trad2 same page');
      expectContains(errors, unwrapped,
        'Again: Knuth, “The Art of Computer Programming”, op. cit.',
        'P715 verbose-trad2 title plus op. cit.');
      expectContains(errors, unwrapped, 'Cross page: ibid.', 'P715 verbose-trad2 cross page ibid');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P715 footnote full citation');
    },
  }),
  spec('P716', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: Knuth, op. cit.', 'P716 verbose-trad3 same page op. cit.');
      expectContains(errors, unwrapped,
        'Again: Knuth, “The Art of Computer Programming”',
        'P716 verbose-trad3 title on non-consecutive repeat');
      expectContains(errors, unwrapped, 'Cross page: Knuth, op. cit.',
        'P716 verbose-trad3 cross page op. cit.');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P716 footnote full citation');
    },
  }),
  spec('P717', {
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped, 'Same: Knuth, “The Art of Computer Programming”. Other:',
        'P717 verbose same page short');
      expectContains(errors, unwrapped, 'Cross page: Knuth, “The Art of Computer Programming”.',
        'P717 verbose cross page short');
      expectContains(errors, unwrapped, '1 Edsger W. Dijkstra', 'P717 footnote full citation');
    },
  }),
];

function formatCaseSource(item) {
  return texDocument({options: item.options, body: item.body});
}

async function runCase(item, root) {
  const directory = join(root, item.id);
  mkdirSync(directory, {recursive: true});
  for (const file of item.copyFiles ?? []) {
    const source = join(CORPUS, file);
    if (existsSync(source)) cpSync(source, join(directory, file));
    else throw new Error(`Missing Step 6 resource: ${file}`);
  }
  const result = compileBiblatex(toolchain, directory, {
    tex: formatCaseSource(item),
    bib: item.bib === undefined ? BIB : item.bib,
    bibBytes: item.bibBytes ?? null,
  });
  const errors = [...result.errors];
  if (!errors.length) {
    const flat = visible(result);
    if (item.cjk !== false) {
      expectContains(errors, flat, '中文题名', `${item.id} Chinese PDF text`);
      expectContains(errors, flat, '中英混排题名', `${item.id} mixed PDF text`);
      expectContains(errors, result.fonts?.raw, 'SimSun', `${item.id} CJK font glyph list`);
      const lines = flatLines(result.bbox);
      if (!lines.some(line => line.text.includes('中文题名'))) errors.push(`${item.id} bbox missing Chinese title`);
      if (!lines.some(line => line.text.includes('中英混排题名'))) errors.push(`${item.id} bbox missing mixed title`);
    } else {
      expectNotContains(errors, result.fonts?.raw, 'SimSun', `${item.id} no CJK font expected`);
    }
    item.check(errors, result, flat, linesOf(result));
  }
  const source = formatCaseSource(item);
  const scanner = scanTexCitations(source);
  if (!scanner.citations.length && item.id !== 'P710') errors.push('scanner found no citations');
  const configuration = citationConfiguration(`\\usepackage[${item.options}]{biblatex}`);
  if (!configuration?.styleSupported) errors.push('browser configuration style not supported');
  if (configuration?.supported) errors.push('browser configuration claims biblatex format support');
  if (configuration?.formatSupported) errors.push('browser configuration claims biblatex formatSupported');
  if (formatCitation({command: 'parencite', key: 'alpha'},
    {preamble: `\\usepackage[${item.options}]{biblatex}`}) !== null) {
    errors.push('browser formatCitation fabricated biblatex output');
  }
  if (/\bdatamodel=/.test(item.options)) {
    if (!configuration?.optionValues?.datamodel) errors.push('browser configuration dropped datamodel option');
    if (configuration?.datamodelSupported) errors.push('browser claims datamodel support without project resource');
    if (configuration?.executable || configuration?.backend) errors.push('datamodel case claims executable backend');
  }
  const record = {
    id: item.id, status: errors.length ? 'FAIL' : 'PASS', directory,
    options: item.options, errors,
    steps: result.steps.map(step => ({
      tool: step.tool, phase: step.phase, command: step.command,
      exit: step.exit, stdout: step.stdout, stderr: step.stderr,
    })),
    stable: result.stable, xelatexRuns: result.xelatexRuns,
    artifacts: {
      bbl: result.artifacts.bbl,
      blg: result.artifacts.blg,
      aux: result.artifacts.aux,
      log: result.artifacts.log,
    },
    scannedCiteCommands: scanner.citations.length,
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
        backend: configuration?.backend, datamodel: configuration?.datamodel ?? null,
        datamodelSupported: configuration?.datamodelSupported ?? null,
        optionValues: configuration?.optionValues,
      },
      scannerCitations: scanner.citations.length,
    },
  };
  if (probe) console.log(`=== ${item.id} ${record.status} ${errors.join('; ')}\n${record.pdf.text}`);
  else console.log(`${record.status}: ${item.id}${errors.length ? ' - ' + errors.join('; ') : ''}`);
  return {record, errors};
}

function linesOf(result) {
  return flatLines(result.bbox ?? {});
}

const CORPUS_CASES = [
  {
    file: '30-style-numeric.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The numeric style', 'example 30 heading');
      expectContains(errors, flat, '[4a, 7c, 4c, 7b, 5]', 'example 30 subentry citations');
      expectContains(errors, flat, '[5, p. 59]', 'example 30 postnote');
      expectContains(errors, flat, 'Multiple citations', 'example 30 multiple citations');
    },
  },
  {
    file: '31-style-numeric-comp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The numeric-comp style', 'example 31 heading');
      expectContains(errors, flat, '[4a,c, 5, 7b,c]', 'example 31 subentry comp');
      expectContains(errors, flat, '[4a,c, 5, 7a–c]', 'example 31 subentrycomp');
      expectContains(errors, flat, '[4a, 4c, 5,', 'example 31 disabled subentrycomp');
    },
  },
  {
    file: '32-style-numeric-verb.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The numeric-verb style', 'example 32 heading');
      expectContains(errors, flat, '[4a], [7c], [4c], [7b], [5]', 'example 32 subentry verbose cites');
      expectContains(errors, flat, '[6], [9], [1], [3], [7], [8], [2], [4]',
        'example 32 verbose multiple citations');
      expectContains(errors, flat, '6,9,1,3,7,8,2,4', 'example 32 supercite');
    },
  },
  {
    file: '40-style-alphabetic.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The alphabetic style', 'example 40 heading');
      expectContains(errors, flat, '[GMS94, p. 59]', 'example 40 cite postnote');
      expectContains(errors, flat, '[see GMS94, pp. 59–63]', 'example 40 pre/postnote');
      expectContains(errors, flat, 'Goossens, Mittelbach, and Samarin [GMS94]', 'example 40 textcite');
      expectContains(errors, flat, '[GMS94; Aug95; BW96; Cot+99; Ham97; Mas04; Hos+98]',
        'example 40 multiple citations');
      expectContains(errors, flat, '[Alm+98]', 'example 40 bibliography label');
    },
  },
  {
    file: '41-style-alphabetic-verb.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The alphabetic-verb style', 'example 41 heading');
      expectContains(errors, flat, '[Ham97]; [Mas04]; [Aug95]; [Cot+99]; [Hos+98]; [BW96]',
        'example 41 verbose multiple citations');
      expectContains(errors, flat, '[Aug95] Robert L. Augustine', 'example 41 bibliography');
    },
  },
  {
    file: '42-style-alphabetic-template.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, '[WS10; Cic95; GMS94; KpV; KU; CMS03; CTAN06]',
        'example 42 custom alpha template citations');
      expectContains(errors, flat, '[WS10] Jan Wassenberg and Peter Sanders', 'example 42 bibliography');
    },
  },
  {
    file: '50-style-authoryear.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authoryear style', 'example 50 heading');
      expectContains(errors, flat, 'Doe 2000', 'example 50 mergedate example');
      expectContains(errors, flat, '(Goossens, Mittelbach, and Samarin 1994)',
        'example 50 authoryear citation');
      expectContains(errors, flat, 'Goossens, Mittelbach, and Samarin 1994', 'example 50 author-year text');
    },
  },
  {
    file: '51-style-authoryear-ibid.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authoryear-ibid style', 'example 51 heading');
      expectContains(errors, flat, '1 Goossens, Mittelbach, and Samarin 1994.', 'example 51 full note');
      expectContains(errors, flat, '2 Ibid.', 'example 51 ibid');
      expectContains(errors, flat, '4 Ibid., p. 55.', 'example 51 ibid postnote');
    },
  },
  {
    file: '52-style-authoryear-comp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authoryear-comp style', 'example 52 heading');
      expectContains(errors, flat, 'Aristotle 1877, 1929, 1968; Knuth 1986a,b,c',
        'example 52 compact grouped citations');
      expectContains(errors, flat, 'Doe 2000', 'example 52 mergedate example');
    },
  },
  {
    file: '53-style-authoryear-icomp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authoryear-icomp style', 'example 53 heading');
      expectContains(errors, flat, '1 Aristotle 1877, 1929, 1968.', 'example 53 compact note');
      expectContains(errors, flat, '3 Ibid.', 'example 53 ibid');
      expectContains(errors, flat, '4 Knuth 1986a,b,c.', 'example 53 compact grouped note');
    },
  },
  {
    file: '60-style-authortitle.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle style', 'example 60 heading');
      expectContains(errors, flat, '(Aristotle, Rhetoric)', 'example 60 parencite');
      expectContains(errors, flat, '(see Aristotle, Rhetoric, pp. 59–63)', 'example 60 pre/postnote');
      expectContains(errors, flat, '(Rhetoric)', 'example 60 parencite* shorter title');
    },
  },
  {
    file: '61-style-authortitle-ibid.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-ibid style', 'example 61 heading');
      expectContains(errors, flat, '1 Aristotle, Rhetoric.', 'example 61 full note');
      expectContains(errors, flat, '2 Ibid.', 'example 61 ibid');
      expectContains(errors, flat, '4 Ibid., p. 55.', 'example 61 ibid postnote');
    },
  },
  {
    file: '62-style-authortitle-comp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-comp style', 'example 62 heading');
      expectContains(errors, flat, 'Aristotle, Physics, Poetics, Rhetoric; Averroes, Possibility of Conjunction',
        'example 62 compact grouped cite');
    },
  },
  {
    file: '63-style-authortitle-icomp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-icomp style', 'example 63 heading');
      expectContains(errors, flat,
        '1 Aristotle, Physics, Poetics, Rhetoric; Averroes, Possibility of Conjunction.',
        'example 63 compact footnote cite');
      expectContains(errors, flat, '3 Ibid.', 'example 63 ibid');
    },
  },
  {
    file: '64-style-authortitle-terse.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-terse style', 'example 64 heading');
      expectContains(errors, flat, '(Averroes)', 'example 64 unique author omits title');
      expectContains(errors, flat, '(Aristotle, Rhetoric)', 'example 64 repeated author includes title');
    },
  },
  {
    file: '65-style-authortitle-tcomp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-tcomp style', 'example 65 heading');
      expectContains(errors, flat, 'Aristotle, Physics, Poetics, Rhetoric; Averroes',
        'example 65 terse compact citation');
    },
  },
  {
    file: '66-style-authortitle-ticomp.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The authortitle-ticomp style', 'example 66 heading');
      expectContains(errors, flat, 'Cicero, De natura deorum, p. 12', 'example 66 terse note');
      expectContains(errors, flat, 'ibid., p. 12', 'example 66 ibid');
    },
  },
  {
    file: '70-style-verbose.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose style', 'example 70 heading');
      expectContains(errors, flat, '1 Aristotle. De Anima.', 'example 70 first full note');
      expectContains(errors, flat, '3 Aristotle, De Anima.', 'example 70 short note');
      expectContains(errors, flat, '4 Aristotle, Physics.', 'example 70 short note 2');
    },
  },
  {
    file: '71-style-verbose-ibid.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-ibid style', 'example 71 heading');
      expectContains(errors, flat, '3 Aristotle, De Anima.', 'example 71 short note');
      expectContains(errors, flat, '5 Ibid.', 'example 71 ibid');
    },
  },
  {
    file: '72-style-verbose-note.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-note style', 'example 72 heading');
      expectContains(errors, flat, '4 Aristotle, De Anima, see n. 1.', 'example 72 note pointer');
      expectContains(errors, flat, '6 Averroes, see n. 3.', 'example 72 note pointer 2');
    },
  },
  {
    file: '73-style-verbose-inote.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-inote style', 'example 73 heading');
      expectContains(errors, flat, '7 Aristotle, De Anima, see n. 1.', 'example 73 note pointer');
      expectContains(errors, flat, '8 Ibid.', 'example 73 ibid');
    },
  },
  {
    file: '74-style-verbose-trad1.tex',
    adapt(source) {
      // This TeX Live installation has babel-american but not babel-german.
      return source.replace('\\usepackage[german,american]{babel}', '\\usepackage[american]{babel}');
    },
    adaptation: 'Replaced missing babel-german with babel-american in the in-memory acceptance copy; the corpus source is unchanged.',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-trad1 style', 'example 74 heading');
      expectContains(errors, flat, '2 Ibid.', 'example 74 ibid');
      expectContains(errors, flat, '8 Averroes, op. cit.', 'example 74 op. cit.');
      expectContains(errors, flat, '10 Idem, Physics, p. 55.', 'example 74 idem');
    },
  },
  {
    file: '75-style-verbose-trad2.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-trad2 style', 'example 75 heading');
      expectContains(errors, flat, '6 Idem, De Anima, op. cit.', 'example 75 idem op. cit.');
      expectContains(errors, flat, '8 Ibid., p. 25.', 'example 75 ibid page');
    },
  },
  {
    file: '76-style-verbose-trad3.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The verbose-trad3 style', 'example 76 heading');
      expectContains(errors, flat, '5 Aristotle, De Anima.', 'example 76 title based short note');
      expectContains(errors, flat, '6 Aristotle, op. cit.', 'example 76 op. cit.');
      expectContains(errors, flat, '8 Ibid.', 'example 76 ibid');
    },
  },
  {
    file: '80-style-reading.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The reading style', 'example 80 heading');
      expectContains(errors, flat,
        'Laufenberg et al.: Elektrische Einrichtung und Betriebsverfahren laufenberg',
        'example 80 reading header');
      expectContains(errors, flat, 'Annotations:', 'example 80 annotations');
      expectContains(errors, flat, 'Abstract:', 'example 80 abstract');
      expectContains(errors, flat, 'File:', 'example 80 file');
    },
  },
  {
    file: '81-style-draft.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The draft style', 'example 81 heading');
      expectContains(errors, flat, 'bertram; companion; gillies; aristotle:anima',
        'example 81 draft citations');
      expectContains(errors, flat, 'baez/article; hammond; reese; spiegelberg',
        'example 81 draft autocite');
      expectContains(errors, flat, 'References aristotle:anima', 'example 81 bibliography key sorted');
    },
  },
  {
    file: '82-style-debug.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'The debug style', 'example 82 heading');
      expectContains(errors, flat, '[cite key=companion]', 'example 82 debug cite');
      expectContains(errors, flat, '[parencite post=30 key=companion]', 'example 82 debug parencite');
      expectContains(errors, flat, '[footcite pre=see key=companion]', 'example 82 debug footcite');
      expectContains(errors, flat, '[cite pre=see post=30 key=companion]', 'example 82 debug pre/post');
      expectContains(errors, flat, '[multi pre=see [cite post=30 key=companion]]',
        'example 82 debug plural parenthesized citation');
      expectContains(errors, flat, '[author] Michel Goossens', 'example 82 debug author');
      expectContains(errors, flat, '[inits] M\\bibinitperiod G\\bibinitperiod', 'example 82 debug initials');
    },
  },
  {
    file: '91-sorting-schemes.tex',
    check(errors, result, flat) {
      const unwrapped = unwrap(result.text);
      expectContains(errors, unwrapped,
        'Goossens, Mittelbach, and Samarin 1994; Cicero 1995; Angenendt 2002; Wassenberg and Sanders 2010',
        'example 91 sorted citation');
      expectContains(errors, unwrapped, 'References Angenendt, Arnold (2002)', 'example 91 sorted bibliography');
      expectOrder(errors, unwrapped, 'References Angenendt, Arnold', 'Cicero, Marcus Tullius',
        'example 91 bibliography 1');
      expectOrder(errors, unwrapped, 'Cicero, Marcus Tullius', 'Goossens, Michel',
        'example 91 bibliography 2');
      expectOrder(errors, unwrapped, 'Goossens, Michel', 'Wassenberg, Jan',
        'example 91 bibliography 3');
    },
  },
  {
    file: '93-nameparts.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'Толстой (1877)', 'example 93 Russian namepart');
      expectContains(errors, flat, 'Kebede Daniel Demeke (1983)', 'example 93 Ethiopian nameparts');
      expectContains(errors, flat, 'Zhang Xuecheng 章學成 (2017)', 'example 93 CJK nameparts');
      expectContains(errors, result.fonts?.raw, 'FandolSong', 'example 93 Chinese glyph font');
    },
  },
  {
    file: '94-labelprefix.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'This is a publication by Aristotle: [R1]', 'example 94 assigned labelprefix R');
      expectContains(errors, flat, '[Q1]', 'example 94 category labelprefix Q');
      expectContains(errors, flat, '[S4]', 'example 94 keyword labelprefix S');
      expectContains(errors, flat, 'More Other publications [1]', 'example 94 resetnumbers');
      expectContains(errors, flat, '[T1]', 'example 94 refsection labelprefix T');
      expectContains(errors, flat, 'Aristotle Publications', 'example 94 refcontext bibliography title');
    },
  },
  {
    file: '95-customlists.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'References', 'example 95 bibliography');
      expectContains(errors, flat, 'CoAuthors', 'example 95 custom biblist');
      expectContains(errors, flat, 'CoAuthors James Jones Bill Likely Bill Smiley Philippa Smyth Jake Wrath',
        'example 95 coauthor list entries');
      expectContains(errors, flat, 'Smyth, Philippa, Arthur Smith, and James Jones (2014)',
        'example 95 custom author list in bibliography');
      const coauthors = flat.slice(flat.indexOf('CoAuthors'));
      expectNotContains(errors, coauthors, 'Arthur Smith', 'example 95 coauthors exclude self');
    },
  },
  {
    file: '96-dates.tex',
    check(errors, result, flat) {
      expectContains(errors, flat, 'Author1 (7/11/100 BCE–3/13/44 BCE)', 'example 96 BCE range');
      expectContains(errors, flat, 'Author2 (ca. 1723?)', 'example 96 circa uncertain');
      expectContains(errors, flat, 'Author3 (ca. 1934–ca. 1936)', 'example 96 circa range');
      expectContains(errors, flat, 'Author4 (4/25/2004 2:34 PM –4/25/2004 2:37 PM )',
        'example 96 times');
      expectContains(errors, flat, 'Author5 (Spr. 1723)', 'example 96 season');
      expectContains(errors, flat, 'Author6 (n.d.)', 'example 96 no date');
      expectContains(errors, flat, 'Author7 (1900–1999)', 'example 96 range');
      expectContains(errors, flat, 'Author8 (1 CE)', 'example 96 CE');
      expectContains(errors, flat, 'Author9 (1066)', 'example 96 year');
      expectContains(errors, flat, 'Author10 (1034–)', 'example 96 open range');
      expectContains(errors, flat, '478 BCE', 'example 96 bibliography BCE');
      expectContains(errors, flat, '477 CE–566 CE', 'example 96 bibliography CE range');
      expectContains(errors, flat, 'ca. 1934–ca. 1936', 'example 96 bibliography circa range');
    },
  },
];

async function runCorpusCase(item, root) {
  const source = readSafe(join(CORPUS, item.file));
  const directory = join(root, 'corpus-' + item.file.replace(/\.tex$/, ''));
  mkdirSync(directory, {recursive: true});
  const errors = [];
  if (!source) {
    errors.push('corpus source missing: ' + item.file);
    return {record: {file: item.file, status: 'FAIL', errors}, errors};
  }
  for (const extension of ['.dbx', '.bib']) {
    const name = item.file.replace(/\.tex$/, extension);
    if (existsSync(join(CORPUS, name))) cpSync(join(CORPUS, name), join(directory, name));
  }
  const adapted = Boolean(item.adapt);
  const tex = adapted ? item.adapt(source) : source;
  const result = compileBiblatex(toolchain, directory, {
    tex, bib: EXAMPLES_BIB_CONTENT, bibName: 'biblatex-examples.bib', maxPostRuns: 5,
  });
  errors.push(...result.errors);
  if (!errors.length) {
    item.check(errors, result, visible(result));
    if (!flatLines(result.bbox ?? {}).length) errors.push('corpus bbox missing lines');
  }
  const scanned = scanTexCitations(tex);
  if (!scanned.citations.length) errors.push('corpus scanner found no citations');
  const record = {
    file: item.file,
    status: errors.length ? 'FAIL' : 'PASS',
    directory,
    adapted,
    ...(adapted ? {adaptation: item.adaptation} : {}),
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

async function runDatamodelFailureSubcases(root) {
  const items = [
    {
      id: 'P698-missing-datamodel',
      options: 'style=authoryear,datamodel=93-nameparts,backend=biber, autolang=hyphen',
      file: '93-nameparts.dbx',
    },
    {
      id: 'P699-missing-datamodel',
      options: 'style=authoryear,datamodel=95-customlists,backend=biber',
      file: '95-customlists.dbx',
    },
  ];
  const records = [];
  for (const item of items) {
    const directory = join(root, item.id);
    mkdirSync(directory, {recursive: true});
    const result = compileBiblatex(toolchain, directory, {
      tex: texDocument({
        options: item.options,
        body: '\\parencite{alpha}\n\\printbibliography',
      }),
      bib: BIB,
    });
    const errors = [];
    const first = result.steps[0];
    const log = String(result.artifacts.log ?? '');
    const bcf = String(result.artifacts.bcf ?? '');
    const missingLogged = log.includes(`file '${item.file}' not found`);
    const customModelPresent = item.file === '93-nameparts.dbx'
      ? bcf.includes('nameparts">prefix,family,suffix,given,patronymic,papponymic,cjk')
      : bcf.includes('<bcf:entrytype>coauthor</bcf:entrytype>');
    if (!missingLogged) errors.push(`${item.id} missing ${item.file} was not reported by biblatex`);
    if (customModelPresent) errors.push(`${item.id} unexpectedly loaded ${item.file} content`);
    if (!errors.length && !result.artifacts.bbl)
      errors.push(`${item.id} expected upstream fallback output to document the rejected fallback`);
    const configuration = citationConfiguration(`\\usepackage[${item.options}]{biblatex}`);
    if (configuration?.datamodelSupported !== false)
      errors.push(`${item.id} browser model claimed datamodel support without project file`);
    if (configuration?.executable || configuration?.backend)
      errors.push(`${item.id} browser model claimed executable backend without project file`);
    const record = {
      id: item.id,
      status: errors.length ? 'FAIL' : 'PASS',
      directory,
      options: item.options,
      missingFile: item.file,
      errors,
      missingLogged,
      customModelPresent,
      upstreamFallbackAccepted: false,
      xelatexInitialExit: first?.exit ?? null,
      xelatexRuns: result.xelatexRuns,
      stable: result.stable,
      producedBbl: Boolean(result.artifacts.bbl),
      steps: result.steps.map(step => ({
        tool: step.tool, phase: step.phase, command: step.command,
        exit: step.exit, stdout: step.stdout, stderr: step.stderr,
      })),
      logTail: log.slice(-3000),
      bcfHasCustomModel: customModelPresent,
    };
    console.log(`${record.status}: ${item.id}` + (errors.length ? ' - ' + errors.join('; ') : ''));
    records.push(record);
  }
  return records;
}

async function runRawBoundaries() {
  const errors = [];
  const options = 'style=verbose-trad2,backend=biber,tracking=unknown';
  const source = [
    '\\documentclass{ctexart}',
    `\\usepackage[${options}]{biblatex}`,
    '\\addbibresource{refs.bib}',
    '\\begin{document}',
    'Text \\parencite{alpha} and \\mycite{beta} and \\trackcite{gamma}.',
    '\\begin{bibsample}',
    '\\cite{alpha}',
    '\\end{bibsample}',
    '\\end{document}',
    '',
  ].join('\n');
  const config = citationConfiguration(`\\usepackage[${options}]{biblatex}`);
  if (config?.supported !== false || config?.formatSupported !== false)
    errors.push('unknown tracking option configuration claims support');
  if (config?.optionValues?.tracking !== 'unknown')
    errors.push('unknown tracking option value was dropped');
  if (config?.styleSupported !== true || config?.styleMode !== 'authoryear')
    errors.push('verbose-trad2 style not recognized alongside unknown tracking option');
  if (formatCitation({command: 'parencite', key: 'alpha'},
    {preamble: `\\usepackage[${options}]{biblatex}`}) !== null)
    errors.push('unknown tracking option produced browser citation');
  const parsed = parseDocument(source);
  const sourcePreserved = Boolean(parsed?.start?.includes(`\\usepackage[${options}]{biblatex}`) &&
    parsed?.blocks?.join('\n').includes('\\mycite{beta}') &&
    parsed?.blocks?.join('\n').includes('\\begin{bibsample}'));
  if (!sourcePreserved) errors.push('unknown tracking option/custom macro/bibsample source not preserved');
  const blocks = importBlocks(source, {engine: 'xelatex'});
  const blocksRoundtrip = blocks.map(block => serialize(block)).join('');
  if (blocksRoundtrip !== source) errors.push('unknown tracking option/custom macro source roundtrip mismatch');
  const bibsample = '\\begin{bibsample}\n\\cite{alpha}\n\\end{bibsample}';
  for (const raw of ['\\mycite{alpha}', '\\trackcite{beta}', '\\seenote{gamma}',
    '\\mycites(see)[p.~2]{alpha}', bibsample]) {
    const rawBlocks = importBlocks(raw, {engine: 'xelatex'});
    if (!(rawBlocks.length === 1 && rawBlocks[0].type === 'raw'))
      errors.push('unknown tracking macro/environment not kept raw: ' + raw);
    if (rawBlocks.map(block => serialize(block)).join('') !== raw)
      errors.push('unknown tracking macro/environment roundtrip mismatch: ' + raw);
  }
  const malformedCites = '\\cites(see)[p.~1{alpha}';
  const malformedBlocks = importBlocks(malformedCites, {engine: 'xelatex'});
  if (!(malformedBlocks.length === 1 && malformedBlocks[0].type === 'raw'))
    errors.push('malformed \\cites not kept raw');
  if (malformedBlocks.map(block => serialize(block)).join('') !== malformedCites)
    errors.push('malformed \\cites roundtrip mismatch');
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
  const preamble = '\\usepackage[style=verbose-trad2,backend=biber]{biblatex}';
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
    'First \\cites(see)()[30]{alpha}. Second \\parencite{beta}.\n' +
    '\\end{document}\n';
  const fullParsed = parseDocument(fullSource);
  if (!fullParsed?.start?.includes('style=verbose-trad2,backend=biber')) {
    errors.push('step 6 document preamble roundtrip mismatch');
  }
  const source = 'First \\cites(see)()[30]{alpha}. Second \\parencite{beta}.';
  const imported = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  const roundtrip = imported.map(block => serialize(block)).join('');
  if (roundtrip.trim() !== source) errors.push('step 6 document initial roundtrip mismatch');
  const doc = spec.nodeFromJSON({type: 'doc', content: imported});
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const text = () => serialize(state.doc.toJSON());
  const before = text();
  const cites = [];
  state.doc.descendants((node, pos) => { if (node.type.name === 'cite') cites.push(pos); });
  if (cites.length < 2) errors.push('step 6 citations not imported');
  let edited = before;
  let undoRestored = false;
  let redoMatched = false;
  if (cites.length) {
    const node = state.doc.nodeAt(cites[0]);
    state = state.apply(state.tr.setNodeMarkup(cites[0], undefined,
      {...node.attrs, key: 'gamma'}).setMeta('addToHistory', true));
    edited = text();
    if (!edited.includes('First \\cites(see)()[30]{gamma}.')) errors.push('step 6 plural cite edit missing');
    if (!edited.includes('Second \\parencite{beta}.')) errors.push('step 6 edit touched sibling citation');
    let tr = null;
    if (!undo(state, next => { tr = next; })) errors.push('step 6 undo unavailable');
    else {
      state = state.apply(tr);
      undoRestored = text() === before;
      if (text() !== before) errors.push('step 6 undo did not restore source');
    }
    tr = null;
    if (!redo(state, next => { tr = next; })) errors.push('step 6 redo unavailable');
    else {
      state = state.apply(tr);
      redoMatched = text() === edited;
      if (text() !== edited) errors.push('step 6 redo mismatch');
    }
  }
  const report = {
    status: errors.length ? 'FAIL' : 'PASS',
    sourceRoundtrip: roundtrip.trim() === source,
    preambleRoundtrip: Boolean(fullParsed?.start?.includes('style=verbose-trad2,backend=biber')),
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
\usepackage[backend=biber,style=numeric]{biblatex}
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
  const work = makeWorkDirectory('lineae-3a-step6-');
  console.log(`Work directory: ${work}`);
  const report = {
    step: 6,
    tools: Object.fromEntries(Object.entries(toolchain.commands).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions().versions,
    locale: {
      intl: Intl.DateTimeFormat().resolvedOptions().locale,
      lang: process.env.LANG ?? null,
      lcAll: process.env.LC_ALL ?? null,
    },
    cases: [],
    corpusExamples: [],
    datamodelFailureSubcases: [],
    rawBoundaries: null,
    history: null,
    articleRegression: null,
    failures: 0,
  };
  if (!probe) {
    for (const item of CASES.filter(item => selected('cases', item.id))) {
      const {record, errors} = await runCase(item, work);
      report.cases.push(record);
      if (errors.length) report.failures += 1;
    }
    for (const item of CORPUS_CASES.filter(item =>
      selected('corpus', item.file.replace(/\.tex$/, '')))) {
      const {record, errors} = await runCorpusCase(item, work);
      report.corpusExamples.push(record);
      if (errors.length) report.failures += 1;
    }
    if (selected('subcases', null)) {
      report.datamodelFailureSubcases = await runDatamodelFailureSubcases(work);
      for (const record of report.datamodelFailureSubcases) if (record.status !== 'PASS') report.failures += 1;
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
