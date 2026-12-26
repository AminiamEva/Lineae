const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { resolve, extname, sep, join } = require('node:path');
const assert = require('node:assert/strict');
const {chooseEngine,revealToolbar}=require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return res.writeHead(403).end();
  try {
    res.setHeader('Content-Type', {
      '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
      '.css': 'text/css', '.woff2': 'font/woff2', '.otf': 'font/otf',
    }[extname(path)] ?? 'application/octet-stream');
    const bundle=process.env.LINEAE_TEST_BUNDLE;
    res.end(await readFile(bundle && path===join(root,'editor.mjs') ? bundle : path));
  } catch { res.writeHead(404).end(); }
});

async function checkFormulaBoxes(page){
  const source=await readFile('tests/fixtures/math-cohomology-integrals.tex','utf8');
  // Both engines produce these (width, height, depth) triples in TeX points.
  // Reproduce with \setbox0=\hbox{$\displaystyle ...$} and \wd0, \ht0, \dp0.
  const reference={
    10:[[90.826,13.710,6.860],[120.228,10.500,13.861],[236.055,8.640,2.500],
        [111.665,14.905,9.111],[130.076,17.556,9.111],[137.693,15.644,10.472]],
    11:[[98.372,15.012,7.511],[129.699,11.498,15.332],[257.831,9.677,2.737],
        [121.540,16.537,9.929],[140.926,19.158,9.929],[148.757,17.381,11.485]],
    12:[[104.315,16.451,8.231],[136.543,12.600,16.556],[277.704,10.110,3.000],
        [129.987,17.628,10.833],[148.750,20.587,10.833],[157.233,18.473,12.389]],
  };
  for(const size of [10,11,12]){
    const text=source.replace(/\r?\n/g,size===10?'\r\n':'\n')
      .replace('\\documentclass','\\documentclass['+size+'pt]');
    await page.locator('#file').setInputFiles({name:'math'+size+'.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
    await page.locator('.ProseMirror .math-display math-field').nth(5).waitFor({state:'attached'});
    for(const engine of ['lualatex','xelatex']){
      // Engine preferences belong to the opened file.
      await chooseEngine(page,engine);
      await page.waitForFunction(({engine,size})=>{
        const paper=document.querySelector('.document-page');
        return paper?.dataset.engine===engine && Number(paper.dataset.classSize)===size &&
          !paper.hasAttribute('data-pagination-measuring') &&
          paper.querySelectorAll('.ProseMirror .math-display math-field').length===6;
      },{engine,size});
      const boxes=await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        return [...document.querySelectorAll('.ProseMirror .math-display math-field')].map(field=>{
          const root=field.shadowRoot,top=root.querySelector('.ML__strut');
          const rect=top.getBoundingClientRect(),bottom=root.querySelector('.ML__strut--bottom').getBoundingClientRect();
          const pt=parseFloat(getComputedStyle(top).height)/rect.height*72.27/96;
          return [root.querySelector('.ML__base').getBoundingClientRect().width*pt,
            rect.height*pt,(bottom.bottom-rect.bottom)*pt,rect.bottom*pt];
        });
      });
      const expected=reference[size];
      for(const [i,box] of boxes.entries()){
        const label=engine+' '+size+'pt formula '+(i+1);
        assert.ok(expected[i].every((value,j)=>Math.abs(box[j]-value)<.5),label+' box '+box);
        // In this fixture every pair uses belowdisplayshortskip plus lineskip.
        if(i){
          const step=expected[i-1][2]+(size===10?6:6.5)+1+expected[i][1];
          assert.ok(Math.abs(box[3]-boxes[i-1][3]-step)<.5,label+' baseline '+(box[3]-boxes[i-1][3]));
        }
      }
    }
  }
}

