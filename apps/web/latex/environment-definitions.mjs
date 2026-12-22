import {documentCommandSignature} from './command-signature.mjs';
import {sourceStructure, groupEnd, staticCommands} from './source-structure.mjs';
import {graphicsConfigurations, packageConfiguration} from './packages.mjs';
import {parseEnumitemDeclarations} from './list-numbering.mjs';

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
  // contract.sty:331 defines the contract environment in the package itself.
  ['contract', new Set(['contract'])],
  // titling.sty owns titlingpage; memoir reimplements it in the class itself.
  ['titling', new Set(['titlingpage'])],
  ['rotating', new Set(['sideways','turn','rotate','sidewaysfigure','sidewaystable',
    'sidewaysfigure*','sidewaystable*'])],
  ['lscape', new Set(['landscape'])],
  ['pdflscape', new Set(['landscape'])],
  ['sidecap', new Set(['SCfigure','SCfigure*','SCtable','SCtable*','wide'])],
  ['floatrow', new Set(['floatrow','subfloatrow','captionbeside','sidecaption'])],
  ['threeparttable', new Set(['threeparttable','tablenotes'])],
  ['tabu', new Set(['tabu','longtabu'])],
  // 2C list packages. A package that is not loaded grants none of these names.
  ['mdwlist', new Set(['itemize*','enumerate*','description*'])],
  ['paralist', new Set(['compactitem','compactenum','asparaenum','inparaenum'])],
  ['pifont', new Set(['dinglist','dingautolist','Pilist','Piautolist'])],
  ['probsoln', new Set(['textenum'])],
  ['biblatex', new Set(['refsection', 'refsegment'])],
  ['amsrefs', new Set(['bibdiv', 'biblist'])],
  ['acronym', new Set(['acronym'])],
  ['glossaries', new Set(['theglossary'])],
  ['glossaries-extra', new Set(['theglossary'])],
]);

// Some package environments only exist when the package was loaded with one of
// these options (enumitem's inline lists are the clearest case). Option names
// are compared literally; the declaration's option spelling is never rewritten.
const OPTION_PACKAGE_ENVIRONMENTS = new Map([
  ['enumitem', new Map([
    ['inline', new Set(['enumerate*','itemize*','description*'])],
  ])],
]);

// Document-class environments that are only valid when the matching class is
// actually declared. They are reported as class-owned, never as kernel names,
// and packages such as europasscv-bibliography only extend that class context.
const CLASS_ENVIRONMENTS = new Map([
  ['europasscv', new Set(['europasscv', 'ecvitemize', 'ecvenumerate'])],
  // beamer defines these in its class files (beamerbaseframecomponents.sty,
  // beamerbaselocalstructure.sty, beamerbasecolor.sty) whenever the class runs.
  ['beamer', new Set(['frame', 'block', 'alertblock', 'exampleblock',
    'columns', 'column', 'beamercolorbox'])],
]);
const CLASS_SCOPED_PACKAGES = new Map([
  ['europasscv-bibliography', 'europasscv'],
]);

// article/report/book and their size/ctex variants define \newenvironment{theindex}.
// memoir reimplements theindex in the class file, so it stays outside the
// standard provider boundary and is kept Raw when the document does not
// redefine or load an index package.
const INDEX_STANDARD_CLASSES = new Set([
  'article', 'report', 'book',
  'extarticle', 'extreport', 'extbook',
  'ctexart', 'ctexrep', 'ctexbook',
]);
const INDEX_PACKAGES = new Set(['makeidx', 'index', 'imakeidx']);
const IMAKEIDX_OPTIONS = new Set([
  'xindy', 'texindy', 'truexindy', 'makeindex', 'noautomatic',
  'nonewpage', 'splitindex', 'original', 'quiet',
]);

function indexPackageState(loaded, pkg) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === pkg.name);
  const options = entry?.loads?.[0]?.options ?? entry?.options ?? [];
  const opaque = Boolean(entry?.opaque || entry?.loads?.some(load => load.opaque));
  const placeholder = options.some(option =>
    option?.key === '...' || option?.semantic === '...' ||
    String(option?.value ?? '').trim() === '...');
  if (placeholder || opaque) return {executable: false, original: false, options};
  if (pkg.name === 'makeidx' || pkg.name === 'index') {
    return {executable: options.length === 0, original: false, options};
  }
  const valid = options.every(option => {
    const key = String(option?.key ?? option?.semantic ?? '').toLowerCase();
    const semantic = option?.semantic == null ? key : String(option.semantic).toLowerCase();
    return option?.value == null && IMAKEIDX_OPTIONS.has(key) && IMAKEIDX_OPTIONS.has(semantic);
  });
  const original = options.some(option => {
    const key = String(option?.key ?? option?.semantic ?? '').toLowerCase();
    const semantic = option?.semantic == null ? key : String(option.semantic).toLowerCase();
    return key === 'original' || semantic === 'original';
  });
  return {executable: valid, original, options};
}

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

