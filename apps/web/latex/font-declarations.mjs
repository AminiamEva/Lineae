import {groupEnd, sourceStructure} from './source-structure.mjs';

const declarations = new Set(['setmainfont','setsansfont','setmonofont','setCJKmainfont','setCJKsansfont','setCJKmonofont','setmainjfont','defaultfontfeatures','fontspec']);
// Declarations that also name a family: \setCJKfamilyfont{family}[opts]{font},
// \newCJKfontfamily[opts]\cmd[opts]{font}, \newfontfamily\cmd[opts]{font}[opts].
const familyDeclarations = new Set(['setCJKfamilyfont','newCJKfontfamily','newfontfamily']);
const engines = new Map([['\\ifXeTeX','xelatex'],['\\ifLuaTeX','lualatex'],['\\ifxetex','xelatex'],['\\ifluatex','lualatex']]);

// Top-level commands in an active engine branch, before \begin{document}.
// Unknown conditionals keep both branches in the source but yield nothing.
function* activeCommands(source, engine) {
  const branches = [];
  for (const {kind, topLevel, value, end} of sourceStructure(source)) {
    if (kind === 'begin' && value === '\\begin{document}') break;
    if (kind !== 'command' || !topLevel) continue;
    if (/^\\if/.test(value) && value !== '\\ifthenelse') {
      branches.push(engines.has(value) ? engines.get(value) === engine : null);
      continue;
    }
    if (value === '\\else' && branches.length) {
      if (branches.at(-1) !== null) branches[branches.length-1] = !branches.at(-1);
      continue;
    }
    if (value === '\\fi') { branches.pop(); continue; }
    if (branches.some(active => !active)) continue;
    yield {command: value.slice(1), end};
  }
}

function argumentAt(source, pos, open) {
  while (/\s/.test(source[pos] ?? 'x')) pos++;
  if (source[pos] !== open) return null;
  const next = groupEnd(source,pos);
  if (next < 0) return null;
  return {text: source.slice(pos+1,next-1).trim(), end: next};
}

// Only literal, top-level declarations in an active engine branch. Keep the
// original fontspec name (including its file extension) and balanced options.
export function fontspecDeclarations(source, engine) {
  const result = [];
  for (const {command, end} of activeCommands(source, engine)) {
    if (!declarations.has(command) && !familyDeclarations.has(command)) continue;
    let pos = end;
    function argument(open) {
      const found = argumentAt(source, pos, open);
      if (!found) return null;
      pos = found.end;
      return found.text;
    }
    // The control sequence argument of \newfontfamily / \newCJKfontfamily.
    function controlSequence() {
      const braced = argument('{');
      if (braced !== null) return braced.startsWith('\\') ? braced.slice(1).trim() : null;
      while (/\s/.test(source[pos] ?? 'x')) pos++;
      const match = /^\\(?:[A-Za-z]+|.)/.exec(source.slice(pos));
      if (!match) return null;
      pos += match[0].length;
      return match[0].slice(1);
    }
    if (familyDeclarations.has(command)) {
      let family, before, name, after;
      if (command === 'setCJKfamilyfont') {
        family = argument('{');
        before = argument('[');
        name = argument('{');
        after = argument('[');
      } else if (command === 'newCJKfontfamily') {
        before = argument('[');
        family = controlSequence();
        before = [before, argument('[')].filter(Boolean).join(',');
        name = argument('{');
      } else {
        family = controlSequence();
        before = argument('[');
        name = argument('{');
        after = argument('[');
      }
      if (family && name !== null) result.push({command,family,name,options:[before,after].filter(Boolean).join(',')});
      continue;
    }
    const before = argument('['), name = argument('{');
    if (name !== null) result.push({command,name,options:[before,argument('[')].filter(Boolean).join(',')});
  }
  return result;
}

const mathPackages = new Set(['unicode-math','mathspec','stix2']);

// Literal math font setup: the packages that replace the default math faces,
// their raw options (P1062 slash-delimiter/nabla) and \setmathfont /
// \setmathsfont face names. mathspec and unicode-math keep separate semantics.
export function mathFontDeclaration(source, engine) {
  const result = [];
  for (const {command, end} of activeCommands(source, engine)) {
    let pos = end;
    function argument(open) {
      const found = argumentAt(source, pos, open);
      if (!found) return null;
      pos = found.end;
      return found.text;
    }
    if (command === 'usepackage' || command === 'RequirePackage') {
      const options = argument('[') ?? '';
      const names = argument('{');
      if (names === null) continue;
      for (const name of names.split(',').map(name => name.trim())) {
        if (mathPackages.has(name)) result.push({kind:'package', name, options});
      }
      continue;
    }
    if (command === 'setmathfont' || command === 'setmathsfont') {
      // mathspec also takes a parenthesized set: \setmathsfont(Digits,Latin)[opts]{name}.
      while (/\s/.test(source[pos] ?? 'x')) pos++;
      if (source[pos] === '(') {
        const close = source.indexOf(')', pos);
        if (close < 0) continue;
        pos = close + 1;
      }
      const before = argument('['), name = argument('{');
      if (name === null) continue;
      const after = argument('[');
      result.push({kind:'face', command, name, options:[before,after].filter(Boolean).join(',')});
    }
  }
  return result;
}
