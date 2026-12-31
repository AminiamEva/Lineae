// Run inside the real Lineae shell with tests/folio-desktop-browser.mjs --ribbon.
import assert from 'node:assert/strict';

// Capture command metadata only. A disabled control can be correct for a
// given selection. These snapshots are an inventory, not a parity score.
async function inventory(page){
  return page.evaluate(()=>{
    const nav=document.querySelector('.ribbon-tabs');
    const panels=document.querySelectorAll('.ribbon > .tools');
    if(panels.length!==nav.querySelectorAll('[data-group]').length)
      throw Error('Expected one control panel per ribbon tab');
    return Object.fromEntries([...nav.querySelectorAll('[data-group]')].map((tab,i)=>{
      const controls=[...panels[i].querySelectorAll('button,select,input')].filter(el=>!el.classList.contains('ribbon-group-toggle'));
      return [tab.dataset.group,controls.map(el=>{
        const d=el.dataset;
        return {group:el.closest('[data-ribbon-group]')?.dataset.ribbonGroup,
          command:d.sourceAction||d.formatAttribute||d.documentAction||d.shortcut||d.style||d.tool||el.id||undefined,
          title:d.enTitle||el.getAttribute('aria-label')||d.zhTitle||el.title||undefined,
          disabled:el.matches(':disabled'),pressed:el.getAttribute('aria-pressed')??undefined};
      })];
    }));
  });
}

