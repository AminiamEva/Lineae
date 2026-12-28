// Exercise a real LuaLaTeX layout. Sampling each presented frame catches a
// left-aligned flash that inspecting only the converged result would miss.
import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source} from '../apps/web/folio/sample.mjs';

const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>args.source===source});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
async function settled(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&
    folio.layout.revision===folio.model.revision,null,{timeout:45000});
  assert.deepEqual(errors,[]);
}
try{
  await settled();
  const target=await page.evaluate(()=>{
    const {layout,scale}=folio;
    const last=layout.lines.at(-1),table=layout.lines.filter(l=>l.block.type==='table');
    const bottom=table.at(-1).y+table.at(-1).height;
    const paper=document.querySelector('#paper');
    paper.scrollTop=last.y*scale-paper.clientHeight/2;
    const rect=document.querySelector('#stack').getBoundingClientRect();
    const canvas=document.querySelector('#sheets canvas'),view=layout.views[0];
    const k=canvas.width/view.width;
    const y=Math.floor(table[0].y*k),h=Math.ceil(bottom*k)-y;
    const hash=()=>{
      const rgba=canvas.getContext('2d').getImageData(0,y,canvas.width,h).data;
      let value=0;
      for(let i=0;i<rgba.length;i+=4)value=(Math.imul(value,31)+rgba[i])|0;
      return value;
    };
    const expected=hash();
    const frames=[];
    const sample=()=>{
      const {layout:l,model:m}=folio;
      // Pending keyboard addresses describe the caret, not the pixels.
      // Inspect the retained page plus any native paragraph replacement.
      const preview=l.preview?.lines??[];
      const visible=(l.held??l).lines.filter(row=>!preview.some(p=>p.block.from===row.block.from));
      const lines=visible.concat(preview).filter(x=>x.from>=last.from).sort((a,b)=>a.from-b.from);
      const state=[l.phase,l.revision,m.revision,hash()===expected,paper.scrollTop,
        ...lines.map(x=>[x.block.from,x.from,x.stops[0].x,x.base])];
      if(JSON.stringify(state)!==JSON.stringify(frames.at(-1)))frames.push(state);
    };
    const watch=()=>{sample();requestAnimationFrame(watch);};
    watch();
    window.readFrames=()=>{sample();return frames.splice(0);};
    return {
      x:rect.x+(last.x+last.width+74)*scale,
      y:rect.y+(last.y+last.height/2)*scale,
      tableY:rect.y+(table[0].y+table[0].height/2)*scale,
      indent:last.x,left:layout.lines[0].x,base:last.base,scroll:paper.scrollTop,
      from:last.from,end:last.to,gap:last.y-bottom
    };
  });
  assert.ok(target.indent>target.left);
  assert.ok(target.gap>0);
  await page.mouse.click(target.x,target.tableY);
  assert.equal(await page.evaluate(()=>document.activeElement.id==='input'),false);
  await page.mouse.click(target.x,target.y);
  assert.deepEqual(await page.evaluate(()=>[document.activeElement.id,folio.model.selection.head]),
    ['input',target.end]);
  const near=(a,b)=>assert.ok(Math.abs(a-b)<.01,'Expected '+b+', got '+a);
  async function observe(action,expected){
    await action();
    await settled();
    const {states,text,cursor}=await page.evaluate(()=>({
      states:readFrames(),text:folio.model.source,cursor:!document.querySelector('#cursor').hidden
    }));
    assert.equal(text,expected);
    assert.ok(cursor,'The insertion point must survive the confirmed TeX result.');
    console.log('Last paragraph',states.map(s=>[s[0],s[1],s.length-5]));
    for(const [phase,layoutRevision,sourceRevision,pixels,scroll,...rows] of states){
      assert.ok(phase);
      assert.equal(layoutRevision,sourceRevision);
      assert.ok(pixels,'Editing the last line changed the preceding table.');
      assert.equal(scroll,target.scroll);
      assert.ok(rows.length);
      near(rows[0][3],target.base);
      for(const [blockStart,start,x] of rows)near(x,start===blockStart?target.indent:target.left);
    }
    return states;
  }

  const before=source.slice(0,target.end),after=source.slice(target.end);
  await observe(()=>page.keyboard.press('Space'),before+'\\space{}'+after);
  await observe(()=>page.keyboard.press('Backspace'),source);
  const extra=' This is a new sentence with a lengthy new path here.';
  const reflow=await observe(()=>page.keyboard.insertText(extra),before+extra+after);
  assert.equal(reflow.at(-1).length,7);
  const entered=await observe(()=>page.keyboard.press('Enter'),before+extra+'\n\n\\strut{}'+after);
  assert.equal(entered.at(-1).length,8);
  const typed=await observe(()=>page.keyboard.insertText('Find more here.'),before+extra+'\n\nFind more here.'+after);
  near(typed.at(-1).at(-1)[3],entered.at(-1).at(-1)[3]);
  await observe(()=>page.keyboard.press('Control+z'),before+extra+'\n\n\\strut{}'+after);
  await observe(()=>page.keyboard.press('Control+z'),before+extra+after);
  console.log('Native last paragraph passed. Gap',target.gap);

  // A split through a populated cell must own both native text baselines.
  const sample=await page.evaluate(()=>{
    const {model,layout,scale}=folio;
    const start=model.source.indexOf('Fundamental');
    const line=layout.lines.find(l=>l.from===start);
    const rect=document.querySelector('#stack').getBoundingClientRect();
    return {x:rect.x+line.stops[4].x*scale,y:rect.y+line.base*scale,before:model.source};
  });
  await page.mouse.click(sample.x,sample.y);
  await page.keyboard.press('Enter');await settled();
  const inspect=()=>page.evaluate(()=>{
    const lines=folio.layout.lines.filter(l=>l.part.stacked);
    return {text:lines.map(l=>l.cells.map(c=>c.text).join('')),source:folio.model.source,
      bases:lines.map(l=>l.base),second:lines[1]?.from,at:folio.model.selection.head};
  });
  const stack=await inspect();
  assert.deepEqual(stack.text,['Fund\n','amental']);
  assert.ok(stack.bases[1]>stack.bases[0]);
  assert.equal(stack.at,stack.second);
  assert.equal(stack.source,sample.before.replace('Fundamental','\\shortstack{\\strut{}Fund\\\\\\strut{}amental}'));
  await page.keyboard.insertText('Z');await settled();
  assert.deepEqual((await inspect()).text,['Fund\n','Zamental']);
  await page.keyboard.press('Control+z');await settled();
  await page.keyboard.press('Control+z');await settled();
  assert.equal((await inspect()).source,sample.before);
  console.log('Mid-cell split and return passed.');
}finally{await close();}
