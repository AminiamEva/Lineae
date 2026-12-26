import {extensionLabel} from './package-extension.mjs';
import {commandArguments,documentCommandSignature} from './command-signature.mjs';
import {sourceStructure} from './source-structure.mjs';

const number=['数值','Number'], units=['单位','Unit'], options=['选项','Options'];
const formula=['化学式','Formula'], quantity=['量值','Quantity'];
const signatures={
  siunitx:{
    num:['o m',options,number],unit:['o m',options,units],qty:['o m m',options,number,units],
    numlist:['o m',options,['数值列表','Numbers']],qtylist:['o m m',options,['数值列表','Numbers'],units],
    numrange:['o m m',options,['起始值','Start'],['结束值','End']],
    qtyrange:['o m m m',options,['起始值','Start'],['结束值','End'],units],
    SI:['o m m',options,number,units],si:['o m',options,units],
    ang:['o m',options,['角度','Angle']],
  },
  mhchem:{ce:['m',formula],pu:['m',quantity]},
  chemfig:{chemfig:['o m',options,['分子结构','Molecular structure']]},
};

export function packageCommands(packages){
  const loaded=new Set(packages.map(pkg=>pkg.name));
  const commands=new Map();
  for(const name of loaded){
    for(const [command,[signature,...labels]] of Object.entries(signatures[name]??{})){
      // physics and siunitx give \qty incompatible signatures.
      if(command==='qty'&&loaded.has('physics'))continue;
      const slots=documentCommandSignature(signature).map((slot,index)=>({...slot,label:labels[index]}));
      commands.set(command,{name:command,slots,package:name});
    }
  }
  return commands;
}

// Measure with MathLive on the web; desktop keeps the compiled TeX geometry.
const packageMath={
  slashed:{slashed:'\\cancel{#1}'},
  bm:{bm:'\\boldsymbol{#1}'},
  mathtools:{mathclap:'\\class{lineae-math-clap}{\\mathrlap{#1}}'},
  'unicode-math':{
    symbb:'\\mathbb{#1}',symbf:'\\mathbf{#1}',symbfit:'\\boldsymbol{#1}',
    symit:'\\mathit{#1}',symup:'\\mathrm{#1}',symfrak:'\\mathfrak{#1}',
    symscr:'\\mathscr{#1}',symcal:'\\mathcal{#1}',symsf:'\\mathsf{#1}',symtt:'\\mathtt{#1}',
  },
};

export function packageMathMacros(packages){
  const macros=Object.create(null);
  for(const {name} of packages){
    for(const [command,def] of Object.entries(packageMath[name]??{}))
      macros[command]={args:1,def,captureSelection:false};
  }
  return macros;
}

const derivatives={dv:'\\mathrm{d}',pdv:'\\partial',fdv:'\\delta'};
const derivativeNames=new Set(['dv','derivative','pdv','partialderivative','fdv','functionalderivative']);
const derivativeAlias={derivative:'dv',partialderivative:'pdv',functionalderivative:'fdv'};
const verbs=/^\\(?:qty|quantity|dv|derivative|pdv|partialderivative|fdv|functionalderivative)$/;

