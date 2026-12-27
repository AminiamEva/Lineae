import {readFileSync, writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {configurationModules, packageCatalog, packageDefinitions} from '../../apps/web/latex/document-modules.mjs';
import {BLOCK_3E_ENVIRONMENT_INFO} from '../../apps/web/latex/source-structure.mjs';
import {printSignatures} from '../../apps/web/latex/package-print.mjs';
import {packageSignatures, packageEnvironmentSignatures} from '../../apps/web/latex/package-commands.mjs';
import {packageLibraries, packageSettings, packageSwitches, setupTargets} from '../../apps/web/latex/package-settings.mjs';
import {supportedCommands} from '../../apps/web/latex/supported-commands.mjs';
import {scientificCommandPackages} from '../../apps/web/latex/scientific-commands.mjs';
import {extensionCommands, extensionEnvironments, extensionPresets, extensionSettings} from '../../apps/web/latex/package-extension.mjs';
import {citationCommandSignatures} from '../../apps/web/latex/reference-commands.mjs';
import {acronymCommandSignatures} from '../../apps/web/latex/acronyms.mjs';
import {glossaryCommandSignatures} from '../../apps/web/latex/glossaries.mjs';

const matrix = JSON.parse(readFileSync(
  new URL('../../tests/fixtures/xelatex-3a/acceptance.json', import.meta.url), 'utf8',
));
const cmd = name => '\\' + name;
const env = name => '\\begin{' + name + '}';
const use = name => '\\usepackage{' + name + '}';
const parameter = (syntax, status, metadata = {}) => ({syntax, status, ...metadata});
const declared = syntax => parameter(syntax, 'source');
const rendered = syntax => parameter(syntax, 'render', {profile: 'xelatex'});
const editable = syntax => parameter(syntax, 'editable', {profile: 'xelatex'});
const entry = (syntax, status, parameters, metadata = {}) =>
  ({syntax, category: 'references', status, parameters, ...metadata});
const command = (name, status, parameters, metadata) => entry(cmd(name), status, parameters, metadata);

function toolsFor({name, options}) {
  const option = options ?? '';
  if (name === 'biblatex' || name === 'biblatex-chicago') {
    return [/\bbackend\s*=\s*bibtex\b/i.test(option) ? 'BibTeX' : 'Biber'];
  }
  if (['cite', 'natbib', 'jurabib'].includes(name)) return ['BibTeX'];
  if (['makeidx', 'index', 'imakeidx'].includes(name)) return ['makeindex'];
  if (['glossaries', 'glossaries-extra'].includes(name)) {
    return ['makeglossaries', ...(option.includes('xindy') ? ['xindy'] : [])];
  }
  return [];
}

function hasPackagePreview(name, options) {
  return ['cite', 'natbib', 'acronym'].includes(name)
    || name === 'glossaries' && (!options || options === 'sort=use')
    || name === 'glossaries-extra' && options === 'postpunc=;';
}

function matrixPackages() {
  const packages = new Map();
  for (const row of matrix.packages) {
    const {name, id, options, disposition} = row;
    if (!packages.has(name)) packages.set(name, []);
    const compiled = disposition === 'supported';
    const preview = compiled && hasPackagePreview(name, options);
    const status = preview ? 'render' : compiled ? 'compile' :
      disposition === 'unverified' ? 'unverified' : 'source';
    packages.get(name).push(parameter(options ? '[' + options + ']' : null, status, {
      ...(compiled && {testedEngine: 'xelatex', tools: toolsFor(row)}),
      ...(preview && {profile: 'xelatex'}),
      evidence: [id],
      ...(!compiled && {noteKey: disposition}),
    }));
  }
  return [...packages].map(([name, parameters]) =>
    entry(use(name), 'source', parameters, {noteKey: 'packageOptions', related: ['usepackage', name]}));
}

const environments = {
  thebibliography: ['editable', [declared('{widest-label}')], 'bibliographyBody'],
  refsection: ['editable', [declared('[resources]')], 'referenceScope'],
  refsegment: ['editable', [], 'referenceScope'],
  bibdiv: ['render', [], 'amsrefsPreview'],
  biblist: ['render', [declared('[options]')], 'amsrefsPreview'],
  acronym: ['render', [rendered('[widest-label]')], 'acronymPreview'],
  theglossary: ['source', null, 'generatedGlossary'],
  theindex: ['source', null, 'generatedIndex'],
};

function matrixEnvironments() {
  return matrix.environments.map(({id, name, provider, disposition}) => {
    const [status, parameters, noteKey] = environments[name] ??
      ['source', null, disposition];
    return entry(env(name), status, parameters, {
      evidence: [id], provider, noteKey,
      ...(status !== 'source' && {profile: 'xelatex'}),
    });
  });
}

const interactiveCitations = new Set(['cite', 'citet', 'citep']);
const previewCitations = new Set([
  ...interactiveCitations, 'Citet', 'Citep', 'citealt', 'Citealt', 'citealp', 'Citealp',
  'citeauthor', 'Citeauthor', 'citeyear', 'citeyearpar', 'citenum',
]);
function citations() {
  return citationCommandSignatures().map(({name, options, star, paren, repeat}) => {
    const editing = interactiveCitations.has(name);
    const preview = previewCitations.has(name);
    const parameters = [];
    if (star) parameters.push(declared('*'));
    if (paren) parameters.push(declared('(multiprenote)(multipostnote)'));
    if (options) parameters.push(declared(options === 2 ? '[prenote][postnote]' : '[note]'));
    parameters.push(editing ? editable('{keys}') : preview ? rendered('{keys}') : declared('{keys}'));
    if (repeat) parameters.push(declared('[prenote][postnote]{keys} ...'));
    return command(name, editing ? 'editable' : preview ? 'render' : 'source', parameters, {
      ...(preview && {profile: 'xelatex'}),
      noteKey: preview ? 'citationPreview' : 'externalCitation',
      related: ['cite', 'natbib', 'biblatex'],
    });
  });
}

function acronymsAndGlossaries() {
  const acronyms = new Map();
  for (const {provider, name, star, option} of acronymCommandSignatures()) {
    if (!acronyms.has(name)) acronyms.set(name, []);
    const args = [rendered('{label}')];
    if (star) args.unshift(rendered('*'));
    if (option) args.push(declared('[option]'));
    acronyms.get(name).push(...args.map(arg => ({...arg, packages: [provider]})));
  }
  const glossary = glossaryCommandSignatures().map(({name, kind}) => {
    const state = ['add', 'addall', 'reset', 'resetall', 'unset'].includes(kind);
    const args = ['addall', 'resetall'].includes(kind) ? [] :
      [state ? declared('{label}') : rendered('{label}')];
    return command(name, state ? 'source' : 'render', args, {
      profile: 'xelatex', packages: ['glossaries', 'glossaries-extra'], noteKey: 'glossaryPreview',
    });
  });
  return [
    ...[...acronyms].map(([name, parameters]) => command(name, 'render', parameters, {
      profile: 'xelatex', noteKey: 'acronymPreview', related: ['acronym', 'acro'],
    })),
    ...glossary,
  ];
}

const otherCommands = [
  command('usepackage', 'source', [declared('[options]'), declared('{package}')],
    {related: [...new Set(matrix.packages.map(row => row.name)), 'graphicx', 'hyperref']}),
  command('bibitem', 'editable', [declared('[label]'), declared('{key}'), editable('body')], {
    profile: 'xelatex', noteKey: 'bibliographyBody', related: ['thebibliography'],
  }),
  command('bibliography', 'source', [declared('{files}')], {tools: ['BibTeX'], related: ['bibliographystyle']}),
  command('bibliographystyle', 'source', [declared('{style}')], {tools: ['BibTeX']}),
  command('addbibresource', 'source', [declared('{file}')], {packages: ['biblatex'], related: ['printbibliography']}),
  command('nocite', 'source', [declared('{keys|*}')], {noteKey: 'externalBibliography'}),
  command('printbibliography', 'source', [declared('[options]')], {
    packages: ['biblatex', 'biblatex-chicago'], noteKey: 'externalBibliography',
  }),
  command('printbiblist', 'source', [declared('[options]'), declared('{list}')], {
    packages: ['biblatex', 'biblatex-chicago', 'europasscv-bibliography'], noteKey: 'externalBibliography',
  }),
  command('bib', 'render', [declared('{key}'), declared('{type}'), declared('{fields}')],
    {profile: 'xelatex', packages: ['amsrefs'], noteKey: 'amsrefsPreview', related: ['biblist', 'bibdiv']}),
  command('bibselect', 'source', [declared('{file}')], {packages: ['amsrefs'], noteKey: 'externalBibliography'}),
  entry(env('biblist*'), 'render', [declared('[options]')], {profile: 'xelatex', packages: ['amsrefs'], noteKey: 'amsrefsPreview'}),
  command('index', 'source', [declared('[index]'), declared('{entry}')], {
    profile: 'xelatex', noteKey: 'generatedIndex', related: ['makeindex', 'printindex'],
  }),
  command('makeindex', 'source', null, {noteKey: 'generatedIndex', related: ['index', 'printindex']}),
  command('printindex', 'render', [rendered('[index]'), declared('[prologue]')], {
    packages: ['makeidx','imakeidx','index'], noteKey: 'generatedIndex', related: ['index', 'makeindex'],
  }),
  command('printnomenclature', 'render', [declared('[label width]')], {
    packages: ['nomencl'], noteKey: 'generatedIndex', related: ['nomenclature'],
  }),
  command('makenoidxglossaries', 'source', [], {packages: ['glossaries'], related: ['printnoidxglossaries']}),
  command('printnoidxglossaries', 'render', [], {
    packages: ['glossaries'], noteKey: 'glossaryPreview', related: ['makenoidxglossaries', 'gls'],
  }),
  command('printnoidxglossary', 'render', [rendered('[title=…]')], {
    packages: ['glossaries'], noteKey: 'glossaryPreview', related: ['makenoidxglossaries', 'gls'],
  }),
  command('acro', 'source', [declared('{label}'), declared('[short]'), declared('{long}')], {packages: ['acronym']}),
  command('DeclareAcronym', 'source', [declared('{label}'), declared('{properties}')], {packages: ['acro']}),
  command('acsetup', 'source', ['single', 'minimal-usage', 'single-style', 'first-style', 'subsequent-style'].map(declared),
    {packages: ['acro'], profile: 'xelatex', noteKey: 'acronymPreview'}),
  command('acresetall', 'source', [], {profile: 'xelatex', packages: ['acronym', 'acro']}),
  ...['acreset', 'acuse'].map(name => command(name, 'source', [declared('{label}')], {profile: 'xelatex', packages: ['acro']})),
  command('printacronyms', 'render', [], {packages: ['acro'], profile: 'xelatex', noteKey: 'acronymPreview'}),
  command('newglossaryentry', 'source', [declared('{label}'), ...[
    'name', 'description', 'plural', 'sort', 'text', 'first', 'symbol',
  ].map(declared)], {profile: 'xelatex', packages: ['glossaries', 'glossaries-extra'], noteKey: 'glossaryPreview'}),
  command('newacronym', 'source', [declared('{label}'), declared('{short}'), declared('{long}')],
    {profile: 'xelatex', packages: ['glossaries', 'glossaries-extra']}),
  command('loadglsentries', 'source', [declared('[type]'), declared('{file}')],
    {packages: ['glossaries'], noteKey: 'externalGlossary'}),
  command('makeglossaries', 'source', [], {packages: ['glossaries'], tools: ['makeglossaries']}),
  command('printglossary', 'render', [rendered('[title=…]'), declared('[type=…]')], {
    profile: 'xelatex', packages: ['glossaries'], noteKey: 'glossaryType', related: ['printglossaries', 'gls'],
  }),
  command('printglossaries', 'render', [], {
    profile: 'xelatex', packages: ['glossaries'], noteKey: 'glossaryPreview', related: ['printglossary'],
  }),
];

const driverOptions = ['xetex', 'luatex', 'pdftex'].map((name, index) =>
  parameter('[' + name + ']', 'source', {onlyEngine: ['xelatex', 'lualatex', 'pdflatex'][index]}));
const engineSpecific = [
  {
    syntax: cmd('xeCJKsetup'), category: 'text', status: 'render', packages: ['xeCJK'],
    profile: 'xelatex', onlyEngine: 'xelatex',
    parameters: ['PunctStyle', 'CJKglue', 'CJKecglue'].map(key =>
      parameter('{' + key + '=…}', 'render', {onlyEngine: 'xelatex'})),
  },
  ...['graphicx', 'graphics', 'hyperref'].map(name =>
    entry(use(name), 'source', [...driverOptions], {noteKey: 'driver', related: [name, 'usepackage']})),
  ...[
    ['XeTeXlinebreaklocale', '"locale-id"'],
    ['XeTeXlinebreakskip', '= glue'],
    ['XeTeXlinebreakpenalty', '= integer'],
  ].map(([name, syntax]) => ({
    syntax: cmd(name), category: 'document', status: 'source',
    onlyEngine: 'xelatex', parameters: [parameter(syntax, 'source', {onlyEngine: 'xelatex'})],
  })),
];

// Build these rows from the same descriptors used for editing. The presence
// of a package in this index never upgrades an engine test to editor support.
function addPackageCoverage(entries) {
  const indexed = new Map(entries.map(item => [item.syntax, item]));
  const add = item => {
    if (!indexed.has(item.syntax)) {
      entries.push(item);
      indexed.set(item.syntax, item);
    }
    return indexed.get(item.syntax);
  };
  for (const {name, label} of packageCatalog) {
    const setup = Object.hasOwn(packageSettings, name) ? packageSettings[name] : null;
    const commands = Object.hasOwn(packageSignatures, name) ? packageSignatures[name] : {};
    const item = add(entry(use(name), 'partial', null, {
      category: 'document', en: label[1], zh: label[0],
      ...(name === 'xeCJK' ? {onlyEngine: 'xelatex'} : {}),
    }));
    item.provider = 'Modules › Packages';
    for (const [[zh, en], choices] of packageSwitches[name] ?? []) {
      item.parameters ??= [];
      for (const [flag, [optionZh, optionEn]] of choices)
        item.parameters.push(parameter('[' + flag + ']', 'module', {zh: zh + ' · ' + optionZh, en: en + ' · ' + optionEn}));
    }
    item.related = [...new Set([...(item.related ?? []), ...Object.keys(commands), ...Object.keys(printSignatures[name] ?? {}), ...(setup ? [setup.command] : [])])];
    for (const [key, [signature, ...labels]] of Object.entries(commands)) {
      const args = signature.split(' ').map((kind, i) => {
        const [zh, en] = labels[i];
        const syntax = kind === 's' ? '*' : kind === 'o' ? '[…]' :
          kind.startsWith('t') ? kind.slice(1) : kind.startsWith('d') ? kind[1] + '…' + kind[2] : '{…}';
        return parameter(syntax, 'editable', {zh, en});
      });
      const existing = indexed.get(cmd(key));
      if (existing?.packages && !existing.packages.includes(name)) {
        const providers = existing.packages;
        existing.parameters = [
          ...existing.parameters.map(arg => ({...arg, packages: arg.packages ?? providers})),
          ...args.map(arg => ({...arg, packages: [name]})),
        ];
        existing.packages = [...providers, name];
        if (key === 'unit' || key === 'qty') existing.provider = 'Modules › Objects';
        continue;
      }
      const fields = ['foreignlanguage', 'textenglish', 'ifboolexpr', 'ifthenelse', 'ifbool', 'iftoggle', 'EuScript'].includes(key);
      const row = add(command(key, fields ? 'fields' : 'editable', args, {
        category: 'document', packages: [name],
        provider: key === 'subcaptionbox' ? 'Modules › Objects › Captions' :
          ['mhchem', 'siunitx'].includes(name) ? 'Modules › Objects › Units & reactions' : 'Modules › Objects › Arguments',
        en: 'Argument fields for a literal call with an unambiguous package signature.',
        zh: '仅在可确定宏包签名的直接调用中编辑参数。',
      }));
      if (['shadowbox','wshadowbox','doublebox','ovalbox','Ovalbox','eqmakebox','eqframebox','eqparbox'].includes(key)) {
        row.en = 'For plain boxes in one run, use Edit Contents to edit each label separately. Equal widths apply inside the run.';
        row.zh = '同一组纯文本盒子可用“编辑内容”分别修改。等宽只在组内生效。';
      }
      if (key === 'hdashrule') {
        row.en = 'Preview a pair of literal dash and gap lengths. Edit the width, thickness and pattern in Edit Command Arguments.';
        row.zh = '预览一对实线和间隔长度。用“编辑命令参数”更改宽度、粗细和虚实间距。';
      }
      if (name === 'babel' || name === 'polyglossia') {
        row.en = 'Requires explicit English language setup. Plain text preview only. Hyphenation follows TeX.';
        row.zh = '需要显式启用英语。仅预览纯文本，断词以 TeX 为准。';
      }
    }
    for (const [key, [zh, en], value] of extensionPresets[name] ?? []) {
      item.parameters ??= [];
      item.parameters.push(parameter('[' + (value === undefined ? key : key + '=' + value) + ']',
        'editable', {zh, en}));
    }
    const preview=(key,parameters,en,zh)=>{
      if(!item.related.includes(key))item.related.push(key);
      const row=add(command(key,'render',parameters.map(arg=>parameter(arg,'render')),
        {category:'document',packages:[name],en,zh}));
      if(row.status==='editable'){
        row.en+=' '+en;
        row.zh+=zh;
      }
    };
    if(name==='eurosym'){
      preview('EUR',['{12.50}'],'Literal amount with the default, left or right symbol position.','预览字面金额和默认、左侧或右侧的欧元符号。');
      preview('euro',[],'Unicode preview of the official euro sign.','使用 Unicode 字符预览欧元符号。');
    }
    if(name==='pifont')preview('ding',['{51}'],'Unicode checks and crosses for 51, 52, 55 and 56.','编号 51、52、55、56 预览勾号和叉号。');
    if(name==='csquotes')preview('enquote',['{…}'],
      'A word or one nested quotation with default American marks, including English Babel.',
      '默认美式引号下可预览单词或一层嵌套引文，包括只启用英语的 Babel。');
    if(name==='physics'){
      preview('norm',['{v}'],'Editable inline norm with automatic delimiters.','行内范数支持自动定界符和参数编辑。');
      preview('braket',['{a}','{b}'],'Editable two-state inner product with an unambiguous provider.',
        '命令来源明确时可编辑双参数内积。');
    }
    if(name==='physics')for(const key of ['dv','derivative'])preview(key,['[n]','{f}','{x}'],
      'MathLive projects literal orders and keeps the function and variable editable.',
      'MathLive 可显示字面阶数，并保留函数和变量的编辑。');
    if(name==='fancyvrb')preview('Verb',['!…!'],'Simple delimited text with default settings.','默认设置下的简单定界文本。');
    if(name==='listings')item.related.push('lstinline');
    for(const [environment,definitions] of [[false,extensionCommands],[true,extensionEnvironments]]){
      for(const [key,[signature,...labels]] of Object.entries(definitions[name]??{})){
        const syntax=environment?env(key):cmd(key);
        item.related.push(key);
        const args=signature.split(' ').map((kind,i)=>parameter(({s:'*',o:'[…]',m:'{…}','d()':'(…)'})[kind],
          'editable',{zh:labels[i][0],en:labels[i][1]}));
        const existing = indexed.get(syntax);
        if (existing) {
          // footnote and footnotehyper provide the same declaration.
          if (!existing.packages || !isDeepStrictEqual(existing.parameters, args))
            throw new Error('Ambiguous package command ' + syntax);
          if (!existing.packages.includes(name)) existing.packages.push(name);
          continue;
        }
        const setup = extensionSettings[name]?.includes(key);
        const row = entry(syntax, 'fields', args, {
          category: 'document', packages: [name],
          ...(setup && {provider: 'Modules › Packages'}),
          en: environment ? 'Opening arguments of an isolated environment only. The body stays in Source.'
            : setup ? 'Fields in an existing literal preamble declaration. Omitted options stay absent.'
            : 'Argument fields for an isolated literal call. Nested calls and rendering depend on context.',
          zh: environment ? '仅编辑独立环境的起始参数，环境正文保留在源码中。'
            : setup ? '编辑导言区已有直接声明的字段，保留省略的选项。'
            : '可编辑独立调用的字面参数。嵌套调用及渲染取决于上下文。',
        });
        if (['subfloat','subtable','subfigure','subcaptionbox','topcaption','bicaption'].includes(key)) {
          row.provider = 'Modules › Objects › Captions';
          row.en = 'Edit existing fields directly inside a figure or table. Omitted arguments stay absent.';
          row.zh = '可在图表环境内编辑已有题注字段，保留省略的参数。';
        } else if (['blockarray','supertabular','thmbox','addmargin','dirtree','ocg'].includes(key)) {
          row.provider = 'Edit Contents';
          row.en = 'Edit Contents changes literal text in a recognized preview. Edit Command Arguments keeps its own options and delimiters.';
          row.zh = '在识别出的预览上用“编辑内容”修改字面文本。选项和参数仍可用“编辑命令参数”修改。';
        } else if (['pgfplotstabletypeset','verbatimtabinput','listinginput','import'].includes(key)) {
          row.en = 'A literal path can display an attached text file. Change the path in Edit Command Arguments. Missing or complex inputs keep their source.';
          row.zh = '字面路径可预览已附加的简单文本文件。用“编辑命令参数”更改路径，缺件或复杂输入保留源码。';
        } else if (name === 'xstring') {
          row.en = 'Unstarred literal alphanumeric input only. Use decimal counts and positions. Assignments keep their source.';
          row.zh = '仅预览无星号的字母数字字面量，次数和位置使用十进制。结果赋值保留源码。';
        } else if (key === 'DTLread') {
          row.en = 'Requires datatool 3. Project export follows literal filenames only.';
          row.zh = '需要 datatool 3。工程导出仅追踪字面文件名。';
        } else if (key === 'tasks') {
          row.provider = 'Modules › Objects › Tasks';
          row.en = 'Edit opening options and the column count in Modules › Objects › Tasks.';
          row.zh = '在模块 › 对象 › 任务中编辑环境起始选项和列数。';
        }
        add(row);
      }
    }
    if (Object.hasOwn(packageLibraries, name)) {
      const {command: key, names, title: [zh, en]} = packageLibraries[name];
      item.related.push(key);
      add(command(key, 'module', names.map(library => parameter(library, 'module')), {
        category: 'document', provider: 'Modules › Packages', packages: [name], zh, en,
      }));
    }
    if (setup) {
      const [zh, en] = setup.title;
      const args = setup.choices.map(([key, [zh, en], value]) =>
        parameter(value === undefined ? key : key + '=' + value, 'editable', {zh, en}));
      if (Object.hasOwn(setupTargets, setup.command)) args.unshift(parameter('[…]', 'editable', {zh:'作用对象', en:'Applies to'}));
      const row = add(command(setup.command, 'editable', args, {category: 'document', packages: [name], zh, en}));
      if (!row.packages?.includes(name)) row.packages = [...(row.packages ?? []), name];
      row.provider = 'Modules › Packages › ' + row.packages.join(' / ');
      if (row.onlyEngine === 'xelatex') {
        row.status = 'editable';
        for (const arg of row.parameters) {
          if (setup.choices.some(([key]) => arg.syntax.startsWith('{' + key + '='))) arg.status = 'editable';
        }
      }
    }
  }
  for (const {packages, command: key, label: [zh, en], fields} of packageDefinitions) {
    const args = fields.map(({kind, label: [zh, en]}) =>
      parameter(kind === 'optional' ? '[…]' : '{…}', 'editable', {zh, en}));
    add(command(key, 'editable', args, {packages, zh, en, category: 'document', provider: 'Modules › Packages'}));
  }
  for (const key of ['author','affil']) {
    const fields = configurationModules.find(item => item.id === 'author-blocks').commands[key];
    const args = fields.map(({kind, label: [zh, en]}) =>
      parameter(kind === 'optional' ? '[…]' : '{…}', 'editable', {zh, en}));
    add(command(key, 'editable', args, {category: 'document', provider: 'Modules › Document Setup', packages: ['authblk']}));
  }
  const custom = {category: 'document', provider: 'Modules › Definitions › Commands'};
  const replacement = parameter('{replacement}', 'module');
  const target = declared('{\\name}');
  for (const name of ['newcommand', 'renewcommand', 'providecommand', 'DeclareRobustCommand'])
    add(command(name, 'module', [target, parameter('[count]', 'module'), parameter('[default]', 'module'), replacement], custom));
  for (const name of ['def', 'gdef', 'edef', 'xdef'])
    add(command(name, 'module', [declared('\\name'), declared('#1…#9'), replacement], {
      ...custom, en: 'Undelimited definitions only.', zh: '仅适用于无分隔符的定义。',
    }));
  for (const name of ['New', 'Renew', 'Provide', 'Declare'])
    add(command(name + 'DocumentCommand', 'module', [target, parameter('{signature}', 'module'), replacement], {
      ...custom, packages: ['xparse'], en: 'Static argument signatures only.', zh: '仅适用于可静态识别的参数签名。',
    }));
  add(command('DeclareMathOperator', 'module', [parameter('*', 'module'), target, parameter('{operator}', 'module')],
    {...custom, packages: ['amsopn', 'amsmath', 'mathtools']}));
  const terms = configurationModules.find(m => m.id === 'term-manager');
  const termPackages = {
    newglossaryentry: ['glossaries', 'glossaries-extra'], newacronym: ['glossaries', 'glossaries-extra'],
    newabbreviation: ['glossaries-extra'], DeclareAcronym: ['acro'], acrodef: ['acronym'],
  };
  for (const [key, fields] of Object.entries(terms.commands)) {
    const args = fields.map(({kind, label: [zh, en]}) =>
      parameter(kind === 'optional' ? '[…]' : '{…}', 'editable', {zh, en}));
    const row = add(command(key, 'editable', args));
    row.status = 'editable';
    if (key === 'newglossaryentry') {
      row.parameters = row.parameters.map(arg => ['name', 'description'].includes(arg.syntax)
        ? {...arg, status: 'editable'} : arg);
    } else row.parameters = args;
    row.packages = termPackages[key];
    row.provider = 'Modules › Definitions › Terms';
    row.en = 'Literal preamble declarations. Existing keys are read-only.';
    row.zh = '编辑导言区中的直接声明，保留已有标识符。';
    delete row.noteKey;
    delete row.profile;
  }
  const base = new Set(supportedCommands.map(item => item.syntax));
  const surfaces = {
    'package-manager': 'Packages',
    'environment-manager': 'Definitions', 'theorem-manager': 'Definitions',
    'color-manager': 'Definitions', 'register-manager': 'Definitions', 'tex-conditions': 'Definitions',
    'document-properties': 'Document Setup', 'page-layout-manager': 'Document Setup',
    'font-manager': 'Document Setup', 'language-manager': 'Document Setup',
    'heading-styles': 'Document Setup', 'page-furniture-manager': 'Document Setup',
    'resource-manager': 'Resource Links', 'label-manager': 'Cross-references',
    'figure-settings': 'Objects', 'scientific-manager': 'Objects', 'diagram-manager': 'Objects',
    'frame-manager': 'Objects', 'algorithm-manager': 'Objects', 'listing-manager': 'Objects › Code',
  };
  for (const {id, commands, environments, labels} of configurationModules) {
    if (!surfaces[id]) continue;
    const scope = {category: 'document', provider: 'Modules › ' + surfaces[id], zh: labels[0], en: labels[1]};
    for (const [key, fields] of Object.entries(commands)) {
      if (key === 'pu' || base.has(cmd(key)) || indexed.has(cmd(key))) continue;
      const args = fields.map(({kind, label: [zh, en]}, index) => {
        const pathOnly = id === 'resource-manager' && index !== fields.length - 1;
        return parameter(kind === 'optional' ? '[…]' : '{…}', pathOnly ? 'source' : 'module', {zh, en});
      });
      add(command(key, 'module', args, scope));
    }
    for (const name of environments ?? []) {
      if (!base.has(env(name))) add(entry(env(name), 'module', null, scope));
    }
  }
  for (const item of entries) {
    if (item.syntax.startsWith(cmd('usepackage') + '{')) item.status = 'partial';
  }
  // An audit ID identifies the input, not a successful compilation. None of
  // these rows should inherit the engine result of a different test case.
  for (const block of ['3b', '3e', '3f']) {
    const data = JSON.parse(readFileSync(new URL(
      '../../tests/fixtures/xelatex-' + block + '/acceptance.json', import.meta.url), 'utf8'));
    for (const {id, name, options, optionsRaw, disposition, support} of data.packages) {
      const row = add(entry(use(name), 'unverified', [], {category: 'document'}));
      const option = optionsRaw ?? options;
      const sourceOnly = disposition === 'raw-unimplemented' || support === 'raw';
      row.parameters ??= [];
      row.parameters.push(parameter(option ? '[' + option + ']' : null,
        sourceOnly ? 'source' : 'unverified', {evidence: [id]}));
    }
  }
  for (const name of ['ibltext', 'programsp']) {
    const row = indexed.get(use(name));
    row.en = 'Original style file unavailable. Source is preserved. Both engines require the matching .sty file.';
    row.zh = '缺少原始样式文件，保留源码。两种引擎均需匹配的 .sty 文件才能编译。';
  }
  // These are examples for search only. Editing obtains the signature from
  // the actual style file in the open project, never from this list.
  for (const [name, key, count] of [
    ['deslides', 'innprod', 2], ['present', 'nearbyexample', 1],
    ['presentation', 'codeinline', 1], ['syllabus', 'header', 2], ['mathe', 'folgtnach', 1],
  ]) {
    const owner = indexed.get(use(name));
    owner.status = 'partial';
    owner.provider = 'Modules › Packages › Project';
    const en = 'Requires a matching literal declaration in the loaded project style.';
    const zh = '需在工程加载的样式文件中找到对应的直接声明。';
    owner.en = en;
    owner.zh = zh;
    add(command(key, 'editable', Array.from({length: count}, () => parameter('{…}', 'editable')),
      {packages: [name], category: 'document', provider: 'Modules › Objects › Arguments', en, zh}));
  }
  const brush = indexed.get(use('pbsifont'));
  brush.status = 'partial';
  brush.provider = 'Modules › Packages › Project';
  brush.en = 'Hefferon project style dated 2001/06/19. A pre-existing setting takes precedence over the package option.';
  brush.zh = '适用于 Hefferon 工程 2001/06/19 版样式，外部定义优先于宏包选项。';
  brush.parameters.push(parameter('[yes]', 'module'), parameter('[no]', 'module'));
  for (const [provider, commands] of Object.entries(scientificCommandPackages)) {
    const row = add(entry(use(provider), 'unverified', null, {category: 'math'}));
    row.sourceSensitive = commands.all ?? commands;
  }
  for (const key of ['mintinline', 'mint', 'lstinline']) {
    const minted = key !== 'lstinline';
    const args = [parameter('[options]', 'module')];
    if (minted) args.push(parameter('{language}', 'module'));
    args.push(parameter('|code|', 'module', {en: 'Original delimiter or braces', zh: '保留原分隔符或花括号'}));
    add(command(key, 'module', args, {category: 'document', provider: 'Modules › Objects › Code',
      packages: minted ? ['minted', 'minted2'] : ['listings']}));
  }
  const columns = {category: 'document', packages: ['multicol'], provider: 'Layout'};
  for (const name of ['multicols', 'multicols*']) {
    add(entry(env(name), 'editable', [
      parameter('{columns}', 'editable', {zh: '栏数', en: 'Column count'}),
      declared('[preface]'), declared('[minimum space]'),
    ], columns));
  }
  add(command('columnbreak', 'editable', [declared('[0–4]')], columns));

  // A module groups editing tasks. Its commands do not necessarily share
  // a provider (e.g. pagestyle is kernel syntax, fancyhead needs fancyhdr).
  const links = {
    amsthm: 'newtheorem theoremstyle', amsmath: 'numberwithin',
    tcolorbox: 'newtcolorbox begin{tcolorbox}', xparse: 'NewDocumentEnvironment RenewDocumentEnvironment ProvideDocumentEnvironment DeclareDocumentEnvironment',
    xcolor: 'definecolor providecolor colorlet', color: 'definecolor',
    geometry: 'geometry', setspace: 'setstretch', titlesec: 'titleformat titlespacing',
    fancyhdr: 'fancyhf fancyhead fancyfoot fancypagestyle',
    fontspec: 'setmainfont setsansfont setmonofont newfontfamily', 'unicode-math': 'setmathfont',
    xeCJK: 'setCJKmainfont setCJKsansfont setCJKmonofont newCJKfontfamily',
    babel: 'selectlanguage babelprovide babelfont foreignlanguage',
    polyglossia: 'setmainlanguage setdefaultlanguage setotherlanguage setotherlanguages selectlanguage foreignlanguage',
    microtype: 'SetProtrusion SetExpansion DeclareMicrotypeSet UseMicrotypeSet',
    graphics: 'graphicspath DeclareGraphicsExtensions', graphicx: 'graphicspath DeclareGraphicsExtensions',
    listings: 'lstinputlisting', minted: 'inputminted', minted2: 'inputminted', verbatim: 'verbatiminput',
    tikz: 'begin{tikzpicture}', 'tikz-cd': 'begin{tikzcd}', circuitikz: 'begin{circuitikz}',
    pgfplots: 'begin{axis} begin{semilogxaxis} begin{semilogyaxis} begin{loglogaxis}',
    algorithm: 'begin{algorithm} begin{algorithm*}', algorithm2e: 'begin{algorithm} begin{algorithm*}',
    algorithmicx: 'begin{algorithmic}', algpseudocode: 'begin{algorithmic}',
    mdframed: 'begin{mdframed}', subcaption: 'subcaption', float: 'floatstyle floatplacement newfloat',
    siunitx: 'DeclareSIPrefix DeclareSIQualifier DeclareSIPower',
    etoolbox: Object.keys(configurationModules.find(item => item.id === 'tex-conditions').commands).join(' '),
  };
  for (const [pkg, keys] of Object.entries(links)) {
    for (const key of keys.split(' ')) {
      const row = indexed.get(cmd(key));
      if (row) row.packages = [...new Set([...(row.packages ?? []), pkg])];
    }
  }
  for (const name of configurationModules.find(item => item.id === 'listing-manager').environments) {
    const row = indexed.get(env(name));
    const packages = BLOCK_3E_ENVIRONMENT_INFO.get(name)?.packages;
    if (row && packages) row.packages = packages;
    if (row && name === 'minted') {
      row.parameters = [
        parameter('[options]', 'module'), parameter('{language}', 'module'),
        parameter('…', 'editable', {zh: '原位编辑代码正文', en: 'Edit code in place'}),
      ];
      row.en = 'Edit a closed listing in place with one active provider and a literal language. Final highlighting depends on the native toolchain.';
      row.zh = '仅有一个生效的宏包且语言名明确时，可原位编辑闭合代码块。最终高亮取决于原生编译工具。';
    }
  }
  for (const [name, definitions] of Object.entries(packageEnvironmentSignatures)) {
    const owner = indexed.get(use(name));
    for (const [key, [signature, ...labels]] of Object.entries(definitions)) {
      const syntax = env(key);
      if (!owner.related.includes(syntax.slice(1))) owner.related.push(syntax.slice(1));
      // An existing entry may describe a more specific editor for the body.
      if (supportedCommands.some(row => row.syntax === syntax) || indexed.has(syntax)) continue;
      const args = signature.split(' ').map((kind, index) => {
        const [zh, en] = labels[index];
        return parameter(kind === 'o' ? '[…]' : '{…}', 'module', {zh, en});
      });
      const packages = Object.keys(packageEnvironmentSignatures).filter(provider =>
        Object.hasOwn(packageEnvironmentSignatures[provider], key));
      add(entry(syntax, 'module', args, {packages, category: 'document',
        provider: 'Modules › Objects › Arguments', en: 'Opening arguments', zh: '环境起始参数'}));
    }
  }
  // Also link definitions and term editors when the search is a pasted load.
  for (const row of entries) {
    for (const name of row.packages ?? []) {
      const owner = indexed.get(use(name));
      if (!owner || !row.syntax.startsWith('\\')) continue;
      owner.related ??= [];
      const key = row.syntax.slice(1);
      if (!owner.related.includes(key)) owner.related.push(key);
    }
  }
  return entries;
}

export function commandCatalogueSupplement() {
  return addPackageCoverage([
    ...matrixPackages(), ...matrixEnvironments(), ...citations(),
    ...acronymsAndGlossaries(), ...structuredClone(otherCommands), ...structuredClone(engineSpecific),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = process.argv[2];
  if (!target) throw new Error('Provide the destination path for the generated catalogue');
  writeFileSync(target, JSON.stringify(commandCatalogueSupplement()) + '\n', 'utf8');
}
