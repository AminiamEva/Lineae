import test from 'node:test';
import assert from 'node:assert/strict';
import {theoremStyle,theoremHeading,proofSymbol,qedGlyph} from '../apps/web/latex/theorem.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';

const ams=counterProfile('\\documentclass{article}\n\\usepackage{amsthm}');
const styleOf=(profile,environment,kind)=>theoremStyle(profile.theorems.get(environment),profile.theoremStyles,kind);

test('amsthm plain, definition and remark keep their own fonts',()=>{
 assert.deepEqual([...ams.theoremStyles.keys()],['plain','definition','remark']);
 const plain=theoremStyle({style:'plain'},ams.theoremStyles);
 assert.deepEqual([plain.bodyfont,plain.headfont,plain.headpunct],['\\itshape','\\bfseries','.']);
 assert.deepEqual([theoremStyle({style:'definition'},ams.theoremStyles).bodyfont,
   theoremStyle({style:'remark'},ams.theoremStyles).headfont],['','\\itshape']);
});
test('nine-parameter newtheoremstyle overrides the named style',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage{amsthm}\n'+
   '\\newtheoremstyle{mine}{3pt}{4pt}{\\itshape}{0pt}{\\bfseries}{:}{.5em}{}\n'+
   '\\theoremstyle{mine}\n\\newtheorem{claim}{Claim}[section]');
 const style=styleOf(profile,'claim');
 assert.deepEqual([style.above,style.below,style.bodyfont,style.headpunct],['3pt','4pt','\\itshape',':']);
 assert.equal(theoremHeading(profile,'claim','1.1','').heading,'Claim 1.1:');
});
test('thmtools style keys map fonts, note braces, qed and swapnumber',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage{amsthm}\n\\usepackage{thmtools}\n'+
   '\\declaretheoremstyle[headfont=\\itshape,bodyfont=\\normalfont,notebraces={[}{]},qed=\\blacksquare]{boxed}\n'+
   '\\declaretheorem[style=boxed,name=Claim]{claim}\n'+
   '\\declaretheoremstyle[headformat=swapnumber]{swapped}\n\\declaretheorem[style=swapped]{claim2}');
 const style=styleOf(profile,'claim');
 assert.deepEqual([style.headfont,style.bodyfont,style.notebraces,style.qed],
   ['\\itshape','\\normalfont','{[}{]}','\\blacksquare']);
 assert.equal(qedGlyph(style.qed),'\u25a0');
 assert.equal(theoremHeading(profile,'claim',null,'Main').heading,'Claim [Main].');
 assert.equal(theoremHeading(profile,'claim','1','').qed,'\u25a0');
 assert.deepEqual([styleOf(profile,'claim2').swap,theoremHeading(profile,'claim2','2','').heading],[true,'2 CLAIM2.']);
});
test('a declared end mark belongs to its own environment, not only proof',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage[amsthm]{ntheorem}\n'+
   '\\theoremstyle{nonumberbreak}\n\\theoremsymbol{\\blacksquare}\n\\newtheorem{beweis}{Beweis}');
 const head=theoremHeading(profile,'beweis',null,'');
 assert.deepEqual([head.heading,head.qed],['Beweis.','\u25a0']);
});
test('an explicitly empty declared name leaves the whole head to the note',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage{amsthm}\n\\newtheorem*{varthm}{}');
 const head=theoremHeading(profile,'varthm',null,'Euclid');
 assert.equal(head.heading,'(Euclid).');
 assert.doesNotMatch(head.heading,/varthm|Theorem/);
});
test('ntheorem fonts and symbols are not replaced by amsthm defaults',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage[amsthm]{ntheorem}\n'+
   '\\theorembodyfont{\\normalfont}\n\\theoremseparator{:}\n\\theoremsymbol{\\blacksquare}\n'+
   '\\newtheorem{defn}{Definition}[section]\n'+
   '\\theoremstyle{nonumberplain}\n\\newtheorem{ung}{Ungrouped}');
 assert.equal(profile.theoremFamily,'ntheorem');
 assert.deepEqual([styleOf(profile,'defn').bodyfont,styleOf(profile,'defn').headpunct,styleOf(profile,'defn').qed],
   ['\\normalfont',':','\\blacksquare']);
 assert.equal(profile.theorems.get('ung').numbered,false);
 assert.equal(styleOf(profile,'ung').unnumbered,true);
 assert.equal(profile.proofQed,'\u25a0');
});
test('proof uses its optional title and the declared end mark',()=>{
 assert.equal(theoremHeading(ams,'proof',null,'').heading,'Proof.');
 assert.equal(theoremHeading(ams,'proof',null,'\u8bc1\u660e').heading,'\u8bc1\u660e.');
 assert.equal(theoremHeading(ams,'proof',null,'QED.').heading,'QED.');
 assert.equal(theoremHeading(ams,'proof',null,'').qed,'\u25a1');
 const ntheorem=counterProfile('\\documentclass{article}\n\\usepackage[amsthm]{ntheorem}');
 assert.equal(ntheorem.proofQed,null);
});
test('qedsymbol redefinitions map only recognized glyphs',()=>{
 const symbol=preamble=>proofSymbol('\\documentclass{article}\n\\usepackage{amsthm}\n'+preamble,'amsthm');
 assert.equal(symbol(''),'\u25a1');
 assert.equal(symbol('\\renewcommand{\\qedsymbol}{\\blacksquare}'),'\u25a0');
 assert.equal(symbol('\\renewcommand{\\qedsymbol}{QED}'),'QED');
 assert.equal(symbol('\\renewcommand{\\qedsymbol}{\\ensuremath{\\square}}'),null);
 assert.equal(proofSymbol('\\documentclass{article}\n\\usepackage{ntheorem}\n\\theoremsymbol{\\Box}','ntheorem'),'\u25a1');
});
test('an unknown style stays neutral instead of guessing italic',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\theoremstyle{mystery}\n\\newtheorem{odd}{Odd}');
 const style=styleOf(profile,'odd');
 assert.deepEqual([style.bodyfont,style.headfont],['','']);
 assert.equal(theoremHeading(profile,'odd','1','').heading,'Odd 1.');
});
test('ntheorem empty and change styles keep their own head rules',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\usepackage[amsthm]{ntheorem}\n'+
   '\\theoremstyle{empty}\n\\newtheorem{named}{Named}\n\\theoremstyle{change}\n\\newtheorem{sw}{Swapped}');
 assert.deepEqual([theoremHeading(profile,'named','1','Note').heading,
   theoremHeading(profile,'sw','2','').heading],['Note','2 Swapped.']);
});
test('an empty number leaves no stray space before the punctuation',()=>{
 const profile=counterProfile('\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n'+
   '\\renewcommand{\\thetheorem}{}');
 assert.equal(theoremHeading(profile,'theorem','','').heading,'Theorem.');
});
