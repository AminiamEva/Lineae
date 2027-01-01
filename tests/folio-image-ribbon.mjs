import assert from 'node:assert/strict';

// node tests/folio-desktop-browser.mjs --native --image
export async function imageRibbon(page,surface,plot){
  await page.setViewportSize({width:2100,height:900});
  const editor=surface.locator('#source .cm-content');
  const read=()=>editor.evaluate(el=>el.cmView.view.state.doc.toString());
  const settled=async()=>{
    try{
      await page.frame({url:/\/folio\/index\.html/}).waitForFunction(
        ()=>document.querySelector('#typesetter').textContent==='LuaLaTeX',null,{timeout:65000});
    }catch(error){
      const status=await surface.locator('#typesetter').evaluate(el=>[el.textContent,el.title]);
      throw new Error([status,await surface.locator('#message').textContent(),await read()].join('\n'),{cause:error});
    }
  };
  const panel=page.locator('.image-tools');
  const input=surface.locator('#input');
  const fill=async(name,value)=>{
    const field=panel.locator('[aria-label="'+name+'"]');
    await field.fill(value);
    await field.press('Tab');
  };
  // Complete a previous native revision while the next field contains
  // uncommitted input. The focused field, its caret and source must survive.
  const fillDuringLayout=async(trigger,field,value)=>{
    await page.evaluate(()=>{window.holdUpdate=true;window.resumeUpdate=null;});
    await trigger();
    await page.waitForFunction(()=>!!window.resumeUpdate);
    const before=await read();
    await field.fill(value);
    await page.evaluate(()=>window.resumeUpdate());
    await settled();
    assert.equal(await field.evaluate(el=>el===document.activeElement),true);
    assert.equal(await field.inputValue(),value);
    assert.equal(await field.evaluate(el=>el.selectionStart),value.length);
    assert.equal(await read(),before);
    await field.press('Tab');
  };
  await input.focus();
  await page.keyboard.type('Plot');
  await page.keyboard.press('Enter');
  await surface.locator('#upload').setInputFiles({name:'plot.png',mimeType:'image/png',buffer:plot});
  await panel.waitFor();
  const inserted=await read();
  await settled();
  const crop=panel.getByLabel('Crop image');
  await crop.click();
  const layer=surface.locator('.image-crop-layer');
  const handle=layer.locator('[data-crop-dir=w]');
  const drag=async()=>{
    const h=await handle.boundingBox();
    const width=(await layer.boundingBox()).width;
    await page.mouse.move(h.x+h.width/2,h.y+h.height/2);
    await page.mouse.down();
    await page.mouse.move(h.x+h.width/2+width*.2,h.y+h.height/2,{steps:6});
    await page.mouse.up();
  };
  const original=await read();
  const resize=async(dir,cancel=false)=>{
    const knob=surface.locator('[data-image-resize='+dir+']');
    const before=await read();
    const box=()=>surface.locator('#sheets canvas').first().evaluate(el=>{
      const l=el.state.layout,cell=l.objects.find(c=>c.atom.type==='image'),view=l.views[0];
      return {height:cell.height*el.getBoundingClientRect().height/view.height,width:cell.width*el.getBoundingClientRect().width/view.width};
    });
    const old=await box();
    await knob.scrollIntoViewIfNeeded();
    const h=await knob.boundingBox();
    const x=h.x+h.width/2,y=h.y+h.height/2;
    const dx=dir.includes('e')?-7:dir.includes('w')?7:0;
    const dy=dir.includes('n')?7:dir.includes('s')?-7:0;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:4});
    assert.equal(await read(),before,'no source changes during drag');
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    if(!cancel){
      assert.notEqual(await read(),before,dir);
      if(!dx){
        await settled();
        const next=await box();
        assert.ok(Math.abs(old.height-next.height-7)<.6,JSON.stringify({dir,old,next}));
        assert.ok(Math.abs(old.width/old.height-next.width/next.height)<.002);
      }
      await input.focus();
      await page.keyboard.press('Control+z');
    }
    assert.equal(await read(),before,dir);
    await settled();
  };
  await drag();
  await page.keyboard.press('Escape');
  assert.equal(await read(),original);
  await crop.click();
  await drag();
  await layer.locator('.image-crop-apply').click();
  await settled();
  const cropped=await read();
  assert.match(cropped,/trim=\d+sp 0sp 0sp 0sp/);
  const stats=await surface.locator('#sheets canvas').first().evaluate(el=>{
    const l=el.state.layout,cell=l.objects.find(c=>c.atom.type==='image'),view=l.views[0];
    const w=el.width/view.width,h=el.height/view.height;
    const pixels=el.getContext('2d').getImageData((cell.x-view.left)*w,(cell.y-view.top)*h,cell.width*w,cell.height*h).data;
    let light=0,ink=0;
    for(let i=0;i<pixels.length;i+=4){if(pixels[i]>120)light++;if(pixels[i]<80)ink++;}
    return {light,ink,ratio:cell.width/cell.height,clips:l.clips.size};
  });
  assert.ok(stats.light&&stats.ink&&stats.clips===1&&Math.abs(stats.ratio-.8)<.002);
  assert.equal(await surface.locator('[data-image-resize]:visible').count(),8);
  await resize('se',true);
  for(const dir of ['nw','n','ne','e','se','s','sw','w'])await resize(dir);
  await crop.click();
  await layer.locator('.image-crop-reset').click();
  await settled();
  assert.equal(await read(),original);

  await fill('Width','0.25');
  await fill('Rotation','20');
  await panel.getByText('Flip horizontal').click();
  await panel.getByText('Use figure float').click();
  await panel.getByText('Enable caption').click();
  await settled();
  const empty=await read();
  const point=async kind=>{
    const canvas=surface.locator('#sheets canvas').first(),b=await canvas.boundingBox();
    const [x,y]=await canvas.evaluate((el,kind)=>{
      const {lines,views:[page]}=el.state.layout,line=lines.find(l=>l.part.type===kind);
      return [(line.x+line.width/2-page.left)/page.width,(line.y+line.height/2-page.top)/page.height];
    },kind);
    await page.mouse.click(b.x+b.width*x,b.y+b.height*y);
  };
  await point('caption');
  await page.keyboard.insertText('图题测试');
  assert.equal(await read(),empty.replace('\\caption{}','\\caption{图题测试}'));
  await page.keyboard.press('Control+z');
  assert.equal(await read(),empty);
  await settled();
  await point('image');
  await panel.waitFor();
  await fillDuringLayout(()=>fill('Caption','图题 1'),panel.getByLabel('Label',{exact:true}),'fig:test');
  const final=await read();
  assert.ok(final.includes('\\reflectbox{\\includegraphics[width=0.25\\linewidth,angle=20]{plot.png}}'));
  assert.ok(final.includes('\\caption{图题 1}\n\\label{fig:test}'),final);
  await settled();
  assert.ok(await panel.isVisible());
  assert.ok(await panel.getByText('Flip horizontal').isEnabled());
  await resize('n');
  await input.focus();
  for(let i=0;i<7;i++)await page.keyboard.press('Control+z');
  assert.equal(await read(),inserted);
  for(let i=0;i<7;i++)await page.keyboard.press('Control+Shift+z');
  assert.equal(await read(),final);
  await settled();
  assert.equal(await read(),final);
  console.log('Native Lua picture inspector, caption, label and history passed');

  const beside=inserted.replace(/\\includegraphics[^\n]+/,
    '\\includegraphics[width=0.4\\linewidth]{plot.png}\n\n'+'Following text. '.repeat(18));
  await page.locator('[data-source-mode=source]').click();
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(beside);
  await page.locator('[data-source-mode=body]').click();
  await settled();
  await point('image');
  await panel.getByText('Wrap text',{exact:true}).click();
  await settled();
  const wrapped=await read();
  assert.ok(wrapped.includes('\\begin{wrapfigure}{r}{0.4\\linewidth}'),wrapped);
  assert.ok(wrapped.includes('\\includegraphics[width=\\linewidth]{plot.png}'));
  await fill('Width','0.2');
  await settled();
  assert.equal(await read(),wrapped.replace('0.4\\linewidth','0.2\\linewidth'));
  const ratio=await surface.locator('#sheets canvas').first().evaluate(el=>{
    const cell=el.state.layout.objects.find(c=>c.atom.type==='image');
    return cell.width/cell.measure;
  });
  assert.ok(Math.abs(ratio-.2)<.001);
  await input.focus();
  await page.keyboard.press('Control+z');
  assert.equal(await read(),wrapped);
  await page.keyboard.press('Control+z');
  assert.equal(await read(),beside);
  await settled();

  const single='\\includegraphics[width=0.16\\textwidth]{plot.png}';
  const pair=inserted.replace(/\\includegraphics[^\n]+/,single+'\n\n'+single);
  await page.locator('[data-source-mode=source]').click();
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(pair);
  await page.locator('[data-source-mode=body]').click();
  await settled();
  assert.equal(await read(),pair);
  const canvas=surface.locator('#sheets canvas').first();
  const positions=async()=>{
    const bounds=await canvas.boundingBox();
    const coords=await canvas.evaluate(el=>{
      const layout=el.state.layout;
      const paper=layout.views[0];
      return layout.objects.filter(c=>c.atom.type==='image').map(c=>[
        (c.x+c.width/2-paper.left)/paper.width,(c.y+c.height/2-paper.top)/paper.height
      ]);
    });
    return coords.map(([x,y])=>[bounds.x+x*bounds.width,bounds.y+y*bounds.height]);
  };
  const two=await positions();
  assert.equal(two.length,2);
  await page.mouse.click(...two[0]);
  await page.keyboard.down('Control');
  await page.mouse.click(...two[1]);
  await page.keyboard.up('Control');
  const combine=panel.locator('.image-group-button');
  assert.ok(await combine.isEnabled());
  await page.mouse.click(...two[0],{button:'right'});
  const groupMenu=surface.getByRole('menuitem',{name:'Combine as subfigure'});
  assert.ok(await groupMenu.isEnabled());
  assert.equal(await surface.getByRole('menuitem',{name:'Delete image'}).count(),0);
  await groupMenu.click();
  await settled();
  assert.equal((await read()).match(/\\begin\{subfigure\}/g).length,2);
  await input.focus();
  await page.keyboard.press('Control+z');
  await settled();
  assert.equal(await read(),pair);
  assert.ok(await combine.isEnabled());
  await combine.click();
  await settled();
  assert.equal((await read()).match(/\\begin\{subfigure\}/g).length,2);
  const sub=page.locator('.subfigure-tools');
  const [one,twoGrouped]=await positions();
  assert.ok(one[0]<twoGrouped[0]);
  await page.mouse.click(...one);
  await sub.waitFor();
  assert.ok(await sub.locator('.subfigure-ungroup').isEnabled());
  await sub.getByLabel('Vertical alignment').selectOption('b');
  await settled();
  const caption=sub.getByLabel('Subfigure caption',{exact:true});
  await fillDuringLayout(()=>sub.getByLabel('Enable subfigure caption').check(),caption,'甲图');
  const sublabel=sub.getByLabel('Subfigure label',{exact:true});
  await sublabel.fill('fig:first');await sublabel.press('Tab');
  await settled();
  assert.ok((await read()).includes('\\caption{甲图}\\label{fig:first}'));
  await sub.locator('.subfigure-ungroup').click();await settled();
  const split=await read();
  assert.ok(!split.includes('\\begin{subfigure}'));
  assert.ok(split.includes('\\caption{甲图}\\label{fig:first}'));
  await page.locator('[data-source-mode=source]').click();
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(pair.replace(single+'\n\n'+single,'Here.'));
  await page.locator('[data-source-mode=body]').click();
  await settled();
  await input.focus();await page.keyboard.press('Home');
  await page.locator('.ribbon-tabs [data-group=insert]').click();
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),
    page.locator('[data-source-action="子图"]:visible').click()]);
  assert.ok(picker.isMultiple());
  await picker.setFiles(['left.png','right.png'].map(name=>({name,mimeType:'image/png',buffer:plot})));
  await sub.waitFor();
  await settled();
  const direct=await read();
  assert.ok(direct.includes('{left.png}')&&direct.includes('{right.png}'));
  assert.equal((await positions()).length,2);
  const append=async()=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),sub.getByRole('button',{name:'Add subfigure'}).click()]);
    assert.equal(picker.isMultiple(),false);
    return picker;
  };
  const extra={name:'third.png',mimeType:'image/png',buffer:plot};
  const stale=await append();
  await page.mouse.click(...(await positions())[1]);
  await stale.setFiles(extra);
  assert.equal(await read(),direct);
  const groupCaption=sub.getByRole('textbox',{name:'Group caption',exact:true});
  await fillDuringLayout(()=>sub.getByLabel('Enable group caption').check(),groupCaption,'图组');
  const groupLabel=sub.getByLabel('Group label',{exact:true});
  await groupLabel.fill('fig:both');await groupLabel.press('Tab');
  await settled();
  const titled=await read();
  assert.ok(titled.includes('\\caption{图组}\\label{fig:both}'),titled);
  await (await append()).setFiles(extra);
  await page.frame({url:/\/folio\/index\.html/}).waitForFunction(
    ()=>document.querySelector('#source .cm-content').cmView.view.state.doc.toString().includes('{third.png}'));
  await settled();
  const expanded=await read();
  assert.equal(expanded.match(/\\begin\{subfigure\}/g)?.length,3);
  assert.ok(expanded.indexOf('third.png')<expanded.indexOf('\\caption{图组}'));
  assert.equal((await positions()).length,3);
  await input.focus();await page.keyboard.press('Control+s');
  await page.waitForFunction(s=>window.saved===s,expanded);
  await page.keyboard.press('Control+z');
  assert.equal(await read(),titled);
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await read(),expanded);
  await page.keyboard.press('Control+z');
  await settled();
  assert.equal(await read(),titled);
  const suffix='\\caption[Short]{图组}\\label{fig:both}\n\\end{figure}';
  const labelled=direct.replace('\\end{figure}',suffix);
  await page.locator('[data-source-mode=source]').click();
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(labelled);
  await page.locator('[data-source-mode=body]').click();
  await settled();
  await page.mouse.click(...(await positions())[1],{button:'right'});
  await surface.getByRole('menuitem',{name:'Ungroup'}).click();
  await settled();
  const result=await read();
  assert.equal(result.match(/\\begin\{figure\}/g)?.length,2);
  assert.ok(result.includes(suffix));
  assert.ok(result.indexOf(suffix)>result.indexOf('right.png'));
  await input.focus();
  await page.keyboard.press('Control+z');
  assert.equal(await read(),labelled);
  console.log('Native crop, combine, edit, ungroup and Insert subfigures passed');
}
