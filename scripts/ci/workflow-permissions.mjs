// GitHub validates even conditionally skipped reusable calls. Check every edge,
// including formal-publication paths that PR/full validation does not execute.
import {readFileSync,readdirSync} from 'node:fs';
import {parse} from 'yaml';
const root='.github/workflows/';
const workflows=new Map(readdirSync(root).filter(f=>f.endsWith('.yml')).map(f=>[f,parse(readFileSync(root+f,'utf8'))]));
const rank={none:0,read:1,write:2};
const issues=new Set();let calls=0;
function allowed(permissions,key){
  if(permissions==='write-all')return 2;
  if(permissions==='read-all')return 1;
  return rank[permissions?.[key]??'none'];
}
function check(request,cap,trace){
  const keys=typeof request==='string'?['actions','contents','pages','id-token','statuses','pull-requests','issues']:Object.keys(request??{});
  for(const key of keys)if(allowed(request,key)>allowed(cap,key))issues.add(`${trace}: ${key}:${typeof request==='string'?request:request[key]} exceeds caller permission ${Object.hasOwn(cap??{},key)?cap[key]:'none'}`);
}
function walk(file,cap,trace,stack=[]){
  if(stack.includes(file))throw Error('Reusable workflow cycle: '+[...stack,file].join(' -> '));
  const workflow=workflows.get(file);if(!workflow)throw Error('Missing reusable workflow '+file);
  if(cap&&workflow.permissions)check(workflow.permissions,cap,trace);
  for(const [name,job] of Object.entries(workflow.jobs)){
    const permissions=job.permissions??workflow.permissions??cap??{};
    if(cap)check(permissions,cap,trace+' / '+name);
    if(job.uses?.startsWith('./.github/workflows/')){
      calls++;walk(job.uses.split('/').at(-1),permissions,trace+' / '+name+' -> '+job.uses.split('/').at(-1),[...stack,file]);
    }
  }
}
for(const [file,workflow] of workflows)if(Object.keys(workflow.on).some(event=>event!=='workflow_call'))walk(file,null,file);
if(issues.size)throw Error('Invalid reusable workflow permissions:\n'+[...issues].join('\n'));
console.log(`Validated ${calls} reusable-call permission paths, including skipped publication jobs.`);
