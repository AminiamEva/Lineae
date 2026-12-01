import {appendFileSync} from 'node:fs';

export function checkGate(needs,requirements){
  if(needs.changes?.result!=='success')throw Error('Change detection did not complete successfully');
  const selection=requirements??needs.changes.outputs;
  const errors=[];
  for(const job of requirements?Object.keys(requirements):['web','homepage','donate','windows','native','desktop']){
    const selected=selection[job];const state=needs[job]?.result;
    if(!['true','false'].includes(selected))errors.push(`${job}: missing/invalid selection`);
    else if(selected==='true'&&state!=='success')errors.push(`${job}: required, got ${state}`);
    else if(selected==='false'&&state!=='skipped')errors.push(`${job}: unselected, expected skipped, got ${state}`);
  }
  if(errors.length)throw Error(errors.join('\n'));
  return 'All selected validation succeeded; all skips justified by the recorded diff.';
}
if(process.env.CI_NEEDS){
  const needs=JSON.parse(process.env.CI_NEEDS);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### CI Gate\n```json\n'+JSON.stringify(needs,null,2)+'\n```\n');
  console.log(checkGate(needs,process.env.CI_REQUIREMENTS?JSON.parse(process.env.CI_REQUIREMENTS):undefined));
}
