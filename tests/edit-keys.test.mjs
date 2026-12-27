import test from 'node:test';
import assert from 'node:assert/strict';
import {compileKeybindings,installKeybindings,recordedShortcutStroke} from '../apps/web/src/editor/keybindings.mjs';

const ctrl={ctrlKey:true},shift={shiftKey:true};
function run(binding,steps){
  const target=new EventTarget(),calls=[];
  const bindings=compileKeybindings({editor:{do:binding}});
  installKeybindings(target,{getBindings:()=>bindings,getContext:()=>({element:target,scopes:['editor']}),
    run:entry=>calls.push(entry.command)});
  for(const step of steps){
    if(typeof step==='string'){target.dispatchEvent(new Event(step));continue;}
    const [key,code,modifiers]=step;
    target.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key,code,...modifiers}));
  }
  return calls.length;
}
const prefix=['e','KeyE',ctrl],suffix=['x','KeyX'];
test('Holding the prefix cannot fire an identical chord suffix',()=>assert.equal(run('ctrl+e e',[prefix,['e','KeyE',{...ctrl,repeat:true}]]),0));
test('Composition cancels an unfinished shortcut before the next key event',()=>assert.equal(run('ctrl+e x',[prefix,'compositionstart','compositionend',suffix]),0));
test('A focus change cancels a chord even if focus returns to the same editor',()=>assert.equal(run('ctrl+e x',[prefix,'focusout',suffix]),0));
test('A shifted symbol can start a chord',()=>assert.equal(run('$ x',[['$','Digit4',shift],suffix]),1));
test('A literal symbol works as the second stroke',()=>assert.equal(run('ctrl+e $',[prefix,['$','Digit4',shift]]),1));
test('Typing a supplementary-plane symbol can trigger its assigned shortcut',()=>assert.equal(run('😀',[['😀','',shift]]),1));
test('A plus binding works on a layout where plus needs Shift',()=>assert.equal(run('ctrl+plus',[['+','Equal',{...ctrl,...shift}]]),1));
test('A logical non-Latin binding works alongside physical key aliases',()=>assert.equal(run('ctrl+я',[['я','KeyZ',ctrl]]),1));


test('An IME process key does not execute a physical letter shortcut',()=>assert.equal(run('ctrl+e',[['Process','KeyE',ctrl]]),0));
test('Shifted Ctrl punctuation can be bound by its actual glyph',()=>assert.equal(run('ctrl+shift+?',[['?','Slash',{...ctrl,...shift}]]),1));
