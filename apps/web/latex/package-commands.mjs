import {extensionLabel} from './package-extension.mjs';
import {commandArguments,documentCommandSignature} from './command-signature.mjs';
import {sourceStructure,staticCommands} from './source-structure.mjs';

const number=['数值','Number'], units=['单位','Unit'], options=['选项','Options'];
const formula=['化学式','Formula'], quantity=['量值','Quantity'];
export const packageSignatures={
  etoolbox:{ifboolexpr:['m m m',['条件','Condition'],['成立','If true'],['不成立','If false']]},
  babel:{foreignlanguage:['m m',['语言','Language'],['正文','Text']]},
  polyglossia:{textenglish:['m',['正文','Text']]},
  siunitx:{
    num:['o m',options,number],unit:['o m',options,units],qty:['o m m',options,number,units],
    numlist:['o m',options,['数值列表','Numbers']],qtylist:['o m m',options,['数值列表','Numbers'],units],
    numrange:['o m m',options,['起始值','Start'],['结束值','End']],
    qtyrange:['o m m m',options,['起始值','Start'],['结束值','End'],units],
    SI:['o m m',options,number,units],si:['o m',options,units],
    ang:['o m',options,['角度','Angle']],
  },
  mhchem:{ce:['m',formula],pu:['m',quantity]},
  subcaption:{subcaptionbox:['o m o o m',['短题注','Short caption'],['子题注','Subcaption'],
    ['宽度','Width'],['内部对齐','Inner position'],['内容','Contents']]},
  chemfig:{chemfig:['o m',options,['分子结构','Molecular structure']]},
};

