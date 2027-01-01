import {parseDocument} from '../../latex/document.mjs';
import {fontspecDeclarations,mathFontDeclaration} from '../typesetting/font-measurement.mjs';
import {packageConfiguration,readOptionList} from '../../latex/packages.mjs';
import {maskOpaqueSource,staticCommands} from '../../latex/source-structure.mjs';
import {dependencyCommands} from './dependency-commands.mjs';
import {group,trivia} from '../../latex/tblr.mjs';
import {bareInputPath,parseGraphicsPathArgument,primaryReferenceName,referenceFilePath,referenceFilePaths} from './reference-paths.mjs';

const imports=new Set(['import','inputfrom','includefrom','subimport','subinputfrom','subincludefrom']);
const databaseInputs=new Set(['DTLloaddb','DTLloadrawdb']);
const literalInputs=new Set(['verbatimtabinput','listinginput','DTLread',...databaseInputs,'inputminted','lstinputlisting','VerbatimInput','BVerbatimInput','LVerbatimInput','tcbinputlisting']);
const resourceCommands=new Set(['includegraphics','addbibresource','bibliography','input','include',
  'includepdf','includepdfmerge','includesvg','includeinkscape','externaldocument',
  ...literalInputs,...imports,'pgfplotstableread','pgfplotstabletypeset','addplot','addplot3']);