export async function verifyRibbon({page,surface,button,input,native}){
  const key=page.keyboard;
  const frame=page.frame({url:/\/folio\/index\.html/});
  const read=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
  const ready=async()=>{
    if(native)await frame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:100000});
  };
  const emptyGrid=async()=>{
    if(native)await frame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='Draft · empty object',null,{timeout:30000});
  };
  const tab=name=>page.locator('[data-group="'+name+'"]').click();
  const command=name=>page.locator('header [data-source-action="'+name+'"]:visible').click();
  const undo=async expected=>{
    await tab('home');await command('↶');
    assert.equal(await read(),expected);
  };
  const initial=await read();
  const hostSource=await page.locator('#folio-workspace').evaluate(el=>el.folioHost.data.source);
  assert.ok(hostSource.includes('\r\n'),'the Beta bridge receives the authored CRLF bytes');
  assert.equal(initial.split('Same，目标！').length-1,native?4:46);
  if(!native)assert.ok(await surface.locator('#sheets canvas').count()>1,'the duplicate-target fixture crosses a page');
  await key.insertText('中文，English！');
  const punctuation=initial.replace('\\strut{}','中文，English！');
  assert.equal(await read(),punctuation);
  await undo(initial);await command('↷');assert.equal(await read(),punctuation);await undo(initial);
  await key.insertText('A  B');
  const spaced=initial.replace('\\strut{}','A\\space{}\\space{}B');
  assert.equal(await read(),spaced);await undo(initial);
  await input.focus();await key.press('Control+End');await key.press('Control+Shift+ArrowLeft');
  const last=initial.lastIndexOf('B');
  await key.insertText('终');
  const repeated=initial.slice(0,last)+'终'+initial.slice(last+1);
  assert.equal(await read(),repeated,'only the last repeated paragraph changes');
  assert.equal((await read()).split('Same，目标！').length-1,native?4:46);
  await undo(initial);
  const minimal='\\documentclass{article}\n\\begin{document}\n\\strut{}\n\\end{document}\n';
  await page.locator('[data-source-mode=source]').click();
  await surface.locator('#source .cm-content').click();
  await key.press('Control+a');await key.insertText(minimal);
  assert.equal(await read(),minimal,'whole-document Source input keeps the local line-ending map');
  await page.locator('[data-source-mode=body]').click();
  await frame.waitForFunction(()=>{const el=document.querySelector('#input');return !el.disabled&&!el.readOnly;});
  await input.focus();await key.press('Control+Home');
  console.log('CRLF, mixed punctuation, repeated spaces, duplicate targets and cross-page editing');
  await key.type('Visible text');
  await ready();
  let base=await read();
  const states={caret:await inventory(page)};
  if(!process.argv.includes('--image-only')){
  for(const kind of ['theorem','proof','lemma','definition']){
    await tab('insert');await command(kind);
    assert.ok((await read()).includes('\\begin{'+kind+'}\nVisible text\n\\end{'+kind+'}'),kind);
    await ready();await undo(base);await ready();await input.focus();
  }
  await key.press('End');await key.press('Control+Shift+ArrowLeft');
  states.selection=await inventory(page);
  // Keep the platform clipboard untouched. A delayed paste belongs to
  // the selection at invocation, even if only the caret subsequently moves.
  await frame.evaluate(()=>{
    window.pasteValues=['甲，乙！A  B\nC&D','Again  B'];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{window.copied=text;},
      readText:()=>window.pasteValues.length?Promise.resolve(window.pasteValues.shift()):
        new Promise(resolve=>{window.completePaste=()=>resolve('obsolete');})
    }});
  });
  const home=name=>page.locator('header [data-en-title="'+name+'"]:visible').first().click();
  const selectText=async()=>{
    await ready();
    await input.focus();await key.press('End');await key.press('Control+Shift+ArrowLeft');
  };
  const color=page.locator('header .color-control:visible');
  const swatch=name=>page.locator('.color-popover [data-color="'+name+'"]:visible').click();
  await home('Copy');
  await frame.waitForFunction(()=>window.copied==='text');
  assert.equal(await frame.evaluate(()=>window.copied),'text');
  await home('Paste');
  const firstPaste=base.replace('text','甲，乙！A\\space{}\\space{}B\n\nC\\&D');
  assert.equal(await read(),firstPaste,'plain paste preserves punctuation, repeated spaces and escaping');
  await key.press('Control+s');
  await page.waitForFunction(s=>window.saved===s,firstPaste.replaceAll('\n','\r\n'));
  await home('Paste');
  const secondPaste=firstPaste.replace('C\\&D','C\\&DAgain\\space{}\\space{}B');
  assert.equal(await read(),secondPaste,'the second paste advances from the visible caret');
  for(const mode of ['source','split','body']){
    await page.locator('[data-source-mode='+mode+']').click();
    assert.equal(await read(),secondPaste,'paste survives Source and paper round trips');
  }
  await undo(firstPaste);await undo(base);
  await command('↷');assert.equal(await read(),firstPaste);
  await command('↷');assert.equal(await read(),secondPaste);
  await undo(firstPaste);await undo(base);
  console.log('Repeated paste, Source round trips and independent undo/redo');
  await home('Paste');
  await frame.waitForFunction(()=>!!window.completePaste);
  await key.press('ArrowLeft');
  await frame.evaluate(()=>window.completePaste());
  assert.equal(await read(),base);
  const font=page.locator('select[data-format-attribute=fontFamily]:visible');
  for(const [value,commandName] of [['Georgia','textrm'],['Arial','textsf'],['Courier New','texttt']]){
    await selectText();await font.selectOption(value);
    assert.match(await read(),new RegExp('\\\\'+commandName+'\\{text\\}'));
    await undo(base);
  }
  await selectText();await color.click();
  await key.press('ArrowLeft');await swatch('blue');
  assert.equal(await read(),base,'a stale color callback must not edit the new selection');
  await selectText();await color.click();await swatch('red');
  const red=await read();
  assert.match(red,/\\textcolor\{red\}\{text\}/);
  assert.equal(await color.locator('span').evaluate(el=>el.style.borderBottomColor),'rgb(255, 0, 0)');
  await ready();await input.focus();await key.press('ArrowLeft');await key.press('ArrowRight');
  assert.equal(await color.locator('span').evaluate(el=>el.style.borderBottomColor),'rgb(255, 0, 0)');
  await selectText();
  await color.click();await page.locator('.color-popover-auto:visible').click();
  base=red.replace('\\textcolor{red}{text}','text');
  assert.equal(await read(),base);
  await undo(red);await command('↷');
  assert.equal(await read(),base);
  await selectText();await color.click();
  await page.locator('.color-popover input[type=color]').evaluate(el=>{
    el.value='#12ab34';el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.match(await read(),/\\textcolor\[HTML\]\{12AB34\}\{text\}/);
  await undo(base);
  await selectText();await home('Text highlight');await swatch('yellow');
  const highlighted=await read();
  assert.match(highlighted,/\{\\sethlcolor\{yellow\}\\hl\{text\}\}/);
  assert.equal(await page.locator('header [data-en-title="Text highlight"]:visible').getAttribute('aria-pressed'),'true');
  await home('Text highlight');await page.locator('.color-popover-auto:visible').click();
  base=highlighted.replace('{\\sethlcolor{yellow}\\hl{text}}','text');
  assert.equal(await read(),base);
  await undo(highlighted);await command('↷');
  assert.equal(await read(),base);
  await selectText();await home('Text highlight');
  await page.locator('.color-popover input[type=color]').evaluate(el=>{
    el.value='#12ab34';el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.match(await read(),/\{\\definecolor\{lineaehl\}\{HTML\}\{12AB34\}\\sethlcolor\{lineaehl\}\\hl\{text\}\}/);
  await undo(base);
  await input.focus();await key.press('End');await home('Text highlight');await swatch('yellow');
  await key.type('!');
  assert.match(await read(),/\{\\sethlcolor\{yellow\}\\hl\{!\}\}/);
  await undo(base);
  await selectText();await home('Bold');
  const formatted=await read();
  assert.match(formatted,/\\textbf\{text\}/);
  assert.equal(await page.locator('header [data-en-title="Bold"]:visible').getAttribute('aria-pressed'),'true');
  await home('Clear formatting');
  assert.equal(await read(),base);
  await undo(formatted);await command('↷');
  assert.equal(await read(),base);
  await input.focus();await key.press('End');await home('Bullets');
  const bulleted=await read();
  assert.match(bulleted,/\\begin\{itemize\}[\s\S]*\\item Visible text/);
  await home('Numbering');
  const numbered=await read();
  assert.match(numbered,/\\begin\{enumerate\}[\s\S]*\\item Visible text/);
  await undo(bulleted);await command('↷');
  assert.equal(await read(),numbered);
  await undo(bulleted);await undo(base);
  await input.focus();await key.press('Home');await home('Increase indent');
  const indented=await read();
  assert.equal(indented,base.replace('Visible text','\\space{}\\space{}\\space{}\\space{}Visible text'));
  await home('Decrease indent');assert.equal(await read(),base);
  await undo(indented);await command('↷');
  assert.equal(await read(),base);
  const language=async value=>page.locator('#language').evaluate((el,next)=>{
    el.value=next;el.dispatchEvent(new Event('change',{bubbles:true}));
  },value);
  await language('zh-CN');
  await selectText();await color.click();await swatch('blue');
  assert.match(await read(),/\\textcolor\{blue\}\{text\}/);
  await undo(base);
  await language('en');
  console.log('Font families, text colors, soul highlights, stale palette, clear formatting, lists and indent');
  await selectText();
  const size=page.locator('select[data-format-attribute=fontSize]:visible');
  await size.selectOption('14pt');
  assert.match(await read(),/\\fontsize\{14pt\}.*text\}/);
  await undo(base);
  await input.focus();await key.press('End');
  await tab('reference');
  await command('ref');
  await surface.locator('dialog input[name=key]').fill('fig:demo');
  await key.press('Enter');
  assert.ok((await read()).includes('\\ref{fig:demo}'));
  await undo(base);
  for(const field of ['title','author','date']){
    await ready();await input.focus();await key.press('End');
    await tab('reference');await command(field);
    await surface.locator('dialog textarea[name=text]').fill('Test value');
    await surface.locator('dialog button[type=submit]').click();
    assert.ok((await read()).includes('\\'+field+'{Test value}'));
    await undo(base);
  }
  console.log('Host size picker, reference and metadata dialogs and exact undo');
  await ready();await input.focus();await key.press('End');
  await tab('insert');await command('▦');
  await page.locator('[data-rows="2"][data-cols="3"]:visible').first().click();
  await emptyGrid();
  const picked=await read();
  assert.match(picked,/\{tabular\}\{ccc\}\n\\toprule[\s\S]*\\midrule[\s\S]*\\bottomrule/,
    'the original size picker keeps its requested dimensions and booktabs defaults');
  await undo(base);await input.focus();await key.press('End');
  await key.press('Control+Shift+6');
  await emptyGrid();
  const table=await read();
  assert.ok(table.includes('\\begin{tabular}{cc}\n\\toprule\n & \\\\\n\\midrule\n & \\\\\n\\bottomrule\n\\end{tabular}'),
    'Mod+Shift+6 inserts the original 2×2 booktabs table without a header');
  states.table=await inventory(page);
  assert.equal(await page.locator('[data-group=table]').getAttribute('aria-pressed'),'true');
  const appearance=async(name,section)=>{
    let control=page.locator('input[data-folio-action="'+name+'"]:visible');
    if(!await control.count()){
      let toggle=page.locator('[data-ribbon-group="'+section+'"] .ribbon-group-toggle:visible');
      if(!await toggle.count())await tab('table');
      control=page.locator('input[data-folio-action="'+name+'"]:visible');
      toggle=page.locator('[data-ribbon-group="'+section+'"] .ribbon-group-toggle:visible');
      if(!await control.count())await toggle.click();
      control=page.locator('input[data-folio-action="'+name+'"]:visible');
    }
    await control.click();
    return control;
  };
  if(!native){
    await appearance('tableCaptionEnabled','table-caption');
    const withCaption=await read();
    assert.ok(withCaption.includes('\\caption{}'));
    await appearance('tableCaption','table-caption');
    const field=page.locator('input[data-folio-action="tableCaption"]:visible');
    await field.fill('Results $x$');
    await field.press('Tab');
    assert.equal(await read(),withCaption.replace('\\caption{}','\\caption{Results $x$}'));
    await undo(withCaption);await undo(table);await tab('table');
  }
  const left=page.locator('input[data-table-rule=leftRule]:visible');
  if(!await left.count())await page.locator('[data-ribbon-group=table-rules] .ribbon-group-toggle:visible').click();
  await left.check();
  assert.equal(await read(),table.replace('{cc}','{|cc}'));
  await undo(table);await tab('table');
  console.log('Table border change and source-exact undo');
  let control=await appearance('verticalFirstRow','table-rules');
  assert.equal(await control.isChecked(),false);
  const wrapped=await read();
  assert.equal(wrapped.match(/\\multicolumn\{1\}\{c\}\{\}/g)?.length,2);
  await input.focus();await key.insertText('甲');
  assert.match(await read(),/\\multicolumn\{1\}\{c\}\{甲\}/,'wrapped first-row cells remain editable');
  await undo(wrapped);
  control=await appearance('fitPage','table-size');
  assert.equal(await control.isChecked(),true);
  const fittedDefault=await read();
  assert.equal(fittedDefault.match(/>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}/g)?.length,4,
    'fit updates both column declarations and first-row overrides');
  await command('右');
  const alignedDefault=await read();
  assert.match(alignedDefault,/\{tabular\}\{>\{\\raggedleft\\arraybackslash\}p\{[\d.]+pt\}>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}\}/);
  assert.match(alignedDefault,/\\multicolumn\{1\}\{>\{\\raggedleft\\arraybackslash\}p\{[\d.]+pt\}\}\{\}/);
  await undo(fittedDefault);await command('↷');assert.equal(await read(),alignedDefault);
  control=await appearance('fitPage','table-size');
  assert.equal(await control.isChecked(),false);
  const unfittedDefault=await read();
  assert.match(unfittedDefault,/\{tabular\}\{rc\}/);
  assert.match(unfittedDefault,/\\multicolumn\{1\}\{r\}\{\}\s*&\s*\\multicolumn\{1\}\{c\}\{\}/);
  await undo(alignedDefault);await command('↷');assert.equal(await read(),unfittedDefault);
  control=await appearance('verticalFirstRow','table-rules');
  assert.equal(await control.isChecked(),true);
  const plainDefault=await read();
  assert.ok(!plainDefault.includes('\\multicolumn'));
  assert.match(plainDefault,/\{tabular\}\{rc\}/);
  await undo(unfittedDefault);await command('↷');assert.equal(await read(),plainDefault);
  console.log('Default booktabs, editable first-row overrides, fit-page alignment and exact history');

  const grid='\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n'+
    '\\begin{tabular}{|l|c|r|}\n\\toprule\nA & B & C \\\\\n\\midrule\nD & E & F \\\\\n\\bottomrule\n\\end{tabular}\n\\end{document}\n';
  await page.locator('[data-source-mode=source]').click();
  await surface.locator('#source .cm-content').click();
  await key.press('Control+a');await key.insertText(grid);
  await ready();
  await page.locator('[data-source-mode=body]').click();
  await frame.waitForFunction(()=>{const el=document.querySelector('#input');return !el.disabled&&!el.readOnly;});
  await input.focus();await key.press('Control+Home');
  control=await appearance('fitPage','table-size');
  assert.equal(await control.isChecked(),true);
  const fittedGrid=await read();
  assert.match(fittedGrid,/\{tabular\}\{\|p\{[\d.]+pt\}\|>\{\\centering\\arraybackslash\}p\{[\d.]+pt\}\|>\{\\raggedleft\\arraybackslash\}p\{[\d.]+pt\}\|\}/,
    'fit preserves every vertical rule and all three column alignments');
  await command('＋ Column');await emptyGrid();
  assert.match(await read(),/A\s+&\s+& B & C/);
  await command('－ Column');assert.equal(await read(),fittedGrid);
  await command('＋ Row');await emptyGrid();
  assert.match(await read(),/A & B & C \\\\\n\s*&\s*&\s*\\\\/);
  await command('－ Row');assert.equal(await read(),fittedGrid);
  await input.focus();await key.press('Control+Home');
  for(let i=0;i<5;i++)await key.press('Tab');
  await key.press('Tab');
  const addedRow=await read();
  assert.match(addedRow,/F \\\\\n\s*&\s*&\s*\\\\/,'Tab in the last cell adds a row');
  await key.insertText('G');assert.match(await read(),/G\s*&\s*&\s*\\\\/);
  await undo(addedRow);await undo(fittedGrid);await command('↷');assert.equal(await read(),addedRow);
  control=await appearance('verticalFirstRow','table-rules');
  assert.equal(await control.isChecked(),false);
  const wrappedGrid=await read();
  assert.equal(wrappedGrid.match(/\\multicolumn\{1\}/g)?.length,3);
  await input.focus();await key.press('Control+Home');await key.insertText('甲');
  assert.match(await read(),/\\multicolumn\{1\}\{p\{[\d.]+pt\}\}\{甲A\}/);
  await undo(wrappedGrid);
  await tab('table');await command('右');
  const alignedGrid=await read();
  assert.match(alignedGrid,/\\multicolumn\{1\}\{>\{\\raggedleft\\arraybackslash\}p\{[\d.]+pt\}\}\{A\}/);
  await undo(wrappedGrid);await command('↷');assert.equal(await read(),alignedGrid);
  for(const mode of ['source','split','body']){
    await page.locator('[data-source-mode='+mode+']').click();
    assert.equal(await read(),alignedGrid,'table operations survive Source and paper round trips');
  }
  await input.focus();await key.press('Control+s');
  await page.waitForFunction(s=>window.saved===s,alignedGrid.replaceAll('\n','\r\n'));
  console.log('Vertical rules, row/column insertion and deletion, last-cell Tab, Source round trips and CRLF save');

  await page.locator('[data-source-mode=source]').click();
  await surface.locator('#source .cm-content').click();
  await key.press('Control+a');await key.insertText(base);
  await ready();
  await page.locator('[data-source-mode=body]').click();
  await frame.waitForFunction(()=>{const el=document.querySelector('#input');return !el.disabled&&!el.readOnly;});
  }
  await ready();await input.focus();await key.press('End');
  await tab('insert');
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),command('figure')]);
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=140;c.height=44;
    c.getContext('2d').fillRect(0,0,c.width,c.height);
    return c.toDataURL().split(',')[1];
  });
  await chooser.setFiles({name:'ribbon.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await frame.waitForFunction(()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString().includes('ribbon.png'));
  await ready();
  const inserted=await read();
  const panel=page.locator('[data-group=image]');
  await panel.waitFor();
  await page.waitForFunction(()=>window.folioState?.graphicNaturalWidth===140&&window.folioState?.graphicNaturalHeight===44);
  const width=page.locator('input[aria-label=Width]:visible');
  const widthUnit=page.locator('select[aria-label="Width unit"]:visible');
  const height=page.locator('input[aria-label=Height]:visible');
  const heightUnit=page.locator('select[aria-label="Height unit"]:visible');
  const scale=page.locator('input[aria-label=Scale]:visible');
  const keep=page.locator('.image-check input[type=checkbox]:visible').first();
  const replaceButton=page.getByRole('button',{name:'Replace image',exact:true});
  assert.equal(await width.inputValue(),'0.48');
  states.image=await inventory(page);
  assert.ok(states.image.home.some(c=>c.command==='B'&&c.disabled));
  assert.ok(states.image.math.every(c=>c.disabled));
  assert.ok(states.caret.home.some(c=>c.command==='B'&&!c.disabled));
  const supported=new Set(['Width','Width unit','Height','Height unit','Scale','Rotation','Origin','Flip horizontal','Flip vertical','Crop image']);
  for(const control of states.image.image)
    if(control.title&&!supported.has(control.title))assert.ok(control.disabled,control.title+' must not reach the parked editor');
  if(process.argv.includes('--inventory')){
    const {mkdir,writeFile}=await import('node:fs/promises');
    await mkdir('test-results',{recursive:true});
    await writeFile('test-results/folio-v04-'+(native?'native':'draft')+'.json',JSON.stringify(states,null,2)+'\n');
  }
  const handles=frame.locator('.resize-handle:visible');
  for(const [selector,value,pattern] of [
    ['input[aria-label="Rotation"]','35',/angle=35/],
    ['select[aria-label="Origin"]','lt',/origin=lt/],
    ['.image-flips button:first-child',null,/\\reflectbox\{\\includegraphics/],
    ['.image-flips button:last-child',null,/\\scalebox\{1\}\[-1\]\{\\includegraphics/]
  ]){
    await tab('image');
    const control=page.locator(selector+':visible');
    if(value===null)await control.click();
    else if(selector.startsWith('select'))await control.selectOption(value);
    else await control.fill(value);
    assert.match(await read(),pattern);
    await ready();
    assert.equal(await handles.count(),8,selector);
    await undo(inserted);await ready();
  }
  console.log('Rotation, origin and both reflection wrappers stay selectable through undo');
  await tab('image');
  const spacing=page.locator('[data-image-spacing=intextsep]:visible');
  if(!await spacing.count())await page.locator('[data-ribbon-group=image-spacing] .ribbon-group-toggle:visible').click();
  await spacing.fill('17');await spacing.press('Tab');
  assert.ok((await read()).includes('\\setlength{\\intextsep}{17pt}'));
  await ready();await undo(inserted);await ready();
  console.log('Global image spacing and exact undo passed');
  await tab('image');
  const useFigure=page.locator('input[data-graphic-capability=canFloat]:visible');
  if(!await useFigure.count())await page.locator('[data-ribbon-group=image-layout] .ribbon-group-toggle:visible').click();
  await useFigure.check();
  assert.ok((await read()).includes('\\begin{figure}[tbp]'));
  await ready();
  assert.equal(await handles.count(),8,'floating image can still be selected');
  await undo(inserted);await ready();await tab('image');
  const crop=page.locator('.image-crop-button:visible');
  const cropLayer=page.locator('dialog.folio-crop[open]');
  async function openCrop(){
    if(!await crop.count())await page.locator('[data-ribbon-group=image-appearance] .ribbon-group-toggle').click();
    await crop.click();
  }
  await openCrop();await cropLayer.waitFor({timeout:5000});
  await page.keyboard.press('Escape');
  await cropLayer.waitFor({state:'detached'});
  assert.equal(await read(),inserted);
  await openCrop();
  const edge=await cropLayer.locator('[data-crop-dir=w]').boundingBox();
  await page.mouse.move(edge.x+4,edge.y+4);await page.mouse.down();
  await page.mouse.move(edge.x+70,edge.y+4,{steps:4});await page.mouse.up();
  await cropLayer.locator('.image-crop-apply').click();
  assert.match(await read(),/trim=[1-9][\d.]*bp/);
  assert.match(await read(),/clip/);
  await ready();
  assert.equal(await handles.count(),8,'cropped bitmap remains editable');
  await undo(inserted);await ready();await tab('image');
  console.log('Crop Escape, drag, apply, handles and exact undo passed');
  await width.fill('0.42');
  if(native){
    assert.equal(await handles.count(),8);
    assert.equal(await frame.locator('.rendering-sheet').count(),0);
    assert.ok(await width.evaluate(el=>document.activeElement===el));
  }
  const syncedHeight=await height.inputValue(),syncedHeightUnit=await heightUnit.inputValue();
  const syncedScale=String(Number(await scale.inputValue())/100);
  assert.ok(syncedHeight&&syncedScale!=='1','loaded bitmap metrics drive aspect-ratio synchronization');
  const resized=inserted.replace('width=0.48\\textwidth',
    'width=0.42\\textwidth,scale='+syncedScale+',height='+syncedHeight+syncedHeightUnit);
  assert.notEqual(resized,inserted);
  assert.equal(await read(),resized);
  assert.equal(await button.getAttribute('aria-checked'),'true');
  await ready();
  await undo(inserted);
  await command('↷');
  assert.equal(await read(),resized);
  console.log('Loaded image metrics synchronize width, height and scale with exact undo/redo');

  await tab('image');await keep.uncheck();
  let current=resized.replace(']{ribbon.png}',',keepaspectratio=false]{ribbon.png}');
  assert.equal(await read(),current);
  assert.equal(await keep.isChecked(),false,'unchecking an implicit aspect default persists as an explicit false key');
  await undo(resized);await command('↷');assert.equal(await read(),current);
  await tab('image');await widthUnit.selectOption('cm');
  let next=current.replace('width=0.42\\textwidth','width=0.42cm');
  assert.equal(await read(),next);current=next;
  await width.fill('3');next=current.replace('width=0.42cm','width=3cm');
  assert.equal(await read(),next);current=next;
  await width.fill('0.5');await widthUnit.selectOption('\\linewidth');
  next=current.replace('width=3cm','width=0.5\\linewidth');
  assert.equal(await read(),next);current=next;
  const oldHeight=await height.inputValue()+await heightUnit.inputValue();
  await heightUnit.selectOption('mm');
  next=current.replace('height='+oldHeight,'height='+await height.inputValue()+'mm');
  assert.equal(await read(),next);current=next;
  await height.fill('22');next=current.replace(/height=[^,\]]+/,'height=22mm');
  assert.equal(await read(),next);current=next;
  const oldScale=await scale.inputValue();
  await scale.fill('75');next=current.replace('scale='+String(Number(oldScale)/100),'scale=0.75');
  assert.equal(await read(),next);current=next;
  await keep.check();next=current.replace('keepaspectratio=false','keepaspectratio');
  assert.equal(await read(),next);current=next;
  const aspectDisabled=current.replace('keepaspectratio','keepaspectratio=false');
  await undo(aspectDisabled);await command('↷');assert.equal(await read(),current);
  await input.focus();await key.press('Control+z');assert.equal(await read(),aspectDisabled);
  await key.press('Control+Shift+z');assert.equal(await read(),current);
  console.log('Dimension units, independent scale, aspect checkbox and keyboard history passed');

  const chooseReplacement=async()=>{
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),replaceButton.click()]);
    return chooser;
  };
  const file=name=>({name,mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await tab('image');let replacementChooser=await chooseReplacement();
  await replacementChooser.setFiles(file('replacement.png'));
  await frame.waitForFunction(()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString().includes('replacement.png'));
  const replaced=current.replace('{ribbon.png}','{replacement.png}');
  assert.equal(await read(),replaced,'replacement changes only the bound path and preserves all options and the wrapper');
  await ready();await undo(current);await command('↷');assert.equal(await read(),replaced);

  await ready();await tab('image');replacementChooser=await chooseReplacement();
  await undo(current);await replacementChooser.setFiles(file('stale-undo.png'));
  assert.equal(await read(),current,'a file chosen after undo cannot write the restored revision');
  await command('↷');assert.equal(await read(),replaced);

  await ready();await tab('image');replacementChooser=await chooseReplacement();
  await surface.locator('#upload').evaluate(el=>el.dispatchEvent(new Event('cancel')));
  assert.equal(await read(),replaced,'cancelling replacement leaves source untouched');
  replacementChooser=await chooseReplacement();
  await input.focus();await key.press('Control+Home');
  await page.waitForFunction(()=>!window.folioState.graphic);
  await replacementChooser.setFiles(file('stale-selection.png'));
  assert.equal(await read(),replaced,'a file chosen after changing the selection cannot replace the old graphic');
  for(const mode of ['source','split','body']){
    await page.locator('[data-source-mode='+mode+']').click();
    assert.equal(await read(),replaced,'image properties and replacement survive Source and paper round trips');
  }
  await input.focus();await key.press('Control+s');
  await page.waitForFunction(s=>window.saved===s,replaced.replaceAll('\n','\r\n'));
  await button.click();
  await page.locator('#folio-workspace').waitFor({state:'detached'});
  const rich=page.locator('#editor .ProseMirror').first();
  await rich.getByText('Visible text',{exact:false}).first().click();
  await panel.waitFor({state:'hidden'});
  assert.equal(await button.getAttribute('aria-checked'),'false');
  console.log('Image replacement, cancellation, stale pickers, Source round trips, CRLF save and release passed');
}
