const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert=require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const evidenceDir=process.env.STAGE06_EVIDENCE || path.resolve('test-results/stage05-table-math');
fs.mkdirSync(evidenceDir,{recursive:true});
const product = process.env.STAGE05_APP || path.resolve(__dirname,'..');
const {chromium} = require(path.join(product, 'node_modules/playwright'));
const {revealToolbar, setIndentOnSave} = require(path.join(product, 'tests/workspace-ui-helpers.cjs'));
const {createServer} = require('node:http');
const sha = source => crypto.createHash('sha256').update(source).digest('hex');
const r = String.raw;
const mode = process.argv[2] || 'pilot';
const candidate=process.env.STAGE05_SHA||require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const log = path.join(evidenceDir, `${mode}${process.env.STAGE05_LABEL || ''}.jsonl`);
const rowTerm = ' \\\\';
const body = (part, extras='') => `\\documentclass{article}\n\\usepackage{amsmath,array,booktabs,tabularx,longtable,multirow}\n${extras}\\begin{document}\nLead.\n\n${part}\n\nTail.\n\\end{document}\n`;
const table = (rows,spec='ll') => `\\begin{tabular}{${spec}}\n${rows.join('\n')}\n\\end{tabular}`;
const plain = table(['alpha & beta'+rowTerm,'gamma & delta'+rowTerm]);
const float = `\\begin{table}[htbp]\n\\centering\n\\caption{Proof}\n\\label{tab:proof}\n${plain}\n\\end{table}`;
const tabularx = `\\begin{tabularx}{\\textwidth}{>{\\raggedright\\arraybackslash}Xl}\n\\toprule\nalpha & beta${rowTerm}\n\\midrule\ngamma & delta${rowTerm}\n\\bottomrule\n\\end{tabularx}`;
const spanned = table([r`\multicolumn{2}{c}{group}`+rowTerm,'alpha & beta'+rowTerm,'gamma & delta'+rowTerm]);
const tailedRule = table(['alpha & beta'+rowTerm,'gamma & delta'+rowTerm,r`\bottomrule`]);
const long = `\\begin{longtable}{ll}\n\\toprule\nFirst head & Field${rowTerm}\n\\midrule\\endfirsthead\nNext head & Field${rowTerm}\n\\midrule\\endhead\nContinue & More${rowTerm}\n\\endfoot\nLast foot & End${rowTerm}\n\\bottomrule\\endlastfoot\n${Array.from({length:90},(_,i)=>`Left${i} & Right${i}${rowTerm}`).join('\n')}\n\\end{longtable}`;
const wrapForms = [x=>`Inline $${x}$ end.`,x=>`Inline \\(${x}\\) end.`,x=>`\\[${x}\\]`,x=>`\\begin{equation}${x}\\label{eq:f}\\end{equation}`,x=>`\\begin{equation*}${x}\\end{equation*}`,x=>`\\begin{align}a&=1\\label{eq:a}\\\\\nb&=${x}\\notag\\end{align}`,x=>`\\begin{align*}a&=1\\\\\nb&=${x}\\end{align*}`,x=>`\\begin{gather}a=1\\\\\nb=${x}\\end{gather}`,x=>`\\[\\begin{aligned}a&=1\\\\b&=${x}\\end{aligned}\\]`,x=>`\\begin{equation}\\begin{split}a&=1\\\\b&=${x}\\end{split}\\end{equation}`];
const terms = [r`x`,r`\frac{a}{b}+x`,r`\sqrt{\frac{a}{b}}+x`,r`\int_0^1 t^2\,dt+x`,r`\sum_{i=0}^n i+x`,r`\lim_{t\to0}\sin(t)+x`,r`a_2^{n+1}+x`,r`\left(\frac{1}{2}\right)+x`,r`\widehat{\mathbf{v}}+x`,r`\operatorname{rank}(A)+x`,r`\text{rate}+x`,r`\begin{pmatrix}1&2\\3&4\end{pmatrix}+x`,r`\begin{bmatrix}a&b\\c&d\end{bmatrix}+x`,r`\begin{matrix}1&2\\3&4\end{matrix}+x`,r`\begin{cases}1&t>0\\0&t=0\end{cases}+x`,r`\begin{array}{cc}1&2\\3&4\end{array}+x`];
const rowsForCross = (lhs,rhs) => table([`alpha & $${lhs}$${rowTerm}`,`$${rhs}$ & delta${rowTerm}`]);
const seeds = [101, 743, 20261130, 4294967291, 1701,...(process.env.STAGE06_EXTRA?[2,17,31,59,97,173,307,601,997,20261201]:[])];
function rng(seed) {
  let state=seed>>>0;
  return length=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state/4294967296*length);};
}
const open = async (page,source,name='audit.tex') => {
  await page.locator('input#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
  await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.editor);
};
async function snapshot(page, keep=false, click=false){
  await page.evaluate(async keep=>{
    const root=await navigator.storage.getDirectory();
    window.auditTarget=await root.getFileHandle(`snapshot-${crypto.randomUUID()}.tex`,{create:true});
    window.auditSaveCalls=0;
    if(keep)window.auditDisk=window.auditTarget;
  },keep);
  if(click){
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    await page.locator('[data-tool=saveAs]').click();
  }else await page.locator('[data-tool=saveAs]').evaluate(e=>e.click());
  const deadline=Date.now()+30000;
  let actual;
  while(Date.now()<deadline){
    actual=await page.evaluate(async()=>{
      const status=document.querySelector('#status').textContent;
      const calls=window.auditSaveCalls;
      const pending=!document.querySelector('.document-status-save').hidden;
      const file=await window.auditTarget.getFile();
      const text=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await file.arrayBuffer());
      return {status,calls,pending,text};
    });
    if(actual.calls===1&&!actual.pending&&/^Saved(?:$| snapshot)/.test(actual.status)&&actual.text)return actual.text;
    await delay(15);
  }
  throw Error('Application save did not commit a nonempty snapshot: '+JSON.stringify(actual));
}
const cellLocator = (page,i)=>page.locator('.ProseMirror table tr').nth(Math.floor(i/2)).locator('td,th').nth(i%2);
async function cellClick(page,i,dbl=false){await cellLocator(page,i)[dbl?'dblclick':'click']();}
const lineEnd=process.platform==='darwin'?'Meta+ArrowRight':'End';
async function cellEdit(page,i,value){await cellClick(page,i);await page.keyboard.press(lineEnd);await page.keyboard.insertText(value);}
async function mathFocus(page,i){
  await page.locator('.ProseMirror math-field').nth(i).click();
  await page.waitForFunction(()=>document.activeElement?.localName==='math-field' && !document.activeElement._mathfield?.focusBlurInProgress);
}
async function mathEdit(page,i,key,index){
  await mathFocus(page,i);
  await page.keyboard.press('End');
  if(index==='suffix') await page.keyboard.press('ArrowLeft');
  if(index==='replace') await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press(key);
}
async function state(page){return page.evaluate(()=>{
  const pm=document.querySelector('.ProseMirror'),active=document.activeElement;
  const selection=pm.editor.state.selection;
  const fields=[...pm.querySelectorAll('math-field')].map(field=>{
    const box=field.getBoundingClientRect();
    return {value:field.value,focused:field===active,position:field.position,lastOffset:field.lastOffset,
      width:box.width,height:box.height,font:getComputedStyle(field).fontSize};
  });
  const formulas=[];pm.editor.state.doc.descendants(node=>{if(['math','mathBlock'].includes(node.type.name))formulas.push(node.attrs.latex);});
  return {mode:[...document.querySelectorAll('[data-source-mode]')].find(x=>x.getAttribute('aria-pressed')==='true')?.dataset.sourceMode,
    active:active.localName,fields,formulas,
    cells:[...pm.querySelectorAll('table tr')].map(tr=>[...tr.cells].map(td=>({text:td.querySelector('math-field')?.value??td.textContent,span:td.colSpan,rowSpan:td.rowSpan}))),
    raws:[...pm.querySelectorAll('pre[data-raw]')].length,selection:{from:selection.from,to:selection.to,type:selection.constructor.name,parent:selection.$head.parent.textContent},
    pages:pm.closest('.document-page')?.dataset.pageCount,status:document.querySelector('#status').textContent};
});}
async function setMode(page,value){await page.locator(`[data-source-mode=${value}]`).click();}
async function action(page,a){
  switch(a.op){
    case 'cell': return cellEdit(page,a.index,a.value);
    case 'cellClick': return cellClick(page,a.index,a.dbl);
    case 'replaceCellWord': await cellClick(page,a.index,true);return page.keyboard.insertText(a.value);
    case 'blankCell': await cellClick(page,a.index);await page.keyboard.press('Home');await page.keyboard.press('Shift+End');return page.keyboard.press('Backspace');
    case 'math': return mathEdit(page,a.index,a.key,a.position);
    case 'focus': return mathFocus(page,a.index);
    case 'formulaState': return page.evaluate(()=>{window.auditField=document.activeElement;});
    case 'focusContinuity': return page.evaluate(()=>({connected:window.auditField.isConnected,focused:window.auditField===document.activeElement,value:window.auditField.value}));
    case 'dragCells':{
      const from=await cellLocator(page,a.index).boundingBox(),to=await cellLocator(page,a.to).boundingBox();
      await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
      await page.mouse.down();
      await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:8});
      return page.mouse.up();
    }
    case 'selectCellRange':{
      await cellClick(page,a.index);
      return cellLocator(page,a.to).click({modifiers:['Shift']});
    }
    case 'layout':{
      await page.evaluate(()=>document.fonts.ready);
      const dest=path.join(evidenceDir,`browser-${a.name}${process.env.STAGE05_LABEL||''}.png`);
      await page.screenshot({path:dest});
      return page.evaluate(()=>{
        const pm=document.querySelector('.ProseMirror');
        const rect=e=>{const b=e.getBoundingClientRect();return [b.left,b.top,b.width,b.height];};
        const forms=[...pm.querySelectorAll('math-field')].map(field=>({value:field.value,rect:rect(field),
          glyphs:[...field.shadowRoot.querySelectorAll('.ML__mathit,.ML__cmr,.ML__frac-line')].filter(n=>!n.childElementCount).map(n=>({text:n.textContent,rect:rect(n),font:getComputedStyle(n).fontSize}))}));
        return {forms,paper:rect(document.querySelector('.document-page')),editor:rect(pm),
          tables:[...pm.querySelectorAll('table')].map(table=>({rect:rect(table),wrapper:rect(table.parentElement),rows:table.rows.length,
            metadata:table.hasAttribute('data-tabularx'),style:table.getAttribute('style'),cols:[...table.rows[0].cells].map(rect)}))};
      });
    }
    case 'key': return page.keyboard.press(a.key);
    case 'mode': return setMode(page,a.value);
    case 'text': return page.keyboard.insertText(a.value);
    case 'sourceAppend': {
      await page.locator('.cm-content').click();
      await page.keyboard.press('ControlOrMeta+End');return page.keyboard.insertText(a.value);
    }
    case 'sourceReplace':{
      const before=await snapshot(page);
      const after=before.replace(a.from,a.to);
      if(before===after)throw Error('Source fallback marker not found');
      await setMode(page,'source');
      await page.locator('.cm-content').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText(after);
      return;
    }
    case 'paste':{
      await page.evaluate(async value=>navigator.clipboard.writeText(value),a.value);
      return page.keyboard.press('ControlOrMeta+v');
    }
    case 'toolbar':{
      await revealToolbar(page);
      await page.locator('[data-group=table]').click();
      const control=page.locator('.ribbon button').filter({visible:true}).and(page.getByRole('button',{name:a.name,exact:true}));
      return control.click();
    }
    case 'save':return snapshot(page,true,true);
    case 'reopen':{
      await open(page,body('Different document marker.')); // Force the subsequent open to replace a different document.
      await page.waitForFunction(()=>document.querySelector('.ProseMirror').textContent.includes('Different document marker.'));
      await revealToolbar(page);
      await page.locator('[data-group=files]').click();
      await page.locator('[data-tool=open]').click();
      return page.waitForFunction(()=>!document.querySelector('.ProseMirror').textContent.includes('Different document marker.')).then(()=>undefined);
    }
    case 'zoom':return page.locator('.document-status input[type=range]').evaluate((el,val)=>{
      el.value=String(val);el.dispatchEvent(new Event('input',{bubbles:true}));
    },a.value);
  }
  throw Error('Unknown action '+a.op);
}
const key = key=>({op:'key',key});
const cell = (index,value)=>({op:'cell',index,value});
const math = (index,key,position)=>({op:'math',index,key,position});
const exp = (steps,wanted)=>({steps,wanted});
function generated(family){
  const groups=[];
  for(const seed of seeds){
    const next=rng(seed), count=family==='cross'?10:20;
    for(let i=0;i<count;i++){
      const name=`${family}-${seed}-${String(i).padStart(2,'0')}`;
      const suffix='abcdefghijklmnopqrstuvwxyz'[next(26)];
      if(family==='table'){
        const values=['alpha','beta','gamma','delta'], t=next(4), j=next(4), structure=[plain,float,tabularx,tailedRule][next(4)];
        const first=i%5===0?'中文':suffix,second=i%4===0?'ZZ':'Q';
        const source=body(structure), current=source.replace(values[t],values[t]+first);
        let end=current.replace(values[j]+(j===t?first:''),values[j]+(j===t?first:'')+second);
        const steps=[exp([cell(t,first)],current),exp([cell(j,second)],end)];
        if(i%4===1){steps.push(exp([key('ControlOrMeta+z')],null),exp([key('ControlOrMeta+y')],end));}
        if(i%4===2)steps.push(exp([{op:'mode',value:'split'},{op:'mode',value:'body'}],end));
        groups.push({name,seed,family,source,steps});
      }else if(family==='math'){
        const form=i%3===0?next(wrapForms.length):next(5),term=terms[next(terms.length)],value=term+i;
        const source=body(wrapForms[form](value));
        const where=form>=5?'replace':undefined;
        // End lands after the last editable term in these fixtures. Use the source route
        // when the import explicitly presents the complete formula as Raw.
        const wanted=source.replace(value,value+suffix);
        const steps=[exp([math(0,suffix)],wanted),exp([key('Backspace')],source),
          exp([{op:'mode',value:'source'},{op:'mode',value:'body'}],source)];
        const rawSteps=[exp([{op:'sourceReplace',from:value,to:value+suffix}],wanted),
          exp([{op:'sourceReplace',from:value+suffix,to:value}],source),exp([{op:'mode',value:'body'}],source)];
        groups.push({name,seed,family,source,steps,rawSteps});
      }else{
        const x=`x${next(9)}`, y=`y${next(9)}`, t=next(2)?0:3;
        const source=body(rowsForCross(x,y));
        const which=next(2), formula=which===0?x:y;
        const first=source.replace(`$${formula}$`,`$${formula}${suffix}$`);
        groups.push({name,seed,family,source,steps:[exp([math(which,suffix)],first),
          exp([cell(t,'Z')],first.replace(t===0?'alpha':'delta',t===0?'alphaZ':'deltaZ'))]});
      }
    }
  }
  return groups;
}

