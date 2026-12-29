import {refreshedLiteralProfile} from '../typesetting/paragraph-layout.js';
import {Plugin, PluginKey} from '@tiptap/pm/state';
import {Decoration, DecorationSet} from '@tiptap/pm/view';

const aliases = {js:'javascript',ts:'typescript',py:'python','c++':'cpp','c#':'csharp',cs:'csharp',
  bash:'shellscript',sh:'shellscript',shell:'shellscript',tex:'latex',md:'markdown',yml:'yaml'};
const languages = new Set('c cpp csharp css dart dockerfile elixir erlang go haskell html ini java javascript json jsonc kotlin latex less lua makefile markdown perl php python r ruby rust sass scala scss shellscript sql swift toml typescript vue xml yaml zig'.split(' '));
export const codeFenceLanguages = new Set([...languages,...Object.keys(aliases),'plaintext','text','txt']);
export function codeLanguage(value) {
  const name=String(value??'').trim().toLowerCase();
  const language=aliases[name]??name;
  return languages.has(language)?language:null;
}

let engine, loading;
function loadHighlighter() {
  // Keep the offline grammar bundle out of the application's startup path.
  return loading??=import(new URL('./code-highlighter.mjs',import.meta.url).href)
    .then(module=>{engine=module;return module;});
}

const key=new PluginKey('codeHighlight');
function mintedLineNumbers(node,pos,layout,result) {
  if (layout.numbers==='none') return;
  let number=layout.firstnumber;
  let offset=0;
  const breaks=node.textContent.matchAll(/\r\n?|\n/g);
  for (;;) {
    const label=String(number);
    if (number%layout.stepnumber===0) {
      result.push(Decoration.widget(pos+1+offset,()=>{
        const span=document.createElement('span');
        span.className='minted-line-number';
        span.dataset.number=label;
        span.setAttribute('aria-hidden','true');
        return span;
      },{side:-1,key:'minted-line-'+label,ignoreSelection:true}));
    }
    const next=breaks.next().value;
    if (!next) break;
    offset=next.index+next[0].length;
    number++;
  }
}

export function codeHighlightPlugin() {
  const cache=new WeakMap();
  const listingCache=new WeakMap();
  function decorations(doc) {
    const result=[];
    doc.descendants((node,pos)=>{
      if(node.type.name!=='codeBlock')return;
      const profile=node.attrs.listingProfile;
      if(profile?.kind==='minted'&&profile.layout)mintedLineNumbers(node,pos,profile.layout,result);
      const profileLanguage=String(profile?.language??'').toLowerCase();
      const nodeLanguage=String(node.attrs.language??'').toLowerCase();
      const listingMatches=!nodeLanguage||!profileLanguage||nodeLanguage===profileLanguage;
      const language=codeLanguage(node.attrs.language);
      // Keep the live editor grammar for plain listings. TeX-authored styles
      // and token definitions still take precedence when the listing uses them.
      if(profile?.structured&&listingMatches&&Array.isArray(profile.tokens)&&
          (!profile.useEditorHighlighting||!language)){
        const preamble=doc.attrs.layoutPreamble??'';
        let current=listingCache.get(node);
        if(current?.preamble!==preamble){
          current={preamble,profile:refreshedLiteralProfile(node,profile,preamble)};
          listingCache.set(node,current);
        }
        const basic=current.profile.styles?.basic;
        for(const token of current.profile.tokens){
          if(!['keyword','identifier','comment','string','texcs','directive'].includes(token.type))continue;
          const style=current.profile.styles?.[token.styleSlot]??basic;
          if(!style)continue;
          const parts=[];
          if(basic&&style.color!==basic.color)parts.push('color:'+style.color);
          if(basic&&style.family!==basic.family)parts.push('font-family:'+style.css.cssFontFamily);
          if(basic&&style.weight!==basic.weight)parts.push('font-weight:'+style.css.fontWeight);
          if(basic&&style.shape!==basic.shape)parts.push('font-style:'+style.css.fontStyle);
          if(basic&&style.variant!==basic.variant)parts.push('font-variant:'+style.css.fontVariant);
          if(basic&&style.sizePt!==basic.sizePt)parts.push('font-size:'+style.css.fontSize);
          if(style.uppercase)parts.push('text-transform:uppercase');
          result.push(Decoration.inline(pos+1+token.from,pos+1+token.to,
            {class:'code-token code-token-'+token.type,style:parts.join(';')}));
        }
        return false;
      }
      if(!language||!engine)return false;
      let tokens=cache.get(node);
      if(!tokens){tokens=engine.highlightCode(node.textContent,language);cache.set(node,tokens);}
      for(const token of tokens)result.push(Decoration.inline(pos+1+token.from,pos+1+token.to,
        {class:'code-token',style:token.style}));
      return false;
    });;
    return DecorationSet.create(doc,result);
  }
  return new Plugin({
    key,
    // A column-zero terminator would turn the remaining pasted text into
    // executable TeX. Inspect only the blocks touched by this transaction.
    filterTransaction(tr) {
      const range=tr.changedRange();
      if (!range) return true;
      const {from,to}=range;
      let safe=true;
      tr.doc.nodesBetween(from,to,node=>{
        if (node.type.name!=='codeBlock') return;
        if (node.attrs.listingProfile?.kind==='minted' && /^\\end\{minted\}[ \t]*$/m.test(node.textContent)) safe=false;
        return false;
      });
      return safe;
    },
    state:{
      init:(_,state)=>decorations(state.doc),
      apply:(tr,previous,oldState,state)=>tr.docChanged||tr.getMeta(key)?decorations(state.doc):previous,
    },
    props:{decorations:state=>key.getState(state)},
    view(view) {
      let destroyed=false,requested=false;
      function update() {
        if(engine||requested)return;
        let needed=false;
        view.state.doc.descendants(node=>{
          if(node.type.name==='codeBlock'){needed ||= !!codeLanguage(node.attrs.language);return false;}
        });
        if(!needed)return;
        requested=true;
        loadHighlighter().then(()=>{
          if(!destroyed)view.dispatch(view.state.tr.setMeta(key,true).setMeta('addToHistory',false));
        }).catch(error=>console.error('Code highlighting unavailable',error));
      }
      update();
      return {update,destroy(){destroyed=true;}};
    },
  });
}

