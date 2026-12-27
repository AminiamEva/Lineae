import test from 'node:test';
import assert from 'node:assert/strict';
import {colorContext,bodyColorContext,texColor,colorHex,rowColorsAt,numericColor} from '../apps/web/latex/colors.mjs';
const colors=(preamble='')=>colorContext(preamble,[{name:'xcolor',options:['table']}]);
const hex=(spec,c=colors())=>colorHex(texColor(spec,c));

test('The complement applies to the completed color mix',()=>assert.equal(hex('-red!50!blue'),'#80ff80'));
test('A terminating decimal point does not disable an RGB channel',()=>assert.equal(colorHex(numericColor('rgb','1.,0,0')),'#ff0000'));
test('A requested output model on a color alias is honored',()=>assert.equal(hex('dark',colors('\\colorlet{dark}[gray]{red}')),'#4d4d4d'));
test('Periods in custom palette names survive lookup',()=>assert.equal(hex('ink.2',colors('\\definecolor{ink.2}{HTML}{AABBCC}')),'#aabbcc'));
test('Splitting a color specification at a TeX comment keeps both halves',()=>assert.equal(hex('ink',colors('\\definecolor{ink}{HTML}{AA% note\nBBCC}')),'#aabbcc'));
test('Color aliases capture the current preamble color at their declaration',()=>assert.equal(hex('ink',colors('\\color{red}\\colorlet{ink}{.}\\color{blue}')),'#ff0000'));
test('A definition beyond endinput cannot repaint the active palette',()=>assert.equal(hex('red',colors('\\endinput\n\\colorlet{red}{blue}')),'#ff0000'));
test('Starred row striping tolerates a space before its star',()=>assert.equal(rowColorsAt('\\rowcolors *{1}{red}{blue}',colors())?.fills[1],'#ff0000'));
test('An empty row command list does not suppress alternating fills',()=>assert.equal(rowColorsAt('\\rowcolors[]{2}{red}{blue}',colors())?.start,2));
test('A plus sign on a positive color channel is not a different model',()=>assert.equal(hex('pct',bodyColorContext('\\definecolor{pct}{rgb}{+1,0,0}',colors())),'#ff0000'));
