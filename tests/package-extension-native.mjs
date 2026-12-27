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

async function checkBoxOutput(cwd,sample,output,engine){
  const text=output.replace(/\s/g,'');
  const {name,combined}=sample;
  if(name==='ifthen')assert.ok(!text.includes(combined?'Wrong':'No'),output);
  if(name==='caption'){
    // LuaTeX hyphenates Figure in the natural-width box. Check that line
    // break explicitly so an unrelated hyphen cannot satisfy this test.
    if(engine==='lualatex'&&!combined)assert.match(output,/Diagram\s+Fig-\r?\nure 1:\s+Label/);
    else assert.ok(text.includes(combined?'Figure2:Example':'Figure1:Label'),output);
  }
  if(name==='subcaption')assert.ok(text.includes(combined?'(a)First':'(a)Label'),output);
  if(name==='bookmark')assert.ok(!text.includes(combined?'Examplebookmark':'Bookmark'),output);
  if(name==='makebox')assert.ok(!text.includes(combined?'Measurethis':'Reference'),output);
  if(name==='units'&&combined)assert.ok(text.includes('6m,3m/s'),output);
  if(name==='pbox'&&combined)assert.match(output,/First\s*\r?\n\s*Second/);
  if(name==='dashrule'){
    // The only text is beside the rule. Verify a complete row of dashes
    // at two pixels per bp, including its physical extent and pitch.
    await run('pdftoppm',['-r','144','-gray','-singlefile','main.pdf','rule'],{cwd});
    const image=await readFile(join(cwd,'rule.pgm'));
    const header=/^P5\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(image.subarray(0,64).toString('ascii'));
    assert.ok(header);
    const width=Number(header[1]),height=Number(header[2]),pixels=image.subarray(header[0].length);
    const pt=144/72.27,widthPx=(combined?30:15)*144/25.4;
    const pitch=(combined?3:4)*pt,dash=2*pt;
    const extent=(Math.floor(widthPx/pitch)-1)*pitch+dash;
    let longest=0;
    for(let y=0;y<height;y++){
      let last=-10,first=0;
      for(let x=1;x<width;x++){
        const index=y*width+x;
        if(pixels[index]>=200||pixels[index-1]<200)continue;
        if(Math.abs(x-last-Math.round(pitch))>1)first=x;
        last=x;
        longest=Math.max(longest,last-first+dash);
      }
    }
    assert.ok(Math.abs(longest-extent)<=1,'Expected '+extent+' px of dashes, found '+longest);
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
const boxes=args[0]==='--views';
if(boxes)args.shift();
const formulas=args[0]==='--formulas';
if(formulas)args.shift();
const cases=formulas?(await import('./fixtures/package-formulas.mjs')).formulaExamples:boxes?(await import('./fixtures/package-views.mjs')).viewExamples:audit?(await import('./fixtures/package-challenges.mjs')).challenges:specimens;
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
      const passes=['eqparbox','totcount','zref-user','zref-savepos','titletoc','marginnote','xsim','cleveref','tocloft','xltabular','longtable','acronym','fancyref'].includes(name)?2:1;
      if(audit&&name==='xeCJK'&&engine==='lualatex'){
        await assert.rejects(run(engine,args,{cwd,timeout:60000}),
          error=>error.code===1&&error.stdout?.includes('Require-XeTeX'));
        console.log(engine,name,project?'project':'single','EXPECTED REJECTION');
        continue;
      }
      for(let i=0;i<passes;i++)await run(engine,args,{cwd,timeout:60000});
      const {stdout}=await run('pdftotext',['-layout','main.pdf','-'],{cwd});
      if(formulas||sample.symbol||sample.structure){
        const log=await readFile(join(cwd,'main.log'),'utf8');
        assert.doesNotMatch(log,/Missing character:/);
        // Some symbol fonts have no usable Unicode map. Locate the two
        // sentinel paragraphs and measure actual ink strictly between them.
        const {stdout:bbox}=await run('pdftotext',['-bbox','main.pdf','-'],{cwd});
        const lead=/<word [^>]*yMax="([\d.]+)"[^>]*>Lead<\/word>/.exec(bbox);
        const closing=/<word [^>]*yMin="([\d.]+)"[^>]*>Closing<\/word>/.exec(bbox);
        assert.ok(lead&&closing,stdout);
        await run('pdftoppm',['-r','144','-gray','-singlefile','main.pdf','page'],{cwd});
        const image=await readFile(join(cwd,'page.pgm'));
        const header=/^P5\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(image.subarray(0,64).toString('ascii'));
        assert.ok(header);
        const width=Number(header[1]);
        const ink=image.subarray(header[0].length+width*Math.ceil(2*Number(lead[1])),
          header[0].length+width*Math.floor(2*Number(closing[1]))).filter(pixel=>pixel<200);
        assert.ok(ink.length>5,'Expected printed ink between the two paragraphs');
        if(sample.marker){
          const plain=sample.body.replace(/\\[A-Za-z]+(?:\{[^{}]+\})+/,'').replace(/\s/g,'');
          assert.equal(stdout.replace(/\s/g,''),'Leadtext.'+plain+'Closingtext.1');
          if(name==='zref-savepos'){
            const aux=await readFile(join(cwd,'main.aux'),'utf8');
            const key=sample.combined?'sample:2':'here';
            assert.ok(aux.includes('\\zref@newlabel{'+key+'}'),aux);
            assert.match(aux,/\\posx\{[1-9]\d*\}\\posy\{[1-9]\d*\}/);
          }else{
            const words=[...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]+)<\/word>/g)];
            const [,left,y]=words.find(w=>w[3]===(sample.combined?'First':'Indent'));
            const leadX=words.find(w=>w[3]==='Lead')[1];
            assert.ok(Math.abs(leadX-left-15)<.3,'no paragraph indent');
            if(sample.combined){
              const next=words.find(w=>w[3]==='word'&&+w[2]>+y+5);
              assert.ok(Math.abs(next[1]-left-30)<.3,'three em continuation');
            }
          }
        }
        if(name==='etoolbox'){
          const output=sample.label??sample.from;
          assert.equal(stdout.replace(/\s/g,''),'Leadtext.'+output.replace(/\s/g,'')+'Closingtext.1');
        }
        if(name==='fancyref'){
          const visible=stdout.replace(/\s/g,'');
          assert.ok(visible.includes(sample.combined?'(Section2)and(section1).':'Seesection1.'),stdout);
        }
        if(sample.abbreviation){
          const full='applicationprogramminginterface(API)';
          const words=stdout.replace(/in-\r?\nterface/g,'interface').replace(/\s/g,'');
          if(name==='acronym'){
            const list='APIapplicationprogramminginterface';
            assert.equal(words,'Leadtext.'+list+full+(sample.combined?',API.':'.')+'Closingtext.1');
          }else assert.equal(words,'Leadtext.'+(sample.combined?full+',API.'+full+'.':full+'.')+'Closingtext.1');
        }
        if(sample.structure){
          const printed=stdout.replace(/\s/g,'');
          if(name==='xltabular')assert.ok(printed.includes(sample.combined?'NameValueFlexiblelongtable7':'Name3Value7'),stdout);
          if(name==='contract')assert.ok(printed.includes(sample.combined?'ScopeTermsofuse.':'ScopeText.'),stdout);
          if(name==='empheq')assert.equal(printed.includes('(2)'),sample.combined,stdout);
          if(name==='mathenv'||name==='autobreak')assert.match(printed,/\(1\)/);
          if(name==='amscd')assert.match(printed,sample.combined?/A.*B.*C.*D/:/A.*B/);
        }
        if(name==='xcolor'){
          await run('pdftoppm',['-r','288','-singlefile','main.pdf','frame'],{cwd});
          const rgb=await readFile(join(cwd,'frame.ppm'));
          const head=/^P6\s+\d+\s+\d+\s+255\r?\n/.exec(rgb.subarray(0,64).toString('ascii'));
          assert.ok(head);
          let red=0,gray=0;
          for(let i=head[0].length;i<rgb.length;i+=3){
            if(rgb[i]>220&&rgb[i+1]<50&&rgb[i+2]<50)red++;
            if(Math.abs(rgb[i]-128)<3&&rgb[i]===rgb[i+1]&&rgb[i]===rgb[i+2])gray++;
          }
          assert.ok(red>60&&gray>200,JSON.stringify({red,gray}));
        }
        if(name==='mathtext')assert.match(stdout.replace(/\s/g,''),sample.combined?/TextAandformulaA\+x/:/Leadtext\.AClosingtext\./);
        if(name==='xspace')assert.ok(stdout.replace(/\s+/g,' ').includes(sample.label),stdout);
        if(name==='orcidlink'&&sample.combined)assert.match(stdout,/0000-0000-0000-0001/);
      }else if(boxes&&['pifont','eurosym'].includes(name)){
        // These Type 1 fonts may lack a Unicode map. Check the encoded
        // character sequence and its actual embedded face together.
        const {stdout:fonts}=await run('pdffonts',['main.pdf'],{cwd});
        const printed=stdout.replace(/\s/g,'');
        const encoded=name==='pifont'?(sample.combined?'3and7':'3'):(sample.combined?'Price12.50eande.':'e9');
        assert.match(fonts,name==='pifont'?/Dingbats\s+Type 1C?\s+\S+\s+yes/:/TeX-feymr10\s+Type 1C?\s+\S+\s+yes/);
        assert.ok([expected,encoded].some(value=>printed.includes('Leadtext.'+value+'Closingtext.')),stdout);
      }else if(!stdout.replace(/\s/g,'').includes(expected))throw Error('PDF '+JSON.stringify(stdout));
      if(sample===frozenMinted){
        const recorder=(await readFile(join(cwd,'main.fls'),'utf8')).replaceAll('\\','/');
        for(const type of ['style','highlight'])
          assert.ok(recorder.split(/\r?\n/).some(line=>line.startsWith('INPUT ')&&line.includes('frozen/')&&line.endsWith('.'+type+'.minted')),type);
      }
      if(boxes&&name==='physics'){
        // LuaTeX can map the math delimiters to Latin letters in extracted
        // text. Compare the printed page with explicit TeX delimiters instead.
        const reference=sample.body.replace('\\norm{v}','\\left\\lVert v\\right\\rVert')
          .replace('\\braket{a}{b}','\\left\\langle a\\middle\\vert b\\right\\rangle');
        assert.notEqual(reference,sample.body);
        const raster=async()=>{
          await run('pdftoppm',['-r','144','-gray','-singlefile','main.pdf','page'],{cwd});
          return readFile(join(cwd,'page.pgm'));
        };
        const page=await raster();
        await writeFile(join(cwd,project?'chapter.tex':'main.tex'),(project?content:source).replace(sample.body,reference));
        await run(engine,args,{cwd,timeout:60000});
        assert.ok(page.equals(await raster()),'Norm or inner product differs from explicit delimiters');
      }
      if(boxes)await checkBoxOutput(cwd,sample,stdout,engine);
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
        const {stdout:geometry}=await run('pdftotext',['-bbox','main.pdf','-'],{cwd});
        const words=new Map([...geometry.matchAll(/<word xMin="([\d.]+)"[^>]*>([^<]+)<\/word>/g)]
          .map(([,x,word])=>[word,Number(x)]));
        const [left,right]={marginnote:['Note','Margin'],tabto:['Left','Right'],
          changepage:['Lead','Shift'],lineno:['41','Line']}[name];
        if(!(words.get(right)>words.get(left)+15))throw Error('Unexpected PDF positions: '+JSON.stringify([...words]));
      }
      console.log(engine,sample===frozenMinted?'minted-frozen':name,project?'project':'single',...(boxes||formulas?[sample.combined?'combined':'plain']:[]),'PASS');
    }catch(e){
      console.error(engine,name,project?'project':'single','FAIL',e.stdout?.slice(-600).replace(/\s+/g,' ')||e.message);
      process.exitCode=1;
    }finally{await rm(cwd,{recursive:true,force:true});}
  }
}
await Promise.all(Array.from({length:3},worker));
