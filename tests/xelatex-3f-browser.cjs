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
    await page.goto(origin);
    await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')?.editor));
    await chooseEngine(page, 'xelatex');

    const preamble = '\\documentclass{article}\n\\usepackage{mathrsfs}\n\\begin{document}\n';
    const source = preamble + 'English 中文 $x+1$. $\\mathscr{A}$ and $\\unknownScientific{B}$.\n\n' +
      '\\begin{tapesequence}\n% leave this source intact\nOpaque.\n\\end{tapesequence}\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: '3f.tex', mimeType: 'text/plain', buffer: Buffer.from(source)});
    await page.locator('.ProseMirror').getByText('English 中文', {exact: false}).first().waitFor();
    await chooseEngine(page, 'xelatex');
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex');
    const field = page.locator('.ProseMirror math-field').first();
    await field.waitFor();
    assert.equal(await field.evaluate(node => node.value.replace(/\s/g, '')), 'x+1');
    const view = page.locator('.ProseMirror').first();
    const snapshot = () => view.evaluate(node => node.editor.getJSON());
    const initial = await snapshot();
    assert.equal(initial.content[0].content[0].text, 'English 中文 ');
    const rawFormulas = initial.content[0].content.filter(node => node.type === 'rawInline');
    assert.deepEqual(rawFormulas.map(node => node.attrs.source), ['$\\mathscr{A}$', '$\\unknownScientific{B}$']);
    assert.match(initial.content.find(node => node.type === 'raw').attrs.source, /% leave this source intact/);

    const editorCommand = name => view.evaluate((node, command) => node.editor.commands[command](), name);
    await view.evaluate(node => node.editor.chain().setTextSelection(8).insertContent(' mixed').run());
    const edited = await snapshot();
    assert.match(edited.content[0].content[0].text, /English mixed 中文/);
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), edited);
    await editorCommand('undo');

    await field.click();
    await field.evaluate(node => { node.position = node.lastOffset; });
    await page.keyboard.type('2');
    await page.waitForFunction(() => document.querySelector('.ProseMirror math-field')?.value.replace(/\s/g, '') === 'x+12');
    const editedMath = await snapshot();
    assert.equal(editedMath.content[0].content.find(node => node.type === 'math').attrs.latex.replace(/\s/g, ''), 'x+12');
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedMath);
    await editorCommand('undo');

    await page.locator('[data-source-mode=source]').click();
    const code = page.locator('.tex-code .cm-content');
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);
    console.log('XeLaTeX 3F source round trip and article history passed.');
  } finally {
    await browser?.close();
    server.kill();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
