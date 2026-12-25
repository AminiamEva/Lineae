// Step 13 real XeLaTeX evidence. The three title-page kinds are compiled in
// English, Chinese and mixed spellings. The PDF proves the title page is an
// unnumbered own page, the following body starts on the reset page 1, and the
// title/body coordinates are stable rather than the three environments being
// collapsed into one layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const texBin=(()=>{try{return execFileSync('kpsewhich',['--var-value','SELFAUTOLOC'],{encoding:'utf8'}).trim()||null;}catch{return null;}})();
const tool=name=>{
  if(name==='pdftotext'||name==='pdffonts'||name==='pdfinfo')return popplerBinary(name);
  const candidate=texBin?join(texBin,process.platform==='win32'?name+'.exe':name):null;
  return candidate&&existsSync(candidate)?candidate:name;
};
const has=(command,args)=>{try{execFileSync(command,args,{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};
const available=has('xelatex',['--version'])&&has(tool('pdftotext'),['-v'])&&has(tool('pdfinfo'),['-v']);

function compile(source,dir){
  writeFileSync(join(dir,'main.tex'),source,'utf8');
  execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error','main.tex'],{
    cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,
  });
  return join(dir,'main.pdf');
}
function pageCount(pdf){
  const info=execFileSync(tool('pdfinfo'),[pdf],{encoding:'utf8'});
  return Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]??0);
}
function pageWords(pdf,page){
  const text=execFileSync(tool('pdftotext'),['-enc','UTF-8','-f',String(page+1),'-l',String(page+1),'-bbox',pdf,'-'],{encoding:'utf8'});
  return [...text.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(match=>({xMin:Number(match[1]),yMin:Number(match[2]),xMax:Number(match[3]),yMax:Number(match[4]),text:match[5]}));
}
const wordAt=(words,text)=>words.find(word=>word.text===text)??words.find(word=>word.text.includes(text));

const cases=[
  {file:'title-step13-standard-en.tex',kind:'standard',language:'en',title:'English',author:'Ada'},
  {file:'title-step13-standard-zh.tex',kind:'standard',language:'zh',title:'中文标题',author:'张三'},
  {file:'title-step13-standard-mixed.tex',kind:'standard',language:'mixed',title:'中文',author:'Li'},
  {file:'title-step13-class-en.tex',kind:'class',language:'en',title:'English',author:'Ada'},
  {file:'title-step13-class-zh.tex',kind:'class',language:'zh',title:'中文标题',author:'张三'},
  {file:'title-step13-class-mixed.tex',kind:'class',language:'mixed',title:'中文',author:'Li'},
  {file:'title-step13-titling-en.tex',kind:'titling',language:'en',title:'English',author:'Ada'},
  {file:'title-step13-titling-zh.tex',kind:'titling',language:'zh',title:'中文标题',author:'张三'},
  {file:'title-step13-titling-mixed.tex',kind:'titling',language:'mixed',title:'中文',author:'Li'},
];

test('XeLaTeX title pages: own empty page, reset page 1, stable title/body coordinates',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-title-'));
  try{
    for(const item of cases){
      const source=readFileSync(join(here,'fixtures',item.file),'utf8');
      const pdf=compile(source,dir);
      assert.equal(pageCount(pdf),2,`${item.file} has two pages`);
      const first=pageWords(pdf,0),second=pageWords(pdf,1);
      assert.ok(first.length>0,`${item.file} title page has ink`);
      assert.ok(second.length>0,`${item.file} body page has ink`);

      // The title owns page 1; the body marker appears only on page 2.
      const titleWord=wordAt(first,item.title);
      assert.ok(titleWord,`${item.file} title word ${item.title}`);
      const authorWord=wordAt(first,item.author);
      assert.ok(authorWord,`${item.file} author word ${item.author}`);
      assert.ok(authorWord.yMin>titleWord.yMin,`${item.file} author follows the title`);
      assert.ok(!wordAt(first,'BODYSTART'),`${item.file} title page has no body`);
      const bodyWord=wordAt(second,'BODYSTART');
      assert.ok(bodyWord,`${item.file} body starts on the following page`);
      assert.ok(bodyWord.yMin<180,`${item.file} body first line is at the top (${bodyWord.yMin})`);

      // Page 1 is \thispagestyle{empty}; page 2 is the reset page 1.
      assert.ok(!first.some(word=>word.text==='1'),`${item.file} title page is unnumbered`);
      const pageNumber=wordAt(second,'1');
      assert.ok(pageNumber,`${item.file} body page displays page 1`);
      if(item.language==='en'){
        // article's plain page style puts the number in the centred footer.
        assert.ok(pageNumber.yMin>650,`${item.file} plain footer number (${pageNumber.yMin})`);
        const numberMid=(pageNumber.xMin+pageNumber.xMax)/2;
        assert.ok(numberMid>290&&numberMid<315,`${item.file} plain footer is centred (${numberMid})`);
      }else{
        // ctexart starts in headings: the running page number is top-right.
        assert.ok(pageNumber.yMin<130,`${item.file} headings number (${pageNumber.yMin})`);
        assert.ok(pageNumber.xMin>430,`${item.file} headings number is right (${pageNumber.xMin})`);
      }

      // titlepage, the class titlepage option and titlingpage keep distinct
      // vertical origins; the same kind is stable across all three spellings.
      const titleMid=(titleWord.xMin+titleWord.xMax)/2;
      assert.ok(titleMid>200&&titleMid<400,`${item.file} title is centred (${titleMid})`);
      if(item.kind==='standard'){
        assert.ok(titleWord.yMin<160,`${item.file} standard title y (${titleWord.yMin})`);
      }else if(item.kind==='class'){
        assert.ok(titleWord.yMin>300&&titleWord.yMin<370,`${item.file} class title y (${titleWord.yMin})`);
      }else{
        assert.ok(titleWord.yMin>160&&titleWord.yMin<220,`${item.file} titling title y (${titleWord.yMin})`);
      }
    }
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});
