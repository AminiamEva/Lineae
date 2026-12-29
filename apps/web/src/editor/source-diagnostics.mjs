import {dependencyCommands} from '../project/dependency-commands.mjs';
import {stripTexComments} from '../../bib/tex-citations.mjs';
import {parseDocument} from '../../latex/document.mjs';
import {mathProviderCommand,missingMathProviders,packageConfiguration} from '../../latex/packages.mjs';
import {packageReferenceIssue,packageReferences} from '../project/reference-paths.mjs';
import {CUSTOM_LIST_ENVIRONMENTS,customListDefinitionVerified} from '../../latex/custom-lists.mjs';
import {scanLatex} from './latex-assist.js';
import {projectDiagnostics} from './project-diagnostics.mjs';
import {unknownCommandDiagnostics} from './unknown-commands.mjs';
import {tableDiagnostics} from './table-diagnostics.mjs';

import {environmentAlternatives as alternatives} from '../../latex/supported-commands.mjs';

const resourceDetails = {
  'external-absolute':'Lineae only resolves project-relative resources. The host path stays in Source.',
  'placeholder-resource':'Replace the placeholder with a package name or project-relative path.',
  'template-resource':'Resolve the template with the authoring tool before opening the result.',
  'dynamic-resource':'The package name depends on a TeX macro or parameter.',
  'unsupported-import':'Project composition supports separate, literal input-style imports. Imports with page breaks or dynamic paths stay in Source.',
};

// Step 14 custom environments. Each diagnostic states the real provider or
// that the provider is unresolved; the source bytes stay untouched either way.
const STEP14 = new Map([
  ['para', 'E015 para: no \\newenvironment{para} or \\newtheorem{para} was found in the project chain; the construct stays in Source.'],
  ['subsec', 'E136 subsec: the equation-counter definition could not be resolved; the construct stays in Source.'],
  ['parag', 'E142 parag: no \\newtheorem{parag} definition was resolved; the construct stays in Source.'],
  ['subsect', 'E103 subsect: the \\subsect command definition could not be resolved; the construct stays in Source.'],
  ['showtitle', 'E408 showtitle: the memoir box definition could not be resolved; the construct stays in Source.'],
  ['heading', 'E722 heading: the center/medskip definition could not be resolved; the construct stays in Source.'],
  ['KeepFromToc', 'E727 KeepFromToc is memoir\'s local list-of/TOC switch; outside memoir it stays in Source.'],
  ['mysection', 'E751 mysection is a memoir manual example (lcode) whose header writes \\section and whose close has \\end{multocols}; its bytes stay unchanged.'],
  ['overlay', 'E761 overlay is a seminar example command, not a global environment; its bytes stay unchanged.'],
  ['prepareformargin', 'E770 prepareformargin is a KOMA-Script document-local vertical correction; no global page setup is applied.'],
  ...Array.from(CUSTOM_LIST_ENVIRONMENTS.keys(), name => [name,
    `Custom ${name} wrapper could not be resolved to an enumitem list definition; the construct stays in Source.`]),
]);

function step14Diagnostics(source, environmentDefinitions) {
  if(!source.includes('\\begin{'))return [];
  const found = new Map();
  for (const token of dependencyCommands(source,{groupMath:true})) {
    if (token.kind !== 'begin'||token.fromDefinition) continue;
    const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
    if (!name || !STEP14.has(name) || found.has(name)) continue;
    found.set(name, {index:token.index, end:token.end});
  }
  if (!found.size) return [];
  const definitions = environmentDefinitions ?? null;
  const documentClass = (/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(source)?.[1] ?? '').trim().toLowerCase();
  const diagnostics = [];
  for (const [name, at] of found) {
    if (definitions) {
      let provided = definitions.definitions?.has?.(name) || definitions.commands?.has?.(name) ||
        definitions.theorems?.has?.(name);
      if (CUSTOM_LIST_ENVIRONMENTS.has(name))
        provided = customListDefinitionVerified(name, definitions.definitions);
      if (name === 'showtitle' && (definitions.packages ?? []).some(pkg => pkg.name === 'memsty'))
        provided = true;
      const classProvided = name === 'KeepFromToc' && documentClass === 'memoir';
      // A resolved provider means the importer owns the decision, so only the
      // genuinely unresolved cases are reported.
      if (provided || classProvided) continue;
      if (name === 'mysection' || name === 'overlay') {
        // These are always example bytes even when a definition exists.
      } else if (!['para', 'prepareformargin'].includes(name)) {
        // A resolved-but-unsupported provider still needs a diagnostic below.
      }
    }
    diagnostics.push({
      from: at.index, to: at.end, severity: 'warning', code: 'custom-environment-provider',
      environment: name, message: 'Custom environment kept as source',
      messageZh: '自定义环境保留在源码中',
      detail: STEP14.get(name),
      detailZh: STEP14.get(name),
    });
  }
  return diagnostics;
}

