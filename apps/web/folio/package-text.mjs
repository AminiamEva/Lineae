import {colorContext,colorHex,inlineColorCommand,texColor} from '../latex/colors.mjs';
import {declarationStep,highlightAt} from '../latex/inline.mjs';
import {skipTrivia,staticCommands} from '../latex/source-structure.mjs';
import {packageCommands} from '../latex/package-commands.mjs';
import {extensionArguments} from '../latex/package-extension.mjs';
import {commandArguments} from '../latex/command-signature.mjs';
import {namedFontSizes} from '../latex/typeset-layout.mjs';
import {inlinePackageConfiguration} from '../latex/packages.mjs';

export const namedColors=new Set(['black','white','gray','lightgray','darkgray','red','green','blue','cyan','magenta',
  'yellow','brown','lime','olive','orange','pink','purple','teal','violet']);

// Only wrappers whose final mandatory argument prints once, in source order.
// Keep the opening (including options and comments) for splitting and history.
const wrappers={
  ulem:{uline:'underline',uuline:'underline',uwave:'underline',dotuline:'underline',dashuline:'underline',xout:'strike'},
  soul:{ul:'underline',st:'strike',so:null,hl:'background:yellow'},
  hyperref:{hyperlink:'underline'},
  relsize:{textlarger:null,textsmaller:null,textscale:null},
  letterspace:{textls:null},
  graphicx:{scalebox:null},
};
export function textProfile(parsed,preamble){
  const {argumentPackages,packages,commands,aliases}=parsed;
  const shadowed=new Set([...commands.keys(),...aliases.keys()]);
  const loaded=argumentPackages.filter(p=>Object.hasOwn(wrappers,p.name));
  const labels=new Map();
  if(loaded.length){
    const registered=packageCommands(loaded,preamble);
    const extras=extensionArguments(loaded,'command',packages,preamble,parsed.documentClasses);
    for(const {name:pkg} of loaded){
      for(const [name,style] of Object.entries(wrappers[pkg])){
        const cmd=registered.get(name)??extras.get(name);
        if(cmd?.package===pkg&&!shadowed.has(name))labels.set(name,{cmd,style});
      }
    }
  }
  let ulForEm=false;
  if(loaded.some(p=>p.name==='ulem')){
    ulForEm=inlinePackageConfiguration(preamble).ulem.ulForEm;
    if(/\\(?:normalem|ULforem)\b/.test(preamble))for(const {value,topLevel} of staticCommands(preamble)){
      if(topLevel&&(value==='\\normalem'||value==='\\ULforem')&&!shadowed.has(value.slice(1)))
        ulForEm=value==='\\ULforem';
    }
  }
  return {shadowed,labels,ulForEm,colors:colorContext(preamble,packages),sizes:namedFontSizes(preamble)};
}

export function colorText(s,from,colors){
  const call=inlineColorCommand(s.slice(from));
  if(!call?.body)return;
  const {command,frame,model,fillModel,spec}=call;
  if(frame!=null&&!texColor(frame,colors,model))return;
  const value=colorHex(texColor(spec,colors,fillModel??model));
  if(!value)return;
  const mark=(command==='textcolor'?'color:':'background:')+value;
  const to=from+call.end;
  return {type:'mark',from,to,bodyFrom:from+call.prefix.length,bodyTo:to-1,
    ...(frame==null?{mark}:{mark:'box',styles:['box',mark]})};
}

export function packageText(s,from,label,xe){
  const call=commandArguments(s.slice(from),label.cmd,{requireEnd:false});
  if(!call)return;
  const body=call.slots.at(-1);
  if(body.kind!=='m'||body.unbraced||body.from===body.to)return;
  const name=label.cmd.name;
  const mark=name==='hl'?'highlight:yellow':xe&&label.style==='underline'&&name!=='hyperlink'?'underline':'package';
  const underlineStyle=({uline:'single',uuline:'double',uwave:'wavy'})[label.cmd.name];
  return {type:'mark',mark,...(underlineStyle?{underlineStyle}:{}),...(label.cmd.name==='hl'?{soul:true}:{}),
    internalLink:label.cmd.name==='hyperlink',styles:label.style?[label.style]:[],from,to:from+call.end,
    bodyFrom:from+body.from,bodyTo:from+body.to};
}

const resets={textup:['upright'],textmd:['medium'],textnormal:['normal']};
export function resetStyle(name){
  return Object.hasOwn(resets,name)?resets[name]:null;
}

