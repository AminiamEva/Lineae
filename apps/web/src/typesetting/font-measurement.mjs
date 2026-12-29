import {groupEnd, skipTrivia, staticCommands} from '../../latex/source-structure.mjs';
import {scientificPackageConfiguration} from '../../latex/packages.mjs';
import {xeLengthSp} from '../../latex/geometry.mjs';

const declarations = new Set(['setmainfont','setsansfont','setmonofont','setCJKmainfont','setCJKsansfont','setCJKmonofont','setmainjfont','defaultfontfeatures','fontspec']);
// Declarations that also name a family: \setCJKfamilyfont{family}[opts]{font},
// \newCJKfontfamily[opts]\cmd[opts]{font}, \newfontfamily\cmd[opts]{font}[opts].
const familyDeclarations = new Set(['setCJKfamilyfont','newCJKfontfamily','newfontfamily']);
const engines = new Map([['\\ifXeTeX','xelatex'],['\\ifLuaTeX','lualatex'],['\\ifxetex','xelatex'],['\\ifluatex','lualatex']]);

// Top-level commands in an active engine branch, before \begin{document}.
// Unknown conditionals keep both branches in the source but yield nothing.
export function engineBranch(engine) {
  return value => value === '\\iftrue' ? true : value === '\\iffalse' ? false :
    engines.has(value) ? engines.get(value) === engine : null;
}
function* activeCommands(source, engine) {
  const branchValue = engineBranch(engine);
  for (const {kind, value, end} of staticCommands(source,{environments:true,branchValue})) {
    if (value === '\\begin{document}' || value === '\\endinput') break;
    if (kind === 'command') yield {command: value.slice(1), end};
  }
}

export function argumentAt(source, pos, open) {
  pos = skipTrivia(source,pos);
  if (source[pos] !== open) return null;
  const next = groupEnd(source,pos);
  if (next < 0) return null;
  const text=source.slice(pos+1,next-1).replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,
    token => token[0]==='%'?'':token);
  return {text:text.trim(), end:next};
}

// The first argument to \setlength is either braced or one control word.
export function mathLengthAt(source,end) {
  const start=skipTrivia(source,end);
  const register=argumentAt(source,start,'{');
  const name=register?.text ?? /^\\[A-Za-z]+/.exec(source.slice(start))?.[0];
  if(!name)return null;
  const value=argumentAt(source,register?.end ?? start+name.length,'{');
  return {name,value:value?.text??''};
}

// Only literal, top-level declarations in an active engine branch. Keep the
// original fontspec name (including its file extension) and balanced options.
export function fontspecDeclarations(source, engine) {
  const result = [];
  for (const {command, end} of activeCommands(source, engine)) {
    if (!declarations.has(command) && !familyDeclarations.has(command)) continue;
    let pos = end;
    function argument(open) {
      const found = argumentAt(source, pos, open);
      if (!found) return null;
      pos = found.end;
      return found.text;
    }
    // The control sequence argument of \newfontfamily / \newCJKfontfamily.
    function controlSequence() {
      const braced = argument('{');
      if (braced !== null) return braced.startsWith('\\') ? braced.slice(1).trim() : null;
      pos = skipTrivia(source,pos);
      const match = /^\\(?:[A-Za-z]+|.)/.exec(source.slice(pos));
      if (!match) return null;
      pos += match[0].length;
      return match[0].slice(1);
    }
    if (familyDeclarations.has(command)) {
      let family, before, name, after;
      if (command === 'setCJKfamilyfont') {
        family = argument('{');
        before = argument('[');
        name = argument('{');
        after = argument('[');
      } else if (command === 'newCJKfontfamily') {
        before = argument('[');
        family = controlSequence();
        before = [before, argument('[')].filter(Boolean).join(',');
        name = argument('{');
      } else {
        family = controlSequence();
        before = argument('[');
        name = argument('{');
        after = argument('[');
      }
      if (family && name !== null) result.push({command,family,name,options:[before,after].filter(Boolean).join(',')});
      continue;
    }
    const before = argument('['), name = argument('{');
    if (name !== null) result.push({command,name,options:[before,argument('[')].filter(Boolean).join(',')});
  }
  return result;
}

// Computed styles are live. Reading their font shorthand on every word can
// force thousands of synchronous style resolutions while opening a paper.
export function fontMeasurementStyle(computed) {
  const {font, fontStyle, fontWeight, fontSize, fontFamily, letterSpacing,
    fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings,
    textRendering, lineHeight} = computed;
  return {font, fontStyle, fontWeight, fontSize, fontFamily, letterSpacing,
    fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings,
    textRendering, lineHeight};
}

