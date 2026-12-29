import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createXeReferenceServer,openXeReference} from './xe-reference-page.cjs';
import {revealToolbar} from './workspace-ui-helpers.cjs';
const server=createXeReferenceServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:1550,height:980}});
  page.setDefaultTimeout(8000);
  await openXeReference(page,'http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  const source=['\\documentclass{article}','\\usepackage{titleps}',
    '\\newpagestyle{demo}{\\sethead{Active}{Center}{Right}\\setfoot{}{\\usepage}{}}',
    '\\pagestyle{demo}','\\begin{document}','Manuscript.','\\end{document}'].join('\n');
  await page.locator('#file').setInputFiles({name:'header.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.locator('.ProseMirror').filter({hasText:'Manuscript.'}).first().waitFor();
  await revealToolbar(page);
  await page.locator('[data-group=headerFooter]').click();
  const header=page.locator('.hf-cell input[data-region=header][data-slot=left][data-parity=odd]');
  assert.equal(await header.inputValue(),'Active','C30 the header panel loads the active XeLaTeX style');
  await header.fill('One');
  await header.fill('Two');
  await page.locator('[data-source-mode=source]').click();
  const saved=await page.locator('.tex-code .cm-content').evaluate(e=>e.cmView.view.state.doc.toString());
  assert.equal(saved.match(/\\newpagestyle\{lineaeTitleps\}/g)?.length,1);
  assert.ok(saved.includes('{Two}{Center}{Right}'));
  assert.doesNotMatch(saved,/fancyhdr|@@lineae/);
  console.log('PASS C30 Chromium reads and edits titleps twice without switching providers');
}finally{
  await browser.close();
  server.close();
}
