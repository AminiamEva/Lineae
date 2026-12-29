const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createXeReferenceServer, openEngineReference } = require('./xe-reference-page.cjs');

const server = createXeReferenceServer();
const running = ['top Running', 'bottom Footer 2'];
const plain = ['bottom 1'];
const stamped = ['top Stamped', 'bottom Mark 1'];
const custom = ['top Custom', 'bottom Customfoot 1'];
const cases = [
  ['article', 'fancy', '\\maketitle', plain, running],
  ['article', 'headings', '\\maketitle', plain, ['top 2']],
  ['article', 'empty', '\\thispagestyle{plain}', plain, []],
  ['article', 'headings', '\\thispagestyle{plain}', plain, ['top 2']],
  ['article', 'empty', '\\thispagestyle{stamped}', stamped, []],
  ['article', 'fancy', '\\maketitle\n\\thispagestyle{empty}', [], running],
  ['article', 'fancy', '\\maketitle\n\\thispagestyle{stamped}', stamped, running],
  ['report', 'fancy', '\\chapter{First}', plain, running],
  ['book', 'fancy', '\\chapter{First}', plain, running],
  ['report', 'fancy', '\\chapter{First}', custom, running],
  ['article', 'fancy', '\\thispagestyle{plain}', custom, running],
  ['article', 'fancy', '\\maketitle', custom, running],
  ['article', 'plain', '\\thispagestyle{fancy}', ['top Running', 'bottom Footer 1'], ['bottom 2']],
  ['article', 'empty', '\\thispagestyle{headings}', ['top 1'], []],
  ['article', 'fancy', '\\thispagestyle{empty}\n\\thispagestyle{plain}', plain, running],
  ['article', 'fancy', '\\thispagestyle{empty}\n\\thispagestyle{stamped}', stamped, running],
  ['article', 'fancy', '\\thispagestyle{empty}\n\\maketitle', plain, running],
  ['article', 'fancy', '\\thispagestyle{stamped}\n\\maketitle', plain, running],
];

async function check(page, engine, failures) {
  await openEngineReference(page, 'http://127.0.0.1:' + server.address().port, engine);
  for (const [index, [cls, style, command, first, second]] of cases.entries()) {
    const customPlain = first === custom
      ? '\\fancypagestyle{plain}{\\fancyhf{}\\fancyhead[C]{Custom}\\fancyfoot[L]{Customfoot \\thepage}}' : '';
    const source = ['\\documentclass{' + cls + '}', '\\usepackage{fancyhdr}', '\\pagestyle{' + style + '}',
      '\\fancyhf{}\\fancyhead[L]{Running}\\fancyfoot[R]{Footer \\thepage}',
      '\\renewcommand{\\headrulewidth}{0pt}',
      '\\fancypagestyle{stamped}{\\fancyhf{}\\fancyhead[C]{Stamped}\\fancyfoot[L]{Mark \\thepage}' +
        '\\renewcommand{\\headrulewidth}{3pt}\\renewcommand{\\footrulewidth}{2pt}}',
      customPlain, '\\title{A Title}\\author{An Author}\\date{}', '\\begin{document}', command,
      'Page A.', '\\newpage', 'Page B' + index + '.', '\\end{document}'].join('\n');
    await page.locator('#file').setInputFiles({ name: 'style.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(token => document.querySelector('.ProseMirror').textContent.includes(token) &&
      document.querySelectorAll('.document-sheet').length === 2, 'Page B' + index + '.');
    const sheets = await page.locator('.document-sheet').evaluateAll(async nodes => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      return nodes.map(sheet => {
        const rect = sheet.getBoundingClientRect();
        const fields = [...sheet.querySelectorAll('.document-page-number,.document-page-header,.document-page-footer')]
          .filter(el => el.getBoundingClientRect().width && getComputedStyle(el).visibility !== 'hidden');
        return {
          text: fields.map(el => (el.getBoundingClientRect().top < rect.top + rect.height / 2 ? 'top ' : 'bottom ') + el.textContent),
          rules: fields.map(el => parseFloat(getComputedStyle(el, el.matches('.document-page-header') ? '::after' : '::before').borderTopWidth)),
        };
      });
    });
    const actual = sheets.map(sheet => sheet.text);
    if (JSON.stringify(actual) !== JSON.stringify([first, second]))
      failures.push({ engine, cls, style, command, expected: [first, second], actual });
    if (first === stamped && (sheets[0].rules.length !== 2 || sheets[0].rules[0] < 3 || sheets[0].rules[1] < 2 || sheets[1].rules.some(width => width > 0)))
      failures.push({ engine, command, rules: sheets.map(sheet => sheet.rules) });
  }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const failures = [];
    for (const engine of ['xelatex', 'lualatex']) await check(await browser.newPage(), engine, failures);
    assert.deepEqual(failures, []);
    console.log('PASS title, chapter, named and local page styles in both profiles');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
