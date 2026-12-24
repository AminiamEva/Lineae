// "New file → From TeX templates" must open the shared start-page template
// library, offer only single-file templates in a project, and let the user edit
// the filename before the file is written into the project.
const {chromium} = require('playwright');
const {createXeReferenceServer, openXeReference} = require('./xe-reference-page.cjs');
const {openFileRibbon} = require('./workspace-ui-helpers.cjs');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {resolve} = require('node:path');

(async () => {
  const expected = await readFile(resolve(__dirname, '../apps/web/templates/bare-report-xetex.tex'), 'utf8').catch(() => null);
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({locale: 'en-US', viewport: {width: 1440, height: 1000}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await openFileRibbon(page);
    const projectName = 'template-sharing-' + crypto.randomUUID();
    await page.evaluate(async ({projectName}) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(projectName, {create: true});
      const handle = await dir.getFileHandle('main.tex', {create: true});
      const writable = await handle.createWritable();
      await writable.write('\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n');
      await writable.close();
      window.showDirectoryPicker = async () => dir;
    }, {projectName});
    await page.locator('#project-open').click();
    await page.waitForFunction(() => document.querySelector('.project-tree [data-file-id]'));

    await page.locator('.project-tree').click({button: 'right'});
    await page.getByRole('menuitem', {name: /^(新建文件|New file)$/}).click();
    await page.locator('[data-add-files-tab=template]').click();
    const library = page.locator('#start-page');
    await library.waitFor();
    assert.equal(await page.locator('.add-files-dialog').count(), 0,
      'the add-files dialog hands template import to the shared page');
    assert.equal((await library.locator('[data-kind]').evaluateAll(nodes => nodes.map(node => node.dataset.kind)))
      .filter(kind => kind === 'project').length, 0,
    'project templates are not offered when adding a file to a project');
    assert.ok(await library.locator('[data-template-id=report-xetex]').isVisible(),
      'single-file templates use the start-page library');

    await library.locator('[data-template-id=report-xetex]').click();
    const name = library.locator('.start-name input');
    assert.equal(await name.inputValue(), 'report.tex', 'the template file name is the editable default');
    assert.equal(await name.isEditable(), true, 'the template file name can be edited');
    await name.fill('custom-report.tex');
    await library.locator('[data-create-template]').click();
    await page.locator('.project-file[data-path="custom-report.tex"]').waitFor({timeout: 15000});
    assert.equal(await library.isVisible().catch(() => false), false, 'creating closes the shared template page');
    const written = await page.evaluate(async ({projectName}) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(projectName);
      const handle = await dir.getFileHandle('custom-report.tex');
      return (await handle.getFile()).text();
    }, {projectName});
    assert.ok(written.includes('\\documentclass') && written.includes('\\chapter') && written.includes('\\end{document}'),
      'the template source is written into the project under the edited name');
    if (expected !== null) assert.equal(written, expected);
    assert.deepEqual(errors, []);
    console.log('PASS sidebar template import shares the start-page library and edits the file name');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
