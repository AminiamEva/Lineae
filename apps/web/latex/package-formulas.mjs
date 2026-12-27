import {verifiedXeAlphabet} from './xe-alphabet-fonts.mjs';
import {sourceStructure,staticCommands} from './source-structure.mjs';
import {commandArguments} from './command-signature.mjs';

// A definition is installed on the MathLive field only after every use of
// that command in this formula has been checked. Never replace the authored
// name in the document, including when two packages share a command.
const macros={
  amsmath:{
    intertext:'\\text{#1}\\quad',substack:'\\begin{smallmatrix}#1\\end{smallmatrix}',
    sideset:'{}#1{#3#2}',genfrac:'\\left[{#1\\atop #2}\\right]',
  },
  mathtools:{
    prescript:'{}^{#1}_{#2}#3',cramped:'{#1}',Aboxed:'\\boxed{#1}',
    overbracket:'\\class{lineae-overbracket}{#1}',underbracket:'\\class{lineae-underbracket}{#1}',
    shortintertext:'\\text{#1}\\quad',smashoperator:'\\mathclap{#1}',
  },
  braket:{
    bra:'\\langle #1\\vert',ket:'\\vert #1\\rangle',braket:'\\langle #1\\rangle',
    Bra:'\\left\\langle #1\\right\\vert',Ket:'\\left\\vert #1\\right\\rangle',
    Braket:'\\left\\langle #1\\right\\rangle',set:'\\{\\,#1\\,\\}',Set:'\\left\\{\\,#1\\,\\right\\}',
  },
  amsbsy:{pmb:'\\class{lineae-pmb}{#1}'},
  bm:{hm:'\\boldsymbol{#1}',heavysymbol:'\\boldsymbol{#1}'},
  eucal:{EuScript:'\\mathscr{#1}',CMcal:'\\mathcal{#1}'},
  euscript:{EuScript:'\\mathscr{#1}',CMcal:'\\mathcal{#1}'},
  eufrak:{EuFrak:'\\mathfrak{#1}'},
  bbm:{mathbbm:'\\mathbb{#1}'},
  gensymb:{degree:'{}^{\\circ}',celsius:'{}^{\\circ}\\mathrm{C}',ohm:'\\Omega',micro:'\\text{µ}',perthousand:'\\text{‰}'},
  wasysym:{male:'\\text{♂}',female:'\\text{♀}'},
  cmll:{parr:'\\mathbin{\\text{⅋}}'},
  mathdots:{iddots:'\\mathord{\\text{⋰}}'},
  skull:{skull:'\\text{☠}'},
  steinmetz:{phase:'\\class{lineae-phase}{#1}'},
  accents:{accentset:'\\overset{#1}{#2}',underaccent:'\\underset{#1}{#2}',undertilde:'\\underset{\\sim}{#1}'},
  scalerel:{
    scaleobj:'\\class{lineae-scaleobj}{#2}',hstretch:'\\class{lineae-hstretch}{#2}',vstretch:'\\class{lineae-vstretch}{#2}',
    scaleto:'\\class{lineae-scaleto}{#1}',stretchto:'\\class{lineae-stretchto}{#1}',
    scalerel:'{#1}{#2}',stretchrel:'{#1}{#2}',scaleleftright:'\\left#1 #2\\right#3',
    stretchleftright:'\\left#1 #2\\right#3',ThisStyle:'{#1}',SavedStyle:'',
  },
  'old-arrows':{varto:'\\rightarrow'},
  MnSymbol:{medsquare:'\\square'},
  cancel:{cancelto:'\\overset{#1}{\\cancel{#2}}'},
  relsize:{mathlarger:'\\class{lineae-math-larger}{#1}',mathsmaller:'\\class{lineae-math-smaller}{#1}'},
  nicefrac:{nicefrac:'{}^{#1}\\! /\\!{}_{#2}'},
  faktor:{faktor:'{}^{#1}\\! /\\!{}_{#2}'},
  tensor:{tensor:'{#1}#2',indices:'{}#1'},
  centernot:{centernot:'\\not{#1}'},
  yhmath:{widering:'\\overset{\\circ}{\\wideparen{#1}}'},
  extarrows:{
    xLongleftrightarrow:'\\xLeftrightarrow{#1}',xlongleftrightarrow:'\\xleftrightarrow{#1}',
    xLongleftarrow:'\\xLeftarrow{#1}',xLongrightarrow:'\\xRightarrow{#1}',
    xlongleftarrow:'\\xleftarrow{#1}',xlongrightarrow:'\\xrightarrow{#1}',
  },
  'unicode-math':{
    symbfup:'\\mathbf{#1}',symbfscr:'\\boldsymbol{\\mathscr{#1}}',symbfcal:'\\boldsymbol{\\mathcal{#1}}',
    symbffrak:'\\boldsymbol{\\mathfrak{#1}}',symsfup:'\\mathsf{#1}',symsfit:'\\class{lineae-math-italic}{\\mathsf{#1}}',
    symbfsf:'\\boldsymbol{\\mathsf{#1}}',symbfsfup:'\\boldsymbol{\\mathsf{#1}}',
    symbfsfit:'\\class{lineae-math-italic}{\\boldsymbol{\\mathsf{#1}}}',symnormal:'\\mathnormal{#1}',
  },
};
const builtins={
  cancel:'cancel bcancel xcancel',mathdots:'dddot ddddot ddots vdots',mleftright:'mleft mright',
  stmaryrd:'llbracket rrbracket',esint:'oiint',mathabx:'boxplus',latexsym:'Box Diamond',
  colonequals:'colonequals equalscolon',yhmath:'wideparen',bm:'bm boldsymbol',amsbsy:'boldsymbol',
  'old-arrows':'to longmapsto',extarrows:'xlongequal xLeftrightarrow xleftrightarrow',
  mathalpha:'mathcal',mathalfa:'mathcal',
  mathrsfs:'mathscr',calrsfs:'mathcal mathrsfs',dutchcal:'mathcal mathbcal',dsfont:'mathds',
};
const greek='αβγδεζηθικλμνξοπρστυφχψω';
macros.upgreek=Object.fromEntries('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'
  .split(' ').map((name,i)=>['up'+name,'\\text{'+greek[i]+'}']));
