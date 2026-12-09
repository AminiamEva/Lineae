import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {macosReleasePlan,releasePlan} from '../apps/desktop/scripts/validate-release.mjs';
import {selectFromEvent} from '../scripts/ci/changes.mjs';
import {checkGate} from '../scripts/ci/gate.mjs';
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
 assert.ok(result.web&&result.native&&result.desktop&&result.donate&&result.pages&&result.preview);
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
 assert.equal(result.preview,false);
});

test('formal tag publication requires the gate, including native validation',()=>{
 const workflow=name=>parse(readFileSync(`.github/workflows/${name}.yml`,'utf8'));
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
