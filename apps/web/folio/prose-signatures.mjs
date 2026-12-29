import {commandArguments,commandParameterSlots} from '../latex/command-signature.mjs';
import {groupEnd,skipTrivia} from '../latex/source-structure.mjs';

// These are *source* signatures. They authorize only a candidate prose range,
// never a particular rendering or a source hit. Xe checks the actual glyphs.
const signatures=new Map([
  ['abstract',''],['quotation',''],['quote',''],['verse',''],['titlepage',''],
  ['flushleft',''],['flushright',''],['center',''],['sloppypar',''],['samepage',''],
  ['proof','o'],['tcolorbox','o'],['mdframed','o'],['framed',''],['shaded',''],
  ['leftbar',''],['snugshade',''],['minipage','ooom'],['varwidth','ooom'],
  ['multicols','moo'],['multicols*','moo'],['spacing','m'],['singlespace',''],
  ['doublespace',''],['onehalfspace',''],['adjustwidth','mm'],['adjustwidth*','mm'],
  ['landscape',''],['subfigure','ooom'],['subtable','ooom'],
]);
const unsafe=/\\(?:[vV]erbatim|lstlisting|minted|catcode|verb|detokenize|collect@body|Collect@Body|NewEnviron|scantokens|write|input|include|csname|endinput|def|let)(?![a-zA-Z@])|\\begin\s*\{(?:[vV]erbatim|lstlisting|minted|tikzpicture|align|equation|tabular|array)/;
function signature(profile,name){
  if(profile.captured?.has(name))return;
  const d=profile.parsed?.definitions.get(name);
  if(d){
    if(d.literal||unsafe.test(d.begin)||unsafe.test(d.end))return;
    if(d.kind==='mdenv')return 'o';
    if(d.kind!=='environment'&&d.kind!=='tcolorbox')return;
    const slots=commandParameterSlots(d);
    if(!slots||slots.some(s=>s.pair||!['m','o','O'].includes(s.kind)))return;
    return slots.map(s=>s.kind.toLowerCase()).join('');
  }
  if(profile.parsed?.theorems.has(name))return 'o';
  return signatures.get(name);
}

export function proseStart(s,at,name,profile){
  const spec=signature(profile,name);
  if(spec==null)return;
  for(const kind of spec){
    const i=skipTrivia(s,at);
    if(s[i]!== (kind==='o'?'[':'{')){
      if(kind==='m')return;
      continue;
    }
    at=groupEnd(s,i);
    if(at<0)return;
  }
  return at;
}

// Only arguments used once, in text position, can be selected. An unknown
// transformation, math, control-word construction or repeated slot stays opaque.
const textControl=/^\\(?:textbf|textit|emph|textsf|texttt|textrm|textup|textmd|textnormal|textsl|textsc|underline|sout|fbox|mbox|quad|qquad|space|LaTeX|TeX|bfseries|itshape|sffamily|rmfamily|ttfamily|[,;:! %&#{}])$/;
export function textArguments(s,from,name,profile){
  const command=profile.parsed?.commands.get(name);
  if(!command||!/^(?:newcommand|renewcommand|DeclareRobustCommand|NewDocumentCommand|RenewDocumentCommand)$/.test(command.declaration))return;
  const {body}=command;
  if(!body||/[$^_]/.test(body))return;
  // In \textbf#1 TeX takes only the first token. An observation placed
  // before that token would itself become the formatting operand.
  if(/\\(?:text[a-z]+|emph|underline|sout|fbox|mbox)\s*(?:#|$)/.test(body))return;
  // Tokenize control symbols before parameters: \#1 prints a number
  // literally and must not count as use of the first argument.
  const uses=[];
  for(const [word,parameter] of body.matchAll(/\\(?:[A-Za-z@]+|.)|#([1-9])|[%&]/g)){
    if(parameter)uses[parameter]=(uses[parameter]??0)+1;
    else if(!textControl.test(word)||profile.shadowed.has(word.slice(1)))return;
  }
  const slots=commandParameterSlots(command);
  if(slots?.length===0){
    const end=from+name.length+1;
    if(s[end]==='{')return;
    return {to:end,nullary:true};
  }
  if(!slots?.length)return;
  // The shared signature reader consumes switches and paired options.
  // Only a braced mandatory slot can support arbitrary text insertion.
  const call=commandArguments(s.slice(from),command,{requireEnd:false});
  if(!call||call.slots.some(slot=>slot.unbraced))return;
  const args=[];
  for(const [i,slot] of call.slots.entries()){
    if(!slot.present||slot.kind!=='m'||slot.pair||uses[i+1]!==1)continue;
    args.push({from:from+slot.from,to:from+slot.to});
  }
  if(args.length)return {to:from+call.end,args};
}

// Package-defined containers have no signature in the main file. Only
// propose ordinary prose. The probe must independently prove a unique
// printed range, including when the package stores or repeats its body.
export function candidateProse(source,env){
  if(!/^[a-zA-Z][a-zA-Z0-9*-]*$/.test(env.name)||env.profile?.parsed?.definitions.has(env.name)||
     /^(?:math|displaymath|equation|align\w*|gather\w*|multline|split|cases|array|[bpvV]?matrix|tabular\w*|longtable|figure|table|picture|tikzpicture|tikzcd|axis|pgf\w*|circuitikz|algorithm\w*|list|description|enumerate|itemize|thebibliography|bibliography|verbatim|verbatimtab|lstlisting|minted|comment|filecontents|code)\*?$/i.test(env.name))return false;
  const first=env.tokens.find(t=>!['space','blank','comment'].includes(t.type));
  if(!first||first.type!=='plain'||!/\p{L}/u.test(source[first.from]))return false;
  return env.tokens.every(t=>['plain','literal','space','blank','comment','mark','math'].includes(t.type));
}
