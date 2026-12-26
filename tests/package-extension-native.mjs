import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {specimens,attachments,documentFor} from './fixtures/package-extension.mjs';

const run=promisify(execFile);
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
      if(project)await writeFile(join(cwd,'chapter.tex'),content);
      await writeFile(join(cwd,'main.tex'),source);
      const args=[...(miktex?['--disable-installer']:[]),'-no-shell-escape','-halt-on-error','-interaction=nonstopmode','main.tex'];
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
      if(audit){
        const excluded={preview:'Outside',ifdraft:'Explicit',xifthen:'Even',pgfkeys:'Old',etoolbox:'False'};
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
      console.log(engine,name,project?'project':'single','PASS');
    }catch(e){
      console.error(engine,name,project?'project':'single','FAIL',e.stdout?.slice(-600).replace(/\s+/g,' ')||e.message);
      process.exitCode=1;
    }finally{await rm(cwd,{recursive:true,force:true});}
  }
}
await Promise.all(Array.from({length:3},worker));
