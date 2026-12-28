// Local, fixed trusted documents only. Uses Chromium headless and the
// installed rtex/LuaLaTeX runtime, without a network listener or user profile.
import assert from 'node:assert/strict';
import {subscribe,unsubscribe} from 'node:diagnostics_channel';
import {once} from 'node:events';
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const good=String.raw`\documentclass{article}
\begin{document}
Unchanged first page.

\newpage
Correct text.
\end{document}
`;
const bad=good.replace('Correct','\\UndefinedBadCommand{}Correct');
const truncated=good.slice(0,good.lastIndexOf('\\end'));
const scratch=await mkdtemp(join(tmpdir(),'folio-recovery-'));
const downloads=join(scratch,'exports');
const env={TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR};
const children=[],errors=[],approved=[];
const track=({process:child})=>children.push(child);
let app;
try{
  for(const key of Object.keys(env))process.env[key]=scratch;
  await mkdir(downloads);
  await writeFile(join(downloads,'recovery.tex'),'do not overwrite');
  subscribe('child_process',track);
  app=await launchFolio({headless:true,inspect:true,downloadsDirectory:downloads,trust:({source})=>{
    if(![sample,bad,truncated].includes(source))return false;
    approved.push(source);
    return true;
  }});
  const {page,browser}=app;
  page.on('pageerror',error=>errors.push(error.message));
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged',null,{timeout:45000});
  await page.evaluate(()=>{
    window.saved=[];
    addEventListener('folio-download',event=>saved.push(event.detail));
  });
  async function open(source){
    await page.evaluate(source=>folio.open({name:'recovery.tex',path:'main.tex',source,assets:new Map()}),source);
  }
  async function replace(source){
    await page.evaluate(insert=>{
      const view=folio.cm;
      view.dispatch({changes:{from:0,to:view.state.doc.length,insert}});
    },source);
    assert.equal(await page.evaluate(()=>folio.model.source),source);
  }
  async function failed(){
    await page.waitForFunction(()=>document.querySelector('#typesetter').textContent.includes('error'),null,{timeout:45000});
    assert.ok(await page.locator('#pdf').isDisabled());
    assert.equal(await page.evaluate(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision),false);
  }
  async function ready(){
    await page.waitForFunction(()=>folio.layout.phase==='converged'&&folio.layout.revision===folio.model.revision&&
      !document.querySelector('#pdf').disabled,null,{timeout:45000});
    assert.equal(await page.evaluate(()=>folio.layout.source),good);
    assert.equal(await page.evaluate(()=>folio.layout.views.length),2);
  }
  for(const invalid of [bad,truncated]){
    await open(invalid);
    await failed();
    await replace(good);
    await ready();
    console.log('Recovered',invalid===bad?'undefined control sequence':'missing document end');
  }
  await replace(bad);
  await failed();
  await replace(good);
  await ready();
  assert.deepEqual(approved,[sample,bad,truncated]);
  for(const [index,action] of ['tex','zip','pdf'].entries()){
    await page.evaluate(action=>action==='pdf'?document.getElementById('pdf').click():folio.action(action),action);
    await page.waitForFunction(i=>saved.length>i,index,{timeout:45000});
    const {path,error}=await page.evaluate(i=>saved[i],index);
    assert.equal(error,undefined);
    const name=action==='tex'?'recovery (1).tex':'recovery.'+action;
    assert.equal(path,join(downloads,name));
    const bytes=await readFile(path);
    if(action==='tex')assert.equal(bytes.toString(),good);
    else if(action==='zip')assert.equal(bytes.toString('ascii',0,2),'PK');
    else assert.equal(bytes.toString('ascii',0,5),'%PDF-');
  }
  assert.equal(await readFile(join(downloads,'recovery.tex'),'utf8'),'do not overwrite');
  assert.deepEqual(errors,[]);
  // Close with a pending layout. The automatic page-close handler and
  // the explicit caller must await the same child cleanup.
  await replace(bad);
  const closed=once(browser,'disconnected',{signal:AbortSignal.timeout(15000)});
  await page.close();
  await closed; // the page's close handler must shut down Chromium on its own
  assert.equal(browser.isConnected(),false);
  await app.close();
  const engines=children.filter(c=>/^rtex(?:\.exe)?$/i.test(basename(c.spawnfile)));
  assert.equal(engines.length,3);
  for(const proc of engines)assert.ok(proc.exitCode!=null||proc.signalCode!=null,'rtex still running');
  assert.deepEqual((await readdir(scratch)).filter(p=>p.startsWith('folio-rtex-')),[]);
  console.log('Error recovery, persistent exports, duplicate names and cleanup passed.');
}finally{
  await app?.close();
  unsubscribe('child_process',track);
  for(const [key,value] of Object.entries(env)){
    if(value===undefined)delete process.env[key];
    else process.env[key]=value;
  }
  await rm(scratch,{recursive:true,force:true,maxRetries:5});
}
