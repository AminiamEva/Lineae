import assert from 'node:assert/strict';
import test from 'node:test';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {packageFormulaBindings,packageFormulaMacros} from '../apps/web/latex/package-formulas.mjs';
import {scientificFormulaProjection} from '../apps/web/latex/package-commands.mjs';
import {formulaExamples} from './fixtures/package-formulas.mjs';
import {documentFor} from './fixtures/package-extension.mjs';

for(const sample of formulaExamples){
  test(sample.name+(sample.combined?' combined':' plain')+' retains formula source in each profile',()=>{
    for(const project of [true,false])for(const engine of ['xelatex','lualatex']){
      const {source}=documentFor(sample,project);
      const environmentDefinitions=loadEnvironmentDefinitions(source.split('\\begin{document}')[0],{engine});
      for(const [,latex] of sample.body.matchAll(/\$([^$]+)\$/g)){
        const body='Before $'+latex+'$ after.';
        const [p]=importBlocks(body,{engine,environmentDefinitions});
        // Node has no FontFace registry. The browser checks the same
        // expressions after the corresponding fonts have really loaded.
        if(engine==='xelatex'&&['dsfont','mathrsfs','calrsfs','dutchcal'].includes(sample.name)){
          assert.deepEqual(p.content.filter(n=>n.type==='rawInline').map(n=>n.attrs.source),['$'+latex+'$']);
        }else assert.deepEqual(p.content.filter(n=>n.type==='math').map(n=>n.attrs.latex),[latex],engine+' '+latex);
        assert.equal(serialize(p).trimEnd(),body);
      }
    }
  });
}

function project(load,latex){
  const env=loadEnvironmentDefinitions('\\documentclass{article}\n'+load);
  return packageFormulaMacros(latex,packageFormulaBindings(env));
}

test('option prefixes stay local, distinct and reversible after editing a group',()=>{
  const source='\\faktor[\\mathrm]{G}{H}+\\faktor[\\mathbf]{G}{K}';
  const options=project('\\usepackage{faktor}',source);
  assert.equal(options.prefixes.size,2);
  const projection=scientificFormulaProjection(source,options);
  const field=projection.project(source);
  assert.doesNotMatch(field,/\\faktor/);
  assert.equal(projection.restore(field.replace('{H}','{T}')),source.replace('{H}','{T}'));
});

test('unresolved providers, redefinitions, invalid calls and arbitrary scale expressions stay unprojected',()=>{
  for(const [packages,formula] of [
    ['braket,physics','\\bra{x}'],['braket,braket','\\bra{a}'],['braket','\\bra{\\unknown{x}}'],
    ['faktor','\\faktor[\\unknown]{x}{y}'],['faktor','\\faktor[\\mathrm]{x}'],
    ['scalerel','\\scaleobj{-2}{x}'],['scalerel','\\hstretch{1em}{x}'],
    ['scalerel','\\scaleto{x}{\\dimen0}'],['scalerel','\\scaleto{x}{9pt}+\\scaleto{y}{15pt}'],
    ['tensor','\\tensor{T}{bad}'],['dsfont','\\mathds{b}'],
    ['braket','\\lineaePackageA{a}+\\bra{a}'],
  ])assert.equal(project('\\usepackage{'+packages+'}',formula),null,formula);
  assert.equal(project('\\usepackage{braket}\\renewcommand{\\bra}[1]{#1}','\\bra{a}'),null);
  assert.equal(project('\\usepackage[only,bigbox]{stmaryrd}','\\llbracket x\\rrbracket'),null);
});
