const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,readFileSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

const PT_PER_CSS=72.27/96;
const FIXTURES=resolve('tests/fixtures/xelatex-2c');
const fixture=name=>readFileSync(join(FIXTURES,name),'utf8');

const PROBE=String.raw`
import json, os, sys
import pymupdf
sys.stdout.reconfigure(encoding='utf-8')
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    words = [{'text': w[4], 'x': w[0], 'y': w[1], 'x1': w[2], 'y1': w[3]}
             for w in page.get_text('words')]
    rules = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        if rect.width < 2 and rect.height > 10:
            rules.append({'x': rect.x0, 'y': rect.y0, 'y1': rect.y1, 'width': rect.width})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'rules': rules})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compile(root,name,text){
  writeFileSync(join(root,name+'.tex'),text);
  execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],{cwd:root,stdio:'ignore'});
  execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error',name+'.tex'],{cwd:root,stdio:'ignore'});
  writeFileSync(join(root,'probe.py'),PROBE);
  return JSON.parse(execFileSync('python',[join(root,'probe.py'),root,name],{encoding:'utf8'})).pages;
}

(async()=>{
  if(!process.env.LINEAE_SKIP_COLUMN_BROWSER){
    const root=mkdtempSync(join(tmpdir(),'lineae-2c9-browser-'));
    const server=createXeReferenceServer();
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    let browser;
    try{
      const pdf=compile(root,'columns',fixture('multicol-en.tex'));
      assert.equal(pdf.length,4);
      const counts=[3,2,2,4];
      const textLeft=70.866;
      const columnFor=(page,count,x)=>{
        const width=(612-2*textLeft-(count-1)*10)/count;
        return Math.max(0,Math.min(count-1,Math.floor((x-textLeft)/(width+10))));
      };
      browser=await chromium.launch();
      const page=await browser.newPage({viewport:{width:1450,height:1050}});
      await openXeReference(page,'http://127.0.0.1:'+server.address().port);
      await page.locator('input[type=file]').first().setInputFiles(join(FIXTURES,'multicol-en.tex'));
      await page.waitForFunction(()=>{
        const paper=document.querySelector('.document-page');
        return paper?.dataset.pageCount==='4'&&
          document.querySelectorAll('.document-sheet').length===4&&
          document.querySelectorAll('.ProseMirror [data-multicol]').length===4&&
          document.fonts.status==='loaded';
      },{timeout:20000});
      const measured=await page.evaluate(targets=>{
        const sheets=[...document.querySelectorAll('.document-sheet')].map(s=>s.getBoundingClientRect());
        const walker=document.createTreeWalker(document.querySelector('.ProseMirror'),NodeFilter.SHOW_TEXT);
        const range=document.createRange();
        const found={};
        let node;
        while((node=walker.nextNode())){
          for(const target of targets){
            if(found[target])continue;
            const at=node.data.indexOf(target);
            if(at<0)continue;
            range.setStart(node,at);range.setEnd(node,at+target.length);
            const rect=[...range.getClientRects()].find(value=>value.width>0&&value.height>0);
            if(!rect)continue;
            const page=sheets.findIndex(sheet=>rect.top>=sheet.top-.5&&rect.top<sheet.bottom);
            const sheet=sheets[page]??sheets[0];
            const block=node.parentElement.closest('[data-multicol]');
            const count=Number(block?.dataset.multicolCount||block?.dataset.multicol||0);
            const style=block?getComputedStyle(block):null;
            const columnWidth=style?parseFloat(style.getPropertyValue('--multicol-column-width')):0;
            const textWidth=style?parseFloat(style.getPropertyValue('--multicol-text-width')):0;
            const columnSep=count>1&&textWidth>0?(textWidth-count*columnWidth)/(count-1):0;
            found[target]={page,x:rect.left-sheet.left,y:rect.top-sheet.top,
              column:block&&columnWidth>0?Math.max(0,Math.min(count-1,
                Math.floor((rect.left-sheet.left-(block.getBoundingClientRect().left-sheet.left))/(columnWidth+columnSep)))):0,
              blockLeft:block?block.getBoundingClientRect().left-sheet.left:0,
              columnWidth,columnSep,count};
          }
        }
        const rules=[];
        for(const block of document.querySelectorAll('.ProseMirror [data-multicol]')){
          const rect=block.getBoundingClientRect();
          const style=getComputedStyle(block);
          if(style.backgroundImage==='none')continue;
          const layerCount=style.backgroundImage.split(/,(?![^(]*\))/).length;
          const positions=style.backgroundPosition.split(',').slice(0,layerCount).map(value=>value.trim().split(/\s+/).map(parseFloat));
          const sizes=style.backgroundSize.split(',').slice(0,layerCount).map(value=>value.trim().split(/\s+/).map(parseFloat));
          for(const [index,position] of positions.entries()){
            if(!Number.isFinite(position[0])||!Number.isFinite(position[1]))continue;
            const sheet=sheets.find(candidate=>rect.top>=candidate.top-.5&&rect.top<candidate.bottom);
            if(!sheet)continue;
            rules.push({page:sheets.indexOf(sheet),x:rect.left-sheet.left+position[0],
              y:rect.top-sheet.top+position[1],width:sizes[index]?.[0]??0,
              height:sizes[index]?.[1]??0});
          }
        }
        return {found,rules};
      },['establishes','Preface','Alpha','Forced','Short','height.','page.','Four']);
      const findPdf=(text,pageIndex)=>{
        for(const page of pdf){const word=page.words.find(entry=>entry.text.startsWith(text));if(word)return {page:pdf.indexOf(page),word};}
        return null;
      };
      const refPDF=findPdf('establishes');
      for(const [text,expectedPage] of [['Preface',0],['Alpha',0],['Forced',0],['Short',1],['height.',1],['page.',2],['Four',3]]){
        const editor=measured.found[text];
        const reference=findPdf(text);
        assert.ok(editor&&reference,text);
        assert.equal(editor.page,reference.page,text+' page');
        assert.equal(editor.page,expectedPage,text+' expected page');
        // X is a column-start measurement: compare with the PDF word origin.
        assert.ok(Math.abs(editor.x*PT_PER_CSS-reference.word.x)<2.5,
          text+' x '+editor.x*PT_PER_CSS+' vs '+reference.word.x);
        // Y is compared relative to the preceding full-measure paragraph on the
        // first page (the browser's section spacing is outside multicols), and
        // absolutely on pages that begin at the body top.
        if(editor.page===0){
          const editorRef=measured.found.establishes;
          assert.ok(editorRef&&refPDF);
          const delta=(editor.y-editorRef.y)*PT_PER_CSS;
          const expected=reference.word.y-refPDF.word.y;
          assert.ok(Math.abs(delta-expected)<2.5,text+' y delta '+delta+' vs '+expected);
        }else{
          assert.ok(Math.abs(editor.y*PT_PER_CSS-reference.word.y)<2.5,
            text+' y '+editor.y*PT_PER_CSS+' vs '+reference.word.y);
        }
      }
      // Balanced content uses both columns; starred content stays in the first.
      assert.equal(measured.found['height.'].column,1,'balanced last line in column 2');
      assert.equal(measured.found['page.'].column,0,'starred last line in column 1');
      // Rules: same x and span on every page.
      for(const [pageIndex,count] of counts.entries()){
        const expectedRules=pdf[pageIndex].rules;
        const actualRules=measured.rules.filter(rule=>rule.page===pageIndex);
        assert.equal(actualRules.length,expectedRules.length,'rule count page '+(pageIndex+1));
        for(const [index,rule] of actualRules.entries()){
          const expected=expectedRules[index];
          assert.ok(Math.abs(rule.x*PT_PER_CSS-expected.x)<2,'rule x '+pageIndex+' '+index);
          assert.ok(Math.abs(rule.width*PT_PER_CSS-expected.width)<.4,'rule width');
          assert.ok(Math.abs((rule.y+rule.height)*PT_PER_CSS-expected.y1)<3,
            `rule bottom page ${pageIndex+1}: ${(rule.y+rule.height)*PT_PER_CSS} vs ${expected.y1}`);
          if(pageIndex>0)assert.ok(Math.abs(rule.y*PT_PER_CSS-expected.y)<3,
            `rule top page ${pageIndex+1}: ${rule.y*PT_PER_CSS} vs ${expected.y}`);
        }
        assert.equal(measured.rules.filter(rule=>rule.page===pageIndex).length,count-1);
      }
      // Preface spans the full text measure, not one column.
      const preface=measured.found.Preface;
      assert.ok(preface.x-preface.blockLeft<preface.columnWidth,'preface starts before the second column');
      // Editing and undo inside a column.
      const columnParagraph=page.locator('.ProseMirror [data-multicol] p').filter({hasText:/^Short balanced/}).first();
      await columnParagraph.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText('X');
      await page.waitForTimeout(500);
      assert.match(await columnParagraph.innerText(),/omega\.X/);
      await page.keyboard.press('ControlOrMeta+z');
      await page.waitForTimeout(500);
      assert.doesNotMatch(await columnParagraph.innerText(),/omega\.X/);
      console.log('PASS block-2c-step9 browser columns, balance, rules, preface, edit/undo');

      const sample=String.raw`\documentclass{article}
