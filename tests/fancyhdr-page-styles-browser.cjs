const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createXeReferenceServer, openEngineReference } = require('./xe-reference-page.cjs');
const server = createXeReferenceServer();
const tex = String.raw;

// The array order is header L/C/R followed by footer L/C/R. Empty slots are
// retained so a single assignment to the wrong slot is visible to the test.
const cases = [
  [tex`\fancyhead[L]{Real}\fancypagestyle{stamp}{\fancyhf{}\fancyhead[L]{Only}}\thispagestyle{stamp}`,
    'Only|||||','Real|||||'],
  [tex`\fancyhead[L]{Real}\pagestyle{empty}\thispagestyle{fancy}`, 'Real|||||','|||||'],
  [tex`\fancyhead[L]{\leftmark}\fancyhead[R]{\rightmark}`, '|||||','Last||Last|||','','forward'],
  [tex`\fancyhead[L]{Hello}\fancyhf[RF]{World}`, 'Hello|||||World'],
  [tex`\fancyfoot[O]{Odd}\fancyhead[E]{Even}`, '|||Odd|Odd|Odd', 'Even|Even|Even|||'],
  [tex`\fancyhead[LR]{Both}`, 'Both||Both|||'],
  [tex`\fancyhead[R]{Base}\fancyfoot[L]{Bottom}\fancypagestyle{stamp}{\fancyhead[L]{Stamp}}`,
    'Stamp||Base|Bottom||', '||Base|Bottom||', tex`\thispagestyle{stamp}`],
  [tex`\fancypagestyle{stamp}{\fancyhf{}\fancyhead[C]{Stamp}}\pagestyle{stamp}`, '|Stamp||||'],
  [tex`\fancypagestyle{fancy}{\fancyhf{}\fancyhead[C]{Act}}\pagestyle{fancy}`, '|Act||||'],
  [tex`\fancyfoot[L]{Footer}`, '|||Footer|1|', '|||Footer|2|', '', 'defaults'],
  [tex`\fancyhead[RO]{Odd}\fancyhead[RE]{Even}\fancyfoot[C]{\thepage}`,
    '||Odd||1|', '||Odd||2|', '', 'oneside'],
  [tex`\fancyhead[L]{Hello%
    World\%}`, 'HelloWorld%|||||'],
  [tex`\fancypagestyle{stamp}{\fancyhead[L]{Hello}% }
    \fancyfoot[L]{World}}`, 'Hello|||World||', '|||||', tex`\thispagestyle{stamp}`],
  [tex`\fancypagestyle{stamp}{\fancyhead[C]{True}}
    \newcommand{\unused}{\fancypagestyle{stamp}{\fancyhead[L]{Fake}}}
    % \fancypagestyle{stamp}{\fancyhead[L]{Fake}}`, '|True||||', '|||||', tex`\thispagestyle{stamp}`],
  [tex`\fancyhead[L]{Real}% \thispagestyle{empty}`, 'Real|||||'],
  [tex`\fancyhead[L]{Real}% \pagestyle{empty}`, 'Real|||||'],
  [tex`\fancyhead[L]{\leftmark}\fancyhead[R]{\rightmark}`, 'Alpha||Beta|||', undefined, tex`\markboth{Alpha}{Beta}`],
  [tex`\fancyfoot[CO]{Odd \thepage}\fancyfoot[CE]{Even \thepage}`,
    '||||Odd i|', '||||Even ii|', tex`\frontmatter`, 'book'],
];

async function check(page, engine) {
  await openEngineReference(page, 'http://127.0.0.1:' + server.address().port, engine);
  for (const [index, [setup, first, second = first, body = '', mode]] of cases.entries()) {
    const marker = 'Probe' + index + '.';
    const source = [
      '\\documentclass[' + (mode === 'oneside' ? 'oneside' : 'twoside') + ']{' + (mode === 'book' ? 'book' : 'article') + '}',
      '\\usepackage{fancyhdr}', '\\pagestyle{fancy}', mode === 'defaults' ? '' : '\\fancyhf{}',
      setup, '\\begin{document}', body, marker, '\\newpage', mode === 'forward' ? '\\section{Last}' : '', 'Second.', '\\end{document}',
    ].join('\n');
    await page.locator('#file').setInputFiles({ name: 'style.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(token => document.querySelector('.ProseMirror').textContent.includes(token) &&
      document.querySelectorAll('.document-sheet').length === 2, marker);
    const result = await page.locator('.document-sheet').evaluateAll(async sheets => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      return sheets.map(sheet => ['header','footer'].flatMap(region => ['left','center','right'].map(slot => {
        const el = sheet.querySelector('.document-page-' + region + '-' + slot);
        return el?.getBoundingClientRect().width && getComputedStyle(el).visibility !== 'hidden' ? el.textContent : '';
      })).join('|'));
    });
    assert.deepEqual(result, [first,second], engine + ' ' + setup);
  }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    for (const engine of ['xelatex', 'lualatex']) {
      const page = await browser.newPage({viewport:{width:1440,height:3000}});
      await check(page, engine);
      await page.close();
    }
    console.log('PASS fancyhdr page styles, selectors, numbering and marks');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
