const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {extname,resolve,sep} = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const root = resolve('apps/web');
const samples = {
  button: '<button data-ui-control="button" data-ui-primary>Save</button>',
  'icon-button': '<button data-ui-control="icon-button">B</button><button data-ui-control="icon-button">I</button>',
  'split-button': '<div data-ui-control="split-button"><button>Paste</button><button>▾</button></div>',
  toolbar: '<div data-ui-control="toolbar"><div data-ui-part="group"><button>Copy</button><span data-ui-part="label">Clipboard</span></div></div>',
  field: '<input data-ui-control="field" value="Document">',
  search: '<input type="search" placeholder="Search">',
  select: '<select data-ui-control="select"><option>Normal</option></select>',
  stepper: '<div data-ui-control="stepper"><button data-ui-part="decrement">−</button><input type="number" data-ui-part="value" value="10" style="width:60px"><button data-ui-part="increment">+</button><span data-ui-part="unit">pt</span></div>',
  slider: '<input type="range">',
  switch: '<label><input type="checkbox" role="switch" checked> Snap</label>',
  checkbox: '<label data-ui-control="checkbox"><input type="checkbox" checked> Grid</label>',
  radio: '<label data-ui-control="radio"><input type="radio" checked> Pages</label>',
  palette: '<div data-ui-control="palette"><button style="background:#737373"></button><button style="background:#d5dac8"></button></div>',
  tabs: '<div data-ui-control="tabs"><button aria-pressed="true">Home</button><button>Insert</button></div>',
  segment: '<div data-ui-control="segment"><button aria-pressed="true">Document</button><button>Source</button></div>',
  sidebar: '<nav data-ui-control="sidebar"><button data-ui-part="item" aria-current="true">main.tex</button></nav>',
  splitter: '<div data-ui-control="splitter" role="separator" style="height:60px"></div>',
  scrollbar: '<div data-ui-control="scrollbar" style="height:45px"><div style="height:100px">Page</div></div>',
  statusbar: '<div data-ui-control="statusbar"><span data-ui-part="zone">Page 1</span> Zoom</div>',
  menu: '<div data-ui-control="menu"><button role="menuitem">Copy <kbd>Ctrl+C</kbd></button><hr role="separator"><button role="menuitem">Paste</button></div>',
  dialog: '<div data-ui-control="dialog" style="position:relative"><h2 data-ui-part="heading">Save changes?</h2><div data-ui-part="actions" style="display:flex"><button>Save</button><button>Cancel</button></div></div>',
  tooltip: '<div data-ui-control="tooltip">Save <kbd>Ctrl+S</kbd></div>',
  feedback: '<div data-ui-control="feedback" data-error="true">File unavailable</div>',
  progress: '<div data-ui-control="progress">Opening <progress max="100" value="60"></progress></div>',
};

const fixtures = '<!doctype html><html lang="en" data-theme="light"><link rel="stylesheet" href="/assets/brand/theme.css"><link rel="stylesheet" href="/assets/ui/components.css"><main style="width:220px">'+
  Object.entries(samples).map(([kind,example])=>`<section data-test-control="${kind}">${example}</section>`).join('')+'</main>';
const server = createServer(async (request,response)=>{
  const url = new URL(request.url,'http://localhost');
  if (url.pathname === '/controls-fixture') return response.writeHead(200,{'Content-Type':'text/html'}).end(fixtures);
  const path = resolve(root,'.'+url.pathname.replace(/\/$/,'/index.html'));
  if (!path.startsWith(root+sep)) return response.writeHead(403).end();
  const mime = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm'};
  try {
    const bytes = await readFile(path);
    response.writeHead(200,{'Content-Type':mime[extname(path)] ?? 'application/octet-stream'}).end(bytes);
  } catch { response.writeHead(404).end(); }
});

async function verifyVariants(page,origin) {
  await page.goto(origin+'/controls-fixture');
  const results = await page.evaluate(async ()=>{
    const {applyControlVariants,controlVariants} = await import('/src/ui/components.mjs');
    const probes = ['backgroundColor','backgroundImage','borderRadius','borderInlineStartWidth','borderBlockEndWidth',
      'boxShadow','width','height','columnGap','paddingInlineStart','display','order','flexDirection','content','fontFamily','--ui-slider-track'];
    return [...document.querySelectorAll('[data-test-control]')].map(section=>{
      const kind = section.dataset.testControl;
      const variants = controlVariants[kind];
      const signatures = variants.map(variant=>{
        applyControlVariants(document.documentElement,{[kind]:variant});
        return JSON.stringify([...section.querySelectorAll('*')].flatMap(node=>{
          const styles = [getComputedStyle(node),getComputedStyle(node,'::before'),getComputedStyle(node,'::after')];
          if (kind === 'scrollbar') styles.push(getComputedStyle(node,'::-webkit-scrollbar-track'));
          return [node.clientWidth,...styles.map(style=>probes.map(name=>style[name] ?? style.getPropertyValue(name)))];
        }));
      });
      return {kind,variants:variants.length,appearances:new Set(signatures).size};
    });
  });
  assert.equal(results.length,24);
  for (const {kind,variants,appearances} of results) {
    const expected=kind==='search'?5:4;
    assert.equal(variants,expected,kind+' offers the expected variants');
    assert.equal(appearances,expected,kind+' produces distinct appearances');
  }
}