const mathPackages = new Set(['unicode-math','mathspec','stix2']);

// Literal math font setup: the packages that replace the default math faces,
// their raw options (P1062 slash-delimiter/nabla) and \setmathfont /
// \setmathsfont face names. mathspec and unicode-math keep separate semantics.
export function mathFontDeclaration(source, engine) {
  const result = [];
  for (const {command, end} of activeCommands(source, engine)) {
    let pos = end;
    function argument(open) {
      const found = argumentAt(source, pos, open);
      if (!found) return null;
      pos = found.end;
      return found.text;
    }
    if (command === 'usepackage' || command === 'RequirePackage') {
      const options = argument('[') ?? '';
      const names = argument('{');
      if (names === null) continue;
      for (const name of names.split(',').map(name => name.trim())) {
        if (mathPackages.has(name)) result.push({kind:'package', name, options});
      }
      continue;
    }
    if (command === 'setmathfont' || command === 'setmathsfont') {
      // mathspec also takes a parenthesized set: \setmathsfont(Digits,Latin)[opts]{name}.
      pos = skipTrivia(source,pos);
      if (source[pos] === '(') {
        const close = source.indexOf(')', pos);
        if (close < 0) continue;
        pos = close + 1;
      }
      const before = argument('['), name = argument('{');
      if (name === null) continue;
      const after = argument('[');
      result.push({kind:'face', command, name, options:[before,after].filter(Boolean).join(',')});
    }
  }
  return result;
}

export function mathArrayRegisters(source, engine) {
  const registers = {};
  for (const {command, end} of activeCommands(source, engine)) {
    if (command !== 'setlength') continue;
    const assignment=mathLengthAt(source,end);
    if (assignment?.name !== '\\arraycolsep' && assignment?.name !== '\\jot') continue;
    const length = xeLengthSp(assignment.value);
    const name = assignment.name.slice(1);
    if (length === null) delete registers[name];
    else registers[name] = {dimension: length / 65536, unit: 'pt'};
  }
  return registers;
}

const impliedMathFace = new Map([['unicode-math','Latin Modern Math'],['stix2','STIX Two Math']]);

// The browser cannot read MATH tables (italic correction, script scale), so a
// declared math package never reuses the fixed 12pt Computer Modern widths.
// The contract only records what the source declares and which declared face
// the browser registered.
export function mathFontContract(source, engine, faces = []) {
  const declarations = mathFontDeclaration(source, engine);
  const packages = declarations.filter(declaration => declaration.kind === 'package');
  if (!packages.length) {
    if (engine !== 'xelatex' || !source.includes('mathabx')) return null;
    const {declarations: scientific} = scientificPackageConfiguration(source);
    if (!scientific.some(load => load.name === 'mathabx')) return null;
    // mathabx changes ordinary atoms such as +, so even simple formulas
    // cannot use the measured Computer Modern table with this declaration.
    return {package:'mathabx', status:'unresolved', diagnostics:[{key:'math:package', value:'mathabx',
      reason:'The package can replace standard math symbols and its font metrics are not available to the editor.'}]};
  }
  const active = packages[0];
  const diagnostics = [{key:'math:package', value:active.name,
    reason:'MATH table parameters (italic correction, script scale) are not readable in the browser; measured atoms keep browser widths and XeLaTeX still typesets the formula'}];
  if (active.options) diagnostics.push({key:'math:options', value:active.options,
    reason:'options are preserved as written; slash and nabla are not redefined in the browser'});
  for (const later of packages.slice(1)) diagnostics.push({key:'math:package-extra', value:later.name,
    reason:'only the first loaded math package selects the contract; this load stays in the source'});
  const facesDeclared = declarations.filter(declaration => declaration.kind === 'face');
  // range= declarations replace symbols, not the main math face.
  const main = facesDeclared.filter(declaration => !/(?:^|,)\s*range\s*=/i.test(declaration.options));
  const face = (main.at(-1) ?? facesDeclared.at(-1))?.name ?? impliedMathFace.get(active.name) ?? null;
  let status;
  if (face === null) status = 'unresolved';
  else {
    const family = faceFamily(face);
    const candidates = faces.filter(candidate => faceFamily(candidate?.family) === family);
    status = candidates.some(candidate => candidate.status === 'loaded') ? 'loaded'
      : candidates.length ? 'unloaded' : 'missing';
  }
  if (status === 'loaded') diagnostics.push({key:'math:face', value:face,
    reason:'the declared math face is registered; paragraph estimates use the measured editor formula'});
  else if (status === 'unloaded') diagnostics.push({key:'math:face', value:face,
    reason:'the declared math face has not finished loading; widths stay provisional'});
  else if (status === 'missing') diagnostics.push({key:'math:face', value:face,
    reason:'the declared math face is not registered in the browser; widths stay those of the editor paint stack, not Computer Modern'});
  else diagnostics.push({key:'math:face', value:active.name,
    reason:'mathspec takes math glyphs from the text font; no literal math face is declared'});
  return {package:active.name, options:active.options, face, status, diagnostics};
}

