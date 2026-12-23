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
    assert.equal(fontResults.length, 49);
    for (const face of fontResults) {
      assert.equal(face.status, 'loaded', face.file);
      assert.ok(face.maximumError < 0.02, JSON.stringify(face));
    }
    await chooseEngine(page, 'xelatex');

    const preamble = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{mathrsfs,dutchcal}\n\\begin{document}\n';
    const source = preamble + 'English 中文 $x+1$. $\\mathscr{a}$ and $\\unknownScientific{B}$.\n\n' +
      'Script $\\mathscr{A}$ and bold $\\mathbcal{A}$.\n\n' +
      'Sizes $\\scriptstyle\\mathscr{A}$ and $\\scriptscriptstyle\\mathscr{A}$.\n\n' +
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
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields[3]?.shadowRoot?.querySelector('[style*="Lineae Script Seven"]') &&
        fields[4]?.shadowRoot?.querySelector('[style*="Lineae Script Five"]');
    });
    const sizeAdvances = await page.evaluate(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return [[1, 'Ten'], [3, 'Seven'], [4, 'Five']].map(([index, name]) => {
        const glyph = fields[index].shadowRoot.querySelector('[style*="Lineae Script ' + name + '"]');
        return glyph.getBoundingClientRect().width + parseFloat(getComputedStyle(glyph).marginRight);
      });
    });
    for (const [index, width] of [[1, 7.90302], [2, 6.47838]]) {
      assert.ok(Math.abs(sizeAdvances[index] / sizeAdvances[0] - width / 10.31778) < 0.004,
        JSON.stringify(sizeAdvances));
    }

    const editorCommand = name => view.evaluate((node, command) => node.editor.commands[command](), name);
    await view.evaluate(node => {
      node.editor.commands.setTextSelection(8);
      node.editor.view.focus();
    });
    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', {text: 'wen', selectionStart: 3, selectionEnd: 3});
    await page.waitForFunction(() => document.querySelector('.ProseMirror p')?.textContent.includes('Englishwen 中文'));
    await ime.send('Input.insertText', {text: '文'});
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .firstChild?.text === 'English文 中文 ');
    const composed = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), composed);
    assert.equal(await editorCommand('undo'), true);
    await ime.detach();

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

    const scriptAlphabet = page.locator('.ProseMirror math-field').nth(3);
    await scriptAlphabet.click();
    await scriptAlphabet.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'A');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
    });
    await page.keyboard.type('B');
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(2)
      .content.content.some(node => node.attrs.latex === '\\scriptstyle\\mathscr{B}'), null, {timeout: 5000})
      .catch(async error => {
        throw new Error('Script alphabet after typing: ' + await scriptAlphabet.evaluate(node => node.value), {cause: error});
      });
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initial);
    assert.equal(await editorCommand('redo'), true);
    assert.ok((await snapshot()).content[2].content.some(node => node.attrs?.latex === '\\scriptstyle\\mathscr{B}'));
    assert.equal(await editorCommand('undo'), true);

    await page.locator('[data-source-mode=source]').click();
    const code = page.locator('.tex-code .cm-content');
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);

    await page.locator('[data-source-mode=body]').click();
    const scripts = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{mathrsfs}\n\\begin{document}\n' +
      'Superscript $x^{\\mathscr{A}}$, subscript $x_{\\mathscr{A}}$.\n\n' +
      'Nested $x_{y_{\\mathscr{A}}}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'scripts.tex', mimeType: 'text/plain', buffer: Buffer.from(scripts)});
    const scriptFields = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields.length === 3 && fields[2].shadowRoot?.querySelector('[style*="Lineae Script Five"]');
    });
    const scriptWidths = await scriptFields.evaluateAll(async fields => {
      await Promise.all(['Lineae Math Italic 7', 'Lineae Math Italic 10']
        .map(name => document.fonts.load('italic 10pt "' + name + '"', 'xy')));
      return fields.map(field => {
        const box = field.shadowRoot.querySelector('.ML__base');
        return 10 * box.getBoundingClientRect().width / parseFloat(getComputedStyle(box).fontSize);
      });
    });
    for (const [index, expected] of [14.11829, 14.11829, 17.24924].entries())
      assert.ok(Math.abs(scriptWidths[index] - expected) < .03, JSON.stringify(scriptWidths));
    const originalScripts = await snapshot();
    const nestedScript = scriptFields.nth(2);
    await nestedScript.click();
    await nestedScript.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'A');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'B']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(1)
      .content.content.some(node => node.attrs.latex === 'x_{y_{\\mathscr{B}}}'), null, {timeout: 5000});
    const editedScripts = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalScripts);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedScripts);
    assert.equal(await editorCommand('undo'), true);
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), scripts);
    await page.locator('[data-source-mode=body]').click();

    for (const [size, options, reference] of [[11, 'a4paper,11pt,twoside', 11.29797], [12, '12pt,a4paper,10pt,11pt', 12.38135]]) {
      const larger = scripts.slice(0, scripts.indexOf('\\begin{document}')).replace('{article}', '[' + options + ']{article}') +
        '\\begin{document}\nCalligraphic $\\mathscr{A}$.\n\n' +
        'Scripts $\\scriptstyle\\mathscr{A}$ and $\\scriptscriptstyle\\mathscr{A}$.\n\\end{document}\n';
      await page.locator('#file').setInputFiles({name: 'alphabet-' + size + '.tex', mimeType: 'text/plain', buffer: Buffer.from(larger)});
      await page.waitForFunction(({size, options}) => document.querySelector('.ProseMirror')?.editor.state.doc.attrs.layoutPreamble
        .includes('[' + options + ']') && document.querySelector('.document-page')?.dataset.classSize === String(size) &&
        document.querySelectorAll('.ProseMirror math-field')[2]?.shadowRoot
        ?.querySelector('[style*="Lineae Script Five"]'), {size, options});
      const widths = await page.locator('.ProseMirror math-field').evaluateAll(fields => fields.map(field => {
        const glyph = field.shadowRoot.querySelector('[style*="Lineae Script"]');
        return (glyph.getBoundingClientRect().width + parseFloat(getComputedStyle(glyph).marginRight)) * 72.27 / 96;
      }));
      for (const [index, expected] of [reference, 8.25424, 7.77408].entries())
        assert.ok(Math.abs(widths[index] - expected) < .03, JSON.stringify({size, widths, expected}));
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), larger);
      await page.locator('[data-source-mode=body]').click();
    }

    for (const [size, reference] of [[11, 32.51009], [12, 35.39426]]) {
      const larger = '% !TEX program = xelatex\n\\documentclass[' + size + 'pt]{article}\n\\usepackage{bm}\n\\begin{document}\n' +
        'Bold $\\bm{A+\\alpha}$.\n\nScripts $\\scriptstyle\\bm{A+\\alpha}$ and $\\scriptscriptstyle\\bm{A+\\alpha}$.\n\\end{document}\n';
      await page.locator('#file').setInputFiles({name: 'bold-' + size + '.tex', mimeType: 'text/plain', buffer: Buffer.from(larger)});
      await page.waitForFunction(size => document.querySelector('.ProseMirror')?.editor.state.doc.attrs.layoutPreamble
        .includes('[' + size + 'pt]') && document.querySelector('.document-page')?.dataset.classSize === String(size) &&
        document.querySelectorAll('.ProseMirror math-field')[2]?.shadowRoot
        ?.querySelector('[style*="Lineae Bold Math Italic Six"]'), size);
      const widths = await page.locator('.ProseMirror math-field').evaluateAll(fields => fields.map(field =>
        field.shadowRoot.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96));
      for (const [index, expected] of [reference, 21.49924, 18.29439].entries())
        assert.ok(Math.abs(widths[index] - expected) < .04, JSON.stringify({size, widths, expected}));
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), larger);
      await page.locator('[data-source-mode=body]').click();
    }

    const boondox = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage[cal=boondoxo, scr=boondox]{mathalfa}\n' +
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
    const chancery = '% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage[cal=zapfc, calscaled=1.15, scr=boondox]{mathalpha}\n\\begin{document}\n' +
      'Calligraphic $\\mathcal{A}$, script $\\mathscr{A}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'chancery.tex', mimeType: 'text/plain', buffer: Buffer.from(chancery)});
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields[0]?.shadowRoot?.querySelector('[style*="Lineae Chancery Calligraphic Scaled"]') &&
        fields[1]?.shadowRoot?.querySelector('[style*="Lineae Script Calligraphic Regular"]');
    });
    const widths = await page.locator('.ProseMirror math-field').evaluateAll(fields => fields.map(field => {
      const glyph = field.shadowRoot.querySelector('[style*="Lineae"]');
      const style = getComputedStyle(glyph);
      return 10 * (glyph.getBoundingClientRect().width + parseFloat(style.marginRight)) / parseFloat(style.fontSize);
    }));
    assert.ok(Math.abs(widths[0] - 8.72844) < .03, JSON.stringify(widths));
    assert.ok(Math.abs(widths[1] - 8.98999) < .03, JSON.stringify(widths));
    const originalChancery = await snapshot();
    const cal = page.locator('.ProseMirror math-field').first();
    await cal.click();
    await cal.evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
      node.executeCommand(['insert', 'B']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\mathcal{B}'));
    const editedChancery = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalChancery);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedChancery);
    assert.equal(await editorCommand('undo'), true);
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), chancery);
    await page.locator('[data-source-mode=body]').click();
    await chooseEngine(page, 'lualatex');
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'lualatex' &&
      [...document.querySelectorAll('.ProseMirror math-field')].every(field =>
        !field.shadowRoot?.querySelector('[style*="Lineae Script"]')));

    const bm = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Latin $\\bm{A}$, Greek $\\boldsymbol{\\alpha}$.\n\n' +
      'Digit $\\bm{2}$, upper Greek $\\bm{\\Gamma}$, equals $\\bm{=}$, product $\\bm{\\times}$, minus $\\bm{-}$.\n\n' +
      'Relation $x\\bm{=}y$, binary $x\\bm{\\times}y$.\n\n' +
      'Operator $\\bm{\\sum_{i+1}}$.\n\n' +
      'Heavy $\\hm{A}$ and $\\heavysymbol{\\alpha}$.\n\n' +
      'Mixed $\\bm{A+\\alpha}$, context $x\\bm{A+\\alpha}y$.\n\n' +
      'Small $\\scriptstyle\\bm{A+\\alpha}$.\n\n' +
      'Pairs $\\bm{dY}$, $\\bm{dj}$, $\\bm{df}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-symbols.tex', mimeType: 'text/plain', buffer: Buffer.from(bm)});
    await page.waitForFunction(() => {
      const fields = [...document.querySelectorAll('.ProseMirror math-field')];
      return document.querySelector('.document-page')?.dataset.engine === 'xelatex' && fields.length === 17 &&
        fields.every(field => field.shadowRoot?.querySelector('[style*="Lineae Bold Math"]'));
    }, null, {timeout: 8000}).catch(async error => {
      const values = await page.locator('.ProseMirror math-field').evaluateAll(fields => fields.map(field =>
        [field.value, Boolean(field.shadowRoot?.querySelector('[style*="Lineae Bold Math"]'))]));
      throw new Error('Bold formula rendering: ' + JSON.stringify(values), {cause:error});
    });
    const boldFields = page.locator('.ProseMirror math-field');
    const boldAdvances = await boldFields.evaluateAll(fields => fields.map(field => {
      const glyph = field.shadowRoot.querySelector('[style*="Lineae Bold Math"]');
      const style = getComputedStyle(glyph);
      return {symbol: glyph.textContent, family: style.fontFamily.replace(/"/g, ''),
        width: (glyph.getBoundingClientRect().width +
        parseFloat(style.marginRight)) / parseFloat(style.fontSize)};
    }));
    assert.deepEqual(boldAdvances.map(row => row.symbol),
      ['A', 'α', '2', 'Γ', '=', '×', '−', '=', '×', 'A', 'α', 'A', 'A', 'A', 'd', 'd', 'd']);
    assert.deepEqual(boldAdvances.map(row => row.family), [
      ...Array(2).fill('Lineae Bold Math Italic Ten'), ...Array(3).fill('Lineae Bold Math Roman Ten'),
      ...Array(2).fill('Lineae Bold Math Symbols Ten'),
      'Lineae Bold Math Roman Ten', 'Lineae Bold Math Symbols Ten',
      ...Array(2).fill('Lineae Bold Math Italic Ten'),
      'Lineae Bold Math Italic Ten', 'Lineae Bold Math Italic Ten', 'Lineae Bold Math Italic Seven',
      ...Array(3).fill('Lineae Bold Math Italic Ten'),
    ]);
    assert.ok(Math.abs(boldAdvances[0].width - 0.869440) < 0.004);
    assert.ok(Math.abs(boldAdvances[1].width - 0.760645) < 0.004);
    const missingBoldGlyphs = await page.evaluate(async () => {
      const original = document.querySelector('.ProseMirror math-field');
      const faces = await (await fetch('/assets/fonts/xe-alphabets/metrics.json')).json();
      const probe = original.cloneNode(false);
      probe.style.position = 'absolute';
      original.closest('.document-page').append(probe);
      try {
        const missing = [];
        for (const file of ['cmmib10', 'cmbx10', 'cmbsy10']) {
          const face = faces[file];
          probe._setOptions({registers: {
            ...original._getOption('registers'), lineaeXeAlphabet: {...face, variant: 'normal'},
          }});
          for (const [name, expected] of Object.entries(face.commands)) {
            probe.setValue('\\mathnormal{\\' + name + '}', {silenceNotifications: true});
            probe.flushPendingLayout();
            const glyph = probe.shadowRoot.querySelector('[style*="Lineae Bold Math"]');
            if (glyph?.textContent !== expected) missing.push({name, expected, actual:glyph?.textContent,
              atoms:probe._mathfield.model.atoms.map(atom => [atom.command, atom.value, atom.type, atom.style?.variant])});
          }
        }
        return missing;
      } finally {
        probe.remove();
      }
    });
    assert.deepEqual(missingBoldGlyphs, []);
    const originalBold = await snapshot();
    assert.ok(originalBold.content[3].content.some(node => node.type === 'rawInline' && node.attrs.source === '$\\bm{\\sum_{i+1}}$'));
    const latin = boldFields.nth(0);
    const greek = boldFields.nth(1);
    for (const [boldField, insertion, expected, paragraph] of [
      [latin, 'B', '\\bm{B}', 0], [greek, '\\beta', '\\boldsymbol{\\beta}', 0], [latin, '2', '\\bm{2}', 0],
      [boldFields.nth(9), 'B', '\\hm{B}', 4], [boldFields.nth(10), '\\beta', '\\heavysymbol{\\beta}', 4],
    ]) {
      await boldField.click();
      await boldField.evaluate((node, value) => {
        node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
        node.executeCommand(['insert', value]);
      }, insertion);
      await page.waitForFunction(([wanted, index]) => document.querySelector('.ProseMirror').editor.state.doc.child(index)
        .content.content.some(node => node.attrs.latex?.replace(/\s/g, '') === wanted), [expected, paragraph], {timeout: 5000});
      const changedBold = await snapshot();
      assert.equal(await editorCommand('undo'), true);
      assert.deepEqual(await snapshot(), originalBold);
      assert.equal(await editorCommand('redo'), true);
      assert.deepEqual(await snapshot(), changedBold);
      assert.equal(await editorCommand('undo'), true);
    }
    await latin.click();
    await latin.evaluate(node => { node.position = node.lastOffset; });
    await page.keyboard.insertText('=');
    await page.waitForFunction(() => document.querySelector('#status')?.textContent?.includes('Make this formula change'));
    assert.deepEqual(await snapshot(), originalBold);
    for (const [index, space] of [[7, 5 / 18], [8, 4 / 18]]) {
      const gaps = await boldFields.nth(index).evaluate(node => {
        const [left, middle, right] = [...node.shadowRoot.querySelectorAll('.ML__mathit')]
          .filter(glyph => !glyph.childElementCount);
        const glyph = middle.getBoundingClientRect();
        const em = parseFloat(getComputedStyle(middle).fontSize);
        return [(glyph.left - left.getBoundingClientRect().right) / em, (right.getBoundingClientRect().left - glyph.right) / em];
      });
      for (const gap of gaps) assert.ok(Math.abs(gap - space) < .003, JSON.stringify(gaps));
    }
    const relation = boldFields.nth(7);
    await relation.click();
    await relation.evaluate(node => { node.position = node.lastOffset; });
    await page.keyboard.type('z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(2)
      .content.content.some(node => node.attrs.latex === 'x\\bm{=}yz'), null, {timeout: 5000});
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalBold);
    await relation.click();
    await relation.evaluate(node => {
      const model = node._mathfield.model;
      const index = model.atoms.findIndex(atom => atom.value === '=');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', '<']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(2)
      .content.content.some(node => node.attrs.latex === 'x\\bm{<}y'), null, {timeout: 5000})
      .catch(async error => {
        throw new Error('Bold relation after typing: ' + await relation.evaluate(node => node.value), {cause: error});
      });
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalBold);
    assert.equal(await editorCommand('redo'), true);
    assert.ok((await snapshot()).content[2].content.some(node => node.attrs?.latex === 'x\\bm{<}y'));
    await editorCommand('undo');
    const mixedWidths = await boldFields.evaluateAll(async fields => {
      await document.fonts.load('italic 10pt "Lineae Math Italic 10"', 'xy');
      return fields.slice(11).map(field => {
        const box = field.shadowRoot.querySelector('.ML__base');
        return 10 * box.getBoundingClientRect().width / parseFloat(getComputedStyle(box).fontSize);
      });
    });
    for (const [index, expected] of [29.68958, 40.66644, 19.89676, 16.0374, 10.14978, 10.96527].entries())
      assert.ok(Math.abs(mixedWidths[index] - expected) < .04, JSON.stringify(mixedWidths));
    const mixedBold = boldFields.nth(11);
    await mixedBold.click();
    const mixedEditInput = await mixedBold.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'A');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'B']);
      return node.value;
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(5)
      .content.content.some(node => node.attrs.latex?.replace(/\s/g, '') === '\\bm{B+\\alpha}'), null, {timeout: 5000})
      .catch(error => {throw new Error('Mixed bold input: ' + mixedEditInput, {cause:error});});
    const editedMixedBold = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalBold);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedMixedBold);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), bm);

    await page.locator('[data-source-mode=body]').click();
    const overprint = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Sum $\\bm{\\sum}$.\n\n\\[\\bm{\\sum}\\]\n\n' +
      'Script $\\scriptstyle\\bm{\\sum}$, smaller $\\scriptscriptstyle\\bm{\\sum}$.\n\n' +
      'Integrals $\\bm{\\int}$ and $\\bm{\\oint}$.\n\n' +
      'Limits $\\bm{\\sum}_{i}^{n}$ and $\\bm{\\sum}\\limits_{i}^{n}$.\n\n' +
      '\\[\\bm{\\sum}_{i}^{n}\\]\n\n\\[\\bm{\\sum}\\nolimits_{i}^{n}\\]\n\n' +
      'Bold limits $\\bm{\\sum_{i}^{n}}$ and $\\bm{\\int_{2}^{n}}$.\n\n\\[\\bm{\\sum_{i}^{n}}\\]\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-operator.tex', mimeType: 'text/plain', buffer: Buffer.from(overprint)});
    const operators = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const expected = ['Text', 'Display', 'Script', 'Small Script', 'Text', 'Text', 'Text', 'Text', 'Display', 'Display',
        'Text', 'Text', 'Display'];
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields.length === expected.length && expected.every((style, index) => fields[index].shadowRoot
        ?.querySelector('[style*="Lineae Overprinted Operators ' + style + '"]'));
    }, null, {timeout: 8000});
    const operatorWidths = await operators.evaluateAll(fields => fields.map(field => {
      const glyph = field.shadowRoot.querySelector('[style*="Lineae Overprinted Operators"]');
      const root = field.shadowRoot.querySelector('.ML__base');
      return 10 * glyph.getBoundingClientRect().width / parseFloat(getComputedStyle(root).fontSize);
    }));
    for (const [index, expected] of [10.99998, 14.88887, 10.86665, 10.77779, 7.11107, 7.11107].entries())
      assert.ok(Math.abs(operatorWidths[index] - expected) < .03, JSON.stringify(operatorWidths));
    const originalOperator = await snapshot();
    const limitWidths = await operators.evaluateAll(async fields => {
      await document.fonts.load('italic 10pt "Lineae Math Italic 7"', 'in');
      return fields.slice(6).map(field => {
        const root = field.shadowRoot.querySelector('.ML__base');
        return 10 * root.getBoundingClientRect().width / parseFloat(getComputedStyle(root).fontSize);
      });
    });
    for (const [index, expected] of [16.44331, 10.99998, 14.88887, 20.3322, 17.26018, 13.37126, 14.88887].entries())
      assert.ok(Math.abs(limitWidths[index] - expected) < .04, JSON.stringify(limitWidths));
    const innerFaces = await operators.nth(11).evaluate(field =>
      Array.from(field.shadowRoot.querySelectorAll('[style*="Lineae Bold Math"]'), glyph => getComputedStyle(glyph).fontFamily));
    assert.ok(innerFaces.some(face => face.includes('Lineae Bold Math Italic Seven')));
    assert.ok(innerFaces.some(face => face.includes('Lineae Bold Math Roman Seven')));
    await operators.first().click();
    await operators.first().evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
      node.executeCommand(['insert', '\\prod']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\bm{\\prod}'), null, {timeout: 5000});
    const editedOperator = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalOperator);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedOperator);
    await editorCommand('undo');
    const limits = operators.nth(6);
    await limits.click();
    await limits.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'i');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'j']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(4)
      .content.content.some(node => node.attrs.latex === '\\bm{\\sum}_{j}^{n}'), null, {timeout: 5000});
    const editedLimits = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalOperator);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedLimits);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), overprint);

    await page.locator('[data-source-mode=body]').click();
    const aliases = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n' +
      '\\DeclareBoldMathCommand[bold]{\\Balpha}{\\alpha}\n\\bmdefine\\Bplus{+}\n\\begin{document}\n' +
      'Alias $\\Balpha$, operator $x\\Bplus y$, ordinary $x+1$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-aliases.tex', mimeType: 'text/plain', buffer: Buffer.from(aliases)});
    const aliasFields = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields.length === 3 &&
        fields[0].shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Ten"]')?.textContent === 'α' &&
        fields[1].shadowRoot?.querySelector('[style*="Lineae Bold Math Roman Ten"]')?.textContent === '+';
    }, null, {timeout: 8000});
    const aliasState = await snapshot();
    assert.deepEqual(await aliasFields.evaluateAll(fields => fields.map(field => field.readOnly)), [true, true, false]);
    await aliasFields.first().evaluate(node => node.executeCommand(['insert', 'B']));
    assert.deepEqual(await snapshot(), aliasState);
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), aliases);

    await page.locator('[data-source-mode=body]').click();
    const singleToken = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Greek $\\bm\\alpha$, relation $x\\bm=y$.\n\n' +
      'Classes $x\\bm{\\sqcap}y$, $x\\bm{\\neg}y$, $x\\bm{\\Re}y$.\n\n' +
      'Literal $x\\bm{:}y$, $\\bm{[}$, $\\bm{\\smallint}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-single-token.tex', mimeType: 'text/plain', buffer: Buffer.from(singleToken)});
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields.length === 8 &&
        fields[0].shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Ten"]')?.textContent === 'α' &&
        fields[1].shadowRoot?.querySelector('[style*="Lineae Bold Math Roman Ten"]')?.textContent === '=' &&
        fields[4].shadowRoot?.querySelector('[style*="Lineae Bold Math Symbols Ten"]')?.textContent === 'ℜ' &&
        fields[5].shadowRoot?.querySelector('[style*="Lineae Bold Math Roman Ten"]')?.textContent === ':' &&
        fields[6].shadowRoot?.querySelector('[style*="Lineae Bold Math Roman Ten"]')?.textContent === '[' &&
        fields[7].shadowRoot?.querySelector('[style*="Lineae Bold Math Symbols Ten"]')?.textContent === '∫';
    }, null, {timeout: 8000});
    const classWidths = await page.locator('.ProseMirror math-field').evaluateAll(async fields => {
      await document.fonts.load('italic 10pt "Lineae Math Italic 10"', 'xy');
      return fields.slice(2).map(field => {
        const box = field.shadowRoot.querySelector('.ML__base');
        return 10 * box.getBoundingClientRect().width / parseFloat(getComputedStyle(box).fontSize);
      });
    });
    for (const [index, expected] of [23.08783, 18.64350, 19.28238].entries())
      assert.ok(Math.abs(classWidths[index] - expected) < .04, JSON.stringify(classWidths));
    const singleTokenState = await snapshot();
    await page.locator('.ProseMirror math-field').first().click();
    await page.locator('.ProseMirror math-field').first().evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
      node.executeCommand(['insert', 'B']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\bm B'), null, {timeout: 5000});
    const editedToken = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), singleTokenState);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedToken);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), singleToken);

    await page.locator('[data-source-mode=body]').click();
    const otherRelations = ['ne', 'hookleftarrow', 'models', 'bowtie', 'longrightarrow', 'longleftrightarrow',
      'Longrightarrow', 'Longleftarrow', 'Longleftrightarrow'];
    const relations = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Relations $x\\bm{\\mapsto}y$, $x\\bm{\\neq}y$, $x\\boldsymbol{\\cong}y$, $x\\bm{\\hookrightarrow}y$.\n\n' +
      'Styles $\\scriptscriptstyle\\bm{\\longleftarrow}$, $\\scriptstyle\\bm{\\notin}$, $x\\bm{\\longmapsto}y$.\n\n' +
      otherRelations.map(command => '$\\bm{\\' + command + '}$').join(', ') + '.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-relations.tex', mimeType: 'text/plain', buffer: Buffer.from(relations)});
    const relationFields = page.locator('.ProseMirror math-field');
    await page.waitForFunction(count => {
      const fields = [...document.querySelectorAll('.ProseMirror math-field')];
      return fields.length === count && fields.every(field => field.shadowRoot?.querySelector('[style*="Lineae Bold Relations"]'));
    }, 7 + otherRelations.length, {timeout: 8000});
    const paintedRelations = await relationFields.evaluateAll(async fields => {
      await document.fonts.load('italic 10pt "Lineae Math Italic 10"', 'xy');
      return fields.map(field => {
        const root = field.shadowRoot;
        return [root.querySelector('[style*="Lineae Bold Relations"]').textContent,
          root.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96];
      });
    });
    const relationWidths = [28.03223, 25.47668, 25.47668, 29.31, 12.23595, 6.07779, 35.05997];
    for (const [index, [glyph, width]] of paintedRelations.entries()) {
      assert.equal(glyph, [...'↦≠≅↪⟵∉⟼≠↩⊨⋈⟶⟷⟹⟸⟺'][index]);
      if (index < relationWidths.length)
        assert.ok(Math.abs(width - relationWidths[index]) < .04, JSON.stringify(paintedRelations));
    }
    const originalRelation = await snapshot();
    const mapstoField = relationFields.first();
    await mapstoField.click();
    await mapstoField.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.command === '\\mapsto');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', '\\neq']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === 'x\\bm{\\neq}y'), null, {timeout: 5000});
    const editedRelation = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalRelation);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedRelation);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), relations);

    await page.locator('[data-source-mode=body]').click();
    const boldScripts = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Subscript $\\bm{x_i}$ and $\\bm{x}_i$.\n\nSuperscript $\\bm{x^i}$ and $\\bm{x}^i$.\n\n' +
      'Both $\\bm{x_i^j}$, $\\bm{x}_i^j$, $\\bm{\\alpha_2^i}$ and $\\bm{v_0^2}$.\n\n' +
      'Italic correction $\\bm{v_2}$, $\\bm{v}_2$, and $\\bm{v^2}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-scripts.tex', mimeType: 'text/plain', buffer: Buffer.from(boldScripts)});
    const scriptedFields = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const fields = [...document.querySelectorAll('.ProseMirror math-field')];
      return fields.length === 11 && fields.every(field => field.shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Ten"]')) &&
        fields[0].shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Seven"]');
    }, null, {timeout: 8000});
    const paintedScripts = await scriptedFields.evaluateAll(async fields => {
      await document.fonts.load('italic 7pt "Lineae Math Italic 7"', 'ij');
      return fields.map(field => {
        const root = field.shadowRoot;
        return [root.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96,
          root.querySelectorAll('[style*="Lineae Bold Math Italic Seven"],[style*="Lineae Bold Math Roman Seven"]').length];
      });
    });
    const letterScriptWidths = [10.36436, 9.91956, 10.36436, 9.91956, 11.17639, 10.80383,
      12.637, 11.06755, 10.69717, 10.15276, 11.06755];
    for (const [index, [width, boldCount]] of paintedScripts.entries()) {
      assert.equal(boldCount, [1, 0, 1, 0, 2, 0, 2, 2, 1, 0, 1][index], JSON.stringify(paintedScripts));
      assert.ok(Math.abs(width - letterScriptWidths[index]) < .04, JSON.stringify(paintedScripts));
    }
    const scriptOrigins = await scriptedFields.nth(7).evaluate(field => {
      const root = field.shadowRoot;
      const measure = glyph => {
        const marker = document.createElement('span');
        marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        glyph.append(marker);
        const position = [glyph.getBoundingClientRect().left, marker.getBoundingClientRect().top];
        marker.remove();
        return position;
      };
      const base = measure(root.querySelector('[style*="Lineae Bold Math Italic Ten"]'));
      return Object.fromEntries([...root.querySelectorAll('[style*="Lineae Bold Math Roman Seven"]')]
        .map(glyph => [glyph.textContent, measure(glyph).map((position, i) => (position - base[i]) * 72.27 / 96)]));
    });
    for (const [glyph, expected] of Object.entries({0: [5.66662, 2.478], 2: [6.037, -3.62892]})) {
      assert.ok(scriptOrigins[glyph].every((position, i) => Math.abs(position - expected[i]) < .04),
        JSON.stringify(scriptOrigins));
    }
    const originalLetterScripts = await snapshot();
    const innerScript = scriptedFields.first();
    await innerScript.click();
    await innerScript.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'i');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'j']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => /^\\bm\{x_(?:j|\{j\})\}$/.test(node.attrs.latex)), null, {timeout: 5000});
    const editedLetterScripts = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalLetterScripts);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedLetterScripts);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), boldScripts);

    await page.locator('[data-source-mode=body]').click();
    const otherAccents = ['acute', 'grave', 'ddot', 'breve', 'check', 'dot', 'mathring'];
    const accentSource = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Accents $\\bm{\\hat{x}}$, $\\bm{\\vec{v}}$, $\\bm{\\bar{\\alpha}}$, $\\bm{\\tilde{A}}$.\n\n' +
      'Styles $\\scriptstyle\\bm{\\hat x}$ and $\\scriptscriptstyle\\bm{\\hat{x}}$. $\\bm{\\widehat{\\frac{a}{b}}}$.\n\n' +
      otherAccents.map(name => '$\\bm{\\' + name + '{x}}$').join(', ') + '.\n\n' +
      'Wide $\\bm{\\widehat{x}}$, $\\bm{\\widehat{xyz}}$, $\\bm{\\widetilde{xyz}}$, ' +
      '$\\scriptstyle\\bm{\\widehat{xyz}}$ and $\\scriptscriptstyle\\bm{\\widetilde{xyz}}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-accents.tex', mimeType: 'text/plain', buffer: Buffer.from(accentSource)});
    const accented = page.locator('.ProseMirror math-field');
    await page.waitForFunction(count => {
      const fields = [...document.querySelectorAll('.ProseMirror math-field')];
      return fields.length === count + 5 &&
        fields.slice(0, count).every(field => field.shadowRoot?.querySelector('.ML__accent-body [style*="Lineae Bold Math"]')) &&
        fields.slice(count).every(field => field.shadowRoot?.querySelector('.ML__accent-body [style*="Lineae Math Extension Ten"]'));
    }, 6 + otherAccents.length, {timeout: 8000});
    const accents = await accented.evaluateAll((fields, narrow) => [...fields.slice(0, 6), ...fields.slice(narrow)].map(field => {
      const root = field.shadowRoot;
      const mark = root.querySelector('.ML__accent-body [style*="Lineae"]');
      const base = [...root.querySelectorAll('[style*="Lineae Bold Math"]')].find(glyph => glyph !== mark);
      const measure = glyph => {
        const marker = document.createElement('span');
        marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        glyph.append(marker);
        const bounds = [glyph.getBoundingClientRect().left, marker.getBoundingClientRect().top];
        marker.remove();
        return bounds;
      };
      const origin = measure(base);
      return [root.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96,
        ...measure(mark).map((position, axis) => (position - origin[axis]) * 72.27 / 96)];
    }), 6 + otherAccents.length);
    const accentBoxes = [
      [6.59027, .7396, 0], [6.037, -.31134, 0], [7.60645, 1.24768, 0], [8.6944, 3.06943, -2.41667],
      [5.16182, .56424, 0], [4.32983, .47052, 0],
      [6.59027, .83679, -.1389], [18.83562, 2.19557, -.1389], [18.83562, 2.19557, -.1389],
      [14.86418, .20985, 0], [12.54965, 1.27483, 0],
    ];
    for (const [index, box] of accents.entries()) {
      assert.ok(box.every((dimension, axis) => Math.abs(dimension - accentBoxes[index][axis]) < .04),
        JSON.stringify({actual: accents, expected: accentBoxes}));
    }
    const initialAccent = await snapshot();
    assert.equal(initialAccent.content[1].content.find(node => node.type === 'rawInline').attrs.source, '$\\bm{\\widehat{\\frac{a}{b}}}$');
    const firstAccent = accented.first();
    await firstAccent.click();
    await firstAccent.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'x');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'v']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\bm{\\hat{v}}'), null, {timeout: 5000});
    const editedAccent = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initialAccent);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedAccent);
    await editorCommand('undo');
    const firstWideAccent = accented.nth(6 + otherAccents.length);
    const wideGlyph = field => field.shadowRoot?.querySelector('.ML__accent-body [style*="Lineae Math Extension"]')?.textContent;
    assert.equal(await firstWideAccent.evaluate(wideGlyph), '\uE162');
    await firstWideAccent.click();
    await firstWideAccent.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === 'x');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', 'xyz']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(3)
      .content.content.filter(node => node.attrs.latex === '\\bm{\\widehat{xyz}}').length === 2,
    null, {timeout: 5000});
    assert.equal(await firstWideAccent.evaluate(wideGlyph), '\uE164');
    const editedWideAccent = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initialAccent);
    assert.equal(await firstWideAccent.evaluate(wideGlyph), '\uE162');
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedWideAccent);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), accentSource);

    await page.locator('[data-source-mode=body]').click();
    const fixedDelimiterSource = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Brackets $x\\bm{\\langle}y$, $x\\bm{\\rangle}y$, $\\bm{\\langle x\\rangle}$, $\\bm{\\{x\\}}$.\n\n' +
      'Classes $x\\bm{\\vert}y$, $x\\bm|y$, $x\\bm{\\mid}y$, $x\\bm\\uparrow y$, and $x\\bm{\\|}y$.\n\n' +
      'Extensions $x\\bm{\\lgroup}y$, $x\\bm{\\rmoustache}y$, ' +
      '$\\scriptstyle\\bm{\\lgroup x\\rgroup}$, $\\scriptscriptstyle\\bm{\\lmoustache x\\rmoustache}$.\n' +
      '\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-delimiters.tex', mimeType: 'text/plain', buffer: Buffer.from(fixedDelimiterSource)});
    const fixedDelimiters = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const fields = [...document.querySelectorAll('.ProseMirror math-field')];
      return fields.length === 13 &&
        fields.slice(0, 9).every(field => field.shadowRoot?.querySelector('[style*="Lineae Bold Math Symbols Ten"]')) &&
        fields.slice(9).every(field => field.shadowRoot?.querySelector('[style*="Lineae Math Extension Ten"]'));
    }, null, {timeout: 8000});
    const delimiters = await fixedDelimiters.evaluateAll(async fields => {
      await document.fonts.load('italic 10pt "Lineae Math Italic 10"', 'xy');
      return fields.map(field => {
        const root = field.shadowRoot;
        const glyphs = [...root.querySelectorAll('[style*="Lineae Bold Math Symbols Ten"],[style*="Lineae Math Extension Ten"]')]
          .map(glyph => glyph.textContent);
        return [glyphs.join(''), root.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96];
      });
    });
    const delimiterGlyphs = ['⟨', '⟩', '⟨⟩', '{}', '∣', '∣', '∣', '↑', '∥', '⟮', '⎱', '⟮⟯', '⎰⎱'];
    const delimiterWidths = [15.44907, 15.44907, 15.53467, 18.09021, 14.1713, 14.1713, 19.72672, 22.28226, 16.72684,
      19.86577, 15.47691, 22.93962, 13.32993];
    for (const [index, [glyphs, width]] of delimiters.entries()) {
      assert.equal(glyphs, delimiterGlyphs[index], JSON.stringify(delimiters));
      assert.ok(Math.abs(width - delimiterWidths[index]) < .04, JSON.stringify(delimiters));
    }
    const unchangedDelimiters = await snapshot();
    const ordDelimiter = fixedDelimiters.nth(4);
    await ordDelimiter.click();
    await ordDelimiter.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.command === '\\vert');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', '\\mid']);
    });
    await page.waitForFunction(() => {
      const atoms = document.querySelector('.ProseMirror').editor.state.doc.child(1).content.content;
      return atoms.filter(node => node.attrs.latex === 'x\\bm{\\mid}y').length === 2;
    }, null, {timeout: 5000});
    const relatedDelimiters = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), unchangedDelimiters);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), relatedDelimiters);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), fixedDelimiterSource);

    await page.locator('[data-source-mode=body]').click();
    const wrappedBold = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n' +
      '\\newcommand{\\myBold}[1]{\\bm{#1}}\n\\newcommand{\\myVector}[1]{\\vec{\\myBold{#1}}}\n' +
      '\\begin{document}\nDirect $\\bm{x}$, aliases $\\myBold{x}$ and $\\myVector{x}$, ordinary $x+1$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'indirect-bold.tex', mimeType: 'text/plain', buffer: Buffer.from(wrappedBold)});
    await page.waitForFunction(() => {
      const doc = document.querySelector('.ProseMirror')?.editor?.state.doc;
      const field = document.querySelectorAll('.ProseMirror math-field')[1];
      return doc?.attrs.layoutPreamble?.includes('\\newcommand{\\myVector}') &&
        doc.child(0).content.content.some(node => node.attrs.latex === '\\myBold{x}') &&
        field?.shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Ten"]')?.textContent === 'x';
    }, null, {timeout: 8000});
    const initialWrappedBold = await snapshot();
    const wrappedAtoms = initialWrappedBold.content[0].content;
    assert.deepEqual(wrappedAtoms.filter(node => node.type === 'rawInline').map(node => node.attrs.source),
      ['$\\myVector{x}$']);
    assert.deepEqual(wrappedAtoms.filter(node => node.type === 'math').map(node => node.attrs.latex),
      ['\\bm{x}', '\\myBold{x}', 'x+1']);
    const wrappedField = page.locator('.ProseMirror math-field').nth(1);
    const wrappedWidth = await wrappedField.evaluate(field =>
      field.shadowRoot.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96);
    assert.ok(Math.abs(wrappedWidth - 6.59027) < .04, String(wrappedWidth));
    await wrappedField.click();
    await wrappedField.evaluate(node => {
      node.selection = {ranges: [[0, node.lastOffset]], direction: 'forward'};
      node.executeCommand(['insert', 'v']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\myBold{v}'), null, {timeout: 5000});
    const editedWrappedBold = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), initialWrappedBold);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedWrappedBold);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), wrappedBold);

    for (const [name, packages, aliasOwnedByBm, optical] of [
      ['amsmath-before', '\\usepackage{amsmath}\n\\usepackage{bm}', true, true],
      ['amsmath-after', '\\usepackage{bm}\n\\usepackage{amsmath}', false, true],
      ['amssymb', '\\usepackage{bm,amssymb}', true, true],
      ['amsbsy-after', '\\usepackage{bm,amsbsy}', false, false],
      ['mathtools-before', '\\usepackage{mathtools,graphicx,xcolor,hyperref,booktabs,amsthm,bm}', true, true],
      ['mathtools-after', '\\usepackage{bm,mathtools}', false, true],
      ['script-companions', '\\usepackage{mathrsfs,calrsfs,dutchcal,bm}', true, false],
    ]) {
      await page.locator('[data-source-mode=body]').click();
      const source = '% !TEX program = xelatex\n\\documentclass{article}\n' + packages + '\n\\begin{document}\n' +
        'Relation $x\\bm{\\mapsto}y$. Script $\\scriptstyle\\bm{\\sum}$ and $\\scriptscriptstyle\\bm{\\int}$.\n\n' +
        'Wide $\\scriptstyle\\bm{\\widehat{xyz}}$ and $\\scriptstyle\\bm{\\lgroup x\\rgroup}$. ' +
        'Operators $\\bm{\\sum}_{i}^{n}$ and $\\boldsymbol{\\sum}_{i}^{n}$.\n\\end{document}\n';
      await page.locator('#file').setInputFiles({name: name + '.tex', mimeType: 'text/plain', buffer: Buffer.from(source)});
      const operators = page.locator('.ProseMirror math-field');
      await page.waitForFunction(({packages, optical, aliasOwnedByBm}) => {
        const editor = document.querySelector('.ProseMirror')?.editor;
        const fields = document.querySelectorAll('.ProseMirror math-field');
        const face = optical ? 'Lineae Overprinted Operators AMS Script' : 'Lineae Overprinted Operators Script';
        const extensionFace = optical ? 'Lineae Math Extension Seven' : 'Lineae Math Extension Ten';
        return editor?.state.doc.attrs.layoutPreamble.includes(packages) && fields.length === (aliasOwnedByBm ? 7 : 6) &&
          fields[1].shadowRoot?.querySelector('[style*="' + face + '"]') &&
          fields[3].shadowRoot?.querySelector('[style*="' + extensionFace + '"]') &&
          fields[4].shadowRoot?.querySelector('[style*="' + extensionFace + '"]') &&
          fields[5].shadowRoot?.querySelector('[style*="Lineae Overprinted Operators Text"]');
      }, {packages, optical, aliasOwnedByBm});
      const measured = await operators.evaluateAll(async fields => {
        await document.fonts.load('italic 10pt "Lineae Math Italic 10"', 'xy');
        return fields.map(field => field.shadowRoot.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96);
      });
      const expected = [28.03223, optical ? 8.71387 : 10.86665, optical ? 4.07141 : 6.88887, 14.86418,
        optical ? 19.38408 : 22.93962, 16.44331, 16.44331];
      for (const [index, width] of measured.entries()) {
        assert.ok(Math.abs(width - expected[index]) < .04, JSON.stringify({name, measured}));
      }
      const raw = (await snapshot()).content[1].content.filter(node => node.type === 'rawInline');
      assert.deepEqual(raw.map(node => node.attrs.source), aliasOwnedByBm ? [] : ['$\\boldsymbol{\\sum}_{i}^{n}$']);
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);
    }

    await page.locator('[data-source-mode=body]').click();
    const compound = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n\\begin{document}\n' +
      'Mixed scopes $\\bm{A}+\\boldsymbol{\\Gamma}\\bm{\\times}\\bm{\\alpha}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'bold-compound.tex', mimeType: 'text/plain', buffer: Buffer.from(compound)});
    const compoundField = page.locator('.ProseMirror math-field').first();
    await page.waitForFunction(() => document.querySelector('.ProseMirror math-field')?.shadowRoot
      ?.querySelectorAll('[style*="Lineae Bold Math"]').length === 4);
    const compoundWidth = await compoundField.evaluate(field =>
      field.shadowRoot.querySelector('.ML__base').getBoundingClientRect().width * 72.27 / 96);
    assert.ok(Math.abs(compoundWidth - 48.82834) < .04, String(compoundWidth));
    const originalCompound = await snapshot();
    await compoundField.click();
    await compoundField.evaluate(node => {
      const index = node._mathfield.model.atoms.findIndex(atom => atom.value === '+');
      node.selection = {ranges: [[index - 1, index]], direction: 'forward'};
      node.executeCommand(['insert', '=']);
    });
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.attrs.latex === '\\bm{A}=\\boldsymbol{\\Gamma}\\bm{\\times}\\bm{\\alpha}'),
    null, {timeout: 5000});
    const editedCompound = await snapshot();
    assert.equal(await editorCommand('undo'), true);
    assert.deepEqual(await snapshot(), originalCompound);
    assert.equal(await editorCommand('redo'), true);
    assert.deepEqual(await snapshot(), editedCompound);
    await editorCommand('undo');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), compound);

    await page.locator('[data-source-mode=body]').click();
    const customHeavy = bm.split('\\begin{document}')[0].replace('\\usepackage{bm}', '\\DeclareMathVersion{heavy}\n\\usepackage{bm}') +
      '\\begin{document}\nHeavy $\\hm{A}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'custom-heavy.tex', mimeType: 'text/plain', buffer: Buffer.from(customHeavy)});
    await page.waitForFunction(() => document.querySelector('.ProseMirror').editor.state.doc.child(0)
      .content.content.some(node => node.type.name === 'rawInline' && node.attrs.source === '$\\hm{A}$'));
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), customHeavy);
    await page.locator('[data-source-mode=body]').click();
    const stockPreamble = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bm}\n';
    const overrideBody = '\\begin{document}\nSymbols $\\bm{\\alpha}$, $\\bm{\\mapsto}$, $\\bm{\\cong}$. Math $x+1$.\n\\end{document}\n';
    for (const [name, declaration] of [
      ['redefined-greek', '\\renewcommand% declaration comment\n{\\alpha}{Z}'],
      ['redefined-connector', '\\let\\rightarrow=\\leftarrow'],
      ['redefined-hook', '\\AtBeginDocument{\\renewcommand{\\cong}{\\sim}}'],
    ]) {
      const source = stockPreamble + declaration + '\n' + overrideBody;
      await page.locator('#file').setInputFiles({name: name + '.tex', mimeType: 'text/plain', buffer: Buffer.from(source)});
      await page.waitForFunction(expected => {
        const doc = document.querySelector('.ProseMirror')?.editor?.state.doc;
        return doc?.attrs.layoutPreamble.includes(expected) && doc.child(0).content.content
          .filter(node => node.type.name === 'rawInline').length === 3;
      }, declaration);
      const atoms = (await snapshot()).content[0].content;
      assert.deepEqual(atoms.filter(node => node.type === 'rawInline').map(node => node.attrs.source),
        ['$\\bm{\\alpha}$', '$\\bm{\\mapsto}$', '$\\bm{\\cong}$']);
      assert.deepEqual(atoms.filter(node => node.type === 'math').map(node => node.attrs.latex), ['x+1']);
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);
      await page.locator('[data-source-mode=body]').click();
    }
    const ordinaryMacro = stockPreamble + '\\newcommand{\\userlabel}{Text}\n' + overrideBody;
    await page.locator('#file').setInputFiles({name: 'unrelated-macro.tex', mimeType: 'text/plain', buffer: Buffer.from(ordinaryMacro)});
    await page.waitForFunction(() => {
      const fields = document.querySelectorAll('.ProseMirror math-field');
      return fields.length === 4 && fields[0].shadowRoot?.querySelector('[style*="Lineae Bold Math Italic Ten"]') &&
        fields[1].shadowRoot?.querySelector('[style*="Lineae Bold Relations Text"]');
    });
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), ordinaryMacro);

    for (const [packages, available, commands] of [
      ['mathrsfs', 11, ['mathscr']],
      ['mathrsfs,calrsfs', 10, ['mathscr', 'mathcal', 'mathrsfs']],
    ]) for (const count of [available, available + 1]) {
      await page.locator('[data-source-mode=body]').click();
      const reservations = [...'abcdefghijkl'.slice(0, count)].map(letter => '\\newfam\\lineaefamily' + letter);
      const formulas = commands.map(command => '$\\' + command + '{A}$');
      const source = ['% !TEX program = xelatex', '\\documentclass{article}', ...reservations, '\\usepackage{' + packages + '}',
        '\\begin{document}', 'Script ' + formulas.join(', ') + '.', '\\end{document}', ''].join('\n');
      await page.locator('#file').setInputFiles({name: 'rsfs-family-' + packages + '-' + count + '.tex', mimeType: 'text/plain',
        buffer: Buffer.from(source)});
      const layoutPreamble = source.slice(0, source.indexOf('\\begin{document}') + '\\begin{document}\n'.length);
      if (count === available) {
        await page.waitForFunction(({layoutPreamble, formulas}) => {
          const editor = document.querySelector('.ProseMirror')?.editor;
          const fields = [...document.querySelectorAll('.ProseMirror math-field')];
          return editor?.state.doc.attrs.layoutPreamble === layoutPreamble && fields.length === formulas.length &&
            fields.every(field => field.shadowRoot?.querySelector('[style*="Lineae Script Ten"]'));
        }, {layoutPreamble, formulas});
      } else {
        await page.waitForFunction(({layoutPreamble, formulas}) => {
          const doc = document.querySelector('.ProseMirror')?.editor?.state.doc;
          return doc?.attrs.layoutPreamble === layoutPreamble &&
            doc.child(0).content.content.filter(node => node.type.name === 'rawInline').length === formulas.length;
        }, {layoutPreamble, formulas});
        const body = (await snapshot()).content[0].content;
        assert.deepEqual(body.filter(node => node.type === 'rawInline').map(node => node.attrs.source), formulas);
      }
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await code.evaluate(node => node.cmView.view.state.doc.toString()), source);
    }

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