const alphabetNames=new Set(['mathrsfs','dutchcal','calrsfs','dsfont','bbold','mathalpha','mathalfa','eucal','euscript','unicode-math']);
const simple=/^[A-Za-z0-9.,+\- =(){}/<>|^_]*$/;
const alphabet=/^(?:mathbbm|CMcal|EuScript|EuFrak)$/;
const commands=/^\\(?:alpha|beta|gamma|delta|pi|theta|phi|psi|omega|sum|infty|int|frac|dfrac|tfrac|sqrt|cdot|times|mathrm|mathbf|mathcal|mathfrak|mathscr|ne|neq|in|ni|le|ge|to|circ|ast|Longrightarrow|longrightarrow|Rightarrow|rightarrow|Leftarrow|leftarrow|Leftrightarrow|leftrightarrow|equiv|approx|subset|subseteq)$/;
const registry=new WeakMap();
const webfonts={
  mathrsfs:{mathscr:'rsfs'},calrsfs:{mathrsfs:'rsfs',mathcal:'rsfs'},
  dutchcal:{mathcal:'dutch',mathbcal:'dutch-bold'},dsfont:{mathds:'dsrom'},
};
function prefixCall(key,source){
  if(key==='genfrac'){
    const fraction=/^\\genfrac\{(\[|\()\}\{(\]|\))\}\{0pt\}\{\}/.exec(source);
    if(fraction)return {prefix:fraction[0],args:2,def:'\\left'+fraction[1]+'{#1\\atop #2}\\right'+fraction[2]};
  }
  if(key==='smashoperator'&&/^\\smashoperator\[[rl]\]/.test(source))
    return {prefix:source.slice(0,'\\smashoperator[r]'.length),args:1,def:'\\mathclap{#1}'};
  if(Object.hasOwn(macros.extarrows,key)){
    const option=/^\\[a-zA-Z]+\[([a-zA-Z0-9]+)\]/.exec(source);
    if(option)return {prefix:option[0],args:1,def:macros.extarrows[key].replace('{#1}','['+option[1]+']{#1}')};
  }
  if(key==='faktor'||key==='nicefrac'){
    const prefix=/^\\(?:faktor|nicefrac)\[(\\(?:mathrm|mathbf|mathit))\]/.exec(source);
    if(prefix)return {prefix:prefix[0],args:2,def:'{}^{'+prefix[1]+'{#1}}\\! /\\!{}_{'+prefix[1]+'{#2}}'};
  }
  if(key==='phase'&&source.startsWith('\\phase[1]'))
    return {prefix:'\\phase[1]',args:1,def:macros.steinmetz.phase};
  if(key==='underaccent'&&source.startsWith('\\underaccent{\\bar}'))
    return {prefix:'\\underaccent{\\bar}',args:1,def:'\\underline{#1}'};
  if((key==='scalerel'||key==='stretchrel')&&source.startsWith('\\'+key+'*'))
    return {prefix:'\\'+key+'*',args:2,def:'{#1}\\vphantom{#2}'};
}