const mathItalic12={A:[.734021,0],B:[.743859,.050464],C:[.700538,.071816],D:[.81298,.027199],E:[.72482,.058623],F:[.63385,.135994],G:[.772354,0],H:[.811279,.077258],I:[.431855,.078617],J:[.541202,.092593],K:[.833038,.071816],L:[.666198,0],M:[.947273,.104457],N:[.7840805,.104457],O:[.748302,.027199],P:[.63113,.135994],Q:[.775501,0],R:[.745293,.008232],S:[.602195,.058217],T:[.5738945,.135994],U:[.665006,.104457],V:[.570828,.21759],W:[.924413,.135994],X:[.812638,.078617],Y:[.568109,.21759],Z:[.670192,.071816],a:[.513999,0],b:[.416314,0],c:[.421407,0],d:[.508792,0],e:[.453815,0],f:[.4826355,.10677],g:[.468861,.03588],h:[.563652,0],i:[.334034,0],j:[.40509,.056258],k:[.509254,.0335655],l:[.291664,.021992],m:[.856472,0],n:[.584484,0],o:[.470712,0],p:[.491431,0],q:[.434139,.03588],r:[.441257,.027199],s:[.461224,0],t:[.353584,0],u:[.557285,0],v:[.473374,.03588],w:[.699935,.02691],x:[.556419,0],y:[.477426,.03588],z:[.454857,.04456]};
const mathRoman12={A:[.734021],B:[.693397],C:[.707169],D:[.747794],E:[.666198],F:[.638999],G:[.76828],H:[.734021],I:[.353238],J:[.503005],K:[.76122],L:[.6118],M:[.897214],N:[.734021],O:[.761566],P:[.666198],Q:[.761566],R:[.720595],S:[.543976],T:[.707169],U:[.734021],V:[.734021],W:[1.006009],X:[.734021],Y:[.734021],Z:[.598373],a:[.489578],b:[.543976],c:[.435181],d:[.543976],e:[.435181],f:[.299187],g:[.489578],h:[.543976],i:[.271988],j:[.299187],k:[.516777],l:[.271988],m:[.815964],n:[.543976],o:[.489578],p:[.543976],q:[.516777],r:[.380783],s:[.386223],t:[.380783],u:[.543976],v:[.516777],w:[.707169],x:[.516777],y:[.516777],z:[.435181],'0':[.489578],'1':[.489578],'2':[.489578],'3':[.489578],'4':[.489578],'5':[.489578],'6':[.489578],'7':[.489578],'8':[.489578],'9':[.489578]};

