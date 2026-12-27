import test from 'node:test';
import assert from 'node:assert/strict';
import {updateCustomCommand} from '../apps/web/latex/custom-commands.mjs';
import {commandArguments,documentCommandSignature} from '../apps/web/latex/command-signature.mjs';

const begin='\\begin{document}';
const create=(source,opts={})=>updateCustomCommand(source,{name:'sample',body:'X',...opts});
const call=(signature,source)=>commandArguments(source,{name:'sample',slots:documentCommandSignature(signature)});

test('Token switches in spaced xparse signatures can be toggled',()=>assert.equal(call('t ! m','\\sample!{X}')?.slots[0].present,true));
test('Delimited xparse arguments accept trivia between their delimiters',()=>assert.equal(call('d< % end\n> m','\\sample<A>{X}')?.slots[0].value,'A'));
test('Unmatched closing braces cannot escape a command default',()=>assert.throws(()=>create(begin,{args:1,defaultArg:'x}'}),/arguments/));
test('Inserting a declaration cannot steal indentation on CR-only lines',()=>assert.equal(create('% note\r  '+begin+'\r').from,7));
test('Declaration insertion uses the local document line ending',()=>assert.equal(create('% note\n'+begin+'\r\n').insert,'\\newcommand{\\sample}{X}\r\n'));
