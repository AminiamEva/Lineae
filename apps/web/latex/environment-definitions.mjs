import {sourceStructure, groupEnd, staticCommands} from './source-structure.mjs';
import {graphicsConfigurations, packageConfiguration} from './packages.mjs';

// Kernel environments are the ones LaTeX2e defines itself. A preamble
// \newenvironment/\renewenvironment of the same name still owns its meaning;
// the list exists only to classify names the document never defines.
const KERNEL_ENVIRONMENTS = new Set([
  'document', 'abstract', 'titlepage', 'center', 'flushleft', 'flushright',
  'quote', 'quotation', 'verse', 'enumerate', 'itemize', 'description',
  'list', 'trivlist', 'minipage', 'picture', 'tabular', 'tabular*', 'array',
  'figure', 'figure*', 'table', 'table*', 'samepage', 'sloppypar', 'lrbox',
  'thebibliography', 'verbatim', 'verbatim*', 'math', 'displaymath', 'equation',
  'eqnarray', 'eqnarray*', 'appendix', 'frontmatter', 'mainmatter', 'backmatter',
]);

// Environments contributed by packages, not by the kernel or this document.
// Keep this table to the packages in this audit; a package that is not loaded
// never grants an environment.
const PACKAGE_ENVIRONMENTS = new Map([
  ['verse', new Set(['altverse', 'patverse'])],
  ['setspace', new Set(['spacing', 'doublespace'])],
  ['fullwidth', new Set(['fullwidth'])],
  ['changepage', new Set(['adjustwidth','adjustwidth*'])],
  ['varwidth', new Set(['varwidth'])],
  ['tcolorbox', new Set(['tcolorbox', 'tcolorbox*'])],
  ['multicol', new Set(['multicols', 'multicols*'])],
  ['longtable', new Set(['longtable'])],
  ['tabularx', new Set(['tabularx'])],
  ['amsmath', new Set(['align', 'align*', 'alignat', 'alignat*', 'gather',
    'gather*', 'multline', 'multline*', 'flalign', 'flalign*', 'equation*',
    'split', 'cases', 'matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix',
    'Vmatrix'])],
  ['amsthm', new Set(['proof'])],
  ['appendix', new Set(['appendices','subappendices'])],
  ['textpos', new Set(['textblock','textblock*'])],
  // titling.sty owns titlingpage; memoir reimplements it in the class itself.
  ['titling', new Set(['titlingpage'])],
  ['rotating', new Set(['sideways','turn','rotate','sidewaysfigure','sidewaystable',
    'sidewaysfigure*','sidewaystable*'])],
  ['lscape', new Set(['landscape'])],
  ['pdflscape', new Set(['landscape'])],
  ['sidecap', new Set(['SCfigure','SCfigure*','SCtable','SCtable*'])],
  ['floatrow', new Set(['floatrow','subfloatrow','captionbeside','sidecaption'])],
]);

function skipTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}

