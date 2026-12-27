const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {readFile} = require('node:fs/promises');
const {createServer} = require('node:net');
const {chromium} = require('playwright');
const {chooseEngine} = require('./workspace-ui-helpers.cjs');

async function verify() {
  const portProbe = createServer().listen(0, '127.0.0.1');
  await once(portProbe, 'listening');
  const port = portProbe.address().port;
  await new Promise(done => portProbe.close(done));
  const server = spawn(process.execPath, ['scripts/serve.mjs', 'apps/web', String(port)]);
  let browser;
  try {
    const [startup] = await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(([code]) => { throw new Error('Editor server exited with ' + code); }),
    ]);
    const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(startup.toString())?.[0];
    assert.ok(origin, startup.toString());
    const served = await fetch(origin + '/editor.mjs');
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), await readFile('apps/web/editor.mjs'));
    browser = await chromium.launch();
    const page = await browser.newPage({locale: 'en-US'});
    page.on('pageerror', error => console.error(error));
    await page.goto(origin);
    await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')?.editor));
    await chooseEngine(page, 'xelatex');
    const view = page.locator('.ProseMirror').first();
    const snapshot = () => view.evaluate(node => node.editor.getJSON());
    const editorCommand = name => view.evaluate((node, command) => node.editor.commands[command](), name);
    const sourceMode = page.locator('[data-source-mode=source]');
    const bodyMode = page.locator('[data-source-mode=body]');
    const code = page.locator('.tex-code .cm-content');
    const load = async (source, name, needle) => {
      await page.locator('#file').setInputFiles({name, mimeType: 'text/plain', buffer: Buffer.from(source)});
      await page.waitForFunction(text => document.querySelector('.ProseMirror')?.editor.state.doc
        .textContent.includes(text), needle);
      await chooseEngine(page, 'xelatex');
      await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex');
    };
    const sourceCheck = async expected => {
      await sourceMode.click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), expected);
      await bodyMode.click();
    };
    const verifyDocument = async (source, name, formulas, editable=[]) => {
      await load(source, name, 'English');
      const state = await snapshot();
      assert.deepEqual(state.content[0].content.filter(node => node.type === 'rawInline')
        .map(node => node.attrs.source), formulas.map(formula => '$' + formula + '$'), name);
      assert.deepEqual(state.content[0].content.filter(node => node.type === 'math')
        .map(node => node.attrs.latex), [...editable,'y'], name);
      assert.deepEqual(await page.locator('.ProseMirror math-field').evaluateAll(fields=>fields.flatMap(f=>f.errors)),[],name);
      const field = page.locator('.ProseMirror math-field').last();
      await field.click();
      await field.evaluate(node => { node.position = node.lastOffset; });
      await page.keyboard.type('z');
      await page.waitForFunction(() => [...document.querySelectorAll('.ProseMirror math-field')].at(-1)?.value === 'yz');
      await page.waitForTimeout(300);
      await page.locator('.ProseMirror').getByText('English', {exact: false}).first().click();
      await page.waitForFunction(() => JSON.stringify(document.querySelector('.ProseMirror').editor.getJSON())
        .includes('"latex":"yz"'), null, {timeout: 5000});
      const edited = await snapshot();
      assert.equal(await editorCommand('undo'), true);
      assert.deepEqual(await snapshot(), state);
      assert.equal(await editorCommand('redo'), true);
      assert.deepEqual(await snapshot(), edited);
      await editorCommand('undo');
      await sourceCheck(source);
    };

    await verifyDocument('% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{stmaryrd,mathabx,MnSymbol,yhmath,cmll,esint,latexsym,wasysym}\n' +
      '\\begin{document}\nEnglish ' +
      '$\\llbracket x\\rrbracket$ $\\bigast$ $\\medsquare$ $\\widering{x}$ $\\oc$ ' +
      '$\\oiint$ $\\mho$ $\\phone$ and $y$.\n\\end{document}\n', 'symbols-a.tex',
    ['\\llbracket x\\rrbracket', '\\bigast', '\\medsquare', '\\widering{x}', '\\oc',
      '\\oiint', '\\mho', '\\phone']);

    await verifyDocument('% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{amsmath,amssymb,braket,colonequals,mleftright,extarrows,cancel,mathdots,tensor,scalerel,' +
      'nicefrac,units,faktor,steinmetz,skull}\n\\begin{document}\nEnglish ' +
      '$\\braket{x|y}$ $\\colonequals$ $\\mleft(x\\mright)$ $\\xlongequal{a}$ $\\cancel{x}$ ' +
      '$\\iddots$ $\\tensor{T}{^a_b}$ $\\scaleobj{2}{x}$ $\\nicefrac{1}{2}$ $\\unit{1}{m}$ ' +
      '$\\faktor{a}{b}$ $\\phase{30}$ $\\skull$ and $y$.\n\\end{document}\n', 'symbols-b.tex', ['\\unit{1}{m}'],
    ['\\braket{x|y}', '\\colonequals', '\\mleft(x\\mright)', '\\xlongequal{a}', '\\cancel{x}',
      '\\iddots', '\\tensor{T}{^a_b}', '\\scaleobj{2}{x}', '\\nicefrac{1}{2}',
      '\\faktor{a}{b}', '\\phase{30}', '\\skull']);

    await verifyDocument('% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage[new]{old-arrows}\n\\begin{document}\nEnglish $\\to$ $\\varto$ and $y$.\n' +
      '\\end{document}\n', 'symbols-c.tex', [], ['\\to', '\\varto']);

    await verifyDocument('% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{amsmath,gensymb,eurosym,hieroglf,dingbat}\n' +
      '\\usepackage[misc,weather]{ifsym}\n\\usepackage{phaistos}\n' +
      '\\begin{document}\nEnglish $\\text{\\degree}$ $\\text{\\euro}$ $\\text{\\HA}$ ' +
      '$\\text{\\eye}$ $\\text{\\Telephone}$ $\\text{\\PHpedestrian}$ and $y$.\n\\end{document}\n',
    'symbols-d.tex', ['\\text{\\degree}', '\\text{\\euro}', '\\text{\\HA}', '\\text{\\eye}',
      '\\text{\\Telephone}', '\\text{\\PHpedestrian}']);

    await verifyDocument('% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{physics,siunitx}\\usepackage[version=4]{mhchem}' +
      '\\usepackage{hpstatement,rsphrase}\n\\begin{document}\nEnglish ' +
      '$\\qty(1)$ $\\pdv{f}{x}$ $\\SI{1}{m}$ $\\ce{H2O}$ $\\hpstatement{H200}$ ' +
      '$\\rsphrase{R1}$ and $y$.\n\\end{document}\n', 'science-14-18.tex',
    ['\\qty(1)', '\\pdv{f}{x}', '\\SI{1}{m}', '\\ce{H2O}', '\\hpstatement{H200}', '\\rsphrase{R1}']);

    const environments = '% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{mathenv,autobreak}\n\\begin{document}\nEnglish\n' +
      '\\begin{spliteqn}\na = b \\\\\nc = d\n\\end{spliteqn}\n\n' +
      '\\begin{autobreak}\nx = y\n\\end{autobreak}\n\\end{document}\n';
    await load(environments, 'symbols-env.tex', 'English');
    const envState = await snapshot();
    const rawEnvironments = envState.content.filter(node => node.type === 'raw').map(node => node.attrs.source);
    assert.equal(rawEnvironments.length, 2, JSON.stringify(envState));
    assert.match(rawEnvironments[0], /spliteqn/);
    assert.match(rawEnvironments[1], /autobreak/);
    await sourceCheck(environments);

    await chooseEngine(page, 'lualatex');
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'lualatex');
  } finally {
    await browser?.close();
    server.kill();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
