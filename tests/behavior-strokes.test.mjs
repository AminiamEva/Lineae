import test from 'node:test';
import assert from 'node:assert/strict';
import {compileKeybindings,installKeybindings,recordedShortcutStroke as record} from '../apps/web/src/editor/keybindings.mjs';
import {keyboardLockCodes} from '../apps/web/src/ui/shortcut-priority.mjs';
const mod={ctrlKey:true},shift={shiftKey:true};
function play(keys,events){
  const calls=[],target=new EventTarget();
  const bindings=compileKeybindings({editor:typeof keys==='string'?{cmd:keys}:keys});
  installKeybindings(target,{getBindings:()=>bindings,getContext:()=>({element:target,scopes:['editor']}),run:entry=>calls.push(entry.command)});
  for(const [key,code,flags] of events)target.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key,code,...flags}));
  return calls.join(',');
}
const plain=['e','KeyE',mod],sym=['?','Slash',{...mod,...shift}];

test("长按其他键可作为组合快捷键第二击", () => assert.equal(play('ctrl+e x',[plain,['x','KeyX',{repeat:true}]]),''));
test("死键被物理标点绑定截获导致无法输入重音", () => assert.equal(play('ctrl+backtick',[['Dead','Backquote',mod]]),''));
test('Option+Backquote resolves only the configured literal backtick outside IME',()=>{
  const binding={literalBacktick:'alt+backtick'};
  const dead=flags=>['Dead','Backquote',{altKey:true,...flags}];
  assert.equal(play(binding,[dead()]),'literalBacktick');
  assert.equal(play('alt+backtick',[dead()]),'');
  assert.equal(play(binding,[dead({isComposing:true}),dead({keyCode:229}),dead({getModifierState:k=>k==='AltGraph'})]),'');
});
test("未识别按键触发物理字母命令", () => assert.equal(play('ctrl+q',[['Unidentified','KeyQ',mod]]),''));
test("录制时输入法 Process 被保存为快捷键", () => assert.equal(record({key:'Process',code:'KeyP',...mod}),null));
test("按键已被取消时仍进入录制", () => assert.equal(record({key:'j',code:'KeyJ',defaultPrevented:true}),null));
test("锁定键夹在两击间清空前缀", () => assert.equal(play('ctrl+e x',[plain,['CapsLock','CapsLock'],['X','KeyX']]),'cmd'));
test("Ctrl 加需要 Shift 的符号无法按字形匹配", () => assert.equal(play('ctrl+?',[sym]),'cmd'));
test("被按住的前缀修饰键使符号后缀无法触发", () => assert.equal(play('ctrl+e ?',[plain,sym]),'cmd'));
test("等号物理键在国际布局下丢失映射", () => assert.equal(play('ctrl+equal',[['´','Equal',mod]]),'cmd'));
test("逻辑字符快捷键抢占更精确的物理键绑定", () => assert.equal(play({fallback:'ctrl+я',exact:'ctrl+z'},[['я','KeyZ',mod]]),'exact'));
test("隐式 Shift 字形在显式 Shift 之前触发错误命令", () => assert.equal(play({fallback:'$',exact:'shift+4'},[['$','Digit4',shift]]),'exact'));
test("多种组合键首击共用物理键时错误保留第一个候选", () => assert.equal(play({a:'$ a',b:'shift+4 b'},[['$','Digit4',shift],['b','KeyB']]),'b'));
test("物理单键命令被同键字形前缀吞掉", () => assert.equal(play({a:'$ a',b:'shift+4'},[['$','Digit4',shift]]),'b'));
test("大写非拉丁字符的快捷键落到小写命令", () => assert.equal(play('ctrl+Я',[['Я','KeyZ',{...mod,...shift}]]),'cmd'));
test("录制平台的空格别名无法回放", () => assert.equal(play('ctrl+space',[['Spacebar','Space',mod]]),'cmd'));
test("组合键的符号后缀未请求物理键锁", () => assert.ok(keyboardLockCodes(compileKeybindings({editor:{a:'ctrl+e ?'}})).includes('Slash')));
test("单独功能键绑定在全屏模式未请求键盘锁", () => assert.ok(keyboardLockCodes(compileKeybindings({editor:{a:'f7'}})).includes('F7')));
