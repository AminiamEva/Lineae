const COUNTER = /^(?:chapter|section|subsection|subsubsection|paragraph|subparagraph|part|equation|figure|table|page|[A-Za-z@]+)$/;

export function counterDeclarationAt(source,index){
  const command=/^\\(renewcommand|newcommand|newcounter|newaliascnt|setcounter|addtocounter|stepcounter|refstepcounter|numberwithin|counterwithin|counterwithout)(\*?)\s*/.exec(source.slice(index));
  if(!command)return null;
  let cursor=index+command[0].length;
  const read=()=>{while(/\s/.test(source[cursor]??'')&&cursor<source.length)cursor++;if(source[cursor]!=='{')return null;let depth=1;const start=++cursor;while(cursor<source.length){if(source[cursor]==='\\'){cursor+=2;continue;}if(source[cursor]==='{')depth++;else if(source[cursor]==='}'&&!--depth){const value=source.slice(start,cursor++);return value;}cursor++;}return null;};
  const readOption=()=>{while(/\s/.test(source[cursor]??'')&&cursor<source.length)cursor++;if(source[cursor]!=='[')return null;const close=source.indexOf(']',cursor+1);if(close<0)return null;const value=source.slice(cursor+1,close);cursor=close+1;return value;};
  const kind=command[1],starred=Boolean(command[2]),readStar=starred;
  let first=read();
  if(first===null&&/newcommand/.test(kind)){const name=/^\\[A-Za-z]+/.exec(source.slice(cursor));if(name){first=name[0];cursor+=name[0].length;}}
  if(first===null)return null;
  const key=first.replace(/^\\/,'');
  if(kind==='newaliascnt'){
    const parent=read();if(parent===null||!COUNTER.test(key)||!COUNTER.test(parent))return null;
    return {kind,starred:readStar,key,value:parent,from:index,to:cursor,latex:source.slice(index,cursor)};
  }
  if(kind==='newcounter'){
    const within=readOption();if(within!==null&&!COUNTER.test(within))return null;
    return {kind,starred:readStar,key,value:within,from:index,to:cursor,latex:source.slice(index,cursor)};
  }
  if(kind==='stepcounter'||kind==='refstepcounter'){
    if(!COUNTER.test(key))return null;
    return {kind,starred:readStar,key,value:null,from:index,to:cursor,latex:source.slice(index,cursor)};
  }
  const value=read();if(value===null)return null;
  if(kind==='setcounter'&&!COUNTER.test(key))return null;
  if((kind==='addtocounter'||kind==='setcounter')&&!/^-?\d+$/.test(value.trim()))return null;
  if(/within|without/.test(kind)&&(!COUNTER.test(key)||!COUNTER.test(value.trim())))return null;
  if(/newcommand/.test(kind)&&!/^the[A-Za-z@]*$|^(?:chaptername|appendixname|partname)$/.test(key))return null;
  return {kind,starred:readStar,key,value,from:index,to:cursor,latex:source.slice(index,cursor)};
}

const defaultParents = {
  footnote:'chapter', section:'chapter', subsection:'section', subsubsection:'subsection',
  paragraph:'subsubsection', subparagraph:'paragraph',
};

// TeX steps each child recursively. An explicit counterwithout suppresses
// the class default, while counterwithin can add a second parent.
export function stepCounter(profile,counters,key){
  counters[key]=(counters[key]??0)+1;
  const changed=new Set([key]);
  const parents={...defaultParents,...profile.resets};
  for(const parent of changed){
    for(const child in parents){
      if(changed.has(child))continue;
      if(parents[child]===parent||profile.extraResets?.get(child)?.has(parent)){
        changed.add(child);
        counters[child]=0;
      }
    }
  }
}

export function counterFormat(name,counters,profile,appendix=false){
  const primary=profile.chapters?'chapter':'section';
  let format=profile.formats[name];
  const parent=profile.implicitParents?.has(name)?profile.implicitParents.get(name):profile.resets?.[name];
  if(appendix&&name===primary&&format===undefined)format='\\Alph{'+name+'}';
  if(format===undefined){
    if(name==='chapter'||name==='section'&&!profile.chapters)format='\\arabic{'+name+'}';
    else if(['section','subsection','subsubsection'].includes(name))format='\\the'+({section:'chapter',subsection:'section',subsubsection:'subsection'}[name])+'.\\arabic{'+name+'}';
    else if(parent)format=(name==='equation'&&parent==='chapter'&&!counters.chapter?'':'\\the'+parent+'.')+'\\arabic{'+name+'}';
    else format='\\arabic{'+name+'}';
  }
  return format;
}

export function applyCounterDeclaration(profile,counters,declaration){
  const {kind,value,starred}=declaration;
  let {key}=declaration;
  if(['setcounter','addtocounter','stepcounter','refstepcounter'].includes(kind)){
    const seen=new Set();
    while(Object.hasOwn(profile.aliases,key)){
      if(seen.has(key))return;
      seen.add(key);
      key=profile.aliases[key];
    }
  }
  // A starred reset changes the relationship but leaves even an implicit
  // class default (such as article's plain figure number) untouched.
  if(starred&&/^counterwith/.test(kind)&&profile.formats[key]===undefined){
    const defaults=profile.implicitParents??=new Map();
    if(!defaults.has(key))defaults.set(key,profile.resets[key]??null);
  }
  if(kind==='newcounter'){
    counters[key]=counters[key]??0;
    profile.resets[key]=value??null;
    profile.formats[key]=profile.formats[key]??'\\arabic{'+key+'}';
    return;
  }
  if(kind==='newaliascnt'){
    profile.aliases[key]=value;
    profile.formats[key]=counterFormat(value,counters,profile);
    return;
  }
  if(/newcommand/.test(kind)){
    if(key.startsWith('the'))profile.formats[key.slice(3)]=value;
    else if(key==='bookname')profile.names.book=value;
    else if(key==='appendixname')profile.names.appendix=value;
    else if(key==='chaptername')profile.names.chapter=value;
    else if(key==='partname')profile.names.part=value;
  }else if(['setcounter','addtocounter','stepcounter','refstepcounter'].includes(kind)){
    const depth=['secnumdepth','tocdepth','lofdepth','lotdepth'].includes(key);
    const target=depth?profile:counters;
    if(kind==='setcounter')target[key]=Number(value);
    else if(kind==='addtocounter')target[key]=(target[key]??0)+Number(value);
    else if(depth)target[key]++;
    else stepCounter(profile,counters,key);
    if(key==='lofdepth'||key==='lotdepth')profile[key+'Explicit']=true;
  }else if(kind==='counterwithout'){
    const others=profile.extraResets?.get(key);
    others?.delete(value);
    if((Object.hasOwn(profile.resets,key)?profile.resets[key]:defaultParents[key])===value){
      const next=others?.values().next().value??null;
      others?.delete(next);
      profile.resets[key]=next;
    }
    if(!starred)profile.formats[key]='\\arabic{'+key+'}';
  }else if(/within/.test(kind)){
    const old=Object.hasOwn(profile.resets,key)?profile.resets[key]:defaultParents[key];
    if(old&&old!==value){
      const extras=profile.extraResets??=new Map();
      if(!extras.has(key))extras.set(key,new Set());
      extras.get(key).add(old);
      extras.get(key).delete(value);
    }
    profile.resets[key]=value;
    if(!starred)profile.formats[key]='\\the'+value+'.\\arabic{'+key+'}';
  }
}
