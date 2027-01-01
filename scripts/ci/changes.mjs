import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {loadVerifiedMainCandidates,verifiedMainBase} from './verified-main.mjs';

const pagesSearch=path=>path.startsWith('app/search/')||[
  '.github/workflows/pages.yml','scripts/ci/pages-search.py','scripts/ci/pages-search.test.py',
].includes(path);

// Validation is independent of producing installers. A pull request can run
// every browser and native check without packaging the same tree twice.
const desktopInput=path=>path.startsWith('apps/desktop/')||
  /^(?:apps\/web\/)?package(?:-lock)?\.json$/.test(path)||
  /^scripts\/install-(?:mathlive|mp-tikz-wasm|pdfjs)\.mjs$/.test(path)||
  /^\.github\/workflows\/(?:desktop(?:-ci|-preview|-release)?|macos-build|macos-release|linux-release)\.yml$/.test(path);

export function classify(paths,{full=false,main=false}={}){
  const desktop=full||Boolean(main&&paths?.some(desktopInput));
  const result={web:false,homepage:false,donate:false,windows:false,native:false,desktop,pages:false,full:false,categories:[],reason:''};
  const all=(reason,{promo=true}={})=>Object.assign(result,{web:true,homepage:result.homepage||promo,donate:result.donate||promo,windows:true,native:true,pages:true,full:true,reason});
  const categories=new Set();
  const hasPagesSearchChanges=paths?.some(pagesSearch);
  if(full||!paths?.length)all(full?'explicit complete validation':'empty or ambiguous diff');
  for(const path of paths??[]){
    if(path.startsWith('app/docs/')){
      categories.add('website-documentation');result.homepage=true;result.pages=true;continue;
    }
    if(/^(README(?:\.[\w-]+)?\.md|LICENSE|CLA(?:\.[\w-]+)?\.md|CONTRIBUTING(?:\.[\w-]+)?\.md)$/.test(path)||/^docs\/.+\.(md|txt|png|jpe?g|webp|svg|pdf)$/.test(path)){
      categories.add('documentation');continue;
    }
    if(path.startsWith('app/donate/')||path==='app/src/donate.css'||path==='scripts/ci/donate-browser.mjs'){
      categories.add('donate');result.donate=true;result.pages||=path.startsWith('app/');continue;
    }
    if(path==='app/index.html'||path==='scripts/ci/homepage-browser.mjs'){
      categories.add('homepage');result.homepage=true;result.pages||=path.startsWith('app/');continue;
    }
    // Validate this Pages-specific routing change with Pages. Standalone edits to the classifier stay conservative.
    if(pagesSearch(path)||(path==='scripts/ci/changes.mjs'&&hasPagesSearchChanges)){
      categories.add('pages-search');result.pages=true;continue;
    }
    if(path.startsWith('app/')||path==='scripts/ci/stage-homepage.sh'){
      categories.add('shared-promo');result.homepage=true;result.donate=true;result.pages=true;continue;
    }
    if(['.github/workflows/promo-ci.yml','scripts/ci/promo-browser.mjs'].includes(path)){
      categories.add('promo-validation');result.homepage=true;result.donate=true;continue;
    }
    if(path.startsWith('.github/')||path.startsWith('scripts/ci/')){categories.add('ci');all('CI or policy configuration');continue;}
    if(/(^|\/)(package(-lock)?\.json|Cargo\.(toml|lock))$/.test(path)){categories.add('dependencies');all('shared dependency or toolchain');continue;}
    // Browser and unit test programs are not inputs to the marketing sites.
    // Fixtures can feed the published command catalogue. Keep those broad.
    if(/^tests\/[^/]+\.(?:cjs|mjs)$/.test(path)){categories.add('tests');all('editor tests',{promo:false});continue;}
    if(path.startsWith('tests/')){categories.add('tests');all('test or fixture change');continue;}
    if(path.startsWith('apps/desktop/')){categories.add('rust-tauri-release');all('desktop bridge and shared release validation',{promo:false});continue;}
    if(path.startsWith('apps/web/')){
      categories.add(/rtex/.test(path)?'rtex':/lua/.test(path)?'lualatex':/native|hybrid/.test(path)?'hybrid':/xe(cjk|latex|-)/.test(path)?'xelatex':'shared-editor');
      // Profiles, projection and layout are imported across both engines and hosts.
      // Until dependency isolation is proven, all editor paths select the full graph.
      result.homepage ||= path==='apps/web/assets/brand/theme.css'||path.startsWith('apps/web/latex/'); // The homepage suite also visits /docs/.
      all('shared editor, engine or rendering dependency',{promo:path==='apps/web/assets/brand/lineae-logo.png'});continue;
    }
    if(path.startsWith('scripts/')){categories.add('build');all('shared build/resource script');continue;}
    categories.add('unknown');all('unrecognized path: '+path);
  }
  result.categories=[...categories].sort();return result;
}

export function selectFromEvent(event,name,git,ref,loadCandidates=()=>[]){
  const main=name==='push'&&ref==='refs/heads/main';
  if(name!=='pull_request'&&name!=='push')return classify([],{full:true,main});
  if(ref?.startsWith('refs/tags/'))return classify([],{full:true,main});
  try{
    const base=name==='pull_request'?event.pull_request.base.sha:event.before;
    const head=name==='pull_request'?event.pull_request.head.sha:event.after;
    if(!/^[0-9a-f]{40}$/.test(base??'')||!/[1-9a-f]/.test(base)||!/^[0-9a-f]{40}$/.test(head??''))throw Error('missing event SHAs or new branch');
    git(['cat-file','-e',base+'^{commit}']);git(['cat-file','-e',head+'^{commit}']);
    let from=base,unverified=false;
    if(name==='pull_request')from=git(['merge-base',base,head]).trim();
    if(main){
      try{from=verifiedMainBase(head,loadCandidates(),git);}
      catch{from=null;}
      // A missing run history still calls for every test. Use the push
      // itself to decide whether desktop packaging inputs changed.
      if(!from){unverified=true;from=base;}
    }
    // --no-renames reports both old/deleted and new paths. NUL preserves odd filenames.
    const paths=git(['diff','--no-renames','--name-only','-z',from,head,'--']).split('\0').filter(Boolean);
    if(unverified)return {...classify([]),desktop:paths.some(desktopInput),comparisonBase:from,
      reason:'no verified main ancestor; full validation with packaging based on push'};
    return {...classify(paths,{main}),comparisonBase:from};
  }catch(error){return {...classify([],{main}),reason:'diff unavailable; full validation: '+error.message};}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  const git=args=>execFileSync('git',args,{encoding:'utf8',timeout:30000});
  const result=selectFromEvent(event,process.env.GITHUB_EVENT_NAME,git,process.env.GITHUB_REF,
    ()=>loadVerifiedMainCandidates(process.env.GITHUB_REPOSITORY));
  for(const [key,value] of Object.entries(result))if(process.env.GITHUB_OUTPUT&&typeof value==='boolean')appendFileSync(process.env.GITHUB_OUTPUT,`${key}=${value}\n`);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Selected validation\n```json\n'+JSON.stringify(result,null,2)+'\n```\n');
  console.log(JSON.stringify(result,null,2));
}
