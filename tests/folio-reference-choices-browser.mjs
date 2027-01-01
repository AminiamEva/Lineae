import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const url=pathToFileURL('apps/web/folio/index.html');
url.searchParams.set('inspect','');
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({locale:'en-US'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url.href);
  await page.waitForFunction(()=>window.folio?.model);
  await page.evaluate(()=>{
    const entry={path:'ch/live.tex',mainFile:'main.tex',source:[
      '\\documentclass{article}', '\\usepackage{amsmath}', '\\begin{document}',
      '\\input{ch/live}', '\\input{ch/other}', '\\label{parent}', '\\end{document}'
    ].join('\n')};
    const assets=new Map([
      ['ch/other.tex',new Blob(['\\begin{equation}\\label{eq:sibling}X=1\\end{equation}'])],
      ['refs.bib',new Blob([Array.from({length:11},(_,i)=>
        '@book{key'+i+',title={Book '+i+'},author={Ada},year={2020}}').join('\n')])],
    ]);
    folio.open({source:'Text.\\label{local}',name:'live.tex',path:entry.path,entry,assets});
    folio.select({anchor:4,head:4});
  });
  const open=async name=>{
    if(name==='refs')await page.evaluate(()=>folio.action('prose','refs'));
    else{await page.keyboard.type('\\'+name);await page.keyboard.press('Enter');}
    return page.locator('dialog[open]');
  };
  const source=()=>page.evaluate(()=>folio.model.source);
  const dialog=await open('refs');
  const options=dialog.locator('select[name=key]');
  await options.selectOption('eq:sibling',{timeout:3000});
  await dialog.locator('[type=submit]').click();
  assert.equal(await source(),'Text\\ref{eq:sibling}.\\label{local}');
  await page.keyboard.press('Control+z');
  const equation=await open('eqref');
  await equation.locator('input[list]').waitFor({timeout:3000});
  assert.deepEqual(await equation.locator('datalist option').allTextContents(),['eq:sibling']);
  await equation.locator('[name=key]').fill('manual');
  await equation.locator('[type=submit]').click();
  assert.equal(await source(),'Text\\eqref{manual}.\\label{local}');
  await page.keyboard.press('Control+z');
  const cite=await open('cite');
  await cite.locator('[type=search]').fill('Book 8');
  await cite.getByRole('button',{name:'Add key'}).click();
  assert.equal(await cite.getByRole('button',{name:'Edit entry'}).isDisabled(),true);
  await cite.locator('[type=submit]').click();
  assert.equal(await source(),'Text\\cite{key8}.\\label{local}');
  await page.keyboard.press('Control+z');
  assert.equal(await source(),'Text.\\label{local}');
  assert.deepEqual(errors,[]);
  console.log('Chapter reference choices, equation filtering, manual key entry, project bibliography and history passed');
}finally{await browser.close();}
