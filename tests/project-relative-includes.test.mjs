import test from 'node:test';
import assert from 'node:assert/strict';
import {scanDependencies,resolveMetadata} from '../apps/web/src/project/dependencies.mjs';
import {includeEdges,referenceTarget,wouldCycle} from '../apps/web/src/project/include-operations.mjs';
import {composeProject} from '../apps/web/src/project/include-document.mjs';
function fixture(entries){
  const files=new Map(entries.map(([path,draft],i)=>[path,{id:String(i),path,draft,kind:'tex'}]));
  return {files,file:id=>[...files.values()].find(f=>f.id===id)};
}
test('nested owners resolve includes relative to their own directory first',()=>{
  const p=fixture([
    ['main.tex','\\input{chapters/intro}'],
    ['chapters/intro.tex','\\input{sub}'],
    ['chapters/sub.tex','Nested.'],
    ['sub.tex','Root fallback.'],
  ]);
  const scans=new Map([['1',scanDependencies(p.files.get('chapters/intro.tex').draft)]]);
  const resolved=resolveMetadata(p.files,scans);
  assert.equal(resolved[0].targetId,'2');
  assert.equal(resolved[0].resolution,'file-relative-literal');
  const c=composeProject(p,'0');
  assert.deepEqual(c.issues,[]);
  assert.deepEqual(c.regions.map(r=>r.path),
    ['main.tex','chapters/intro.tex','chapters/sub.tex','chapters/intro.tex','main.tex']);
  const ref=includeEdges(p.files.get('chapters/intro.tex').draft)[0];
  assert.equal(referenceTarget(p,ref,'chapters/intro.tex').id,'2');
});
test('root fallback keeps flat projects and root-spelled includes working',()=>{
  const p=fixture([
    ['main.tex','\\input{chapters/intro}'],
    ['chapters/intro.tex','\\input{sub}'],
    ['sub.tex','Root.'],
  ]);
  const scans=new Map([['1',scanDependencies(p.files.get('chapters/intro.tex').draft)]]);
  const resolved=resolveMetadata(p.files,scans);
  assert.equal(resolved[0].targetId,'2');
  assert.equal(resolved[0].resolution,'project-root-literal');
  assert.deepEqual(composeProject(p,'0').issues,[]);
});
test('./ spellings and .. escapes stay inside the project',()=>{
  const p=fixture([
    ['dir/main.tex','\\input{../outside} \\input{./child}'],
    ['dir/child.tex','C.'],
  ]);
  const scan=scanDependencies(p.files.get('dir/main.tex').draft);
  const resolved=resolveMetadata(p.files,new Map([['0',scan]]));
  assert.deepEqual(resolved.map(d=>d.status),['missing','resolved']);
  assert.equal(resolved[1].targetId,'1');
  assert.equal(resolved[1].resolution,'file-relative-literal');
});
test('wouldCycle follows nested owner-relative references',()=>{
  const p=fixture([
    ['main.tex','\\input{chapters/a}'],
    ['chapters/a.tex','\\input{../main}'],
  ]);
  assert.equal(wouldCycle(p,'0','1'),true);
  const clean=fixture([
    ['main.tex','\\input{chapters/a}'],
    ['chapters/a.tex','\\input{sub}'],
    ['chapters/sub.tex','Leaf.'],
  ]);
  assert.equal(wouldCycle(clean,'0','1'),false);
});
