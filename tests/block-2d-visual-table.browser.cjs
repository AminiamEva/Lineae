const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {chromium} = require('playwright');
const {openXeReference,createXeReferenceServer} = require('./xe-reference-page.cjs');

function mergeRulePaths(strokes,gap){
  const merged=[];
  for(const rule of strokes){
    const previous=merged.at(-1);
    if(previous&&Math.abs(rule.y-previous.y)<.01&&rule.x<=previous.xMax+gap){
      previous.xMax=Math.max(previous.xMax,rule.xMax);
    }else merged.push({...rule});
  }
  return merged;
}

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  let browser;
  try{
    browser=await chromium.launch();
    const page=await browser.newPage({viewport:{width:1450,height:1050}});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    for(const name of ['block-2d-array-repeat','block-2d-array-definition','block-2d-array-fixed-box','block-2d-array-outer-rules']){
      const base=resolve(__dirname,'fixtures/chinese');
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      assert.deepEqual(expected.diagnostics.missing,[]);
      const words=expected.pages[0].words;
      const x=['中文单元格','English'].map(text=>words.find(word=>word.text===text).x*96/72);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      // XeLaTeX's shipout trace puts 1.5pt of topskip before the one-row
      // vcenter and zero before the two-row vcenters. The row strut is 8.4pt.
      const firstBaseline=name.endsWith('outer-rules')?13.4:name.endsWith('definition')?9.9:8.4;
      const rules=expected.rules?.[0]??[];
      await page.waitForFunction(({x,fixed,firstBaseline,rules})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const row=document.querySelector('.ProseMirror table[data-standard-tabular] tr');
        if(!sheet||row?.cells.length!==4||document.fonts.status!=='loaded')return false;
        const range=document.createRange();
        const paragraph=row.cells[0].querySelector('p');
        const probe=document.createElement('i');
        probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
        paragraph.prepend(probe);
        const y=probe.getBoundingClientRect().y-sheet.y;
        probe.remove();
        const bodyTop=parseFloat(getComputedStyle(row.closest('.document-page')).paddingTop);
        if(Math.abs(y-bodyTop-firstBaseline*96/72.27)>.15)return false;
        if(rules.length){
          const wrapper=row.closest('.tableWrapper');
          const rect=wrapper.getBoundingClientRect();
          const nextParagraph=row.nextElementSibling.cells[0].querySelector('p');
          nextParagraph.prepend(probe);
          const pitch=probe.getBoundingClientRect().y-sheet.y-y;
          probe.remove();
          if(Math.abs(pitch-15*96/72.27)>.15)return false;
          for(const [index,rule] of rules.entries()){
            const style=getComputedStyle(wrapper,index===0?'::before':'::after');
            const height=parseFloat(style.height);
            const center=index===0?rect.top+parseFloat(style.top)+height/2:
              rect.bottom-parseFloat(style.bottom)-height/2;
            if(!(Math.abs(center-sheet.y-rule.y*96/72)<.5 &&
                Math.abs(height-rule.width*96/72)<.05 &&
                Math.abs(parseFloat(style.width)-(rule.xMax-rule.x)*96/72)<.6))return false;
          }
        }
        return x.every((expected,index)=>{
          const paragraph=row.cells[index].querySelector('p');
          range.selectNodeContents(paragraph);
          const aligned=Math.abs(range.getBoundingClientRect().left-sheet.x-expected)<.5;
          return aligned&&(!fixed||Math.abs(paragraph.getBoundingClientRect().width-32*96/72.27)<.1);
        });
      },{x,fixed:name.endsWith('fixed-box'),firstBaseline,rules},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-multirow-pages';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      assert.equal(reference.pages.length,2);
      assert.equal(reference.pages[0].words.some(word=>word.text==='Crossing'),false);
      const words=reference.pages[1].words;
      const crossing=words.find(word=>word.text==='Crossing');
      const thirteen=words.find(word=>word.text==='Thirteen');
      const deltaY=(crossing.y-thirteen.y)*96/72;
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(deltaY=>{
        const table=document.querySelector('.ProseMirror table[data-longtable]');
        const sheets=document.querySelectorAll('.document-sheet');
        if(!table||sheets.length!==2||table.rows.length!==14)return false;
        const paragraph=table.rows[9].cells[1].querySelector('p');
        if(paragraph.textContent!=='Crossing'||table.textContent.split('Crossing').length!==2)return false;
        const anchor=table.rows[12].cells[0].querySelector('p');
        const range=document.createRange();
        const y=p=>{
          range.selectNodeContents(p);
          return range.getBoundingClientRect().top;
        };
        const sheet=sheets[1].getBoundingClientRect(),at=y(paragraph);
        return at>=sheet.top&&at<sheet.bottom&&Math.abs(at-y(anchor)-deltaY)<.25;
      },deltaY,{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-multirow';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      assert.deepEqual(reference.diagnostics.missing,[]);
      const words=reference.pages[0].words;
      const positions=[
        [0,0,0,'中文单元格',0,1,'English',2,2],
        [0,2,2,'Negative',2,1,'Second',3,1],
        [1,0,0,'Mixed',0,1,'English',2,1],
        [2,0,0,'Longtable',0,1,'English',2,1],
      ].map(([table,row,cell,label,baseRow,baseCell,baseLabel,rows,cols])=>{
        const word=words.filter(word=>word.text===label).sort((a,b)=>a.y-b.y)[0];
        const bases=words.filter(entry=>entry.text===baseLabel).filter(entry=>
          table===0&&row===2||entry.x>word.x);
        const anchor=baseLabel==='English'?bases.filter(entry=>Math.abs(entry.y-word.y)<15)
          .sort((a,b)=>Math.abs(a.x-word.x)-Math.abs(b.x-word.x)||a.y-b.y)[0]:bases[0];
        return {table,row,cell,baseRow,baseCell,rows,cols,x:word.x*96/72,
          deltaY:(word.y-anchor.y)*96/72,label};
      });
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(positions=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const tables=document.querySelectorAll('.ProseMirror > .tableWrapper > table');
        if(!sheet||tables.length!==3||document.fonts.status!=='loaded')return false;
        const range=document.createRange();
        const glyph=cell=>{
          const text=cell.querySelector('p').firstChild;
          range.setStart(text,0);
          range.setEnd(text,1);
          return range.getBoundingClientRect();
        };
        return positions.every(({table,row,cell,baseRow,baseCell,rows,cols,x,deltaY,label})=>{
          const target=tables[table].rows[row].cells[cell],anchor=tables[table].rows[baseRow].cells[baseCell];
          if(target.rowSpan!==rows||target.colSpan!==cols||!target.textContent.includes(label))return false;
          const rect=glyph(target),origin=glyph(anchor);
          return Math.abs(rect.x-sheet.x-x)<.2&&Math.abs(rect.y-origin.y-deltaY)<.2;
        })&&Math.abs(tables[1].rows[0].cells[0].querySelector('p').getBoundingClientRect().width-67*96/72.27)<.1;
      },positions,{timeout:10000});
      console.log('PASS '+name);
    }
    for(const fixture of [
      {name:'baseline',words:['中文单元格','English'],target:300},
      {name:'tabularx-weighted',words:['中文单元','English','中文'],target:250,weighted:true},
      {name:'tabularx-overwide',words:['中文单元格加中文单元格加中文单元格加中文单元格中文单元格','短','English'],overwide:true},
      {name:'tabularx-nested',words:['短','中文单元格','English'],target:300,nested:true},
    ]){
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-'+fixture.name;
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      assert.deepEqual(expected.diagnostics.missing,[]);
      const pdfWords=expected.pages[0].words;
      const x=fixture.words.map(text=>{
        // pdftotext groups out-of-flow text boxes separately in the overfull table.
        const word=pdfWords.filter(word=>word.text===text).sort((a,b)=>a.y-b.y)[0];
        assert.ok(word,text);
        return word.x*96/72;
      });
      const width=fixture.overwide?(pdfWords.find(word=>word.text==='cell').x+pdfWords.find(word=>word.text==='cell').w)*96/72-x[0]:
        fixture.target*96/72.27;
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({x,width,fixture})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=document.querySelector('.ProseMirror table[data-tabularx-trial]');
        if(!sheet||!table||document.fonts.status!=='loaded')return false;
        if(Math.abs(table.getBoundingClientRect().width-width)>.5)return false;
        const row=table.rows[0],range=document.createRange();
        const textLeft=paragraph=>{
          // Avoid measuring MathLive controls, which can extend outside a glyph run.
          const child=paragraph.firstChild;
          if(child?.nodeType!==Node.TEXT_NODE)return null;
          range.setStart(child,0);
          range.setEnd(child,1);
          return range.getBoundingClientRect().left-sheet.x;
        };
        const paragraphs=[...row.cells].map(cell=>cell.querySelector('p'));
        if(!x.every((position,i)=>Math.abs(textLeft(paragraphs[i])-position)<.5))return false;
        if(fixture.nested){
          const nested=table.querySelector('table[data-tabularx-trial]');
          if(!nested||row.cells[2].rowSpan!==2||Math.abs(nested.getBoundingClientRect().width-70*96/72.27)>.15)return false;
        }
        if(fixture.weighted){
          const [a,b]=paragraphs.map(p=>p.getBoundingClientRect().width);
          if(Math.abs(a/b-.6/1.4)>.001||Math.abs(parseFloat(getComputedStyle(row.cells[1]).paddingTop)-6*96/72.27)>.15)return false;
        }
        if(fixture.overwide&&Math.abs(paragraphs[1].getBoundingClientRect().width-10*96/72.27)>.15)return false;
        return true;
      },{x,width,fixture},{timeout:10000});
      console.log('PASS '+name);
    }
    for(const kind of ['booktabs','hhline','nccrules']){
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-'+kind;
      const result=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(result.ok,true);
      assert.deepEqual(result.diagnostics.missing,[]);
      // pdftocairo emits one path per aligned box within an hhline leader.
      const pdf=mergeRulePaths(result.rules[0].filter(rule=>rule.xMax-rule.x>.01),.01);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({pdf,kind})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const wrapper=document.querySelector('.ProseMirror > .tableWrapper');
        if(!sheet||!wrapper||document.fonts.status!=='loaded')return false;
        const strokes=(element,left,top)=>{
          const style=getComputedStyle(element,'::before');
          const sizes=style.backgroundSize.split(',');
          return style.backgroundPosition.split(',').flatMap((position,i)=>{
            const [x,y]=position.trim().split(' ').map(parseFloat);
            const [w,h]=sizes[i].trim().split(' ').map(parseFloat);
            return w>.6?[{x:left+x,xMax:left+x+w,y:top+y+h/2,width:h}]:[];
          });
        };
        const rect=wrapper.getBoundingClientRect();
        const browser=(kind==='nccrules'?[...wrapper.querySelectorAll('[data-tex-dash-rule] > p')].flatMap(p=>{
          const style=getComputedStyle(p,'::before');
          const probe=document.createElement('i');
          probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
          p.prepend(probe);
          const baseline=probe.getBoundingClientRect().top-sheet.top;
          probe.remove();
          return strokes(p,p.getBoundingClientRect().left-sheet.left,baseline-parseFloat(style.verticalAlign)-parseFloat(style.height));
        }):strokes(wrapper,rect.left-sheet.left,rect.top-sheet.top)).sort((a,b)=>a.y-b.y||a.x-b.x);
        return browser.length===pdf.length&&browser.every((stroke,i)=>
          ['x','xMax','y','width'].every(key=>Math.abs(stroke[key]-pdf[i][key]*96/72)<(key==='width'?.02:.7)));
      },{pdf,kind},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-longtable-rules';
      const result=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(result.ok,true);
      assert.equal(result.pages.length,2);
      assert.deepEqual(result.diagnostics.missing,[]);
      const pdf=result.rules.map(rules=>mergeRulePaths(rules,.01));
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(pdf=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(e=>e.getBoundingClientRect());
        const rows=[...document.querySelectorAll('table[data-tex-rule-rows] tr')].filter(row=>getComputedStyle(row).display!=='none');
        if(sheets.length!==pdf.length||!rows.length||document.fonts.status!=='loaded')return false;
        const strokes=sheets.map(()=>[]);
        for(const row of rows){
          const rect=row.getBoundingClientRect();
          const style=getComputedStyle(row),sizes=style.backgroundSize.split(',');
          for(const [i,position] of style.backgroundPosition.split(',').entries()){
            const [w,h]=sizes[i].trim().split(' ').map(parseFloat);
            if(!(w>.6))continue;
            const value=position.trim(),at=value.indexOf(' ');
            const offsetX=parseFloat(value.slice(0,at)),offsetY=value.slice(at+1);
            const y=offsetY.startsWith('calc(100% - ')?rect.bottom-h-parseFloat(offsetY.slice(12)):
              rect.top+parseFloat(offsetY)*(offsetY.endsWith('%')?(rect.height-h)/100:1);
            const index=sheets.findIndex(sheet=>y>=sheet.top&&y<sheet.bottom);
            if(index<0)return false;
            const sheet=sheets[index],x=rect.left-sheet.left+offsetX;
            strokes[index].push({x,xMax:x+w,y:y-sheet.top+h/2,width:h});
            }
        }
        return strokes.every((rules,page)=>{
          const merged=[];
          for(const rule of rules.sort((a,b)=>a.y-b.y||a.x-b.x)){
            const previous=merged.at(-1);
            if(previous&&Math.abs(rule.y-previous.y)<.01&&rule.x<=previous.xMax+.02)previous.xMax=Math.max(previous.xMax,rule.xMax);
            else merged.push(rule);
          }
          return merged.length===pdf[page].length&&merged.every((stroke,i)=>
            ['x','xMax','y','width'].every(key=>Math.abs(stroke[key]-pdf[page][i][key]*96/72)<(key==='width'?.02:.75)));
        });
      },pdf,{timeout:10000});
      console.log('PASS '+name);
    }
    for(const suffix of ['', '-spans', '-pages']){
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-colortbl'+suffix;
      const fixture=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(fixture.ok,true);
      assert.deepEqual(fixture.diagnostics.missing,[]);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({reference,coloredRules,tolerance})=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        if(sheets.length!==reference.length||document.fonts.status!=='loaded')return false;
        const boxes=sheets.map(()=>[]);
        const hex=rgb=>'#'+rgb.match(/\d+/g).map(value=>Number(value).toString(16).padStart(2,'0')).join('');
        for(const td of document.querySelectorAll('[style*="--tex-panel-fill"],[data-tex-span-panels]')){
          const rect=td.getBoundingClientRect();
          if(!rect.width||!rect.height)continue;
          const style=getComputedStyle(td,'::before');
          const x=rect.left+parseFloat(style.left),y=rect.top+parseFloat(style.top);
          const index=sheets.findIndex(sheet=>y>=sheet.top&&y<sheet.bottom);
          if(index<0)return false;
          const add=(color,left,top,width,height)=>boxes[index].push({
            color:hex(color),x:x-sheets[index].left+left,y:y-sheets[index].top+top,width,height,
          });
          if(td.hasAttribute('data-tex-span-panels')){
            const positions=style.backgroundPosition.split(','),sizes=style.backgroundSize.split(',');
            for(const [i,paint] of [...style.backgroundImage.matchAll(/linear-gradient\(rgb\(([^)]+)\), rgb\([^)]+\)\)/g)].entries()){
              const [offsetX,offsetY]=positions[i].trim().split(' ').map(parseFloat);
              const [width,height]=sizes[i].trim().split(' ').map(parseFloat);
              add(paint[1],offsetX,offsetY,width,height);
            }
          }else add(style.backgroundColor,0,0,parseFloat(style.width),parseFloat(style.height));
        }
        if(coloredRules){
          const wrapper=document.querySelector('.ProseMirror > .tableWrapper');
          if(!wrapper||!getComputedStyle(wrapper,'::before').backgroundImage.includes('rgb(0, 0, 255)'))return false;
        }
        return boxes.every((page,index)=>page.length===reference[index].length&&page.every(box=>
          reference[index].some(panel=>panel.color===box.color&&
            ['x','y','width','height'].every(key=>Math.abs(panel[key]*96/72-box[key])<tolerance))));
      },{reference:fixture.panels,coloredRules:!suffix,tolerance:suffix==='-pages'?.85:.2},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-longtable-widths';
      const fixture=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(fixture.ok,true);
      assert.equal(fixture.pages.length,3);
      assert.deepEqual(fixture.diagnostics.missing,[]);
      const rowLabels=['One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve',
        'Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen','Twenty','Twenty-one'];
      const pages=fixture.pages.map(page=>page.words.filter(word=>rowLabels.includes(word.text)).map(({text,x,y})=>({text,x:x*96/72,y:y*96/72})));
      const english=fixture.pages[0].words.find(word=>word.text==='English'&&word.y===fixture.pages[0].words.find(word=>word.text==='One').y);
      assert.ok(english);
      const secondColumn=fixture.pages[1].words.find(word=>word.text==='Row').x*96/72;
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({pages,secondColumn,thirdColumn})=>{
        const table=document.querySelector('.ProseMirror table[data-longtable]');
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        if(!table||sheets.length!==pages.length||document.fonts.status!=='loaded')return false;
        const range=document.createRange();
        const firstGlyph=cell=>{
          const first=cell?.querySelector('p')?.firstChild;
          if(first?.nodeType!==Node.TEXT_NODE)return null;
          range.setStart(first,0);
          range.setEnd(first,1);
          return range.getBoundingClientRect();
        };
        const rows=new Map([...table.rows].filter(row=>row.cells.length&&getComputedStyle(row).display!=='none')
          .map(row=>[row.cells[0].textContent.trim(),row]));
        for(const [number,expected] of pages.entries()){
          const sheet=sheets[number],anchor=firstGlyph(rows.get(expected[0].text)?.cells[0]);
          if(!anchor)return false;
          for(const {text,x,y} of expected){
            const rect=firstGlyph(rows.get(text)?.cells[0]);
            if(!rect||rect.top<sheet.top||rect.top>=sheet.bottom||
              Math.abs(rect.left-sheet.left-x)>.3||Math.abs(rect.top-anchor.top-y+expected[0].y)>.5)return false;
          }
        }
        const label=firstGlyph(rows.get('One')?.cells[2]),next=firstGlyph(rows.get('Seven')?.cells[1]);
        if(!label||!next||Math.abs(label.left-sheets[0].left-thirdColumn)>.35||
           Math.abs(next.left-sheets[1].left-secondColumn)>.35)return false;
        const copies=[...document.querySelectorAll('.longtable-section[data-section]')];
        return copies.map(copy=>copy.dataset.section).join(',')==='firsthead,foot,head,foot,head,lastfoot'&&
          copies[0].textContent.includes('Table\u00a01:')&&copies[0].querySelector('strong')?.textContent==='First'&&
          copies[0].querySelectorAll('math-field').length===2&&
          [...document.querySelectorAll('.longtable-section:not([data-section])')].length===1&&
          getComputedStyle(table.querySelector('[data-longtable-kill]')).display==='none';
      },{pages,secondColumn,thirdColumn:english.x*96/72},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-longtable-oversize';
      const fixture=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(fixture.ok,true);
      const labels=fixture.pages.map(page=>page.words.find(word=>['First','Oversize','After'].includes(word.text)).text);
      assert.deepEqual(labels,['First','Oversize','After']);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(labels=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        const table=document.querySelector('.ProseMirror table[data-longtable]');
        if(!table||sheets.length!==labels.length||table.rows.length!==labels.length)return false;
        return [...table.rows].every((row,i)=>{
          const paragraph=row.cells[0].querySelector('p'),y=paragraph.getBoundingClientRect().top;
          return paragraph.textContent===labels[i]&&y>=sheets[i].top&&y<sheets[i].bottom;
        });
      },labels,{timeout:10000});
      console.log('PASS '+name);
    }
    for(const kind of ['makecell','tabls']){
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-'+kind;
      const fixture=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(fixture.ok,true);
      assert.deepEqual(fixture.diagnostics.missing,[]);
      const words=fixture.pages[0].words;
      const samples=(kind==='makecell'?[
        [0,0,0,'中文单元格'],[0,0,1,'English'],[0,1,0,'中文'],[1,0,0,'这是一段需'],
        [1,0,1,'Mixed'],[1,1,0,'A'],[1,1,1,'B'],[2,0,0,'Across'],[2,2,0,'Third'],
        [3,1,0,'Fourth'],[4,2,0,'Rotate'],
      ]:[[0,0,0,'中文单元格'],[1,0,0,'Mixed'],[2,0,0,'Tall'],[3,0,0,'末行']]).map(([r,c,p,text])=>{
        const word=words.filter(word=>word.text===text&&(text!=='English'||kind!=='makecell'||word.x<155))
          .sort((a,b)=>a.y-b.y)[0];
        assert.ok(word,text);
        return {r,c,p,x:word.x*96/72,y:word.y*96/72};
      });
      const rotated=words.find(word=>word.text==='Sideways@');
      const rules=fixture.rules?.[0].filter(rule=>rule.xMax-rule.x>100)??[];
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({samples,rotated,kind,rules})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=document.querySelector('.ProseMirror table[data-standard-tabular]');
        if(!sheet||table?.rows.length!==(kind==='makecell'?5:4)||document.fonts.status!=='loaded')return false;
        const range=document.createRange(),glyph=sample=>{
          const paragraph=table.rows[sample.r].cells[sample.c].querySelectorAll('p')[sample.p];
          if(paragraph?.firstChild?.nodeType!==Node.TEXT_NODE)return null;
          range.setStart(paragraph.firstChild,0);
          range.setEnd(paragraph.firstChild,1);
          return range.getBoundingClientRect();
        };
        const anchor=glyph(samples[0]);
        if(!anchor)return false;
        if(!samples.every(sample=>{
          const rect=glyph(sample);
          return rect&&Math.abs(rect.left-sheet.left-sample.x)<.25&&
            Math.abs(rect.top-anchor.top-sample.y+samples[0].y)<1.1;
        }))return false;
        if(rotated){
          const paragraph=table.querySelector('[data-tex-cell-box-rotated] > p');
          if(!paragraph||getComputedStyle(paragraph,'::after').content!=='"@"')return false;
          range.selectNodeContents(paragraph);
          const box=range.getBoundingClientRect();
          if(Math.abs(box.bottom-sheet.top-(rotated.y+rotated.h)*96/72)>.3||
             Math.abs(box.left+box.width/2-sheet.left-(rotated.x+rotated.w/2)*96/72)>1.5)return false;
        }
        if(rules.length){
          const wrapper=table.parentElement,origin=wrapper.getBoundingClientRect();
          const style=getComputedStyle(wrapper,'::after'),sizes=style.backgroundSize.split(',');
          const measured=style.backgroundPosition.split(',').map((position,i)=>{
            const [x,y]=position.trim().split(' ').map(parseFloat);
            const [width,height]=sizes[i].trim().split(' ').map(parseFloat);
            return {x:origin.left-sheet.left+x,xMax:origin.left-sheet.left+x+width,
              y:origin.top-sheet.top+y+height/2,width:height};
          });
          if(measured.length!==rules.length||!measured.every((stroke,i)=>
            ['x','xMax','y','width'].every(key=>Math.abs(stroke[key]-rules[i][key]*96/72)<(key==='width'?.02:.6))))return false;
        }
        return true;
      },{samples,rotated,kind,rules},{timeout:10000});
      console.log('PASS '+name);
    }
    for(const kind of ['diagbox','slashbox']){
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-'+kind;
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      const words=reference.pages[0].words;
      const samples=(kind==='diagbox'?
        ['中文单元格','English','North','East','South','中间','West','Below','Right','Above','Bottom','Left','Top']:
        ['中文单元格','English','Top','Bottom','Above']).map(text=>words.find(word=>word.text===text));
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({samples,expected,legacy})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const cells=[...document.querySelectorAll('.ProseMirror td[data-tex-diagonal]')];
        if(!sheet||!cells.length||document.fonts.status!=='loaded')return false;
        const lines=cells.flatMap(cell=>{
          const paragraph=cell.firstElementChild,rect=paragraph.getBoundingClientRect();
          const style=getComputedStyle(paragraph,'::after');
          const image=decodeURIComponent(style.backgroundImage);
          const width=Number(/stroke-width="([^"]+)"/.exec(image)?.[1]);
          const x=rect.left-sheet.left+parseFloat(style.left)+width/2;
          const y=rect.top-sheet.top+parseFloat(style.top)+width/2;
          const color=/stroke="([^"]+)"/.exec(image)?.[1];
          return [...image.matchAll(/<path d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)"/g)].map(path=>{
            const [x1,y1,x2,y2]=path.slice(1).map(Number);
            return {x:x+x1,y:y+y1,x2:x+x2,y2:y+y2,width,color};
          });
        });
        if(lines.length!==expected.length||!lines.every((line,i)=>{
          const rule=expected[i];
          return ['x','y','x2','y2','width'].every(key=>
            Math.abs(line[key]-rule[key]*96/72)<(key==='width'?.02:legacy?1.6:.25))&&
            (rule.color!=='rgb(100%,0%,0%)'||line.color==='#ff0000');
        }))return false;
        const paragraphs=cells.flatMap(cell=>[...cell.children]);
        const range=document.createRange();
        let textOffset;
        return samples.every(sample=>{
          const paragraph=paragraphs.find(p=>p.textContent.startsWith(sample.text));
          if(!paragraph?.firstChild||paragraph.firstChild.nodeType!==Node.TEXT_NODE)return false;
          range.setStart(paragraph.firstChild,0);
          range.setEnd(paragraph.firstChild,1);
          const rect=range.getBoundingClientRect();
          const y=rect.top-sheet.top-sample.y*96/72;
          textOffset??=y;
          return Math.abs(rect.left-sheet.left-sample.x*96/72)<(legacy?1.6:.25)&&Math.abs(y-textOffset)<1.2;
        });
      },{samples,expected:reference.diagonals[0],legacy:kind==='slashbox'},{timeout:10000});
      console.log('PASS '+name);
    }
    for(const name of ['block-2d-arydshln','block-2d-arydshln-pages']){
      const base=resolve(__dirname,'fixtures/chinese');
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      const rgb=value=>value.slice(4,-1).split(',').map(channel=>Math.round(parseFloat(channel)*255/100)).join(', ');
      const x=value=>value*96/72;
      const horizontal=reference.rules.flatMap((rules,page)=>rules.map(rule=>({page,color:rgb(rule.color),
        x:x(rule.x),y:x(rule.y-rule.width/2),w:x(rule.xMax-rule.x),h:x(rule.width)})));
      const vertical=reference.diagonals.flatMap((rules,page)=>rules.map(rule=>({page,color:rgb(rule.color),
        x:x(rule.x-rule.width/2),y:x(Math.min(rule.y,rule.y2)),w:x(rule.width),h:x(Math.abs(rule.y-rule.y2))})));
      const pages=reference.pages.map(page=>page.words.map(word=>word.text));
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({horizontal,vertical,pages})=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        const table=document.querySelector('.ProseMirror table[data-tex-rule-rows],.ProseMirror table[data-standard-tabular]');
        if(!table||sheets.length!==pages.length||document.fonts.status!=='loaded')return false;
        const wrapper=table.parentElement;
        const layers=(element,pseudo)=>{
          const origin=element.getBoundingClientRect(),style=getComputedStyle(element,pseudo);
          if(!origin.height)return [];
          const position=style.backgroundPosition.split(', '),sizes=style.backgroundSize.split(', ');
          const colors=[...style.backgroundImage.matchAll(/gradient\(rgb\((\d+, \d+, \d+)\), rgb\([^)]*\)\)|\bnone\b/g)];
          return colors.flatMap(([,color],i)=>{
            if(!color)return [];
            const [x,y]=position[i].split(' ').map(parseFloat),[w,h]=sizes[i].split(' ').map(parseFloat);
            const bottom=/calc\(100% - ([\d.]+)px\)/.exec(position[i]);
            const at=bottom?origin.height-h-Number(bottom[1]):position[i].endsWith('%')?(origin.height-h)*y/100:y;
            const page=sheets.findIndex(sheet=>origin.top+at>=sheet.top&&origin.top+at<sheet.bottom);
            return page<0?[]:[{page,color,x:origin.left+x-sheets[page].left,y:origin.top+at-sheets[page].top,w,h}];
          });
        };
        const continued=table.hasAttribute('data-longtable');
        const longtablePaint=document.querySelector('.longtable-dash-paint');
        const rows=[...table.rows,...document.querySelectorAll('.longtable-section tr')];
        const h=continued?rows.flatMap(row=>layers(row)):layers(wrapper,'::before');
        const v=continued?longtablePaint?layers(longtablePaint):[]:layers(wrapper,'::after');
        const matches=(received,reference)=>{
          const similar=(a,b)=>a.page===b.page&&a.color===b.color&&
            ['x','y','w','h'].every(key=>Math.abs(a[key]-b[key])<.1);
          // Longtable ships coincident strokes twice at legal break points.
          return reference.every(rule=>received.some(paint=>similar(rule,paint)))&&
            received.every(paint=>reference.some(rule=>similar(rule,paint)));
        };
        if(!matches(h,horizontal)||!matches(v,vertical))return false;
        return rows.every(row=>{
          if(!row.getBoundingClientRect().height)return true;
          const first=row.cells[0].querySelector('p');
          const i=sheets.findIndex(sheet=>first.getBoundingClientRect().top>=sheet.top&&first.getBoundingClientRect().top<sheet.bottom);
          const word=first.textContent.trim().split(/\s+/)[0];
          return pages[i]?.includes(word);
        });
      },{horizontal,vertical,pages},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-dcolumn';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      assert.deepEqual(reference.diagnostics.missing,[]);
      const groups=[];
      for(const anchor of reference.decimalAnchors){
        let group=groups.find(entry=>Math.abs(entry.anchor-anchor.anchor)<1.5);
        if(!group){group={anchor:anchor.anchor,count:0};groups.push(group);}
        group.count++;
      }
      groups.sort((a,b)=>a.anchor-b.anchor);
      assert.equal(groups.length,3);
      assert.ok(groups.every(group=>group.count>=4));
      const diffs=groups.map(group=>(group.anchor-groups[0].anchor)*96/72);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(diffs=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=document.querySelector('.ProseMirror table[data-standard-tabular]');
        if(!sheet||!table||table.rows.length<7||document.fonts.status!=='loaded')return false;
        const columns=new Map(),range=document.createRange();
        for(const row of [...table.rows].slice(1)){
          for(const cell of row.cells){
            let style;try{style=JSON.parse(cell.dataset.tblrStyle);}catch{continue;}
            const decimal=style?.decimal;
            if(!decimal)continue;
            const paragraph=cell.querySelector(':scope > p'),node=paragraph?.firstChild;
            if(node?.nodeType!==Node.TEXT_NODE||!node.textContent.trim())continue;
            const text=node.textContent,index=text.indexOf(decimal.sepTex);
            let x;
            if(index>=0){
              range.setStart(node,index);range.setEnd(node,index+decimal.sepTex.length);
              x=range.getBoundingClientRect().left;
            }else{
              range.setStart(node,text.length-1);range.setEnd(node,text.length);
              x=range.getBoundingClientRect().right;
            }
            if(!columns.has(cell.cellIndex))columns.set(cell.cellIndex,[]);
            columns.get(cell.cellIndex).push(x-sheet.left);
          }
        }
        const order=[...columns.keys()].sort((a,b)=>a-b);
        if(order.length!==3)return false;
        const averages=order.map(column=>{
          const values=columns.get(column);
          if(Math.max(...values)-Math.min(...values)>.75)return NaN;
          return values.reduce((sum,value)=>sum+value,0)/values.length;
        });
        return averages.every((value,index)=>Number.isFinite(value)&&
          Math.abs(value-averages[0]-diffs[index])<1.2);
      },diffs,{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-delarray';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      assert.deepEqual(reference.diagnostics.missing,[]);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(()=>{
        const tables=[...document.querySelectorAll('.ProseMirror table[data-standard-tabular]')];
        if(tables.length!==5||document.fonts.status!=='loaded')return false;
        const decode=content=>content&&content!=='none'&&content!=='normal'?JSON.parse(content):null;
        const context=document.createElement('canvas').getContext('2d');
        const ink=(style,glyph)=>{
          context.font=style.fontSize+' '+style.fontFamily;
          const metrics=context.measureText(glyph);
          return {ascent:metrics.actualBoundingBoxAscent,descent:metrics.actualBoundingBoxDescent};
        };
        return tables.every((table,index)=>{
          const delimiters=table.lineaeStandardTable?.delimiters;
          if(!delimiters)return false;
          const wrapper=table.parentElement,rect=table.getBoundingClientRect();
          const wrapperRect=wrapper.getBoundingClientRect(),top=rect.top-wrapperRect.top,height=rect.height;
          const before=getComputedStyle(wrapper,'::before'),after=getComputedStyle(wrapper,'::after');
          const left=decode(before.content),right=decode(after.content);
          if((delimiters.left==='.')!== (left===null))return false;
          if((delimiters.right==='.')!== (right===null))return false;
          const sideOK=(style,glyph)=>{
            if(!glyph)return true;
            const metrics=ink(style,glyph);
            const inkTop=parseFloat(style.top)-metrics.ascent;
            const inkHeight=metrics.ascent+metrics.descent;
            if(!(inkHeight>=height*.8))return false;
            if(delimiters.position==='t')return Math.abs(inkTop-top)<height*.25;
            if(delimiters.position==='b')return Math.abs(inkTop+inkHeight-(top+height))<height*.25;
            return Math.abs(inkTop-(top+(height-inkHeight)/2))<height*.25;
          };
          return sideOK(before,left)&&sideOK(after,right);
        });
      },{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-collcell';
      const reference=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(reference.ok,true);
      assert.deepEqual(reference.diagnostics.missing,[]);
      const horizontal=reference.rules[0],vertical=reference.diagonals[0];
      const boxes=[];
      for(let index=0;index<horizontal.length;index+=2){
        const top=horizontal[index],bottom=horizontal[index+1],left=vertical[index],right=vertical[index+1];
        boxes.push({
          x:(left.x-left.width/2)*96/72,y:(top.y-top.width/2)*96/72,
          width:((right.x+right.width/2)-(left.x-left.width/2))*96/72,
          height:((bottom.y+bottom.width/2)-(top.y-top.width/2))*96/72,
        });
      }
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(expected=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const paragraphs=[...document.querySelectorAll('td[data-tex-collect-box="fbox"] > p')];
        if(!sheet||paragraphs.length!==expected.length||document.fonts.status!=='loaded')return false;
        return paragraphs.every((paragraph,index)=>{
          const rect=paragraph.getBoundingClientRect(),box=expected[index];
          // Vertical row pitch belongs to the PDF geometry test; the browser
          // check proves the known macro wraps exactly the expected cell width.
          return Math.abs(rect.left-sheet.left-box.x)<1.1&&
            Math.abs(rect.width-box.width)<1.5;
        });
      },boxes,{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese');
      const sample=JSON.parse(readFileSync(resolve(base,'expected','block-2d-threeparttable.json'),'utf8'));
      assert.equal(sample.ok,true);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,'block-2d-threeparttable.tex'));
      await page.waitForFunction(()=>{
        const table=document.querySelector('.ProseMirror table[data-threeparttable]');
        if(!table||document.fonts.status!=='loaded')return false;
        const wrapper=table.closest('.tableWrapper');
        const notes=wrapper?.querySelector(':scope > .lineae-threeparttable-notes');
        const caption=wrapper?.previousElementSibling;
        if(!notes||!caption?.classList.contains('table-caption-widget'))return false;
        if(notes.getAttribute('contenteditable')!=='false'||notes.dataset.threeparttableLayout!=='normal')return false;
        const rows=[...notes.querySelectorAll('.lineae-threeparttable-note')];
        if(rows.length!==2)return false;
        if(rows.map(row=>row.querySelector('.lineae-threeparttable-marker').textContent).join(',')!=='a,b')return false;
        const tableRect=table.getBoundingClientRect(),notesRect=notes.getBoundingClientRect();
        const captionRect=caption.getBoundingClientRect();
        const near=(left,right)=>Math.abs(left-right)<1.2;
        if(!(near(tableRect.left,captionRect.left)&&near(tableRect.left,notesRect.left)&&
             near(tableRect.width,captionRect.width)&&near(tableRect.width,notesRect.width)))return false;
        const sup=table.querySelector('sup');
        if(!sup||sup.textContent!=='a'||!/super/.test(getComputedStyle(sup).verticalAlign))return false;
        const marker=rows[0].querySelector('.lineae-threeparttable-marker');
        const text=rows[0].querySelector('.lineae-threeparttable-note-text');
        if(!text.firstChild)return false;
        const range=document.createRange();
        range.selectNodeContents(text);
        const textTop=range.getClientRects()[0]?.top;
        return Number.isFinite(textTop)&&marker.getBoundingClientRect().top<textTop-.4;
      },{timeout:10000});
      console.log('PASS block-2d-threeparttable');
    }
    {
      const base=resolve(__dirname,'fixtures/chinese');
      const layouts=['normal','para','flushleft','online'];
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,'block-2d-threeparttable-layouts.tex'));
      await page.waitForFunction(expected=>{
        const tables=[...document.querySelectorAll('.ProseMirror table[data-threeparttable]')];
        if(tables.length!==expected.length||document.fonts.status!=='loaded')return false;
        return tables.every((table,index)=>{
          const notes=table.closest('.tableWrapper')?.querySelector(':scope > .lineae-threeparttable-notes');
          if(!notes||notes.dataset.threeparttableLayout!==expected[index])return false;
          const rows=[...notes.querySelectorAll('.lineae-threeparttable-note')];
          if(rows.length!==2)return false;
          const display=rows.map(row=>getComputedStyle(row).display);
          if(expected[index]==='para')return display.every(value=>value==='inline');
          if(expected[index]==='online')
            return rows.every(row=>getComputedStyle(row.querySelector('.lineae-threeparttable-marker')).verticalAlign!=='super');
          return display.every(value=>value==='block');
        });
      },layouts,{timeout:10000});
      console.log('PASS block-2d-threeparttable-layouts');
    }
    {
      const base=resolve(__dirname,'fixtures/chinese');
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,'block-2d-threeparttable-positions.tex'));
      await page.waitForFunction(()=>{
        const tables=[...document.querySelectorAll('.ProseMirror table[data-threeparttable]')];
        return tables.length===3&&document.fonts.status==='loaded'&&
          tables.map(table=>table.dataset.threeparttablePosition).join(',')==='t,b,c';
      },{timeout:10000});
      console.log('PASS block-2d-threeparttable-positions');
    }
    {
      const base=resolve(__dirname,'fixtures/chinese');
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,'block-2d-threeparttable-float.tex'));
      await page.waitForFunction(()=>{
        const table=document.querySelector('.ProseMirror table[data-threeparttable]');
        if(!table||document.fonts.status!=='loaded')return false;
        const wrapper=table.closest('.tableWrapper');
        return Boolean(wrapper?.querySelector(':scope > .lineae-threeparttable-notes'))&&
          Boolean(wrapper?.previousElementSibling?.classList?.contains('table-caption-widget'));
      },{timeout:10000});
      console.log('PASS block-2d-threeparttable-float');
    }
    {
      const name='block-2d-tabu-spread',base=resolve(__dirname,'fixtures/chinese');
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      const widths=expected.rules[0].filter((_,i)=>i%2===0).map(rule=>(rule.xMax-rule.x)*96/72);
      assert.equal(widths.length,2);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(widths=>{
        const tables=[...document.querySelectorAll('.ProseMirror table[data-tabu]')];
        return document.fonts.status==='loaded'&&tables.length===widths.length&&
          tables.every((table,i)=>Math.abs(table.getBoundingClientRect().width-widths[i])<1.2);
      },widths,{timeout:10000});
      console.log('PASS '+name);
    }
    for(const fixture of [
      {name:'block-2d-tabu-natural',samples:[['中文单元格',0,160.746],['English',1,225.201]]},
      {name:'block-2d-tabu-target',samples:[['中文单元格',0,160.746],['English',1,252.946]],target:true},
    ]){
      const base=resolve(__dirname,'fixtures/chinese'),name=fixture.name;
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(({fixture,expected})=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=document.querySelector('.ProseMirror table[data-tabu]');
        if(!sheet||!table||table.hasAttribute('data-longtable')||document.fonts.status!=='loaded')return false;
        if(fixture.target){
          const rule=expected.rules[0][0];
          if(Math.abs(table.getBoundingClientRect().width-(rule.xMax-rule.x)*96/72)>1.2)return false;
        }
        const range=document.createRange();
        return fixture.samples.every(([text,cell,x])=>{
          const paragraph=table.rows[0].cells[cell].querySelector('p');
          if(!paragraph?.textContent.includes(text))return false;
          range.selectNodeContents(paragraph);
          return Math.abs(range.getBoundingClientRect().left-sheet.left-x*96/72)<.6;
        });
      },{fixture,expected},{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-tabu-align';
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      const words=expected.pages[0].words;
      const samples=['Top','Middle','Bottom'].map(text=>{
        const word=words.find(entry=>entry.text===text);
        return {text,x:word.x*96/72};
      });
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(samples=>{
        const sheet=document.querySelector('.document-sheet')?.getBoundingClientRect();
        const table=document.querySelector('.ProseMirror table[data-tabu]');
        if(!sheet||!table||table.rows.length!==2||document.fonts.status!=='loaded')return false;
        if(table.querySelectorAll('math-field').length<4)return false;
        const range=document.createRange();
        return samples.every((sample,index)=>{
          const paragraph=table.rows[0].cells[index].querySelector('p');
          if(!paragraph?.textContent.startsWith(sample.text))return false;
          range.setStart(paragraph.firstChild,0);
          range.setEnd(paragraph.firstChild,1);
          return Math.abs(range.getBoundingClientRect().left-sheet.left-sample.x)<.6;
        });
      },samples,{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-tabu-styles';
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      const words=expected.pages[0].words;
      const rowY=['Header','中文','E'].map(text=>words.find(word=>word.text===text).y*96/72);
      const pitches=[rowY[1]-rowY[0],rowY[2]-rowY[1]];
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(pitches=>{
        const table=document.querySelector('.ProseMirror table[data-tabu]');
        if(!table||table.rows.length!==3||document.fonts.status!=='loaded')return false;
        const first=table.rows[0].cells[0],style=getComputedStyle(first);
        if(style.fontWeight!=='700'||style.textAlign!=='center')return false;
        if(!/^rgb\(255, 0, 0\)$/.test(style.borderLeftColor))return false;
        if(Math.abs(parseFloat(style.borderLeftWidth)-2*96/72.27)>.75)return false;
        const tops=[...table.rows].map(row=>row.getBoundingClientRect().top);
        return pitches.every((pitch,index)=>Math.abs(tops[index+1]-tops[index]-pitch)<8);
      },pitches,{timeout:10000});
      console.log('PASS '+name);
    }
    {
      const base=resolve(__dirname,'fixtures/chinese'),name='block-2d-tabu-longtabu';
      const expected=JSON.parse(readFileSync(resolve(base,'expected',name+'.json'),'utf8'));
      assert.equal(expected.ok,true);
      const pages=expected.pages.map(page=>page.words.map(word=>word.text).filter(text=>/^R\d\d$/.test(text)));
      await page.locator('input[type=file]').first().setInputFiles(resolve(base,name+'.tex'));
      await page.waitForFunction(pages=>{
        const table=document.querySelector('.ProseMirror table[data-tabu][data-longtable]');
        const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
        if(!table||sheets.length!==pages.length||table.rows.length!==50||document.fonts.status!=='loaded')return false;
        const seen=sheets.map(()=>[]);
        for(const row of table.rows){
          const text=row.cells[0].textContent.trim(),rect=row.getBoundingClientRect();
          const center=(rect.top+rect.bottom)/2;
          let index=sheets.findIndex(sheet=>center>=sheet.top&&center<sheet.bottom);
          if(index<0)index=sheets.findIndex(sheet=>sheet.top>=rect.top);
          if(index<0||!/^R\d\d$/.test(text))return false;
          seen[index].push(text);
        }
        return seen.every(labels=>labels.length>0)&&
          seen.flat().join(',')===pages.flat().join(',')&&
          seen[0][0]===pages[0][0]&&seen.at(-1).at(-1)==='R50';
      },pages,{timeout:10000});
      console.log('PASS '+name);
    }
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
