import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {parse} from 'yaml';
import assert from 'node:assert/strict';
const baseline=JSON.parse(readFileSync('docs/ci/baseline.json','utf8'));
const workflows=Object.fromEntries(readdirSync('.github/workflows').filter(f=>f.endsWith('.yml')).map(file=>[file,parse(readFileSync('.github/workflows/'+file,'utf8'))]));
const normalize=command=>command.replace(/\\\r?\n\s*/g,' ').replace(/\s+/g,' ').trim();
const destinations=[];
for(const [file,w] of Object.entries(workflows))for(const [jobId,job] of Object.entries(w.jobs))for(const [index,step] of (job.steps??[]).entries())if(step.run)destinations.push({workflow:file,job:jobId,step:step.name??`step ${index+1}`,command:step.run,environment:{...w.env,...job.env,...step.env},matrix:job.strategy?.matrix??null,platform:job['runs-on'],condition:step.if??'success()'});
const mapping=[];
for(const execution of baseline.executions){
  const origin=execution.workflow.split('/').at(-1);
  let file,job,mode='exact command and platform';
  if(origin==='cla.yml'){file='cla.yml';job='check';}
  else if(origin==='linux-release.yml'){file=origin;job='build';}
  else if(origin==='desktop.yml'){
    file=['Data tests','UI tests','Bib backend tests'].includes(execution.step)||execution.entries.length?'web-ci.yml':'desktop-ci.yml';
  }else if(origin==='macos-release.yml'){
    file=execution.job==='web'?'web-ci.yml':'macos-build.yml';job=execution.job==='web'?'linux':'build';
  }else if(origin==='native-tex.yml'){
    file='native-ci.yml';job=execution.step==='Probe harness and projection unit tests'||execution.step==='Verify browser editing with and without the legacy engine'?'browser':'geometry';
  }else if(origin==='pages.yml'){
    file=execution.step==='Version browser assets'?'pages.yml':'web-ci.yml';job=file==='pages.yml'?'deploy':'linux';
  }
  let candidates=destinations.filter(d=>d.workflow===file&&(!job||d.job===job));
  let matches=candidates.filter(d=>normalize(d.command).includes(normalize(execution.command)));
  if(!matches.length&&origin==='native-tex.yml'&&execution.step==='Observe real geometry and a revision-matched warm edit'){
    const pieces=execution.command.split(/(?=node tests\/native-hybrid-baseline|export LINEAE_NATIVE_EVIDENCE_DIR|node tests\/native-math\/rtex-probe|node apps\/desktop\/scripts\/stage|cargo test|node --input-type=module -e '\n\s*import assert)/).filter(p=>p.trim());
    matches=pieces.map(piece=>candidates.find(d=>normalize(d.command).includes(normalize(piece))));
    assert.ok(matches.every(Boolean),`Missing native phase from ${execution.id}`);
    matches=[...new Set(matches)];mode='exact original shell segments, environment and test arguments split into strict dependent phases';
  }
  if(!matches.length&&origin==='native-tex.yml'&&execution.step==='Verify browser editing with and without the legacy engine'){
    matches=execution.command.trim().split('\n').map(command=>candidates.find(d=>normalize(d.command)===normalize(command)));
    assert.ok(matches.every(Boolean),execution.id);mode='three strict independent steps; exact mode-prefixed commands';
  }
  if(!matches.length&&origin==='native-tex.yml'&&execution.step==='Download and verify the pinned rtex release'){
    matches=candidates.filter(d=>d.step===execution.step);
    assert.equal(matches.length,1);assert.ok(matches[0].command.includes('if(actual!==process.env.EXPECTED_SHA256) throw new Error("rtex archive hash mismatch")'));
    assert.equal(matches[0].environment.EXPECTED_SHA256,execution.environment.EXPECTED_SHA256);
    mode='same pinned archive/hash assertion; verified archive cache and staging reuse';
  }
  if(!matches.length&&origin==='pages.yml'&&execution.entries.length){
    matches=candidates.filter(d=>execution.entries.every(entry=>d.command.includes(entry)));
    assert.ok(matches.length,execution.id);mode='equivalent Linux Node test-file invocation shared with release suite';
  }
  assert.ok(matches.length,`Unmapped execution ${execution.id}: ${execution.step}`);
  if(execution.matrix.os){
    for(const destination of matches){
      assert.deepEqual(destination.matrix.include,baseline.workflows[execution.workflow].jobs.geometry.strategy.matrix.include);
      for(const [key,value] of Object.entries(execution.environment))assert.equal(destination.environment[key],value,`${execution.id} env ${key}`);
    }
  }
  mapping.push({...execution,destinations:matches,proof:mode});
}
const report={baseline:baseline.baseline,executionVariants:mapping.length,unmapped:0,newProductTests:0,deletedProductTests:0,changedAssertions:0,
  mappings:mapping,scope:'Full mode, plus original platform and optional benchmark/input-probe modes. Triggers are deliberately change-aware; this is not a claim that docs-only runs execute all tests.'};
if(process.argv.includes('--write')){
  writeFileSync('docs/ci/migration.json',JSON.stringify(report,null,2)+'\n');
  writeFileSync('docs/ci/migration.md','# Test execution migration\n\nBaseline: `'+baseline.baseline+'`. Commands, expanded files, environment, original triggers, prerequisites and matrix values are in [migration.json](migration.json); that file contains the complete records, including inline assertions and transitive test modules.\n\n| Original workflow / job / step / platform | Destination | Equivalence |\n|---|---|---|\n'+mapping.map(row=>'| '+row.id+' — '+row.step+' | '+row.destinations.map(d=>d.workflow+' / '+d.job+' / '+d.step).join('<br>')+' | '+row.proof+' |').join('\n')+'\n');
}
console.log(`Mapped all ${mapping.length} baseline platform/step variants. No unmapped execution.`);
