const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {resolve}=require('node:path');
const {chromium}=require(require.resolve('playwright',{paths:[process.cwd()]}));
const {openXeReference}=require(resolve('tests/xe-reference-page.cjs'));

const LONG='Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega.';

function listBody(){
  const items=[];
  for(let index=1;index<=22;index++){
    const extra=index===2||index===5
      ? `\n\nContinuation paragraph ${index} repeats ${LONG} so the item owns more than one paragraph.`
      : '';
    const nested=index===3
      ? `\n  \\begin{enumerate}[label=\\roman*.,leftmargin=*]
  \\item Nested roman first.
  \\item Nested roman second.
  \\end{enumerate}`
      : '';

    items.push(`\\item Item ${index} text ${LONG}${extra}${nested}`);
  }
  return [
    'Long prose before the list. '+LONG+' '+LONG,
    '',
    '\\begin{enumerate}[label=\\textbf{(\\alph*)},start=2,leftmargin=*,widest=b,rightmargin=1em,listparindent=1.5em]',
    ...items,
    '\\end{enumerate}',
    '',
    'Text between the lists.',
    '',
    '\\begin{description}',
    '\\item[VeryLongLabelTextHere] Description body follows a wide term that is wider than the default label box and must overflow to the left.',
    '\\item[AB] Short description body.',
    '\\end{description}',
    '',
    '\\begin{enumerate}[leftmargin=2em,labelwidth=1em,align=left]',
    '\\item[(LongLabel)] A left-aligned over-wide label pushes the first line of the body to the right.',
    '\\item[Short] Final short item.',
    '\\end{enumerate}',
  ].join('\n');
}