export function xeMathLayout12(source,em,math=null) {
  // A declared math package replaces the default faces; the fixed Computer
  // Modern tables would fake a precision the source does not have.
  if (math || !(em>0) || Math.abs(em-12*96/72.27)>.05) return null;
  const scriptAt=index=>{
    const match=/^_(?:([0-9])|\{((?:[0-9]|\\text\{[^{}]+\})*)\})/.exec(source.slice(index));
    if(!match)return null;
    const body=match[1]??match[2];
    if(!body)return null;
    let width=0;
    for(let j=0;j<body.length;) {
      if(/[0-9]/.test(body[j])) {
        // The 12pt article math setup uses cmr7 advances at its 8pt script size.
        width+=.593758*2/3;j++;continue;
      }
      const text=/^\\text\{([^{}]+)\}/.exec(body.slice(j));
      if(!text)return null;
      for(const character of text[1]) {
        // Script CJK is set at this 8pt size; its 1em advance scales to 2/3em.
        if(!/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u.test(character))return null;
        width+=2/3;
      }
      j+=text[0].length;
    }
    return {width,length:match[0].length};
  };
  const atoms=[];
  for(let i=0;i<source.length;) {
    const character=source[i];
    if(/\s/.test(character)){i++;continue;}
    if(/[A-Za-z]/.test(character)) {
      const metric=mathItalic12[character];i++;
      let script=0;
      if(source[i]==='_') {
        const sub=scriptAt(i);
        if(!sub)return null;
        script=sub.width;i+=sub.length;
      }
      if(source[i]==='_'||source[i]==='^')return null;
      atoms.push({kind:'ord',width:metric[0]+script,italic:script?0:metric[1]});continue;
    }
    if(/[0-9]/.test(character)){atoms.push({kind:'ord',width:mathRoman12[character][0],italic:0});i++;continue;}
    if(character==='.'){atoms.push({kind:'punct',width:.271988,italic:0});i++;continue;}
    if(character==='/'){atoms.push({kind:'ord',width:.489578,italic:0});i++;continue;}
    if(character==='='||character==='<'||character==='>'){atoms.push({kind:'rel',width:.761566,italic:0});i++;continue;}
    if(character==='+'){atoms.push({kind:'bin',width:.761566,italic:0});i++;continue;}
    if(character==='\\') {
      if(source.startsWith('\\,',i)||source.startsWith('\\!',i)){atoms.push({kind:'space',width:source[i+1]===','?1/6:-1/6,italic:0});i+=2;continue;}
      const command=/^\\(?:mu|Omega|omega|gamma|ll|approx|mathrm|mathcal)(?![A-Za-z])/.exec(source.slice(i))?.[0];
      if(command==='\\mu'){atoms.push({kind:'ord',width:.589115,italic:.027199});i+=command.length;continue;}
      if(command==='\\Omega'){atoms.push({kind:'ord',width:.707169,italic:0});i+=command.length;continue;}
      if(command==='\\omega') {
        i+=command.length;
        let script=0;
        if(source[i]==='_') {
          const sub=scriptAt(i);
          if(!sub)return null;
          script=sub.width;i+=sub.length;
        }
        if(source[i]==='_'||source[i]==='^')return null;
        atoms.push({kind:'ord',width:.609714+script,italic:script?0:.03588});continue;
      }
      if(command==='\\gamma') {
        i+=command.length;
        let script=0;
        if(source[i]==='_') {
          const sub=scriptAt(i);
          if(!sub)return null;
          script=sub.width;i+=sub.length;
        }
        if(source[i]==='_'||source[i]==='^')return null;
        atoms.push({kind:'ord',width:.507889+script,italic:script?0:.054398});continue;
      }
      if(command==='\\ll'){atoms.push({kind:'rel',width:.777781,italic:.222222});i+=command.length;continue;}
      if(command==='\\approx'){atoms.push({kind:'rel',width:.77778,italic:0});i+=command.length;continue;}
      if(command==='\\mathcal') {
        const match=/^\\mathcal\{([A-Z]+)\}/.exec(source.slice(i));
        if(!match)return null;
        const calligraphic={P:.777781,T:.79881};
        let width=0;
        for(const letter of match[1]) {
          if(calligraphic[letter]===undefined)return null;
          width+=calligraphic[letter];
        }
        atoms.push({kind:'ord',width,italic:0});i+=match[0].length;continue;
      }
      if(command==='\\mathrm') {
        const match=/^\\mathrm\{([A-Za-z0-9]+)\}/.exec(source.slice(i));
        if(!match)return null;
        let width=0;for(const letter of match[1])width+=mathRoman12[letter][0];
        atoms.push({kind:'ord',width,italic:0});i+=match[0].length;continue;
      }
    }
    return null;
  }
  if(!atoms.length)return null;
  let width=0,stretch=0,shrink=0,previous=null;
  for(const atom of atoms) {
    if(previous&&((previous.kind==='ord'&&atom.kind==='rel')||(previous.kind==='rel'&&atom.kind==='ord')))width+=previous.italic;
    if(previous&&((previous.kind==='ord'&&atom.kind==='rel')||(previous.kind==='rel'&&atom.kind==='ord'))){width+=3.33328/12;stretch+=3.33328/12;}
    if(previous&&((previous.kind==='ord'&&atom.kind==='bin')||(previous.kind==='bin'&&atom.kind==='ord'))){width+=2.66663/12;stretch+=1.33331/12;shrink+=2.66663/12;}
    width+=atom.width;
    if(atom.kind!=='space')previous=atom;
  }
  if(atoms.at(-1).kind==='ord')width+=atoms.at(-1).italic;
  return {width:width*em,stretch:stretch*em,shrink:shrink*em};
}