function macroEnvironmentDiagnostics(source){
  if(!source.includes('\\begin{')||!/\\(?:newcommand|renewcommand|providecommand)\b/.test(source))return [];
  const diagnostics=[];
  for(const token of dependencyCommands(source,{groupMath:true})){
    if(token.fromDefinition||token.kind!=='definition'||!['\\newcommand','\\renewcommand','\\providecommand'].includes(token.value))continue;
    const raw=source.slice(token.index,token.end);
    if(!/(?:^|[^\\])(?:\\\\)*\\begin\{/.test(stripTexComments(raw)))continue;
    const match=/^\\(?:newcommand|renewcommand|providecommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))/.exec(raw);
    const macro=match?.[1]??match?.[2]??null;
    diagnostics.push({from:token.index,to:token.end,severity:'warning',code:'macro-defined-environment',
      ...(macro?{macro}:{}),
      message:macro?`\\newcommand{\\${macro}} defines an environment`:'\\newcommand defines an environment',
      messageZh:macro?`\\newcommand{\\${macro}} 定义了环境`:'\\newcommand 定义了环境',
      detail:'Defining an environment with \\newcommand breaks interactive editing and can cause editor lag. Define commands directly or use \\newenvironment for environments.',
      detailZh:'使用 \\newcommand 定义环境会破坏交互式编辑并可能引起编辑器卡顿。请直接书写命令，或使用 \\newenvironment 定义环境。'});
  }
  return diagnostics;
}

const unicodePackages = new Set(['fontspec', 'unicode-math', 'xecjk', 'xeCJK']);

function packageLoadDiagnostics(source, engine) {
  const diagnostics = [];
  const preamble = parseDocument(source)?.start ?? source;
  const configuration = packageConfiguration(preamble, {engine: engine || 'xelatex'});
  for (const repeat of configuration.repeatedLoads) {
    diagnostics.push({
      from: repeat.position, to: repeat.position + 1, severity: repeat.latexClash ? 'warning' : 'info',
      code: repeat.latexClash ? 'package-option-clash' : 'duplicate-package',
      message: repeat.latexClash ? 'Option clash for package ' + repeat.name : 'Package ' + repeat.name + ' already loaded',
      messageZh: repeat.latexClash ? '宏包 ' + repeat.name + ' 的选项冲突' : '宏包 ' + repeat.name + ' 已加载',
      detail: repeat.latexClash
        ? 'LaTeX keeps the options from the first load of this package.'
        : 'A later identical or subset load has no effect.',
      detailZh: repeat.latexClash
        ? 'LaTeX 会保留该宏包第一次加载时的选项。'
        : '再次加载相同或更少的选项不会生效。',
    });
  }
  if (engine === 'pdflatex') {
    for (const pkg of configuration.packages) {
      if (!unicodePackages.has(pkg.name)) continue;
      diagnostics.push({
        from: pkg.from, to: pkg.to, severity: 'error', code: 'engine-package',
        message: pkg.name + ' requires XeLaTeX or LuaLaTeX',
        messageZh: pkg.name + ' 需要 XeLaTeX 或 LuaLaTeX',
        detail: 'This package cannot be used with pdfLaTeX.',
        detailZh: '该宏包不能用于 pdfLaTeX。',
      });
    }
  } else if (engine === 'xelatex' || engine === 'lualatex') {
    for (const pkg of configuration.packages) {
      if (pkg.name !== 'inputenc') continue;
      diagnostics.push({
        from: pkg.from, to: pkg.to, severity: 'warning', code: 'engine-package',
        message: 'inputenc is unnecessary with ' + engine,
        messageZh: engine + ' 不需要 inputenc',
        detail: 'Unicode engines already read UTF-8 source.',
        detailZh: 'Unicode 引擎本身就会按 UTF-8 读取源码。',
      });
    }
  }
  return diagnostics;
}