// Preserve native textarea selection, IME and undo. Only the aria-hidden paint
// layer is rebuilt; input.value remains the authoritative content.
export function highlightCodeInput(input, language) {
  language=codeLanguage(language);
  if(!language)return ()=>{};
  const wrapper=document.createElement('div');
  wrapper.className='code-input';
  const paint=document.createElement('pre');
  paint.setAttribute('aria-hidden','true');
  input.before(wrapper);
  wrapper.append(paint,input);
  let disposed=false;
  function syncScroll(){paint.scrollTop=input.scrollTop;paint.scrollLeft=input.scrollLeft;}
  function render() {
    if(disposed||!engine)return;
    const text=input.value,fragment=document.createDocumentFragment();
    let end=0;
    for(const token of engine.highlightCode(text,language)){
      fragment.append(text.slice(end,token.from));
      const span=document.createElement('span');
      span.className='code-token';span.style.cssText=token.style;
      span.textContent=text.slice(token.from,token.to);fragment.append(span);
      end=token.to;
    }
    fragment.append(text.slice(end)+'\n');
    paint.replaceChildren(fragment);
    wrapper.classList.add('highlighted');
    syncScroll();
  }
  input.addEventListener('input',render);
  input.addEventListener('scroll',syncScroll);
  loadHighlighter().then(render).catch(error=>console.error('Code highlighting unavailable',error));
  return ()=>{disposed=true;input.removeEventListener('input',render);input.removeEventListener('scroll',syncScroll);};
}

// Preserve UTF-16 positions while examining punctuation outside strings and
// line comments. This also works before the offline grammar has loaded.
export function codeStructure(text,language) {
  const comment = ['python','yaml','shellscript','ruby','r','perl','toml','makefile','dockerfile'].includes(language) ? '#' :
    ['sql','lua','haskell'].includes(language) ? '--' :
    ['latex','erlang'].includes(language) ? '%' : '//';
  const backticks=['javascript','typescript','shellscript','go','vue'].includes(language);
  let quote='',lineComment=false,blockComment=false,result='';
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='\r'||ch==='\n'){
      lineComment=false;
      if(quote!=='\x60'&&quote.length===1)quote='';
      result+=ch;
    }else if(lineComment) result+=' ';
    else if(blockComment){
      if(text.startsWith('*/',i)){blockComment=false;i++;result+='  ';}
      else result+=' ';
    }else if(quote){
      result+=' ';
      if(ch==='\\' && i+1<text.length && !/[\r\n]/.test(text[i+1])){i++;result+=' ';}
      else if(text.startsWith(quote,i)){
        result+=' '.repeat(quote.length-1);i+=quote.length-1;quote='';
      }
    }else if(text.startsWith(comment,i)){lineComment=true;result+=' ';}
    else if(comment==='//'&&text.startsWith('/*',i)){blockComment=true;i++;result+='  ';}
    else if(language==='python'&&(ch==='"'||ch==="'")&&text.startsWith(ch.repeat(3),i)){
      quote=ch.repeat(3);i+=2;result+='   ';
    }else if(ch==='"'||ch==="'"||backticks&&ch==='\x60'){quote=ch;result+=' ';}
    else result+=ch;
  }
  return {code:result,literal:!!quote||lineComment||blockComment};
}

export function inCodeLiteral(text,offset,language) {
  if(!language)return false;
  if(engine?.inLiteral)return engine.inLiteral(text,offset,language);
  // The first keystrokes can precede the offline grammar bundle.
  return codeStructure(text.slice(Math.max(0,offset-32000),offset),language).literal;
}

export function codeBracketMatch(text,position,label) {
  const language=codeLanguage(label);
  return language&&engine?.bracketMatch?.(text,position,language);
}
