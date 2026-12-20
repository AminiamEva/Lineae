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
    const fontResults = await page.evaluate(async () => {
      const directory = '/assets/fonts/xe-alphabets/';
      const families = await (await fetch(directory + 'metrics.json')).json();
      const canvas = document.createElement('canvas').getContext('2d');
      return Promise.all(Object.entries(families).map(async ([file, {name, glyphs}]) => {
        const face = await new FontFace(name, 'url(' + directory + file + '.otf)').load();
        document.fonts.add(face);
        canvas.font = '128px "' + name + '"';
        const maximumError = Math.max(...Object.entries(glyphs).map(([character, [, , , width]]) =>
          Math.abs(canvas.measureText(character).width - 128 * width)));
        document.fonts.delete(face);
        return {file, status: face.status, maximumError};
      }));
    });
    assert.equal(fontResults.length, 9);
    for (const face of fontResults) {
      assert.equal(face.status, 'loaded', face.file);
      assert.ok(face.maximumError < 0.02, JSON.stringify(face));
    }
    await chooseEngine(page, 'xelatex');

    const preamble = '\\documentclass{article}\n\\usepackage{mathrsfs,dutchcal}\n\\begin{document}\n';
    const source = preamble + 'English 中文 $x+1$. $\\mathscr{a}$ and $\\unknownScientific{B}$.\n\n' +
      'Script $\\mathscr{A}$ and bold $\\mathbcal{A}$.\n\n' +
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
    assert.deepEqual(rawFormulas.map(node => node.attrs.source), ['$\\mathscr{a}$', '$\\unknownScientific{B}$']);
    assert.match(initial.content.find(node => node.type === 'raw').attrs.source, /% leave this source intact/);
    const alphabet = page.locator('.ProseMirror math-field').nth(1);
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field')[1]?.shadowRoot
      ?.querySelector('[style*="Lineae Script Ten"]'));
    const alphabetAdvance = await alphabet.evaluate(node => {
      const glyph = node.shadowRoot.querySelector('[style*="Lineae Script Ten"]');
      const style = getComputedStyle(glyph);
      return (glyph.getBoundingClientRect().width + parseFloat(style.marginRight)) / parseFloat(style.fontSize);
    });
    assert.ok(Math.abs(alphabetAdvance - 1.031778) < 0.004, alphabetAdvance);
    const boldAlphabet = page.locator('.ProseMirror math-field').nth(2);
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field')[2]?.shadowRoot
      ?.querySelector('[style*="Lineae Script Round Bold"]'));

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

    await alphabet.click();
    await alphabet.evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
    });
    await page.keyboard.type('B');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      return editor?.state.doc.child(1).content.content.some(node => node.attrs.latex === '\\mathscr{B}');
    }, null, {timeout: 6000}).catch(async error => {
      throw new Error('Alphabet after typing: ' + await alphabet.evaluate(node => node.value), {cause: error});
    });
    assert.equal((await snapshot()).content[1].content.find(node => node.type === 'math').attrs.latex, '\\mathscr{B}');
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.equal((await snapshot()).content[1].content.find(node => node.type === 'math').attrs.latex, '\\mathscr{B}');
    await editorCommand('undo');

    await alphabet.click();
    await alphabet.evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
    });
    await page.keyboard.insertText('AB');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      return editor?.state.doc.child(1).content.content.some(node => node.attrs.latex === '\\mathscr{AB}');
    });
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field')[1]?.shadowRoot
      ?.querySelectorAll('[style*="Lineae Script Ten"]').length === 2);
    const runGeometry = await alphabet.evaluate(node => [...node.shadowRoot.querySelectorAll('[style*="Lineae Script Ten"]')]
      .map(glyph => {
        const style = getComputedStyle(glyph);
        return {letter:glyph.textContent, width:glyph.getBoundingClientRect().width,
          margin:parseFloat(style.marginRight), size:parseFloat(style.fontSize), tracking:style.letterSpacing};
      }));
    const runAdvance = runGeometry.reduce((sum, glyph) => sum + (glyph.width + glyph.margin) / glyph.size, 0);
    assert.ok(Math.abs(runAdvance - 1.980225) < 0.005, JSON.stringify(runGeometry));
    await editorCommand('undo');
    assert.deepEqual(await snapshot(), initial);

    await boldAlphabet.click();
    await boldAlphabet.evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
    });
    await page.keyboard.type('B');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      return editor?.state.doc.child(1).content.content.some(node => node.attrs.latex === '\\mathbcal{B}');
    });
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.ok((await snapshot()).content[1].content.some(node => node.attrs?.latex === '\\mathbcal{B}'));
    await editorCommand('undo');

    await page.locator('[data-source-mode=source]').click();
    const code = page.locator('.tex-code .cm-content');
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);

    await page.locator('[data-source-mode=body]').click();
    const boondox = '\\documentclass{article}\n\\usepackage[cal=boondoxo, scr=boondox]{mathalfa}\n' +
      '\\begin{document}\nRegular $\\mathcal{A}$, bold $\\mathbfcal{A}$, script $\\mathbfscr{A}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'boondox.tex', mimeType: 'text/plain', buffer: Buffer.from(boondox)});
    await page.waitForFunction(() => {
      const expected = ['Lineae Script Calligraphic Oblique Reduced Regular',
        'Lineae Script Calligraphic Oblique Reduced Bold', 'Lineae Script Calligraphic Bold'];
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return expected.every((family, index) => fields[index]?.shadowRoot?.querySelector('[style*="' + family + '"]'));
    });
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), boondox);
    await page.locator('[data-source-mode=body]').click();
    await chooseEngine(page, 'lualatex');
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'lualatex' &&
      [...document.querySelectorAll('.ProseMirror math-field')].every(field =>
        !field.shadowRoot?.querySelector('[style*="Lineae Script"]')));

    const fallback = await browser.newPage({locale: 'en-US'});
    await fallback.route('**/assets/fonts/xe-alphabets/*.otf', route => route.abort());
    await fallback.goto(origin);
    await fallback.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')?.editor));
    await chooseEngine(fallback, 'xelatex');
    await fallback.locator('#file').setInputFiles({name: 'unavailable.tex', mimeType: 'text/plain',
      buffer: Buffer.from(preamble + 'Script $\\mathscr{A}$.\n\\end{document}\n')});
    await fallback.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      return editor?.state.doc.child(0).content.content.some(node =>
        node.type.name === 'rawInline' && node.attrs.source === '$\\mathscr{A}$');
    });
    console.log('XeLaTeX 3F source round trip and article history passed.');
  } finally {
    await browser?.close();
    server.kill();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
