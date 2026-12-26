import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readdir,readFile,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';
import {dirname,join} from 'node:path';
import {specimens,attachments,documentFor} from './fixtures/package-extension.mjs';

const run=promisify(execFile);
// Compile a separate, authored resource, then expose only the bytes selected
// by Lineae. No generated file can be resolved from the producer directory.
async function preparedIllustration(cwd,engine,args,name){
  const producer=join(cwd,'producer');
  await mkdir(producer);
  const body=name==='xr'?'\\setcounter{section}{16}\\section{External}\\label{target}'
    :name==='svg'?'VectorProof':'UnusedPage\\newpage SelectedPage';
  await writeFile(join(producer,'main.tex'),'\\documentclass{article}\\pagestyle{empty}\\begin{document}'+body+'\\end{document}');
  await run(engine,args,{cwd:producer,timeout:60000});
  const pdf=await readFile(join(producer,'main.pdf'));
  const overlay='svg-inkscape/figure_svg-tex.pdf';
  return name==='xr'?[['book.aux',await readFile(join(producer,'main.aux'))]]
    :name==='pdfpages'?[['pages.pdf',pdf]]
    :[['figure.svg','<svg xmlns="http://www.w3.org/2000/svg"><text>VectorProof</text></svg>'],
      [overlay,pdf],[overlay+'_tex','\\includegraphics[width=60mm]{'+overlay+'}Overlay']];
}

async function frozenInputs(directory){
  const files=await readdir(directory,{withFileTypes:true});
  const cache=files.filter(file=>file.isFile()&&/^(?:default\.style|[\dA-Fa-f]{32}\.highlight)\.minted$/.test(file.name));
  assert.ok(cache.some(file=>file.name==='default.style.minted'),'Missing default style');
  assert.ok(cache.some(file=>file.name.endsWith('.highlight.minted')),'Missing frozen highlight');
  return Promise.all(cache.map(async({name})=>['frozen/'+name,await readFile(join(directory,name))]));
}

async function prepareResources(cwd,engine,args,name,source,chapter){
  const inputs=name==='minted'?await frozenInputs(process.env.LINEAE_TEST_MINTED_CACHE)
    :await preparedIllustration(cwd,engine,args,name);
  if(chapter)inputs.push(['chapter.tex',chapter]);
  const snapshot=await nativeAttachedSnapshot(source,inputs.map(([path,data])=>[path,new File([data],path)]),{engine});
  assert.equal(snapshot.source,source);
  assert.deepEqual(snapshot.files.map(f=>f.path).sort(),inputs.map(([path])=>path).sort());
  for(const {path,bytes} of snapshot.files){
    assert.deepEqual(Buffer.from(bytes),Buffer.from(inputs.find(([file])=>file===path)[1]));
    await mkdir(dirname(join(cwd,path)),{recursive:true});
    await writeFile(join(cwd,path),Buffer.from(bytes));
  }
}

async function checkLayout(cwd,name){
  const {stdout}=await run('pdftotext',['-bbox','main.pdf','-'],{cwd});
  const words=[...stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]+)<\/word>/g)]
    .map(([,x,y,text])=>({x:Number(x),y:Number(y),text}));
  const find=text=>words.find(word=>word.text===text);
  if(name==='tasks'){
    const one=find('One'),two=find('Two');
    assert.ok(two.x>one.x+100&&Math.abs(two.y-one.y)<1,'Expected two columns in one row');
  }else if(name==='physics'){
    const numerator=find('f'),denominator=find('dx');
    const powers=words.filter(word=>word.text==='2').sort((a,b)=>a.y-b.y);
    assert.equal(powers.length,2);
    assert.ok(powers[0].y<numerator.y&&numerator.y<powers[1].y&&powers[1].y<denominator.y);
    assert.ok(find('d').x<powers[0].x&&powers[0].x<numerator.x&&denominator.x<powers[1].x);
  }else{
    const reaction=words.filter(word=>/^(?:2|H|O|\+|[−→]+)$/.test(word.text)).sort((a,b)=>a.x-b.x);
    assert.equal(reaction.map(word=>word.text).join('').replaceAll('−',''),'2H2+O2→2H2O');
    assert.equal(reaction.filter(word=>word.text==='2'&&word.y>find('H').y+1).length,3);
  }
}

