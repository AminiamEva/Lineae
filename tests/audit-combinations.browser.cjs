// Run after npm run build, with npm start. Uses synthetic documents only.
const {chromium,webkit}=require('playwright');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {expect}=require('playwright/test');
const {resolve}=require('node:path');
const url=process.argv[2]||'http://127.0.0.1:8000/';
let browser;
before(async()=>{browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();});
after(async()=>{await browser?.close();});
const documentText=body=>['\\documentclass{article}','\\usepackage{amsmath,graphicx,longtable}',
  '\\newcommand{\\keep}{Keep} % preserve-me','\\begin{document}',body,'\\end{document}',''].join('\n');
async function load(t,body){
  const page=await browser.newPage({viewport:{width:1440,height:980},locale:'en-US'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(async()=>{await page.close();assert.deepEqual(errors,[]);});
  page.setDefaultTimeout(8000);
  await page.goto(url,{waitUntil:'networkidle'});
  const tex=documentText(body);
  await page.locator('#file').setInputFiles({name:'audit.tex',mimeType:'text/plain',buffer:Buffer.from(tex)});
  const paper=page.locator('.ProseMirror').first();
  await expect(paper).toContainText('Sentinel');
  await page.evaluate(()=>document.fonts.ready);
  const read=async()=>{
    await page.locator('[data-source-mode=source]').click();
    return page.locator('.tex-code .cm-content').first().evaluate(el=>el.cmView.view.state.doc.toString());
  };
  const atEnd=async marker=>{
    const para=paper.locator('p').filter({hasText:marker}).first();
    await para.scrollIntoViewIfNeeded();
    await para.evaluate(p=>{
      const e=p.closest('.ProseMirror').editor;
      e.view.focus();
      e.commands.setTextSelection(e.view.posAtDOM(p,p.childNodes.length));
    });
  };
  const capture=async(name,locator)=>{
    if(!process.env.AUDIT_SHOTS)return;
    await locator.scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(process.env.AUDIT_SHOTS,name+'.png')});
  };
  return {page,paper,tex,read,atEnd,capture};
}
test('insert inline math midway through a long document without changing surrounding source',async t=>{
  const prose=Array.from({length:45},(_,i)=>'Sentinel '+i+'. '+'Linear maps preserve addition. '.repeat(17)+'End'+i+'.');
  const {page,paper,tex,read,atEnd,capture}=await load(t,prose.join('\n\n'));
  await atEnd('End22.');
  await page.keyboard.type('$');
  const field=paper.locator('.math-inline math-field');
  await expect(field).toHaveCount(1);
  await expect(field).toBeFocused();
  await page.keyboard.type('x+7');
  await page.keyboard.press('ControlOrMeta+Shift+j');
  await expect(paper).toBeFocused();
  await capture('inline',field);
  const actual=await read();
  const match=actual.match(/End22\.(\$[^$]+\$)/);
  assert.ok(match&&/x\s*\+\s*7/.test(match[1]),match?.[1]);
  assert.ok(actual===tex.replace('End22.','End22.'+match[1]),'surrounding text, comments and macro spelling preserved');
});
test('adding prose before a multi-page grid preserves each row and its source',async t=>{
  const rows=Array.from({length:85},(_,i)=>'Entry'+i+' & '+(500+i)+' \\\\');
  const body=['Sentinel.','', '\\begin{longtable}{ll}',...rows,'\\end{longtable}','','Tail.'].join('\n');
  const {page,paper,tex,read,atEnd,capture}=await load(t,body);
  const cells=paper.locator('table tr td:first-child p');
  await expect(cells).toHaveCount(rows.length);
  await atEnd('Sentinel.');
  const inserted=' Extra words.'.repeat(60);
  await page.keyboard.insertText(inserted);
  await expect(paper).toContainText('Extra words.');
  const measure=()=>cells.evaluateAll(nodes=>nodes.map(el=>{
    const r=el.getBoundingClientRect();
    return [el.innerText.trim(),r.top,r.bottom];
  }));
  const boundaries=data=>data.flatMap((row,i)=>i&&row[1]-data[i-1][2]>40?[i]:[]);
  await expect.poll(async()=>boundaries(await measure()).length).toBeGreaterThan(0);
  const data=await measure();
  console.log('Page breaks before rows',boundaries(data));
  assert.deepEqual(data.map(r=>r[0]),rows.map((_,i)=>'Entry'+i));
  assert.ok(data.every((row,i)=>row[2]>row[1]&&(!i||row[1]>=data[i-1][2]-1)),'no row overlap');
  await capture('rows',cells.nth(boundaries(data)[0]));
  const actual=await read();
  assert.ok(actual===tex.replace('Sentinel.','Sentinel.'+inserted),'grid and neighboring source unchanged');
});
test('delete a resolved image then undo restores source, decoded resource and physical width',async t=>{
  const body='Sentinel.\n\n\\includegraphics[width=0.35\\linewidth]{plot.png}\n\nLast.';
  const {page,paper,tex,read,capture}=await load(t,body);
  const figure=paper.locator('figure.document-image'),img=figure.locator('img');
  const picker=page.waitForEvent('filechooser');
  await figure.getByRole('button',{name:/plot\.png/}).click();
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=','base64');
  await (await picker).setFiles({name:'plot.png',mimeType:'image/png',buffer:bytes});
  const width=async()=>{
    await expect(img).toBeVisible();
    await img.evaluate(el=>el.decode());
    return (await img.boundingBox()).width;
  };
  const before=await width();
  await figure.click();
  await page.keyboard.press('Backspace');
  await expect(figure).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(figure).toHaveCount(1);
  await expect.poll(width).toBeCloseTo(before,0);
  await capture('image',figure);
  assert.equal(await read(),tex);
});