async function verifyMotion(page,group,target) {
  const groupLocator = page.locator(group);
  await page.waitForFunction(selector=>document.querySelector(selector)?.hasAttribute('data-pill'),group);
  const result = await groupLocator.evaluate(async (element,selector)=>{
    const next = element.querySelector(selector);
    const current = ()=>parseFloat(getComputedStyle(element,'::before').left);
    const start = current();
    next.click();
    const end = next.offsetLeft;
    const frames = [];
    for (let index=0; index<14; index++) {
      await new Promise(requestAnimationFrame);
      frames.push(current());
    }
    return {start,end,frames};
  },target);
  assert.notEqual(result.start,result.end,group+' selection moves to another control');
  const [left,right] = [result.start,result.end].sort((a,b)=>a-b);
  assert.ok(result.frames.some(value=>value>left+0.1 && value<right-0.1),group+' still animates between controls');
  await page.waitForFunction(({group,target})=>{
    const element = document.querySelector(group);
    const button = element.querySelector(target);
    const indicator = getComputedStyle(element,'::before');
    return Math.abs(parseFloat(indicator.left)-button.offsetLeft)<0.1 &&
      Math.abs(parseFloat(indicator.width)-button.offsetWidth)<0.1;
  },{group,target});
}

(async ()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:960},locale:'en-US',reducedMotion:'no-preference'});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await verifyVariants(page,origin);
    await page.goto(origin);
    await page.locator('.ProseMirror').waitFor();
    const mismatches = await page.evaluate(async ()=>{
      const {controlDefaults} = await import('/src/ui/components.mjs');
      return Object.entries(controlDefaults).filter(([name,look])=>document.documentElement.getAttribute('data-ui-'+name)!==look);
    });
    assert.deepEqual(mismatches,[],'The real editor uses the first variant of each control');
    await page.locator('.ribbon-tabs[data-pill]').waitFor();
    const toolbar=page.locator('header .ribbon');
    assert.equal(await toolbar.getByRole('button',{name:'Enclosed character',exact:true}).count(),0,
      'The ruled-out Enclosed character button is not exposed');
    const edgedButtons=await toolbar.locator('button:visible').evaluateAll(buttons=>buttons.filter(button=>{
      const style=getComputedStyle(button);
      return style.boxShadow!=='none' || ['Top','Right','Bottom','Left'].some(side=>
        parseFloat(style['border'+side+'Width'])>0 && style['border'+side+'Color']!=='rgba(0, 0, 0, 0)');
    }).map(button=>button.getAttribute('aria-label')??button.textContent.trim()));
    assert.deepEqual(edgedButtons,[],'The ribbon command buttons have no visible border or inset edge');
    const bold=toolbar.getByRole('button',{name:'Bold',exact:true});
    const caret=toolbar.locator('.rb-split > .rb-caret:enabled:visible').first();
    for (const control of [bold,caret]) {
      assert.equal(await control.evaluate(button=>getComputedStyle(button).backgroundColor),'rgba(0, 0, 0, 0)');
      await control.hover();
      await page.waitForFunction(button=>getComputedStyle(button).backgroundColor!=='rgba(0, 0, 0, 0)',await control.elementHandle());
    }
    await page.mouse.move(0,0);
    const selected=toolbar.locator('.rb-small[aria-pressed=true]').first();
    assert.notEqual(await selected.evaluate(button=>getComputedStyle(button).backgroundColor),'rgba(0, 0, 0, 0)','Selected commands retain their fill');
    await verifyMotion(page,'.ribbon-tabs','[data-group=layout]');
    await verifyMotion(page,'.ribbon-tabs','[data-group=home]');
    await verifyMotion(page,'.tex-modes','[data-source-mode=split]');
    await verifyMotion(page,'.tex-modes','[data-source-mode=body]');
    const animation = await page.locator('.ribbon').evaluate(ribbon=>{
      ribbon.querySelector('[data-group=layout]').click();
      return ribbon.querySelector('#layout-panel').getAnimations().map(item=>item.animationName);
    });
    assert.ok(animation.includes('ribbon-panel-enter'),'The incoming ribbon panel still fades in');
    await page.emulateMedia({reducedMotion:'reduce'});
    const durations = await page.locator('.ribbon-tabs,.tex-modes').evaluateAll(groups=>groups.map(group=>getComputedStyle(group,'::before').transitionDuration));
    assert.deepEqual(durations,['0s','0s']);
    assert.deepEqual(errors,[]);
    console.log('PASS 97 control variants, first-look editor defaults, and preserved toolbar and view animations');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