\begin{document}
First

\[x=y\]

\begin{tabular}{cc}
a&b\\c&d
\end{tabular}

\begin{figure}[ht]
\centering\rule{3cm}{1cm}
\caption{Wide}
\end{figure}

Last
\end{document}`;
      await page.locator('#file').setInputFiles({name:'objects.tex',mimeType:'text/plain',buffer:Buffer.from(sample)});
      const pm=page.locator('.ProseMirror').first();
      await pm.getByText('First',{exact:true}).first().waitFor();
      await pm.evaluate(el=>el.editor.commands.selectAll());
      await page.locator('[data-group=layout]').click();
      const apply=page.getByRole('button',{name:'Apply to selection'});
      async function format(count){
        if(!await apply.isVisible())await page.locator('[data-ribbon-group=layout-columns] .ribbon-group-toggle').click();
        await page.getByRole('combobox',{name:'Local columns'}).selectOption(String(count));
        await apply.click();
      }
      await format(2);
      await format(3);
      assert.equal(await pm.locator(':scope > [data-multicol="3"]').count(),2);
      assert.equal(await pm.locator('[data-multicol] [data-multicol]').count(),0);
      assert.equal(await pm.locator('[data-multicol] table').count(),1);
      assert.equal(await pm.locator('[data-multicol] .math-display').count(),1);
      await pm.evaluate(el=>{el.editor.commands.setTextSelection(7);el.editor.view.focus();});
      for(const value of ['Beta','Gamma']){
        await page.keyboard.press('ControlOrMeta+Shift+Enter');
        await page.keyboard.insertText(value);
      }
      await format(1);
      assert.equal(await pm.locator('[data-multicol]').count(),1);
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await pm.locator('[data-multicol]').count(),2);
      await page.locator('[data-source-mode=source]').click();
      const result=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      assert.equal(result.match(/\\columnbreak/g)?.length,2);
      assert.match(result,/First\s+\\columnbreak\s+Beta\s+\\columnbreak\s+Gamma/);
      assert.ok(result.includes(sample.slice(sample.indexOf('\\['),sample.indexOf('\\end{tabular}')+13)));
      assert.match(result,/\\end\{multicols\}\s+\\begin\{figure\}[\s\S]*\\end\{figure\}\s+\\begin\{multicols\}/);
      await page.locator('[data-source-mode=body]').click();

      const section=pm.locator('[data-multicol]');
      const loadSection=async body=>{
        const text='\\documentclass{article}\n\\usepackage{multicol}\n\\begin{document}\n'+
          '\\begin{multicols}{3}\n'+body+'\n\\end{multicols}\n\\end{document}';
        await page.locator('#file').setInputFiles({name:'edit-columns.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
        await page.waitForFunction(prefix=>document.querySelector('[data-multicol] p')?.textContent.startsWith(prefix),body.slice(0,4));
      };
      const readSource=async()=>{
        await page.locator('[data-source-mode=source]').click();
        const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
        await page.locator('[data-source-mode=body]').click();
        return text;
      };
      await loadSection('Alpha\n\nBravo\n\nCharlie\n\nDelta\n\nEcho\n\nFoxtrot');
      await page.waitForFunction(()=>{
        const rows=document.querySelectorAll('[data-multicol] > p');
        return rows.length===6 && rows[4].getBoundingClientRect().left>rows[2].getBoundingClientRect().left;
      });
      for(const row of await section.locator('p').all()){
        const box=await row.boundingBox();
        await page.mouse.click(box.x+box.width*.75,box.y+box.height/2);
        assert.ok(await row.evaluate(el=>{
          const {view,state}=el.closest('.ProseMirror').editor;
          return state.selection.head===view.posAtDOM(el,el.childNodes.length);
        }),'the blank part of a row belongs to that column');
      }
      const first=section.locator('p').first();
      const focus=()=>first.evaluate(el=>{
        const editor=el.closest('.ProseMirror').editor;
        editor.commands.setTextSelection(editor.view.posAtDOM(el,0)+3);
        editor.view.focus();
      });
      for(const key of ['Backspace','Delete']){
        await focus();
        await page.keyboard.press('ControlOrMeta+Shift+Enter');
        if(key==='Delete')await focus();
        else for(const action of ['Enter','Enter','Backspace','Backspace'])await page.keyboard.press(action);
        await page.keyboard.press(key);
        assert.equal(await first.textContent(),'Alpha');
        assert.equal(await pm.evaluate(el=>el.editor.state.selection.$from.parentOffset),3);
        await page.keyboard.press('ControlOrMeta+z');
        assert.equal(await first.textContent(),'Alp');
        await page.keyboard.press('ControlOrMeta+Shift+z');
        assert.equal(await first.textContent(),'Alpha');
      }
      await focus();
      for(let i=0;i<4;i++)await page.keyboard.press('Enter');
      const saved=await readSource();
      assert.equal(saved.match(/\\strut\{\}/g)?.length,3);
      await page.locator('#file').setInputFiles({name:'reopen.tex',mimeType:'text/plain',buffer:Buffer.from(saved)});
      await page.waitForFunction(()=>document.querySelectorAll('[data-multicol] > p').length===10);
      assert.deepEqual((await section.locator('p').allTextContents()).slice(0,5),['Alp','','','','ha']);

      await loadSection('Alpha % note\n\nBeta');
      await focus();
      await page.keyboard.press('ControlOrMeta+Shift+Enter');
      assert.equal(await section.locator('pre[data-raw]').count(),1);
      await page.keyboard.press('Backspace');
      assert.match(await readSource(),/Alpha % note\s+Beta/);

      await loadSection('Left\\columnbreak% keep\nRight\n\n\\columnbreak\n\nTail');
      await focus();
      await page.locator('[data-group=layout]').click();
      await format(1);
      const lifted=await readSource();
      assert.doesNotMatch(lifted,/\\(?:columnbreak|begin\{multicols)/);
      assert.match(lifted,/Left% keep\r?\nRight\s+Tail/);

      await loadSection('Test\\columnbreak Input');
      await first.evaluate(el=>{
        const editor=el.closest('.ProseMirror').editor;
        editor.commands.setTextSelection(editor.view.posAtDOM(el,0)+4);
        editor.view.focus();
      });
      await page.keyboard.press('Delete');
      assert.match(await readSource(),/TestInput/);

      // A single narrow paragraph can be several times taller than the
      // composed pages. Click the last visible word in the middle column.
      await loadSection(Array.from({length:550},(_,i)=>'paragraph'+i).join(' '));
      await page.waitForFunction(()=>document.querySelectorAll('.document-sheet').length>=3 &&
        document.querySelector('[data-multicol] .pagination-line-shift'));
      const hit=await first.evaluate(el=>{
        const editor=el.closest('.ProseMirror').editor;
        const page=el.closest('.document-page');
        const section=el.parentElement.getBoundingClientRect();
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        const range=document.createRange();
        for(let node;node=walker.nextNode();){
          range.selectNodeContents(node);
          const b=range.getBoundingClientRect();
          if(b.left<section.left+section.width/3 || b.right>=section.left+section.width*2/3-5)continue;
          return {x:b.right+3,y:b.top+b.height/2,end:editor.view.posAtDOM(node,node.length),
            overflow:page.scrollHeight-page.clientHeight};
        }
      });
      assert.ok(hit && hit.overflow<=1,JSON.stringify(hit));
      await page.mouse.click(hit.x,hit.y);
      assert.equal(await pm.evaluate(el=>el.editor.state.selection.head),hit.end);
      console.log('PASS column selection, break deletion, source, reopen and scroll bounds');

      let ctexart=false;
      try{execFileSync('kpsewhich',['ctexart.cls'],{stdio:'ignore'});ctexart=true;}catch{}
      if(ctexart){
        const mixed=compile(root,'mixed',fixture('multicol-mixed.tex'));
        await page.locator('input[type=file]').first().setInputFiles(join(FIXTURES,'multicol-mixed.tex'));
        await page.waitForFunction(count=>{
          const paper=document.querySelector('.document-page');
          return paper?.dataset.pageCount===String(count)&&document.fonts.status==='loaded';
        },mixed.length,{timeout:20000});
        const mixedTargets=await page.evaluate(targets=>{
          const sheets=[...document.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
          const walker=document.createTreeWalker(document.querySelector('.ProseMirror'),NodeFilter.SHOW_TEXT);
          const range=document.createRange();const found={};let node;
          while((node=walker.nextNode())){
            for(const target of targets){
              if(found[target])continue;
              const at=node.data.indexOf(target);
              if(at<0)continue;
              range.setStart(node,at);range.setEnd(node,at+target.length);
              const rect=[...range.getClientRects()].find(value=>value.width>0&&value.height>0);
              if(!rect)continue;
              const pageIndex=sheets.findIndex(sheet=>rect.top>=sheet.top-.5&&rect.top<sheet.bottom);
              const sheet=sheets[pageIndex]??sheets[0];
              found[target]={page:pageIndex,x:rect.left-sheet.left,y:rect.top-sheet.top};
            }
          }
          return found;
        },['preface','second','Final']);
        const mixedLeft=70.866;
        const mixedWidth=(612-2*mixedLeft-20)/3;
        const mixedColumn=(pageIndex,x)=>{
          const word=mixed[pageIndex].words.find(entry=>entry.text.startsWith('second')||entry.text.startsWith('preface')||entry.text.startsWith('Final'));
          return word;
        };
        for(const target of ['preface','second','Final']){
          const reference=mixed.flatMap((page,index)=>page.words.map(word=>({page:index,word})))
            .find(entry=>entry.word.text.startsWith(target));
          const actual=mixedTargets[target];
          assert.ok(reference&&actual,target);
          assert.equal(actual.page,reference.page,target+' mixed page');
          const expectedColumn=Math.max(0,Math.min(2,Math.floor((reference.word.x-mixedLeft)/(mixedWidth+10))));
          const actualColumn=Math.max(0,Math.min(2,Math.floor((actual.x*PT_PER_CSS-mixedLeft)/(mixedWidth+10))));
          assert.equal(actualColumn,expectedColumn,target+' mixed column');
        }
        for(const [index,page] of mixed.entries())assert.equal(page.rules.length,index===0?2:0,'mixed rules');
        console.log('PASS block-2c-step9 browser mixed 3-column geometry');
      }else console.log('SKIP block-2c-step9 mixed browser (ctexart not available)');
    }finally{
      await browser?.close();
      server.close();
      rmSync(root,{recursive:true,force:true});
    }
  }else console.log('SKIP block-2c-step9 browser (LINEAE_SKIP_COLUMN_BROWSER)');
})().catch(error=>{console.error(error);process.exitCode=1;});