export function physicsMathMacros(latex,declared,{siunitx=false}={}){
  if(!/\\(?:qty|quantity|[fp]?dv|(?:partial|functional)?derivative)/.test(latex))return null;
  const macros=Object.create(null), arities=new Map();
  for(const token of sourceStructure(latex,{groupMath:false})){
    if(token.kind!=='command'||!verbs.test(token.value))continue;
    const name=token.value.slice(1);
    if(declared.has(name)||name==='qty'&&siunitx)continue;
    const tail=latex.slice(token.index);
    const prefix=/^[ \t]*(.)/.exec(latex.slice(token.end))?.[1];
    const slots=Array.from({length:2},()=>({kind:'m'}));
    const read=count=>commandArguments(tail,{name,slots:slots.slice(0,count)},{requireEnd:false});
    let count=null;
    if(derivativeNames.has(name)){
      const call=read(2);
      if(call){
        // The third argument of a mixed partial has separate semantics.
        if(name!=='pdv'&&name!=='partialderivative'||!/^\s*\{/.test(tail.slice(call.end)))count=2;
      }else if(read(1))count=1;
    }else if(prefix==='{'&&read(1))count=1;
    else if(/[([|]/.test(prefix??''))count=0;
    arities.set(name,!arities.has(name)||arities.get(name)===count?count:null);
  }
  for(const [name,args] of arities){
    if(args===null)continue;
    const symbol=derivatives[derivativeAlias[name]??name];
    const def=symbol
      ? '\\frac{'+symbol+(args===2?' #1':'')+'}{'+symbol+' #'+args+'}'
      : args===1?'\\left\\{#1\\right\\}':'';
    macros[name]={args,def,captureSelection:false};
  }
  return macros;
}

const scientific=/^([+\-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+\-]?\d+))?$/;
function numericString(value,latex=false){
  const parsed=scientific.exec(value.trim());
  if(!parsed)return null;
  const [,coefficient,power]=parsed;
  if(!power)return coefficient;
  const exponent=power.replace(/^\+/,'');
  return coefficient+(latex?'\\times10^{'+exponent+'}':' × 10'+exponent.replace(/[-0-9]/g,digit=>'⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(digit)]));
}

const siPrefixes={giga:'G',mega:'M',kilo:'k',hecto:'h',deci:'d',centi:'c',milli:'m',micro:'μ',nano:'n',pico:'p'};
const siSymbols={
  metre:'m',meter:'m',second:'s',gram:'g',kilogram:'kg',ampere:'A',kelvin:'K',mole:'mol',candela:'cd',
  hertz:'Hz',newton:'N',pascal:'Pa',joule:'J',watt:'W',coulomb:'C',volt:'V',ohm:'Ω',siemens:'S',
  farad:'F',weber:'Wb',tesla:'T',henry:'H',radian:'rad',steradian:'sr',litre:'L',liter:'L',
  minute:'min',hour:'h',day:'d',degree:'°',degreeCelsius:'°C',electronvolt:'eV',percent:'%',
};

function unitString(value){
  if(/^[\w°Ωμ%/.·\s]+$/u.test(value.trim())&&value.trim())return value.trim();
  const parts=value.match(/\\[A-Za-z]+/g)??[];
  if(!parts.length||parts.join('')!==value.replace(/\s+/g,''))return null;
  let prefix='',denominator=false;
  const positive=[],negative=[];
  for(const part of parts){
    const command=part.slice(1),target=denominator?negative:positive;
    if(command==='per'&&!denominator&&!prefix)denominator=true;
    else if(Object.hasOwn(siPrefixes,command)&&!prefix)prefix=siPrefixes[command];
    else if(Object.hasOwn(siSymbols,command)){
      target.push(prefix+siSymbols[command]);prefix='';
    }else if(!prefix&&target.length&&(command==='squared'||command==='cubed')){
      target[target.length-1]+=command==='squared'?'²':'³';
    }else return null;
  }
  if(prefix||denominator&&!negative.length)return null;
  return (positive.join('·')||'1')+(negative.length?'·'+negative.map(term=>
    term.endsWith('²')?term.slice(0,-1)+'⁻²':term.endsWith('³')?term.slice(0,-1)+'⁻³':term+'⁻¹').join('·'):'');
}

function reactionLabel(value){
  // For simple reactions the source editor can display the conventional
  // glyphs immediately, while the TeX engine keeps the chemical grammar.
  const formula=/(?:[A-Z][a-z]?\d*)+/;
  const compound='(?:\\d+\\s*)?'+formula.source;
  const operators='(?:\\+|<=>|<->|->|<-)';
  const reaction=new RegExp('^'+compound+'(?:\\s*'+operators+'\\s*'+compound+')*$');
  if(!reaction.test(value.trim()))return null;
  return value.trim().replace(/\s*(<=>|<->|->|<-|\+)\s*/g,(_,operator)=>
    ' '+({'<=>':'⇌','<->':'↔','->':'→','<-':'←','+':'+'}[operator])+' ')
    .replace(/(^| )(\d+)\s*(?=[A-Z])/g,'$1$2\u202f')
    .replace(/([A-Za-z])(\d+)/g,(_,letter,count)=>letter+count.replace(/\d/g,digit=>'₀₁₂₃₄₅₆₇₈₉'[Number(digit)]));
}

export function packageCommandLabel(command,call){
  if(command.package==='mhchem'&&command.name==='ce')return reactionLabel(call.slots[0].value);
  if(command.package!=='siunitx')return extensionLabel(command,call);
  if(call.slots[0]?.present)return null;
  const [,first,second]=call.slots;
  if(command.name==='num')return numericString(first.value);
  if(command.name==='unit'||command.name==='si')return unitString(first.value);
  if(command.name==='qty'||command.name==='SI'){
    const number=numericString(first.value),unit=unitString(second.value);
    if(number&&unit)return number+'\u202f'+unit;
  }
  return null;
}

const numericAlias=/\\lineaeNumericValue[A-Z]+(?![A-Za-z@])(?:\{\})?/g;
function numericCalls(latex,visit){
  for(const token of sourceStructure(latex,{groupMath:false})){
    if(token.value!=='\\num')continue;
    const call=commandArguments(latex.slice(token.index),{name:'num',slots:[{kind:'o'},{kind:'m'}]},{requireEnd:false});
    if(call&&!call.slots[0].present)visit(token.index,token.index+call.end,call.slots[1].value);
  }
}

export function scientificFormulaProjection(latex){
  if(!latex.includes('\\num')||latex.includes('\\lineaeNumericValue'))return null;
  const bySource=new Map(),authored=new Map(),macros=Object.create(null);
  numericCalls(latex,(from,to,value)=>{
    const rendered=numericString(value,true);
    if(!rendered)return;
    const source=latex.slice(from,to);
    if(bySource.has(source))return;
    const suffix=String(bySource.size).replace(/\d/g,digit=>String.fromCharCode(65+Number(digit)));
    const name='lineaeNumericValue'+suffix;
    bySource.set(source,'\\'+name+'{}');
    authored.set('\\'+name,source);
    macros[name]={args:0,def:rendered,captureSelection:true};
  });
  if(!authored.size)return null;
  return {macros,project(source){
    let start=0,projected='';
    numericCalls(source,(from,to)=>{
      const alias=bySource.get(source.slice(from,to));
      if(alias){projected+=source.slice(start,from)+alias;start=to;}
    });
    return projected+source.slice(start);
  },restore(source){
    return source.replace(numericAlias,alias=>authored.get(alias.replace(/\{\}$/,''))??alias);
  }};
}
