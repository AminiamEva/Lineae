const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  let browser;
  try{
    browser=await chromium.launch();
    const url='http://127.0.0.1:'+server.address().port;
    const page=await browser.newPage({viewport:{width:1450,height:1050}});
    await openXeReference(page,url);
    const base=resolve(__dirname,'fixtures/chinese');
    for(const name of ['block-2d-xtabular','block-2d-xtabular-caption','block-2d-mpxtabular']){
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      const words=reference.pages.map(page=>page.words);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({words,name})=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        const rows=[...document.querySelectorAll('table[data-xtabular] tr')].filter(row=>row.getBoundingClientRect().height);
        if(sheets.length!==words.length||!rows.length||document.fonts.status!=='loaded')return false;
        const range=document.createRange();
        const firstWord=paragraph=>{
          const text=[...paragraph.childNodes].find(node=>node.nodeType===Node.TEXT_NODE);
          if(!text)return null;
          const word=/^\S+/.exec(text.textContent)?.[0];
          if(!word)return null;
          range.setStart(text,0);
          range.setEnd(text,1);
          const rect=range.getBoundingClientRect();
          const page=sheets.findIndex(sheet=>rect.top>=sheet.top&&rect.top<sheet.bottom);
          return {word,page,x:rect.left-sheets[page]?.left,y:rect.top-sheets[page]?.top};
        };
        const noteWords=new Set(['First note.','Second note.','Third note.','Final note.']);
        const notes=[...document.querySelectorAll('.xtab-footnotes > div')];
        const noteMatches=notes.every((line,i)=>{
          const rect=line.getBoundingClientRect();
          const page=sheets.findIndex(sheet=>rect.top>=sheet.top&&rect.top<sheet.bottom);
          const note=line.lastChild?.textContent;
          if(page!==i||line.firstChild?.textContent!=='a'||!noteWords.has(note))return false;
          const ref=words[page].find(word=>word.text===note.split(' ')[0]&&word.y>95&&word.x>45);
          const value=firstWord(line);
          return ref&&value&&Math.abs(value.x-ref.x*96/72)<.2&&Math.abs(value.y-ref.y*96/72)<1.2;
        });
        if(!noteMatches||name.endsWith('mpxtabular')&&notes.length!==4)return false;
        const visits=new Set();
        for(const row of rows){
          const paragraph=row.cells[0].querySelector('p');
          const hit=firstWord(paragraph);
          if(!hit)return false;
          const caption=row.hasAttribute('data-longtable-caption');
          const word=words[hit.page]?.find(word=>word.text===hit.word&&Math.abs(word.x*96/72-hit.x)<(caption?.55:.3));
          if(!word||Math.abs(hit.y+4.29-word.y*96/72)>.85)return false;
          if(caption)visits.add(hit.page);
        }
        return !name.endsWith('caption')||visits.size===2&&visits.has(0)&&visits.has(3);
      },{words,name},{timeout:10000});
      console.log('PASS '+name);
    }
    const name='block-2d-tabbing';
    const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
    assert.equal(reference.ok,true);
    await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
    await page.waitForFunction(words=>{
      const pages=[...document.querySelectorAll('.document-sheet')].map(page=>page.getBoundingClientRect());
      const rows=[...document.querySelectorAll('[data-tabbing-row]:not([data-tabbing-hidden])')];
      if(pages.length!==words.length||rows.length!==9||document.fonts.status!=='loaded')return false;
      if([...document.querySelectorAll('[data-tabbing-hidden]')].some(row=>getComputedStyle(row).visibility!=='hidden'))return false;
      const range=document.createRange();
      return rows.every(row=>[...row.children].every(paragraph=>{
        const text=[...paragraph.childNodes].find(node=>node.nodeType===Node.TEXT_NODE);
        if(!text){
          const field=paragraph.querySelector('math-field');
          if(!field)return false;
          const formula=field.getBoundingClientRect(),sheet=pages.find(sheet=>formula.top<sheet.bottom&&formula.bottom>sheet.top);
          const word=words[0].find(word=>word.text==='E');
          return field.value==='E=mc^2'&&Math.abs(formula.left-sheet.left-word.x*96/72)<.3;
        }
        const word=/^\S+/.exec(text.textContent)?.[0];
        if(!word)return true;
        range.setStart(text,0);
        range.setEnd(text,1);
        const glyph=range.getBoundingClientRect(),page=pages.findIndex(sheet=>glyph.top>=sheet.top&&glyph.top<sheet.bottom);
        const x=glyph.left-pages[page]?.left,y=glyph.top-pages[page]?.top;
        return words[page]?.some(ref=>ref.text.normalize('NFC')===word.normalize('NFC')&&
          Math.abs(x-ref.x*96/72)<.3&&Math.abs(y+4.29-ref.y*96/72)<.32);
      }));
    },reference.pages.map(page=>page.words),{timeout:10000});
    console.log('PASS '+name);
    await page.locator('input[type=file]').first().setInputFiles(resolve(__dirname,'fixtures/xelatex-extabular.tex'));
    await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('After the local environment.'));
    assert.equal(await page.locator('.ProseMirror table').count(),0);
    assert.match(await page.locator('.ProseMirror').textContent(),/\\begin\{extabular\}.*\n[^\n]*keep this comment/);
    console.log('PASS xelatex-extabular source fallback');
    {
      const name='block-2d-combinations';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(()=>document.fonts.status==='loaded'&&
        document.querySelector('.longtable-section[data-section="lastfoot"]')?.textContent.includes('End'));
      const result=await page.evaluate(()=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        const locate=element=>{
          const rect=element.getBoundingClientRect();
          return sheets.findIndex(sheet=>rect.y>=sheet.y&&rect.y<sheet.bottom);
        };
        const rows=[...document.querySelectorAll('.ProseMirror table[data-longtable]:not([data-xtabular]) tr')];
        const copies=[...document.querySelectorAll('.longtable-section[data-section]')];
        const words=rows.filter(row=>/^L\d{2}$/.test(row.cells[0]?.textContent))
          .map(row=>[row.cells[0].textContent,locate(row)]);
        for(const [section,word] of [['foot','Next'],['head','续表'],['lastfoot','End']]){
          const copy=copies.find(copy=>copy.dataset.section===section&&copy.textContent.includes(word));
          words.push([word,copy?locate(copy):-1]);
        }
        const tableWord=(selector,text)=>{
          const cell=[...document.querySelectorAll(selector)].find(cell=>cell.textContent.includes(text));
          return [text,cell?locate(cell):-1];
        };
        words.push(tableWord('.ProseMirror [data-tex-diagonal]','Small'));
        words.push(tableWord('.ProseMirror table[data-nicematrix] td','Center'));
        words.push(tableWord('.longtable-section[data-section="lastfoot"] table[data-xtabular] td','Done'));
        return {words,pages:sheets.length};
      });
      assert.equal(result.pages,reference.pages.length);
      assert.equal(result.words.length,17);
      for(const [word,pageIndex] of result.words){
        const expected=reference.pages.findIndex(page=>page.words.some(entry=>entry.text===word));
        assert.ok(expected>=0,word);
        assert.equal(pageIndex,expected,word);
      }
      const noteTable=page.locator('table[data-threeparttable]');
      const glyphPosition=(paragraph,pageIndex)=>{
        const sheet=document.querySelectorAll('.document-sheet')[pageIndex].getBoundingClientRect();
        const text=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT).nextNode();
        const range=document.createRange();
        range.setStart(text,0);
        range.setEnd(text,1);
        const glyph=range.getBoundingClientRect();
        return {x:glyph.x-sheet.x,y:glyph.y-sheet.y+4.29};
      };
      const compareGlyph=async(locator,pageIndex,expected,label)=>{
        const {x,y}=await locator.evaluate(glyphPosition,pageIndex);
        assert.ok(Math.abs(x-expected.x*96/72)<.5&&Math.abs(y-expected.y*96/72)<1,
          `${label}: Lineae (${x}, ${y}), XeLaTeX (${expected.x*96/72}, ${expected.y*96/72})`);
      };
      await compareGlyph(noteTable.locator('td p').first(),1,
        reference.pages[1].words.find(word=>word.text==='中文单元格'&&word.x<45),'First cell after the arydshln footer');
      const strokes=await page.locator('[data-dash-footer-side]').evaluateAll(layers=>{
        const sheet=document.querySelectorAll('.document-sheet')[1].getBoundingClientRect();
        const numbers=value=>value.split(',').map(pair=>pair.trim().split(/\s+/).map(parseFloat));
        return layers.flatMap(layer=>{
          const rect=layer.getBoundingClientRect(),style=getComputedStyle(layer),sizes=numbers(style.backgroundSize);
          return numbers(style.backgroundPosition).map(([x,y],i)=>{
            const [width,length]=sizes[i];
            const top=rect.top-sheet.top+y;
            return {x:rect.left-sheet.left+x+width/2,top,bottom:top+length};
          });
        });
      });
      const expectedStrokes=reference.diagonals[1]
        .filter(({x,x2,y,y2})=>Math.abs(x-x2)<.01&&Math.min(y,y2)>58&&Math.max(y,y2)<109)
        .map(({x,y,y2})=>({x:x*96/72,top:Math.min(y,y2)*96/72,bottom:Math.max(y,y2)*96/72}));
      assert.equal(strokes.length,expectedStrokes.length);
      for(const stroke of expectedStrokes){
        assert.ok(strokes.some(actual=>Math.abs(actual.x-stroke.x)<.5&&
          Math.abs(actual.top-stroke.top)<.3&&Math.abs(actual.bottom-stroke.bottom)<.3),
          `Missing arydshln footer stroke at ${JSON.stringify(stroke)}`);
      }
      const thirdPage=reference.pages[2].words;
      const nice=page.locator('.ProseMirror table[data-nicematrix]');
      await compareGlyph(nice.locator('[data-nice-block] p'),2,
        thirdPage.find(word=>word.text==='中文'&&word.y<85),'NiceTabular block');
      await compareGlyph(nice.locator('td p').filter({hasText:/^Center$/}),2,
        thirdPage.find(word=>word.text==='Center'),'NiceTabular second row');
      const tabbing=page.locator('.ProseMirror [data-tabbing-source] [data-tabbing-row]:not([data-tabbing-hidden]) > p');
      for(const [index,word] of ['中文单元格','English','Mixed'].entries()){
        await compareGlyph(tabbing.nth(index),2,thirdPage.find(entry=>entry.text===word&&entry.y>=175),`Tabbing ${word}`);
      }
      const array=page.locator('.ProseMirror table[data-delarray-display]');
      assert.equal(await array.locator('math-field').count(),4);
      const center=await array.evaluate(table=>{
        const box=table.getBoundingClientRect(),column=table.closest('.ProseMirror').getBoundingClientRect();
        return box.left+box.width/2-column.left-column.width/2;
      });
      assert.ok(Math.abs(center)<.5,`Display array center moved by ${center}px`);
      const glyphs=await array.locator('math-field').evaluateAll(fields=>{
        const sheet=[...document.querySelectorAll('.document-sheet')].at(-1).getBoundingClientRect();
        return fields.map(field=>({value:field.value,
          top:field.shadowRoot.querySelector('.ML__mathit').getBoundingClientRect().top-sheet.top}));
      });
      for(const {value,top} of glyphs){
        const firstY=Math.min(...reference.pages.at(-1).words.filter(word=>word.text===value).map(word=>word.y));
        assert.ok(Math.abs(top-firstY*96/72)<1.3,`Display array glyph ${value} at ${top}px, PDF at ${firstY*96/72}px`);
      }
      const noteCell=page.locator('table[data-threeparttable] td').filter({has:page.locator('sup')});
      const noteBox=await noteCell.locator('p').evaluate(paragraph=>({height:paragraph.offsetHeight,
        lineHeight:parseFloat(getComputedStyle(paragraph).lineHeight)}));
      assert.ok(noteBox.height<=Math.ceil(noteBox.lineHeight),`Natural-width cell wrapped at its note marker: ${JSON.stringify(noteBox)}`);
      const editable=page.locator('.ProseMirror td > p').filter({hasText:/^Editable$/});
      await editable.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText('s');
      assert.equal(await page.locator('.ProseMirror td > p').filter({hasText:/^Editables$/}).count(),1);
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await editable.count(),1);
      console.log('PASS '+name+' PDF coordinates, longtable sections, display array and undo');
    }
    const guideClass=process.env.LINEAE_SCRGUIDE_CLASS;
    if(guideClass){
      const page=await browser.newPage({viewport:{width:1450,height:1050}});
      await openXeReference(page,url);
      const name='block-2d-desctabular';
      const source=readFileSync(resolve(base,name+'.tex'),'utf8');
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      await page.evaluate(async({source,cls})=>{
        const root=await navigator.storage.getDirectory();
        const folder=await root.getDirectoryHandle('reference-guide',{create:true});
        for(const [name,text] of [['main.tex',source],['scrguide.cls',cls]]){
          const handle=await folder.getFileHandle(name,{create:true});
          const writer=await handle.createWritable();
          await writer.write(text);
          await writer.close();
        }
        window.showDirectoryPicker=async()=>folder;
      },{source,cls:readFileSync(guideClass,'utf8')});
      await revealToolbar(page);
      await page.locator('[data-group=files]').click();
      await page.locator('#project-open').click();
      const words=reference.pages[0].words;
      await page.locator('.ProseMirror table').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const errors=await page.evaluate(({words,rules})=>{
        const errors=[];
        const wrapper=document.querySelector('.ProseMirror > .tableWrapper');
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=wrapper?.querySelector('table');
        if(!table||!sheet||table.rows.length!==8)return ['Missing description rows'];
        const rect=wrapper.getBoundingClientRect(),strokes=getComputedStyle(wrapper,'::before');
        const positions=strokes.backgroundPosition.split(',');
        const sizes=strokes.backgroundSize.split(',');
        if(positions.length!==rules.length)return ['Missing top and bottom rules'];
        const px=96/72;
        const near=(actual,target,tolerance=.3)=>Math.abs(actual-target*px)<tolerance;
        for(const [index,rule] of rules.entries()){
          const [x,y]=positions[index].trim().split(' ').map(parseFloat);
          const [width,weight]=sizes[index].trim().split(' ').map(parseFloat);
          if(!near(rect.x-sheet.x+x,rule.x)||!near(rect.y-sheet.y+y+weight/2,rule.y)||
            !near(width,rule.xMax-rule.x,1.35)||!near(weight,rule.width))
            errors.push({rule,actual:[rect.x-sheet.x+x,rect.y-sheet.y+y+weight/2,width,weight]});
        }
        const range=document.createRange();
        const wordIndexes=[0,1,3,5,8,9,14,16];
        for(const [index,row] of [...table.rows].entries()){
          const p=row.cells[row.cells.length-1].querySelector('p');
          const text=document.createTreeWalker(p,NodeFilter.SHOW_TEXT).nextNode();
          if(!text||row.cells[row.cells.length-1].colSpan!==(index%2?1:2)){
            errors.push({row:index,text:p.textContent});
            continue;
          }
          const word=words[wordIndexes[index]];
          range.setStart(text,0);
          range.setEnd(text,1);
          const glyph=range.getBoundingClientRect();
          const fontCorrection=index===4?2.45:4.15;
          if(!p.textContent.startsWith(word.text)||!near(glyph.x-sheet.x,word.x)||
            !near(glyph.y-sheet.y+fontCorrection,word.y))
            errors.push({word,actual:[p.textContent,glyph.x-sheet.x,glyph.y-sheet.y+fontCorrection]});
        }
        return errors;
      },{words,rules:reference.rules[0]});
      assert.deepEqual(errors,[]);
      const description=page.locator('.ProseMirror table tr').nth(1).locator('td').last().locator('p');
      await description.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText('s');
      assert.equal(await description.innerText(),'English cells');
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await description.innerText(),'English cell');
      console.log('PASS '+name);
    }else console.log('SKIP block-2d-desctabular (set LINEAE_SCRGUIDE_CLASS to the corpus class)');
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