// T1 operators and text share the ASCII letter positions. Do not infer
// a Unicode mapping for arbitrary font encodings or symbol families.
export function textMathLetters(preamble){
  const letters=new Map();
  if(!/\\(?:usepackage|RequirePackage)\[T1\]\{fontenc\}/.test(preamble)||
    /\\(?:let|def|renewcommand|DeclareSymbolFont|catcode|if[A-Za-z]*|else|fi)\b/.test(preamble))return letters;
  for(const token of staticCommands(preamble)){
    if(token.value!=='\\DeclareTextMathSymbol')continue;
    const match=/^\{\\([A-Za-z]+)\}\{T1\}\{\\mathalpha\}\{operators\}\{(\d{2,3})\}/.exec(preamble.slice(token.end));
    if(!match||letters.has(match[1]))return new Map();
    const letter=String.fromCharCode(Number(match[2]));
    if(/^[A-Za-z]$/.test(letter))letters.set(match[1],letter);
  }
  return letters;
}

export function packageFormulaBindings(env,preamble=env.preamble){
  if(registry.has(env))return registry.get(env);
  const out=new Map();
  registry.set(env,out);
  if(env.documentClasses?.length!==1||!['article','book','report','ctexart','ctexrep','ctexbook','amsart','amsbook'].includes(env.documentClasses[0].name)||
    !preamble||/\\(?:let|def|edef|xdef|gdef|newfam|renewcommand|AtBeginDocument|DeclareMathVersion|DeclareSymbolFont|DeclareMathSymbol|DeclareMathAlphabet|DeclareRobustCommand|PassOptionsToPackage|catcode|csname|if[A-Za-z]*|else|fi)\b/.test(preamble))return out;
  const packages=env.packages??[];
  const names=new Set(),duplicates=new Set();
  for(const {name} of packages){
    if(names.has(name))duplicates.add(name);
    names.add(name);
  }
  // Both packages replace base math symbols and their font encodings.
  if(names.has('mathabx')&&names.has('MnSymbol'))return out;
  const alphabetLoads=packages.filter(p=>alphabetNames.has(p.name));
  for(const {name,options,origin} of packages){
    if(origin!=='document'||env.files?.includes(name+'.sty')||duplicates.has(name))continue;
    if(alphabetNames.has(name)&&alphabetLoads.length>1)continue;
    if(name==='braket'&&names.has('physics')||name==='gensymb'&&names.has('siunitx'))continue;
    if(name==='mathalpha'||name==='mathalfa'){
      if(options.length!==1||options[0]!=='cal=cm')continue;
    }else if(options.length&&!(name==='euscript'&&options.join(',')==='mathcal')&&
      !(name==='old-arrows'&&options.join(',')==='new'))continue;
    const add=(key,def=null)=>{
      if(env.commands?.has(key)||env.aliases?.has(key))return;
      const args=def?.includes('#3')?3:def?.includes('#2')||key==='scaleto'||key==='stretchto'?2:def?.includes('#1')?1:0;
      out.set(key,out.has(key)?null:{name,preamble,macro:def!==null?{args,def,captureSelection:!args}:null});
    };
    for(const key of builtins[name]?.split(' ')??[])add(key);
    for(const [key,def] of Object.entries(macros[name]??{}))add(key,def);
    if(name==='mathtools'&&!names.has('amsmath'))
      for(const [key,def] of Object.entries(macros.amsmath))add(key,def);
    if(name==='mathtools'&&!names.has('extarrows'))
      for(const [key,def] of Object.entries(macros.extarrows))add(key,def);
    if(name==='mathtext')for(const [key,letter] of textMathLetters(preamble))add(key,'\\mathrm{'+letter+'}');
    if(name==='amsxtra'){
      for(const token of staticCommands(preamble)){
        if(token.value!=='\\accentedsymbol')continue;
        const match=/^\{\\([A-Za-z]+)\}\{(\\(?:hat|tilde|bar|vec|dot|ddot)\{[a-zA-Z]\})\}/.exec(preamble.slice(token.end));
        if(match)add(match[1],match[2]);
      }
    }
  }
  return out;
}

