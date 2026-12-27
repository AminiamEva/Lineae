import assert from 'node:assert/strict';
import test from 'node:test';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {mathDocumentSource,mathEditorSource} from '../apps/web/latex/math-environments.mjs';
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

test('cases and boxed equalities restore the package spelling after a local change',()=>{
  const body='a\\coloneqq\\begin{dcases}x&x>0\\\\0&x=0\\end{dcases}';
  const env=loadEnvironmentDefinitions('\\documentclass{article}\\usepackage{mathtools}');
  const [block]=importBlocks('\\['+body+'\\]',{engine:'xelatex',environmentDefinitions:env});
  assert.equal(block.type,'mathBlock');
  assert.equal(block.attrs.latex,body);
  assert.equal(mathDocumentSource(mathEditorSource(body).replace('x&','z&'),body),body.replace('x&','z&'));
  const align='\\begin{align}\\Aboxed{y&=z}\\end{align}';
  const options=project('\\usepackage{mathtools}',align);
  assert.match(mathEditorSource(align),/y&=z/);
  const shown=mathEditorSource(align,options);
  assert.match(shown,/y=z/);
  assert.equal(mathDocumentSource(shown.replace('y=z','y=v'),align,options),align.replace('y&=z','y&=v'));
  const unresolved=loadEnvironmentDefinitions('\\documentclass{article}');
  assert.equal(importBlocks('\\['+body+'\\]',{engine:'xelatex',environmentDefinitions:unresolved})[0].type,'raw');
});

test('mathtext only maps literal ASCII operators in T1',()=>{
  const example='\\exampleletter+x';
  const declaration='\\usepackage{mathtext}\\usepackage[T1]{fontenc}\\DeclareTextMathSymbol{\\exampleletter}{T1}{\\mathalpha}{operators}{65}';
  assert.equal(project(declaration,example).macros.exampleletter.def,'\\mathrm{A}');
  for(const invalid of [declaration.replace('operators','symbols'),declaration.replace('65','200'),
    declaration.replace('[T1]','[T2A]'),declaration+'\\renewcommand{\\exampleletter}{B}'])
    assert.equal(project(invalid,example),null);
});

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
