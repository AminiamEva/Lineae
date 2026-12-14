// Shiki 4.6.1 uses VS Code's TextMate grammars and Oniguruma tokenizer.
// See assets/licenses/code-highlighting.txt for upstream notices.
import {createHighlighterCore} from 'shiki/core';
import {createOnigurumaEngine} from 'shiki/engine/oniguruma';
import wasm from 'shiki/wasm';
import light from 'shiki/themes/light-plus.mjs';
import dark from 'shiki/themes/dark-plus.mjs';
import c from 'shiki/langs/c.mjs';
import cpp from 'shiki/langs/cpp.mjs';
import csharp from 'shiki/langs/csharp.mjs';
import css from 'shiki/langs/css.mjs';
import dart from 'shiki/langs/dart.mjs';
import dockerfile from 'shiki/langs/dockerfile.mjs';
import elixir from 'shiki/langs/elixir.mjs';
import erlang from 'shiki/langs/erlang.mjs';
import go from 'shiki/langs/go.mjs';
import haskell from 'shiki/langs/haskell.mjs';
import html from 'shiki/langs/html.mjs';
import ini from 'shiki/langs/ini.mjs';
import java from 'shiki/langs/java.mjs';
import javascript from 'shiki/langs/javascript.mjs';
import json from 'shiki/langs/json.mjs';
import jsonc from 'shiki/langs/jsonc.mjs';
import kotlin from 'shiki/langs/kotlin.mjs';
import latex from 'shiki/langs/latex.mjs';
import less from 'shiki/langs/less.mjs';
import lua from 'shiki/langs/lua.mjs';
import makefile from 'shiki/langs/makefile.mjs';
import markdown from 'shiki/langs/markdown.mjs';
import perl from 'shiki/langs/perl.mjs';
import php from 'shiki/langs/php.mjs';
import python from 'shiki/langs/python.mjs';
import r from 'shiki/langs/r.mjs';
import ruby from 'shiki/langs/ruby.mjs';
import rust from 'shiki/langs/rust.mjs';
import sass from 'shiki/langs/sass.mjs';
import scala from 'shiki/langs/scala.mjs';
import scss from 'shiki/langs/scss.mjs';
import shellscript from 'shiki/langs/shellscript.mjs';
import sql from 'shiki/langs/sql.mjs';
import swift from 'shiki/langs/swift.mjs';
import toml from 'shiki/langs/toml.mjs';
import typescript from 'shiki/langs/typescript.mjs';
import vue from 'shiki/langs/vue.mjs';
import xml from 'shiki/langs/xml.mjs';
import yaml from 'shiki/langs/yaml.mjs';
import zig from 'shiki/langs/zig.mjs';

const highlighter = await createHighlighterCore({
  themes:[light,dark],
  langs:[c,cpp,csharp,css,dart,dockerfile,elixir,erlang,go,haskell,html,ini,java,javascript,json,jsonc,
    kotlin,latex,less,lua,makefile,markdown,perl,php,python,r,ruby,rust,sass,scala,scss,shellscript,sql,
    swift,toml,typescript,vue,xml,yaml,zig],
  engine:createOnigurumaEngine(wasm),
});

export function highlightCode(text, language) {
  if (!highlighter.getLoadedLanguages().includes(language)) return [];
  return highlighter.codeToTokensWithThemes(text, {
    lang:language, themes:{light:'light-plus',dark:'dark-plus'},
  }).flat().filter(token=>token.content.length).map(token=>{
    const {light,dark}=token.variants;
    // Light+ and Dark+ use identical font-style rules (notably for Markdown).
    const flags=Math.max(0,light.fontStyle??0);
    const font=(flags&1?';font-style:italic':'')+(flags&2?';font-weight:bold':'');
    const decoration=[flags&4?'underline':'',flags&8?'line-through':''].filter(Boolean).join(' ');
    return {
      from:token.offset, to:token.offset+token.content.length,
      // Both themes travel with each token; switching appearance needs no reparse.
      style:`color:light-dark(${light.color},${dark.color})`+font+(decoration?`;text-decoration:${decoration}`:''),
    };
  });
}