// tabu's \tabulinesep and \extrarowsep are assignment macros, not dimensions:
// \extrarowsep=1mm sets both height and depth, while ^ and _ select one side.
function readTabuSpacing(source, index) {
  let cursor = skipTrivia(source, index);
  if (source[cursor] !== '=') return null;
  cursor = skipTrivia(source, cursor + 1);
  const values = {};
  let marker = null, found = false;
  for (;;) {
    if (source[cursor] === '^' || source[cursor] === '_') {
      marker = source[cursor++];
      cursor = skipTrivia(source, cursor);
    }
    const dimension = /^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|px|cm|mm|in|em|ex)/.exec(source.slice(cursor));
    if (!dimension) return null;
    values[marker ?? 'both'] = dimension[0];
    marker = null;
    found = true;
    cursor = skipTrivia(source, cursor + dimension[0].length);
    if (source[cursor] !== '^' && source[cursor] !== '_') break;
  }
  return found ? values : null;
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
  const commandDeclarations = [];
  const theorems = new Map();
  const floats = new Map();
  const columnTypes = new Map();
  let tabcolsep,extrarowheight,tabularxColumn,longtableCaptionWidth,tabuSpacing;
  const tableRegisters={};
  let cellBoxRedefined=false,gapedCells=false,cellGapes=null;
  const endDefs = new Map();
  const tcolorboxEnvironments = new Set();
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
          packages.push({name: pkg, options: options.values, origin});
          if (readFile) loads.push({kind: 'package', name: pkg});
        }
        skipUntil = list.end;
      }
      continue;
    }
    if (name === '\\newlist' || name === '\\renewlist') {
      // enumitem: \newlist{name}{base}{maxdepth}. The base is another
      // environment name, so a wrapper such as \newenvironment{items}
      // around jhitems can be followed to the real list semantics. The
      // declaration is source kept; no option or label is interpreted here.
      const env = braced(source, after);
      const base = env && braced(source, env.end);
      const depth = base && braced(source, base.end);
      if (!depth) continue;
      const envName = env.value.trim();
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(envName)) continue;
      skipUntil = depth.end;
      record(envName, {
        name: envName, kind: 'list', origin, declaration: name.slice(1),
        base: base.value.trim(), depth: depth.value.trim(),
        source: source.slice(token.index, depth.end),
      });
      continue;
    }
    if (name === '\\newenvironment' || name === '\\renewenvironment' ||
        name === '\\provideenvironment' || /^\\(?:New|Renew|Provide|Declare)DocumentEnvironment$/.test(name)) {
      let envCursor = after;
      if (source[envCursor] === '*') envCursor = skipTrivia(source, envCursor + 1);
      const env = braced(source, envCursor);
      if (!env) continue;
      let cursor = env.end, arity = [], slots, begin = null, end = null;
      if (name.endsWith('DocumentEnvironment')) {
        const spec = braced(source, cursor);
        if (!spec) continue;
        cursor = spec.end;
        slots = documentCommandSignature(spec.value);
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
      const envName = env.value.trim();
      // A dynamic environment name cannot be resolved statically; keep the
      // source so the caller leaves the environment Raw instead of guessing.
      if (!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(envName)) continue;
      record(envName, {
        name: envName, kind: 'environment', origin,
        declaration: name.slice(1), arity, slots, begin: begin.value, end: end.value,
        source: source.slice(token.index, end.end), from: token.index,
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
    if (name === '\\tcolorboxenvironment') {
      // tcolorbox wraps an existing environment in a box; the environment keeps
      // its own item/list semantics. The tcolorbox renderer is not modelled in
      // this step, so the target is recorded only to reject the name.
      const env = braced(source, after);
      if (!env) continue;
      const options = braced(source, env.end);
      if (!options) continue;
      skipUntil = options.end;
      tcolorboxEnvironments.add(env.value.trim());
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
    if (/^\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator)$/.test(name)) {
      let cursor = after;
      const starred = source[cursor] === '*';
      const operator = name === '\\DeclareMathOperator';
      if (starred) cursor++;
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
      const options = optionalChain(source, cursor, operator ? 0 : 2);
      const body = braced(source, options.index);
      if (!body) continue;
      skipUntil = body.end;
      const command = {
        name: target, kind: 'command', origin, arity: options.values,
        declaration: name.slice(1), operator, starred, body: body.value,
        source: source.slice(token.index, body.end), from: token.index, to: body.end,
        bodyFrom: body.end - body.value.length - 1, bodyTo: body.end - 1, nameEnd: cursor,
      };
      if (token.topLevel) commandDeclarations.push(command);
      if (name !== '\\providecommand' || !commands.has(target)) commands.set(target, command);
      continue;
    }
    if (/^\\(?:New|Renew|Provide|Declare)DocumentCommand$/.test(name)) {
      const cursor=skipTrivia(source,after),targetGroup=braced(source,cursor);
      const target=targetGroup?controlSequence(targetGroup.value.trim(),0):controlSequence(source,cursor);
      if(!target||targetGroup&&target.end!==targetGroup.value.trim().length)continue;
      const signature=braced(source,targetGroup?.end??target.end);
      const body=signature&&braced(source,signature.end);
      if(!body)continue;
      skipUntil=body.end;
      const slots=documentCommandSignature(signature.value);
      const command={name:target.value.slice(1),kind:'command',origin,declaration:name.slice(1),slots,
        arity:slots?[String(slots.length)]:[],signature:signature.value,signatureFrom:signature.end-signature.value.length-1,
        body:body.value,source:source.slice(token.index,body.end),from:token.index,to:body.end,
        bodyFrom:body.end-body.value.length-1,bodyTo:body.end-1};
      if(token.topLevel)commandDeclarations.push(command);
      if(name!=='\\ProvideDocumentCommand'||!commands.has(command.name))commands.set(command.name,command);
      continue;
    }
    if (/^\\[gex]?def$/.test(name)) {
      const target=controlSequence(source,skipTrivia(source,after));
      if(!target)continue;
      const start=skipTrivia(source,target.end);
      const parameterText=/^(?:\\[^\r\n]|[^\\{%])*/.exec(source.slice(start))[0];
      const body=braced(source,start+parameterText.length);
      if(!body)continue;
      skipUntil=body.end;
      const simple=/^(?:#[1-9])*$/.test(parameterText)&&
        Array.from(parameterText).filter((_,index)=>index%2===1).every((parameter,index)=>Number(parameter)===index+1);
      const count=simple?parameterText.length/2:0;
      const command={name:target.value.slice(1),kind:'command',origin,declaration:name.slice(1),
        arity:simple?[String(count)]:[],slots:simple?Array.from({length:count},()=>({kind:'m'})):null,
        signature:parameterText,body:body.value,source:source.slice(token.index,body.end),from:token.index,to:body.end,
        bodyFrom:body.end-body.value.length-1,bodyTo:body.end-1};
      if(token.topLevel)commandDeclarations.push(command);
      commands.set(command.name,command);
      const match=/^end([A-Za-z@]+)$/.exec(command.name);
      if(match&&!parameterText)endDefs.set(match[1],{...command,name:match[1]});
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

  for(const token of /\\(?:newcolumntype|tabcolsep|extrarowheight|tabularxcolumn|LTcapwidth|bigstrutjot|tablinesep|arraylinesep|extrarulesep|rotheadsize|tabbingsep|descdefaultindent|dashlinedash|dashlinegap|hdashlinewidth|hdashlinegap|doublerulesep|arrayrulewidth|setcellgapes|makegapedcells|nomakegapedcells|makecell|theadfont|theadalign|cellalign|cellset|cellrotangle|ADLdrawingmode|extrarowsep|tabulinesep)\b/.test(source)
      ?staticCommands(source.slice(0,preambleEnd),{definitions:true}):[]){
    if(token.value==='\\extrarowsep'||token.value==='\\tabulinesep'){
      const values=readTabuSpacing(source,token.end);
      if(values){
        const next=tabuSpacing??{};
        if(token.value==='\\extrarowsep'){
          if(values.both!==undefined){next.extrarowheight=values.both;next.extrarowdepth=values.both;}
          if(values['^']!==undefined)next.extrarowheight=values['^'];
          if(values['_']!==undefined)next.extrarowdepth=values['_'];
        }else{
          if(values.both!==undefined){next.above=values.both;next.below=values.both;}
          if(values['^']!==undefined)next.above=values['^'];
          if(values['_']!==undefined)next.below=values['_'];
        }
        tabuSpacing=next;
      }
    }
    if(token.value==='\\setlength'){
      const target=braced(source,token.end);
      if(target?.value.trim()==='\\tabcolsep')tabcolsep=braced(source,target.end)?.value.trim()??null;
      if(target?.value.trim()==='\\extrarowheight')extrarowheight=braced(source,target.end)?.value.trim()??null;
      if(target?.value.trim()==='\\LTcapwidth')longtableCaptionWidth=braced(source,target.end)?.value.trim()??null;
      const name=target?.value.trim().slice(1);
      const register=({hdashlinewidth:'dashlinedash',hdashlinegap:'dashlinegap'})[name]??name;
      if(['bigstrutjot','tablinesep','arraylinesep','extrarulesep','rotheadsize','tabbingsep','descdefaultindent','dashlinedash','dashlinegap',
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
  const staticDefinitions = commandDeclarations.length
    ? new Set([...staticCommands(source.slice(0,preambleEnd),{definitions:true})].map(token => token.index)) : null;
  return {definitions, commands, commandDeclarations: commandDeclarations.filter(command => staticDefinitions.has(command.from)),
    theorems, floats, columnTypes, tabcolsep, extrarowheight, tabularxColumn, longtableCaptionWidth,
    tableRegisters,tabuSpacing,cellBoxRedefined,gapedCells,cellGapes,documentClasses,packages,loads,preambleEnd,
    tcolorboxEnvironments};
}

let macroPreamble,macroCommands;
export function staticMacroCommands(preamble){
  if(preamble===macroPreamble&&macroCommands)return macroCommands;
  macroPreamble=preamble;
  macroCommands=new Map();
  if(!/\\(?:[gex]?def|(?:new|renew|provide)command|DeclareRobustCommand|DeclareMathOperator|(?:New|Renew|Provide|Declare)DocumentCommand)\b/.test(preamble))return macroCommands;
  const parsed=parseEnvironmentDefinitions(preamble);
  const positions=new Set(parsed.commandDeclarations.map(command=>command.from));
  for(const [name,command] of parsed.commands){
    if(positions.has(command.from))macroCommands.set(name,command);
  }
  return macroCommands;
}
export function staticArgumentEnvironment(preamble,name){
  const definition=parseEnvironmentDefinitions(preamble).definitions.get(name);
  if(definition?.kind!=='environment'||definition.from===undefined)return null;
  return [...staticCommands(preamble)].some(token=>token.index===definition.from)?definition:null;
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
    tcolorboxEnvironments: new Set(),
    enumitem: {setlists: [], lists: new Map(), setlistdepth: null},
    packageConfiguration: packageConfiguration(source, {engine}),
    graphics: graphicsConfigurations(source, {engine})};
  const visited = new Set();
  const visit = (text, origin, depth) => {
    const parsed = parseEnvironmentDefinitions(text, {origin, readFile, depth});
    // enumitem declarations may live in the class or a loaded .sty file, not
    // only in the document preamble. Merge every visited file in load order so
    // \newlist and per-level \setlist labels reach the list model.
    const enumitem = parseEnumitemDeclarations(text.slice(0, parsed.preambleEnd));
    merged.enumitem.setlists.push(...enumitem.setlists);
    for (const [name, entry] of enumitem.lists) merged.enumitem.lists.set(name, entry);
    if (enumitem.setlistdepth !== null) merged.enumitem.setlistdepth = enumitem.setlistdepth;
    for (const [name, entry] of parsed.definitions) {
      if (origin !== 'document' && merged.definitions.get(name)?.origin === 'document') continue;
      merged.definitions.set(name, entry);
    }
    for (const [name, entry] of parsed.commands) merged.commands.set(name, entry);
    for (const [name, entry] of parsed.theorems) merged.theorems.set(name, entry);
    for (const [name, entry] of parsed.floats) merged.floats.set(name, entry);
    for (const [name, entry] of parsed.columnTypes) merged.columnTypes.set(name,merged.columnTypes.has(name)?null:entry);
    if(parsed.tabcolsep!==undefined)merged.tabcolsep=merged.tabcolsep===undefined?parsed.tabcolsep:null;
    if(parsed.extrarowheight!==undefined)merged.extrarowheight=merged.extrarowheight===undefined?parsed.extrarowheight:null;
    if(parsed.tabularxColumn!==undefined)merged.tabularxColumn=merged.tabularxColumn===undefined?parsed.tabularxColumn:null;
    if(parsed.longtableCaptionWidth!==undefined)merged.longtableCaptionWidth=merged.longtableCaptionWidth===undefined?parsed.longtableCaptionWidth:null;
    if(parsed.tabuSpacing!==undefined)merged.tabuSpacing=merged.tabuSpacing===undefined?parsed.tabuSpacing:null;
    for(const [name,value] of Object.entries(parsed.tableRegisters))
      merged.tableRegisters[name]=Object.hasOwn(merged.tableRegisters,name)?null:value;
    if(parsed.cellBoxRedefined)merged.cellBoxRedefined=true;
    if(parsed.gapedCells){merged.gapedCells=true;merged.cellGapes=parsed.cellGapes;}
    merged.documentClasses.push(...parsed.documentClasses);
    merged.packages.push(...parsed.packages);
    for (const name of parsed.tcolorboxEnvironments) merged.tcolorboxEnvironments.add(name);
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

// Provider priority for environments: a definition owned by the current
// document/class/style keeps the environment; then an effectively loaded
// package (document-scoped first load; conditional or grouped package
// declarations never grant an environment) redefines the kernel; the kernel
// owns the remaining standard names; anything else is unresolved and stays Raw.
function effectiveEnvironmentPackages(loaded) {
  const packages = loaded?.packages ?? [];
  const configuration = loaded?.packageConfiguration;
  if (!Array.isArray(configuration?.packages)) return packages;
  const effective = new Map(configuration.packages.map(entry => [entry.name, entry]));
  return packages
    .filter(pkg => (pkg.origin && pkg.origin !== 'document') || effective.has(pkg.name))
    .map(pkg => {
      const entry = effective.get(pkg.name);
      if (!entry || (pkg.origin && pkg.origin !== 'document')) return pkg;
      return {...pkg, options: entry.loads[0]?.semanticOptions ?? []};
    });
}

const AMSREFS_OPTIONS = new Set([
  'sorted', 'citation-order', 'alphabetic', 'shortalphabetic', 'author-year', 'numeric',
  'y2k', 'nobysame', 'short-journals', 'short-publishers', 'short-months', 'initials',
  'abbrev', 'traditional-quotes', 'logical-quotes', 'sorted-cites', 'non-sorted-cites',
  'non-compressed-cites', 'compressed-cites', 'backrefs', 'lite', 'beta', 'bibtex-style',
  'msc-links', 'jpa', '?',
]);

function executableAmsrefs(loaded, pkg) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === pkg.name);
  if (!entry) return true;
  const options = entry.loads?.[0]?.options ?? entry.options ?? [];
  if (entry.opaque || entry.loads?.some(load => load.opaque)) return false;
  return options.every(option => {
    const key = String(option?.key ?? option?.semantic ?? '').toLowerCase();
    const semantic = option?.semantic == null ? key : String(option.semantic).toLowerCase();
    if (option?.value != null || !AMSREFS_OPTIONS.has(key) || !AMSREFS_OPTIONS.has(semantic)) return false;
    return key !== '' && semantic !== '';
  });
}

function executableBiblatex(loaded, pkg) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === pkg.name);
  if (!entry) return true;
  const options = entry.loads?.[0]?.options ?? [];
  const placeholder = options.some(option =>
    option.key === '...' || option.semantic === '...' ||
    String(option.value ?? '').trim() === '...');
  const opaque = Boolean(entry.opaque || entry.loads?.some(load => load.opaque));
  const datamodel = options.some(option =>
    ['datamodel', 'datamodelfile'].includes(String(option.key ?? option.semantic ?? '').toLowerCase()));
  return !placeholder && !opaque && !datamodel;
}

const GLOSSARY_PACKAGE_OPTIONS = new Map([
  ['glossaries', new Set(['sort=use', 'nonumberlist', 'xindy', 'toc', 'section=section'])],
  ['glossaries-extra', new Set(['postpunc=;', 'postpunc=none'])],
]);

function executableGlossary(loaded, pkg) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === pkg.name);
  if (!entry) return true;
  const options = entry.loads?.[0]?.options ?? [];
  const placeholder = options.some(option =>
    option.key === '...' || option.semantic === '...' ||
    String(option.value ?? '').trim() === '...');
  const opaque = Boolean(entry.opaque || entry.loads?.some(load => load.opaque));
  const repeated = (loaded?.packageConfiguration?.repeatedLoads ?? [])
    .some(repeat => repeat.name === pkg.name && repeat.clash);
  if (placeholder || opaque || repeated) return false;
  const allowed = GLOSSARY_PACKAGE_OPTIONS.get(pkg.name);
  return Boolean(allowed) && options.every(option =>
    allowed.has(String(option?.semantic ?? option?.raw ?? '').trim()));
}

function executableAcronym(loaded, pkg) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === pkg.name);
  if (!entry) return true;
  const options = entry.loads?.[0]?.options ?? [];
  const placeholder = options.some(option =>
    option.key === '...' || option.semantic === '...' ||
    String(option.value ?? '').trim() === '...');
  const opaque = Boolean(entry.opaque || entry.loads?.some(load => load.opaque));
  const repeated = (loaded?.packageConfiguration?.repeatedLoads ?? [])
    .some(repeat => repeat.name === pkg.name && repeat.clash);
  return !placeholder && !opaque && options.length === 0 && !repeated;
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
  const classes = new Set((loaded?.documentClasses ?? [])
    .map(entry => String(entry.name ?? '').trim().toLowerCase())
    .filter(Boolean));
  const packages = effectiveEnvironmentPackages(loaded);
  const indexPackages = packages.filter(pkg => INDEX_PACKAGES.has(pkg.name));
  if (name === 'theindex' && indexPackages.length > 1) {
    return {name, owner: 'unresolved'};
  }
  if (name === 'theindex' && loaded?.packageConfiguration?.ignoredDeclarations
      ?.some(load => INDEX_PACKAGES.has(load.name))) {
    return {name, owner: 'unresolved'};
  }
  for (const pkg of packages) {
    const requiredClass = CLASS_SCOPED_PACKAGES.get(pkg.name);
    if (requiredClass && !classes.has(requiredClass)) continue;
    if (name === 'theindex' && INDEX_PACKAGES.has(pkg.name)) {
      const state = indexPackageState(loaded, pkg);
      if (!state.executable) return {name, owner: 'unresolved'};
      if (pkg.name === 'index' || pkg.name === 'imakeidx') {
        if (pkg.name === 'imakeidx' && state.original) continue;
        return {name, owner: 'package', package: pkg.name};
      }
    }
    if (PACKAGE_ENVIRONMENTS.get(pkg.name)?.has(name)) {
      if (pkg.name === 'biblatex' && !executableBiblatex(loaded, pkg)) continue;
      if (pkg.name === 'amsrefs' && !executableAmsrefs(loaded, pkg)) continue;
      if (pkg.name === 'acronym' && !executableAcronym(loaded, pkg)) return {name, owner: 'unresolved'};
      if ((pkg.name === 'glossaries' || pkg.name === 'glossaries-extra') &&
          !executableGlossary(loaded, pkg)) return {name, owner: 'unresolved'};
      return {name, owner: 'package', package: pkg.name};
    }
    const optionSets = OPTION_PACKAGE_ENVIRONMENTS.get(pkg.name);
    if (optionSets) {
      const options = new Set((pkg.options ?? [])
        .flatMap(option => String(option).split(','))
        .map(option => option.trim()));
      for (const [option, environments] of optionSets) {
        if (options.has(option) && environments.has(name)) {
          return {name, owner: 'package', package: pkg.name, option};
        }
      }
    }
  }
  for (const [className, environments] of CLASS_ENVIRONMENTS) {
    if (classes.has(className) && environments.has(name)) {
      return {name, owner: 'class', className};
    }
  }
  if (name === 'theindex') {
    const standardClass = [...classes].find(className => INDEX_STANDARD_CLASSES.has(className));
    if (standardClass) return {name, owner: 'class', className: standardClass};
  }
  if (KERNEL_ENVIRONMENTS.has(name)) return {name, owner: 'kernel'};
  return {name, owner: 'unresolved'};
}

const canonicalDefinition = code => String(code ?? '').replace(/%[^\r\n]*|\s+/g, '');

function definitionArity(entry) {
  const first = entry?.arity?.[0];
  if (first === undefined || first === null) return 0;
  const value = String(first).trim();
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

// A custom environment may be a pure wrapper around another environment:
//   \newenvironment{x}{\begin{enumerate}}{\end{enumerate}}
// or around a base declared by enumitem's \newlist. Only a definition whose
// complete begin is \begin{base} plus literal optional arguments, and whose
// complete end is \end{base}, qualifies. Conditional or dynamically built
// definitions return null and stay Raw.
function wrappedDefinition(definition) {
  const begin = definition?.begin, end = definition?.end;
  if (typeof begin !== 'string' || typeof end !== 'string') return null;
  let cursor = skipTrivia(begin, 0);
  const open = /^\\begin\{([^{}\r\n]+)\}/.exec(begin.slice(cursor));
  if (!open) return null;
  cursor += open[0].length;
  const options = optionalChain(begin, cursor, 8);
  if (skipTrivia(begin, options.index) !== begin.length) return null;
  const endCursor = skipTrivia(end, 0);
  const closing = `\\end{${open[1]}}`;
  if (end.slice(endCursor, endCursor + closing.length) !== closing) return null;
  if (skipTrivia(end, endCursor + closing.length) !== end.length) return null;
  return {base: open[1], options: options.values};
}

// Resolve a document/class/style definition to the environment it wraps.
// `chain` records every custom name followed, so callers can explain why an
// inline base (enumerate*, for example) is still Raw.
export function environmentWrapper(name, definitions) {
  const map = definitions instanceof Map ? definitions : definitions?.definitions;
  if (!map) return null;
  const chain = [];
  const seen = new Set();
  const options = [];
  let current = name;
  for (;;) {
    if (seen.has(current)) return null;
    seen.add(current);
    const entry = map.get(current);
    if (!entry) {
      return chain.length ? {base: current, options, chain} : null;
    }
    chain.push(current);
    if (definitionArity(entry) !== 0) return null;
    if (entry.kind === 'list') {
      if (!entry.base) return null;
      current = entry.base;
      continue;
    }
    if (entry.kind !== 'environment') return null;
    const wrapped = wrappedDefinition(entry);
    if (!wrapped) return null;
    options.push(...wrapped.options);
    current = wrapped.base;
  }
}

// A definition that only opens a group and makes local declarations, such as
// LyryxMathStyle's enumialphparenastyle. It is not a list by itself; the body
// is still a source-backed text container. Conditions and nested environments
// are rejected so an unmodelled branch cannot be presented as typeset.
export function environmentGroupContainer(name, definitions) {
  const map = definitions instanceof Map ? definitions : definitions?.definitions;
  const entry = map?.get(name);
  if (!entry || entry.kind !== 'environment' || definitionArity(entry) !== 0) return null;
  const begin = canonicalDefinition(entry.begin);
  const end = canonicalDefinition(entry.end);
  if (!begin.startsWith('\\begingroup') || end !== '\\endgroup') return null;
  if (/\\(?:begin|end)\{|\\if[A-Za-z@]*|\\else\b|\\fi\b|\\item\b|\\csname|\\input\b|\\include\b|\\loop\b|\\repeat\b/.test(begin + end)) return null;
  return {kind: 'group', definition: entry};
}

const LIST_LENGTH_NAMES = new Set([
  'labelwidth', 'labelsep', 'leftmargin', 'itemindent', 'rightmargin',
  'listparindent', 'topsep', 'partopsep', 'itemsep', 'parsep', 'parskip',
]);

function definitionControlWord(source, index) {
  const match = /^\\([A-Za-z@]+)/.exec(String(source ?? '').slice(index));
  return match ? {name: match[1], end: index + match[0].length} : null;
}

// A definition value is kept as raw source. Evaluation happens in the layout
// layer, where the em, baselineskip and enclosing list registers are known.
function definitionValue(source, index) {
  const start = skipTrivia(source, index);
  let cursor = start;
  if (source[cursor] === '{') {
    const end = groupEnd(source, cursor);
    if (end < 0) return null;
    return {raw: source.slice(cursor, end), value: source.slice(cursor + 1, end - 1).trim(), end};
  }
  if (source[cursor] === '-' || source[cursor] === '+') cursor++;
  const command = definitionControlWord(source, cursor);
  if (command) return {raw: source.slice(start, command.end).trim(), value: source.slice(start, command.end).trim(), end: command.end};
  const dimension = /^(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|mm|cm|in|pc|em|ex|px|sp)?/.exec(source.slice(cursor));
  if (dimension && dimension[0].trim()) {
    return {raw: source.slice(start, cursor + dimension[0].length).trim(),
      value: source.slice(start, cursor + dimension[0].length).trim(), end: cursor + dimension[0].length};
  }
  return null;
}

// Parse the settings argument of a real \list{}{<settings>} definition. Length
// assignments, \let\makelabel, \usecounter, the label template and an item
// alias are stored literally. Nothing is applied by name.
function parseListDefinitionSettings(text) {
  const source = String(text ?? '');
  const lengths = {}, additive = {};
  let useCounter = null, labelDefinition = null, itemSeparator = null, itemAlias = null;
  let makelabel = null;
  const apply = (target, body) => {
    const canonical = canonicalDefinition(body);
    if (target === 'item') {
      const at = body.indexOf('\\unskip');
      if (at >= 0) itemSeparator = body.slice(at + '\\unskip'.length);
      return;
    }
    if (target === 'footnote' && canonical.startsWith('\\item')) itemAlias = '\\footnote';
    if (target === 'labelenumi' || target === 'labelenumii' || target === 'labelenumiii' ||
        target === 'labelenumiv') {
      labelDefinition = body.trim();
    }
  };
  let index = 0;
  while (index < source.length) {
    const found = skipTrivia(source, index);
    if (found >= source.length) break;
    if (source[found] !== '\\') { index = found + 1; continue; }
    const command = definitionControlWord(source, found);
    if (!command) { index = found + 1; continue; }
    index = command.end;
    const name = command.name;
    if (name === 'setlength' || name === 'addtolength') {
      const target = braced(source, index);
      const value = target && definitionValue(source, target.end);
      if (!target || !value) { index = target?.end ?? index; continue; }
      const key = target.value.trim().replace(/^\\/, '');
      if (LIST_LENGTH_NAMES.has(key)) {
        (name === 'addtolength' ? additive : lengths)[key] = value.value ?? value.raw;
      }
      index = value.end;
      continue;
    }
    if (name === 'let') {
      const target = controlSequence(source, skipTrivia(source, index));
      if (!target) continue;
      const sourceStart = skipTrivia(source, target.end);
      const value = source[sourceStart] === '\\'
        ? controlSequence(source, sourceStart) : definitionValue(source, sourceStart);
      if (!value) { index = target.end; continue; }
      if (target.value === '\\makelabel') makelabel = (value.value ?? value.raw ?? '').trim();
      index = value.end;
      continue;
    }
    if (name === 'usecounter') {
      const counter = braced(source, index);
      if (counter) { useCounter = counter.value.trim(); index = counter.end; }
      continue;
    }
    if (name === 'def' || name === 'gdef' || name === 'edef' || name === 'xdef') {
      const target = controlSequence(source, skipTrivia(source, index));
      if (!target) continue;
      let cursor = target.end;
      while (cursor < source.length && source[cursor] !== '{') cursor++;
      const body = braced(source, cursor);
      if (!body) { index = cursor; continue; }
      apply(target.value.slice(1), body.value);
      index = body.end;
      continue;
    }
    if (name === 'newcommand' || name === 'renewcommand' || name === 'providecommand' ||
        name === 'DeclareRobustCommand') {
      let cursor = skipTrivia(source, index);
      if (source[cursor] === '*') cursor = skipTrivia(source, cursor + 1);
      let target = null;
      if (source[cursor] === '{') {
        const group = braced(source, cursor);
        if (group) {
          target = /^\s*\\([A-Za-z@]+)\s*$/.exec(group.value)?.[1] ?? null;
          cursor = group.end;
        }
      } else {
        const commandValue = controlSequence(source, cursor);
        if (commandValue) { target = commandValue.value.slice(1); cursor = commandValue.end; }
      }
      if (!target) continue;
      const options = optionalChain(source, cursor, 1);
      const body = braced(source, options.index);
      if (!body) continue;
      if (target === 'makelabel') makelabel = body.value.trim();
      else apply(target, body.value);
      index = body.end;
      continue;
    }
    if (LIST_LENGTH_NAMES.has(name)) {
      const value = definitionValue(source, index);
      if (!value) continue;
      lengths[name] = value.raw;
      index = value.end;
      continue;
    }
  }
  return {lengths, additive, useCounter, labelDefinition, itemSeparator, itemAlias, makelabel};
}

const LABEL_COUNTERS = new Map([
  ['\\theenumi', '\\arabic*'], ['\\theenumii', '\\alph*'],
  ['\\theenumiii', '\\roman*'], ['\\theenumiv', '\\Alph*'],
]);

// A definition-driven list. It recognizes only the concrete TeX shapes read
// from the corpus: a real \list{}{...}\endlist, memsty's \unskip, itemize, and
// probsoln's inline textenum. The environment name alone never grants a list.
export function environmentListDefinition(name, definitions) {
  const map = definitions instanceof Map ? definitions : definitions?.definitions;
  const entry = map?.get(name);
  if (!entry) {
    if (name === 'textenum' &&
        (definitions?.packages ?? []).some(pkg => pkg.name === 'probsoln')) {
      return {kind: 'inline-list', type: 'orderedList', base: 'enumerate',
        environment: name, origin: 'probsoln', inline: true,
        variant: {kind: 'textenum', lengths: {
          leftmargin: '0pt', labelwidth: '0pt', labelsep: '0pt', itemindent: '0pt',
          itemsep: '0pt', parsep: '0pt', topsep: '0pt', partopsep: '0pt'}}};
    }
    return null;
  }
  if (entry.kind !== 'environment') return null;
  if (definitions?.tcolorboxEnvironments?.has(name)) {
    return {kind: 'raw', reason: 'tcolorboxenvironment is not modelled'};
  }
  const begin = String(entry.begin ?? '');
  const end = String(entry.end ?? '');
  const canonicalBegin = canonicalDefinition(begin);
  const canonicalEnd = canonicalDefinition(end);

  if (/^\\pseudofootnotes/.test(canonicalBegin) &&
      canonicalBegin.includes('\\mancite') &&
      canonicalEnd === '\\endpseudofootnotes') {
    const base = environmentListDefinition('pseudofootnotes', definitions);
    if (base?.kind === 'list' && base.variant?.itemAlias === '\\footnote') {
      return {...base, environment: name,
        variant: {...base.variant, star: true, source: entry.source}};
    }
    return null;
  }

  if (/\\@enumdepth/.test(canonicalBegin) && /\\@enumctr/.test(canonicalBegin) &&
      /\\@textitem/.test(canonicalBegin)) {
    return {kind: 'inline-list', type: 'orderedList', base: 'enumerate',
      environment: name, inline: true,
      variant: {kind: 'textenum', lengths: {
        leftmargin: '0pt', labelwidth: '0pt', labelsep: '0pt', itemindent: '0pt',
        itemsep: '0pt', parsep: '0pt', topsep: '0pt', partopsep: '0pt'}}};
  }

  if (/^(?:\\litemize|\\begin\{itemize\}|\\itemize)/.test(canonicalBegin) &&
      /(?:\\renewcommand\{\\item\}|\\def\\item)/.test(canonicalBegin)) {
    const settings = parseListDefinitionSettings(begin);
    if (!settings.itemSeparator) return null;
    return {kind: 'list', type: 'bulletList', base: 'itemize', environment: name,
      inline: true,
      variant: {kind: 'lineitems', itemSeparator: settings.itemSeparator,
        suppressMarker: true,
        lengths: {leftmargin: '0pt', labelwidth: '0pt', labelsep: '0pt',
          itemindent: '0pt', itemsep: '0pt', parsep: '0pt', topsep: '0pt', partopsep: '0pt'}}};
  }

  let cursor = skipTrivia(begin, 0), isList = false;
  if (begin.startsWith('\\begin{list}', cursor)) {
    cursor += '\\begin{list}'.length;
    isList = true;
  } else if (begin.startsWith('\\list', cursor) &&
      !/[A-Za-z@]/.test(begin[cursor + '\\list'.length] ?? '')) {
    cursor += '\\list'.length;
    isList = true;
  }
  if (!isList) return null;
  cursor = skipTrivia(begin, cursor);
  let labelArg = '';
  if (begin[cursor] === '{') {
    const label = braced(begin, cursor);
    if (!label) return null;
    labelArg = label.value.trim();
    cursor = label.end;
  } else {
    const label = controlSequence(begin, cursor);
    if (!label) return null;
    labelArg = label.value.trim();
    cursor = label.end;
  }
  const settingsStart = skipTrivia(begin, cursor);
  const settingsGroup = braced(begin, cursor);
  if (!settingsGroup) return null;
  cursor = settingsGroup.end;
  const rest = canonicalDefinition(begin.slice(cursor));
  const autoItem = /^\\item\s*\[\s*\]/.test(rest);
  // Trailing code may only be local alias declarations (pseudofootnotes defines
  // \footcite and \footnote after its \list settings); any environment or
  // conditional keeps the construct on the Raw path.
  if (rest && !autoItem && /\\begin\{|\\end\{|\\if[A-Za-z@]*|\\else\b|\\fi\b/.test(rest)) return null;
  if (canonicalEnd !== '\\end{list}' && canonicalEnd !== '\\endlist') return null;

  const settings = parseListDefinitionSettings(begin.slice(settingsStart));
  let type, base;
  if (autoItem) { type = 'bulletList'; base = 'itemize'; }
  else if (settings.useCounter) { type = 'orderedList'; base = 'enumerate'; }
  else if (!labelArg && (settings.makelabel || /\\item\s*\[/.test(canonicalBegin))) {
    type = 'descriptionList'; base = 'description';
  } else { type = 'bulletList'; base = 'itemize'; }

  const labelCommand = settings.makelabel &&
    definitions?.commands?.get(String(settings.makelabel).replace(/^\\/, ''));
  const labelFont = /\\(?:itshape|slshape|bfseries)\b/.test(labelCommand?.body ?? '') ? 'italic' : null;
  const labelTemplate = settings.labelDefinition
    ? LABEL_COUNTERS.get(settings.labelDefinition.replace(/\s+/g, '')) ?? settings.labelDefinition
    : null;
  const labelwidthFromLeftmargin =
    /^-?\\labelsep$/.test((settings.additive.labelwidth ?? '').replace(/\s+/g, ''));
  const variant = {
    kind: 'definition', base, environment: name,
    lengths: {...settings.lengths},
    ...(labelTemplate && {labelTemplate}),
    ...(labelFont && {labelFont}),
    ...(settings.makelabel && {makelabel: settings.makelabel}),
    ...(settings.itemAlias && {itemAlias: settings.itemAlias}),
    ...(autoItem && {autoItem: true}),
    ...(labelwidthFromLeftmargin && {labelwidthFromLeftmargin: true}),
  };
  return {kind: 'list', type, base, environment: name, variant,
    ...(autoItem && {autoItem: true})};
}

// A definition that only adds vertical fill at both ends (memoir's midpage).
// It is a source-backed container, not a page-footnote or a list.
export function environmentDefinitionContainer(name, definitions) {
  const map = definitions instanceof Map ? definitions : definitions?.definitions;
  const entry = map?.get(name);
  if (!entry || entry.kind !== 'environment' || definitionArity(entry) !== 0) return null;
  const begin = canonicalDefinition(entry.begin);
  const end = canonicalDefinition(entry.end);
  if (begin === '\\vspace*{\\fill}' && end === '\\vspace*{\\fill}') {
    return {kind: 'fill', definition: entry};
  }
  return null;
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

export {KERNEL_ENVIRONMENTS, PACKAGE_ENVIRONMENTS, CLASS_ENVIRONMENTS, CLASS_SCOPED_PACKAGES};