async function main(){
  const reference=JSON.parse(await fs.readFile('tests/fixtures/paragraph-layout/xelatex-reference.json','utf8')).cases[1];
  const body=listBody();
  const source=reference.source
    .replace('\\begin{document}','\\usepackage{enumitem}\n\\begin{document}')
    .replace('\\end{document}', '\n'+body+'\n\\end{document}');
  const port=39786;
  const server=spawn(process.execPath,['scripts/serve.mjs','apps/web',String(port)],{stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    await once(server.stdout,'data');
    browser=await chromium.launch();
    const page=await browser.newPage({viewport:{width:1600,height:1100},deviceScaleFactor:1});
    await openXeReference(page,'http://127.0.0.1:'+port);
    await page.locator('input[type=file]').setInputFiles({name:'list-and-indent.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.locator('.ProseMirror ol ol').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>Number(document.querySelector('.document-page')?.dataset.pageCount||0)>=2);
    const para=page.locator('.ProseMirror > p[data-tex-paragraph]').first();
    await para.waitFor();
    const vals=await para.evaluate(node=>{
      const root=node.closest('.ProseMirror'),paper=root.closest('.document-page');
      const p=node.getBoundingClientRect();
      const first=document.createRange(),text=node.firstChild;
      first.setStart(text,0);first.setEnd(text,1);
      const r=first.getBoundingClientRect();
      const textLeft=element=>{
        const range=document.createRange();
        const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
        let text;
        while((text=walker.nextNode())){
          if(text.parentElement?.closest('.tex-item-label,.tex-description-term'))continue;
          if(!text.data.trim())continue;
          range.setStart(text,0);range.setEnd(text,1);
          const rect=range.getBoundingClientRect();
          return {x:rect.left-paper.getBoundingClientRect().left,y:rect.top-paper.getBoundingClientRect().top};
        }
        return null;
      };
      const lists=[...root.querySelectorAll(':scope > ol, :scope > ul, :scope > dl, :scope li > ol, :scope li > ul, :scope li > dl, :scope dd > ol, :scope dd > ul, :scope dd > dl')].map(list=>{
        const style=getComputedStyle(list),box=list.getBoundingClientRect();
        const items=[...list.querySelectorAll(':scope > li, :scope > dd')].map(item=>{
          const itemStyle=getComputedStyle(item),firstParagraph=item.querySelector(':scope > p');
          const label=item.querySelector('.tex-item-label,.tex-description-term');
          const labelRect=label?.getBoundingClientRect();
          const firstText=firstParagraph?textLeft(firstParagraph):null;
          return {
            text:item.textContent.slice(0,32),
            x:(item.getBoundingClientRect().left-box.left),
            width:item.getBoundingClientRect().width,
            labelLeft:labelRect?labelRect.left-box.left:null,
            labelRight:labelRect?labelRect.right-box.left:null,
            firstTextX:firstText?firstText.x-(box.left-paper.getBoundingClientRect().left):null,
            firstIndent:parseFloat(itemStyle.getPropertyValue('--list-first-indent'))||0,
            marginBlockStart:parseFloat(itemStyle.marginBlockStart)||0,
            paragraphGap:firstParagraph?.nextElementSibling?.matches('p')
              ? parseFloat(getComputedStyle(firstParagraph.nextElementSibling).marginBlockStart)||0 : null,
            paragraphIndent:firstParagraph?.nextElementSibling?.matches('p')
              ? parseFloat(getComputedStyle(firstParagraph.nextElementSibling).textIndent)||0 : null,
          };
        });
        const length=name=>parseFloat(style.getPropertyValue('--list-'+name))||0;
        return {
          tag:list.tagName,text:list.textContent.slice(0,28),
          leftmargin:length('leftmargin'),labelwidth:length('labelwidth'),labelsep:length('labelsep'),
          itemindent:length('itemindent'),rightmargin:length('rightmargin'),listparindent:length('listparindent'),
          topsep:length('topsep'),partopsep:length('partopsep'),itemsep:length('itemsep'),parsep:length('parsep'),
          marginBlockStart:parseFloat(style.marginBlockStart)||0,
          marginBlockEnd:parseFloat(style.marginBlockEnd)||0,
          items,
        };
      });
      return {childCount:lists[0]?.items.length??0,textIndent:getComputedStyle(node).textIndent,
        firstAdvance:r.left-p.left,
        pageCount:Number(paper.dataset.pageCount||1),
        listBreaks:root.querySelectorAll(':scope ol .pagination-line-break, :scope ul .pagination-line-break, :scope dl .pagination-line-break').length,
        lists};
    });
    console.log('XE_INDENT_LIST '+JSON.stringify(vals));
    const indent=15*96/72.27;
    assert.ok(Math.abs(vals.firstAdvance-indent)<1,'First character follows 15pt paragraph indentation');
    assert.ok(vals.pageCount>=2,'The long list crosses a page');
    assert.ok(vals.listBreaks>0,'A list line is split at a page boundary');

    const [outer,nested,description,leftAligned]=vals.lists;
    assert.ok(outer&&nested&&description&&leftAligned,'all four list cases rendered');
    assert.ok(outer.partopsep>0,'a top-level list follows a blank line and adds \\partopsep');
    assert.equal(nested.partopsep,0,'a nested list entered in horizontal mode omits \\partopsep');
    assert.ok(Math.abs(outer.marginBlockStart-(outer.topsep+outer.partopsep))<.1,'list entry glue is topsep+partopsep');
    assert.ok(Math.abs(outer.marginBlockEnd-(outer.topsep+outer.partopsep))<.1,'list exit glue is topsep+partopsep');
    assert.ok(outer.items.some(item=>item.marginBlockStart>0),'items are separated');
    assert.ok(outer.items.some(item=>item.paragraphGap!==null),'multi-paragraph items are present');
    const multi=outer.items.find(item=>item.paragraphGap!==null);
    assert.ok(Math.abs(multi.paragraphGap-outer.parsep)<.6,'continuation paragraphs are separated by parsep');
    assert.ok(Math.abs(multi.paragraphIndent-outer.listparindent)<.6,'continuation paragraphs use listparindent');
    assert.ok(outer.listparindent>0&&outer.rightmargin>0,'listparindent and rightmargin are explicit');
    assert.ok(Math.abs(outer.items[1].marginBlockStart-(outer.itemsep+outer.parsep))<.6,'item gap is itemsep+parsep');

    const wide=description.items.find(item=>item.text.startsWith('VeryLongLabelTextHere'));
    assert.ok(wide,'wide description term rendered');
    assert.ok(wide.labelRight<=wide.firstTextX+.6,'description body follows the actual label width');
    assert.ok(wide.labelLeft<wide.x-1,'an over-wide description term overflows left of the item content');
    assert.ok(Math.abs(wide.x+wide.firstIndent-(wide.labelRight+description.labelsep))<.6,
      'description first-line indent is actual label width + labelsep');

    const aligned=leftAligned.items[0];
    assert.ok(aligned.labelRight<=aligned.firstTextX+.6,'left-aligned label precedes the body');
    assert.ok(aligned.firstIndent>0,'an over-wide left-aligned label pushes the first body line right');
    assert.ok(leftAligned.items[1].firstIndent<aligned.firstIndent,'the short final item keeps its own first indent');

    if(process.argv[3]){
      const expected=JSON.parse(await fs.readFile(process.argv[3],'utf8'));
      assert.deepEqual(vals,expected,'Fixed-environment list and paragraph geometry changed');
    }
    await fs.writeFile(process.argv[2],JSON.stringify(vals,null,2)+'\n');
  }finally{await browser?.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
