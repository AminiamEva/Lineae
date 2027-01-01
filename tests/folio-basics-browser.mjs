import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {mkdir,readFile} from 'node:fs/promises';

const url=new URL(process.argv[2]||pathToFileURL('apps/web/folio/index.html'));
url.searchParams.set('inspect','');
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(8000);
const type=t=>page.keyboard.type(t),key=k=>page.keyboard.press(k);
const action=k=>page.locator('[data-action="'+k+'"]').first().click();
const more=async k=>{await action('more');await action(k);};
const open=(source,anchor=0,head=anchor)=>page.evaluate(([source,anchor,head])=>{
  folio.open({source,name:'Basics.tex',assets:new Map()});folio.select({anchor,head});
},[source,anchor,head]);
const source=()=>page.evaluate(()=>folio.model.source);
const check=async text=>assert.equal(await source(),text);
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const point=at=>page.evaluate(at=>{
  const line=folio.layout.lines.find(l=>l.cells.some(c=>c.from===at));
  const c=line.cells.find(c=>c.from===at),r=document.querySelector('#stack').getBoundingClientRect();
  return [r.x+(c.x+c.width*.22)*folio.scale,r.y+(line.y+line.height*.5)*folio.scale];
},at);
try{
  await page.goto(url.href,{timeout:25000});
  await page.waitForFunction(()=>window.folio?.layout);
  await open('one two three',5);
  await page.mouse.move(...await point(9));await frame();
  await key('Delete');await check('one  three');
  await key('Control+z');await check('one two three');
  await page.mouse.click(...await point(4));await key('Backspace');await check('one  three');
  const zh='我正在编辑器中移动光标';
  await open(zh,0);
  const hit=await point(4);
  await page.mouse.dblclick(...hit);
  assert.equal(await page.evaluate(()=>{const {anchor,head}=folio.model.selection;return folio.model.source.slice(anchor,head);}),
    '编辑器');
  await key('Backspace');await check('我正在中移动光标');
  await open(zh,4);await key('Delete');await check('我正在中移动光标');
  await key('Control+z');await action('linked');
  await page.mouse.click(...hit);await key('Delete');await check(zh.slice(0,4)+zh.slice(5));
  await action('linked');
  await open('abc',1);await type('yz');await key('Backspace');await check('aybc');
  console.log('placed caret, hover, Chinese double-click, unlinked and typing deletion');

  const cdp=await page.context().newCDPSession(page);
  await open('中文书法，输入法。',4);
  let y;
  for(const text of ['x','xian','xianjia','xianjiashufa','先加书法','']){
    await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    await frame();
    const [top,caret,scroll]=await page.evaluate(()=>{
      const sink=document.querySelector('#input'),cursor=document.querySelector('#cursor');
      return [sink.getBoundingClientRect().top,cursor.getBoundingClientRect().top,sink.scrollTop];
    });
    y??=top;
    assert.equal(top,y);assert.equal(scroll,0);assert.equal(top,caret);
    await check('中文书法，输入法。');
  }
  await cdp.detach();
  console.log('composition stays on one native row without vertical scrolling');

  await open('\\strut{}');await type('one two three');await check('one two three');
  await open('\\strut{}');await type('1. ');
  await key('Control+z');await check('1.');await key('Control+Shift+z');
  await type('red apple');await key('Enter');await type('green apple');
  const pair='\\begin{enumerate}\n\\item red apple\n\\item green apple\n\\end{enumerate}';
  await check(pair);
  await key('Tab');assert.deepEqual(await page.evaluate(()=>folio.layout.lines.map(l=>l.marker)),['1.','(a)']);
  await key('Shift+Tab');await check(pair);
  await key('Enter');await key('Enter');await type('Next');
  assert.ok((await source()).endsWith('\\end{enumerate}\n\nNext'));
  await key('Enter');await type('- bullet');
  assert.ok((await source()).includes('\\begin{itemize}\n\\item bullet'));
  await open('Part 1.',7);await type(' test');await check('Part 1. test');
  for(const [trigger,markers] of [['2.',['2.','3.']],['(1)',['(1)','(2)']],['（２）',['(2)','(3)']]]){
    await open('\\strut{}');
    await page.keyboard.insertText(trigger);await key('Space');
    await key('Control+z');await check(trigger);await key('Control+Shift+z');
    await type('First');await key('Enter');await type('Second');
    assert.deepEqual(await page.evaluate(()=>folio.layout.lines.map(l=>l.marker)),markers);
    await key('Enter');await key('Enter');await type('Tail');
    assert.ok((await source()).endsWith('\\end{enumerate}\n\nTail'));
  }
  await open('ab',1);await key('Control+Enter');await check('a\\\\b');
  await open('ab',1);await key('Tab');await check('a'+'\\space{}'.repeat(4)+'b');
  await key('Shift+Tab');await check('ab');
  await open('One Two',2,1);
  await key('Tab');await check('O'+'\\space{}'.repeat(4)+'e Two');
  await key('Control+z');await check('One Two');
  assert.deepEqual(await page.evaluate(()=>folio.model.selection),{anchor:2,head:1});
  await key('Shift+Tab');await check('Oe Two');
  const padded='\\documentclass{article}\n\\begin{document}\nOne\n\nTwo\n\\end{document}';
  await open(padded,padded.indexOf('One'));await key('Control+a');await key('Tab');
  await check(padded.replace('One\n\nTwo','\\indent One\n\n\\indent Two'));
  await key('Shift+Tab');
  await check(padded.replace('One\n\nTwo','\\noindent One\n\n\\noindent Two'));
  await open('One\n\nTwo',8,0);
  await key('Tab');await check('\\indent One\n\n\\indent Two');
  await key('Shift+Tab');await check('\\noindent One\n\n\\noindent Two');
  await key('Control+z');await key('Control+z');await check('One\n\nTwo');
  console.log('natural spaces, automatic lists, undo, item depth, hard break and indent');
  await open('a test b',2,6);await action('strike');await more('superscript');
  await check('a \\sout{\\textsuperscript{test}} b');
  await more('clear');await check('a test b');
  await more('center');await key('End');await key('Enter');await type('next');
  await check('\\begin{center}\na test b\n\\end{center}\n\nnext');
  await open('one one $one$');await key('Control+h');
  const find=k=>page.locator('[data-find="'+k+'"]');
  await find('query').fill('one');await find('replacement').fill('two');
  await find('all').click();await find('query').press('Escape');await check('two two $one$');
  await key('Control+z');await check('one one $one$');
  console.log('nested text style removal, paragraph exit and single-undo find/replace');

  const head='\\documentclass[11pt]{article}\n\\usepackage{amsmath,amssymb}\n\\begin{document}\n';
  const tail='\n\\end{document}\n';
  const initial=head+'Example words'+tail;
  await open(initial,head.length,head.length+7);
  await more('color:red');await more('background:yellow');await action('strike');
  await key('End');await key('Enter');await type('1. The first term');
  await key('Enter');await type('second term');await key('Tab');
  await key('Shift+Tab');await key('Enter');await key('Enter');
  await type('Estimate #\\sum');await key('Enter');await type('_i^n');await key('Tab');await type('x');
  await key('Enter');
  const saved=await source();
  assert.match(saved,/\\sum/);
  assert.doesNotMatch(saved,/\\(?:mathord|placeholder|space)\b/);
  assert.ok(saved.includes('\\sout')&&saved.includes('{ulem}')&&saved.includes('{xcolor}'));
  await mkdir('test-results',{recursive:true});
  const [file]=await Promise.all([page.waitForEvent('download'),action('tex')]);
  await file.saveAs('test-results/folio-basics.tex');
  assert.equal(await readFile(await file.path(),'utf8'),saved);
  await open(saved,saved.indexOf('Example'));await check(saved);
  console.log('exported combined rich text, list and operator sample');
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