// A sequence of declarations has only one closing brace. Keep one scope
// for the operation layer even when several style properties are active.
const legacy=new Map(Object.entries({bf:'bold',it:'italic',sl:'italic',sc:'smallcaps',rm:'roman',sf:'sans',tt:'mono'}));
export const fragmentSizes=namedFontSizes('');
export function fontGroup(s,from,to,profile){
  let at=skipTrivia(s,from+1);
  if(s[at]!=='\\')return;
  // Keep the colour group and the inner \hl as two scopes. Splitting
  // or deleting text must close each group exactly once.
  if(!profile?.xe&&profile?.labels?.has('hl')&&
     (s.startsWith('\\sethlcolor',at)||s.startsWith('\\definecolor',at))&&
     !profile.shadowed.has('sethlcolor')&&!profile.shadowed.has('definecolor')){
    const hit=highlightAt(s.slice(from,to),profile.colors);
    if(hit&&hit.end===to-from&&hit.bodyEnd===to-from-2){
      const bodyFrom=s.lastIndexOf('\\hl',from+hit.bodyStart);
      if(bodyFrom>=at&&/^\\hl\s*\{$/.test(s.slice(bodyFrom,from+hit.bodyStart))){
        const color=hit.colorName??hit.color.toLowerCase();
        return {type:'mark',mark:'highlight:'+color,styles:['background:'+color],from,to,bodyFrom,bodyTo:to-1};
      }
    }
  }
  // A soul highlight owns both the colour declaration and the hl group.
  // Only its final argument is prose. Preserve both closing braces.
  if(profile?.xe&&profile.labels?.has('hl')&&!profile.shadowed.has('sethlcolor')&&
     (s.startsWith('\\sethlcolor',at)||s.startsWith('\\definecolor',at)&&!profile.shadowed.has('definecolor'))){
    const hl=highlightAt(s.slice(from,to),profile.colors);
    if(hl?.end===to-from){
      const value=hl.colorName??hl.color;
      return {type:'mark',mark:'highlight:'+value,styles:['background:'+value],from,to,
        bodyFrom:from+hl.bodyStart,bodyTo:from+hl.bodyEnd};
    }
  }
  const styles=[];
  while(at<to-1&&s[at]==='\\'){
    const head=/^\\([a-zA-Z@]+)/.exec(s.slice(at,to-1));
    if(!head||profile?.shadowed?.has(head[1]))break;
    if(head[1]==='color'){
      const color=/^\\color\{([a-z]+)\}/.exec(s.slice(at,to-1));
      if(!color||!namedColors.has(color[1]))break;
      styles.push('color:'+color[1]);
      at+=color[0].length;
      continue;
    }
    if(head[1]==='normalfont'||legacy.has(head[1])){
      styles.push('normal');
      if(legacy.has(head[1]))styles.push(legacy.get(head[1]));
      at=skipTrivia(s,at+head[0].length);
      continue;
    }
    const step=head[1]==='scshape'?{caps:true,end:head[0].length}:declarationStep(s.slice(at,to-1));
    if(!step||step.baseline!==undefined||step.size?.pt!=null&&profile?.shadowed?.has('selectfont'))break;
    if(step.selectfont){
      if(!styles.length)break;
      at=skipTrivia(s,at+step.end);
      continue;
    }
    if(step.size){
      const size=step.size.pt??(profile?.sizes??fragmentSizes)[step.size.name];
      if(!(size>=5&&size<=100))return;
      styles.push('size:'+size);
    }else if(step.caps)styles.push('smallcaps');
    else if(step.family)styles.push(({rm:'roman',sf:'sans',tt:'mono'})[step.family]);
    else if(step.em)styles.push(profile?.ulForEm?'underline':'emphasis');
    else if(step.bold!==undefined)styles.push(step.bold?'bold':'medium');
    else styles.push(step.italic?'italic':'upright');
    at=skipTrivia(s,at+step.end);
  }
  // An empty group terminates a control word without printing a glyph.
  if(s.startsWith('{}',at))at+=2;
  if(!styles.length||at>=to-1||/[a-zA-Z@]/.test(s[at-1])&&/[a-zA-Z@]/.test(s[at])||/\r?\n[ \t]*\r?\n/.test(s.slice(from,at)))return;
  const mark=styles.length===1?styles[0]:'font';
  return {type:'mark',mark,styles,from,to,bodyFrom:at,bodyTo:to-1};
}

export function runStyles(scopes){
  if(scopes.length<2&&!scopes[0]?.styles)return scopes.map(scope=>scope.mark);
  const style=[];
  const remove=pattern=>{
    for(let i=style.length-1;i>=0;i--)if(pattern.test(style[i]))style.splice(i,1);
  };
  for(const scope of scopes)for(const key of scope.styles??[scope.mark]){
    if(scope.soul&&scopes.some(parent=>parent.mark.startsWith('highlight:')))continue;
    if(key==='normal'){remove(/^(bold|italic|smallcaps|roman|sans|mono)$/);continue;}
    if(key==='medium'){remove(/^bold$/);continue;}
    if(key==='upright'){remove(/^(italic|smallcaps)$/);continue;}
    if(key==='emphasis'&&style.includes('italic')){remove(/^italic$/);continue;}
    if(['roman','sans','mono'].includes(key))remove(/^(roman|sans|mono)$/);
    if(key.startsWith('size:'))remove(/^size:/);
    style.push(key==='emphasis'?'italic':key);
  }
  return style;
}