const expectedFonts={
  mathpazo:/PazoMath-Italic/,helvet:/NimbusSan|Helvetica/,newtxtext:/TeXGyreTermesX/,
  newpxtext:/TeXGyrePagellaX/,newtxmath:/NewTXMI/,newpxmath:/NewPXMI/,inconsolata:/Inconsolata/,
  tgpagella:/TeXGyrePagella/,tgheros:/TeXGyreHeros/,beramono:/BeraSansMono/,
  eulervm:/EURM/,euscript:/EUSM/,
};
const args=process.argv.slice(2);
const audit=args[0]==='--challenges';
if(audit)args.shift();
const cases=audit?(await import('./fixtures/package-challenges.mjs')).challenges:specimens;
const selected=cases.filter(p=>!args.length||args.includes(p.name));
const {frozenMinted}=await import('./fixtures/package-challenges.mjs');
if(audit&&process.env.LINEAE_TEST_MINTED_CACHE&&selected.some(p=>p.name==='minted'))selected.push(frozenMinted);
if(!selected.length)throw Error('No matching package specimens');
const jobs=[];
for(const engine of ['xelatex','lualatex']){
  const {stdout}=await run(engine,['--version']);
  for(const sample of selected)for(const project of [false,true])jobs.push({engine,sample,project,miktex:stdout.includes('MiKTeX')});
}
async function worker(){
  while(jobs.length){
    const {engine,sample,project,miktex}=jobs.shift();
    const {name,expected}=sample;
    const cwd=await mkdtemp(join(tmpdir(),'lineae-extension-'));
    try{
      await mkdir(join(cwd,'part'));
      for(const [file,text] of Object.entries(attachments))await writeFile(join(cwd,file),text);
      const {source,content}=documentFor(sample,project);
      await writeFile(join(cwd,'main.tex'),source);
      const args=[...(miktex?['--disable-installer']:[]),'-no-shell-escape','-halt-on-error','-interaction=nonstopmode','main.tex'];
      if(sample===frozenMinted)args.unshift('-recorder');
      if(sample===frozenMinted||audit&&['svg','pdfpages','xr'].includes(name))
        await prepareResources(cwd,engine,args,name,source,project?content:null);
      else if(project)await writeFile(join(cwd,'chapter.tex'),content);
      const passes=['totcount','zref-user','zref-savepos','titletoc','marginnote','xsim','cleveref','tocloft','xltabular','longtable'].includes(name)?2:1;
      if(audit&&name==='xeCJK'&&engine==='lualatex'){
        await assert.rejects(run(engine,args,{cwd,timeout:60000}),
          error=>error.code===1&&error.stdout?.includes('Require-XeTeX'));
        console.log(engine,name,project?'project':'single','EXPECTED REJECTION');
        continue;
      }
      for(let i=0;i<passes;i++)await run(engine,args,{cwd,timeout:60000});
      const {stdout}=await run('pdftotext',['-layout','main.pdf','-'],{cwd});
      if(!stdout.replace(/\s/g,'').includes(expected))throw Error('PDF '+JSON.stringify(stdout));
      if(sample===frozenMinted){
        const recorder=(await readFile(join(cwd,'main.fls'),'utf8')).replaceAll('\\','/');
        for(const type of ['style','highlight'])
          assert.ok(recorder.split(/\r?\n/).some(line=>line.startsWith('INPUT ')&&line.includes('frozen/')&&line.endsWith('.'+type+'.minted')),type);
      }
      if(audit){
        if(['tasks','physics','mhchem'].includes(name))await checkLayout(cwd,name);
        const printed={svg:'Overlay',fp:'7.000000000000000000',fmtcount:'twenty-first',csquotes:'“Outer‘Inner’”',numprint:'1234kg',
          bicaption:'First',subcaption:'Large',subfig:'Plate',subfigure:'Plate'};
        if(printed[name])assert.ok(stdout.replace(/\s/g,'').includes(printed[name]),stdout);
        const excluded={pdfpages:'UnusedPage',subfig:'Short',subfigure:'Short',topcapt:'Short',preview:'Outside',ifdraft:'Explicit',xifthen:'Even',pgfkeys:'Old',etoolbox:'False'};
        if(excluded[name]&&stdout.includes(excluded[name]))throw Error('Unexpected PDF text '+excluded[name]);
        if(name==='thm-restate'&&stdout.split('Initial').length!==3)throw Error('Expected a theorem and its restatement');
      }
      if(expectedFonts[name]){
        const fonts=await run('pdffonts',['main.pdf'],{cwd});
        const font=audit&&name==='mathpazo'?/PazoMath\s/:expectedFonts[name];
        if(!font.test(fonts.stdout))throw Error('Unexpected PDF fonts: '+fonts.stdout);
      }
      if(!audit&&['marginnote','tabto','changepage','lineno'].includes(name)){
        const {stdout:boxes}=await run('pdftotext',['-bbox','main.pdf','-'],{cwd});
        const words=new Map([...boxes.matchAll(/<word xMin="([\d.]+)"[^>]*>([^<]+)<\/word>/g)]
          .map(([,x,word])=>[word,Number(x)]));
        const [left,right]={marginnote:['Note','Margin'],tabto:['Left','Right'],
          changepage:['Lead','Shift'],lineno:['41','Line']}[name];
        if(!(words.get(right)>words.get(left)+15))throw Error('Unexpected PDF positions: '+JSON.stringify([...words]));
      }
      console.log(engine,sample===frozenMinted?'minted-frozen':name,project?'project':'single','PASS');
    }catch(e){
      console.error(engine,name,project?'project':'single','FAIL',e.stdout?.slice(-600).replace(/\s+/g,' ')||e.message);
      process.exitCode=1;
    }finally{await rm(cwd,{recursive:true,force:true});}
  }
}
await Promise.all(Array.from({length:3},worker));
