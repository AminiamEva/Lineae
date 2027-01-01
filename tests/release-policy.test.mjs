import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {macosReleasePlan,releasePlan} from '../apps/desktop/scripts/validate-release.mjs';
import {classify,selectFromEvent} from '../scripts/ci/changes.mjs';
import {checkGate} from '../scripts/ci/gate.mjs';
const workflow=name=>parse(readFileSync('.github/workflows/'+name+'.yml','utf8'));
const versions={desktop:'0.2.0',tauri:'0.2.0',cargo:'0.2.0',lock:'0.2.0'};
test('an unsigned formal release requires a deliberate request',()=>{
 assert.throws(()=>releasePlan({tag:'v0.2.0',versions}),/certificate/);
 assert.deepEqual(releasePlan({tag:'v0.2.0',versions,allowUnsigned:true}),{version:'0.2.0',requested:true,tag:'v0.2.0',prerelease:false,unsigned:true});
 assert.equal(releasePlan({tag:'v0.2.0',versions,hasCertificate:true}).unsigned,false);
});
test('release metadata cannot mislabel or bypass checks',()=>{
 assert.throws(()=>releasePlan({tag:'v0.2.0',versions:{...versions,cargo:'0.1.1'},allowUnsigned:true}),/manifests/);
 assert.throws(()=>releasePlan({tag:'v0.3.0',versions,allowUnsigned:true}),/application version/);
 assert.throws(()=>releasePlan({tag:'v0.2.0;bad',versions,allowUnsigned:true}),/Invalid release tag/);
 assert.throws(()=>releasePlan({tag:'v0.2.0',versions,allowUnsigned:true,checksOnly:true}),/checks-only/);
 assert.equal(releasePlan({versions,checksOnly:true}).requested,false);
});
test('preview releases retain their existing unsigned policy',()=>{
 const preview=Object.fromEntries(Object.keys(versions).map(key=>[key,'0.2.0-preview.1']));
 assert.equal(releasePlan({tag:'v0.2.0-preview.1',versions:preview}).prerelease,true);
});

test('macOS only publishes matching pushed tags and never publishes a manual build',()=>{
 const plan=(event,ref)=>macosReleasePlan({event,ref,versions});
 assert.equal(plan('workflow_dispatch','refs/tags/v0.2.0').requested,false);
 assert.equal(plan('push','refs/heads/main').requested,false);
 assert.deepEqual(plan('push','refs/tags/v0.2.0'),{version:'0.2.0',requested:true,tag:'v0.2.0',prerelease:false});
 assert.throws(()=>plan('push','refs/tags/v0.2.1'),/v0.2.1 does not match application version 0.2.0/);
 assert.throws(()=>plan('push','refs/tags/vbogus'),/Invalid release tag/);
});

test('a new main push includes changes from a cancelled predecessor',()=>{
 const [verified,before,head,unrelated,old]=['a','b','c','d','e'].map(letter=>letter.repeat(40));
 const git=args=>{
   const [command,flag,base,target]=args;
   if(command==='merge-base'){
     assert.equal(target,head);
     if(base===unrelated)throw Error('not an ancestor');
   }
   if(command==='cat-file'&&base.startsWith(`${old}:`))throw Error('old policy');
   if(command==='diff'){
     assert.deepEqual(args.slice(4),[verified,head,'--']);
     return 'apps/web/src/main.js\0app/donate/index.html\0';
   }
   return '';
 };
 const select=load=>selectFromEvent({before,after:head},'push',git,'refs/heads/main',load);
 const result=select(()=>[head,unrelated,old,verified]);
 assert.equal(result.comparisonBase,verified);
 assert.ok(result.web&&result.native&&result.windows&&result.donate&&result.pages);
 assert.equal(result.desktop,false);
 assert.equal(select(()=>[unrelated,old]).full,true);
 assert.equal(select(()=>{throw Error('Actions API unavailable');}).full,true);
});

test('a verified predecessor still allows a donation-only run',()=>{
 const before='a'.repeat(40),after='b'.repeat(40);
 const result=selectFromEvent({before,after},'push',args=>{
   if(args[0]!=='diff')return '';
   assert.deepEqual(args.slice(4),[before,after,'--']);
   return 'app/donate/index.html\0';
 },'refs/heads/main',()=>[before]);
 assert.equal(result.comparisonBase,before);
 assert.ok(result.donate&&result.pages);
 assert.equal(result.native,false);
 assert.equal(result.desktop,false);
});