export function packageCommands(packages,allPackages=packages,preamble=''){
  const loaded=new Set(allPackages.map(pkg=>pkg.name));
  const commands=new Map();
  for(const {name,options=[]} of packages){
    if(name==='listings'||name==='fancyvrb'){
      const key=name==='listings'?'lstinline':'Verb';
      if(!options.length&&!/\\(?:lstset|fvset|RecustomVerbatimCommand|lstMakeShortInline)\b/.test(preamble))
        commands.set(key,{name:key,package:name,kind:'literal',slots:[]});
      continue;
    }
    if(!Object.hasOwn(packageSignatures,name))continue;
    if(name==='polyglossia'){
      const active=[...staticCommands(preamble)].some(token=>token.value==='\\setdefaultlanguage'&&
        preamble.startsWith('{english}',token.end));
      if(!active||loaded.has('babel'))continue;
    }
    if(name==='babel'&&(!options.includes('english')||loaded.has('polyglossia')))continue;
    if(name==='subcaption'&&(loaded.has('subfig')||loaded.has('subfigure')))continue;
    const customUnits=name==='siunitx'&&(options.length||loaded.has('babel')||loaded.has('polyglossia')||
      /\\(?:sisetup|DeclareSIUnit|DeclareSIPrefix|PassOptionsToPackage)\b/.test(preamble));
    for(const [command,[signature,...labels]] of Object.entries(packageSignatures[name])){
      // physics and siunitx give \qty incompatible signatures.
      if(command==='qty'&&loaded.has('physics'))continue;
      const slots=documentCommandSignature(signature).map((slot,index)=>({...slot,label:labels[index]}));
      commands.set(command,{name:command,slots,package:name,...(customUnits&&{customUnits:true})});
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
  const [,mantissa,power]=parsed;
  const [integer,fraction='']=mantissa.replace(/^[+-]/,'').split('.');
  const digits=integer.replace(/^0+/,'')||'0';
  const space=latex?'\\,':'\u202f';
  const sign=mantissa.startsWith('-')&&/[1-9]/.test(mantissa)?'-':'';
  const first=digits.length%3||3;
  const whole=digits.length<5?digits:digits.slice(0,first)+space+digits.slice(first).match(/\d{3}/g).join(space);
  const decimal=fraction.length<5?fraction:fraction.match(/\d{1,3}/g).join(space);
  const coefficient=sign+whole+(decimal?'.'+decimal:'');
  if(!power||!/[1-9]/.test(power))return coefficient;
  const exponent=(power.startsWith('-')?'-':'')+power.replace(/^[+-]?0*/,'');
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
  let prefix='',per=false;
  const units=[];
  for(const part of parts){
    const command=part.slice(1);
    if(command==='per'&&!per&&!prefix)per=true;
    else if(Object.hasOwn(siPrefixes,command)&&!prefix)prefix=siPrefixes[command];
    else if(Object.hasOwn(siSymbols,command)){
      units.push({symbol:prefix+siSymbols[command],per,power:''});
      prefix='';per=false;
    }else if(!per&&!prefix&&units.length&&!units.at(-1).power&&(command==='squared'||command==='cubed')){
      units.at(-1).power=command==='squared'?'²':'³';
    }else return null;
  }
  if(prefix||per)return null;
  return units.map(({symbol,per,power})=>symbol+(per?'⁻'+(power||'¹'):power)).join('·');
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
  if(command.package==='babel'||command.package==='polyglossia'){
    if(command.package==='babel'&&call.slots[0].value!=='english')return null;
    const text=call.slots.at(-1).value;
    return /^[a-zA-Z0-9]+(?: [a-zA-Z0-9]+)*$/.test(text)?text:null;
  }
  if(command.package==='mhchem'&&command.name==='ce')return reactionLabel(call.slots[0].value);
  if(command.package!=='siunitx')return extensionLabel(command,call);
  if(command.customUnits)return null;
  if(command.name==='qtyrange'||command.name==='numrange'){
    const [options,from,to,units]=call.slots;
    const phrase=options.present?/^\s*range-phrase\s*=\s*\{( [a-zA-Z]+ )\}\s*$/.exec(options.value)?.[1]:' to ';
    const a=numericString(from.value),b=numericString(to.value);
    const unit=units?unitString(units.value):'';
    if(!phrase||!a||!b||units&&!unit)return null;
    const suffix=unit?'\u202f'+unit:'';
    return a+suffix+phrase+b+suffix;
  }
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
// A single literal function and variable keep the exponent's attachment
// unambiguous. Mixed partials and user-defined differential operators differ.
export function orderedDerivative(latex,index){
  return /^\\(?:dv|derivative)\[([1-9]\d?|[A-Za-z])\]\{([A-Za-z])\}\{([A-Za-z])\}/.exec(latex.slice(index));
}

function scientificCalls(latex,visit,{numbers,orders}){
  for(const token of sourceStructure(latex,{groupMath:false})){
    if(orders&&(token.value==='\\dv'||token.value==='\\derivative')){
      const call=orderedDerivative(latex,token.index);
      if(call){
        const [raw,n,f,x]=call;
        visit(token.index,token.index+raw.length,'\\frac{\\mathrm{d}^{'+n+'}'+f+'}{\\mathrm{d}'+x+'^{'+n+'}}');
      }
    }
    if(!numbers||token.value!=='\\num')continue;
    const call=commandArguments(latex.slice(token.index),{name:'num',slots:[{kind:'o'},{kind:'m'}]},{requireEnd:false});
    if(call&&!call.slots[0].present)visit(token.index,token.index+call.end,numericString(call.slots[1].value,true));
  }
}

export function scientificFormulaProjection(latex,options={numbers:true}){
  if(!/\\(?:num|dv|derivative)\b/.test(latex)||latex.includes('\\lineaeNumericValue'))return null;
  const bySource=new Map(),authored=new Map(),macros=Object.create(null);
  scientificCalls(latex,(from,to,rendered)=>{
    if(!rendered)return;
    const source=latex.slice(from,to);
    if(bySource.has(source))return;
    const suffix=String(bySource.size).replace(/\d/g,digit=>String.fromCharCode(65+Number(digit)));
    const name='lineaeNumericValue'+suffix;
    bySource.set(source,'\\'+name+'{}');
    authored.set('\\'+name,source);
    macros[name]={args:0,def:rendered,captureSelection:true};
  },options);
  if(!authored.size)return null;
  return {macros,project(source){
    let start=0,projected='';
    scientificCalls(source,(from,to)=>{
      const alias=bySource.get(source.slice(from,to));
      if(alias){projected+=source.slice(start,from)+alias;start=to;}
    },options);
    return projected+source.slice(start);
  },restore(source){
    return source.replace(numericAlias,alias=>authored.get(alias.replace(/\{\}$/,''))??alias);
  }};
}
