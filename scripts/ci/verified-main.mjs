import {execFileSync} from 'node:child_process';

const shaPattern=/^[0-9a-f]{40}$/;
const policyPath='scripts/ci/verified-main.mjs';

export function verifiedMainBase(head,candidates,git){
  for(const candidate of candidates){
    if(!shaPattern.test(candidate)||candidate===head)continue;
    try{
      git(['merge-base','--is-ancestor',candidate,head]);
      // Successes from before this policy cannot vouch for inherited changes.
      git(['cat-file','-e',`${candidate}:${policyPath}`]);
      return candidate;
    }catch{ /* A missing, unrelated or pre-policy commit cannot be the base. */ }
  }
  return null;
}

export function loadVerifiedMainCandidates(repository){
  const output=execFileSync('gh',['api','--method','GET',
    `repos/${repository}/actions/workflows/macos-release.yml/runs`,
    '-f','branch=main','-f','event=push','-f','status=success','-F','per_page=30',
    '--jq','.workflow_runs[].head_sha'],{encoding:'utf8',timeout:15000});
  return output.trim().split('\n');
}