test('ordinary PRs and main edits keep browser and native checks without installers',()=>{
 for(const path of ['apps/web/src/main.js','tests/editor.cjs','scripts/ci/gate.mjs']){
   for(const main of [false,true]){
     const run=classify([path],{main});
     assert.ok(run.windows&&run.native&&run.web,path);
     assert.equal(run.desktop,false,path);
   }
 }
 for(const path of ['apps/desktop/src-tauri/src/lib.rs','package-lock.json',
   'scripts/install-mathlive.mjs','.github/workflows/desktop-ci.yml']){
   assert.equal(classify([path]).desktop,false,path);
   assert.equal(classify(['apps/web/pages.css',path],{main:true}).desktop,true,path);
 }
 assert.equal(selectFromEvent({},'pull_request',()=>{}).desktop,false);
 const fallback=path=>selectFromEvent({before:'a'.repeat(40),after:'b'.repeat(40)},'push',
   args=>args[0]==='diff'?path+'\0':'','refs/heads/main',()=>{throw Error('run history unavailable');});
 assert.equal(fallback('apps/web/src/main.js').desktop,false);
 assert.equal(fallback('apps/desktop/src-tauri/Cargo.toml').desktop,true);
 assert.equal(selectFromEvent({},'workflow_dispatch',()=>{}).desktop,true);
 const delivery=workflow('macos-release');
 assert.equal(delivery.jobs.windows.uses,'./.github/workflows/web-ci.yml');
 assert.deepEqual(delivery.jobs.windows.with,{windows:true,linux:false});
 assert.equal(delivery.jobs.windows.if,"needs.changes.outputs.windows == 'true'");
 for(const job of ['desktop','build']){
   assert.equal(delivery.jobs[job].if,"needs.changes.outputs.desktop == 'true'");
   assert.ok(delivery.jobs.gate.needs.includes(job));
 }
 const gate=JSON.parse(delivery.jobs.gate.steps.at(-1).env.CI_REQUIREMENTS);
 assert.equal(gate.windows,'${{ needs.changes.outputs.windows }}');
 assert.equal(gate.desktop,'${{ needs.changes.outputs.desktop }}');
});

test('formal tag publication requires the gate, including native validation',()=>{
 const delivery=workflow('macos-release');
 const selected=selectFromEvent({},'push',()=>{throw Error('Tags need no diff');},'refs/tags/v0.2.0');
 assert.ok(selected.web&&selected.native&&selected.desktop);
 assert.ok(delivery.jobs.release.needs.includes('gate'));
 assert.match(delivery.jobs.release.if,/!cancelled\(\).*needs\.gate\.result == 'success'/s);
 assert.match(delivery.jobs.release.if,/needs\.build\.result == 'success'/);
 assert.ok(delivery.jobs.gate.needs.includes('native'));
 assert.match(delivery.jobs.native.if,/changes\.outputs\.native == 'true'/);
 assert.match(delivery.jobs.gate.steps.at(-1).env.CI_REQUIREMENTS,/"native":"\$\{\{ needs\.changes\.outputs\.native \}\}"/);
 const needs={changes:{result:'success'},native:{result:'failure'}};
 assert.throws(()=>checkGate(needs,{native:'true'}),/native: required/);
 needs.native.result='success';
 assert.doesNotThrow(()=>checkGate(needs,{native:'true'}));
 const publication=workflow('desktop-release');
 assert.ok(publication.jobs.release.needs.includes('native'));
 assert.equal(delivery.jobs['release-result'].needs,'release');
 assert.match(delivery.jobs['release-result'].if,/!cancelled\(\).*refs\/tags\/v/);
 assert.equal(delivery.jobs['release-result'].steps[0].env.PUBLISHED,'${{ needs.release.outputs.published }}');
 assert.equal(publication.on.workflow_call.outputs.published.value,'${{ jobs.release.outputs.published }}');
 assert.equal(publication.jobs.release.outputs.published,'${{ steps.publish.outputs.published }}');
 assert.equal(workflow('desktop').jobs.publish,undefined);
});

test('CI Gate enforces the result and selection for each declared validation job',()=>{
 const needs={changes:{result:'success'},web:{result:'success'},native:{result:'skipped'}};
 assert.doesNotThrow(()=>checkGate(needs,{web:'true',native:'false'}));
 for(const result of ['failure','cancelled','skipped']){
   assert.throws(()=>checkGate({...needs,web:{result}},{web:'true',native:'false'}),/web: required/);
 }
 assert.throws(()=>checkGate(needs,{web:'false',native:'false'}),/web: unselected/);
 assert.throws(()=>checkGate(needs,{web:true,native:'false'}),/web: missing\/invalid selection/);
 assert.throws(()=>checkGate(needs,{web:'true',native:'false',linux:'false'}),/linux: unselected/);
});

