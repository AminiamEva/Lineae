const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

const source=(preamble,body)=>'\\documentclass[10pt]{article}\n'+preamble+
  '\\begin{document}\n'+body+'\n\\end{document}\n';
const near=(actual,expected,tolerance)=>Math.abs(actual-expected)<=tolerance;

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1450,height:1050}});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    const load=async(text,marker)=>{
      await page.locator('input#file').setInputFiles({name:'step10.tex',mimeType:'text/plain',
        buffer:Buffer.from(text)});
      await page.waitForFunction(value=>document.querySelector('.ProseMirror')?.textContent.includes(value),marker);
      await page.evaluate(()=>document.fonts.ready);
      if(text.includes('displaymath'))await page.locator('.math-display math-field').first().waitFor();
      await page.waitForTimeout(600);
    };
    const frame=()=>page.evaluate(()=>{
      const pageElement=document.querySelector('.document-page');
      const style=getComputedStyle(pageElement);
      const headingParagraph=document.querySelector('.ProseMirror > h1 + p');
      const paragraph=document.querySelector('.ProseMirror > p');
      return {
        parskip:style.getPropertyValue('--tex-parskip').trim(),
        lineHeight:style.getPropertyValue('--tex-line-height').trim(),
        paragraphIndent:style.getPropertyValue('--tex-paragraph-indent').trim(),
        listParsep:style.getPropertyValue('--list-parsep-1').trim(),
        listTopsep:style.getPropertyValue('--list-topsep-1').trim(),
        firstIndent:headingParagraph?getComputedStyle(headingParagraph).textIndent:null,
        paragraphMargin:paragraph?getComputedStyle(paragraph).marginTop:null,
        displayMarginStart:document.querySelector('.ProseMirror > .math-display')?
          getComputedStyle(document.querySelector('.ProseMirror > .math-display')).marginBlockStart:null,
        displayMarginEnd:document.querySelector('.ProseMirror > .math-display')?
          getComputedStyle(document.querySelector('.ProseMirror > .math-display')).marginBlockEnd:null,
        indentFirst:pageElement.dataset.indentFirst,
      };
    });

    const body='\\section{Heading}\nFIRST paragraph text.\n\nSecond paragraph.\n';
    await load(source('\\usepackage[indent]{parskip}\n\\usepackage[onehalfspacing]{setspace}\n'+
      '\\usepackage{indentfirst}\n',body),'FIRST');
    const spaced=await frame();
    assert.ok(near(parseFloat(spaced.parskip),6*96/72.27,0.02),'parskip width '+spaced.parskip);
    assert.ok(near(parseFloat(spaced.lineHeight),12*1.25*72/72.27,0.02),
      'onehalf line height '+spaced.lineHeight);
    assert.ok(near(parseFloat(spaced.paragraphIndent),15*72/72.27,0.02),
      'paragraph indent '+spaced.paragraphIndent);
    const indentPx=parseFloat(spaced.paragraphIndent)*96/72;
    assert.ok(near(parseFloat(spaced.firstIndent),indentPx,0.3),
      'indentfirst applies to the heading paragraph '+spaced.firstIndent);
    assert.ok(near(parseFloat(spaced.paragraphMargin),parseFloat(spaced.parskip),0.02),
      'paragraph margin follows --tex-parskip '+spaced.paragraphMargin);
    assert.equal(spaced.indentFirst,'true');

    await load(source('\\usepackage{parskip}\n','\\section{Heading}\nFIRST paragraph text.\n'),
      'FIRST');
    const noIndent=await frame();
    assert.equal(noIndent.indentFirst,'false');
    assert.equal(parseFloat(noIndent.firstIndent),0);

    await load(source('\\usepackage[onehalfspacing]{setspace}\n',
      'Before display text.\n\n\\begin{displaymath}\nx = y + 1\n\\end{displaymath}\n\nAfter display text.\n'),
      'Before display');
    const stretched=await frame();
    await load(source('\\usepackage[onehalfspacing,nodisplayskipstretch]{setspace}\n',
      'Before display text.\n\n\\begin{displaymath}\nx = y + 1\n\\end{displaymath}\n\nAfter display text.\n'),
      'Before display');
    const reset=await frame();
    // A short display keeps 0pt above and 6pt below at 10pt. setspace scales
    // the 6pt below skip by 1.25 unless nodisplayskipstretch restores 1.0.
    const expected=(6*0.25)*96/72;
    assert.ok(near(parseFloat(stretched.displayMarginEnd)-parseFloat(reset.displayMarginEnd),
      expected,0.15),'display skip difference '+stretched.displayMarginEnd+' '+reset.displayMarginEnd);
    assert.ok(near(parseFloat(stretched.displayMarginStart),
      parseFloat(reset.displayMarginStart),0.01));
    assert.ok(parseFloat(stretched.displayMarginEnd)>parseFloat(reset.displayMarginEnd));

    await load(source('\\usepackage[indent,skip=3pt plus 1pt minus 1pt]{parskip}\n',
      '\\section{Heading}\nFirst paragraph.\n\n\\begin{itemize}\n\\item One.\n\\item Two.\n\\end{itemize}\n'),
      'First paragraph');
    const p554=await frame();
    assert.ok(near(parseFloat(p554.parskip),3*96/72.27,0.02),'P554 skip '+p554.parskip);
    assert.ok(near(parseFloat(p554.paragraphIndent),15*72/72.27,0.02),
      'P554 keeps the indent '+p554.paragraphIndent);
    assert.ok(near(parseFloat(p554.listParsep),parseFloat(p554.parskip),0.02),
      'list parsep follows parskip '+p554.listParsep);
    assert.equal(parseFloat(p554.listTopsep),0);
    console.log('PASS Block 2C step 10 browser paragraph spacing');
  }finally{
    await browser?.close();
    await new Promise(done=>server.close(done));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
