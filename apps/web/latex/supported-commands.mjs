import {mathSymbols} from './math-symbols.mjs';
import {mathCommandCatalog} from './command-catalog.mjs';

const command = name => '\\' + name;
const environment = name => '\\begin{' + name + '}';
const parameter = (syntax, status, zh, en) => ({syntax, status, zh, en});
const arg = (syntax, zh, en) => parameter(syntax, 'editable', zh, en);
const render = (syntax, zh, en) => parameter(syntax, 'render', zh, en);
const source = (syntax, zh, en) => parameter(syntax, 'source', zh, en);
const entry = (syntax, category, status, parameters, options = {}) =>
  ({syntax, category, status, parameters, ...options});

const placement = [
  render('[h]', '尽量就地浮动', 'Float near the source position'),
  render('[t]', '页顶', 'Top of the page'),
  render('[b]', '页底', 'Bottom of the page'),
  render('[p]', '浮动页', 'Float page'),
  render('[!htbp]', '用 ! 放宽部分浮动限制，可与 h、t、b、p 组合',
    'Use ! with h, t, b or p to relax some float constraints'),
  render('[H]', '使用 float 宏包，固定在源码位置', 'Place at the source position with the float package'),
];
const imageOptions = [
  arg('width', '图像宽度，可拖动缩放', 'Image width, adjustable by resizing'),
  ...['height', 'totalheight', 'scale', 'angle', 'origin', 'keepaspectratio', 'trim', 'viewport', 'bb', 'clip']
    .map(key => render(key)),
];
const body = () => arg('{text}', '正文', 'Text');
const grouped = (names, category, status, parameters, options) => names.split(' ').map(name =>
  entry(command(name), category, status, parameters, options));
const environments = (names, category, status, parameters, options) => names.split(' ').map(name =>
  entry(environment(name), category, status, parameters, options));

