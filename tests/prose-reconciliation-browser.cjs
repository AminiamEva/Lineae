const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createXeReferenceServer} = require('./xe-reference-page.cjs');

// Deliver the two native rows on demand. The short sentence fits on one
// predicted line, so a successful correction must move actual editable ink.
function installBridge(text) {
  window.__LINEAE_DESKTOP_ENGINE_TOGGLE__ = true;
  let receive, sequence = 0;
  const host = window.proofHost = {revision:0, source:'', updates:0};
  window.__TAURI__ = {
    event:{listen:async (_, listener) => {receive = listener; return () => {};}},
    core:{async invoke(command, args) {
      if (command === 'native_tex_open' || command === 'native_tex_update') {
        host.source = args.source;
        host.revision++;
        host.updates++;
        const from = args.source.indexOf(text);
        const start = new TextEncoder().encode(args.source.slice(0, from)).length;
        const line = args.source.slice(from).split(/\r?\n/,1)[0];
        const spans = from < 0 ? [] : [{id:7, kind:'Paragraph', range:{start, end:start + new TextEncoder().encode(line).length}}];
        return {sessionId:'test', sourceRevision:host.revision, sourceSpans:{'main.tex':spans}};
      }
      if (command === 'native_tex_poll') {host.listening = true; return [];}
    }},
  };
  host.emit = (revision = host.revision, rows = ['Alpha beta', 'gamma delta.'], version = revision, warm = false, split = false) => {
    const x = 5000000;
    const lines = rows.map((word, i) => {
      const y = x + 1310720*i;
      const items = [...word].flatMap((c,j) => c === ' ' ? [] : [['g',1,c.codePointAt(0),0,x+j*327680,y,327680,0]]);
      return {x,y,h:420000,d:80000,items};
    });
    const versions = {source_revision:revision,context_revision:1,engine_generation:1,layout_version:version};
    const dl = {page_width:39000000,page_height:55000000,lines,other:[],fonts:{}};
    const fragments = [{page:1,first_line:1,last_line:lines.length,xs:lines.map(l=>l.x),
      baselines:lines.map(l=>l.y),approximate:false}];
    const event = warm
      ? {event:'ParagraphUpdate',par_id:7,versions,status:'ok',pagination_stale:false,context_stale:false,fragments,dl}
      : {event:'LayoutUpdate',versions,compile:{state:'Ok'},convergence:{state:'Converged'},
        pages_total:1,pages_changed:[{page:1,exact:true,dl}],placements:[{par_id:7,fragments}]};
    if(split){
      event.pages_total=lines.length;
      event.pages_changed=lines.map((line,i)=>({page:i+1,exact:true,dl:{...dl,lines:[line]}}));
      event.placements[0].fragments=lines.map((line,i)=>({page:i+1,first_line:i+1,last_line:i+1,
        xs:[line.x],baselines:[line.y],approximate:false}));
    }
    event.lineaeSequence = ++sequence;
    receive({payload:{sessionId:'test', event}});
  };
}