export function xeMathWidth12(source,em,math=null) {
  return xeMathLayout12(source,em,math)?.width??null;
}

// Stock 12pt article's \small uses cmmi10/cmr10 at 10.95pt and cmr8 at
// 8pt for subscripts. Only accept letters with no italic correction here.
const smallMathLetters={A:.750002,G:.786249,L:.680557,Q:.790555,a:.52859,b:.429167,
  c:.432756,d:.520488,e:.465627,h:.5761595,i:.344513,m:.878014,n:.600235,
  o:.484723,p:.503126,s:.46875,t:.361113,u:.572458,x:.571528};
export function xeSmallMathUnitWidth(source,em,measureRoman) {
  if(Math.abs(em-10.95*96/72.27)>.05)return null;
  const match=/^\s*([A-Za-z])(?:_(?:[0-9]|\{[0-9]\}))?\s*\/\s*\\mathrm\{([A-Za-z]+)\}\s*$/.exec(source);
  if(!match||!Object.hasOwn(smallMathLetters,match[1]))return null;
  // One cmr8 digit and the default 0.5pt \scriptspace.
  const script=source.includes('_')?(.531258*8+.5)*96/72.27:0;
  // \mathrm uses separate math atoms, with no text-mode pair kerning.
  const unit=[...match[2]].reduce((width,letter)=>width+measureRoman(letter),0);
  return (smallMathLetters[match[1]]+.500002)*em+script+unit;
}

