import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {browseTemplates,featuredIds} from '../apps/web/src/ui/template-browse.mjs';
import {TEMPLATE_SCENES,TEMPLATE_CATEGORIES,TEMPLATE_SUBCATEGORIES} from '../apps/web/src/project/project-templates.mjs';
import {listTexTemplates} from '../apps/web/src/ui/tex-templates.mjs';
import {setLanguage} from '../apps/web/src/ui/i18n.mjs';

const catalog=JSON.parse(readFileSync(new URL('../apps/web/templates/projects/catalog.json',import.meta.url)));
const entries=[...listTexTemplates().map(t=>({...t,kind:'file'})),...catalog.templates.map(t=>({...t,kind:'project'}))];
const ids=options=>browseTemplates(entries,options).map(t=>t.id);

test('journal submissions can be found by official class and language',()=>{
  assert.deepEqual(ids({query:'elsarticle 投稿',filters:{language:'zh'}}),['elsevier-journal-en']);
  assert.deepEqual(ids({query:'IEEEtran journal',filters:{language:'en'}}),['ieee-journal-en']);
});

test('catalog contains each template exactly once and featured links target existing entries',()=>{
  assert.deepEqual(ids().sort(),entries.map(t=>t.id).sort());
  assert.equal(new Set(ids()).size,entries.length);
  assert.equal(new Set(featuredIds).size,5);
  for(const id of featuredIds)assert.ok(ids().includes(id));
  assert.deepEqual(ids().slice(0,5),['business-plan-zh','formal-letter-en','technical-manual-zh','critical-reading-zh','physics-lab-zh']);
  for(const category of Object.keys(TEMPLATE_CATEGORIES)){
    assert.deepEqual(ids({category}),entries.filter(t=>t.category===category).map(t=>t.id));
  }
  for(const subcategory of Object.keys(TEMPLATE_SUBCATEGORIES)){
    assert.deepEqual(ids({filters:{subcategory}}),entries.filter(t=>t.subcategory===subcategory).map(t=>t.id));
  }
});

test('uses span types, language and layout restrict results, and text search keeps all constraints',()=>{
  for(const scene of Object.keys(TEMPLATE_SCENES)){
    const matches=entries.filter(t=>t.scenes.includes(scene)).map(t=>t.id);
    assert.ok(matches.length>0);
    assert.deepEqual(ids({filters:{scene}}),matches);
  }
  assert.deepEqual(ids({filters:{scene:'competition',language:'en'},query:'數模'}),['modeling-paper-zh','modeling-contest-en']);
  assert.deepEqual(ids({filters:{layout:'landscape',paper:'a4'}}),['communication-signal-lab-zh']);
  assert.deepEqual(ids({filters:{kind:'file',license:'unverified',engine:'xelatex'}}),['report-xetex','book-xetex']);
  assert.deepEqual(ids({category:'education',filters:{scene:'competition',language:'en',engine:'xelatex'}}),[]);
  for(const [query,id] of [['开会','meeting-minutes-zh'],['學術 CV','academic-cv-en'],['使用手册','technical-manual-zh'],['文学','novel-zh'],['literary manuscripts','essay-collection-zh'],['theses','thesis-multifile']]){
    assert.ok(ids({query}).includes(id),query);
  }
});

test('recent order ignores unavailable IDs, sorting never mutates the underlying catalog',()=>{
  const before=entries.map(t=>t.id);
  const recent=['report-xetex','missing','novel-zh'];
  assert.deepEqual(ids({category:'recent',recent}),['report-xetex','novel-zh']);
  const categories=Object.keys(TEMPLATE_CATEGORIES);
  const order=browseTemplates(entries,{sort:'category'}).map(t=>categories.indexOf(t.category));
  assert.deepEqual(order,[...order].sort((a,b)=>a-b));
  for(const [lang,key] of [['en','en'],['zh-CN','zh']]){
    setLanguage(lang);
    const names=browseTemplates(entries,{sort:'name'}).map(t=>t.name[key]);
    assert.deepEqual(names,[...names].sort(new Intl.Collator(lang,{numeric:true}).compare));
  }
  assert.deepEqual(entries.map(t=>t.id),before);
});
