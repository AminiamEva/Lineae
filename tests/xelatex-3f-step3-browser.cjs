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

    const fonts = await page.evaluate(async () => {
      const directory = '/assets/fonts/xe-alphabets/';
      const metrics = await (await fetch(directory + 'metrics.json')).json();
      const canvas = document.createElement('canvas').getContext('2d');
      const checked = ['dsrom8', 'dsrom10', 'dsrom12', 'dsss8', 'dsss10', 'dsss12',
        'bbold5', 'bbold6', 'bbold7', 'bbold8', 'bbold10', 'bbold12'];
      const result = [];
      for (const file of checked) {
        const {name, glyphs} = metrics[file];
        const face = await new FontFace(name, 'url(' + directory + file + '.otf)').load();
        document.fonts.add(face);
        canvas.font = '128px "' + name + '"';
        const error = Math.max(...Object.entries(glyphs).map(([character, [, , , width]]) =>
          Math.abs(canvas.measureText(character).width - 128 * width)));
        document.fonts.delete(face);
        result.push({file, status: face.status, error});
      }
      return result;
    });
    assert.equal(fonts.length, 12);
    for (const face of fonts) {
      assert.equal(face.status, 'loaded', face.file);
      assert.ok(face.error < 0.02, JSON.stringify(face));
    }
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

    const mixed = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{dsfont}\n' +
      '\\usepackage[bbgreekl]{mathbbol}\n\\begin{document}\n' +
      'English 中文 mathds $\\mathds{1}$ and $\\mathds{A}$ and $\\mathds{a}$.\n\n' +
      'Blackboard $\\mathbb{R}$ and $\\mathbb{ab}$.\n\n' +
      'Greek $\\bbalpha$ and brackets $\\Lbrack x\\Rbrack$.\n\\end{document}\n';
    await load(mixed, 'step3-mixed.tex', 'English');
    const fields = page.locator('.ProseMirror math-field');
    await page.waitForFunction(() => {
      const list = document.querySelectorAll('.ProseMirror math-field');
      return list.length === 5 && list[0].shadowRoot?.querySelector('[style*="Lineae Double Struck Roman Ten"]') &&
        list[3].shadowRoot?.querySelector('[style*="Lineae Blackboard Bold Ten"]') &&
        list[4].shadowRoot?.querySelectorAll('[style*="Lineae Blackboard Bold Ten"]').length === 2;
    }, null, {timeout: 8000});
    const initial = await snapshot();
    const paragraph = index => initial.content[index].content;
    assert.deepEqual(paragraph(0).filter(node => node.type === 'math').map(node => node.attrs.latex),
      ['\\mathds{1}', '\\mathds{A}', '\\mathds{a}']);
    assert.deepEqual(paragraph(1).filter(node => node.type === 'math').map(node => node.attrs.latex),
      ['\\mathbb{R}', '\\mathbb{ab}']);
    assert.deepEqual(paragraph(2).filter(node => node.type === 'rawInline').map(node => node.attrs.source),
      ['$\\bbalpha$', '$\\Lbrack x\\Rbrack$']);
    const geometry = await fields.evaluateAll(list => list.map(field => {
      const glyphs = [...field.shadowRoot.querySelectorAll('[style*="Lineae"]')];
      return glyphs.map(glyph => {
        const style = getComputedStyle(glyph);
        return {text: glyph.textContent, family: style.fontFamily.replace(/"/g, ''),
          ratio: (glyph.getBoundingClientRect().width + parseFloat(style.marginRight)) / parseFloat(style.fontSize)};
      });
    }));
    assert.deepEqual(geometry.map(run => run.map(glyph => glyph.text)),
      [['1'], ['A'], ['a'], ['R'], ['a', 'b']]);
    for (const [index, ratio] of [0.611111, 0.833333, 0.833333, 0.638889, 0.5, 0.627778].entries()) {
      const actual = index < 3 ? geometry[index][0].ratio : index === 3 ? geometry[3][0].ratio : geometry[4][index - 4].ratio;
      assert.ok(Math.abs(actual - ratio) < 0.004, JSON.stringify({index, actual, ratio, geometry}));
    }
    assert.equal(geometry[0][0].family, 'Lineae Double Struck Roman Ten');
    assert.equal(geometry[3][0].family, 'Lineae Blackboard Bold Ten');

    const editLetter = async (index, from, to, expected, paragraphIndex) => {
      const field = fields.nth(index);
      await field.click();
      await field.evaluate((node, value) => {
        const atom = node._mathfield.model.atoms.find(candidate => candidate.value === value);
        const at = node._mathfield.model.atoms.indexOf(atom);
        node.selection = {ranges: [[at - 1, at]], direction: 'forward'};
        node.executeCommand(['insert', value === 'A' ? 'B' : 'N']);
      }, from);
      await page.waitForFunction(([wanted, index]) => document.querySelector('.ProseMirror').editor.state.doc
        .child(index).content.content.some(node => node.attrs.latex === wanted), [expected, paragraphIndex],
      {timeout: 5000});
      const changed = await snapshot();
      assert.equal(await editorCommand('undo'), true);
      assert.deepEqual(await snapshot(), initial);
      assert.equal(await editorCommand('redo'), true);
      assert.deepEqual(await snapshot(), changed);
      await editorCommand('undo');
    };
    await editLetter(1, 'A', 'B', '\\mathds{B}', 0);
    await editLetter(3, 'R', 'N', '\\mathbb{N}', 1);

    const unsupported = fields.nth(1);
    await unsupported.click();
    await unsupported.evaluate(node => {
      const atom = node._mathfield.model.atoms.find(candidate => candidate.value === 'A');
      const at = node._mathfield.model.atoms.indexOf(atom);
      node.selection = {ranges: [[at - 1, at]], direction: 'forward'};
      node.executeCommand(['insert', 'b']);
    });
    await page.waitForFunction(() => document.querySelector('#status')?.textContent?.includes('Make this formula change'));
    assert.deepEqual(await snapshot(), initial);
    await sourceCheck(mixed);

    const bbm = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bbm}\n\\begin{document}\n' +
      'Bbm $\\mathbbm{1}$ and $\\mathbbmss{A}$ and $\\mathbbmtt{A}$ and $x+1$.\n\\end{document}\n';
    await load(bbm, 'step3-bbm.tex', 'Bbm ');
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field').length === 2);
    const bbmState = await snapshot();
    assert.deepEqual(bbmState.content[0].content.filter(node => node.type === 'rawInline')
      .map(node => node.attrs.source), ['$\\mathbbmss{A}$', '$\\mathbbmtt{A}$']);
    assert.deepEqual(bbmState.content[0].content.filter(node => node.type === 'math')
      .map(node => node.attrs.latex), ['\\mathbbm{1}', 'x+1']);
    assert.equal(await fields.first().evaluate(node=>node.shadowRoot.querySelector('.ML__base').innerText),'𝟙');
    await sourceCheck(bbm);

    const twelve = '% !TEX program = xelatex\n\\documentclass[12pt]{article}\n\\usepackage{bbold}\n' +
      '\\begin{document}\nText $\\mathbb{A}$. Script $\\scriptstyle\\mathbb{A}$ and ' +
      '$\\scriptscriptstyle\\mathbb{A}$.\n\\end{document}\n';
    await load(twelve, 'step3-twelve.tex', 'Text ');
    await page.waitForFunction(() => {
      const list = document.querySelectorAll('.ProseMirror math-field');
      return list.length === 3 &&
        list[0].shadowRoot?.querySelector('[style*="Lineae Blackboard Bold Twelve"]') &&
        list[1].shadowRoot?.querySelector('[style*="Lineae Blackboard Bold Eight"]') &&
        list[2].shadowRoot?.querySelector('[style*="Lineae Blackboard Bold Six"]');
    }, null, {timeout: 8000});
    const twelveWidths = await page.locator('.ProseMirror math-field').evaluateAll(list => list.map(field => {
      const glyph = field.shadowRoot.querySelector('[style*="Lineae Blackboard Bold"]');
      const style = getComputedStyle(glyph);
      return (glyph.getBoundingClientRect().width + parseFloat(style.marginRight)) / parseFloat(style.fontSize);
    }));
    for (const [index, ratio] of [0.598373, 0.649315, 0.712956].entries())
      assert.ok(Math.abs(twelveWidths[index] - ratio) < 0.004, JSON.stringify(twelveWidths));
    await sourceCheck(twelve);

    const defaultMathbb = '% !TEX program = xelatex\n\\documentclass{article}\n' +
      '\\usepackage{amssymb}\n\\begin{document}\n' +
      'Blackboard $\\mathbb{A}$ stays AMS.\n\\end{document}\n';
    await load(defaultMathbb, 'step3-ams.tex', 'Blackboard ');
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field').length === 1);
    await page.waitForTimeout(300);
    const amsFont = await page.locator('.ProseMirror math-field').first().evaluate(field => {
      const glyph = [...field.shadowRoot.querySelectorAll('span')].find(node => node.textContent === 'A' && !node.children.length);
      return glyph ? getComputedStyle(glyph).fontFamily : '';
    });
    assert.equal(amsFont.includes('Lineae Blackboard Bold'), false, amsFont);
    await sourceCheck(defaultMathbb);

    const conflict = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{bbold}\n' +
      '\\usepackage{amssymb}\n\\begin{document}\nConflict $\\mathbb{R}$ keeps the first owner.\n\\end{document}\n';
    await load(conflict, 'step3-conflict.tex', 'Conflict ');
    await page.waitForFunction(() => document.querySelector('.ProseMirror math-field')?.shadowRoot
      ?.querySelector('[style*="Lineae Blackboard Bold Ten"]'), null, {timeout: 8000});
    await sourceCheck(conflict);

    const missing = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{dsfont}\n' +
      '\\begin{document}\nOne $\\mathds{1}$ and missing $\\mathds{b}$.\n\\end{document}\n';
    await load(missing, 'step3-missing.tex', 'One ');
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror math-field').length === 1);
    const missingState = await snapshot();
    assert.deepEqual(missingState.content[0].content.filter(node => node.type === 'rawInline')
      .map(node => node.attrs.source), ['$\\mathds{b}$']);
    await sourceCheck(missing);

    await chooseEngine(page, 'lualatex');
    await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'lualatex' &&
      [...document.querySelectorAll('.ProseMirror math-field')].every(field =>
        !field.shadowRoot?.querySelector('[style*="Lineae Double Struck"],[style*="Lineae Blackboard Bold"]')));
  } finally {
    await browser?.close();
    server.kill();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
