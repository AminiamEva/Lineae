import {readFileSync, writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {packageCatalog} from '../../apps/web/latex/document-modules.mjs';
import {staticArgumentEnvironment, staticMacroCommands} from '../../apps/web/latex/environment-definitions.mjs';
import {extensionEnvironments, extensionPresets, extensionSettings} from '../../apps/web/latex/package-extension.mjs';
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
  command('printbibliography', 'source', null, {packages: ['biblatex'], noteKey: 'externalBibliography'}),
  command('bib', 'render', [declared('{key}'), declared('{type}'), declared('{fields}')],
    {profile: 'xelatex', packages: ['amsrefs'], noteKey: 'amsrefsPreview', related: ['biblist', 'bibdiv']}),
  command('bibselect', 'source', [declared('{file}')], {packages: ['amsrefs'], noteKey: 'externalBibliography'}),
  entry(env('biblist*'), 'render', [declared('[options]')], {profile: 'xelatex', packages: ['amsrefs'], noteKey: 'amsrefsPreview'}),
  command('index', 'source', [declared('[index]'), declared('{entry}')], {
    profile: 'xelatex', noteKey: 'generatedIndex', related: ['makeindex', 'printindex'],
  }),
  command('makeindex', 'source', null, {noteKey: 'generatedIndex', related: ['index', 'printindex']}),
  command('printindex', 'source', null, {noteKey: 'generatedIndex', related: ['index', 'makeindex']}),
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
    entry(use(name), 'source', driverOptions, {noteKey: 'driver', related: [name, 'usepackage']})),
  ...[
    ['XeTeXlinebreaklocale', '"locale-id"'],
    ['XeTeXlinebreakskip', '= glue'],
    ['XeTeXlinebreakpenalty', '= integer'],
  ].map(([name, syntax]) => ({
    syntax: cmd(name), category: 'document', status: 'source',
    onlyEngine: 'xelatex', parameters: [parameter(syntax, 'source', {onlyEngine: 'xelatex'})],
  })),
];

// Keep the editor registry out of the public browser bundle. A package load,
// an argument field and a tested engine result have different scopes.
function addPackageForms(entries) {
  const indexed = new Map(entries.map(item => [item.syntax, item]));
  for (const {name} of packageCatalog) {
    const syntax = use(name);
    let pkg = indexed.get(syntax);
    if (!pkg) {
      pkg = entry(syntax, 'partial', null, {
        category: 'document',
        ...(name === 'xeCJK' && {onlyEngine: 'xelatex'}),
        en: 'Edit the load and literal options. Other forms may require Source.',
        zh: '可编辑加载声明及字面选项。其他写法可能需要进入源码。',
      });
      entries.push(pkg);
    }
    pkg.status = 'partial';
    pkg.provider = 'Modules › Packages';
    pkg.related ??= [];
    for (const [key, [zh, en], value] of extensionPresets[name] ?? []) {
      pkg.parameters ??= [];
      pkg.parameters.push(parameter('[' + (value === undefined ? key : key + '=' + value) + ']',
        'editable', {zh, en}));
    }
    const commands = staticMacroCommands(use(name));
    const forms = [...commands.values(), ...Object.keys(extensionEnvironments[name] ?? {})
      .map(key => staticArgumentEnvironment(use(name), key))];
    for (const form of forms) {
      if (form?.package !== name) continue;
      const key = form.name;
      const environment = form.kind === 'environment';
      const syntax = environment ? env(key) : cmd(key);
      pkg.related.push(key);
      const args = form.slots.map(({kind, label: [zh, en]}) =>
        parameter({s: '*', o: '[…]', m: '{…}'}[kind], 'editable', {zh, en}));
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
      if (name === 'xstring') {
        row.en = 'No star modifier. Only literal alphanumeric strings and decimal lengths have inline results. Assignments stay in Source.';
        row.zh = '无星号修饰。仅预览由英文字母、数字和十进制长度构成的直接调用。结果赋值保留源码。';
      } else if (key === 'DTLread') {
        row.en = 'Requires datatool 3. Project export follows literal filenames only.';
        row.zh = '需要 datatool 3。工程导出仅追踪字面文件名。';
      } else if (key === 'tasks') {
        row.en = 'Opening options only. Edit the parenthesized column count in Source.';
        row.zh = '仅提供环境起始选项字段。圆括号中的列数请在源码中编辑。';
      }
      indexed.set(syntax, row);
      entries.push(row);
    }
  }
  return entries;
}

export function commandCatalogueSupplement() {
  return addPackageForms([
    ...matrixPackages(), ...matrixEnvironments(), ...citations(),
    ...acronymsAndGlossaries(), ...otherCommands, ...structuredClone(engineSpecific),
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = process.argv[2];
  if (!target) throw new Error('Provide the destination path for the generated catalogue');
  writeFileSync(target, JSON.stringify(commandCatalogueSupplement()) + '\n', 'utf8');
}