const verified = [
  ...environments('figure figure*', 'figures', 'editable', placement, {
    related: ['includegraphics', 'caption', 'label', 'wrapfigure', 'table'],
    zh: '可视化编辑受支持的图片、图注和标签。定位选项由排版应用。',
    en: 'Edit supported images, captions and labels visually. The layout applies placement options.',
  }),
  entry(environment('wrapfigure'), 'figures', 'editable', [
    render('[lines]', '环绕行数', 'Number of wrapped lines'),
    render('{l|r|i|o|L|R|I|O}', '左右、内外侧及可浮动变体', 'Side and movable placement variants'),
    render('[overhang]', '向页边伸出的距离', 'Distance into the margin'),
    arg('{width}', '可拖动缩放', 'Adjustable by resizing'),
  ], {packages: ['wrapfig'], related: ['figure', 'includegraphics', 'caption']}),
  entry(command('includegraphics'), 'figures', 'editable', [
    arg('{file}', '项目中的图像文件', 'Image file in the project'),
    ...imageOptions,
    ...['align', 'vsmash', 'hsmash', 'smash', 'vshift', 'hshift', 'tmargin', 'bmargin',
      'vmargin', 'lmargin', 'rmargin', 'hmargin', 'margin', 'hide']
      .map(key => render(key, 'graphbox 宏包选项', 'graphbox package option')),
    source('[other keys]', '其他键的支持取决于宏包及写法，未确认的键保留在源码中。',
      'Other keys depend on package and syntax. Unverified keys stay in Source.'),
  ], {packages: ['graphicx'], related: ['figure', 'wrapfigure', 'caption']}),
  entry(command('caption'), 'figures', 'editable', [
    render('[short]', '用于图表目录的短标题', 'Short caption for the list of figures or tables'),
    arg('{text}', '图注或表注正文', 'Figure or table caption'),
  ], {related: ['figure', 'table', 'listoffigures', 'listoftables']}),
  ...environments('table table*', 'tables', 'editable', placement, {related: ['tabular', 'caption', 'figure']}),
  entry(environment('tabular'), 'tables', 'editable', [
    render('[t|c|b]', '垂直对齐位置', 'Vertical alignment'),
    arg('{columns}', '支持常用列格式，例如 l、c、r', 'Common column specifications such as l, c and r'),
  ], {related: ['table', 'tabularx', 'longtable']}),
  entry(environment('tabularx'), 'tables', 'editable', [
    render('{width}', '目标宽度', 'Target width'),
    render('[t|c|b]', '垂直对齐位置', 'Vertical alignment'),
    arg('{columns}', '包含可伸缩的 X 列', 'Includes stretchable X columns'),
  ], {packages: ['tabularx']}),
  entry(environment('longtable'), 'tables', 'editable', [
    render('[l|c|r]', '横向对齐', 'Horizontal alignment'),
    arg('{columns}', '受支持的列格式和单元格', 'Supported column specifications and cells'),
  ], {packages: ['longtable']}),
  ...grouped('section subsection subsubsection chapter part', 'document', 'editable', [
    render('*', '不编号', 'Unnumbered form'),
    render('[short]', '目录短标题', 'Short title in the contents'),
    arg('{title}', '标题正文', 'Heading text'),
  ]),
  ...grouped('title author date', 'document', 'editable', [body()]),
  ...grouped('maketitle tableofcontents listoffigures listoftables', 'document', 'render', []),
  ...grouped('appendix newpage par indent noindent', 'document', 'editable', []),
  ...environments('center quote quotation abstract', 'document', 'editable', []),
  ...environments('itemize enumerate description', 'lists', 'editable', [
    render('[key=value]', '受支持的 enumitem 选项，例如 label、start、leftmargin、nosep',
      'Supported enumitem keys include label, start, leftmargin and nosep'),
  ], {related: ['item']}),
  entry(command('item'), 'lists', 'editable', [
    arg('[label]', '可选的项目标签', 'Optional item label'),
  ], {related: ['itemize', 'enumerate', 'description']}),
  ...grouped('emph textbf textit textsl textsc texttt underline sout textsuperscript textsubscript fbox footnote',
    'text', 'editable', [body()]),
  ...grouped('label ref eqref pageref', 'references', 'editable', [arg('{key}', '标签键', 'Label key')]),
  entry(command('href'), 'references', 'editable', [
    arg('{url}', '链接地址', 'Link URL'), arg('{text}', '链接文字', 'Link text'),
  ], {packages: ['hyperref']}),
  entry(command('url'), 'references', 'editable', [arg('{url}', '链接地址', 'Link URL')], {packages: ['url', 'hyperref']}),
  ...grouped('input include', 'references', 'editable', [
    arg('{file}', '项目内的字面相对路径', 'Literal relative path within the project'),
  ]),
  entry(environment('equation'), 'math', 'editable', []),
  ...environments('equation* align align* gather gather* multline multline* flalign flalign*',
    'math', 'editable', [], {packages: ['amsmath', 'mathtools']}),
  ...environments('alignat alignat*', 'math', 'editable', [
    render('{pairs}', '对齐列对数', 'Number of alignment column pairs'),
  ], {packages: ['amsmath', 'mathtools']}),
  ...environments('matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix cases smallmatrix',
    'math', 'editable', [], {packages: ['amsmath', 'mathtools']}),
  entry(environment('array'), 'math', 'editable', [
    arg('{columns}', '列对齐', 'Column alignment'),
  ]),
  ...grouped('frac dfrac tfrac', 'math', 'editable', [
    arg('{numerator}', '分子', 'Numerator'), arg('{denominator}', '分母', 'Denominator'),
  ]),
  entry(command('sqrt'), 'math', 'editable', [
    arg('[index]', '根指数', 'Root index'), arg('{radicand}', '被开方数', 'Radicand'),
  ]),
  ...grouped('hat check tilde acute grave dot ddot breve bar vec overline underline widehat widetilde overbrace underbrace boxed mathrm mathbf mathit mathbb mathcal mathfrak mathsf mathtt text operatorname',
    'math', 'editable', [arg('{body}', '公式中的内容', 'Content inside the formula')]),
];

const mathAlternatives = [
  ['psmallmatrix', 'pmatrix', null,
    'Use \\begin{pmatrix}…\\end{pmatrix} for an editable parenthesized matrix if the larger size is acceptable.'],
  ['subarray', 'sum', [source('{l|c}', '列对齐', 'Column alignment')],
    'For short conditions, use a single subscript such as \\sum_{i>0,\\,j>0}. Keep subarray if stacked conditions matter.'],
  ['CD', 'array', [],
    'For a simple diagram, use \\begin{array}{ccc} A & \\rightarrow & B \\\\ \\downarrow & & \\downarrow \\\\ C & \\rightarrow & D \\end{array}. Keep CD if you need its diagram layout or arrow labels.'],
  ['mymatrix', 'pmatrix', null,
    'If this custom environment is just a wrapper for pmatrix, use \\begin{pmatrix}…\\end{pmatrix} directly.'],
];
export const environmentAlternatives = new Map(mathAlternatives.map(([name, , , warning]) => [name, warning]));
verified.push(...mathAlternatives.map(([name, alternative, parameters, warning]) =>
  entry(environment(name), 'math', 'source', parameters, {related: [alternative], warning})));

