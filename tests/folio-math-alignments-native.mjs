import assert from 'node:assert/strict';
import {launchFolio} from '../scripts/folio-native.mjs';
import {source as sample} from '../apps/web/folio/sample.mjs';

const source=String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Before.

\begin{align}
x&=y\tag*{Tag}\label{eq:a}% keep & \\
\\*[2pt]
z&=\frac{1}{2}\notag
\end{align}

\begin{align*}
p&=q\\
&=u
\end{align*}

\begin{gather}
u=v\tag{P1}\\
w=t
\end{gather}

\begin{multline}
a+b\\
c+d
\end{multline}

\begin{alignat}{2}
m&j&o&=p
\end{alignat}

After.
\end{document}`;
const {page,close}=await launchFolio({inspect:true,headless:true,trust:args=>args.source===source||args.source===sample});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const press=key=>page.keyboard.press(key);
const current=()=>page.evaluate(()=>folio.model.source);
async function ready(){
  await page.waitForFunction(()=>window.folio?.layout?.phase==='converged'&&folio.layout.revision===folio.model.revision||
    document.querySelector('#typesetter')?.textContent.includes('error'),null,{timeout:45000});
  assert.equal(await page.locator('#typesetter').textContent(),'LuaLaTeX',await page.locator('#typesetter').getAttribute('title'));
  assert.deepEqual(errors,[]);
}
async function click(expression){
  const target=await page.evaluate(expression=>{
    const {layout,model,scale}=folio;
    const cells=layout.objects.filter(c=>c.atom.type==='math'&&model.source.slice(c.from,c.to)===expression);
    if(cells.length!==1)throw Error('Expected a unique native target for '+expression);
    const [c]=cells,r=document.getElementById('stack').getBoundingClientRect();
    return {x:r.x+(c.x+c.width*.5)*scale,y:r.y+(c.y+c.height*.5)*scale,from:c.from};
  },expression);
  await page.mouse.click(target.x,target.y);
  const field=page.locator('math-field[data-lineae-editing]');
  assert.equal(await field.count(),1,expression);
  assert.equal(await field.getAttribute('data-from'),String(target.from));
}
try{
  await ready();
  await page.evaluate(source=>folio.open({name:'Align.tex',source,assets:new Map()}),source);
  await ready();
  const count=15;
  assert.equal(await page.evaluate(()=>folio.layout.objects.length),count);
  for(const expression of ['=y','x','=u','u=v','c+d','j']){
    await click(expression);
    await press('End');
    const suffix=expression==='j'?'+1234567890123456789':'+k';
    await page.keyboard.type(suffix);
    if(expression==='x'||expression==='j'){
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
      const {overlap,caretVisible}=await page.evaluate(()=>{
        const {layout,scale}=folio;
        const field=document.querySelector('math-field[data-lineae-editing]');
        const i=layout.objects.findIndex(c=>c.from===Number(field.dataset.from));
        const r=field.getBoundingClientRect(),left=document.getElementById('stack').getBoundingClientRect().x;
        const prev=layout.objects[i-1],next=layout.objects[i+1];
        const caret=field.shadowRoot.querySelector('.ML__caret').getBoundingClientRect();
        return {
          overlap:Math.max(prev?left+(prev.x+prev.width)*scale-r.left:0,r.right-(left+next.x*scale)),
          caretVisible:caret.left>=r.left-1&&caret.left<=r.right+1,
        };
      });
      assert.ok(overlap<.1,'active expression obscures its neighbour by '+overlap+'px');
      assert.ok(caretVisible,'the active expression must scroll to its caret inside the printed column');
    }
    await page.evaluate(()=>{
      window.mathFrames=[];
      let last;
      const record=()=>{
        const {layout,model}=folio;
        if(last!==layout){
          last=layout;
          const rows=layout.lines.filter(l=>l.part.amsRow!=null);
          window.mathFrames.push({phase:layout.phase,bases:rows.map(l=>l.base),
            labels:rows.map(l=>model.source.slice(l.from,l.to)),
            current:rows.every(l=>l.cells[0].atom===l.part&&l.part===l.block.prose.find(c=>c.from===l.from&&c.to===l.to))});
        }
        window.nextMathFrame=requestAnimationFrame(record);
      };
      record();
    });
    await press('Control+Shift+j');
    const expected=source.replace(expression,expression+suffix);
    assert.equal(await current(),expected);
    await ready();
    const frames=await page.evaluate(()=>{cancelAnimationFrame(window.nextMathFrame);return window.mathFrames;});
    for(const frame of frames){
      assert.equal(frame.labels.length,count,JSON.stringify(frame));
      assert.ok(frame.current);
      if(frame.phase==='draft'){
        assert.deepEqual(frame.bases,frames[0].bases);
        assert.deepEqual(frame.labels,frames[0].labels.map(text=>text===expression?text+suffix:text));
      }
    }
    await click(expression+suffix);
    await press('Control+Shift+j');
    await press('Control+z');await ready();
    assert.equal(await current(),source);
    await press('Control+y');await ready();
    assert.equal(await current(),expected);
    await press('Control+z');await ready();
    assert.equal(await current(),source);
    console.log(expression,frames.map(f=>f.phase).join(' -> '));
  }
  // Hold only delivery to the real host. No TeX frame can accidentally
  // hide a lost target while the next expression is entered.
  await page.evaluate(()=>{
    const invoke=window.__folioInvoke,draw=CanvasRenderingContext2D.prototype.drawImage;
    const pending=new Promise(resolve=>{window.releaseMath=()=>{
      window.__folioInvoke=invoke;
      CanvasRenderingContext2D.prototype.drawImage=draw;
      resolve();
    };});
    window.__folioInvoke=async(cmd,args)=>{
      if(cmd==='native_tex_update')await pending;
      return invoke(cmd,args);
    };
    window.mathDamage=[];
    CanvasRenderingContext2D.prototype.drawImage=function(...args){
      if(this.canvas.native?.bitmap===args[0])window.mathDamage.push(args[4]/this.canvas.height);
      return draw.apply(this,args);
    };
  });
  let edited=source;
  for(const [i,expression] of ['=y','x','=u','c+d'].entries()){
    await click(expression);
    await press('End');
    await page.keyboard.type('+abc');
    await press('Control+Shift+j');
    edited=edited.replace(expression,expression+'+abc');
    assert.equal(await current(),edited);
    assert.deepEqual(await page.evaluate(()=>[folio.layout.phase,folio.layout.alignmentRows?.length,
      folio.layout.objects.length]),['draft',i+1,count]);
  }
  const damage=await page.evaluate(()=>{window.releaseMath();return window.mathDamage;});
  assert.ok(damage.length&&Math.max(...damage)<1,JSON.stringify(damage));
  await ready();
  assert.equal(await current(),edited);
  console.log('Repeated edits, maximum dirty height:',Math.max(...damage));
  for(let i=0;i<4;i++)await press('Control+z');
  await ready();
  assert.equal(await current(),source);
}finally{await close();}
