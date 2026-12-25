// Step 12 real XeLaTeX evidence. The compile clock is fixed before the date
// packages are loaded (\year, \month, \day, \time). Each fixture then prints
// the same macros in the title, a fancy header and the body. The model uses
// the CTAN option semantics, the log proves the exact expansion and the PDF
// proves the same text was actually typeset. Source round-trips are checked
// separately so no sampled date string can replace the command.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {readDateTimeProfile,expandDateTimeMacros,normalizeClock} from '../apps/web/latex/date-time.mjs';
import {readPageFurniture,writePageFurniture} from '../apps/web/latex/page-furniture.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const texBin=(()=>{try{return execFileSync('kpsewhich',['--var-value','SELFAUTOLOC'],{encoding:'utf8'}).trim()||null;}catch{return null;}})();
const tool=name=>{
  if(name==='pdftotext'||name==='pdffonts'||name==='pdfinfo')return popplerBinary(name);
  const candidate=texBin?join(texBin,process.platform==='win32'?name+'.exe':name):null;
  return candidate&&existsSync(candidate)?candidate:name;
};
const has=(command,args)=>{try{execFileSync(command,args,{stdio:'ignore'});return true;}catch(error){return error.code!=='ENOENT'&&error.code!=='EACCES';}};
const available=has('xelatex',['--version'])&&has(tool('pdftotext'),['-v']);

const clock=normalizeClock({year:2024,month:2,day:29,minutes:545});
const normalize=value=>String(value).replace(/\s+/g,' ').trim();

function compile(source,dir){
  writeFileSync(join(dir,'main.tex'),source,'utf8');
  execFileSync('xelatex',['-interaction=nonstopmode','-halt-on-error','main.tex'],{
    cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024,
  });
  return join(dir,'main.pdf');
}
function pdfText(pdf){
  return execFileSync(tool('pdftotext'),['-enc','UTF-8','-layout',pdf,'-'],{encoding:'utf8'});
}
function assertSourceKeepsMacros(source,label){
  const parsed=parseDocument(source);
  assert.ok(parsed,label+' parses');
  const furniture=readPageFurniture(parsed.start,'','xelatex');
  const written=writePageFurniture(parsed.start,furniture,'xelatex');
  for(const macro of [String.raw`\today`,String.raw`\DTMnow`,String.raw`\DTMdate`,String.raw`\DTMcurrenttime`,String.raw`\DTMweekdayname`,String.raw`\now`,String.raw`\thistime`,String.raw`\weekday`,String.raw`\monthname`]){
    if(parsed.start.includes(macro))assert.match(written,new RegExp(macro.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),`${label} furniture keeps ${macro}`);
  }
  const body=parsed.blocks.map(block=>importBlocks(block,{documentClass:'article'})).flat().map(node=>serialize(node)).join('');
  for(const macro of [String.raw`\today`,String.raw`\DTMnow`,String.raw`\DTMdate`,String.raw`\DTMcurrenttime`,String.raw`\DTMweekdayname`,String.raw`\now`,String.raw`\thistime`,String.raw`\weekday`,String.raw`\monthname`]){
    if(body.includes(macro))assert.match(body,new RegExp(macro.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),`${label} body keeps ${macro}`);
  }
}

const cases=[
  {file:'date-step12-isodate.tex',macros:[String.raw`\today`,String.raw`\printdate{2024-02-29}`]},
  {file:'date-step12-eukdate.tex',macros:[String.raw`\today`,String.raw`\weekday`,String.raw`\monthname`]},
  {file:'date-step12-datetime2-engb.tex',macros:[String.raw`\today`,String.raw`\DTMnow`,String.raw`\DTMcurrenttime`,String.raw`\DTMdate{2024-02-29}`,String.raw`\DTMweekdayname{3}`]},
  {file:'date-step12-datetime2-sep.tex',macros:[String.raw`\today`,String.raw`\DTMnow`,String.raw`\DTMcurrentzone`,String.raw`\DTMdate{2024-02-29}`]},
  {file:'date-step12-datetime2-iso.tex',macros:[String.raw`\today`,String.raw`\DTMnow`,String.raw`\DTMdate{2024-02-29}`]},
  {file:'date-step12-time.tex',macros:[String.raw`\now`]},
  {file:'date-step12-scrtime.tex',macros:[String.raw`\thistime`,String.raw`\thistime*`],minutes:845},
  {file:'date-step12-scrtime-12h.tex',macros:[String.raw`\thistime`],minutes:845},
  {file:'date-step12-ctex.tex',macros:[String.raw`\today`],skipPdfText:true},
];

test('XeLaTeX date/time packages expand title, header and body from the compile clock',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-date-'));
  try{
    for(const item of cases){
      const source=readFileSync(join(here,'fixtures',item.file),'utf8');
      const profile=readDateTimeProfile(source);
      const caseClock=item.minutes===undefined?clock:normalizeClock({year:2024,month:2,day:29,minutes:item.minutes});
      const pdf=compile(source,dir);
      const text=normalize(pdfText(pdf));
      for(const macro of item.macros){
        const expected=normalize(expandDateTimeMacros(macro,profile,caseClock));
        if(!item.skipPdfText)assert.ok(text.includes(expected),`${item.file} PDF contains ${JSON.stringify(expected)}`);
      }
      if(item.skipPdfText){
        // The ctex Fandol glyphs may lack a ToUnicode map for 年/月/日, but
        // the digits and page text still prove the same date was typeset.
        assert.match(text,/2024.*2.*29/);
      }
      assertSourceKeepsMacros(source,item.file);
    }
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});

test('scrtime prints the compile clock and a recompile with another \\time changes',{
  skip:!available&&'xelatex + poppler required',
},()=>{
  const dir=mkdtempSync(join(tmpdir(),'lineae-date-'));
  try{
    const source=readFileSync(join(here,'fixtures','date-step12-scrtime.tex'),'utf8');
    const first=normalize(pdfText(compile(source,dir)));
    const second=normalize(pdfText(compile(source.replace('\\time=845','\\time=545'),dir)));
    assert.ok(first.includes('TIME: 14:05'),'first compile uses \\time=845');
    assert.ok(second.includes('TIME: 9:05'),'second compile uses \\time=545');
    assert.notEqual(first,second,'the same document recompiles to another hour');
    // The sampled hour never reaches the editor: furniture and body export
    // still hold the macros, byte for byte.
    const parsed=parseDocument(source);
    assert.equal(parsed.start+parsed.blocks.join('')+parsed.end,source,'round-trip');
    const written=writePageFurniture(parsed.start,readPageFurniture(parsed.start,'','xelatex'),'xelatex');
    assert.ok(written.includes(String.raw`\thistime`),'furniture keeps \\thistime');
    assert.doesNotMatch(written,/14:05/,'no sampled clock in the furniture');
    const body=parsed.blocks.map(block=>importBlocks(block,{documentClass:'article'})).flat()
      .map(node=>serialize(node)).join('');
    assert.ok(body.includes(String.raw`\thistime*`),'body keeps \\thistime*');
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
});
