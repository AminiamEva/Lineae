import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {chromium} from 'playwright';

const url=new URL(process.argv[2]||pathToFileURL('artifacts/native-tex/Lineae-Folio.html'));
url.searchParams.set('inspect','');
const source=[
  '\\documentclass[12pt]{article}','\\begin{document}','\\section*{Typography 字体测试}','',
  'Vector 中文排版，英文与公式 $x^2+\\frac{1}{n}$ together. '+
    'The same paragraph should wrap at the same positions on paper and in the source editor.','',
  '\\[\\sum_{k=1}^{n}\\frac{1}{k^2}\\]','\\end{document}'
].join('\r\n');

// A fresh ephemeral Chromium context for each run. Ask Chromium which faces
// actually painted glyphs, since getComputedStyle can report generic names.
const hash=data=>createHash('sha256').update(data).digest('hex');
const browser=await chromium.launch();
async function measure(overrides){
  const page=await browser.newPage({viewport:{width:1440,height:960},locale:'en-US'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const cdp=await page.context().newCDPSession(page);
  const send=(name,params)=>cdp.send(name,params);
  await send('DOM.enable');
  await send('CSS.enable');
  if(overrides){
    // Windows can select the script-specific defaults even for Latin
    // probe text on a Chinese installation. Test the same overrides there.
    const forScripts=['Hans','Hant','Latn'].map(script=>({script,fontFamilies:overrides}));
    await send('Page.setFontFamilies',{fontFamilies:overrides,forScripts});
    await send('Page.setFontSizes',{fontSizes:{standard:31,fixed:24}});
  }
  await page.goto(url.href);
  await page.waitForFunction(()=>window.folio?.model);
  await send('DOM.getDocument');
  async function faces(expression){
    const {result:{objectId}}=await send('Runtime.evaluate',{expression});
    const {nodeId}=await send('DOM.requestNode',{objectId});
    const {fonts}=await send('CSS.getPlatformFontsForNode',{nodeId});
    await send('Runtime.releaseObject',{objectId});
    return fonts.filter(f=>f.glyphCount).map(f=>f.familyName).sort();
  }

  // The controls share the actual navigation and renderer with Folio. Reset
  // all inherited app styles, including the root's explicit font size.
  const controls=await page.evaluate(()=>{
    const host=document.createElement('div');
    host.id='font-probe';
    host.style.cssText='all:initial;position:fixed;left:-10000px;top:0';
    document.body.append(host);
    return ['','serif','sans-serif','monospace'].map(name=>{
      const el=document.createElement('span');
      el.style.cssText='all:initial;white-space:nowrap';
      if(name)el.style.fontFamily=name;
      el.textContent='Wide letter ilMfftw';
      host.append(el);
      return {size:getComputedStyle(el).fontSize,width:el.getBoundingClientRect().width};
    });
  });
  const keys=['standard','serif','sansSerif','fixed'];
  const control={};
  for(const [i,key] of keys.entries()){
    const [family]=await faces("document.querySelector('#font-probe').children["+i+"]");
    assert.ok(family,'missing control font '+key);
    control[key]={family,...controls[i]};
    if(overrides){
      assert.equal(family,overrides[key],key+' override did not take effect');
      assert.equal(controls[i].size,key==='fixed'?'24px':'31px');
    }
  }
  console.log('Chromium defaults',control);
  await page.evaluate(async source=>{
    document.querySelector('#font-probe').remove();
    folio.open({name:'Typography.tex',source,assets:new Map()});
    const anchor=source.indexOf('Vector');
    folio.select({anchor,head:anchor+6},false,false);
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },source);
  await page.waitForFunction(()=>document.querySelectorAll('math-field').length===2&&
    document.querySelector('#source .folio-focus i')&&document.querySelector('#stack .folio-focus i'));
  const layout=await page.evaluate(()=>{
    const $=selector=>document.querySelector(selector);
    const box=el=>{
      const {x,y,width,height}=el.getBoundingClientRect(),css=getComputedStyle(el);
      return [x,y,width,height,css.fontSize,css.lineHeight];
    };
    const {lines}=folio.layout,cells=lines.flatMap(l=>l.cells);
    const metrics=c=>[c.from,c.to,c.x,c.y,c.width,c.height,c.ascent,c.shiftX,c.shiftY,c.gid];
    const english=cells.filter(c=>/^[a-zA-Z]$/.test(c.text));
    const chinese=cells.filter(c=>/^\p{Script=Han}$/u.test(c.text));
    if(!english.length||!english.every(c=>c.gid&&c.outline instanceof Path2D))
      throw Error('Expected embedded Latin Modern glyph outlines');
    if(!chinese.length||!chinese.every(c=>c.width>0))throw Error('Missing Chinese glyphs');
    const sample=document.createElement('span');
    sample.id='paper-cjk-font';
    sample.style.cssText='position:fixed;top:0;left:-10000px';
    sample.style.font=chinese.at(-1).font;
    sample.textContent='中文排版';
    document.body.append(sample);
    const source=folio.cm.state.doc.toString(),a=source.indexOf('Vector');
    const cm=folio.cm.state.selection.main;
    if(cm.from!==a||cm.to!==a+6)throw Error('Source selection mismatch');
    const body=english.find(c=>c.from===folio.model.source.indexOf('Vector'));
    const sizes=[folio.layout.fontSize,body.size,...[...document.querySelectorAll('math-field')].map(field=>
      parseFloat(getComputedStyle(field).fontSize))];
    return {
      sizes,
      ui:['header','.brand strong','#name','nav','[data-action=split]','#tools','#chinese',
        '#codehead','#location','#zoom','#range'].map(s=>[s,...box($(s))]),
      lines:lines.map(l=>[l.from,l.to,l.x,l.y,l.base,l.width,l.height]),
      english:english.map(metrics),chinese:chinese.map(metrics),
      math:[...document.querySelectorAll('math-field')].map(field=>[box(field),
        ...[...field.shadowRoot.querySelectorAll('.ML__base span')].filter(el=>
          !el.childElementCount&&el.textContent&&el.getBoundingClientRect().width).map(box)]),
      source:[...document.querySelectorAll('#source .cm-line')].map(box),
      sourceChars:[a,a+5,source.indexOf('中'),source.indexOf('英')].map(i=>folio.cm.coordsForChar(i)),
      linked:['#source','#stack'].map(id=>box($(id+' .folio-focus i'))),
      loaded:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family).sort(),
      sheet:$('#sheets canvas').toDataURL()
    };
  });
  layout.sheet=hash(layout.sheet);
  layout.fonts={};
  for(const s of ['.brand strong','#source .cm-activeLine','#paper-cjk-font']){
    const names=await faces('document.querySelector('+JSON.stringify(s)+')');
    assert.ok(names.length,'missing painted font '+s);
    layout.fonts[s]=names;
  }
  layout.fonts.math=await faces("document.querySelector('math-field').shadowRoot.querySelector('.ML__base')");
  layout.loaded=layout.loaded.map(f=>f.replaceAll('"',''));
  console.log('Rendered faces',layout.fonts,'paper',layout.sheet,'body',layout.sizes);

  // The textarea is only an IME sink. Check the actual preedit canvas and
  // the candidate anchor, then cancel without touching source or history.
  await page.evaluate(()=>{
    const pos=folio.model.source.indexOf('Vector');
    folio.select({anchor:pos,head:pos});
  });
  const compose=text=>send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  await compose('中文Ab');
  const preview=await page.evaluate(()=>{
    const {x,y,height}=document.querySelector('#input').getBoundingClientRect();
    return {x,y,height,sheet:document.querySelector('#sheets canvas').toDataURL()};
  });
  layout.preedit=[preview.x,preview.y,preview.height,hash(preview.sheet)];
  await compose('');
  assert.equal(await page.evaluate(()=>folio.model.source),source);

  // Locate an existing formula argument from the source, with a real
  // selection. Opening completion must leave the selected math untouched.
  await page.evaluate(()=>{
    const anchor=folio.model.source.indexOf('x^2');
    folio.select({anchor,head:anchor+1},false,false);
    folio.action('locate');
  });
  await page.waitForFunction(()=>{
    const field=document.querySelector('math-field');
    return field===document.activeElement&&field.selection.ranges.some(([a,b])=>a!==b);
  });
  await page.evaluate(()=>folio.action('palette'));
  await page.keyboard.type('frac');
  await page.locator('.folio-math-menu [data-command=frac]').waitFor();
  layout.selected=await page.evaluate(()=>{
    const $=selector=>document.querySelector(selector);
    const rect=r=>[r.x,r.y,r.width,r.height];
    const field=$('math-field'),menu=$('.folio-math-menu'),option=menu.querySelector('[data-command=frac]');
    const label=document.createRange();
    label.selectNodeContents(option.firstChild);
    return [field.selection.ranges,folio.model.selection,folio.cm.state.selection.toJSON(),
      ...[field,$('#stack .folio-focus i'),$('#source .folio-focus i'),menu,option].map(el=>rect(el.getBoundingClientRect())),
      rect(label.getBoundingClientRect())];
  });
  layout.fonts.command=await faces("document.querySelector('.folio-math-menu [data-command=frac]')");
  assert.ok(layout.fonts.command.length);
  console.log('Command menu',layout.fonts.command,layout.selected.at(-1));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>folio.model.source),source);
  assert.deepEqual(errors,[]);
  await page.close();
  return {control,layout};
}

