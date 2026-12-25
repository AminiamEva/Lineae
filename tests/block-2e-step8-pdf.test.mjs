import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const have=command=>{
  try{
    if(/[\\/]/.test(command)||command.endsWith('.exe')){
      execFileSync(command,['-v'],{stdio:'ignore'});
      return true;
    }
    execFileSync(process.platform==='win32'?'where':'which',[command],{stdio:'ignore'});
    return true;
  }
  catch{return false;}
};
const haveXeLaTeX=have('xelatex');
const haveBbox=have(pdftotextBinary());
const skip=haveXeLaTeX&&haveBbox?false:'xelatex/pdftotext not available';
const run=(command,args,cwd)=>execFileSync(command,args,{
  cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:120_000,maxBuffer:32*1024*1024,
});

function bboxPages(pdf,cwd){
  run(pdftotextBinary(),['-bbox','-enc','UTF-8',pdf,pdf.replace(/\.pdf$/,'.xhtml')],cwd);
  const xhtml=readFileSync(join(cwd,pdf.replace(/\.pdf$/,'.xhtml')),'utf8');
  return [...xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(match=>{
    const pageAttrs=Object.fromEntries([...match[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)]
      .map(attribute=>[attribute[1],Number(attribute[2])]));
    const words=[];
    for(const word of match[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)){
      const attrs=Object.fromEntries([...word[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)]
        .map(attribute=>[attribute[1],attribute[2]]));
      words.push({text:word[2].replace(/&lt;/g,'<').replace(/&gt;/g,'>')
        .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&'),
      x:Number(attrs.xMin),y:Number(attrs.yMin)});
    }
    return {width:pageAttrs.width,height:pageAttrs.height,words};
  });
}
const findWord=(pages,text)=>{
  for(const [page,body] of pages.entries())
    if(body.words.some(candidate=>candidate.text===text))return page;
  return null;
};
const findWordLast=(pages,text)=>{
  for(let page=pages.length-1;page>=0;page--)
    if(pages[page].words.some(candidate=>candidate.text===text))return page;
  return null;
};
const word=(pages,text,last=false)=>{
  const order=last?[...pages.keys()].reverse():[...pages.keys()];
  for(const page of order){
    const found=pages[page].words.find(candidate=>candidate.text===text);
    if(found)return {...found,page};
  }
  return null;
};
const labelPage=(aux,key)=>{
  const match=new RegExp('\\\\newlabel\\{'+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match?Number(match[1]):null;
};
const listPage=(list,caption)=>{
  for(const line of list.split(/\r?\n/)){
    if(!line.includes('{figure}')||!line.includes(caption))continue;
    const after=line.slice(line.indexOf(caption)+caption.length);
    const match=/\{(\d+)\}/.exec(after);
    if(match)return Number(match[1]);
  }
  return null;
};
function compile(root,name,source){
  writeFileSync(join(root,`${name}.tex`),source);
  run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  const log=readFileSync(join(root,`${name}.log`),'utf8');
  assert.doesNotMatch(log,/^! /m,`${name} XeLaTeX error`);
  return {
    log,
    aux:readFileSync(join(root,`${name}.aux`),'utf8'),
    lof:(()=>{try{return readFileSync(join(root,`${name}.lof`),'utf8');}catch{return '';}})(),
    pages:bboxPages(`${name}.pdf`,root),
  };
}
function compileFailure(root,name,source,pattern){
  writeFileSync(join(root,`${name}.tex`),source);
  let failed=false;
  try{
    run('xelatex',['-interaction=nonstopmode','-halt-on-error',`${name}.tex`],root);
  }catch{failed=true;}
  const log=(()=>{try{return readFileSync(join(root,`${name}.log`),'utf8');}catch{return '';}})();
  assert.equal(failed,true,`${name} should fail to compile`);
  assert.match(log,pattern);
  return log;
}

const preamble=(packages='')=>String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
${packages}
`;

const spanningDocument=packages=>preamble(packages)+String.raw`\begin{document}
Body one starts here and continues for a while so the first column has text and the page can be built. Alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha.

\begin{figure*}[b]
\centering
\rule{0.9\textwidth}{0.18\textheight}
\caption{WIDEBOTTOM}\label{fig:widebottom}
\end{figure*}

More body text follows the spanning float in the second column. Beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta.

\clearpage
See \ref{fig:widebottom} on page \pageref{fig:widebottom}.
\end{document}
`;

test('P1013 stfloats places a bottom spanning float on the text page while the kernel defers it to a float page',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-stfloats-'));
  try{
    const stfloats=compile(root,'stfloats',spanningDocument('\\usepackage{stfloats}'));
    const stCaption=word(stfloats.pages,'WIDEBOTTOM');
    const stBody=word(stfloats.pages,'Alpha');
    assert.equal(stBody.page,stCaption.page,'stfloats keeps body text and the bottom spanning float on one page');
    assert.ok(stCaption.y>stfloats.pages[stCaption.page].height*.6,'the spanning caption sits in the lower part of the page');
    assert.equal(labelPage(stfloats.aux,'fig:widebottom'),stCaption.page+1);
    const stText=run(pdftotextBinary(),['stfloats.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(stText,new RegExp('See 1 on page '+(stCaption.page+1)));

    const kernel=compile(root,'kernel',spanningDocument(''));
    const kCaption=word(kernel.pages,'WIDEBOTTOM');
    const kBody=word(kernel.pages,'Alpha');
    assert.notEqual(kBody.page,kCaption.page,'without stfloats [b] cannot stay on the text page');
    assert.equal(labelPage(kernel.aux,'fig:widebottom'),kCaption.page+1);
    assert.equal(kCaption.page+1,stCaption.page+2,'the kernel reaches the float one page later');
    const kText=run(pdftotextBinary(),['kernel.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(kText,new RegExp('See 1 on page '+(kCaption.page+1)));
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P766 dblfloatfix is a merged alternative to stfloats and the combination is not additive',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-dblfloatfix-'));
  try{
    const fix=compile(root,'dblfix',spanningDocument('\\usepackage{dblfloatfix}'));
    const caption=word(fix.pages,'WIDEBOTTOM');
    assert.equal(labelPage(fix.aux,'fig:widebottom'),caption.page+1);
    const text=run(pdftotextBinary(),['dblfix.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,new RegExp('See 1 on page '+(caption.page+1)));

    compileFailure(root,'both',spanningDocument('\\usepackage{stfloats}\n\\usepackage{dblfloatfix}'),
      /already defined|Don't use the stfloats package/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P787 fewerfloatpages[trace] logs its decision and avoids the half-empty float page',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-fewer-'));
  const filler=Array.from({length:38},(_,index)=>`Filler line ${index+1}.`).join('\n\n');
  const source=packages=>String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
${packages}
\begin{document}
${filler}

\begin{figure}[tbp]
\centering
\rule{0.5\textwidth}{0.6\textheight}
\caption{FEWER}\label{fig:fewer}
\end{figure}

\newpage
After fewer. See \ref{fig:fewer} on page \pageref{fig:fewer}.
\end{document}
`;
  try{
    const fewer=compile(root,'fewer',source('\\usepackage[trace]{fewerfloatpages}'));
    assert.match(fewer.log,/fewerfloatpages:/);
    const caption=word(fewer.pages,'FEWER');
    const after=word(fewer.pages,'After');
    assert.equal(labelPage(fewer.aux,'fig:fewer'),caption.page+1);
    assert.equal(caption.page,after.page,'fewerfloatpages redistributes the float onto the text page');
    const text=run(pdftotextBinary(),['fewer.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,new RegExp('See 1 on page '+(caption.page+1)));

    const kernel=compile(root,'fewerkernel',source(''));
    const kernelCaption=word(kernel.pages,'FEWER');
    const kernelAfter=word(kernel.pages,'After');
    assert.notEqual(kernelCaption.page,kernelAfter.page,'the kernel keeps a separate float page');
    assert.equal(kernelAfter.page,kernelCaption.page+1);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P324/P131 placeins flushes before \\FloatBarrier and section barriers stay above the next section',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-placeins-'));
  try{
    const source=String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage[section]{placeins}
\begin{document}
\section{One}
Text before the barrier.
\begin{figure}[p]
\centering\rule{0.5\textwidth}{0.6\textheight}
\caption{BARRIER}\label{fig:barrier}
\end{figure}
\section{Two}\label{sec:two}
Text after the barrier.
\end{document}
`;
    const barriered=compile(root,'barrier',source);
    const caption=word(barriered.pages,'BARRIER');
    const heading=word(barriered.pages,'Two');
    assert.ok(caption.page<=heading.page,'the section barrier keeps the figure before section Two');
    assert.equal(labelPage(barriered.aux,'fig:barrier'),caption.page+1);

    const empty=compile(root,'barrierempty',String.raw`\documentclass{article}
\usepackage{placeins}
\begin{document}
First line.
\FloatBarrier
Second line.
\end{document}
`);
    assert.equal(word(empty.pages,'First').page,word(empty.pages,'Second').page,
      'a barrier with no held floats does not eject an empty page');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('P770 dpfloat leftfullpage/fullpage land as an even/odd facing pair',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-dpfloat-'));
  try{
    const source=String.raw`\documentclass[twoside]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{dpfloat}
\begin{document}
Intro page.
\begin{figure}[p]
\begin{leftfullpage}
\centering\rule{0.9\textwidth}{0.8\textheight}
\caption{LEFTFULL}\label{fig:leftfull}
\end{leftfullpage}
\end{figure}
\begin{figure}[p]
\begin{fullpage}
\centering\rule{0.9\textwidth}{0.8\textheight}
\caption{RIGHTFULL}\label{fig:rightfull}
\end{fullpage}
\end{figure}
After the spread. See \pageref{fig:leftfull} and \pageref{fig:rightfull}.
\end{document}
`;
    const result=compile(root,'dpfloat',source);
    const left=word(result.pages,'LEFTFULL');
    const right=word(result.pages,'RIGHTFULL');
    assert.equal((left.page+1)%2,0,'leftfullpage starts on an even page');
    assert.equal(right.page,left.page+1,'fullpage follows on the facing odd page');
    assert.equal(labelPage(result.aux,'fig:leftfull'),left.page+1);
    assert.equal(labelPage(result.aux,'fig:rightfull'),right.page+1);
    const text=run(pdftotextBinary(),['dpfloat.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,new RegExp('See '+(left.page+1)+' and '+(right.page+1)));
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('double-column top and bottom spanning queues reconverge with labels, LOF and pageref',{skip},()=>{
  const root=mkdtempSync(join(tmpdir(),'lineae-2e-step8-reconverge-'));
  try{
    const source=String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{stfloats}
\begin{document}
\listoffigures
Body before the spanning floats. Alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha.

\begin{figure*}[t]
\centering\rule{0.8\textwidth}{0.12\textheight}
\caption{TOPSPAN}\label{fig:topspan}
\end{figure*}

Between the floats. Beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta.

\begin{figure*}[b]
\centering\rule{0.8\textwidth}{0.12\textheight}
\caption{BOTSPAN}\label{fig:botspan}
\end{figure*}

After the floats. \ref{fig:topspan} on page \pageref{fig:topspan}; \ref{fig:botspan} on page \pageref{fig:botspan}.
\end{document}
`;
    const result=compile(root,'reconverge',source);
    const top=word(result.pages,'TOPSPAN');
    const bottom=word(result.pages,'BOTSPAN');
    const topLabel=labelPage(result.aux,'fig:topspan');
    const bottomLabel=labelPage(result.aux,'fig:botspan');
    assert.equal(topLabel,top.page+1);
    assert.equal(bottomLabel,bottom.page+1);
    assert.equal(listPage(result.lof,'TOPSPAN'),topLabel);
    assert.equal(listPage(result.lof,'BOTSPAN'),bottomLabel);
    const text=run(pdftotextBinary(),['reconverge.pdf','-'],root).replace(/\s+/g,' ');
    assert.match(text,new RegExp('1 on page '+topLabel+'; 2 on page '+bottomLabel));
  }finally{rmSync(root,{recursive:true,force:true});}
});
