import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {setTheoremSource,theoremNames} from '../apps/web/latex/theorem.mjs';

const audit=name=>readFileSync(new URL('../docs/xelatex-documentclass-audit/'+name,import.meta.url),'utf8');
const section=(text,start,end)=>{
  const from=text.indexOf(start);
  assert.ok(from>=0,start);
  const to=text.indexOf(end,from+start.length);
  return text.slice(from,to<0?undefined:to);
};
const breakdown=section(audit('02-work-breakdown.md'),'#### 环境（182 项）','### 块 2B');
const plan=section(audit('03-block-2a.md'),'### 9.','### 10.');
const breakdownRows=[...breakdown.matchAll(/^\| (E\d+) \| `([^`]+)` \| \d+ \| \d+ \|$/gm)]
  .map(([,id,env])=>[id,env]);
const planRows=[...plan.matchAll(/^\| (E\d+) \| ([^|]+?) \| ([^|]+?) \|$/gm)]
  .map(([,id,env,evidence])=>[id,env.trim(),evidence.trim()]);
const inventory=new Map([...audit('01-corpus-inventory.md').matchAll(/^\| (E\d+) \| `([^`]+)` \|/gm)]
  .map(([,id,env])=>[id,env]));

test('the 182 E rows name one environment each across breakdown, evidence table and inventory',()=>{
  assert.equal(breakdownRows.length,182);
  assert.equal(planRows.length,182);
  assert.deepEqual(planRows.map(([id,env])=>[id,env]),breakdownRows);
  assert.equal(new Set(planRows.map(([,id])=>id)).size,182);
  for(const [id,env,evidence] of planRows){
    assert.equal(inventory.get(id),env,id);
    assert.ok(evidence.length>4,id);
  }
});

test('every table name is declaration-driven and none is guessed as a theorem',()=>{
  const envs=planRows.map(([,env])=>env);
  const defaults=Object.keys(theoremNames);
  setTheoremSource('');
  for(const env of envs){
    const type=importBlocks('\\begin{'+env+'}x\\end{'+env+'}')[0]?.type;
    assert.equal(type==='theoremBlock',defaults.includes(env),env);
  }
  for(const env of envs.filter(env=>env!=='restatable')){
    setTheoremSource('\\newtheorem{'+env+'}{Name}');
    const type=importBlocks('\\begin{'+env+'}x\\end{'+env+'}')[0]?.type;
    assert.equal(type,'theoremBlock',env);
  }
  setTheoremSource('');
});