try{
  const normal=await measure();
  // Pick replacements from actual platform faces, including on Linux CI.
  const {fixed,serif,sansSerif}=normal.control;
  const changed=await measure({standard:fixed.family,fixed:serif.family,
    serif:sansSerif.family,sansSerif:serif.family});
  for(const key of Object.keys(normal.control)){
    const a=normal.control[key],b=changed.control[key];
    assert.notEqual(a.family,b.family,key+' font unchanged');
    assert.notEqual(a.size,b.size,key+' size unchanged');
    assert.notEqual(a.width,b.width,key+' text width unchanged');
  }
  const differences=Object.keys(normal.layout).filter(k=>!isDeepStrictEqual(normal.layout[k],changed.layout[k]));
  for(const k of differences){
    const a=normal.layout[k],b=changed.layout[k];
    const i=Array.isArray(a)?a.findIndex((v,i)=>!isDeepStrictEqual(v,b[i])):-1;
    console.error(k,i<0?[a,b]:[i,a[i],b[i]]);
  }
  assert.deepEqual(differences,[],'Folio depends on browser defaults');
  const {loaded,fonts}=normal.layout;
  for(const family of ['Lineae Roman 12','Lineae Math Italic 12']){
    assert.ok(loaded.includes(family)&&fonts.math.includes(family),'missing rendered '+family);
  }
  assert.ok(loaded.includes('FandolSong')&&fonts['#paper-cjk-font'].some(f=>f.includes('FandolSong')),
    'default paper Chinese must use embedded FandolSong');
  const [size,...actual]=normal.layout.sizes;
  assert.deepEqual(actual.map(v=>v.toFixed(4)),actual.map(()=>size.toFixed(4)),'body and both equations must use layout.fontSize');
  console.log('Folio font isolation passed');
}finally{await browser.close();}