const mathNames = new Set(verified.filter(item => item.category === 'math').map(item => item.syntax));
const metadata = new Map(mathCommandCatalog.map(item => [item.name, item]));
const insertions = [...new Set([...mathSymbols, ...metadata.keys()])]
  .filter(name => !mathNames.has(command(name)))
  .map(name => {
    const item = metadata.get(name);
    return entry(command(name), 'math', 'insertion', null,
      item ? {...item.labels, packages: item.packages} : undefined);
  });

export const supportedCommands = [...verified, ...insertions];

function normalized(text) {
  const query = text.trim();
  const usePackage = /^\\?(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{\s*([^}]+?)\s*\}/.exec(query);
  if (usePackage) return usePackage[1];
  const env = /^\\?begin\s*\{\s*([^}]+?)\s*(?:\}|$)/.exec(query);
  if (env) return env[1];
  if (/^\\\s$/.test(text)) return ' ';
  const literal = query.replace(/^\\/, '');
  const delimited = /^(lstinline|Verb)([!|+/:;=,?~-])[^\r\n]+\2$/.exec(literal);
  if (delimited) return delimited[1];
  return literal.match(/^[A-Za-z]+\*?(?=\s*[\[{])/)?.[0] ?? literal;
}

function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return oneEditApart(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function syntaxKind(syntax) {
  if (/^\\?begin\s*\{/.test(syntax)) return 'environment';
  if (/^\\?(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{/.test(syntax)) return 'package';
  return 'command';
}

export function searchSupportedCommands(query, entries = supportedCommands) {
  const key = normalized(query);
  if (!key) return entries.map(command => ({command, match: 'browse'}));
  const lower = key.toLowerCase();
  const requested = syntaxKind(query.trim());
  const explicit = requested !== 'command' || query.trim().startsWith('\\');
  const grouped = requested === 'package' ? key.split(',').map(name => name.trim()) : null;
  const priority = {command: 0, environment: 1, package: 2};
  const exact = [], matches = [], similar = [];
  for (const item of entries) {
    const name = normalized(item.syntax);
    const text = name.toLowerCase();
    if ((grouped ? grouped.includes(name) : name === key) && (!explicit || syntaxKind(item.syntax) === requested)) {
      exact.push({command: item, match: 'exact'});
    }
    else if (grouped) {
      // A pasted declaration names providers exactly. For example, bm must
      // not pick up bbm, and minted must not select minted2.
      if (item.packages?.some(pkg => grouped.includes(pkg))) similar.push({command: item, match: 'similar'});
    }
    else if (text.includes(lower) || item.syntax.toLowerCase().includes(lower)) matches.push({command: item, match: 'match'});
    else if (item.sourceSensitive?.includes(key) || item.packages?.some(pkg => pkg.toLowerCase() === lower)
      || item.related?.some(other => other.toLowerCase() === lower)
      || (key.length >= 3 && oneEditApart(lower, text))) similar.push({command: item, match: 'similar'});
  }
  exact.sort((a, b) => grouped
    ? grouped.indexOf(normalized(a.command.syntax)) - grouped.indexOf(normalized(b.command.syntax))
    : priority[syntaxKind(a.command.syntax)] - priority[syntaxKind(b.command.syntax)]);
  const linked = new Set(exact.flatMap(({command}) => command.related ?? []));
  const seen = new Set([...exact, ...matches, ...similar].map(({command}) => command));
  for (const item of entries) {
    if (!seen.has(item) && linked.has(grouped ? item.syntax.replace(/^\\/, '') : normalized(item.syntax))) similar.push({command: item, match: 'similar'});
  }
  // A direct link from the exact hit should survive the six-row quick
  // search even when more names containing the same substring are added.
  if (linked.size && !grouped) {
    const direct = [], rest = [];
    for (const result of similar) {
      (linked.has(normalized(result.command.syntax)) ? direct : rest).push(result);
    }
    return [...exact, ...direct, ...matches, ...rest];
  }
  return [...exact, ...matches, ...similar];
}
