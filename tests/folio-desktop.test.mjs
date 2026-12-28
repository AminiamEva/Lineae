import {test} from 'node:test';
import assert from 'node:assert/strict';
import {installDesktopFolio} from '../apps/web/src/ui/folio-desktop.mjs';

test('a delayed Folio snapshot cannot open over another file with identical text',async t=>{
  let button,resolve,activeFile='a.tex';
  const events=[];
  globalThis.window={__TAURI__:{core:{}}};
  globalThis.document={
    baseURI:'http://localhost/',
    querySelector:id=>id==='#native-tex-toggle'?{before:node=>button=node}:null,
    createElement:()=>({setAttribute(){},dispatchEvent(){},remove(){},style:{setProperty(){}}}),
    body:{classList:{add(){},remove(){}},append:()=>events.push('mounted')},
  };
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  const source={value:'Same text',setSplit(){}};
  const folio=installDesktopFolio({
    source,t:(_,en)=>en,report:error=>events.push(error.message),
    preview:{suspendForFolio:()=>true,resumeFromFolio:()=>events.push('resumed')},
    getDocument(){
      const file=activeFile;
      return new Promise(done=>{resolve=()=>done({source:source.value,current:()=>file===activeFile});});
    },
  });
  const opening=button.onclick();
  await Promise.resolve();
  activeFile='b.tex';
  resolve();
  await opening;
  assert.deepEqual([events,folio.active,button.disabled],[['resumed','The document changed.'],false,false]);
});
