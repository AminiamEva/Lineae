import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {printExamples} from './fixtures/package-print.mjs';

const run=promisify(execFile);
const select=process.argv.slice(2);
const cases=printExamples.filter(s=>!select.length||select.includes(s.name));
assert.ok(cases.length);
const jobs=[];
for(const engine of ['xelatex','lualatex']){
  const {stdout}=await run(engine,['--version']);
  for(const sample of cases)for(const project of [false,true])
    jobs.push({engine,sample,project,miktex:stdout.includes('MiKTeX')});
}
async function verify({engine,sample,project,miktex},cwd){
  const {name,combined,documentClass='article',before,setup,body,options}=sample;
  const bib=['biblatex','biblatex-chicago','europasscv-bibliography'].includes(name);
  const load='\\usepackage'+(options?'['+options+']':'')+'{'+name+'}';
  const source=['\\documentclass{'+documentClass+'}',before,load,setup,
    bib&&!setup?.includes('addbibresource')?'\\addbibresource{samples.bib}':null,
    '\\begin{document}',bib?'\\nocite{sample}':null,
    'Leadmark.','',project?'\\input{part}':body,'','Endmark.','\\end{document}','']
    .filter(s=>s!=null).join('\n');
  await writeFile(join(cwd,'main.tex'),source);
  if(project)await writeFile(join(cwd,'part.tex'),body+'\r\n');
  if(bib)await writeFile(join(cwd,'samples.bib'),
    '@book{sample,author={Doe, Jane},title={Quasar},year={2021},publisher={Acme},shorthand={JS}}');
  const execute=(cmd,args)=>run(cmd,args,{cwd,timeout:90000,maxBuffer:4000000});
  const compile=()=>execute(engine,[...(miktex?['--disable-installer']:[]),'-no-shell-escape',
    '-halt-on-error','-interaction=nonstopmode','main.tex']);
  await compile();
  if(bib)await execute('biber',['main']);
  if(name==='nomencl')await execute('makeindex',['main.nlo','-s','nomencl.ist','-o','main.nls']);
  if(name==='makeidx'||name==='imakeidx')await execute('makeindex',[name==='makeidx'?'main.idx':'terms.idx']);
  if(name==='index'){
    if(combined)await execute('makeindex',['main.pdx','-o','main.pnd']);
    else assert.match(await readFile(join(cwd,'main.pdx'),'utf8'),/Lovelace, Ada/);
  }
  await compile();
  if(bib)await compile();
  const {stdout}=await execute('pdftotext',['-layout','main.pdf','-']);
  const text=stdout.replace(/\s/g,'');
  const start=text.indexOf('Leadmark.'),end=text.indexOf('Endmark.');
  assert.ok(start>=0&&end>start,stdout);
  const output=text.slice(start,end);
  assert.ok(output.includes(sample.lead.replace(/\s/g,'')),stdout);
  if(combined)assert.ok(output.includes('After.'),stdout);
  const term={makeidx:combined?'Alpha':'sample',imakeidx:combined?'Alpha':'sample',
    index:combined?'Ada':'Lovelace',nomencl:combined?'Position':'Length',glossaries:'anexample'}[name]??'Quasar';
  if(name==='index'&&!combined)assert.ok(output.includes('AdaLovelace.'),stdout);
  else {
    const printed=output.lastIndexOf(term);
    assert.ok(printed>output.indexOf(sample.lead.replace(/\s/g,''))&&(!combined||printed<output.lastIndexOf('After.')),stdout);
    if(!combined&&['makeidx','imakeidx'].includes(name))assert.match(output,/sample\..*sample,?1/);
  }
  assert.doesNotMatch(await readFile(join(cwd,'main.log'),'utf8'),/Missing character:|There were undefined references/);
  return output;
}

async function worker(){
  while(jobs.length){
    const job=jobs.shift(),{engine,sample,project}=job;
    const id=[engine,sample.name,project?'project':'single',sample.combined?'combined':'plain'].join(' ');
    const cwd=await mkdtemp(join(tmpdir(),'lineae-print-'));
    try{console.log(id,'PASS',await verify(job,cwd));}
    catch(error){
      console.error(id,'FAIL',String(error.stdout?.slice(-560)||error.message).replace(/\s+/g,' '));
      process.exitCode=1;
    }finally{await rm(cwd,{recursive:true,force:true});}
  }
}
// On Windows concurrent first launches of the bundled Biber can collide
// while extracting its Perl modules.
if(process.platform==='win32'&&cases.some(s=>s.name.includes('bib')))await worker();
else await Promise.all([worker(),worker()]);