// Resolve the declared font contract against the faces the browser actually
// registered. A platform font with the same name is not the declared font:
// only FontFaceSet entries count. A missing shape may use its explicitly
// declared same-role face; an absent or unloaded one stays unresolved.
const shapeSlots = {
  regular: {weight: 400, style: 'normal'},
  bold: {weight: 700, style: 'normal'},
  italic: {weight: 400, style: 'italic'},
  boldItalic: {weight: 700, style: 'italic'},
};
const faceWeight = value => {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === 'bold') return 700;
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : 400;
};
const faceStyle = value => /italic|oblique/i.test(value ?? '') ? 'italic' : 'normal';
const faceFamily = value => String(value ?? '').replace(/["']/g,'').trim().toLowerCase();

export function fontResolution(fonts, faces = [], declared = []) {
  if (!fonts) return null;
  const registered = new Map();
  for (const face of faces) {
    const family = faceFamily(face?.family);
    if (!registered.has(family)) registered.set(family, []);
    registered.get(family).push(face);
  }
  const pick = (list, {weight, style}) => {
    const candidates = list.filter(face => faceStyle(face.style) === style &&
      (weight >= 600 ? faceWeight(face.weight) >= 600 : faceWeight(face.weight) < 600));
    const loaded = candidates.find(face => face.status === 'loaded');
    if (loaded) return {status: 'loaded', face: {family: loaded.family, weight: loaded.weight, style: loaded.style}};
    return candidates.length ? {status: 'unloaded', face: {family: candidates[0].family, weight: candidates[0].weight, style: candidates[0].style}} : null;
  };
  const roles = {};
  const diagnostics = [];
  const rolesOf = [['serif',fonts.serif],['sans',fonts.sans],['mono',fonts.mono],['cjk',fonts.cjk],
    ['cjkSans',fonts.cjkSans],['cjkMono',fonts.cjkMono]];
  for (const [role, family] of rolesOf) {
    if (!family) continue;
    const list = registered.get(faceFamily(family)) ?? [];
    const shapes = {};
    for (const [shape, slot] of Object.entries(shapeSlots)) {
      let resolved = pick(list, slot);
      if (!resolved && shape !== 'regular') {
        const explicit = fonts.shapes?.[role]?.[shape];
        if (explicit && faceFamily(explicit) !== faceFamily(family)) {
          const declaredList = registered.get(faceFamily(explicit)) ?? [];
          resolved = pick(declaredList, slot) ?? pick(declaredList, shapeSlots.regular);
          if (resolved?.status === 'loaded') resolved = {status: 'declared', face: resolved.face};
          else if (!resolved) diagnostics.push({key: 'shape:' + role + ':' + shape, value: explicit,
            reason: 'the declared ' + shape + ' face is not registered in the browser'});
        }
      }
      if (!resolved) {
        resolved = {status: 'missing'};
        if (list.length) diagnostics.push({key: 'shape:' + role + ':' + shape, value: family,
          reason: 'the declared family registers no loaded ' + shape + ' face'});
      } else if (resolved.status === 'unloaded') {
        diagnostics.push({key: 'shape:' + role + ':' + shape, value: family,
          reason: 'the declared face has not finished loading; widths stay provisional until loadingdone'});
      }
      shapes[shape] = resolved;
    }
    if (!list.length) diagnostics.push({key: 'font:' + role, value: family,
      reason: 'the declared family is not registered in the browser; widths fall back to the editor stack'});
    const scale = fonts.scale?.[role];
    if (scale != null && scale !== 1) diagnostics.push({key: 'scale:' + role, value: String(scale),
      reason: 'fontspec Scale is recorded but not applied to browser painting and measurement yet'});
    roles[role] = {family, source: fonts.source?.[role] ?? null, scale: scale ?? null, shapes};
  }
  const fallback = Object.entries(fonts.cjkFeatures ?? {}).find(([key]) => /^fallback$/i.test(key));
  if (fallback) diagnostics.push({key: 'cjk-fallback', value: String(fallback[1]),
    reason: 'xeCJK character fallback chains stay in the source and are not expanded in browser layout'});
  // Local families and switches are kept for fidelity; they do not repaint
  // the current paragraph.
  for (const record of declared) {
    if (record.command === 'setCJKfamilyfont' || record.command === 'newCJKfontfamily' ||
        record.command === 'newfontfamily' || record.command === 'fontspec') {
      diagnostics.push({key: record.command, value: record.family ?? record.name,
        reason: 'local font declarations stay in the source; browser layout does not expand them'});
    }
  }
  return {roles, diagnostics};
}

export function createFontMeasurement(context, fontFaces = [], document = null) {
  const widths = new Map(), canvasFonts = new Map(), faceIds = new WeakMap();
  let sequence = 0, namespace, lastPreamble, lastEngine, declared, fixedLatinFace, probeHost;
  function clear() {
    widths.clear();
    canvasFonts.clear();
  }
  function select(profile, preamble) {
    if (preamble !== lastPreamble || profile.engine !== lastEngine) {
      declared = fontspecDeclarations(preamble,profile.engine);
      const face = declared.filter(d=>d.command === 'setmainfont').at(-1)?.name;
      fixedLatinFace = /^(?:lmroman\d+-regular\.otf|Latin Modern Roman)$/i.test(face ?? '');
      lastPreamble = preamble;
      lastEngine = profile.engine;
    }
    // A FontFace can be replaced by another file with identical CSS descriptors.
    const faceList = Array.from(fontFaces);
    const faces = faceList.map(face => {
      if (!faceIds.has(face)) faceIds.set(face,++sequence);
      return [faceIds.get(face),face.status,face.family,face.style,face.weight,face.stretch,
        face.unicodeRange,face.featureSettings,face.variationSettings];
    });
    const next = JSON.stringify([profile.engine,profile.version,declared,faces]);
    if (namespace !== next) {clear(); namespace = next;}
    // Resolve the same contract the paint stack uses, so callers can tell
    // resolved widths from provisional ones.
    return fontResolution(profile.fonts, faceList, declared);
  }
  function canvasWidth(text,font) {
    let measurement = canvasFonts.get(font);
    if (!measurement) {
      context.font=font;
      const native=context.font;
      // Preserve subpixel advances on rasterizers that round at body sizes.
      const rounded=lastEngine==='xelatex'
        ? ['i','W',' ','中'].some(probe=>Number.isInteger(context.measureText(probe).width))
        : ['i','W',' '].every(probe=>Number.isInteger(context.measureText(probe).width));
      const enlarged=rounded?native.replace(/([\d.]+)px/,(_,size)=>Number(size)*64+'px'):native;
      measurement={font:enlarged,scale:enlarged===native?1:64};
      canvasFonts.set(font,measurement);
    }
    context.font=measurement.font;
    return context.measureText(text).width/measurement.scale;
  }
  function host() {
    if (!probeHost) {
      probeHost=document.createElement('div');
      probeHost.setAttribute('aria-hidden','true');
      probeHost.style.cssText='position:fixed;top:0;left:0;contain:strict;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
      document.body.append(probeHost);
    }
    return probeHost;
  }
  function collectWidths(pending) {
    const fragment=document.createDocumentFragment();
    for (const entry of pending.values()) fragment.append(entry.probe);
    const parent=host();
    parent.append(fragment);
    try {
      for (const [id,{probe,divisor,tracking}] of pending) {
        widths.set(id,probe.getBoundingClientRect().width/divisor+tracking);
      }
    } finally { parent.replaceChildren(); }
  }
  function trim() {
    const entries=widths.keys();
    while (widths.size>10000) widths.delete(entries.next().value);
  }
  function widthOf(pending,text,style,font = style.font || [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ')) {
    const {letterSpacing, fontFeatureSettings, fontKerning, fontVariantLigatures, fontVariationSettings} = style;
    const textRendering=lastEngine==='lualatex'?style.textRendering:'auto';
    const id = JSON.stringify([font,letterSpacing,fontFeatureSettings,fontKerning,fontVariantLigatures,fontVariationSettings,textRendering,text]);
    if (widths.has(id)) return widths.get(id);
    if (pending?.has(id)) return 0;
    const tracking=Math.max(0,text.length-1)*(parseFloat(letterSpacing)||0);
    // Canvas has no general OpenType feature-settings API. Let the same browser
    // shaper measure an unwrapped inline for styles with explicit overrides;
    // without overrides the calibrated Canvas path stays in charge.
    if (document && (fontKerning === 'none' ||
        [fontFeatureSettings,fontVariantLigatures,fontVariationSettings].some(value => value && value !== 'normal'))) {
      const probe=document.createElement('span');
      probe.style.cssText='display:inline-block;white-space:pre;width:max-content;padding:0;border:0;letter-spacing:0;word-spacing:0;';
      // Some Chromium rasterizers round each glyph to an integer with auto
      // rendering. Measure Lua's explicit features with fractional advances.
      const probeRendering=lastEngine==='lualatex'&&(!textRendering||textRendering==='auto')
        ?'geometricPrecision':textRendering||'auto';
      Object.assign(probe.style,{font,fontFeatureSettings,fontKerning,fontVariantLigatures,fontVariationSettings,textRendering:probeRendering});
      // LayoutUnit rounds to 1/64 CSS px. Retain subpixel OpenType advances
      // before summing many shaped fragments at the target optical size.
      // Lua also requests explicit shaping features for the bundled default
      // face. A rounded space repeated across a whole line changes its fit.
      const roman = fixedLatinFace || /^["']?Latin Modern Roman["']?(?:,|$)/i.test(style.fontFamily);
      const scale = fontVariationSettings === 'normal' && roman && parseFloat(style.fontSize)>0 ? 64 : 1;
      if (scale !== 1) probe.style.fontSize = (parseFloat(style.fontSize)*scale) + 'px';
      // The explicit breakable-word wrapper has no inter-grapheme shaping.
      // Measure a run at the same optical size so quantizing one DOM box
      // does not accumulate a whole character over hundreds of letters.
      const copies=fontKerning==='none' && fontVariantLigatures==='none' &&
        /^[\p{Script=Latin}\p{Nd}]\p{M}*$/u.test(text)?64:1;
      probe.textContent=copies===1?text:text.repeat(copies);
      const entry={probe,divisor:scale*copies,tracking};
      if (pending) {pending.set(id,entry);return 0;}
      collectWidths(new Map([[id,entry]]));
      return widths.get(id);
    }
    if (lastEngine === 'lualatex') context.fontKerning = fontKerning || 'auto';
    else if (context.fontKerning !== 'auto') context.fontKerning = 'auto';
    context.textRendering=textRendering||'auto';
    const width=canvasWidth(text,font)+tracking;
    widths.set(id,width);
    return width;
  }
  function measure(text,style,font) {
    const width=widthOf(null,text,style,font);
    trim();
    return width;
  }
  // Tokenization asks for the same fragments regardless of their widths.
  // Lay out all cache misses together before using their exact advances.
  function batch(shape) {
    const pending=new Map();
    const initial=shape((text,style,font)=>widthOf(pending,text,style,font));
    if(!pending.size){trim();return initial;}
    collectWidths(pending);
    const result=shape((text,style,font)=>widthOf(null,text,style,font));
    trim();
    return result;
  }
  return {select,clear,measure,batch,dispose(){clear();probeHost?.remove();}};
}
