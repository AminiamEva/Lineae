import test from 'node:test';
import assert from 'node:assert/strict';
import {theoremEnvironments,theoremDeclarations,theoremStyles,theoremHeading,theoremParts,theoremOpening,theoremKindTitle,setTheoremSource,proofSymbol,qedGlyph,setRestatableSource,replayParts} from '../apps/web/latex/theorem.mjs';
const declare=s=>theoremEnvironments(s).get('lemma');
const lemma='\\newtheorem{lemma}{Lemma}';
const body='\\begin{lemma}X\\end{lemma}';
const parse=s=>theoremParts(s,new Set(['lemma']));
const qed='\\renewcommand{\\qedsymbol}{QED}';

test('A second swapnumbers restores the original heading order',()=>assert.equal(declare('\\swapnumbers\\swapnumbers'+lemma).swap,false));
test('Spaced starred declarations stay unnumbered',()=>assert.equal(declare('\\newtheorem %n\n *{lemma}{Lemma}')?.numbered,false));
test('The operand of ifdefined cannot hide later theorem declarations',()=>assert.ok(declare('\\ifdefined\\ifdraft\\fi'+lemma)));
test('Declarations after an early input terminator cannot override a live theorem',()=>assert.equal(declare(lemma+'\\endinput\n\\renewtheorem{lemma}{Other}').title,'Lemma'));
test('Classifying a control word as a setting requires a known key',()=>assert.equal(theoremDeclarations('\\constructor{bad}').length,0));
test('Comments in a thmtools option list cannot hide the numbering setting',()=>assert.equal(declare('\\declaretheorem[name=Test,% note\nnumbered=no]{lemma}').numbered,false));
test('A disabled ntheorem import must not switch style families',()=>assert.equal(theoremStyles('%\\usepackage{ntheorem}').family,'amsthm'));
test('Class-side RequirePackage declarations select the theorem family',()=>assert.equal(theoremStyles('\\RequirePackage{ntheorem}').family,'ntheorem'));
test('A commented proof terminator cannot replace the active one',()=>assert.equal(proofSymbol(qed+'\n%\\theoremsymbol{X}'),'QED'));
test('A local QED override does not escape its group',()=>assert.equal(proofSymbol(qed+'{\\renewcommand{\\qedsymbol}{Other}}'),'QED'));
test('Trivia between the QED macro and replacement is preserved',()=>assert.equal(proofSymbol('\\renewcommand{\\qedsymbol}% note\n{Done}'),'Done'));
test('A direct def of the proof symbol is respected',()=>assert.equal(proofSymbol('\\def\\qedsymbol{Done}'),'Done'));
test('Literal proof text is never resolved via object inheritance',()=>assert.equal(qedGlyph('constructor'),'constructor'));
test('Independent adjacent theorem environments cannot become one edit',()=>assert.equal(parse(body+body),null));
test('A commented closing tag cannot end a theorem',()=>assert.equal(parse(body.replace('X','X%')),null));
test('A note containing a source comment is opaque to the title editor',()=>assert.equal(parse(body.replace('X','[A% keep\nB]X')).title,null));
test('A theorem title cannot introduce a TeX alignment token',()=>assert.equal(theoremOpening({begin:'\\begin{lemma}',title:'A&B'}),null));
test('An explicitly named built-in theorem uses its declared title',()=>{
  setTheoremSource('\\newtheorem{lemma}{Lemme}');
  assert.equal(theoremKindTitle('lemma'),'Lemme');
});
test('An unfinished restatable cannot claim a replay command',()=>{
  setRestatableSource('\\begin{restatable}{lemma}{Again}X');
  assert.equal(replayParts('\\Again'),null);
});
test('Commented font commands do not change the visible theorem',()=>{
  const profile={theorems:new Map([['lemma',{title:'Lemma',style:'s'}]]),theoremStyles:new Map([['s',{headfont:'\\itshape%\\bfseries\n'}]])};
  assert.equal(theoremHeading(profile,'lemma','1','').head,'italic');
});