async function run() {
  const text = 'Alpha beta gamma delta.';
  const source = '\\documentclass{article}\n\\begin{document}\n' + text + '\n\\end{document}\n';
  const server = createXeReferenceServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installBridge, text);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.locator('#file').setInputFiles({name:'proof.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const body = page.locator('.document-page .ProseMirror');
    await body.getByText(text, {exact:true}).waitFor();
    await page.locator('#native-tex-toggle').click();
    await page.waitForFunction(text => proofHost.listening && proofHost.source.includes(text), text);
    await body.evaluate(dom => {
      const {editor} = dom;
      editor.commands.setTextSelection({from:3,to:16});
      editor.view.focus();
      window.beforeProof = {doc:editor.state.doc, selection:editor.state.selection, undo:editor.can().undo(),
        source:proofHost.source, updates:proofHost.updates};
      window.lineY = word => {
        const position = 1 + editor.state.doc.firstChild.textContent.indexOf(word);
        return editor.view.coordsAtPos(position + 1).top;
      };
    });
    const paper=()=>page.locator('.document-sheets > :first-child').evaluate(sheet=>{
      const rect=sheet.getBoundingClientRect();
      return [rect.width,rect.height,sheet.closest('.document-page').querySelector('.ProseMirror').getBoundingClientRect().width];
    });
    const predicted=await paper();
    assert.ok(await page.evaluate(() => lineY('Alpha') === lineY('gamma')));
    await body.evaluate(dom => {
      dom.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      proofHost.emit();
    });
    const afterPublication = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
      requestIdleCallback(resolve,{timeout:250}))));
    await afterPublication();
    assert.ok(await page.evaluate(() => lineY('Alpha') === lineY('gamma')), 'the composition keeps its mounted line');
    await body.evaluate(dom => dom.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
    await page.waitForFunction(() => lineY('gamma') > lineY('Alpha') + 3, null, {timeout:4000});
    assert.ok(await body.evaluate(dom => {
      const {state,view} = dom.editor;
      const position = 1 + state.doc.firstChild.textContent.indexOf('gamma') + 2;
      const point = view.coordsAtPos(position);
      const hit = view.posAtCoords({left:point.left,top:(point.top + point.bottom)/2});
      return hit?.pos === position && state.doc === beforeProof.doc && state.selection.eq(beforeProof.selection) &&
        dom.editor.can().undo() === beforeProof.undo && proofHost.source === beforeProof.source && proofHost.updates === beforeProof.updates;
    }));
    const step = await body.evaluate(dom => (lineY('gamma') - lineY('Alpha')) /
      (dom.getBoundingClientRect().width / dom.offsetWidth));
    assert.ok(Math.abs(step - 20 * 96 / 72.27) < 0.2, 'DOM baseline interval: ' + step);
    const media=await paper();
    assert.ok(Math.abs(media[0]-39000000*96/72.27/65536)<.02);
    assert.ok(Math.abs(media[1]-55000000*96/72.27/65536)<.02);
    assert.ok(Math.abs(predicted[2]-media[2])<.02,'paper size does not change the class text width');
    const revision = await page.evaluate(() => proofHost.revision);
    await body.evaluate(dom => {
      dom.editor.commands.setTextSelection(1 + dom.editor.state.doc.firstChild.content.size);
      dom.editor.commands.insertContent('X');
    });
    await page.waitForFunction(() => lineY('gamma') === lineY('Alpha'));
    await page.waitForFunction(r => proofHost.revision > r, revision);
    await page.evaluate(r => proofHost.emit(r), revision);
    await afterPublication();
    assert.deepEqual(await paper(),predicted,'a stale frame cannot change paper dimensions');
    assert.ok(await page.evaluate(() => lineY('gamma') === lineY('Alpha')));
    await page.evaluate(base => proofHost.emit(proofHost.revision,['Alpha beta','gamma delta.X'],base,true),revision);
    await page.waitForFunction(() => lineY('gamma') > lineY('beta') + 3);
    await page.evaluate(() => proofHost.emit(proofHost.revision,['Alpha','beta gamma delta.X']));
    await page.waitForFunction(() => lineY('beta') > lineY('Alpha') + 3 && lineY('gamma') === lineY('beta'));
    await page.evaluate(base => proofHost.emit(proofHost.revision,['Alpha beta','gamma delta.X'],base,true),revision);
    await afterPublication();
    assert.ok(await page.evaluate(() => lineY('beta') > lineY('Alpha') + 3 && lineY('gamma') === lineY('beta')));
    assert.ok(await body.evaluate(dom => dom.editor.commands.undo()));
    assert.equal(await body.evaluate(dom => dom.editor.state.doc.firstChild.textContent), text);
    assert.ok(await body.evaluate(dom => dom.editor.commands.redo()));
    assert.equal(await body.evaluate(dom => dom.editor.state.doc.firstChild.textContent), text + 'X');
    await page.waitForFunction(() => proofHost.source.includes('delta.X'));
    await page.evaluate(() => proofHost.emit(proofHost.revision,['Alpha beta','gamma delta.X'],
      proofHost.revision+1,false,true));
    await page.waitForFunction(() => lineY('gamma') > lineY('Alpha') + 3);
    await afterPublication();
    assert.equal(await page.locator('.document-sheets > *').count(),2,
      'a verified change of native sheet survives in the editable paragraph');
    assert.ok(await page.evaluate(() => {
      const sheet=document.querySelector('.document-sheets > :nth-child(2)').getBoundingClientRect();
      return lineY('gamma')>=sheet.top && lineY('gamma')<sheet.bottom;
    }));
    assert.ok(await body.evaluate(dom => dom.editor.commands.undo()));
    await page.waitForFunction(() => document.querySelectorAll('.document-sheets > *').length===1);
    assert.equal(await body.evaluate(dom => dom.editor.state.doc.firstChild.textContent), text);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => {console.error(error); process.exitCode = 1;});
