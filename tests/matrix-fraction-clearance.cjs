const assert=require('node:assert/strict');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');

// Measure painted ink, including pseudo-element rules: element rectangles alone
// miss the 1px rule floor that crowded small matrix numerators and radicals.
async function inkClearance(page,field){
  const boxes=await field.evaluate(field=>{
    const base=field.getBoundingClientRect();
    const rect=selector=>{
      const box=field.shadowRoot.querySelector(selector).getBoundingClientRect();
      return {x:box.x-base.x,width:box.width};
    };
    const numerator=[...field.shadowRoot.querySelectorAll('.ML__cmr')].at(-1).getBoundingClientRect();
    return {width:base.width,fraction:rect('.ML__frac-line'),radical:rect('.ML__sqrt-line'),
      numerator:{x:numerator.x-base.x,width:numerator.width}};
  });
  const png=(await field.screenshot()).toString('base64');
  return page.evaluate(async({png,boxes})=>{
    const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext('2d');context.drawImage(image,0,0);
    const {data}=context.getImageData(0,0,canvas.width,canvas.height),scale=canvas.width/boxes.width;
    const ink=(box,y)=>{
      let dark=0,total=0;
      for(let x=Math.ceil((box.x+.3)*scale);x<Math.floor((box.x+box.width-.3)*scale);x++){
        total++;const offset=4*(y*canvas.width+x);
        if(data[offset]<160&&data[offset+1]<160&&data[offset+2]<160)dark++;
      }
      return dark/(total||1);
    };
    const bar=Array.from({length:canvas.height},(_,y)=>y).filter(y=>ink(boxes.fraction,y)>.9);
    const first=bar[0],last=bar.at(-1);let numerator=-1,radical=-1;
    for(let y=0;y<first;y++)if(ink(boxes.numerator,y)>0)numerator=y;
    for(let y=last+1;y<canvas.height;y++)if(ink(boxes.radical,y)>.9){radical=y;break;}
    return {numerator:(first-numerator-1)/scale,radical:(radical-last-1)/scale,
      found:bar.length>0&&numerator>=0&&radical>=0};
  },{png,boxes});
}

async function testMatrixFractionClearance(page){
  const formulas=['\\displaystyle\\begin{matrix}\\frac{1}{\\sqrt{32}}\\end{matrix}',
    '\\displaystyle\\begin{matrix}\\frac{3}{\\sqrt6}\\end{matrix}'];
  const source='\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n'+
    formulas.map(value=>'$'+value+'$').join('\n\n')+'\n\\end{document}\n';
  await page.locator('input#file').setInputFiles({name:'matrix-clearance.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  const fields=page.locator('.ProseMirror math-field');
  await fields.nth(1).waitFor();
  for(const engine of ['lualatex','xelatex']){
    await chooseEngine(page,engine);
    await page.waitForFunction(engine=>document.querySelector('.document-page')?.dataset.engine===engine,engine);
    await page.evaluate(()=>document.fonts.ready);
    for(let index=0;index<2;index++){
      const field=fields.nth(index),before=await field.evaluate(field=>field.value);
      // Magnify the normal 14px formula so subpixel clearance is measurable on
      // both standard and Retina displays without changing its math style.
      await field.evaluate(field=>{field.style.fontSize='14px';field.style.zoom='3';field.flushPendingLayout?.();});
      const gap=await inkClearance(page,field);
      assert.ok(gap.found&&gap.numerator>1.7&&gap.radical>2.5,
        engine+' matrix '+index+' keeps visible ink clear of the fraction rule: '+JSON.stringify(gap));
      assert.equal(await field.evaluate(field=>field.value),before,'Painting does not change formula source');
    }
  }
  console.log('PASS: matrix numerator and radical ink remain clear of fraction rules in Lua and Xe profiles');
}
module.exports={testMatrixFractionClearance};