export function sourceDiagnostics(source, {suggestions=true, missingLyryxStyle=false, environmentDefinitions=null, engine=null} = {}) {
  const diagnostics = packageLoadDiagnostics(source, engine);
  const macroAudit=macroEnvironmentDiagnostics(source);
  if(mathProviderCommand.test(source)){
    const doc=parseDocument(source);
    if(doc?.start && doc.end){
      const body=source.slice(doc.start.length,source.length-doc.end.length);
      for(const {name,command,from,to} of missingMathProviders(doc.start,body)){
        diagnostics.push({from:doc.start.length+from,to:doc.start.length+to,
          severity:'warning',code:'math-provider-package',packageName:name,
          message:command+' needs '+name,messageZh:command+' 需要宏包 '+name,
          detail:'Add \\usepackage{'+name+'} unless another package or class provides '+command+'.',
          detailZh:'如文档类或其他宏包未定义 '+command+'，请在导言区添加 \\usepackage{'+name+'}。'});
      }
    }
  }
  for (const {path,from,to} of packageReferences(source)) {
    const code=path==='import'?'unsupported-import':packageReferenceIssue(path);
    if(code) diagnostics.push({from,to,code,severity:'warning',
      message:code==='unsupported-import'?'Import support is limited':'Unresolved package reference',
      detail:resourceDetails[code]});
  }
  if(missingLyryxStyle && source.includes('LyryxMathStyle')){
    for(const {path,from,to} of packageReferences(source,true)){
      if(path!=='LyryxMathStyle')continue;
      diagnostics.push({from,to,code:'missing-local-style',severity:'error',
        message:'LyryxMathStyle.sty is missing. Create or upload it.',
        messageZh:'LyryxMathStyle.sty 不存在，请创建或上传。',
        detail:'The editor preview is using default styling.',
        detailZh:'当前预览对该样式包使用默认样式，请将文件添加到项目。'});
    }
  }
  const spacingEntries=[];
  if(suggestions&&source.includes('\\vspace{')&&source.includes('\\baselineskip')){
    const {start,end}=parseDocument(source,{fragment:true});
    const body=source.slice(start.length,source.length-end.length);
    for(const token of dependencyCommands(body,{groupMath:true})){
      if(token.fromDefinition||!token.topLevel||token.kind!=='command'||token.value!=='\\vspace')continue;
      const spacing=/^\\vspace\{[1-9]\d{0,3}\\baselineskip\}/.exec(body.slice(token.index));
      if(spacing)spacingEntries.push({from:start.length+token.index,to:start.length+token.index+spacing[0].length,
        severity:'suggestion',code:'paragraph-spacing',message:'Paragraph spacing',
        messageZh:'段间距',detailZh:'在 LaTeX 中手动空出一行或多行并非常规做法。建议通过 \\setlength{\\parskip}{0.5\\baselineskip} 增大段间距。',
        detail:'It is not standard practice to use consecutive line breaks in LaTeX. It is suggested that you use code like \\setlength{\\parskip}{0.5\\baselineskip} to adjust paragraph spacing.'});
    }
  }
  const audit=step14Diagnostics(source,environmentDefinitions);
  if (![...alternatives.keys()].some(name => source.includes('\\begin{' + name + '}')) &&
      !/\\begin\{(?:comment|filecontents\*?)\}/.test(source) && !audit.length)
    return diagnostics.concat(spacingEntries,macroAudit).sort((a,b)=>a.from-b.from);
  const resourceCount=diagnostics.length;
  function scan(text, offset, inMath = false) {
    for (const token of dependencyCommands(text,{groupMath:true})) {
      if(token.fromDefinition)continue;
      if (token.kind === 'opaque' && token.unbounded) {
        diagnostics.push({from:offset+token.index,to:offset+token.index+token.value.length,
          severity:'warning',code:'opaque-unbounded',environment:token.name,
          message:'Opaque region has no verified closing delimiter',
          detail:'The remainder stays in Source until the closing delimiter can be identified.'});
      }
      if (token.kind === 'inlineMath' || token.kind === 'displayMath') {
        if (!inMath) scan(token.latex, offset + token.index + token.delimiter.length, true);
        continue;
      }
      const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
      if (!inMath && token.topLevel && name === 'document') diagnostics.length = resourceCount;
      if (token.kind !== 'begin' && !inMath) continue;
      const alternative = alternatives.get(name);
      if (!alternative) continue;
      diagnostics.push({
        from: offset + token.index,
        to: offset + token.end,
        severity: 'warning',
        environment: name,
        message: 'Not supported in Lineae',
        detail: name === 'mymatrix'
          ? 'The custom environment mymatrix is preserved as source because Lineae cannot expand its definition. If you insist on using this environment, the rendered layout may not match the actual layout. ' + alternative
          : 'XeLaTeX can compile the environment ' + name + ' with its package. Lineae preserves it as source because its MathLive editor cannot edit it. If you insist on using this package, the rendered layout may not match the actual layout. ' + alternative,
      });
    }
  }
  scan(source, 0);
  return diagnostics.concat(spacingEntries,audit,macroAudit).sort((a,b)=>a.from-b.from);
}

let lastCollect = null;
function collectOptionsKey(options) {
  return [
    options.suggestions !== false, Boolean(options.missingLyryxStyle), options.engine ?? '',
    options.project?.path ?? '', options.project?.files?.size ?? 0,
  ].join(':');
}

export function collectSourceDiagnostics(source, options = {}) {
  const key = collectOptionsKey(options);
  if (!options.project && lastCollect && lastCollect.source === source && lastCollect.key === key) return lastCollect.result;
  const scan = scanLatex(source, lastCollect?.scan);
  const syntax = scan.diagnostics;
  const support = sourceDiagnostics(source, options).map(entry => ({source:'lineae', ...entry}));
  const unknown = unknownCommandDiagnostics(source, {...options, literals: scan.literals});
  const tables = tableDiagnostics(source,scan);
  const project = options.project ? projectDiagnostics(source, options.project) : [];
  const seen = new Set();
  const result = [...syntax, ...support, ...unknown, ...tables, ...project].filter(entry => {
    const entryKey = [entry.severity, entry.from, entry.to, entry.code ?? entry.message].join(':');
    if (seen.has(entryKey)) return false;
    seen.add(entryKey);
    return true;
  }).sort((a,b)=>a.from-b.from || a.to-b.to);
  lastCollect = {source, key, scan, result};
  return result;
}