const focused = [
  {name:'math-comment-delete',source:body('\\[x+ % Keep mathematical rationale\ny\\]'),steps:[exp([{op:'focus',index:0},key('End'),key('Shift+Home'),key('Backspace'),key('Backspace')],body('% Keep mathematical rationale\n'))]},
  {name:'cell-exact-noop',source:body(tailedRule),steps:[exp([cell(0,'X')],body(tailedRule).replace('alpha','alphaX')),exp([key('Backspace')],body(tailedRule)),exp([{op:'save'}],body(tailedRule)),exp([{op:'reopen'}],body(tailedRule))]},
  {name:'cell-save-undo-reopen',source:body(float),steps:[exp([cell(3,'Z')],body(float).replace('delta','deltaZ')),exp([key('ControlOrMeta+z')],body(float)),exp([key('ControlOrMeta+y')],body(float).replace('delta','deltaZ')),exp([{op:'save'}],body(float).replace('delta','deltaZ')),exp([{op:'reopen'}],body(float).replace('delta','deltaZ'))]},
  {name:'cell-tabularx-save-undo-reopen',source:body(tabularx),steps:[exp([cell(1,'Z')],body(tabularx).replace('beta','betaZ')),exp([key('ControlOrMeta+z')],body(tabularx)),exp([key('ControlOrMeta+y')],body(tabularx).replace('beta','betaZ')),exp([{op:'save'}],body(tabularx).replace('beta','betaZ')),exp([{op:'reopen'}],body(tabularx).replace('beta','betaZ'))]},
  {name:'math-label-edit',source:body(wrapForms[3]('x')),steps:[exp([math(0,'y')],body(wrapForms[3]('xy'))),exp([key('Backspace')],body(wrapForms[3]('x')))]},
  {name:'table-cross-paste',source:body(rowsForCross('x','y')),steps:[exp([{op:'cellClick',index:0},key(lineEnd),{op:'paste',value:' $a+b$'}],body(rowsForCross('x','y')).replace('alpha &','alpha $a+b$ &')),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-cross-paste-multiple-spaces',source:body(rowsForCross('x','y')),steps:[exp([{op:'cellClick',index:0},key(lineEnd),{op:'paste',value:'  $a+b$  '}],body(rowsForCross('x','y')).replace('alpha &','alpha\\space{}\\space{}$a+b$\\space{}\\space{} &')),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-math-key-insertion',source:body(plain),steps:[exp([{op:'cellClick',index:0},key('End'),key('$'),key('x'),key('ArrowRight')],null)]},
  {name:'table-child-ampersands',source:body(rowsForCross(terms[11],'y')),steps:[exp([],body(rowsForCross(terms[11],'y')))]},
  {name:'table-row-add',source:body(float),steps:[exp([{op:'cellClick',index:3},{op:'toolbar',name:'＋ Row'}],null),exp([key('ControlOrMeta+z')],body(float)),exp([key('ControlOrMeta+y')],null),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-col-add',source:body(tabularx),steps:[exp([{op:'cellClick',index:0},{op:'toolbar',name:'＋ Column'}],null),exp([key('ControlOrMeta+z')],body(tabularx))]},
  {name:'table-col-delete',source:body(float.replace('{ll}','{lr}')),steps:[exp([{op:'cellClick',index:0},{op:'toolbar',name:'－ Column'}],body(float.replace('{ll}','{r}').replace('alpha &','').replace('gamma &',''))),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-row-delete',source:body(spanned),steps:[exp([{op:'cellClick',index:0},{op:'toolbar',name:'－ Row'}],null),exp([key('ControlOrMeta+z')],body(spanned))]},
  {name:'table-empty-edit',source:body(table(['alpha & beta'+rowTerm,'gamma & '+rowTerm])),steps:[exp([cell(3,'Z')],null)]},
  {name:'table-word-doubleclick',source:body(plain),steps:[exp([{op:'replaceCellWord',index:1,value:'NEW'}],body(plain).replace('beta','NEW')),exp([{op:'blankCell',index:3}],null)]},
  {name:'table-long',source:body(long,r`\usepackage[a4paper,textheight=8cm]{geometry}`+'\n'),steps:[exp([{op:'zoom',value:144}],null)]},
  {name:'math-matrix-noop',source:body(wrapForms[0](terms[11])),steps:[exp([math(0,'y'),key('Backspace')],body(wrapForms[0](terms[11]))),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'math-nolimits',source:body(wrapForms[0](r`\sum\nolimits_{i=1}^n i+\lim_{t\to0}t+x`)),
    steps:[exp([math(0,'y')],body(wrapForms[0](r`\sum\nolimits_{i=1}^n i+\lim_{t\to0}t+xy`)))]},
  {name:'math-edit-control',source:body(wrapForms[0]('x+y')),steps:[exp([{op:'focus',index:0},{op:'formulaState'},key('End'),key('ArrowLeft'),key('z'),{op:'focusContinuity'}],body(wrapForms[0]('x+zy'))),
    exp([key('ControlOrMeta+z')],body(wrapForms[0]('x+y'))),exp([key('ControlOrMeta+y')],body(wrapForms[0]('x+zy'))),exp([key('Escape')],null)]},
  {name:'math-selection-cut',source:body(wrapForms[0]('x+y')),steps:[exp([math(0,'z','replace')],body(wrapForms[0]('x+z'))),
    exp([key('End'),key('Shift+Home'),key('Backspace')],null),exp([key('Backspace')],null)]},
  {name:'math-paste',source:body(wrapForms[0]('x')),steps:[exp([{op:'focus',index:0},key('End'),{op:'paste',value:r`+\frac{a}{b}`}],null)]},
  {name:'math-custom',source:body(r`\begin{custommath}a=b\end{custommath}`,(r`\newenvironment{custommath}{\begin{equation*}}{\end{equation*}}`+'\n')),steps:[exp([],null)]},
  {name:'table-copypaste',source:body(rowsForCross('x','y')),steps:[exp([{op:'dragCells',index:0,to:3},key('ControlOrMeta+c')],null),
    exp([{op:'cellClick',index:0},key('ControlOrMeta+v')],null),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-merge-row',source:body(plain),steps:[exp([{op:'dragCells',index:0,to:1},{op:'toolbar',name:'Merge'}],null),exp([{op:'toolbar',name:'Split'}],null)]},
  {name:'table-merge-column',source:body(plain),steps:[exp([{op:'dragCells',index:0,to:2},{op:'toolbar',name:'Merge'}],null),exp([{op:'toolbar',name:'Split'}],null)]},
  {name:'table-merge-save',source:body(plain),steps:[exp([{op:'dragCells',index:0,to:2},{op:'toolbar',name:'Merge'}],null),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-split-save',source:body(plain),steps:[exp([{op:'dragCells',index:0,to:2},{op:'toolbar',name:'Merge'},{op:'toolbar',name:'Split'}],null),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-fixed-add-column',source:body(plain.replace('{ll}','{lr}')),steps:[exp([{op:'cellClick',index:0},{op:'toolbar',name:'＋ Column'}],null),exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'table-matrix-reopen',source:body(plain),steps:[exp([{op:'cellClick',index:0},key('End'),{op:'paste',value:r`$\begin{pmatrix}1&2\\3&4\end{pmatrix}$`}],null),
    exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'math-comment-noop',source:body('\\[x+ % Keep mathematical rationale\ny\\]'),steps:[exp([math(0,'z'),key('Backspace')],body('\\[x+ % Keep mathematical rationale\ny\\]')),
    exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
  {name:'math-split-environment',source:body(wrapForms[9]('x')),steps:[exp([],body(wrapForms[9]('x')))]},
  {name:'tabularx-width-float',source:body(float.replace(plain,tabularx)),steps:[exp([{op:'layout',name:'tabularx-width-float'}],null)]},
  {name:'tabularx-width-standalone',source:body(tabularx),steps:[exp([{op:'layout',name:'tabularx-width-standalone'}],null)]},
  {name:'tabularx-width-span',source:body(tabularx.replace('alpha & beta',r`\multicolumn{2}{l}{Group}`)),steps:[exp([{op:'layout',name:'tabularx-width-span'}],null)]},
  {name:'math-parens-raw',source:body(r`Inline \(f(x)\) end.`),steps:[exp([{op:'layout',name:'math-parens-raw'}],body(r`Inline \(f(x)\) end.`))]},
  {name:'math-parens-control',source:body('Inline $f(x)$ end.\n\nInline \\(x\\) end.'),steps:[exp([{op:'layout',name:'math-parens-control'}],null)]},
  {name:'cross-discard-input',source:body(rowsForCross('x4','y3')),
    steps:[exp([math(1,'x'),cell(3,'Z')],body(rowsForCross('x4','y3x')).replace('delta','deltaZ')),
      exp([{op:'save'}],null),exp([{op:'reopen'}],null)]},
];


const commentFormula='\\[x+ % Keep mathematical rationale\ny\\]';
for(const [suffix,source] of [
 ['crlf',body(commentFormula).replaceAll('\n','\r\n')],
 ['neighbors',body('% Before formula\n\n'+commentFormula+'\n\n% After formula')],
 ['line-end',body(commentFormula+' % End-of-line rationale')],
]) {
 const formula=suffix==='crlf'?commentFormula.replaceAll('\n','\r\n'):commentFormula;
 const comment=suffix==='crlf'?'% Keep mathematical rationale\r\n':'% Keep mathematical rationale\n';
 focused.push({name:'math-comment-delete-'+suffix,source,steps:[exp([{op:'focus',index:0},key('End'),key('Shift+Home'),key('Backspace'),key('Backspace')],source.replace(formula,comment))]});
}


const cycleSource=body(plain.replace('{ll}','{lr}'));
const cycleAdded=cycleSource.replace('{lr}','{llr}').replace('alpha & beta','alpha &  & beta').replace('gamma & delta','gamma &  & delta');
focused.push({name:'table-column-cycle',source:cycleSource,steps:[
 exp([{op:'cellClick',index:0},{op:'toolbar',name:'＋ Column'}],cycleAdded),
 exp([{op:'cellClick',index:1},{op:'toolbar',name:'－ Column'}],cycleSource),
 exp([{op:'cellClick',index:0},{op:'toolbar',name:'＋ Column'}],cycleAdded),
 exp([key('ControlOrMeta+z')],cycleSource),exp([key('ControlOrMeta+y')],cycleAdded)
]});

function corpusCases(){
  const corpus=process.env.STAGE05_CORPUS;
  if(!corpus)throw new Error('STAGE05_CORPUS is required only for the manuscript replay');
  const rows=fs.readFileSync(path.join(evidenceDir,'corpus-features.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
  const features=['tabular','tabular*','tabularx','longtable','array','multicolumn','multirow','booktabs','custom-column-definition','nested-table/array','math-in-table',
    '$...$',r`\(...\)`,r`\[...\]`,'equation','equation*','align','align*','aligned','gather','split','cases','matrix','pmatrix','bmatrix'];
  const seen=new Set();
  const cases=[];
  for(const feature of features){
    const candidates=rows.filter(x=>x.entry&&x.entry_counts[feature]&&!seen.has(x.id)).map(x=>({x,full:path.join(corpus,x.entry)}))
      .filter(v=>fs.statSync(v.full).size<70000).sort((a,b)=>fs.statSync(a.full).size-fs.statSync(b.full).size);
    for(const {x,full} of candidates){
      const source=fs.readFileSync(full,'utf8');
      if(source.includes('\ufffd')||!source.includes('\\begin{document}')||!source.includes('\\end{document}'))continue;
      if(sha(source)!==x.entry_sha256)continue;
      const descriptor=feature.replace(/[^A-Za-z]+/g,'_');
      cases.push({name:`${descriptor}-${x.id}`,family:'corpus',source,features:[feature],steps:[exp([{op:'mode',value:'split'},{op:'mode',value:'body'}],source)]});
      seen.add(x.id);break;
    }
  }
  return cases;
}

function layoutCases(){
  return ['formulas','columns','columns-no-p','columns-no-span','long-base','cjk-table'].map(name=>{
    const fixture=name.startsWith('columns-')?'columns':name;
    const layout=process.env.STAGE05_LAYOUT_FIXTURES;
    if(!layout)throw new Error('STAGE05_LAYOUT_FIXTURES is required only for the extended layout replay');
    let source=fs.readFileSync(path.join(layout,fixture,'main.tex'),'utf8');
    if(name==='columns-no-p')source=source.replace('Xlp{2cm}', 'Xll');
    if(name==='columns-no-span')source=source.replace(r`\multicolumn{3}{c}{Groups}`, 'Groups & Second & Third');
    return {name,family:'layout',source,steps:[exp([{op:'layout',name:name+'-document'}],source),
      ...(name==='formulas'||name==='columns'?[exp([{op:'focus',index:0},{op:'layout',name:name+'-focused'}],source)]:[])]};
  });
}

async function run(){
  const server=createServer((req,res)=>{
    const web=path.join(product,'apps/web');
    const url=new URL(req.url,'http://localhost');
    let file=path.resolve(web,'.'+url.pathname.replace(/\/$/,'/index.html'));
    if(!file.startsWith(web+path.sep))return res.writeHead(403).end();
    if(url.pathname==='/editor.mjs'&&process.env.STAGE05_BUNDLE)file=process.env.STAGE05_BUNDLE;
    const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.otf':'font/otf','.yaml':'text/plain','.wasm':'application/wasm'};
    const stream=fs.createReadStream(file);
    stream.on('error',()=>res.writeHead(404).end());
    stream.on('open',()=>{res.setHeader('Content-Type',type[path.extname(file)]??'application/octet-stream');stream.pipe(res);});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({locale:'en-US',viewport:{width:1536,height:1000},permissions:['clipboard-read','clipboard-write']});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e.stack||e)));
    page.on('dialog',dialog=>dialog.accept());
    await page.addInitScript(()=>{
      window.auditClipboard=null;
      const realWrite=navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText=async text=>{window.auditClipboard=text;await realWrite(text);};
      window.showSaveFilePicker=async()=>{window.auditSaveCalls++;return window.auditTarget;};
      window.showOpenFilePicker=async()=>[window.auditDisk];
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await setIndentOnSave(page,false);
    let failures=0;
    const scenarios=mode==='pilot'?[...focused,...generated('table').slice(0,3),...generated('math').slice(0,10),...generated('cross').slice(0,3)]
      :mode==='focused'?focused:mode==='corpus'?corpusCases():mode==='layout'?layoutCases():generated(mode);
    fs.writeFileSync(log,'');
    const select=process.env.STAGE05_CASE?.split('|');
    for(const q of scenarios.filter(q=>!select||select.some(pattern=>q.name.includes(pattern)))){
      const reruns=Number(process.env.STAGE05_REPEATS||1);
      for(let trial=1;trial<=reruns;trial++){
        const result={name:q.name,trial,seed:q.seed??null,family:q.family??'focused',features:q.features??[],initial:q.source,initial_sha256:sha(q.source),steps:[],errors:[],expectedBrowser:browser.version(),sha:candidate};
        errors.length=0;
        let actual;
        try{
          await setMode(page,'body');
          await open(page,q.source,q.name+'.tex');
          await page.waitForFunction(name=>document.querySelector('.tex-filename')?.textContent===name+'.tex',q.name);
          actual=await snapshot(page);
          result.initialActual=actual;
          result.initialState=await state(page);
          if(actual!==q.source)throw Error('Initial import differed from input');
          const rawRoute=q.rawSteps && !result.initialState.fields.length;
          result.route=rawRoute?'source-on-raw':'document';
          for(const [index,s] of (rawRoute?q.rawSteps:q.steps).entries()){
            const step={index,operations:s.steps,expected:s.wanted,asserted:s.wanted!=null};
            result.steps.push(step);
            for(const op of s.steps){const value=await action(page,op); if(value!==undefined)step.actionOutput=value;}
            step.beforeSaveModel=await state(page);
            actual=s.steps.at(-1)?.op==='save'?step.actionOutput:await snapshot(page);
            step.actual=actual;
            step.actual_sha256=sha(actual);
            step.model=await state(page);
            step.pass=s.wanted===null?null:actual===s.wanted&&(s.steps.at(-1)?.op!=='save'||step.actionOutput===s.wanted);
          }
          const last=result.steps.at(-1);
          const stateBefore=await state(page);
          if(q.name==='table-fixed-add-column') {
            assert.equal(actual,q.source.replace('{lr}','{llr}').replace('alpha & beta','alpha &  & beta').replace('gamma & delta','gamma &  & delta'));
            assert.deepEqual(stateBefore.cells.map(row=>row.length),[3,3]);
          }
          if(q.name==='table-matrix-reopen') {
            assert.equal(stateBefore.raws,0);assert.equal(stateBefore.cells.length,2);
            assert.equal(stateBefore.fields.length,1);assert.match(actual,/\\begin\{pmatrix\}1&2\\\\3&4\\end\{pmatrix\}/);
          }
          if(q.name==='table-merge-save'||q.name==='table-split-save') {
            const merged=q.name==='table-merge-save';
            const content=merged?'\\multirow{2}{*}{alpha\n\ngamma}':'alpha\n\ngamma';
            assert.equal(actual,q.source.replace('alpha & beta',content+' & beta').replace('gamma & delta',' & delta'));
            assert.equal(stateBefore.raws,0);assert.equal(stateBefore.cells.length,2);
            assert.equal(stateBefore.cells[0][0].text,'alphagamma');
            assert.equal(stateBefore.cells[0][0].rowSpan,merged?2:1);
          }
          if(q.name==='math-parens-raw') {
            assert.equal(stateBefore.raws,0);assert.deepEqual(stateBefore.formulas,['f(x)']);
            assert.equal(stateBefore.fields.length,1);
          }
          if(mode==='layout'&&q.name.startsWith('columns'))for(const step of result.steps) {
            const box=step.actionOutput;
            assert.ok(Math.abs(box.tables[0].rect[2]-box.editor[2])<1,'tabularx must retain declared full width');
          }
          const saved=await snapshot(page,true);
          assert.equal(saved,actual,'additional save must preserve all bytes');
          await action(page,{op:'reopen'});
          const reopened=await snapshot(page);
          assert.equal(reopened,actual,'save -> other document -> Open -> save must preserve all bytes');
          const reopenedState=await state(page);
          assert.deepEqual(reopenedState.formulas,stateBefore.formulas,'reopened formula model');
          assert.deepEqual(reopenedState.cells,stateBefore.cells,'reopened cells and spans');
          result.roundTrip={saved_sha256:sha(saved),reopened_sha256:sha(reopened),state:reopenedState};
          if(mode!=='cross'||q.name.includes('743')) {
            result.screenshot=mode+(process.env.STAGE05_LABEL||'')+'-'+q.name+'-'+trial+'-reopened.png';
            await page.screenshot({path:path.join(evidenceDir,result.screenshot)});
          }
          result.status=result.steps.some(x=>x.pass===false)?'DIFF':result.steps.some(x=>x.pass===true)?'PASS':'OBSERVED';
        }catch(error){result.status='ERROR';result.errors.push(error.stack);}
        result.errors.push(...errors);
        if(process.env.STAGE06_BUG==='112') {
          const first=result.steps[0];
          const ix=first?.operations[0]?.index;
          const expected=first?.expected;
          const wanted=expected?.match(/\$([^$]+)\$/g)?.map(x=>x.slice(1,-1));
          const passed=first?.actual===expected && first?.model.formulas[ix]===wanted?.[ix];
          result.accepted=passed;
        } else result.accepted=!result.errors.length && ['PASS','OBSERVED'].includes(result.status);
        if(!result.accepted)failures++;
        result.final=actual??null;
        result.final_sha256=typeof actual==='string'?sha(actual):null;
        if((mode==='focused'||mode==='pilot')&&result.status!=='PASS'){
          const file=`${mode}${process.env.STAGE05_LABEL||''}-${q.name}-${trial}.png`;
          try{await page.screenshot({path:path.join(evidenceDir,file)});result.screenshot=file;}catch(error){result.errors.push(String(error));}
        }
        fs.appendFileSync(log,JSON.stringify(result)+'\n');
        console.log(result.name,trial,result.status,result.errors[0]?.split('\n')[0]??'');
      }
    }
    if(failures)process.exitCode=1;
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
