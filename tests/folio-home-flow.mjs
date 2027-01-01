import assert from 'node:assert/strict';

export async function homeFlow(page,surface,native){
  const input=surface.locator('#input');
  const k=page.keyboard,press=key=>k.press(key);
  const value=()=>surface.locator('#source .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());

  const hostFrame=page.frame({url:/\/folio\/index\.html/});
  const settle=async()=>{
    if(!native)return;
    await hostFrame.waitForFunction(()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:30000});
    assert.ok(await input.isEnabled(),'lost native input');
  };
  const home=page.locator('header .home-ribbon[data-ribbon-page=home]');
  const control=en=>home.locator('button[data-en-title="'+en+'"]');
  const choose=async(name,option)=>{
    const owner=control(name);
    await owner.locator('..').locator('.rb-caret').click();
    await control(option).click();
    assert.ok(await control(option).isHidden());
  };
  // Observe the host buttons without launching a native directory picker.
  await page.evaluate(()=>{
    const targets=[];
    window.projectKeys=targets;
    window.addEventListener('click',e=>{
      if(!['project-new','project-open'].includes(e.target.id))return;
      e.stopImmediatePropagation();e.preventDefault();targets.push(e.target.id);
    },true);
  });
  await press('Control+Shift+n');
  await press('Control+Shift+o');
  assert.deepEqual(await page.evaluate(()=>window.projectKeys),['project-new','project-open']);
  await k.type('Beta');await press('Enter');await k.type('Alpha');
  await settle();
  const original=await value();
  await press('Control+i');
  assert.match(await value(),/\\noindent Alpha/);
  await press('Control+z');assert.equal(await value(),original);
  await press('Control+Alt+1');
  assert.match(await value(),/\\section\{Alpha\}/);
  await press('Control+e');await press('t');
  assert.match(await value(),/\\section\*\{Alpha\}/);
  await press('Control+z');await press('Control+z');assert.equal(await value(),original);
  await settle();
  await press('Shift+Home');
  await choose('Line spacing','1.5 lines');
  assert.match(await value(),/\\linespread\{1.5\}\\selectfont Alpha\\par/);
  await choose('Paragraph spacing','6pt before and after');
  assert.match(await value(),/\\vspace\*\{6pt\}/);
  await settle();
  await choose('Paragraph shading','Yellow');
  assert.match(await value(),/\\colorbox\{yellow\}/);
  await settle();
  await control('Paragraph borders').click();
  assert.match(await value(),/\\fbox\{\\parbox/);
  await settle();
  await press('End');await k.type('Z');
  assert.match(await value(),/AlphaZ/);
  for(let i=0;i<5;i++)await press('Control+z');
  assert.equal(await value(),original);
  await settle();
  await press('Shift+Control+Home');
  await choose('Sort','Sort alphabetically');
  assert.ok((await value()).includes('Alpha\n\nBeta'));
  await press('Control+z');assert.equal(await value(),original);
  await settle();
  await press('End');
  await choose('Bullets','Square bullet');
  await settle();
  assert.match(await value(),/\\labelitemi/);
  await press('Control+z');
  assert.equal(await value(),original);
  const modules=page.locator('[data-group="modules"]');
  await modules.click();
  await page.locator('[aria-controls=package-manager]').click();
  const dlg=page.locator('#package-manager');
  await dlg.waitFor();
  await dlg.getByText('Load package',{exact:true}).first().click();
  await dlg.locator('input[placeholder=geometry]').fill('booktabs');
  await dlg.getByText('Load selected package',{exact:true}).click();
  assert.ok((await value()).includes('\\usepackage{booktabs}'),await dlg.innerText());
  await press('Escape');await dlg.waitFor({state:'hidden'});
  await input.focus();await press('Control+z');
  assert.equal(await value(),original);
  await press('Control+Shift+z');await settle();
  assert.ok((await value()).includes('\\usepackage{booktabs}'));
  await press('Control+z');
  assert.equal(await value(),original);

  await page.locator('[data-group=home]').click();
  await input.focus();await press('End');
  await press('Shift+Home');await press('Control+b');
  assert.match(await value(),/\\textbf\{Beta\}/);
  const bold=await value();
  // Exercise both clipboard types on the real foreground editor. Plain
  // system reads elsewhere in the desktop suite must remain text-only.
  await input.evaluate(()=>{
    let item;
    navigator.clipboard.write=async items=>{item=items[0];};
    navigator.clipboard.read=async()=>[item];
  });
  await control('Copy').click();
  await press('ArrowDown');await press('End');
  for(const mode of ['Keep source formatting','Merge formatting','Keep text only']){
    await choose('Paste',mode);
    const pasted=mode==='Keep text only'?'AlphaBeta':'Alpha\\textbf{Beta}';
    await hostFrame.waitForFunction(text=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString().includes(text),pasted,{timeout:3000});
    await press('Control+z');
    assert.equal(await value(),bold);
  }
  await settle();
  await press('Control+End');await press('Control+Shift+Home');
  await control('Copy').click();
  await press('Control+End');
  await choose('Paste','Keep source formatting');
  await hostFrame.waitForFunction(()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString()
    .includes('Alpha\\textbf{Beta}'),null,{timeout:4000});
  await press('Control+z');
  assert.equal(await value(),bold);
  await settle();
  await press('ArrowUp');await press('End');await press('Shift+Home');
  const painter=control('Format painter');
  await painter.click();
  assert.equal(await painter.getAttribute('aria-pressed'),'true');
  await press('ArrowDown');await press('End');await press('Shift+Home');
  assert.match(await value(),/\\textbf\{Alpha\}/);
  assert.equal(await painter.getAttribute('aria-pressed'),'false');
  await press('Control+z');await press('Control+z');
  assert.equal(await value(),original);
  await settle();await press('End');
  await press('Backquote');await k.type('abc');await press('Backquote');await k.type('X');
  assert.match(await value(),/\\texttt\{abc\}X/);
  await press('Backquote');await press('Backquote');
  assert.ok((await value()).includes('X'+String.fromCharCode(96)));
  await press('Backquote');
  const code=surface.locator('dialog[data-kind=codeBlock] textarea');
  await code.waitFor();
  assert.equal(await code.inputValue(),'');
  const language=surface.locator('dialog[data-kind=codeBlock] input[name=language]');
  await language.fill('Python');
  await code.focus();
  await k.type('if (');
  assert.equal(await code.inputValue(),'if ()');
  await k.type('x):');
  await press('Enter');
  assert.equal(await code.inputValue(),'if (x):\n    ');
  await k.type('pass');
  await press('Control+/');
  assert.match(await code.inputValue(),/# ?pass/);
  await press('Control+Enter');await settle();
  assert.match(await value(),/\\begin\{lstlisting\}\[language=Python\]/);
  await press('Control+z');await settle();
  await press('Control+e');await press('Shift+l');
  await code.waitFor({timeout:3000});
  assert.equal(await language.evaluate(el=>el.ownerDocument.activeElement===el),true);
  await press('Escape');
  await press('Backquote');await press('Backquote');await press('Backquote');
  await code.waitFor({timeout:3000});
  await k.type('f(x) = '+String.fromCharCode(96)+'#_$');await press('Control+Enter');
  await settle();
  assert.ok((await value()).includes('\\begin{verbatim}\nf(x) = '+String.fromCharCode(96)+'#_$\n\\end{verbatim}'));
  await press('Control+z');
  assert.ok(!(await value()).includes('\\begin{verbatim}'));
  await press('Control+Shift+z');
  assert.ok((await value()).includes('\\begin{verbatim}'));

  await press('Control+z');await settle();
  await press('Control+End');await press('Enter');
  await k.type('Mixed');await press('$');await k.type('x+1');
  await press('Control+Shift+j');await k.type('end');await settle();
  const mixed=await value();
  assert.ok(mixed.includes('Mixed$x+1$end'));
  await press('Shift+Home');
  await page.locator('[data-group=home]').click();
  await control('Copy').click();
  await press('End');
  await choose('Paste','Keep source formatting');
  await hostFrame.waitForFunction(()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString()
    .includes('Mixed$x+1$endMixed$x+1$end'),null,{timeout:4000});
  await settle();
  await press('Control+z');
  assert.equal(await value(),mixed);
}