export function packageFormulaMacros(latex,bindings){
  if(!bindings?.size||!latex.includes('\\')||latex.length>4096||/[%#~]/.test(latex))return null;
  const alignment=/^\\begin\{align\*?\}/.test(latex)&&(bindings.has('intertext')||bindings.has('shortintertext'));
  if(!alignment&&/[&\r\n]/.test(latex))return null;
  const result=Object.create(null),prefixes=new Map(),scales=new Map();
  let skip=0;
  let seen=false,letter=false;
  for(const token of sourceStructure(latex,{groupMath:false})){
    if(token.kind==='invalid')return null;
    if(token.kind!=='command'||token.index<skip)continue;
    const key=token.value.slice(1);
    const binding=bindings.get(key);
    if(!binding){
      if(bindings.has(key)||!commands.test(token.value)&&!(alignment&&/^(?:\\|binom|dbinom|tbinom|cfrac|overset|underset|boxed|xleftarrow|xrightarrow|operatorname|tag|label|mathllap|mathclap|mathrlap)$/.test(key)))return null;
      continue;
    }
    seen=true;
    const {name,macro,preamble}=binding;
    if(name==='mathtext')letter=true;
    const font=webfonts[name]?.[key];
    if(font){
      const arg=/^\{([A-Za-z0-9]+)\}/.exec(latex.slice(token.end));
      if(!arg||!verifiedXeAlphabet(token.value+arg[0],preamble))return null;
      result[key]={args:1,def:'\\class{lineae-face-'+font+'}{\\mathrm{#1}}',captureSelection:false};
      continue;
    }
    if(name==='bm'||key==='boldsymbol'){
      const letters=/^\{([A-Za-z0-9]+|\\[A-Za-z]+)\}/.exec(latex.slice(token.end));
      if(!letters||/^\\(?:sum|int)$/.test(letters[1]))return null;
    }
    if(!macro)continue;
    const special=prefixCall(key,latex.slice(token.index));
    if(special){
      const start=token.index+special.prefix.length;
      const arg=commandArguments(token.value+latex.slice(start),{name:key,arity:[String(special.args)]},{requireEnd:false});
      if(!arg||arg.slots.some(slot=>!slot.value.trim()))return null;
      prefixes.set(special.prefix,special);
      skip=start;
      continue;
    }
    if(macro.args){
      const call=commandArguments(latex.slice(token.index),{name:key,arity:[String(macro.args)]},{requireEnd:false});
      if(!call||key==='genfrac'||call.slots.some(s=>!s.value.trim()))return null;
      if(key==='Aboxed'&&!/^[A-Za-z]&=[^&]+$/.test(call.slots[0].value))return null;
      if((key==='intertext'||key==='shortintertext')&&(!alignment||!/^[a-zA-Z0-9 .,]+$/.test(call.slots[0].value)))return null;
      const arg=call.slots[0].value;
      if(name==='scalerel'&&/^(?:scaleobj|[hv]stretch|scaleto|stretchto)$/.test(key)){
        const fixed=key.endsWith('to');
        const value=fixed?call.slots[1].value:arg;
        const number=/^(\d*\.?\d+)(pt)?$/.exec(value);
        if(!number||!!number[2]!==fixed)return null;
        const scale=Number(number[1])/(fixed?10:1);
        if(scale<.1||scale>8||scales.has(key)&&scales.get(key)!==scale)return null;
        scales.set(key,scale);
      }
      if(alphabet.test(key)&&!/^[A-Za-z0-9]+$/.test(arg))return null;
      if(name==='braket'&&(!simple.test(arg.replace(/\\[A-Za-z]+/g,''))||arg.includes('||')))return null;
      if(name==='tensor'&&!/^(?:[_^](?:[A-Za-z0-9]|\{[A-Za-z0-9]+\}))+$/.test(call.slots.at(-1).value))return null;
    }
    result[key]=macro;
  }
  return seen?{macros:result,prefixes,scales,letter}:null;
}
