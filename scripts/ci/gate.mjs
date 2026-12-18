import {appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function checkGate(needs,requirements){
  if(needs?.changes?.result!=='success')throw Error('Change detection did not complete successfully');
  const selection=requirements===undefined?needs.changes.outputs:requirements;
  if(!selection||typeof selection!=='object'||Array.isArray(selection))throw Error('Missing/invalid validation requirements');
  const jobs=requirements===undefined?['web','homepage','donate','windows','native','desktop']:Object.keys(selection);
  if(!jobs.length||jobs.includes('changes'))throw Error('Missing/invalid validation requirements');
  const errors=Object.keys(needs).filter(job=>job!=='changes'&&!jobs.includes(job)).map(job=>job+': missing selection');
  for(const job of jobs){
    const selected=selection[job];const state=needs[job]?.result;
    if(!['true','false'].includes(selected))errors.push(`${job}: missing/invalid selection`);
    else if(selected==='true'&&state!=='success')errors.push(`${job}: required, got ${state}`);
    else if(selected==='false'&&state!=='skipped')errors.push(`${job}: unselected, expected skipped, got ${state}`);
  }
  if(errors.length)throw Error(errors.join('\n'));
  return 'All selected validation succeeded; all skips justified by the recorded diff.';
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.env.CI_NEEDS)throw Error('CI_NEEDS must contain job results');
  const needs=JSON.parse(process.env.CI_NEEDS);
  const requirements=process.env.CI_REQUIREMENTS;
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### CI Gate\n```json\n'+JSON.stringify(needs,null,2)+'\n```\n');
  console.log(checkGate(needs,requirements===undefined?undefined:JSON.parse(requirements)));
}