test('CI Gate accepts successful results from both workflows',()=>{
 for(const name of ['ci','macos-release']){
   const gate=workflow(name).jobs.gate;
   const needs=Object.fromEntries(gate.needs.map(job=>[job,{result:'success'}]));
   const outputs=Object.fromEntries(gate.needs.filter(job=>job!=='changes').map(job=>[job,'true']));
   needs.changes.outputs=outputs;
   const requirements=gate.steps.at(-1).env.CI_REQUIREMENTS;
   const evaluated=requirements===undefined?undefined:JSON.parse(requirements.replace(/\$\{\{[^}]+\}\}/g,'true'));
   assert.doesNotThrow(()=>checkGate(needs,evaluated),name);
 }
});

test('Pages requests an exact frontend artifact from validation before deployment',()=>{
 const frontend=workflow('web-ci');
 const pages=workflow('pages');
 const delivery=workflow('macos-release');
 const download=pages.jobs.deploy.steps.find(step=>step.uses?.startsWith('actions/download-artifact@'));
 const upload=frontend.jobs.linux.steps.find(step=>step.with?.name===download.with.name);
 assert.equal(download.with.name,'web-pages-${{ github.sha }}');
 assert.ok(upload.uses.startsWith('actions/upload-artifact@'));
 assert.equal(upload.with['include-hidden-files'],true);
 assert.equal(upload.with.overwrite,true);
 assert.deepEqual(frontend.on.workflow_call.inputs.pages_artifact,{type:'boolean',default:false});
 assert.equal(upload.if,'inputs.pages_artifact');
 assert.equal(pages.jobs.web.with.pages_artifact,true);
 assert.equal(delivery.jobs['pages-frontend'].with.pages_artifact,true);
 assert.equal(delivery.jobs.web.with.pages_artifact,
   "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.changes.outputs.pages == 'true' }}");
});

test('a prepared preview bundle is uploaded for recovery when publication fails',()=>{
 const steps=workflow('desktop-preview').jobs.preview.steps;
 const publish=steps.find(step=>step.run==='bash apps/desktop/scripts/publish-preview.sh');
 const recovery=steps.find(step=>step.with?.name==='lineae-verified-preview-${{ github.sha }}');
 assert.equal(publish.id,'publish');
 assert.equal(recovery.if,
   "${{ always() && steps.publish.outcome != 'success' && hashFiles('artifacts/preview/SHA256SUMS') != '' }}");
});

test('editor test changes keep editor checks without unrelated promo runs',()=>{
 const paths=['apps/web/folio/app.mjs','tests/folio-native-rows.test.mjs','tests/editor.cjs'];
 const run=classify(paths);
 assert.ok(run.web&&run.windows&&run.native);
 assert.equal(run.homepage,false);
 assert.equal(run.donate,false);
 for(const path of ['app/index.html','app/donate/index.html','tests/fixtures/xelatex-3a/acceptance.json']){
   const selected=classify([...paths,path]);
   assert.ok(selected.homepage||selected.donate,path);
 }
 assert.ok(classify(['apps/web/latex/document-modules.mjs']).homepage);
 assert.ok(classify(['apps/web/folio/app.mjs','app/index.html','tests/editor.cjs']).homepage);
});

test('project and layout regression groups run once per applicable platform',()=>{
 const {jobs}=workflow('web-ci');
 function owner(os,file){
   return Object.entries(jobs).filter(([,j])=>j['runs-on'].startsWith(os)&&
     j.steps.some(s=>s.run?.includes('node tests/'+file))).map(([name])=>name);
 }
 assert.equal(jobs.templates.if,'inputs.windows');
 assert.equal(jobs['linux-editor'].if,'inputs.linux && inputs.editor_regressions');
 for(const file of ['project-templates-browser.cjs','workspace-navigation-browser.cjs'])
   assert.deepEqual(owner('windows',file),['templates']);
 assert.deepEqual(owner('windows','project-image-browser.cjs'),['project']);
 assert.deepEqual(owner('ubuntu','wrapfigure-constructs-browser.cjs'),['linux-editor']);
 assert.deepEqual(owner('ubuntu','wrapfigure-layout-browser.cjs'),['linux']);
});