async function measureLegacyEditing(page,origin,artifactDirectory){
  const repetitions=Number(process.env.LINEAE_WARM_REPETITIONS);
  assert.ok(Number.isInteger(repetitions)&&repetitions>0&&repetitions<=1000);
  const destination=join(artifactDirectory,'legacy-browser');
  await mkdir(destination,{recursive:true});
  const coldStartup=performance.now();
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>Boolean(document.querySelector('.ProseMirror')?.editor));
  const coldWorkspaceMs=performance.now()-coldStartup;
  for(const pages of [10,100,300]){
    const source=await readFile(join(artifactDirectory,`lf-pages-${pages}`,'source-after.tex'));
    await page.goto(origin,{waitUntil:'networkidle'});
    const cold=performance.now();
    await page.locator('input#file').setInputFiles({name:`legacy-${pages}.tex`,mimeType:'text/plain',buffer:source});
    await page.waitForFunction(()=>/\\frac\{a\}\{b\}/.test(document.querySelector('math-field')?.value??''));
    const field=page.locator('math-field').first();
    await field.click();
    await field.evaluate(node=>{
      const editor=document.querySelector('.ProseMirror').editor;
      let started=null;
      window.legacyLatencySamples=[];
      node.addEventListener('keydown',event=>{
        if(event.key==='b'||event.key==='c')started=performance.now();
      },true);
      editor.on('update',()=>{
        if(started===null)return;
        const timestamp=started,transaction=performance.now()-timestamp;
        started=null;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          window.legacyLatencySamples.push({transaction,frame:performance.now()-timestamp});
        }));
      });
    });
    const coldImportMs=performance.now()-cold;
    for(let index=0;index<repetitions;index++){
      const previous=index%2?'c':'b',next=index%2?'b':'c';
      await field.evaluate((node,expected)=>{
        const model=node._mathfield.model;
        const fraction=model.root.branch('body').find(atom=>atom.type==='genfrac');
        const denominator=fraction?.branch('below')?.at(-1);
        if(denominator?.value!==expected)throw new Error('Expected denominator '+expected+' before editing');
        const end=model.offsetOf(denominator),start=model.offsetOf(denominator.leftSibling);
        node.selection={ranges:[[start,end]],direction:'forward'};
      },previous);
      await field.press(next);
      await page.waitForFunction(({count,value})=>window.legacyLatencySamples.length===count&&
        document.querySelector('math-field')?.value.includes('\\frac{a}{'+value+'}'),{count:index+1,value:next});
    }
    const samples=await page.evaluate(()=>window.legacyLatencySamples);
    const percentiles=segment=>{
      const ordered=samples.map(sample=>sample[segment]).sort((a,b)=>a-b);
      const percentile=value=>ordered[Math.ceil(value*ordered.length)-1];
      return {p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99)};
    };
    const result={pages,repetitions,coldWorkspaceMs,coldImportMs,transaction:percentiles('transaction'),frame:percentiles('frame'),samples,
      scope:'Same source and denominator replacements as rtex. Browser keydown to editor update and animation frame, excluding physical display scan-out.'};
    await writeFile(join(destination,`lf-pages-${pages}.json`),JSON.stringify(result,null,2)+'\n');
    console.log(`Legacy ${pages} pages, ${repetitions} edits, transaction P95 ${result.transaction.p95Ms.toFixed(2)}ms, frame P95 ${result.frame.p95Ms.toFixed(2)}ms`);
  }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless:true, ...(process.env.LINEAE_EDGE==='1'?{channel:'msedge'}:{}) });
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 1000 } });
    if(process.env.LINEAE_LEGACY_LATENCY_DIR){
      await measureLegacyEditing(page,'http://127.0.0.1:'+server.address().port,process.env.LINEAE_LEGACY_LATENCY_DIR);
      return;
    }
    const mod=process.platform==='darwin'?'Meta':'Control';
    if(process.env.LINEAE_TEST_NATIVE_PREVIEW==='1')
      await page.addInitScript(require('./native-math/mock-bridge.cjs'));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'networkidle' });
    // MathLive initialization can outlive network idle; file import listeners
    // are installed with the editor, so wait before choosing the first file.
    await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')?.editor));
    await require('./matrix-fraction-clearance.cjs').testMatrixFractionClearance(page);
    if(process.env.LINEAE_TEST_NATIVE_PREVIEW!=='1') {
      const proseMath='\\documentclass{article}\n\\newcommand{\\vx}[1]{\\ensuremath{\\vec{#1}}}\n'+
        '\\begin{document}\nValue \\ensuremath {x^2} and \\vx{a}.\n\nA \\alpha+\\beta end.\n\\end{document}';
      await page.locator('#file').setInputFiles({name:'prose-math.tex',mimeType:'text/plain',buffer:Buffer.from(proseMath)});
      const previews=page.locator('.ProseMirror [data-raw-inline] math-field');
      await previews.nth(1).waitFor();
      assert.deepEqual(await previews.evaluateAll(fields=>fields.map(f=>[f.value,f.readOnly,f.inert])),
        [['\\vec{a}',true,true],['\\alpha+\\beta',true,true]]);
      const ensured=page.locator('.ProseMirror [data-math] math-field').first();
      await ensured.click();
      await page.keyboard.press('End');
      await page.keyboard.type('q');
      await page.keyboard.press('ArrowRight');
      await page.locator('[data-source-mode=source]').click();
      assert.equal(await page.locator('.tex-code .cm-content').evaluate(e=>e.cmView.view.state.doc.toString()),
        proseMath.replace('x^2','x^2q'));
      await page.locator('[data-source-mode=body]').click();
      await checkFormulaBoxes(page);
      await require('./math-tex-rendering.cjs').checkTexMathRendering(page,mod);
      await page.evaluate(()=>{
        const fixture=document.createElement('div');
        fixture.id='formula-focus-fixture';
        fixture.innerHTML='<div><math-field>x</math-field></div><button>Other control</button><math-field>y</math-field>';
        document.body.append(fixture);
        const field=fixture.querySelector('math-field');
        field.focus();
        field.shadowRoot.querySelector('[part~="keyboard-sink"]').focus();
        field.parentElement.hidden=true;
        fixture.querySelector('button').focus();
      });
      await page.waitForFunction(()=>!document.querySelector('#formula-focus-fixture math-field')._mathfield.focusBlurInProgress);
      const nextField=page.locator('#formula-focus-fixture > math-field');
      await nextField.evaluate(field=>{
        field.parentElement.firstElementChild.remove();
        field.focus();
      });
      await page.waitForFunction(()=>document.activeElement?.matches('#formula-focus-fixture > math-field'));
      await page.keyboard.type('z');
      assert.match(await nextField.evaluate(field=>field.value),/z/,'A removed formula cannot block typing into the next field');
      await nextField.evaluate(field=>field.parentElement.remove());

      const formula='\\frac{x_1}{y^2}';
      const lines=Array.from({length:80},(_,index)=>'Line '+index+' $'+formula+'$.');
      await page.locator('input[type=file]').setInputFiles({name:'many-formulas.tex',mimeType:'text/plain',
        buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n'+lines.join('\n\n')+'\n\\end{document}\n')});
      const fields=page.locator('.ProseMirror .math-inline math-field');
      await fields.nth(79).waitFor({state:'attached'});
      await page.evaluate(formula=>{
        const ed=document.querySelector('.ProseMirror').editor;
        ed.commands.insertContentAt(ed.state.doc.content.size,{type:'paragraph',content:[
          {type:'text',text:'New '},{type:'math',attrs:{latex:formula,delimiter:'$'}},{type:'text',text:'.'}
        ]});
      },formula);
      await fields.nth(80).waitFor({state:'attached'});
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});
      const bounds=await fields.evaluateAll(nodes=>[nodes[0],nodes[79],nodes[80]].map(field=>{
        const box=field.getBoundingClientRect(),ink=field.shadowRoot.querySelector('.ML__base').getBoundingClientRect();
        return [box.width,box.height,ink.top-box.top,ink.height];
      }));
      assert.ok(bounds[2][0]>0 && bounds[2][3]>0);
      for(const imported of bounds.slice(0,2))for(const [index,value] of imported.entries())
        assert.ok(Math.abs(value-bounds[2][index])<0.1,'Imported formula and newly typed formula have the same metrics '+JSON.stringify(bounds));
      const last=fields.nth(79);
      await last.click();
      const handleOffset=await last.evaluate(field=>{
        const wrapper=field.closest('.math-inline'),box=wrapper.getBoundingClientRect();
        const handle=wrapper.querySelector('.math-drag-handle').getBoundingClientRect();
        return {left:handle.right<=box.left,dy:(handle.top+handle.bottom-box.top-box.bottom)/2};
      });
      assert.ok(handleOffset.left && Math.abs(handleOffset.dy)<1,
        'Inline formula handle is centered to the left: '+JSON.stringify(handleOffset));
      await last.press('b');
      assert.match(await last.evaluate(field=>field.value),/b/);
      assert.equal(await fields.nth(78).evaluate(field=>field.value),await fields.first().evaluate(field=>field.value));
    }
    await page.locator('input[type=file]').setInputFiles({
      name: 'math.tex', mimeType: 'text/plain',
      buffer: Buffer.from('\\documentclass{article}\n\\begin{document}\n\\[x\\]\n\\end{document}\n'),
    });
    await page.waitForFunction(() => document.querySelector('math-field')?.value === 'x');
    const field = page.locator('math-field');
    await field.click();
    if(process.env.LINEAE_TEST_NATIVE_PREVIEW==='1') {
      await page.locator('#native-tex-toggle').click();
      await page.waitForFunction(()=>document.querySelector('#native-tex-preview').dataset.state==='current');
    }
    const reset = async latex => {
      await field.evaluate((field, latex) => {
        // MathLive's replaceAll leaves empty containers behind in 0.108.
        field._mathfield.model.root.setChildren([], 'body');
        field.position = 0;
        field.value = latex;
        field.focus();
        field.position = 0;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }, latex);
      await page.waitForTimeout(30);
      assert.equal(await field.evaluate(field => field.value.replace(/\s|\\nolimits/g, '')), latex.replace(/\s|\\nolimits/g, ''), 'Reset replaces the previous formula');
    };
    const state = () => field.evaluate(field => ({
      value: field.value, position: field.position, ranges: field.selection.ranges,
    }));
    const normalized = value => value.replace(/\s|\\nolimits/g, '');
    await reset('');
    await field.evaluate(f=>f.executeCommand(['insert','\\operatorname{}']));
    await page.keyboard.type('rank');
    await page.waitForFunction(()=>[...document.querySelector('math-field').shadowRoot.querySelectorAll('.ML__cmr')]
      .map(el=>el.textContent).join('')==='rank',null,{timeout:3000});
    assert.equal((await state()).value,'\\operatorname{rank}');
    await reset('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}');
    await field.evaluate(f=>{f.position=f.lastOffset-1;});
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>document.querySelector('math-field').hasAttribute('data-empty-matrix-cell'));
    const hints=await field.evaluate(f=>[...f.shadowRoot.querySelectorAll('.ML__caret')]
      .filter(c=>c.getClientRects().length).map(c=>{
        const s=getComputedStyle(c,'::after');
        return [s.width===s.height,parseFloat(s.width)>0,s.animationName];
      }));
    assert.deepEqual(hints,[[true,true,'none']]);
    for(const key of ['Backspace','Delete']){
      await reset('ab');
      await field.evaluate(field=>{field.position=1;});
      await page.keyboard.press('Enter');
      const split=normalized((await state()).value);
      assert.equal(split,'\\begin{gathered}a\\\\b\\end{gathered}');
      if(key==='Delete')await page.keyboard.press('ArrowLeft');
      await page.keyboard.press(key);
      assert.equal((await state()).value,'ab');
      assert.equal((await state()).position,1);
      await page.keyboard.press(mod+'+z');
      assert.equal(normalized((await state()).value),split);
      await page.keyboard.press(mod+'+y');
      assert.equal((await state()).value,'ab');
    }
    // An empty trailing line is still a break, not a one-row array.
    for (const [at,key] of [[2,'Backspace'],[0,'Delete']]) {
      await reset('ab');
      await field.evaluate((f,at)=>{f.position=at;},at);
      await page.keyboard.press('Enter');
      if(key==='Delete')await page.keyboard.press('ArrowLeft');
      await page.keyboard.press(key);
      assert.equal((await state()).value,'ab','Merging the last break unwraps the display');
      assert.equal((await state()).position,at);
    }
    await reset('');
    for(const key of ['Enter','ArrowRight','Enter','Backspace','Backspace'])await page.keyboard.press(key);
    assert.equal((await state()).value,'');
    assert.equal((await state()).position,0);
    await reset('abc');
    await field.evaluate(f=>{f.position=1;});
    for(const key of ['Enter','Enter','ArrowRight','Enter'])await page.keyboard.press(key);
    assert.equal(normalized((await state()).value),'\\begin{gathered}a\\\\\\\\b\\\\c\\end{gathered}');
    await page.keyboard.press('Backspace');
    assert.equal(normalized((await state()).value),'\\begin{gathered}a\\\\\\\\bc\\end{gathered}');
    await page.keyboard.press(mod+'+z');
    await page.keyboard.press(mod+'+y');
    await page.locator('[data-source-mode=source]').click();
    await page.locator('[data-source-mode=body]').click();
    await field.click();
    await field.evaluate(f=>{
      // Rebuilding MathLive loses the identity of every row.
      const value=f.value;
      f.setValue('',{silenceNotifications:true});
      f.setValue(value,{silenceNotifications:true});
      f.position=4;
    });
    await page.keyboard.press('Backspace');
    assert.equal(normalized((await state()).value),'\\begin{gathered}a\\\\bc\\end{gathered}');
    assert.equal((await state()).position,3);
    await page.keyboard.press('Backspace');
    assert.equal((await state()).value,'abc');
    assert.equal((await state()).position,1);
    // Removing the middle row must not promote a cell boundary to the array.
    for (const backward of [false, true]) {
      await reset('\\begin{gathered}abc\\\\def\\\\ghi\\end{gathered}');
      await field.evaluate((field, backward) => {
        const model = field._mathfield.model;
        const array = model.root.body.find(atom => atom.type === 'array');
        const cell = array.getCell(1, 0);
        field.position = model.offsetOf(backward ? cell.at(-1) : cell[0]);
      }, backward);
      const key = backward ? 'Backspace' : 'Delete';
      for (let i = 0; i < 3; i++) await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), '\\begin{gathered}abc\\\\\\\\ghi\\end{gathered}', 'Only the middle row content is erased');
      await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), '\\begin{gathered}abc\\\\ghi\\end{gathered}', 'Deleting the empty middle row preserves its neighbors');
      assert.ok((await state()).ranges.every(([from, to]) => from === to), 'A cell boundary never selects the whole multiline array');
      await field.evaluate(field => field.executeCommand('undo'));
      assert.equal(normalized((await state()).value), '\\begin{gathered}abc\\\\\\\\ghi\\end{gathered}', 'Undo restores only the empty row');
      await field.evaluate(field => field.executeCommand('redo'));
      assert.equal(normalized((await state()).value), '\\begin{gathered}abc\\\\ghi\\end{gathered}', 'Redo preserves the neighboring rows');
    }
    for (const backward of [false, true]) {
      const key = backward ? 'Backspace' : 'Delete';
      // A selected alignment row can span several cells without selecting its
      // parent; deleting it must retain all the surrounding rows and formulas.
      await reset('\\sqrt{\\begin{aligned}a&b\\\\c&d\\\\e&f\\end{aligned}}');
      await field.evaluate(field => {
        const model = field._mathfield.model;
        const array = model.atoms.find(atom => atom.type === 'array');
        field.selection = { ranges: [[model.offsetOf(array.getCell(1, 0)[0]),
          model.offsetOf(array.getCell(1, 1).at(-1))]], direction: 'forward' };
      });
      await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), '\\sqrt{\\begin{aligned}a&b\\\\&\\\\e&f\\end{aligned}}', 'Selected middle row does not erase the other alignment cells');
      await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), '\\sqrt{\\begin{aligned}a&b\\\\e&f\\end{aligned}}', 'Removing a nested empty alignment row retains its outer radical');

      for (const row of [0, 1, 2]) {
        const rows = ['abc', 'def', 'ghi'];
        rows[row] = '';
        await reset('\\begin{gathered}' + rows.join('\\\\') + '\\end{gathered}');
        await field.evaluate((field, { row, backward }) => {
          const model = field._mathfield.model;
          const array = model.root.body.find(atom => atom.type === 'array');
          const cell = array.getCell(row, 0);
          field.position = model.offsetOf(backward ? cell.at(-1) : cell[0]);
        }, { row, backward });
        await page.keyboard.press(key);
        assert.equal(normalized((await state()).value),
          '\\begin{gathered}' + rows.filter((_, index) => index !== row).join('\\\\') + '\\end{gathered}',
          `Only the empty row ${row} is removed`);
      }
      await reset('\\begin{gathered}abc\\\\def\\\\ghi\\end{gathered}');
      await field.evaluate((field, backward) => {
        const model = field._mathfield.model;
        const array = model.root.body.find(atom => atom.type === 'array');
        const cell = array.getCell(1, 0);
        field.position = model.offsetOf(backward ? cell[0] : cell.at(-1));
      }, backward);
      await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), '\\begin{gathered}abc\\\\def\\\\ghi\\end{gathered}', 'A populated row boundary does not select or delete its parent array');
      assert.ok((await state()).ranges.every(([from, to]) => from === to), 'Boundary navigation keeps a collapsed caret');

      await reset('\\begin{matrix}a&b\\\\c&d\\end{matrix}');
      await field.evaluate(field => {
        const model = field._mathfield.model;
        const array = model.root.body.find(atom => atom.type === 'array');
        field.selection = { ranges: [[model.offsetOf(array.getCell(1, 0)[0]),
          model.offsetOf(array.getCell(1, 0).at(-1))]], direction: 'forward' };
      });
      await page.keyboard.press(key);
      const matrix = (await state()).value;
      await page.keyboard.press(key);
      assert.equal((await state()).value, matrix, 'An empty matrix cell never deletes the rest of the matrix or its row');
      assert.ok((await state()).ranges.every(([from, to]) => from === to), 'Matrix cell boundaries do not select the matrix');
    }
    const structures = [
      ['\\frac{ab}{cd}', 'genfrac'],
      ['\\frac{}{}', 'genfrac'],
      ['\\sqrt{abc}', 'surd'],
      ['\\sqrt{}', 'surd'],
      ['\\mathord{abc}', 'mord'],
      ['\\mathord{}', 'mord'],
      ['\\left(abc\\right)', 'leftright'],
      ['\\hat{abc}', 'accent'],
      ['\\overbrace{abc}', 'overunder'],
      ['\\boxed{abc}', 'box'],
      ['\\operatorname{foo}', 'mop'],
      ['\\begin{matrix}a&b\\\\c&d\\end{matrix}', 'array'],
      ['\\sum_{i=1}^{n}', 'extensible-symbol'],
    ];
    for (const [latex, type] of structures) {
      // Repeat inside a fraction: a nested deletion must never remove its parent.
      for (const nested of [false, true]) {
        for (const backward of [false, true]) {
          await reset(nested ? `\\frac{z+${latex}+w}{uv}` : `z+${latex}+w`);
          const range = await field.evaluate((field, { type, nested }) => {
            const model = field._mathfield.model;
            for (let end = 0; end <= field.lastOffset; end++) {
              const atom = model.at(end);
              if (atom.type !== type || !atom.hasChildren || (nested && atom.parent === model.root)) continue;
              return [model.offsetOf(atom.leftSibling), end];
            }
            throw new Error('Structure not found: ' + type);
          }, { type, nested });
          await field.evaluate((field, position) => { field.position = position; }, range[backward ? 1 : 0]);
          const before = await state();
          const key = backward ? 'Backspace' : 'Delete';
          await page.keyboard.press(key);
          const selected = await state();
          assert.equal(selected.value, before.value, `${key} first preserves ${latex}`);
          assert.deepEqual(selected.ranges, [range], `${key} selects the entire immediate structure, not its last offset`);
          const selectedLatex = await field.evaluate(field => field.getValue(field.selection));
          if (!latex.endsWith('{}')) assert.ok(selectedLatex.length > 0, 'The selection includes visible content');
          await page.keyboard.press(key);
          const removed = await state();
          assert.equal(normalized(removed.value), nested ? '\\frac{z++w}{uv}' : 'z++w', `${key} removes only ${latex}`);
          assert.equal(removed.position, range[0], 'Caret stays before the removed object');
          if (nested && backward && type === 'box') {
            await field.evaluate(field => field.executeCommand('undo'));
            assert.equal(normalized((await state()).value), normalized(before.value), 'Undo restores the nested structure');
            await field.evaluate(field => field.executeCommand('redo'));
            assert.equal(normalized((await state()).value), normalized(removed.value), 'Redo removes only the same nested structure');
          }
        }
      }
    }

    // Delete only the last letter of a slot, retaining its parent and other slots.
    for (const backward of [false, true]) {
      for (const latex of ['\\frac{a}{b}', '\\sqrt{a}', '\\int\\mathord{a}', '\\mathrm{a}', '\\text{a}']) {
        await reset(latex);
        await field.evaluate((field, backward) => {
          const model = field._mathfield.model;
          for (let end = 1; end <= field.lastOffset; end++) {
            if (model.at(end)?.command === 'a') { field.position = backward ? end : end - 1; return; }
          }
          throw new Error('Letter not found');
        }, backward);
        await page.keyboard.press(backward ? 'Backspace' : 'Delete');
        const expected=/^\\(?:mathrm|text)/.test(latex) ? '' : latex.replace('a}', '}');
        assert.equal(normalized((await state()).value), normalized(expected), 'One letter is removed without deleting its parent');
        await page.waitForFunction(() => !document.querySelector('math-field').shadowRoot
          .querySelector('.ML__content').textContent.includes('a'));
      }
    }
    for (const backward of [false, true]) {
      await reset('z+\\int\\mathord{\\placeholder{}}+w');
      await field.evaluate(field => {
        const model = field._mathfield.model;
        for (let offset = 0; offset <= field.lastOffset; offset++) {
          if (model.at(offset).type === 'placeholder') { field.position = offset; return; }
        }
      });
      const key = backward ? 'Backspace' : 'Delete';
      await page.keyboard.press(key);
      assert.match((await state()).value, /\\int/, 'Empty operator is selected before deletion');
      await page.keyboard.press(key);
      assert.equal(normalized((await state()).value), 'z++w', 'Empty operator leaves no stray body');
    }
    await reset('\\int\\mathord{}w');
    await field.evaluate(field => { field.position = field.lastOffset - 1; });
    await page.keyboard.press('Delete');
    assert.equal(normalized((await state()).value), '\\int\\mathord{}', 'Forward Delete after an empty body only removes the following letter');

    for (const backward of [false, true]) {
      await reset('z+\\int\\mathord{abc123}+w');
      await field.evaluate((field, backward) => {
        const model = field._mathfield.model;
        const group = model.root.body.find(atom => atom.command === '\\mathord');
        field.position = model.offsetOf(backward ? group.body.at(-1) : group.body[0]);
      }, backward);
      for (let count = 1; count <= 6; count++) {
        await page.keyboard.press(backward ? 'Backspace' : 'Delete');
        const remaining = backward ? 'abc123'.slice(0, -count) : 'abc123'.slice(count);
        assert.equal(normalized((await state()).value), `z+\\int\\mathord{${remaining}}+w`, 'Integral body is erased one letter/digit at a time');
      }
      await page.keyboard.press(backward ? 'Backspace' : 'Delete');
      assert.equal(normalized((await state()).value), 'z+\\int\\mathord{}+w', 'Empty body first selects its operator');
      await page.keyboard.press(backward ? 'Backspace' : 'Delete');
      assert.equal(normalized((await state()).value), 'z++w', 'Second press removes the empty operator without touching siblings');
    }
    // Start a real document for document-history assertions. Earlier cases
    // reset the private MathLive model repeatedly to exercise isolated atoms.
    await page.locator('input[type=file]').setInputFiles({
      name:'history.tex',mimeType:'text/plain',
      buffer:Buffer.from('\\documentclass{article}\n\\begin{document}\n\\[\\frac{z+\\boxed{abc}+w}{uv}\\]\n\\end{document}\n'),
    });
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.includes('\\boxed{abc}'));
    assert.equal(await page.locator('.ProseMirror').evaluate(node=>node.editor.can().undo()),false,
      'Opening a separate document must not retain the previous document’s undo steps');
    await field.click();
    if(process.env.LINEAE_TEST_NATIVE_PREVIEW==='1'){
      await page.locator('#native-tex-toggle').click();
      await page.waitForFunction(()=>document.querySelector('#native-tex-preview').dataset.state==='current');
    }
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD'&&
      !document.activeElement._mathfield?.focusBlurInProgress);
    const undoValue = (await state()).value;
    await page.waitForTimeout(600);
    await field.evaluate(field => {
      const model = field._mathfield.model;
      for (let offset = 0; offset <= field.lastOffset; offset++) {
        if (model.at(offset).type === 'box') { field.position = offset; return; }
      }
    });
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(()=>{
      const doc=document.querySelector('.ProseMirror')?.editor?.state.doc;
      return document.querySelector('math-field')?.value.replace(/\s/g,'')==='\\frac{z++w}{uv}'&&
        doc?.firstChild?.attrs.latex?.replace(/\s/g,'')==='\\frac{z++w}{uv}';
    });
    await page.keyboard.press(mod+'+z');
    await page.waitForFunction(value=>document.querySelector('math-field')?.value.replace(/\s/g,'')===
      value.replace(/\s/g,''),undoValue);
    assert.equal(normalized((await state()).value), normalized(undoValue), 'Editor undo restores the deleted structure');
    await page.keyboard.press(mod+'+y');
    await page.waitForFunction(()=>document.querySelector('math-field')?.value.replace(/\s/g,'')==='\\frac{z++w}{uv}');
    assert.equal(normalized((await state()).value), '\\frac{z++w}{uv}', 'Editor redo does not widen deletion');

    // Real arrow keys must visit every letter/digit, in both directions.
    for (const latex of [
      '\\int\\mathord{abc123}', '\\frac{ab12}{cd34}', '\\sqrt{ab12}',
      '\\text{abc123}', '\\mathrm{abc123}', '\\operatorname{abc123}', 'x^{ab12}',
    ]) {
      for (const backward of [false, true]) {
        await reset(latex);
        const leafOffsets = await field.evaluate((field, backward) => {
          const model = field._mathfield.model;
          const leaves = [];
          for (let offset = 1; offset <= field.lastOffset; offset++) {
            const atom = model.at(offset);
            if (!atom.hasChildren && /^[a-z0-9]$/.test(atom.command)) leaves.push(offset);
          }
          field.position = backward ? field.lastOffset : 0;
          return { leaves, end: backward ? 0 : field.lastOffset, limit: field.lastOffset + 5 };
        }, backward);
        const visited = new Set([(await state()).position]);
        for (let i = 0; i < leafOffsets.limit; i++) {
          if ((await state()).position === leafOffsets.end) break;
          await page.keyboard.press(backward ? 'ArrowLeft' : 'ArrowRight');
          visited.add((await state()).position);
        }
        for (const offset of leafOffsets.leaves) assert.ok(visited.has(offset), `Arrows must not skip leaf ${offset} in ${latex}, backward=${backward}, visited=${[...visited]}`);
      }
    }

    // Empty-row box shares the following row's glyph baseline, even after zoom.
    for (const zoom of [1, 1.5]) {
      await reset('abc');
      await page.evaluate(()=>document.fonts.ready);
      await field.evaluate((field, zoom) => { field.style.zoom = zoom; }, zoom);
      await field.evaluate(field => field.executeCommand('moveToMathfieldEnd'));
      await page.dispatchEvent('math-field', 'lineae-math-newline');
      if (zoom === 1) await page.dispatchEvent('math-field', 'lineae-math-newline');
      await page.waitForFunction(() => document.querySelector('math-field').hasAttribute('data-empty-matrix-cell'));
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const hint = await field.evaluate(field => {
        const caret = field.shadowRoot.querySelector('.ML__caret');
        const box = caret.getBoundingClientRect();
        const style = getComputedStyle(caret, '::after');
        return { center: box.y + (parseFloat(style.top) + parseFloat(style.height) / 2) * Number(field.style.zoom),
          fieldCenter: (field.getBoundingClientRect().left + field.getBoundingClientRect().right) / 2,
          containerCenter: (field.parentElement.getBoundingClientRect().left + field.parentElement.getBoundingClientRect().right) / 2 };
      });
      assert.ok(Math.abs(hint.fieldCenter - hint.containerCenter) < 1, 'Hidden drag handle does not shift display math');
      await page.keyboard.type('x');
      await page.waitForFunction(() => !document.querySelector('math-field').hasAttribute('data-empty-matrix-cell'));
      await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const glyphCenter = await field.evaluate(field => {
        const glyph = [...field.shadowRoot.querySelectorAll('.ML__mathit')].find(el => el.textContent === 'x');
        const rect = glyph.getBoundingClientRect();
        return (rect.top + rect.bottom) / 2;
      });
      assert.ok(Math.abs(glyphCenter - hint.center) < 3 * zoom,
        'Empty-row hint is aligned with the typed glyph: '+JSON.stringify({zoom,hintCenter:hint.center,glyphCenter}));
      assert.match((await state()).value, /\\\\ x\\end/);
    }
    await field.evaluate(field => { field.style.zoom = ''; });

    await reset('f_{j}^{i}+f_{j_k}^{2}+x_2');
    for(const size of [16,23]){
      await field.evaluate((field,size)=>{field.style.fontSize=size+'px';},size);
      await page.waitForFunction(()=>document.querySelector('math-field').shadowRoot.querySelectorAll('[data-lineae-script-sup]').length===2);
      const margins=await field.evaluate(field=>[...field.shadowRoot.querySelectorAll('.ML__msubsup')].flatMap(stack=>{
        const base=stack.previousElementSibling,upper=stack.firstElementChild?.firstElementChild?.firstElementChild?.lastElementChild;
        if(base?.textContent!=='f')return [];
        const expected=parseFloat(base.style.marginRight)*parseFloat(getComputedStyle(base).fontSize);
        return [{expected,sub:parseFloat(getComputedStyle(base).marginRight),sup:parseFloat(getComputedStyle(upper).marginLeft),label:upper.textContent}];
      }));
      assert.deepEqual(margins.map(row=>row.label),['i','2']);
      for(const row of margins)assert.ok(row.sub===0 && Math.abs(row.sup-row.expected)<.02,JSON.stringify(row));
    }
    await field.evaluate(field=>field.style.removeProperty('font-size'));

    const toggle = page.locator('#toolbar-collapse');
    const expanded = () => toggle.getAttribute('aria-expanded');
    // Give each view a distinct state, then revisit all three.
    if (await expanded() === 'true') await toggle.click();
    await page.locator('[data-source-mode=source]').click();
    if (await expanded() === 'false') await toggle.click();
    await page.locator('[data-source-mode=split]').click();
    if (await expanded() === 'true') await toggle.click();
    for (const [mode, expected] of [['body', 'false'], ['source', 'true'], ['split', 'false'], ['body', 'false']]) {
      await page.locator(`[data-source-mode=${mode}]`).click();
      await page.waitForTimeout(50);
      assert.equal(await expanded(), expected, `${mode} remembers its own toolbar state`);
    }
    const origin='http://127.0.0.1:'+server.address().port;
    await page.route(origin+'/',async route=>route.fulfill({contentType:'text/html',
      body:(await readFile(join(root,'index.html'),'utf8')).replace('data-typesetting-engine="auto"','data-typesetting-engine="xelatex"')}));
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>customElements.get('math-field')&&
      document.querySelector('.document-page')?.dataset.engine==='xelatex');
    const openTex=(name,tex)=>page.locator('input[type=file]').setInputFiles({
      name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(tex),
    });
    await openTex('formula-lines','\\documentclass{article}\n\\begin{document}\nAlpha\n\n$\\displaystyle\\frac{1}{n}$\n\nBeta\n\n\\[x\\]\n\nGamma\n\\end{document}');
    const prose=page.locator('.ProseMirror').first();
    for(const engine of ['xelatex','lualatex']){
      await chooseEngine(page,engine);
      await prose.locator('p').first().click();
      await page.keyboard.press('Home');
      for(const [key,rows] of [['ArrowDown',[1,2,3,4]],['ArrowUp',[3,2,1,0]]]){
        for(const row of rows){
          await page.keyboard.press(key);
          assert.equal(await prose.evaluate(el=>el.editor.state.selection.$from.index(0)),row,engine+' '+key);
        }
      }
    }
    await page.keyboard.press('End');
    await page.keyboard.press(mod+'+Shift+f');
    await page.keyboard.type('[a]');
    const inserted=prose.locator('p').first().locator('math-field');
    assert.equal(normalized(await inserted.evaluate(el=>el.value)),'\\displaystyle\\left\\lbracka\\right\\rbrack');
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>customElements.get('math-field')&&document.querySelector('.document-page')?.dataset.engine==='xelatex');
    const alignment='\\begin{alignat}{1}\r\na&=b\\label{first}\\\\*[6pt]\r\n'+
      'x&=d\\notag % edited row comment\r\n\\\\\r\ne&=f\\tag*{Last}% untouched comment\r\n\\end{alignat}';
    await openTex('xe-alignment','\\documentclass{article}\n\\usepackage[leqno,intlimits]{amsmath}\n\\begin{document}\n'+
      alignment+'\n\n\\[\\int_0^1 x\\]\n\\end{document}\n');
    const align=page.locator('.math-display math-field').first();
    const integral=page.locator('.math-display math-field').last();
    await page.waitForFunction(()=>document.querySelectorAll('.math-display math-field').length===2);
    assert.match(await integral.evaluate(field=>field.value),/\\int\\displaylimits/);
    assert.equal(await align.evaluate(field=>field.parentElement.querySelector('.math-equation-numbers').style.left),'0.4em');
    await align.click();
    await align.evaluate(field=>{
      const model=field._mathfield.model;
      for(let i=1;i<=field.lastOffset;i++)if(model.at(i).value==='x'){
        field.selection={ranges:[[i-1,i]],direction:'forward'};
        return;
      }
      throw new Error('Expected an editable alignment cell');
    });
    await page.keyboard.type('y');
    await page.waitForFunction(expected=>document.querySelector('.math-display')?.dataset.latex===expected,alignment.replace('x&','y&'));
    assert.equal(await align.evaluate(field=>field.parentElement.dataset.latex),alignment.replace('x&','y&'));

    await openTex('xe-boxed','\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\[\\boxed{x+y}\\]\n\\end{document}\n');
    // MathLive can replace its inner DOM between resolving a locator and
    // reading its style. Sample the first rendered box in the live field.
    const box=await page.waitForFunction(()=>{
      const field=document.querySelector('.math-display math-field');
      if(field?.value!=='\\boxed{x+y}')return null;
      const rule=field.shadowRoot?.querySelector('.ML__box');
      return rule?.getBoundingClientRect().height
        ? {width:parseFloat(getComputedStyle(rule).borderTopWidth)} : null;
    });
    assert.ok((await box.jsonValue()).width>0,
      'The Xe fraction override must preserve the visible amsmath box rule');
    const mixed=await readFile('tests/fixtures/chinese/math-mixed.tex','utf8');
    for(const [name,size] of [['article',10],['report',11],['book',12]]){
      await openTex(name,mixed.replace('a4paper,10pt]{article}','a4paper,'+size+'pt]{'+name+'}'));
      await page.waitForFunction(name=>document.querySelector('.document-page')?.dataset.documentClass===name&&
        document.querySelectorAll('.math-display[data-display-skip]').length===3,name);
      const local=await page.locator('.math-display').evaluateAll(boxes=>boxes.slice(1).map(box=>[
        box.dataset.displaySkip,parseFloat(box.style.marginBlockEnd),box.nextElementSibling?.dataset.afterDisplay,
      ]));
      assert.deepEqual(local.map(([skip,,continuation])=>[skip,continuation]),[['short','true'],['long',undefined]],name);
      // The margin is the box-offset-adjusted gap, so short below glue (7pt)
      // still has to leave less room than the size-dependent long glue.
      assert.ok(local[0][1]>0&&local[1][1]>local[0][1],name+' '+local.map(entry=>entry[1]));
    }
    const labeledList='\\begin{itemize}\n\\item[$\\bar{\\lambda}$:] First.\n'+
      '\\item[$T$:] Second.\n\\item[$\\sigma$:] Third.\n\\item Default.\n\\end{itemize}';
    await openTex('math-item-labels','\\documentclass{article}\n\\begin{document}\n'+labeledList+'\n\\end{document}\n');
    const labels=page.locator('.ProseMirror li[data-item-label]');
    await labels.first().waitFor();
    assert.equal(await labels.count(),3);
    const item=labels.last();
    assert.equal(await item.locator('.tex-item-label math-field').evaluate(field=>field.value),'\\sigma');
    assert.equal(await item.locator('.tex-item-label math-field').getAttribute('read-only'),'');
    const labelLayout=await labels.locator('.tex-item-label').evaluateAll(elements=>elements.map(label=>{
      const formula=label.querySelector('math-field').getBoundingClientRect();
      const range=document.createRange();
      range.selectNode(label.lastChild);
      const colon=range.getBoundingClientRect();
      const midpoint=(colon.top+colon.bottom)/2;
      const text=range.toString();
      range.setStart(label.nextSibling,0);
      range.setEnd(label.nextSibling,1);
      const body=range.getBoundingClientRect();
      return {text,inline:colon.left>=formula.right-0.5&&midpoint>formula.top&&midpoint<formula.bottom,
        beforeBody:colon.right<body.left&&midpoint>body.top&&midpoint<body.bottom};
    }));
    assert.deepEqual(labelLayout,Array.from({length:3},()=>({text:':',inline:true,beforeBody:true})),
      'Each colon follows its formula on the first line of the list item');
    assert.equal(await item.evaluate(li=>getComputedStyle(li,'::marker').content),'none');
    assert.equal(await labels.first().evaluate(li=>li.parentElement.lastElementChild.hasAttribute('data-item-label')),false);
    await item.locator('p').click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await page.locator('[data-source-mode="source"]').click();
    const body=await page.locator('.cm-content').textContent();
    assert.match(body,/\\item\[\$\\sigma\$:\] Third\.X/);
    await page.locator('[data-source-mode="body"]').click();

    // Display math inserted from the toolbar uses multiline delimiters and
    // stays out of isolated fields such as figure captions.
    const readPaperSource=async()=>{
      await page.locator('[data-source-mode="source"]').click();
      const text=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode="body"]').click();
      await page.locator('.ProseMirror').first().waitFor();
      return text;
    };
    const insertDisplayFromToolbar=async()=>{
      await revealToolbar(page);
      await page.locator('.ribbon-tabs [data-group=math]').click();
      await page.locator('.ribbon .tools:not([hidden]) [data-source-action="$$"]').click();
      await page.waitForTimeout(100);
    };
    const displayBase='\\documentclass{article}\n\\begin{document}\nAlpha.\n\nBeta.\n\\end{document}\n';
    await openTex('display-insert',displayBase);
    await prose.locator('p').first().click();
    await page.keyboard.press('End');
    await insertDisplayFromToolbar();
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    assert.ok((await readPaperSource()).includes('\\begin{document}\nAlpha.\n\\[\n\n\\]\n\nBeta.\n\\end{document}'),
      'toolbar display formats multiline delimiters in the source');

    await openTex('display-blank-line',displayBase);
    await prose.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await insertDisplayFromToolbar();
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    assert.ok((await readPaperSource()).includes('Alpha.\\par\n\n\\[\n\n\\]\n\nBeta.'),
      'toolbar display replaces an internal blank line without extra blank lines');

    const emptyArticle='\\documentclass{article}\n\\begin{document}\n\\end{document}\n';
    await openTex('display-empty',emptyArticle);
    await prose.locator('p').first().click();
    await insertDisplayFromToolbar();
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    assert.ok((await readPaperSource()).includes('\\begin{document}\n\\[\n\n\\]\n\\end{document}'),
      'toolbar display at an empty article start keeps a valid multiline block');

    await openTex('display-type-empty',emptyArticle);
    await prose.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('$');
    await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
    await page.keyboard.type('$');
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    assert.ok((await readPaperSource()).includes('\\begin{document}\n\\[\n\n\\]\n\\end{document}'),
      'typing $$ at an empty article start injects a multiline display block');

    const captionSource='\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\begin{figure}\n\\centering\n\\includegraphics[width=0.3\\linewidth]{plot.png}\n\\caption{Hello}\n\\end{figure}\n\\end{document}\n';
    await openTex('display-caption',captionSource);
    const captionText=page.locator('.document-caption-text');
    await captionText.waitFor();
    await revealToolbar(page);
    await captionText.click();
    const captionBefore=await page.evaluate(()=>document.querySelector('.ProseMirror').editor.getJSON());
    await insertDisplayFromToolbar();
    assert.deepEqual(await page.evaluate(()=>document.querySelector('.ProseMirror').editor.getJSON()),captionBefore,
      'display insertion is ignored while editing a caption');
    assert.equal(await page.locator('.math-display').count(),0);
    assert.equal(await readPaperSource(),captionSource,'caption source is unchanged');

    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>customElements.get('math-field')&&document.querySelector('.document-page')?.dataset.engine==='xelatex');
    await revealToolbar(page);
    await page.locator('.ribbon-tabs [data-group=files]').click();
    await page.locator('[data-document-action="new"]').click();
    await page.locator('.ProseMirror p').first().click();
    await insertDisplayFromToolbar();
    await page.waitForFunction(()=>Boolean(document.querySelector('.math-display')));
    const newDocumentSource=await readPaperSource();
    assert.ok(newDocumentSource.includes('\\begin{document}\n\\[\n\n\\]\n\n\\end{document}'),
      'new blank document display export is multiline without duplicate trailing paragraphs: '+JSON.stringify(newDocumentSource));

    if(process.env.LINEAE_TEST_NATIVE_PREVIEW!=='1')
      await require('./math-scroll.cjs').checkMathScroll(browser,origin,mod);
    assert.deepEqual(errors, []);
    console.log('PASS: exact bidirectional math editing, safe multiline deletion, nested structures, row hints, toolbar view memory');
    if(process.env.LINEAE_TEST_NATIVE_PREVIEW==='1')
      console.log('PASS: existing math interaction suite with native preview enabled (mock transport, not native geometry evidence)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
