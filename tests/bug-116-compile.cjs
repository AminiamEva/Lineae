const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const workspace=path.dirname(root);
const tex=process.env.LUALATEX||path.join(workspace,'environment/toolchains/TinyTeX/bin/windows/lualatex.exe');
const poppler=process.env.POPPLER_BIN||path.join(workspace,'environment/toolchains/poppler-26.09.0/Library/bin');
const input=path.resolve(process.argv[2]||'test-results/bug-116/final');
const output=path.resolve(process.argv[3]||'test-results/bug-116/compile');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const env={...process.env,TEXINPUTS:path.join(workspace,'tmp/s05-deps').replaceAll('\\','/')+';'+(process.env.TEXINPUTS||'')};
function auxNumber(aux,key){
  const marker='\\newlabel{'+key+'}';
  const at=aux.indexOf(marker);if(at<0)return null;
  const start=at+marker.length+1;
  if(aux[start]!=='{')return null;
  let depth=1,end=start+1;
  for(;end<aux.length&&depth;end++){
    if(aux[end]==='{')depth++;else if(aux[end]==='}')depth--;
  }
  let value=aux.slice(start+1,end-1);
  // amsmath writes an explicit \tag{A} as the equivalent grouped value {A}.
  while(/^\{[^{}]*\}$/.test(value))value=value.slice(1,-1);
  return value;
}
function run(exe,args,cwd){return new Promise(resolve=>{
  const start=Date.now(),p=spawn(exe,args,{cwd,env,windowsHide:true});let log='';
  p.stdout.on('data',c=>log+=c);p.stderr.on('data',c=>log+=c);
  p.on('error',e=>resolve({exit:-1,log:String(e),ms:Date.now()-start}));
  p.on('close',exit=>resolve({exit,log,ms:Date.now()-start}));
});}
async function compile(name,file){
  const dir=path.join(output,name);fs.mkdirSync(dir,{recursive:true});
  // Every job gets a new directory: no prior PDF/AUX can masquerade as output.
  assert.ok(!fs.existsSync(path.join(dir,'main.pdf')),'compile output directory must be fresh');
  const bytes=fs.readFileSync(file);fs.writeFileSync(path.join(dir,'main.tex'),bytes);
  const record={name,input:path.relative(root,file),sourceSha256:sha(bytes),passes:[]};
  try{
    let previousAux=null,stable=false;
    for(let pass=1;pass<=5;pass++){
      const args=['-interaction=nonstopmode','-halt-on-error','-file-line-error','-recorder','main.tex'];
      const result=await run(tex,args,dir);fs.writeFileSync(path.join(dir,`pass-${pass}.log`),result.log);
      record.passes.push({pass,exit:result.exit,ms:result.ms,command:[tex,...args]});
      assert.equal(result.exit,0,result.log.slice(-1500));
      const aux=fs.readFileSync(path.join(dir,'main.aux'),'utf8');
      fs.writeFileSync(path.join(dir,`pass-${pass}.aux`),aux);
      if(pass>=3&&aux===previousAux){stable=true;break;}
      previousAux=aux;
    }
    assert.ok(stable,'cross references must stabilize');
    const log=fs.readFileSync(path.join(dir,'main.log'),'utf8');
    assert.doesNotMatch(log,/undefined references|Reference .* undefined|Label\(s\) may have changed|multiply defined|^!/m);
    record.aux=fs.readFileSync(path.join(dir,'main.aux'),'utf8');
    const number=bytes.includes(Buffer.from('\\tag{A}'))?'A':'1';
    record.labelValues={'eq:a':auxNumber(record.aux,'eq:a')};
    assert.equal(record.labelValues['eq:a'],number,'eq:a must resolve to '+number);
    if(bytes.includes(Buffer.from('\\label{eq:b}')))assert.equal(auxNumber(record.aux,'eq:b'),'2','second numbered row resolves to 2');
    const extract=await run(path.join(poppler,'pdftotext.exe'),['-layout','main.pdf','text.txt'],dir);assert.equal(extract.exit,0);
    record.pdfText=fs.readFileSync(path.join(dir,'text.txt'),'utf8');
    assert.ok(record.pdfText.includes('('+number+')'));assert.doesNotMatch(record.pdfText,/\?\?/);
    if(bytes.includes(Buffer.from('Reference:'))){assert.match(record.pdfText,/Reference:\s*1/);assert.match(record.pdfText,/equation\s*\(1\)/);}
    const render=await run(path.join(poppler,'pdftoppm.exe'),['-r','100','-png','-singlefile','main.pdf','page'],dir);assert.equal(render.exit,0);
    record.imageSha256=sha(fs.readFileSync(path.join(dir,'page.png')));
    record.pdfSha256=sha(fs.readFileSync(path.join(dir,'main.pdf')));
    record.sourceUnchanged=sha(fs.readFileSync(path.join(dir,'main.tex')))===record.sourceSha256;
    assert.ok(record.sourceUnchanged);
    record.pass=true;
  }catch(e){record.pass=false;record.error=e.stack;}
  fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(record,null,2));
  console.log(name,record.pass?'PASS':'FAIL',record.error?.split('\n')[0]||'');
  return record;
}
async function main(){
  fs.mkdirSync(output,{recursive:true});
  const jobs=[['original',path.join(__dirname,'fixtures/bug-116-original.tex')]];
  for(const item of fs.readdirSync(input,{withFileTypes:true}).filter(d=>d.isDirectory())){
    const saved=path.join(input,item.name,'saved.tex'),reopened=path.join(input,item.name,'reopened.tex');
    if(fs.existsSync(saved)&&fs.existsSync(reopened))assert.deepEqual(fs.readFileSync(reopened),fs.readFileSync(saved),'reopened bytes '+item.name);
    for(const name of ['saved','first-save']){
      const file=path.join(input,item.name,name+'.tex');if(fs.existsSync(file))jobs.push([item.name+'-'+name,file]);
    }
  }
  const records=[];let next=0;
  async function worker(){while(next<jobs.length){const [name,file]=jobs[next++];records.push(await compile(name,file));}}
  await Promise.all([worker(),worker(),worker()]);
  const baseline=records.find(r=>r.name==='original');
  for(const record of records){
    if(record.sourceSha256===baseline.sourceSha256){record.matchesOriginalPixels=record.imageSha256===baseline.imageSha256;if(!record.matchesOriginalPixels)record.pass=false;}
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(records,null,2));
  console.log(`${records.filter(r=>r.pass).length}/${records.length} compiled and checked`);
  if(records.some(r=>!r.pass))process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