export function* projectResourceReferences(authored,assets,importRoot='') {
  const source=maskOpaqueSource(authored);
  for(const token of dependencyCommands(source)){
    if(token.kind!=='command')continue;
    const command=token.value.slice(1);
    if(!resourceCommands.has(command))continue;
    let at=trivia(source,token.end+(source[token.end]==='*'?1:0));
    const plot=command==='addplot'||command==='addplot3';
    if(plot&&source[at]==='+')at=trivia(source,at+1);
    let options='';
    if(source[at]==='['){
      const argument=group(source,at,'[',']');
      if(!argument)continue;
      options=argument.value;
      at=trivia(source,argument.end);
    }
    if(plot){
      const table=/^table(?![A-Za-z])/.exec(source.slice(at));
      if(!table)continue;
      at=trivia(source,at+table[0].length);
      if(source[at]==='['){
        const options=group(source,at,'[',']');
        if(!options)continue;
        at=trivia(source,options.end);
      }
    }
    const bare=command==='input' && bareInputPath(source,at);
    const first=bare ? {value:bare,end:at+bare.length} : group(source,at);
    const reference={command,options,from:token.index,...(token.fromDefinition&&{fromDefinition:true})};
    if(command==='includepdfmerge' && first){
      for(const {semantic} of readOptionList(first.value)){
        const name=unbrace(semantic);
        if(!name || /[{}\\#%\r\n]/.test(name) || name.split(',').every(isPdfPageRange))continue;
        yield {...reference,path:/\.[^/]+$/.test(name)?name:name+'.pdf'};
      }
      continue;
    }
    if(command==='tcbinputlisting' && first){
      const listing=readOptionList(first.value).findLast(option=>option.key==='listing file')?.value;
      const name=listing==null?'':unbrace(listing);
      if(name && !/[{}\\#%\r\n]/.test(name))yield {...reference,path:name};
      continue;
    }
    if(imports.has(command)&&first){
      const file=group(source,trivia(source,first.end));
      if(!file||!file.value.trim()||/[\\{}#%\r\n]/.test(first.value+file.value))continue;
      const parent=command.startsWith('sub')?importRoot:'';
      const dir=first.value.trim().replace(/\/+$/,'');
      if(first.value.trim().startsWith('/')||file.value.trim().startsWith('/'))continue;
      // Canonicalise before tracking visits. A cycle through subimport{./}
      // must not produce a different search directory on every visit.
      const root=referenceFilePath(null,parent+(dir?dir+'/':'')+'file')?.slice(0,-4);
      if(root===undefined)continue;
      const kind=command.endsWith('includefrom')?'include':'input';
      const candidates=referenceFilePaths(null,root+file.value.trim(),kind);
      const path=candidates.find(candidate=>assets?.has(candidate))??candidates[0];
      if(path)yield {...reference,path,importRoot:root};
      continue;
    }
    const second=command==='inputminted'||command==='listinginput'||databaseInputs.has(command);
    const value=second&&first?group(source,trivia(source,first.end)):first;
    if((second||command==='DTLread')&&value?.value.includes('#'))continue;
    if(!value||/[{}\\%\r\n]/.test(value.value))continue;
    if((plot||command==='pgfplotstableread'||command==='pgfplotstabletypeset')&&!/\.[A-Za-z0-9]+$/.test(value.value.trim()))continue;
    const names=command==='bibliography'?value.value.split(','):[value.value];
    for(const raw of names){
      let path=raw.trim();
      if(!path)continue;
      if(command==='bibliography')path=primaryReferenceName(path,command);
      if(command==='externaldocument')path+='.aux';
      if(command==='input'||command==='include'){
        if(importRoot){
          const nested=referenceFilePaths(null,importRoot+path,command).find(candidate=>assets?.has(candidate));
          if(nested){yield {...reference,path:nested,importRoot};continue;}
        }
        const resolved=assets&&referenceFilePaths(null,path,command).find(candidate=>assets.has(candidate));
        path=resolved??primaryReferenceName(path,command);
      }else if(!/\.[^/]+$/.test(path)){
        if(command==='includepdf')path+='.pdf';
        if(command==='includesvg')path+='.svg';
      }
      yield {...reference,path};
    }
  }
}

export function projectDependencies(authored) {
  return [...projectResourceReferences(authored)].filter(reference=>!reference.fromDefinition).map(reference=>reference.path);
}


const unbrace=value=>value.replace(/^\{([^{}]*)\}$/,'$1').trim();
const directoryOf=path=>path.slice(0,path.lastIndexOf('/')+1);
const defaultSvgDirectory='svg-inkscape';

// Text passed to a verbatim reader is data, even if the filename ends in .tex.
export function readsProjectReferences({command,auxiliaryRoot},path) {
  return auxiliaryRoot!==undefined || (!literalInputs.has(command) && /\.(?:tex|sty|cls|(?:pdf|eps|ps)_tex)$/i.test(path));
}

function loadOptions(configuration,item) {
  const forwarded=configuration.passedOptions.filter(load=>load.name===item.name && load.scope==='document' &&
    !load.opaque && load.from<item.from).flatMap(load=>load.options);
  return [...forwarded,...item.effectiveOptions];
}

function cacheDirectory(value, fallback) {
  if(value===undefined)return fallback;
  if(value===null)return null;
  const literal=unbrace(value);
  return literal==='.'||literal==='./' ? '' : referenceFilePath(null,literal);
}

function* frozenMintedPaths(configuration,assets,mainFile) {
  for(const pkg of configuration.packages){
    if(pkg.opaque || !['minted','minted2'].includes(pkg.name))continue;
    const options=loadOptions(configuration,pkg);
    const frozen=options.findLast(option=>option.key==='frozencache');
    if(!frozen || (frozen.value!==null && unbrace(frozen.value)!=='true'))continue;
    const configured=options.findLast(option=>option.key==='cachedir');
    const dirs=configured ? [cacheDirectory(configured.value)] : ['_minted','_minted-'+mainFile.slice(0,-4)];
    for(const dir of dirs){
      if(dir===null || dir===undefined)continue;
      const prefix=dir?dir+'/':'';
      for(const path of assets.keys()){
        if(path.startsWith(prefix) && /^[a-zA-Z0-9_.-]+\.(?:(?:highlight|style|index)\.minted|pygtex|pygstyle)$/.test(path.slice(prefix.length)))
          yield path;
      }
    }
  }
}

function* svgSettings(source) {
  const masked=maskOpaqueSource(source);
  const document=parseDocument(masked);
  const chunks=document ? [
    [0,masked.slice(0,document.start.length)],
    [document.start.length,masked.slice(document.start.length,masked.length-document.end.length)],
  ] : [[0,masked]];
  for(const [offset,chunk] of chunks){
    for(const token of staticCommands(chunk)){
      const command=token.value.slice(1);
      if(!['svgpath','graphicspath','svgsetup','setsvg'].includes(command))continue;
      const argument=group(chunk,trivia(chunk,token.end));
      if(argument)yield {command,from:offset+token.index,value:argument.value};
    }
  }
}

function svgOutputDirectory(value,svgFile) {
  if(value===undefined)return defaultSvgDirectory;
  if(value===null)return null;
  const literal=unbrace(value);
  const location=directoryOf(svgFile);
  if(['svgdir','svgpath'].includes(literal))return location.replace(/\/$/,'');
  if(['svgsubdir','svgsubpath'].includes(literal))return location+defaultSvgDirectory;
  if(['jobdir','jobpath','basedir','basepath'].includes(literal))return '';
  if(['jobsubdir','jobsubpath','basesubdir','basesubpath'].includes(literal))return defaultSvgDirectory;
  return cacheDirectory(literal);
}

function* svgResources(reference,assets,{svgPaths,graphicsPaths,options}) {
  const literal=referenceFilePath(null,reference.path);
  if(!literal){yield reference;return;}
  const candidates=[literal];
  if(!literal.includes('/')){
    for(const entry of [...svgPaths,...graphicsPaths]){
      const path=referenceFilePath(null,entry.replace(/\/?$/,'/')+literal);
      if(path)candidates.push(path);
    }
  }
  const path=candidates.find(candidate=>assets.has(candidate))??literal;
  yield {...reference,path};
  const local=readOptionList(reference.options);
  const effective=[...options,...local];
  const format=effective.findLast(option=>option.key==='inkscapeformat');
  if(format && (format.value===null || unbrace(format.value)!=='pdf'))return;
  const directory=svgOutputDirectory(effective.findLast(option=>option.key==='inkscapepath')?.value,path);
  if(directory===null)return;
  const name=path.split('/').at(-1).replace(/\.svg$/i,'');
  const prefix=(directory?directory+'/':'')+name+'_svg-';
  for(const extension of ['raw.pdf','tex.pdf','tex.pdf_tex']){
    const prepared=prefix+extension;
    if(assets.has(prepared))yield {path:prepared,fromDefinition:reference.fromDefinition};
  }
}

function isPdfPageRange(value) {
  return /^(?:(?:\d+|last)?\s*-\s*(?:\d+|last)?|\d+|last)?$/.test(value.trim());
}

function applySvgSetting(state,{command,value}) {
  if(command==='svgpath')state.svgPaths=parseGraphicsPathArgument(value).entries??[];
  else if(command==='graphicspath')state.graphicsPaths=parseGraphicsPathArgument(value).entries??[];
  else state.options.push(...readOptionList(value));
}

const fontFileSuffix=/\.(?:otf|ttf|ttc|otc)$/i;
const fontFaceOptions=['UprightFont','BoldFont','ItalicFont','BoldItalicFont','SlantedFont','BoldSlantedFont','SmallCapsFont'];

function* attachedFontPaths(source,assets,engine) {
  if(!/\\(?:[a-z]*font(?:family|features|spec)?)\b/i.test(source))return;
  for(const selectedEngine of engine?[engine]:['xelatex','lualatex']){
    let defaults=[];
    const declarations=fontspecDeclarations(source,selectedEngine);
    const math=mathFontDeclaration(source,selectedEngine).filter(record=>record.kind==='face');
    for(const declaration of [...declarations,...math]){
      if(declaration.command==='defaultfontfeatures'){
        if(!declaration.options)defaults=readOptionList(declaration.name);
        continue;
      }
      const options=new Map([...defaults,...readOptionList(declaration.options)].map(({key,value})=>[key,value]));
      const option=options.get('Path');
      const directory=option==null||unbrace(option)==='' ? '' : cacheDirectory(option);
      if(directory===null)continue;
      const extension=unbrace(options.get('Extension')??'');
      const face=declaration.name;
      const variants=fontFaceOptions.map(key=>options.get(key)).filter(Boolean);
      const primary=options.get('UprightFont')??face;
      for(const value of new Set([primary,...variants])){
        let name=unbrace(value).replaceAll('*',()=>face);
        if(name.startsWith('/'))continue;
        if(!fontFileSuffix.test(name))name+=extension;
        if(!fontFileSuffix.test(name))continue;
        const path=referenceFilePath(null,(directory?directory+'/':'')+name);
        if(path && assets.has(path))yield path;
      }
    }
  }
}

export function* documentResourceReferences(source,assets,{mainFile='main.tex',preamble='',engine,auxiliaryRoot,importRoot}={}) {
  if(auxiliaryRoot!==undefined){
    // xr resolves every explicit include against the first external .aux's
    // directory, even when a nested .aux lives in another subdirectory.
    for(const match of source.matchAll(/^[ \t]*\\@input[ \t]*\{([^{}\r\n]+\.aux)\}/gmi)){
      const path=referenceFilePath(auxiliaryRoot,match[1]);
      if(path)yield {path,auxiliaryRoot};
    }
    return;
  }
  const references=[...projectResourceReferences(source,assets,importRoot)];
  const hasSvg=references.some(reference=>reference.command==='includesvg');
  const hasMinted=/\bminted2?\b/.test(source);
  const configuration=hasSvg||hasMinted ? packageConfiguration(preamble||source,{includeLoadInputs:true}) : null;
  const svg=hasSvg ? configuration.packages.find(item=>item.name==='svg'&&!item.opaque) : null;
  const settings=hasSvg ? svgSettings(source) : null;
  const svgState={options:svg?loadOptions(configuration,svg):[],svgPaths:[],graphicsPaths:[]};
  const packagePath=svgState.options.findLast(option=>option.key==='svgpath')?.value;
  if(packagePath)svgState.svgPaths=[unbrace(packagePath)];
  if(hasSvg && preamble)for(const setting of svgSettings(preamble))applySvgSetting(svgState,setting);
  let change=settings?.next();
  for(const reference of references){
    const {command,path}=reference;
    if(command==='includesvg'){
      while(change?.value && change.value.from<reference.from){
        applySvgSetting(svgState,change.value);
        change=settings.next();
      }
      yield* svgResources(reference,assets,svgState);
    }else if(command==='externaldocument'){
      const literal=referenceFilePath(null,path);
      yield literal ? {...reference,path:literal,auxiliaryRoot:literal} : reference;
    }else{
      yield reference;
      if(command==='includeinkscape' && /\.(?:pdf|eps|ps)_tex$/i.test(path)){
        const companion=referenceFilePath(null,path.slice(0,-4));
        if(companion && assets.has(companion))yield {path:companion,fromDefinition:reference.fromDefinition};
      }
    }
  }
  if(hasMinted)for(const path of frozenMintedPaths(configuration,assets,mainFile))yield {path};
  for(const path of attachedFontPaths(source,assets,engine))yield {path};
}