function braced(source, index) {
  index = skipTrivia(source, index);
  if (source[index] !== '{') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function bracketed(source, index) {
  index = skipTrivia(source, index);
  if (source[index] !== '[') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function controlSequence(source, index) {
  const match = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(index));
  return match ? {value: match[0], end: index + match[0].length} : null;
}

function optionalChain(source, index, limit = 2) {
  const values = [];
  for (let i = 0; i < limit; i++) {
    const option = bracketed(source, index);
    if (!option) break;
    values.push(option.value);
    index = option.end;
  }
  return {values, index};
}

function firstLine(source) {
  return source.split(/[\r\n]/, 1)[0].trim();
}

// Parse the preamble only. The caller passes everything before
// \begin{document}; loaded class/style files are read through `readFile` and
// recurse so a project definition is attributed to the file that owns it.
// This is not a TeX expander: unknown commands are kept as raw definition
// source and never interpreted.
export function parseEnvironmentDefinitions(source, {
  origin = 'document', readFile = null, loaded = new Set(), depth = 0,
} = {}) {
  const definitions = new Map();
  const commands = new Map();
  const theorems = new Map();
  const floats = new Map();
  const columnTypes = new Map();
  let tabcolsep,extrarowheight,tabularxColumn,longtableCaptionWidth;
  const tableRegisters={};
  let cellBoxRedefined=false,gapedCells=false,cellGapes=null;
  const endDefs = new Map();
  const documentClasses = [];
  const packages = [];
  const loads = [];

  const record = (name, entry) => {
    if (!name) return;
    definitions.delete(name);
    definitions.set(name, entry);
  };

  let skipUntil = 0, preambleEnd=source.length;
  for (const token of sourceStructure(source)) {
    if (token.index < skipUntil) continue;
    if (token.topLevel && token.kind === 'begin' && /^\\begin\{document\}/.test(token.value)){
      preambleEnd=token.index;
      break;
    }
    if (token.kind !== 'command' && token.kind !== 'definition') continue;
    const name = token.value;
    // `definition` tokens already advanced past their replacement text.
    const after = token.index + token.value.length;

    if (name === '\\documentclass') {
      const options = optionalChain(source, after);
      const cls = braced(source, options.index);
      if (cls) {
        documentClasses.push({name: cls.value.trim(), options: options.values});
        if (readFile) loads.push({kind: 'class', name: cls.value.trim()});
        skipUntil = cls.end;
      }
      continue;
    }
    if (name === '\\usepackage' || name === '\\RequirePackage') {
      const options = optionalChain(source, after);
      const list = braced(source, options.index);
      if (list) {
        for (const item of list.value.split(',')) {
          const pkg = item.trim();
          if (!pkg) continue;
          packages.push({name: pkg, options: options.values});
          if (readFile) loads.push({kind: 'package', name: pkg});
        }
        skipUntil = list.end;
      }
      continue;
    }
    if (name === '\\newenvironment' || name === '\\renewenvironment' ||
        name === '\\provideenvironment' || name === '\\NewDocumentEnvironment' ||
        name === '\\RenewDocumentEnvironment') {
      const env = braced(source, after);
      if (!env) continue;
      let cursor = env.end, arity = [], begin = null, end = null;
      if (name.endsWith('DocumentEnvironment')) {
        const spec = braced(source, cursor);
        if (!spec) continue;
        cursor = spec.end;
      } else {
        const options = optionalChain(source, cursor);
        arity = options.values;
        cursor = options.index;
      }
      begin = braced(source, cursor);
      if (!begin) continue;
      end = braced(source, begin.end);
      if (!end) continue;
      skipUntil = end.end;
      record(env.value.trim(), {
        name: env.value.trim(), kind: 'environment', origin,
        declaration: name.slice(1), arity, begin: begin.value, end: end.value,
        source: source.slice(token.index, end.end),
      });
      continue;
    }
    if (name === '\\newtheorem') {
      // \newtheorem{name}[shared]{Printed title} or
      // \newtheorem{name}{Printed title}[within]. The shared counter and the
      // printed title are the theorem's semantics; a browser parser must not
      // invent a chapter/section heading from the environment name.
      let cursor = after;
      const starred = source[cursor] === '*';
      if (starred) cursor++;
      const env = braced(source, cursor);
      if (!env) continue;
      cursor = env.end;
      let shared = null, within = null;
      const sharedGroup = optionalChain(source, cursor, 1);
      if (sharedGroup.values.length) { shared = sharedGroup.values[0].trim(); cursor = sharedGroup.index; }
      const titleGroup = braced(source, cursor);
      if (!titleGroup) continue;
      cursor = titleGroup.end;
      const withinGroup = optionalChain(source, cursor, 1);
      if (withinGroup.values.length) within = withinGroup.values[0].trim();
      const endAt = withinGroup.values.length ? withinGroup.index : titleGroup.end;
      skipUntil = endAt;
      theorems.set(env.value.trim(), {
        name: env.value.trim(), kind: 'theorem', origin, starred,
        shared, within, title: titleGroup.value,
        source: source.slice(token.index, endAt),
      });
      continue;
    }
    if (name === '\\newboxedtheorem') {
      // clp1's generator creates a boxed environment and an optional counter
      // from literal arguments: \newboxedtheorem[opts]{name}{Printed title}{counter}.
      // Only the literal name is registered; the generated TikZ box remains
      // unmodelled, so importers keep the whole environment Raw.
      const options = optionalChain(source, after, 1);
      const env = braced(source, options.index);
      if (!env) continue;
      const title = braced(source, env.end);
      if (!title) continue;
      const counter = braced(source, title.end);
      if (!counter) continue;
      const envName = env.value.trim();
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(envName)) continue;
      skipUntil = counter.end;
      record(envName, {
        name: envName, kind: 'boxedtheorem', origin,
        options: options.values, title: title.value, shared: counter.value.trim(),
        source: source.slice(token.index, counter.end),
      });
      continue;
    }
    if (name === '\\newfloat') {
      // float.sty: \newfloat{type}{placement}{ext}[within]
      // memoir:    \newfloat[within]{type}{ext}{caption title}
      // The leading optional argument distinguishes the two owner files; the
      // declaration only registers its literal name, never a guessed float.
      const leading = optionalChain(source, after, 1);
      const first = braced(source, leading.index);
      const second = first && braced(source, first.end);
      const third = second && braced(source, second.end);
      if (!third) continue;
      const floatName = first.value.trim();
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(floatName)) continue;
      const signature = leading.values.length ? 'memoir' : 'float';
      let endAt = third.end, within = leading.values[0]?.trim() ?? null;
      let placement = null, extension = null, captionTitle = null;
      if (signature === 'memoir') {
        extension = second.value.trim();
        captionTitle = third.value;
      } else {
        placement = second.value.trim();
        extension = third.value.trim();
        const withinGroup = optionalChain(source, third.end, 1);
        if (withinGroup.values.length) { within = withinGroup.values[0].trim(); endAt = withinGroup.index; }
      }
      skipUntil = endAt;
      const literal = value => value===null || !/[\\#]/.test(String(value));
      const entry = {name: floatName, kind: 'float', origin, declaration: 'newfloat',
        signature, placement, extension, within, captionTitle,
        ...(![placement,extension,within].every(literal) && {opaque:true}),
        source: source.slice(token.index, endAt)};
      floats.set(floatName, entry);
      record(floatName, entry);
      continue;
    }
    if (name === '\\DeclareFloatingEnvironment') {
      // newfloat.sty declares the environment and its counter/list in one
      // command. Options stay source text; only a literal environment name is
      // registered, so a dynamic declaration remains unresolved.
      const options = optionalChain(source, after, 1);
      const env = braced(source, options.index);
      if (!env) continue;
      const floatName = env.value.trim();
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(floatName)) continue;
      skipUntil = env.end;
      const entry = {name: floatName, kind: 'float', origin,
        declaration: 'DeclareFloatingEnvironment',
        ...(options.values.length && {options: options.values}),
        ...(options.values.some(value => /[\\#]/.test(value)) && {opaque:true}),
        source: source.slice(token.index, env.end)};
      floats.set(floatName, entry);
      record(floatName, entry);
      continue;
    }
    if (name === '\\newtcolorbox' || name === '\\renewtcolorbox') {
      let cursor = after;
      const init = bracketed(source, cursor);
      if (init) cursor = init.end;
      const env = braced(source, cursor);
      if (!env) continue;
      const options = optionalChain(source, env.end);
      const config = braced(source, options.index);
      skipUntil = (config ?? options).end;
      record(env.value.trim(), {
        name: env.value.trim(), kind: 'tcolorbox', origin,
        declaration: name.slice(1), arity: options.values,
        begin: config?.value ?? '', end: '',
        source: source.slice(token.index, skipUntil),
      });
      continue;
    }
    if (/^\\(?:newcommand|providecommand|DeclareRobustCommand)$/.test(name)) {
      let cursor = after;
      if (source[cursor] === '*') cursor++;
      cursor = skipTrivia(source, cursor);
      let target = null;
      if (source[cursor] === '{') {
        const group = braced(source, cursor);
        if (group) {
          target = /^\s*\\([A-Za-z@]+)\s*$/.exec(group.value)?.[1];
          cursor = group.end;
        }
      } else {
        const command = controlSequence(source, cursor);
        if (command) {
          target = command.value.slice(1);
          cursor = command.end;
        }
      }
      if (!target) continue;
      const options = optionalChain(source, cursor, 1);
      const body = braced(source, options.index);
      if (!body) continue;
      skipUntil = body.end;
      commands.set(target, {
        name: target, kind: 'command', origin, arity: options.values,
        body: body.value, source: source.slice(token.index, body.end),
      });
      continue;
    }
    if (name === '\\def' || name === '\\gdef' || name === '\\edef' || name === '\\xdef') {
      const target = controlSequence(source, skipTrivia(source, after));
      if (!target) continue;
      const body = braced(source, target.end);
      if (!body) continue;
      skipUntil = body.end;
      const match = /^end([A-Za-z@]+)$/.exec(target.value.slice(1));
      if (match) endDefs.set(match[1], {
        name: match[1], kind: 'command', origin, body: body.value,
        source: source.slice(token.index, body.end),
      });
    }
  }

  for (const [name, command] of commands) {
    const end = endDefs.get(name);
    if (!end) continue;
    record(name, {
      name, kind: 'environment', origin, declaration: 'command',
      arity: command.arity, begin: command.body, end: end.body,
      source: command.source + end.source,
    });
  }

  for(const token of /\\(?:newcolumntype|tabcolsep|extrarowheight|tabularxcolumn|LTcapwidth|bigstrutjot|tablinesep|arraylinesep|extrarulesep|rotheadsize|dashlinedash|dashlinegap|hdashlinewidth|hdashlinegap|doublerulesep|arrayrulewidth|setcellgapes|makegapedcells|nomakegapedcells|makecell|theadfont|theadalign|cellalign|cellset|cellrotangle|ADLdrawingmode)\b/.test(source)
      ?staticCommands(source.slice(0,preambleEnd),{definitions:true}):[]){
    if(token.value==='\\setlength'){
      const target=braced(source,token.end);
      if(target?.value.trim()==='\\tabcolsep')tabcolsep=braced(source,target.end)?.value.trim()??null;
      if(target?.value.trim()==='\\extrarowheight')extrarowheight=braced(source,target.end)?.value.trim()??null;
      if(target?.value.trim()==='\\LTcapwidth')longtableCaptionWidth=braced(source,target.end)?.value.trim()??null;
      const name=target?.value.trim().slice(1);
      const register=({hdashlinewidth:'dashlinedash',hdashlinegap:'dashlinegap'})[name]??name;
      if(['bigstrutjot','tablinesep','arraylinesep','extrarulesep','rotheadsize','dashlinedash','dashlinegap',
        'doublerulesep','arrayrulewidth'].includes(register))
        tableRegisters[register]=braced(source,target.end)?.value.trim()??null;
    }
    if(token.value==='\\ADLdrawingmode')tableRegisters.ADLdrawingmode=braced(source,token.end)?.value.trim()??null;
    if(token.value==='\\renewcommand'){
      const target=braced(source,token.index+token.value.length);
      if(target?.value.trim()==='\\tabularxcolumn'){
        const options=optionalChain(source,target.end);
        tabularxColumn=options.values.length===1&&options.values[0]==='1'?braced(source,options.index)?.value??null:null;
      }
      if(/^\\(?:makecell|theadfont|theadalign|cellalign|cellset|cellrotangle)$/.test(target?.value.trim()))cellBoxRedefined=true;
    }
    if(token.value==='\\def'){
      const target=controlSequence(source,skipTrivia(source,token.index+token.value.length));
      if(target?.value==='\\tabularxcolumn'){
        const argument=/^\s*#1\s*/.exec(source.slice(target.end));
        tabularxColumn=argument?braced(source,target.end+argument[0].length)?.value??null:null;
      }
    }
    if(token.value==='\\makegapedcells'||token.value==='\\nomakegapedcells')gapedCells=token.value==='\\makegapedcells';
    if(token.value==='\\setcellgapes'){
      const options=optionalChain(source,token.end);
      const value=braced(source,options.index);
      cellGapes=value&&{sides:options.values[0]??'tb',size:value.value};
    }
    if(token.value!=='\\newcolumntype')continue;
    const column=braced(source,token.end);
    if(!column||!/^[A-Za-z]$/.test(column.value)||/[lcrpmbXwW]/.test(column.value))continue;
    const options=optionalChain(source,column.end,1),arity=options.values[0]??'0';
    const body=braced(source,options.index);
    if(body&&/^[0-9]$/.test(arity))columnTypes.set(column.value,{arity:Number(arity),body:body.value});
  }
  return {definitions, commands, theorems, floats, columnTypes, tabcolsep, extrarowheight, tabularxColumn, longtableCaptionWidth,
    tableRegisters,cellBoxRedefined,gapedCells,cellGapes,documentClasses,packages,loads};
}

function fileCandidates(load) {
  return load.kind === 'class'
    ? [load.name + '.cls', load.name + '.sty']
    : [load.name + '.sty'];
}

// Resolve preamble declarations through the project's own file reader. A
// missing file is not an error: the environment simply stays unresolved and
// the caller keeps Raw instead of guessing.
export function loadEnvironmentDefinitions(source, {readFile = null, maxDepth = 8, origin = 'document', engine = 'xelatex'} = {}) {
  const merged = {preamble: source, definitions: new Map(), commands: new Map(), theorems: new Map(), floats:new Map(),
    columnTypes:new Map(), tableRegisters:{}, documentClasses: [], packages: [], files: [],
    packageConfiguration: packageConfiguration(source, {engine}),
    graphics: graphicsConfigurations(source, {engine})};
  const visited = new Set();
  const visit = (text, origin, depth) => {
    const parsed = parseEnvironmentDefinitions(text, {origin, readFile, depth});
    for (const [name, entry] of parsed.definitions) merged.definitions.set(name, entry);
    for (const [name, entry] of parsed.commands) merged.commands.set(name, entry);
    for (const [name, entry] of parsed.theorems) merged.theorems.set(name, entry);
    for (const [name, entry] of parsed.floats) merged.floats.set(name, entry);
    for (const [name, entry] of parsed.columnTypes) merged.columnTypes.set(name,merged.columnTypes.has(name)?null:entry);
    if(parsed.tabcolsep!==undefined)merged.tabcolsep=merged.tabcolsep===undefined?parsed.tabcolsep:null;
    if(parsed.extrarowheight!==undefined)merged.extrarowheight=merged.extrarowheight===undefined?parsed.extrarowheight:null;
    if(parsed.tabularxColumn!==undefined)merged.tabularxColumn=merged.tabularxColumn===undefined?parsed.tabularxColumn:null;
    if(parsed.longtableCaptionWidth!==undefined)merged.longtableCaptionWidth=merged.longtableCaptionWidth===undefined?parsed.longtableCaptionWidth:null;
    for(const [name,value] of Object.entries(parsed.tableRegisters))
      merged.tableRegisters[name]=Object.hasOwn(merged.tableRegisters,name)?null:value;
    if(parsed.cellBoxRedefined)merged.cellBoxRedefined=true;
    if(parsed.gapedCells){merged.gapedCells=true;merged.cellGapes=parsed.cellGapes;}
    merged.documentClasses.push(...parsed.documentClasses);
    merged.packages.push(...parsed.packages);
    if (!readFile || depth >= maxDepth) return;
    for (const load of parsed.loads) {
      const key = load.kind + ':' + load.name;
      if (visited.has(key)) continue;
      visited.add(key);
      for (const candidate of fileCandidates(load)) {
        let content = null;
        try { content = readFile(candidate); } catch { content = null; }
        if (typeof content !== 'string') continue;
        merged.files.push(candidate);
        visit(content, candidate, depth + 1);
        break;
      }
    }
  };
  visit(source, origin, 0);
  return merged;
}

export function environmentOwner(name, loaded) {
  const definition = loaded?.definitions?.get(name);
  if (definition) {
    return {name, owner: 'document', origin: definition.origin, definition};
  }
  const theorem = loaded?.theorems?.get(name);
  if (theorem) {
    return {name, owner: 'document', origin: theorem.origin, theorem};
  }
  if (KERNEL_ENVIRONMENTS.has(name)) return {name, owner: 'kernel'};
  for (const pkg of loaded?.packages ?? []) {
    if (PACKAGE_ENVIRONMENTS.get(pkg.name)?.has(name)) {
      return {name, owner: 'package', package: pkg.name};
    }
  }
  return {name, owner: 'unresolved'};
}

// The environments this block must distinguish even when the name suggests a
// kernel meaning. `definitionMatters` forces the caller to look at the actual
// begin/end code instead of trusting the name alone.
export const AUDIT_ENVIRONMENTS = new Map([
  ['minipage*', {kernel: false, definitionMatters: true}],
  ['fullpage', {kernel: false, definitionMatters: true}],
  ['center*', {kernel: false, definitionMatters: true}],
  ['tightcenter', {kernel: false, definitionMatters: true}],
  ['doubleline', {kernel: false, definitionMatters: true}],
  ['blue', {kernel: false, definitionMatters: true}],
  ['green', {kernel: false, definitionMatters: true}],
  ['orange', {kernel: false, definitionMatters: true}],
  ['red', {kernel: false, definitionMatters: true}],
  ['yellow', {kernel: false, definitionMatters: true}],
]);

export {KERNEL_ENVIRONMENTS, PACKAGE_ENVIRONMENTS};
