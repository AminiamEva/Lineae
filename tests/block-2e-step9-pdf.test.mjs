import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const have=command=>{
  try{execFileSync(process.platform==='win32'?'where':'which',[command],{stdio:'ignore'});return true;}
  catch{return false;}
};
const havePyMuPDF=()=>{
  try{execFileSync('python',['-c','import pymupdf'],{stdio:'ignore'});return true;}
  catch{return false;}
};
const skip=!have('xelatex')?'xelatex not available':!havePyMuPDF()?'PyMuPDF not available':false;
const run=(command,args,cwd)=>execFileSync(command,args,{
  cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:120_000,maxBuffer:32*1024*1024,
});

const probe=String.raw`
import json, os, sys
import pymupdf
root=sys.argv[1]; name=sys.argv[2]
doc=pymupdf.open(os.path.join(root,name+'.pdf'))
pages=[]
for page in doc:
    words=[]
    for word in page.get_text('words'):
        words.append({'text':word[4],'x0':word[0],'y0':word[1],'x1':word[2],'y1':word[3]})
    lines=[]
    for block in page.get_text('dict')['blocks']:
        if block.get('type')!=0: continue
        for line in block.get('lines',[]):
            text=''.join(span.get('text','') for span in line.get('spans',[]))
            if not text.strip(): continue
            origin=line['spans'][0].get('origin',[0,0])
            lines.append({'text':text,'bbox':line['bbox'],'baseline':origin[1]})
    images=[]
    for image in page.get_images(full=True):
        xref=image[0]
        for rect in page.get_image_rects(xref):
            images.append({'x0':rect.x0,'y0':rect.y0,'x1':rect.x1,'y1':rect.y1})
    pages.append({'width':page.rect.width,'height':page.rect.height,'words':words,'lines':lines,'images':images})
doc.close()
print(json.dumps({'pages':pages},ensure_ascii=False))
`;

