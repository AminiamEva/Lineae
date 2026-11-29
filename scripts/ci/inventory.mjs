// Audit tooling only. Never changes product code, fixtures or test assertions.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {posix as path} from 'node:path';
import {parse} from 'yaml';

const baseline='5c31e5c3fac616754785b5c05dc2798266190cbc';
const git=(...args)=>execFileSync('git',['-c','core.fsmonitor=false',...args],{encoding:'utf8',maxBuffer:32*1024*1024});
const files=git('ls-tree','-r','--name-only',baseline).trim().split('\n');
const sources=new Map();
const source=file=>{
  if(!sources.has(file))sources.set(file,git('show',`${baseline}:${file}`));
  return sources.get(file);
};
const hash=value=>createHash('sha256').update(value).digest('hex');
const match=(pattern,file)=>new RegExp('^'+pattern.split('**').map(part=>part.split('*').map(x=>x.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('[^/]*')).join('.*')+'$').test(file);
const expand=pattern=>files.filter(file=>match(pattern,file));
const npm=JSON.parse(source('package.json')).scripts;
const closure=(file,seen=new Set())=>{
  if(seen.has(file)||!files.includes(file))return [...seen];
  seen.add(file);
  const text=source(file);
  for(const m of text.matchAll(/(?:require\(\s*|from\s+|import\(\s*)['"](\.[^'"]+)['"]/g)){
    const target=path.normalize(path.join(path.dirname(file),m[1]));
    if(target.startsWith('tests/'))closure(target,seen);
  }
  return [...seen].sort();
};
const workflows={};const executions=[];
for(const file of files.filter(f=>f.startsWith('.github/workflows/')&&f.endsWith('.yml'))){
  const workflow=parse(source(file));workflows[file]=workflow;
  for(const [jobId,job] of Object.entries(workflow.jobs)){
    const variants=job.strategy?.matrix?.include??[{}];
    for(const matrix of variants)for(const [index,step] of (job.steps??[]).entries()){
      if(!step.run)continue;
      const entries=[...step.run.matchAll(/\btests\/[\w./*?-]+\.(?:mjs|cjs|py|sh)/g)].flatMap(m=>m[0].includes('*')?expand(m[0]):[m[0]]);
      const cargo=/cargo test/.test(step.run);
      const smoke=/--lineae-(?:smoke|native-workspace-smoke)/.test(step.run);
      // Include inline assertions, syntax checks, checksums and signature/package checks.
      if(!entries.length&&!cargo&&!smoke&&!/Verify|Validate|Check |syntax|signature|version|regressions/i.test(step.name??''))continue;
      executions.push({id:`${path.basename(file)}:${jobId}:${matrix.os??'single'}:${index+1}`,
        workflow:file,job:jobId,step:step.name??`step ${index+1}`,matrix,platform:matrix.os??job['runs-on'],
        command:step.run,shell:step.shell??job.defaults?.run?.shell??'runner default',
        workflowTriggers:workflow.on,jobIf:job.if??'success()',stepIf:step.if??'success()',
        environment:{...workflow.env,...job.env,...step.env},timeout:step['timeout-minutes']??job['timeout-minutes']??'runner default',
        continueOnError:step['continue-on-error']??false,entries:[...new Set(entries)],
        transitiveTestModules:[...new Set(entries.flatMap(f=>closure(f)))].sort(),cargo,smoke,
        prerequisites:(job.steps??[]).slice(0,index).map(s=>s.name??s.run??s.uses),
        releaseGate:file.endsWith('desktop.yml')||file.endsWith('macos-release.yml')||file.endsWith('linux-release.yml')||file.endsWith('native-tex.yml')});
    }
  }
}
const rust=files.filter(f=>f.startsWith('apps/desktop/src-tauri/')&&f.endsWith('.rs')).flatMap(file=>{
  const lines=source(file).split('\n');const results=[];
  for(let i=0;i<lines.length;i++)if(/#\[test\]/.test(lines[i])){
    let end=i+1;while(end<lines.length&&!/fn\s+\w+/.test(lines[end]))end++;
    results.push({file,line:i+1,name:lines[end]?.match(/fn\s+(\w+)/)?.[1],attributes:lines.slice(Math.max(0,i-3),end).join('\n'),ignored:lines.slice(i,end).some(l=>/#\[ignore/.test(l))});
  }return results;
});
const inventory={baseline,workflows,executions,rustTests:rust,npmScripts:Object.fromEntries(Object.entries(npm).map(([name,command])=>[name,{command,commands:command.split(/\s*&&\s*/),calledByBaselineCI:Object.values(workflows).some(w=>JSON.stringify(w).includes('npm run '+name))}])),
  testFiles:Object.fromEntries(files.filter(f=>f.startsWith('tests/')).map(f=>[f,hash(execFileSync('git',['show',`${baseline}:${f}`],{maxBuffer:32*1024*1024}))]))};
if(process.argv.includes('--freeze')){
  mkdirSync('docs/ci',{recursive:true});
  writeFileSync('docs/ci/baseline.json',JSON.stringify(inventory,null,2)+'\n');
  console.log(`Frozen ${executions.length} platform/step variants; ${Object.keys(inventory.testFiles).length} test resources; ${rust.length} Rust declarations.`);
}else{
  const frozen=JSON.parse(readFileSync('docs/ci/baseline.json','utf8'));
  if(hash(JSON.stringify(inventory))!==hash(JSON.stringify(frozen)))throw Error('Baseline inventory drift');
  const changed=git('diff',baseline,'--name-only').trim().split('\n').filter(Boolean);
  const forbidden=changed.filter(f=>f.startsWith('tests/')||f.startsWith('apps/')||f==='package.json'||f==='package-lock.json'||f==='.github/workflows/cla.yml'||f.startsWith('.github/cla/'));
  if(forbidden.length)throw Error('Out-of-scope changes: '+forbidden.join(', '));
  for(const [file,expected] of Object.entries(frozen.testFiles))if(!existsSync(file)||hash(readFileSync(file))!==expected){
    // Windows checkout CRLF is irrelevant to Git blob preservation.
    if(git('diff',baseline,'--',file))throw Error('Modified/deleted test resource: '+file);
  }
  console.log(`Baseline conserved: ${executions.length} variants; product, CLA and test blobs unchanged.`);
}
