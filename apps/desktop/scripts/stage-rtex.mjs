import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

// The v0.0.9 release has no binary assets. Build its locked CLI and stage
// the matching TeX and Lua files at the path resolved by rtex doctor.
const commit='d88a3fd71bbdb10eb85e2ba9fd8f0a40c40af65a';
const digest='37f79bfee2ed56bf132c5dd086b8f767eb51cda5c77117e74d5ce98a9d91a1c4';
const patch=fileURLToPath(new URL('./rtex-core.patch',import.meta.url));
const buildKey=createHash('sha256').update(digest).update(readFileSync(patch)).digest('hex');
const destination=fileURLToPath(new URL('../src-tauri/resources/rtex',import.meta.url));
const executable=process.platform==='win32'?'rtex.exe':'rtex';
const marker=join(destination,'.source-sha256');
if(!existsSync(marker)||readFileSync(marker,'utf8')!==buildKey||
    !existsSync(join(destination,'bin',executable))||!existsSync(join(destination,'share/rtex/tex/rtex-capture.lua'))){
  const temporary=mkdtempSync(join(tmpdir(),'lineae-rtex-'));
  try{
    const archive=join(temporary,'source.tar.gz');
    const url='https://codeload.github.com/HenryXiaoYang/realtime-tex/tar.gz/'+commit;
    execFileSync(process.platform==='win32'?'curl.exe':'curl',['-fsSL','--retry','3','--max-time','120',url,'-o',archive],{stdio:'inherit'});
    if(createHash('sha256').update(readFileSync(archive)).digest('hex')!==digest)throw Error('rtex source checksum mismatch');
    execFileSync('tar',['-xzf','source.tar.gz'],{cwd:temporary,stdio:'inherit'});
    const source=join(temporary,'realtime-tex-'+commit);
    execFileSync('git',['apply','--whitespace=error',patch],{cwd:source,stdio:'inherit'});
    for(const test of ['live_document_boundaries_use_source_bytes','literal_units_are_only_for_capture','fixed_float_after_text_requires_page_context','resolves_dotted_inputs_like_latex','backrefs_reach_the_next_pass'])
      execFileSync('cargo',['test','--locked','-p','rtex-core',test],{cwd:source,stdio:'inherit'});
    const target=join(temporary,'target');
    execFileSync('cargo',['build','--locked','--profile','dist','--target-dir',target,'-p','rtex-cli'],{cwd:source,stdio:'inherit'});
    rmSync(destination,{recursive:true,force:true});
    mkdirSync(join(destination,'bin'),{recursive:true});
    cpSync(join(target,'dist',executable),join(destination,'bin',executable));
    cpSync(join(source,'tex'),join(destination,'share/rtex/tex'),{recursive:true,
      filter:path=>path!==join(source,'tex','tests')&&path!==join(source,'tex','experiments')});
    for(const name of ['LICENSE','README.md','CHANGELOG.md'])cpSync(join(source,name),join(destination,name));
    writeFileSync(marker,buildKey);
  }finally{rmSync(temporary,{recursive:true,force:true});}
}
