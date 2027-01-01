import {LUA_CTEX_FONTSET} from '../latex/ctex-source.mjs';

// The shipped editor has the Han coverage of its Fandol faces. Hosts
// without that information must not guess which glyphs to replace.
const coverage=typeof LINEAE_FANDOL_HAN==='string'?LINEAE_FANDOL_HAN:'';
export function missingHan(covered){
  const present=new Uint8Array(0xa000);
  for(const c of covered)present[c.charCodeAt(0)]=1;
  return source=>{
    let chars;
    for(let i=0;i<source.length;i++){
      const n=source.codePointAt(i);
      if(n>0xffff)i++;
      if((n>=0x3400&&n<=0x4dbf||n>=0x4e00&&n<=0x9fff)&&!present[n]||n>=0x20000&&n<=0x2a6df)
        (chars??=new Set()).add(n);
    }
    return chars;
  };
}
const missing=coverage&&missingHan(coverage);

// Limit substitutions to the editor's stock CTeX policy. Class options,
// imported font declarations, custom macros and project preambles can
// select a different face, including for only part of the document.
function stockFonts(preamble){
  const stock=preamble.includes(LUA_CTEX_FONTSET);
  const rest=preamble.replace(LUA_CTEX_FONTSET,'');
  const cls=/^\s*\\documentclass(?:\[([a-zA-Z0-9=, ]*)\])?\{(article|ctexart|ctexbook|ctexrep)\}/.exec(rest);
  if(!cls||/\bfontset\s*=\s*(?!fandol\b)/.test(cls[1]))return false;
  if(cls[2]==='article'&&!(stock&&/\\usepackage\[UTF8(?:,scheme=plain)?\]\{ctex\}/.test(rest)))return false;
  return !rest.slice(cls[0].length).replace(/\\usepackage(?:\[[^\]\\{}%]*\])?\{(?:geometry|amsmath|amssymb|indentfirst|ctex|graphicx|xcolor)\}/g,'').trim()&&
    !/\\usepackage\[[^\]]*fontset\s*=\s*(?!fandol\b)/.test(rest);
}

// Probe fonts inside the typesetter, not through browser font substitution.
// LuaTeX-ja needs actual alternate CJK families, not luaotfload glyph
// substitution (which omits the Japanese font metric for the new nodes).
function supplement(chars,xe){
  const basic=[],extension=[];
  for(const n of chars){
    (n<=0xffff?basic:extension).push('"'+n.toString(16).toUpperCase());
  }
  const set=fonts=>['rm','sf','tt'].map(name=>
    '\\setCJKfallbackfamilyfont{\\CJK'+name+'default}{'+fonts+'}').join('');
  const add=(font,list)=>['main','sans','mono'].map(name=>
    '\\setCJK'+name+'font[CharRange={'+list.join(',')+'}]{'+font+'}').join('');
  const ifFont=(font,yes,no='')=>'\\IfFontExistsTF{'+font+'}{'+yes+'}{'+no+'}';
  const alternate=(font,list)=>xe?set(font):add(font,list);
  const body=basic.length?ifFont('SimSun',alternate('SimSun',basic),
    ifFont('Songti SC',alternate('Songti SC',basic),ifFont('Noto Serif CJK SC',alternate('Noto Serif CJK SC',basic)))):'';
  if(!extension.length)return xe?'\\xeCJKsetup{AutoFallBack=true}'+body:body;
  if(!xe)return body+ifFont('SimSun-ExtB',add('SimSun-ExtB',extension),
    ifFont('HanaMinB',add('HanaMinB',extension),ifFont('Hiragino Mincho ProN',add('Hiragino Mincho ProN',extension))));
  const pair=(primary,extra)=>basic.length?ifFont(primary,set(primary+','+extra),set(extra)):set(extra);
  return '\\xeCJKsetup{AutoFallBack=true}'+ifFont('SimSun-ExtB',pair('SimSun','SimSun-ExtB'),
    ifFont('HanaMinB',pair('Noto Serif CJK SC','HanaMinB'),ifFont('Hiragino Mincho ProN',pair('Songti SC','Hiragino Mincho ProN'),body)));
}

export function cjkFallback(source,xe,collect=missing){
  if(!collect)return;
  const chars=collect(source);
  if(!chars)return;
  const at=source.indexOf('\\begin{document}');
  if(at<0||!stockFonts(source.slice(0,at)))return;
  const insert=supplement(chars,xe);
  // The injected bytes are ASCII. The Xe probe appends the page hook at
  // this exact position. Lua spans count UTF-8 bytes rather than JS units.
  const encoder=new TextEncoder(),limit=2*1024*1024;
  if(source.length*3+insert.length>limit&&encoder.encode(source).length+insert.length>limit)return;
  return {
    stage:text=>text.slice(0,at)+insert+text.slice(at),
    restore(spans){
      const bytes=encoder.encode(source.slice(0,at)).length;
      const original=n=>n<=bytes?n:Math.max(bytes,n-insert.length);
      return spans.map(span=>span.range?{...span,range:{...span.range,
        start:original(span.range.start),end:original(span.range.end)}}:span);
    }
  };
}
