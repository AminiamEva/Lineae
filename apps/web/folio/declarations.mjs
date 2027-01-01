import {parseEnvironmentDefinitions} from '../latex/environment-definitions.mjs';
import {commandParameterSlots} from '../latex/command-signature.mjs';
import {textProfile} from './package-text.mjs';
import {packageMathMacros} from '../latex/package-commands.mjs';

// The preamble is read, never executed. Accept only reversible argument
// wrappers. In particular, do not expand arbitrary user code in a math field.
const style=/^\\(textbf|textit|emph|underline|sout|textsc|textsf|texttt|textrm|textsl|textup|textmd|textnormal|textsuperscript|textsubscript)\{#1\}$/;
const font=/^\\(?:boldsymbol|mathbb|mathcal|mathrm|mathsf|mathtt|mathit|mathbf|mathfrak|mathscr|cancel)\{#1\}$/;
const fences=/^\\left\s*(?:\\(?:lVert|lvert|langle|Vert|vert|[|{])|[|[(])\s*#1\s*\\right\s*(?:\\(?:rVert|rvert|rangle|Vert|vert|[|}])|[|\])])$/;
const constant=/^(\\(?:mathbb|mathcal|mathrm|mathsf|mathtt|mathit|mathbf|mathfrak|mathscr))(?:\{([A-Za-z0-9]+)\}|\s+([A-Za-z0-9]))$/;
let previous,profile,precision;
export function declarations(preamble,xe=false){
  if(previous===preamble)return xe?precision:profile;
  const styles=new Map(),macros=Object.create(null);
  let parsed;
  try{parsed=parseEnvironmentDefinitions(preamble);}
  catch{return {styles,macros,xe};} // incomplete declarations during source input
  const {commandDeclarations,packages,commands}=parsed;
  const text=textProfile(parsed,preamble);
  const safe=def=>![...def.matchAll(/\\([A-Za-z]+)/g)].some(m=>commands.has(m[1]));
  for(const [name,macro] of Object.entries(packageMathMacros(packages))){
    if(font.test(macro.def)&&safe(macro.def)&&!commands.has(name))macros[name]=macro;
  }
  for(const cmd of commandDeclarations){
    const {name,body,declaration,operator,starred}=cmd;
    if(!/^[A-Za-z]+$/.test(name)||name==='constructor')continue;
    // Command history includes ignored fallback declarations. A later
    // \let has its own binding but no editable replacement text here.
    const effective=commands.get(name);
    if(effective?.copy||declaration==='providecommand'&&cmd!==effective)continue;
    delete macros[name];styles.delete(name);
    const slots=commandParameterSlots(cmd);
    if(!slots||slots.length>1||slots.some(s=>s.kind!=='m'||s.pair)||
       !/^(newcommand|renewcommand|DeclareRobustCommand|NewDocumentCommand|RenewDocumentCommand|DeclareMathOperator)$/.test(declaration)||
       !safe(body))continue;
    if(slots.length===1){
      const mark=style.exec(body);
      const wrapper=/^\\([A-Za-z]+)\{#1\}$/.exec(body)?.[1];
      if(mark)styles.set(name,mark[1]);
      else if(text.labels.get(wrapper)?.cmd.slots.length===1)styles.set(name,wrapper);
      else if(font.test(body)||fences.test(body))macros[name]={args:1,def:body,captureSelection:false};
    }else if(operator&&/^[A-Za-z ]+(?:\\[,;!][A-Za-z ]+)*$/.test(body)){
      macros[name]={args:0,def:'\\operatorname'+(starred?'*':'')+'{'+body+'}',captureSelection:true};
    }else{
      const match=constant.exec(body);
      if(match)macros[name]={args:0,def:match[1]+'{'+(match[2]??match[3])+'}',captureSelection:true};
    }
  }
  previous=preamble;
  // Plain metadata (a title, a margin or a comment) cannot change how
  // existing math is read. Preserve the dictionary identity in that case.
  const same=profile&&JSON.stringify(macros)===JSON.stringify(profile.macros);
  // A body captured as an argument can be discarded, duplicated or
  // replaced by the expansion of another argument with identical text.
  const captured=new Set();
  for(const [name,def] of parsed.definitions){
    if(['NewEnviron','RenewEnviron'].includes(def.declaration)||
        def.spec?.includes('b')&&!commandParameterSlots(def))captured.add(name);
  }
  const literalNames=new Set();
  for(const [name,def] of parsed.definitions)if(def.literal)literalNames.add(name);
  profile={...text,styles,captured,literalNames,macros:same?profile.macros:macros,
    declaredEnvironments:new Set(parsed.definitions.keys())};
  precision={...profile,xe:true,parsed};
  return xe?precision:profile;
}