function compile(root,name,source){
  writeFileSync(join(root,`${name}.tex`),source);
  run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  const log=readFileSync(join(root,`${name}.log`),'utf8');
  assert.doesNotMatch(log,/^! /m,`${name} XeLaTeX error`);
  writeFileSync(join(root,'probe.py'),probe);
  const result=JSON.parse(run('python',['probe.py',root,name],root));
  return {
    log,
    aux:readFileSync(join(root,`${name}.aux`),'utf8'),
    pages:result.pages,
  };
}
const labelPage=(aux,key)=>{
  const match=new RegExp('\\\\newlabel\\{'+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match?Number(match[1]):null;
};
const findWord=(pages,text)=>{
  for(const [page,body] of pages.entries())
    if(body.words.some(candidate=>candidate.text.replace(/[{}]/g,'')===text))return {page,...body.words.find(candidate=>candidate.text.replace(/[{}]/g,'')===text)};
  return null;
};
const textLines=(page,prefix)=>page.lines.filter(line=>line.text.includes(prefix));
const cmToPt=cm=>cm*72.27/2.54;
const PT_TO_PX=96/72.27;

const common=(packages,body)=>String.raw`\documentclass[12pt]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
${packages}
\begin{document}
${body}
\end{document}
`;
const paragraph='Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega. '.repeat(24);

test('P077 wrapfig wrap lines, image edges, baselines and page references match XeLaTeX',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step9-wrapfig-'));
  try{
    copyFileSync(join('tests','dual-engine','plot.png'),join(root,'unit.png'));
    const source=common('\\usepackage{wrapfig}',String.raw`\begin{wrapfigure}[8]{r}[0pt]{3cm}
\includegraphics[width=3cm,height=3cm]{unit.png}
\caption{RIGHTWRAP}\label{fig:rightwrap}
\end{wrapfigure}
${paragraph}

\newpage
After the wrap. See \ref{fig:rightwrap} on page \pageref{fig:rightwrap}.
`);
    const result=compile(root,'wrapfig',source);
    const wrapPage=result.pages[0];
    const image=wrapPage.images.find(rect=>Math.abs(rect.x1-rect.x0-cmToPt(3))<1);
    assert.ok(image,'the 3cm wrapped image is present');
    assert.ok(Math.abs((image.x1-image.x0)-cmToPt(3))<1,'image width is 3cm');
    assert.ok(Math.abs((image.y1-image.y0)-cmToPt(3))<1,'image height is 3cm');
    const firstIndex=wrapPage.lines.findIndex(line=>line.text.includes('Alpha'));
    assert.ok(firstIndex>=0,'the wrapped paragraph is typeset');
    const paragraphLines=wrapPage.lines.slice(firstIndex);
    // A wrapped line may be emitted as two text boxes with the same baseline.
    const unique=[...new Map(paragraphLines.map(line=>[Math.round(line.baseline*100),line])).values()];
    const lines=unique.slice(0,8);
    assert.ok(lines.length>=8,'the wrapped paragraph exposes eight explicit lines');
    const columnsep=10*72/72.27;
    for(const line of lines){
      assert.ok(line.bbox[2]<=image.x0-columnsep+1,
        `wrapped line right edge ${line.bbox[2]} stays left of image ${image.x0} minus columnsep`);
    }
    const after=paragraphLines.find(line=>line.bbox[2]>image.x0);
    assert.ok(after,'a later line returns to the full measure');
    for(let index=1;index<lines.length;index++){
      const delta=lines[index].baseline-lines[index-1].baseline;
      assert.ok(Math.abs(delta-14.5*72/72.27)<0.5,`relative baseline ${delta} stays on the grid`);
    }
    assert.equal(labelPage(result.aux,'fig:rightwrap'),1);
    const afterWord=findWord(result.pages,'After');
    assert.equal(afterWord.page,1);
    const text=run(pdftotextBinary(),['wrapfig.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,/See 1 on page 1/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P077 a wrap on a later page keeps its line band and page reference',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step9-wrappage-'));
  try{
    copyFileSync(join('tests','dual-engine','plot.png'),join(root,'unit.png'));
    const source=common('\\usepackage{wrapfig}',String.raw`First page text.

\newpage
\begin{wrapfigure}[6]{l}[0pt]{3cm}
\includegraphics[width=3cm,height=3cm]{unit.png}
\caption{LATERWRAP}\label{fig:laterwrap}
\end{wrapfigure}
${paragraph}

\newpage
See \ref{fig:laterwrap} on page \pageref{fig:laterwrap}.
`);
    const result=compile(root,'wrappage',source);
    assert.equal(labelPage(result.aux,'fig:laterwrap'),2);
    const page=result.pages[1];
    const image=page.images.find(rect=>Math.abs(rect.x1-rect.x0-cmToPt(3))<1);
    assert.ok(image,'the second-page wrap image is present');
    const firstIndex=page.lines.findIndex(line=>line.text.includes('Alpha'));
    assert.ok(firstIndex>=0);
    const unique=[...new Map(page.lines.slice(firstIndex).map(line=>[Math.round(line.baseline*100),line])).values()];
    const columnsep=10*72/72.27;
    for(const line of unique.slice(0,6))
      assert.ok(line.bbox[0]>=image.x1+columnsep-1,'the second-page band keeps the left indentation');
    const text=run(pdftotextBinary(),['wrappage.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,/See 1 on page 2/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('E819 wrapfloat uses the declared figure float and the same paragraph band',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step9-wrapfloat-'));
  try{
    copyFileSync(join('tests','dual-engine','plot.png'),join(root,'unit.png'));
    const source=common('\\usepackage{wrapfig}',String.raw`\begin{wrapfloat}{figure}[6]{l}[0pt]{3cm}
\includegraphics[width=3cm,height=3cm]{unit.png}
\caption{LEFTFLOAT}\label{fig:leftfloat}
\end{wrapfloat}
${paragraph}
`);
    const result=compile(root,'wrapfloat',source);
    const page=result.pages[0];
    const image=page.images.find(rect=>Math.abs(rect.x1-rect.x0-cmToPt(3))<1);
    assert.ok(image,'the wrapfloat image is present');
    const firstIndex=page.lines.findIndex(line=>line.text.includes('Alpha'));
    assert.ok(firstIndex>=0);
    const unique=[...new Map(page.lines.slice(firstIndex).map(line=>[Math.round(line.baseline*100),line])).values()];
    const lines=unique.slice(0,6);
    assert.ok(lines.length>=6);
    const columnsep=10*72/72.27;
    for(const line of lines)
      assert.ok(line.bbox[0]>=image.x1+columnsep-1,`left wrap line starts after the image: ${line.bbox[0]} vs ${image.x1+columnsep}`);
    assert.equal(labelPage(result.aux,'fig:leftfloat'),1);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P791 floatflt floatingfigure places the band on the requested side and keeps body page numbers',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step9-floatflt-'));
  try{
    copyFileSync(join('tests','dual-engine','plot.png'),join(root,'unit.png'));
    const source=common('\\usepackage[vflt]{floatflt}',String.raw`\begin{floatingfigure}[r]{3cm}
\includegraphics[width=3cm,height=3cm]{unit.png}
\caption{RIGHTFLT}\label{fig:rightflt}
\end{floatingfigure}
${paragraph}

More text. See \ref{fig:rightflt} on page \pageref{fig:rightflt}.
`);
    const result=compile(root,'floatflt',source);
    const page=result.pages[0];
    const image=page.images.find(rect=>Math.abs(rect.x1-rect.x0-cmToPt(3))<1);
    assert.ok(image,'the floatingfigure image is present');
    const firstIndex=page.lines.findIndex(line=>line.text.includes('Alpha'));
    assert.ok(firstIndex>=0);
    const alpha=page.lines.slice(firstIndex);
    assert.ok(alpha.length>2,'the body text exists beside the floating figure');
    assert.ok(alpha.some(line=>line.bbox[2]<=image.x0-10+1),'at least one line is shortened by the figure plus gutter');
    assert.ok(alpha.some(line=>line.bbox[2]>image.x0),'a later line returns to the full measure');
    assert.equal(labelPage(result.aux,'fig:rightflt'),1);
    const text=run(pdftotextBinary(),['floatflt.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,/See 1 on page 1/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P759 cutwin remains a compilable Raw construct with no invented float',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step9-cutwin-'));
  try{
    copyFileSync(join('tests','dual-engine','plot.png'),join(root,'unit.png'));
    const source=String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{cutwin}
\begin{document}
\begin{cutout}{0}{1cm}{1cm}{3}
\includegraphics[width=2cm,height=2cm]{unit.png}
\end{cutout}
${paragraph}
\end{document}
`;
    const result=compile(root,'cutwin',source);
    assert.ok(result.pages.length>=1);
    assert.ok(result.pages[0].words.some(word=>word.text==='Alpha'),'the cutout paragraph text is typeset');
  }finally{rmSync(root,{recursive:true,force:true});}
});
