import {extensionArguments,extensionCommands,extensionEnvironments} from './package-extension.mjs';
import {documentCommandSignature} from './command-signature.mjs';
import {packageCommands,packageSignatures,packageArgumentEnvironments} from './package-commands.mjs';
import {
  sourceStructure, groupEnd, staticCommands, literalEnvironmentClose,
  literalEnvironmentOpening, literalCaptureEnvironments, literalEnvironmentInfo,
  BLOCK_3E_ENVIRONMENT_INFO, BLOCK_3E_PACKAGE_ENVIRONMENTS, BLOCK_3E_CLASS_ENVIRONMENTS,
  BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS, BLOCK_3E_UNRESOLVED_ENVIRONMENTS,
} from './source-structure.mjs';
import {
  graphicsConfigurations, packageConfiguration, scientificPackageConfiguration, tcolorboxLibraryResolution,
  resolveMdframedMethod,
} from './packages.mjs';
import {parseEnumitemDeclarations} from './list-numbering.mjs';
import {algorithm2eOptionProfile} from './algorithm2e-profile.mjs';
import {parseListingOptionFields, normalizeName as normalizeListingName} from './listings.mjs';
import {exerciseEnvironmentOwner as resolveExerciseEnvironment} from './exercise-environments.mjs';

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
  // Core tcolorbox owns only `tcolorbox` (upstream \let\tcolorbox and
  // \let\endtcolorbox); there is no tcolorbox* environment. The block 3D
  // provider table owns this name and its library siblings.
  ['tcolorbox', new Set(['tcolorbox'])],
  ['mdframed', new Set(['mdframed'])],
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

for (const [pkg, environments] of BLOCK_3E_PACKAGE_ENVIRONMENTS) {
  const merged = PACKAGE_ENVIRONMENTS.get(pkg) ?? new Set();
  for (const environment of environments) merged.add(environment);
  PACKAGE_ENVIRONMENTS.set(pkg, merged);
}
for (const [className, environments] of BLOCK_3E_CLASS_ENVIRONMENTS) {
  const merged = CLASS_ENVIRONMENTS.get(className) ?? new Set();
  for (const environment of environments) merged.add(environment);
  CLASS_ENVIRONMENTS.set(className, merged);
}

// ---------------------------------------------------------------------------
// Block 3D: box/frame/shading ownership facts.
//
// A name listed here is never granted by resemblance. It is owned only by a
// provider that the document actually loads: a package (with the tcolorbox
// library that defines it), a document class, a manual-local style package, or
// a document/class/style definition (which is checked before this table). Every
// environment in the block stays Raw at this step; later steps open only the
// explicitly verified text subsets. Library options are read literally from the
// package configuration; `most` is not treated as "all" and no name grants an
// environment it does not define.
// ---------------------------------------------------------------------------

const block3DEnvironment = (name, fields) => [name, {
  name, capture: 'text', required: 0, optional: 0, support: 'raw', effects: [], ...fields,
}];

// `providers` entries are literal: {package} or {package, library}. `classes`
// entries are class names. `local` means the name is only valid when the
// current project defines it (it is never granted by a synthetic alias).
export const BLOCK_3D_ENVIRONMENT_INFO = new Map([
  // tcolorbox core and libraries (upstream tcolorbox 6.4.1).
  block3DEnvironment('tcolorbox', {providers: [{package: 'tcolorbox'}], optional: 1,
    effects: ['tcolorbox', 'upper-lower', 'splittable']}),
  block3DEnvironment('tcblisting', {
    providers: [{package: 'tcolorbox', library: 'listings'}], required: 1, optional: 1,
    capture: 'literal', effects: ['verbatim', 'writes-listing-file', 'listings']}),
  block3DEnvironment('tcboutputlisting', {
    providers: [{package: 'tcolorbox', library: 'listings'}], capture: 'literal',
    effects: ['verbatim', 'writes-listing-file', 'no-visible-output']}),
  block3DEnvironment('tcbraster', {
    providers: [{package: 'tcolorbox', library: 'raster'}], optional: 1, effects: ['raster']}),
  block3DEnvironment('tcbitemize', {
    providers: [{package: 'tcolorbox', library: 'raster'}], optional: 1,
    effects: ['raster', 'tcbitem']}),
  block3DEnvironment('tcboxedraster', {
    providers: [{package: 'tcolorbox', library: 'raster'}], required: 1, optional: 1,
    effects: ['raster', 'outer-tcolorbox']}),
  block3DEnvironment('tcboxeditemize', {
    providers: [{package: 'tcolorbox', library: 'raster'}], required: 1, optional: 1,
    effects: ['raster', 'tcbitem', 'outer-tcolorbox']}),
  block3DEnvironment('tcbclipinterior', {
    providers: [{package: 'tcolorbox', library: 'skins'}], effects: ['tikz-scope', 'clipping'],
    tikzScope: true}),
  block3DEnvironment('tcbclipframe', {
    providers: [{package: 'tcolorbox', library: 'skins'}], effects: ['tikz-scope', 'clipping'],
    tikzScope: true}),
  block3DEnvironment('tcbinvclipframe', {
    providers: [{package: 'tcolorbox', library: 'skins'}], effects: ['tikz-scope', 'clipping', 'inverse'],
    tikzScope: true}),
  block3DEnvironment('tcbcliptitle', {
    providers: [{package: 'tcolorbox', library: 'skins'}], effects: ['tikz-scope', 'clipping'],
    tikzScope: true}),
  block3DEnvironment('boxarraystore', {
    providers: [{package: 'tcolorbox', library: 'magazine'}], required: 1, capture: 'opaque',
    effects: ['global-storage', 'no-visible-output']}),
  block3DEnvironment('tcbexternal', {
    providers: [{package: 'tcolorbox', library: 'external'}], required: 1, optional: 1,
    capture: 'literal', effects: ['verbatim', 'writes-files', 'external-compilation']}),
  block3DEnvironment('extcolorbox', {
    providers: [{package: 'tcolorbox', library: 'external'}], required: 1, optional: 1,
    capture: 'literal', effects: ['writes-files', 'external-compilation', 'generated-environment'],
    generatedBy: 'newtcbexternalizetcolorbox'}),
  block3DEnvironment('tcbposter', {
    providers: [{package: 'tcolorbox', library: 'poster'}], optional: 1,
    effects: ['tikz-picture', 'absolute-placement']}),
  block3DEnvironment('posterboxenv', {
    providers: [{package: 'tcolorbox', library: 'poster'}], required: 1, optional: 1,
    capture: 'literal', effects: ['verbatim', 'writes-files', 'tikz-node'],
    context: 'tcbposter'}),
  block3DEnvironment('tcbposter@coverage', {
    providers: [{package: 'tcolorbox', library: 'poster'}], effects: ['internal', 'redefinable'],
    internal: true}),

  // mdframed. The frame method is reported separately by
  // BLOCK_3D_PACKAGE_INFO/method resolution; ownership does not depend on it.
  block3DEnvironment('mdframed', {providers: [{package: 'mdframed'}], optional: 1,
    effects: ['mdframed', 'splittable']}),

  // framed. memoir also defines these names in the class file; when framed is
  // loaded after memoir, framed re-registers them (memoir.cls AtBeginPackage).
  block3DEnvironment('shaded', {providers: [{package: 'framed'}],
    classes: ['memoir'], effects: ['framed', 'shadecolor', 'splittable']}),
  block3DEnvironment('shaded*', {providers: [{package: 'framed'}],
    effects: ['framed', 'shadecolor', 'splittable', 'margin-edge']}),
  block3DEnvironment('leftbar', {providers: [{package: 'framed'}],
    classes: ['memoir'], effects: ['framed', 'left-rule', 'splittable']}),

  // ascmac: `itembox` takes [alignment]{title}. The package is not installed
  // in every TeX Live profile; ownership is still the package's, and the
  // compile check must report the missing package instead of pretending.
  block3DEnvironment('itembox', {providers: [{package: 'ascmac'}], required: 1, optional: 1,
    effects: ['ascmac-screen-box']}),

  // memoir class environments (memoir.cls).
  block3DEnvironment('boxedverbatim', {classes: ['memoir'], capture: 'literal',
    effects: ['verbatim', 'splittable', 'line-numbers']}),
  block3DEnvironment('fboxverbatim', {classes: ['memoir'], capture: 'literal',
    effects: ['verbatim', 'atomic']}),
  block3DEnvironment('qframe', {classes: ['memoir'], effects: ['framed', 'quotation-aware']}),

  // Manual-local tcolorbox doc styles. These packages define the names at the
  // time they are loaded; they are never granted without the style package.
  block3DEnvironment('boxTcbKey', {
    providers: [{package: 'tcolorbox.doc.s_main', localStyle: true}], required: 3,
    effects: ['documentation-key']}),
  block3DEnvironment('pabox', {
    providers: [{package: 'tcolorbox.doc.s_snippet', localStyle: true}],
    required: 1, optional: 1, effects: ['auto-counter', 'section-relative']}),
  block3DEnvironment('mycbox', {
    providers: [{package: 'tcolorbox.doc.s_snippet', localStyle: true}], required: 1,
    capture: 'literal', effects: ['auto-counter', 'verbatim', 'writes-listing-file']}),
  block3DEnvironment('phbox', {
    providers: [{package: 'tcolorbox.doc.s_snippet', localStyle: true}],
    required: 1, optional: 1, effects: ['auto-counter', 'custom-number-format']}),

  // Names with no standard provider: only a document/class/style definition
  // in this project may own them.
  block3DEnvironment('mybox', {local: true, required: 1, optional: 1}),
  block3DEnvironment('pabox2', {local: true, required: 1, optional: 1,
    effects: ['auto-counter', 'label-type']}),
  block3DEnvironment('mybluebox', {local: true, required: 1, optional: 1,
    effects: ['auto-counter', 'cleveref']}),
  block3DEnvironment('testbox', {local: true, optional: 1,
    effects: ['enhanced-skin', 'shadow', 'borderline', 'underlay', 'watermark']}),
  block3DEnvironment('flipbox', {local: true, required: 1, optional: 1,
    effects: ['enhanced-skin', 'flip-title']}),
  block3DEnvironment('mygreenbox', {local: true, required: 1, optional: 1,
    effects: ['enhanced-skin', 'borderline']}),
  block3DEnvironment('myblock', {local: true, required: 1, optional: 1,
    effects: ['breakable', 'beamer-skin']}),
  block3DEnvironment('freebox', {local: true, optional: 1,
    effects: ['breakable', 'custom-paths', 'watermark']}),
  block3DEnvironment('rainbow', {local: true,
    effects: ['breakable', 'textmarker', 'gradient']}),
  block3DEnvironment('fitting', {local: true, required: 1, optional: 1,
    effects: ['fitbox', 'fixed-size']}),
  block3DEnvironment('myshadowbox', {local: true, effects: ['mdframed', 'pstricks-shadow']}),
  block3DEnvironment('shadefigure', {local: true, effects: ['float', 'shaded']}),
  block3DEnvironment('shadetable', {local: true, effects: ['float', 'shaded']}),
  block3DEnvironment('shadecode', {local: true, capture: 'literal', effects: ['verbatim', 'shaded']}),
  block3DEnvironment('remarkbox', {local: true, optional: 1, effects: ['float', 'counter', 'list-file']}),
  block3DEnvironment('textbox', {local: true, optional: 1, effects: ['float', 'floatrow']}),
  block3DEnvironment('textbox*', {local: true, optional: 1, effects: ['float', 'floatrow', 'wide']}),
  block3DEnvironment('QuellcodeRahmen', {local: true, effects: ['addmargin', 'minipage', 'rules']}),
  block3DEnvironment('shadequote', {local: true, required: 1, optional: 1,
    effects: ['snugshade', 'quote', 'tikz-quotes']}),
  block3DEnvironment('BoxI', {local: true, optional: 1, effects: ['theorem', 'shadethm']}),
  block3DEnvironment('BoxII', {local: true, optional: 1, effects: ['theorem', 'shadethm']}),
  block3DEnvironment('boxtheorem L', {local: true, optional: 1, effects: ['theorem', 'thmbox=L']}),
  block3DEnvironment('boxtheorem M', {local: true, optional: 1, effects: ['theorem', 'thmbox=M']}),
  block3DEnvironment('boxtheorem S', {local: true, optional: 1, effects: ['theorem', 'thmbox=S']}),
]);

export function block3DEnvironmentInfo(name) {
  return BLOCK_3D_ENVIRONMENT_INFO.get(name) ?? null;
}

// Block 3D environments whose standard behaviour writes files, captures
// verbatim, fits fonts iteratively or starts an external compilation. They are
// always a Raw source boundary; success of a test-side XeLaTeX run is evidence
// about TeX, never a product execution capability.
export const BLOCK_3D_EXECUTION_BOUNDARIES = new Map([
  ['tcblisting', {capture: 'literal', writesFiles: true,
    reason: 'tcblisting captures verbatim into the listings path'}],
  ['tcboutputlisting', {capture: 'literal', writesFiles: true,
    reason: 'tcboutputlisting only writes the captured body to a listing file'}],
  ['tcbexternal', {capture: 'literal', writesFiles: true, externalCompilation: true,
    reason: 'tcbexternal writes a snippet and expects an external compilation'}],
  ['extcolorbox', {capture: 'literal', writesFiles: true, externalCompilation: true,
    reason: 'a declared externalized tcolorbox and its generated PDF'}],
  ['fitting', {capture: 'text', fitting: true,
    reason: 'iterative fixed-size font fitting'}],
  ['mycbox', {capture: 'literal', writesFiles: true,
    reason: 'a declaration-generated tcblisting with listing-file semantics'}],
]);
export function block3DExecutionBoundary(name) {
  return BLOCK_3D_EXECUTION_BOUNDARIES.get(name) ?? null;
}

// tcolorbox libraries that the loaded package configuration actually selects.
// The view reads the first effective load exactly as packageConfiguration did;
// it never mutates optionsRaw.
export function block3DLoadedTcolorboxLibraries(loaded) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === 'tcolorbox');
  if (!entry) return null;
  const load = entry.loads?.[0];
  const semanticOptions = load?.semanticOptions ??
    (load?.options ?? entry.options ?? []).map(option => String(option?.semantic ?? '').trim()).filter(Boolean);
  const opaque = Boolean(entry.opaque || entry.loads?.some(item => item.opaque));
  return tcolorboxLibraryResolution(semanticOptions, {
    engine: loaded?.packageConfiguration?.engine ?? 'xelatex', opaque,
  });
}

function block3DProviderMatches(info, loaded) {
  const packages = effectiveEnvironmentPackages(loaded);
  const names = new Set(packages.map(pkg => pkg.name));
  const classes = new Set((loaded?.documentClasses ?? [])
    .map(entry => String(entry.name ?? '').trim().toLowerCase())
    .filter(Boolean));
  const libraries = block3DLoadedTcolorboxLibraries(loaded);
  for (const provider of info.providers ?? []) {
    if (!names.has(provider.package)) continue;
    if (provider.package === 'tcolorbox') {
      if (!libraries?.known) continue;
      // `listings@core` is the implementation library that defines
      // tcblisting/tcboutputlisting; minted loads it too. A requested
      // `listingsutf8` is reported as `listings` under XeLaTeX.
      const hasLibrary = !provider.library ||
        libraries.libraries.includes(provider.library) ||
        libraries.requested.includes(provider.library) ||
        (provider.library === 'listings' && libraries.libraries.includes('listings@core'));
      if (!hasLibrary) continue;
      return {name: info.name, owner: 'package', package: provider.package,
        ...(provider.library && {library: provider.library}),
        ...(provider.localStyle && {localStyle: true})};
    }
    return {name: info.name, owner: 'package', package: provider.package,
      ...(provider.localStyle && {localStyle: true})};
  }
  for (const className of info.classes ?? []) {
    if (classes.has(className)) return {name: info.name, owner: 'class', className};
  }
  return null;
}

// Ownership result for a Block 3D environment. Returns null when the name is
// not part of this block, otherwise a record whose `owner` may be package,
// class or unresolved. Document/class/style definitions are checked by the
// caller first; a local-only name therefore stays unresolved without one.
export function block3DEnvironmentOwner(name, loaded) {
  const info = BLOCK_3D_ENVIRONMENT_INFO.get(name);
  if (!info) return null;
  return block3DProviderMatches(info, loaded) ?? {name, owner: 'unresolved'};
}

// Complete factual view for one block 3D environment: static provider facts,
// the actual owner, and (for mdframed/tcolorbox) the option state that gates
// later support. It never claims structured support at this step.
export function block3DEnvironmentFacts(name, loaded) {
  const info = BLOCK_3D_ENVIRONMENT_INFO.get(name);
  if (!info) return null;
  const owner = block3DEnvironmentOwner(name, loaded);
  const tcolorbox = info.providers?.some(provider => provider.package === 'tcolorbox')
    ? block3DLoadedTcolorboxLibraries(loaded) : null;
  let mdframed = null;
  if (info.providers?.some(provider => provider.package === 'mdframed')) {
    const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === 'mdframed');
    const options = entry?.loads?.[0]?.options ?? entry?.options ?? [];
    mdframed = {
      ...resolveMdframedMethod(loaded?.preamble ?? '', options),
      optionsRaw: entry?.loads?.[0]?.optionsRaw ?? entry?.optionsRaw ?? null,
    };
  }
  return {info, owner, support: 'raw', tcolorbox, mdframed};
}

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

// TeX environment names are not restricted to one word: thmtools' manual
// really declares \declaretheorem[thmbox=L]{boxtheorem L}, and \newenvironment
// accepts that literal name. Keep internal single spaces, but never accept a
// leading/trailing space or a dynamic name.
const validEnvironmentName = name =>
  /^[A-Za-z@][A-Za-z0-9@*._-]*(?: [A-Za-z0-9@*._-]+)*$/.test(name);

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

function copiedCommand(source,index,primitive){
  const start=skipTrivia(source,index);
  const group=!primitive&&braced(source,start);
  if(!group)return controlSequence(source,start);
  const value=group.value.trim();
  return controlSequence(value,0)?.end===value.length?{value,end:group.end}:null;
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

export function readBoldMathDeclaration(source, token) {
  if (token.value !== '\\bmdefine' && token.value !== '\\DeclareBoldMathCommand') return null;
  let cursor = skipTrivia(source, token.end);
  if (token.value === '\\DeclareBoldMathCommand') {
    const option = bracketed(source, cursor);
    if (option) {
      if (option.value.trim() !== 'bold') return null;
      cursor = skipTrivia(source, option.end);
    }
  }
  const name = braced(source, cursor) ?? controlSequence(source, cursor);
  const command = /^\\([A-Za-z]+)$/.exec(name?.value.trim() ?? '')?.[1];
  const body = name && braced(source, name.end);
  return command && body ? {command, body: body.value.trim()} : null;
}

function firstLine(source) {
  return source.split(/[\r\n]/, 1)[0].trim();
}

function xparseVerbatimSpec(spec) {
  let depth = 0;
  for (const char of String(spec ?? '')) {
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (!depth && char === 'c') return true;
  }
  return false;
}

// xsim's \DeclareExerciseType takes a literal type name and a key=value list.
// Only the literal environment names and named keys are recorded; the complete
// key list stays raw because it contains arbitrary TeX templates.
function exerciseTypeFields(sourceText, start) {
  const group = braced(sourceText, start);
  if (!group) return null;
  const keys = {};
  const clean = value => String(value ?? '').trim().replace(/^\{|\}$/g, '').trim();
  let depth = 0, from = 0;
  const pieces = [];
  for (let i = 0; i <= group.value.length; i++) {
    const char = group.value[i];
    if (char === '\\') { i++; continue; }
    if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth = Math.max(0, depth - 1);
    else if ((char === ',' || i === group.value.length) && depth === 0) {
      pieces.push(group.value.slice(from, i));
      from = i + 1;
    }
  }
  for (const piece of pieces) {
    const match = /^\s*([A-Za-z0-9-]+)\s*=\s*([\s\S]*?)\s*$/.exec(piece);
    if (!match) continue;
    keys[match[1]] = clean(match[2]);
  }
  return {keysRaw: group.value, keys, end: group.end};
}

function literalDefinitionKind(begin, end) {
  const opens = /\\(?:verbatim|tcbverbatimwrite|XSIMfilewritestart|XSIMgobblechars)(?![A-Za-z@])|\\begin\{(?:verbatim\*?|minted)\}/.test(begin);
  const closes = /\\(?:endverbatim|endtcbverbatimwrite|XSIMfilewritestop)(?![A-Za-z@])|\\end\{(?:verbatim\*?|minted)\}/.test(end);
  return opens && closes;
}

// Old LaTeX style files still use \documentstyle and \input file.ext. Keep
// literal filenames for the dependency reader; dynamic names stay untouched
// and never become a guessed load.
function inputTarget(source, index) {
  const literalFile = value => /^[A-Za-z0-9_./-]+$/.test(value) ? value : null;
  let cursor = index;
  while (cursor < source.length && /[ \t]/.test(source[cursor])) cursor++;
  if (source[cursor] === '{') {
    const group = braced(source, cursor);
    if (!group) return null;
    const name = literalFile(group.value.trim());
    return name ? {name, end: group.end} : null;
  }
  const bare = /^[^\s{}%\\#]+/.exec(source.slice(cursor));
  if (!bare) return null;
  const name = literalFile(bare[0].trim());
  return name ? {name, end: cursor + bare[0].length} : null;
}

function addPackageCapture(capture, packageName) {
  for (const environment of BLOCK_3E_PACKAGE_ENVIRONMENTS.get(packageName) ?? []) {
    capture.set(environment, {source: 'package', package: packageName});
  }
}

function addClassCapture(capture, className) {
  for (const environment of BLOCK_3E_CLASS_ENVIRONMENTS.get(String(className).toLowerCase()) ?? []) {
    capture.set(environment, {source: 'class', className});
  }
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
  const algorithmCommands = new Map();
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
  const argumentLoads = [], aliases = new Set();
  const loads = [];
  const definitionHistory = [];
  const exerciseDeclarations = [];
  let listingPreamble = '';
  const listingStyles = new Map();
  const capture = new Map(BLOCK_3E_ENVIRONMENT_INFO);

  const record = (name, entry) => {
    if (!name) return;
    const previous = definitions.get(name);
    if (previous) {
      entry = {...entry, redefinition: {
        declaration: previous.declaration, origin: previous.origin, source: previous.source,
      }};
    }
    definitions.delete(name);
    definitions.set(name, entry);
    definitionHistory.push({name, ...entry});
  };

  let skipUntil = 0, preambleEnd=source.length;
  let staticDefinitions;
  function isStatic(index){
    if(!staticDefinitions){
      staticDefinitions=new Set();
      for(const token of staticCommands(source.slice(0,preambleEnd),{definitions:true,environments:true})){
        if(token.value==='\\begin{document}')break;
        staticDefinitions.add(token.index);
      }
    }
    return staticDefinitions.has(index);
  }
  for (const token of sourceStructure(source, {literalEnvironments: capture})) {
    if (token.index < skipUntil) continue;
    if (token.topLevel && token.kind === 'begin' && /^\\begin\{document\}/.test(token.value)){
      preambleEnd=token.index;
      break;
    }
    if (token.kind !== 'command' && token.kind !== 'definition') continue;
    const name = token.value;
    // `definition` tokens already advanced past their replacement text.
    const after = token.index + token.value.length;

    if (name === '\\documentclass' || name === '\\documentstyle') {
      const options = optionalChain(source, after);
      const cls = braced(source, options.index);
      if (cls) {
        const className = cls.value.trim();
        documentClasses.push({
          name: className, options: options.values,
          ...(name === '\\documentstyle' && {declaration: 'documentstyle'}),
        });
        addClassCapture(capture, className);
        if (readFile) loads.push({
          kind: 'class', name: className, origin,
          ...(name === '\\documentstyle' && {declaration: 'documentstyle'}),
        });
        skipUntil = cls.end;
      }
      continue;
    }
    if(name==='\\let'||name==='\\DeclareCommandCopy'||name==='\\RenewCommandCopy'){
      const primitive=name==='\\let';
      const target=copiedCommand(source,after,primitive);
      if(!target)continue;
      const key=target.value.slice(1);
      aliases.add(key);
      let cursor=skipTrivia(source,target.end);
      if(primitive&&source[cursor]==='=')cursor++;
      const rhs=copiedCommand(source,cursor,primitive);
      skipUntil=rhs?.end??target.end;
      // Update the effective binding in source order. Keep the original
      // declarations for editing, never assign their signature to a copy.
      if(token.topLevel&&isStatic(token.index))commands.set(key,{name:key,from:token.index,to:skipUntil,origin,
        kind:'command',declaration:name.slice(1),source:source.slice(token.index,skipUntil),
        copy:true,relax:primitive&&rhs?.value==='\\relax',slots:null,arity:[],body:''});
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
          if(Object.hasOwn(extensionCommands,pkg)||Object.hasOwn(extensionEnvironments,pkg)||
             Object.hasOwn(packageSignatures,pkg)||pkg==='listings'||pkg==='fancyvrb'||pkg==='physics')
            argumentLoads.push({pkg:packages.at(-1),from:token.index});
          addPackageCapture(capture, pkg);
          if (readFile) loads.push({kind: 'package', name: pkg, origin});
        }
        skipUntil = list.end;
      }
      continue;
    }
    if (name === '\\input' || name === '\\include') {
      const target = inputTarget(source, after);
      if (target && target.name) {
        if (readFile) loads.push({
          kind: 'input', name: target.name, origin, declaration: name.slice(1),
        });
        skipUntil = target.end;
      }
      continue;
    }
    if (name === '\\NewEnviron' || name === '\\RenewEnviron' || name === '\\NewEnviron*') {
      // environ.sty stores the whole body in \BODY. qhas.sty declares its
      // question/Mquestion and verbatim stream environments this way. Record
      // the literal begin code only; no body expansion is attempted here.
      let cursor = after;
      if (source[cursor] === '*') cursor = skipTrivia(source, cursor + 1);
      const env = braced(source, cursor);
      if (!env) continue;
      const options = optionalChain(source, env.end, 2);
      const begin = braced(source, options.index);
      if (!begin) continue;
      let end = braced(source, begin.end);
      const endAt = end ? end.end : begin.end;
      if (!end) end = {value: ''};
      skipUntil = endAt;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'environment', origin, declaration: name.replace(/^\\/, ''),
        arity: options.values, begin: begin.value, end: end.value,
        ...(name.endsWith('*') && {star: true}),
        source: source.slice(token.index, endAt), from: token.index,
      });
      if (name.includes('*')) record(envName + '*', {
        name: envName + '*', kind: 'environment', origin, declaration: name.replace(/^\\/, ''),
        arity: options.values, begin: begin.value, end: end.value, star: true,
        source: source.slice(token.index, endAt), from: token.index,
      });
      continue;
    }
    if (name === '\\DeclareExerciseType') {
      const type = braced(source, after);
      const fields = type && exerciseTypeFields(source, type.end);
      if (!type || !fields) continue;
      skipUntil = fields.end;
      const typeName = type.value.trim();
      if (!validEnvironmentName(typeName)) continue;
      exerciseDeclarations.push({
        kind: 'exercise-type', provider: 'xsim', origin, declaration: 'DeclareExerciseType',
        type: typeName, keysRaw: fields.keysRaw, keys: fields.keys,
        exerciseEnv: fields.keys['exercise-env']?.trim() || null,
        solutionEnv: fields.keys['solution-env']?.trim() || null,
        source: source.slice(token.index, fields.end),
      });
      continue;
    }
    if (name === '\\NewQuSolPair' || name === '\\RenewQuSolPair') {
      const question = braced(source, after);
      if (!question) continue;
      let cursor = question.end;
      const questionOptions = optionalChain(source, cursor, 2);
      cursor = questionOptions.index;
      const solution = braced(source, cursor);
      if (!solution) continue;
      const solutionOptions = optionalChain(source, solution.end, 2);
      skipUntil = solutionOptions.index;
      exerciseDeclarations.push({
        kind: 'qu-sol-pair', provider: 'exsheets', origin,
        declaration: name.slice(1), role: 'question',
        exerciseEnv: question.value.trim(), solutionEnv: solution.value.trim(),
        questionOptions: questionOptions.values, solutionOptions: solutionOptions.values,
        source: source.slice(token.index, solutionOptions.index),
      });
      continue;
    }
    if (name === '\\NewLstQuSolPair' || name === '\\RenewLstQuSolPair') {
      let cursor = after;
      const bothOptions = optionalChain(source, cursor, 1);
      cursor = bothOptions.index;
      const exerciseEnv = braced(source, cursor);
      if (!exerciseEnv) continue;
      const exerciseRef = braced(source, exerciseEnv.end);
      if (!exerciseRef) continue;
      const exerciseOptions = optionalChain(source, exerciseRef.end, 1);
      cursor = exerciseOptions.index;
      const solutionEnv = braced(source, cursor);
      if (!solutionEnv) continue;
      const solutionRef = braced(source, solutionEnv.end);
      if (!solutionRef) continue;
      const solutionOptions = optionalChain(source, solutionRef.end, 1);
      skipUntil = solutionOptions.index;
      exerciseDeclarations.push({
        kind: 'lst-qu-sol-pair', provider: 'exsheets-listings', origin,
        declaration: name.slice(1), role: 'question',
        exerciseEnv: exerciseEnv.value.trim(), exerciseRef: exerciseRef.value.trim(),
        solutionEnv: solutionEnv.value.trim(), solutionRef: solutionRef.value.trim(),
        bothOptions: bothOptions.values, exerciseOptions: exerciseOptions.values,
        solutionOptions: solutionOptions.values,
        source: source.slice(token.index, solutionOptions.index),
      });
      continue;
    }
    if (name === '\\Newassociation' || name === '\\Renewassociation') {
      const env = braced(source, after);
      const target = env && braced(source, env.end);
      const handle = target && braced(source, target.end);
      if (!handle) continue;
      skipUntil = handle.end;
      exerciseDeclarations.push({
        kind: 'association', provider: 'answers', origin,
        declaration: name.slice(1), association: env.value.trim(),
        target: target.value.trim(), handle: handle.value.trim(),
        source: source.slice(token.index, handle.end),
      });
      continue;
    }
    if (name === '\\NewTasksEnvironment' || name === '\\RenewTasksEnvironment' ||
        name === '\\NewTasks' || name === '\\RenewTasks') {
      let cursor = after;
      if (source[cursor] === '*') cursor = skipTrivia(source, cursor + 1);
      const options = optionalChain(source, cursor, 1);
      cursor = options.index;
      const env = braced(source, cursor);
      if (!env) continue;
      let item = '\\task';
      let itemArg = null;
      let defaultCount = null;
      if (name.endsWith('Environment')) {
        const at = skipTrivia(source, env.end);
        const itemGroup = source[at] === '{' ? braced(source, at) : null;
        if (itemGroup) {
          item = itemGroup.value.trim();
          cursor = itemGroup.end;
        } else {
          const optionsGroup = optionalChain(source, at, 1);
          if (optionsGroup.values.length && source[optionsGroup.index] === '{') {
            const group = braced(source, optionsGroup.index);
            if (group) { item = group.value.trim(); cursor = group.end; }
          }
        }
        const countAt = skipTrivia(source, cursor);
        if (source[countAt] === '(') {
          const countEnd = source.indexOf(')', countAt + 1);
          if (countEnd > countAt) {
            defaultCount = source.slice(countAt + 1, countEnd).trim();
            cursor = countEnd + 1;
          }
        }
      } else {
        const itemGroup = braced(source, env.end);
        if (itemGroup) { item = itemGroup.value.trim(); itemArg = true; }
      }
      skipUntil = cursor;
      exerciseDeclarations.push({
        kind: 'tasks-environment', provider: 'tasks', origin,
        declaration: name.slice(1), environment: env.value.trim(),
        itemCommand: item, defaultCount, options: options.values,
        source: source.slice(token.index, cursor),
      });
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
      if (!validEnvironmentName(envName)) continue;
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
      let cursor = env.end, arity = [], begin = null, end = null, spec = null, slots;
      if (name.endsWith('DocumentEnvironment')) {
        const specGroup = braced(source, cursor);
        if (!specGroup) continue;
        spec = specGroup.value;
        slots = documentCommandSignature(spec);
        cursor = specGroup.end;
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
      if (!validEnvironmentName(envName)) continue;
      const literal = literalDefinitionKind(begin.value, end.value) ||
        (spec !== null && xparseVerbatimSpec(spec));
      const classified = environmentDefinitionType({
        kind: 'environment', begin: begin.value, end: end.value, arity,
      });
      record(envName, {
        name: envName, kind: 'environment', origin,
        declaration: name.slice(1), arity, slots, begin: begin.value, end: end.value,
        ...(spec !== null && {spec}),
        ...(literal && {literal: true}),
        ...(classified && {definitionType: classified.definitionType}),
        source: source.slice(token.index, end.end), from: token.index,
      });
      const info = BLOCK_3E_ENVIRONMENT_INFO.get(envName);
      if (literal) capture.set(envName, {source: 'definition', origin});
      else if (info?.capture === 'opaque' || BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS.has(envName)) {
        capture.set(envName, {source: 'definition', origin});
      } else if (info) capture.delete(envName);
      continue;
    }
    if (name === '\\lstnewenvironment' || name === '\\renewlstnewenvironment') {
      let cursor = after;
      if (source[cursor] === '*') cursor = skipTrivia(source, cursor + 1);
      const env = braced(source, cursor);
      if (!env) continue;
      const options = optionalChain(source, env.end, 2);
      const begin = braced(source, options.index);
      if (!begin) continue;
      const end = braced(source, begin.end);
      if (!end) continue;
      skipUntil = end.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'lstnewenvironment', origin,
        declaration: name.slice(1), arity: options.values,
        begin: begin.value, end: end.value, literal: true,
        source: source.slice(token.index, end.end), from: token.index,
      });
      capture.set(envName, {source: 'definition', origin});
      continue;
    }
    if (name === '\\lstset') {
      const argument = braced(source, after);
      if (!argument) continue;
      skipUntil = argument.end;
      continue;
    }
    if (name === '\\lstdefinestyle' || name === '\\lst@definestyle') {
      const options = optionalChain(source, after, 1);
      const style = braced(source, options.index);
      const keys = style && braced(source, style.end);
      if (!keys) continue;
      listingPreamble += source.slice(token.index, keys.end) + '\n';
      const styleName = style.value.trim();
      if (styleName) {
        const fields = parseListingOptionFields(keys.value, 0, keys.value.length) ?? [];
        const references = fields.flatMap(field => field.key === 'style' && field.hasValue
          ? [normalizeListingName(String(field.valueRaw ?? '').replace(/[{}\s]/g, ''))]
          : []);
        listingStyles.set(normalizeListingName(styleName), {
          name: styleName, origin, source: source.slice(token.index, keys.end), references,
        });
      }
      skipUntil = keys.end;
      continue;
    }
    if (name === '\\lstdefinelanguage' || name === '\\lst@definelanguage') {
      let cursor = optionalChain(source, after, 1).index;
      const language = braced(source, cursor);
      if (!language) continue;
      cursor = language.end;
      const baseDialect = optionalChain(source, cursor, 1);
      if (baseDialect.values.length) {
        const baseName = braced(source, baseDialect.index);
        if (!baseName) continue;
        cursor = baseName.end;
      }
      const fields = braced(source, cursor);
      if (!fields) continue;
      listingPreamble += source.slice(token.index, fields.end) + '\n';
      skipUntil = fields.end;
      continue;
    }
    if (name === '\\DefineVerbatimEnvironment' || name === '\\RecustomVerbatimEnvironment') {
      const env = braced(source, after);
      if (!env) continue;
      const base = braced(source, env.end);
      if (!base) continue;
      const options = braced(source, base.end);
      if (!options) continue;
      skipUntil = options.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      const entry = {
        name: envName, kind: 'verbatim-environment', origin,
        declaration: name.slice(1), base: base.value.trim(),
        options: options.value, arity: ['1'],
        begin: '', end: '', literal: true,
        source: source.slice(token.index, options.end),
      };
      record(envName, entry);
      const starName = envName + '*';
      record(starName, {...entry, name: starName, star: true});
      capture.set(envName, {source: 'definition', origin});
      capture.set(starName, {source: 'definition', origin});
      continue;
    }
    if (name === '\\newtcblisting' || name === '\\renewtcblisting') {
      let cursor = after;
      const init = bracketed(source, cursor);
      if (init) cursor = init.end;
      const env = braced(source, cursor);
      if (!env) continue;
      const options = optionalChain(source, env.end, 2);
      const config = braced(source, options.index);
      if (!config) continue;
      skipUntil = config.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'tcblisting', origin, declaration: name.slice(1),
        arity: options.values, begin: config.value, end: '', literal: true,
        source: source.slice(token.index, config.end),
      });
      capture.set(envName, {source: 'definition', origin});
      continue;
    }
    if (name === '\\newtcbexternalizetcolorbox' || name === '\\renewtcbexternalizetcolorbox') {
      const env = braced(source, after);
      const base = env && braced(source, env.end);
      const options = base && braced(source, base.end);
      const beginEnd = options && braced(source, options.end);
      if (!beginEnd) continue;
      skipUntil = beginEnd.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'tcbexternalizetcolorbox', origin,
        declaration: name.slice(1), base: base.value.trim(),
        options: options.value, beginEndOptions: beginEnd.value,
        arity: [], begin: '', end: '', literal: true,
        source: source.slice(token.index, beginEnd.end),
      });
      capture.set(envName, {source: 'definition', origin});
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
      if (!validEnvironmentName(envName)) continue;
      skipUntil = counter.end;
      record(envName, {
        name: envName, kind: 'boxedtheorem', origin,
        options: options.values, title: title.value, shared: counter.value.trim(),
        source: source.slice(token.index, counter.end),
      });
      continue;
    }
    if (name === '\\declaretheorem') {
      // thmtools: \declaretheorem[shaded=...,thmbox=...]{Name}. The literal name
      // is recorded with the option source; the environment stays Raw until a
      // complete theorem/shadethm/thmbox model exists.
      let cursor = after;
      const starred = source[cursor] === '*';
      if (starred) cursor++;
      const options = optionalChain(source, cursor, 1);
      const env = braced(source, options.index);
      if (!env) continue;
      skipUntil = env.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'theorem-declaration', origin,
        declaration: name.slice(1), starred, options: options.values,
        source: source.slice(token.index, env.end),
      });
      continue;
    }
    if (name === '\\DeclareNewFloatType') {
      // floatrow creates a floating environment rather than a text box.
      const env = braced(source, after);
      const config = env && braced(source, env.end);
      if (!env || !config) continue;
      skipUntil = config.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'float-type', origin,
        declaration: 'DeclareNewFloatType', options: config.value,
        source: source.slice(token.index, config.end),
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
      if (!validEnvironmentName(floatName)) continue;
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
      if (!validEnvironmentName(floatName)) continue;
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
    if (name === '\\tcbmakedocSubKey') {
      // tcolorbox's manual style generates a documentation marker environment
      // such as boxTcbKey. It is not a public box; keep the literal name only.
      const env = braced(source, after);
      const keyPath = env && braced(source, env.end);
      if (!env || !keyPath) continue;
      skipUntil = keyPath.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'documentation-key', origin,
        declaration: 'tcbmakedocSubKey', keyPath: keyPath.value.trim(),
        begin: '', end: '', source: source.slice(token.index, keyPath.end),
      });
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
    if (name === '\\newmdenv' || name === '\\renewmdenv') {
      // mdframed's \newmdenv[options]{name}; the option string is source kept
      // and the environment remains a local definition, never a package alias.
      const options = optionalChain(source, after, 1);
      const env = braced(source, options.index);
      if (!env) continue;
      skipUntil = env.end;
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'mdenv', origin, declaration: name.slice(1),
        options: options.values, begin: '', end: '', literal: false,
        source: source.slice(token.index, env.end),
      });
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
      const envName = env.value.trim();
      if (!validEnvironmentName(envName)) continue;
      record(envName, {
        name: envName, kind: 'tcolorbox', origin,
        declaration: name.slice(1), arity: options.values,
        init: init?.value ?? null,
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
      if (name !== '\\providecommand' || !commands.has(target) || commands.get(target).relax) commands.set(target, command);
      continue;
    }
    if (name === '\\algnewcommand' || name === '\\algrenewcommand') {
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
      const arity = options.values[0] === undefined ? '0' : options.values[0].trim();
      const previous = algorithmCommands.get(target);
      algorithmCommands.set(target, {
        name: target, kind: 'algorithm-command', origin,
        declaration: name.slice(1), arity,
        body: body.value, source: source.slice(token.index, body.end),
        ...(previous && {redefinition: {
          declaration: previous.declaration, origin: previous.origin, source: previous.source,
        }}),
      });
      continue;
    }
    if (name === '\\@namedef') {
      const target = braced(source, after);
      const body = target && braced(source, target.end);
      if (body) skipUntil = body.end;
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
    if (!end || command.copy) continue;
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
  const argumentPackages=argumentLoads.filter(load=>isStatic(load.from)).map(load=>load.pkg);
  const orderedDifferentials=argumentPackages.some(pkg=>pkg.name==='physics'&&!pkg.options.length)&&
    !packages.some(pkg=>pkg.name==='siunitx'||pkg.name==='physics'&&pkg.options.length)&&
    !['dv','derivative','diffd'].some(name=>aliases.has(name)||commands.has(name))&&
    !/\\PassOptionsToPackage\b/.test(source);
  return {definitions, commands, algorithmCommands,argumentPackages,aliases,orderedDifferentials,
    commandDeclarations: commandDeclarations.filter(command => isStatic(command.from)),
    theorems, floats, columnTypes, tabcolsep, extrarowheight, tabularxColumn, longtableCaptionWidth,
    tableRegisters,tabuSpacing,cellBoxRedefined,gapedCells,cellGapes,documentClasses,packages,loads,preambleEnd,
    tcolorboxEnvironments,definitionHistory,listingPreamble,listingStyles,exerciseDeclarations};
}

let macroPreamble,macroCommands;
export function staticMacroCommands(preamble,definitions){
  if(definitions?.projectCommands && definitions.preamble===preamble){
    // Only the document-only result is cached by preamble. Two projects can
    // have identical loads and different .sty files.
    const commands=preambleCommands(preamble,new Set(definitions.files));
    for(const [name,command] of definitions.projectCommands){
      if(definitions.commands.get(name)?.origin==='document')continue;
      if(!command||commands.has(name))commands.delete(name);
      else commands.set(name,command);
    }
    return commands;
  }
  if(preamble===macroPreamble&&macroCommands)return macroCommands;
  macroCommands=preambleCommands(preamble);
  macroPreamble=preamble;
  return macroCommands;
}
function preambleCommands(preamble,projectFiles){
  const parsed=parseEnvironmentDefinitions(preamble);
  const installed=pkg=>!projectFiles?.has(pkg.name+'.sty');
  // A grouped or conditional load cannot grant a global editor signature.
  const macroCommands=packageCommands(effectiveEnvironmentPackages({
    packages:parsed.packages,packageConfiguration:packageConfiguration(preamble),
  }).filter(installed),preamble);
  if(macroCommands.get('num')?.package==='siunitx'&&/\[\s*=/.test(preamble)){
    const si=scientificPackageConfiguration(preamble).providers.find(item=>item.name==='siunitx');
    if(si?.referenceVersion?.startsWith('2.')){
      const legacy=new Set(['num','numlist','numrange','SI','si','SIlist','SIrange','ang','tablenum']);
      for(const [name,provider] of macroCommands){
        if(provider.package==='siunitx'&&!legacy.has(name))macroCommands.delete(name);
      }
    }
  }
  for(const name of parsed.aliases)macroCommands.delete(name);
  for(const [name,command] of extensionArguments(parsed.argumentPackages.filter(installed),'command',parsed.packages,preamble,parsed.documentClasses))
    if(!parsed.aliases.has(name))macroCommands.set(name,command);
  const positions=new Set(parsed.commandDeclarations.map(command=>command.from));
  for(const [name,command] of parsed.commands){
    if(positions.has(command.from)||command.relax)macroCommands.set(name,command);
    else macroCommands.delete(name);
  }
  for(const [name,tests] of [['ifboolexpr',['ifstrequal']],['ifthenelse',['isodd','isempty']]]){
    if(tests.some(key=>parsed.aliases.has(key)||parsed.commands.has(key))&&macroCommands.get(name)?.package)
      macroCommands.delete(name);
  }
  return macroCommands;
}
export function argumentEnvironments(preamble,parsed){
  const effective=parsed.packageConfiguration??packageConfiguration(preamble);
  const environments=packageArgumentEnvironments(effective.packages.filter(pkg=>!parsed.files?.includes(pkg.name+'.sty')));
  const loads=parsed.argumentPackages??[];
  for(const [name,entry] of extensionArguments(loads,'environment',parsed.packages)){
    if(!parsed.files?.includes(entry.package+'.sty'))environments.set(name,entry);
  }
  for(const name of parsed.aliases??[])environments.delete(name);
  for(const name of parsed.commands.keys())environments.delete(name);
  const offsets=parsed.definitions.size?new Set([...staticCommands(preamble)].map(token=>token.index)):null;
  for(const [name,definition] of parsed.definitions){
    environments.delete(name);
    if(definition.kind!=='environment'||definition.literal)continue;
    if(definition.origin==='document'&&offsets.has(definition.from))
      environments.set(name,{...definition,to:definition.from+definition.source.length});
    else if(parsed.projectEnvironments?.get(name)===definition)
      environments.set(name,{...definition,from:undefined,to:undefined});
  }
  return environments;
}
export function staticArgumentEnvironment(preamble,name,context){
  const parsed=context?.preamble===preamble?context:parseEnvironmentDefinitions(preamble);
  return argumentEnvironments(preamble,parsed).get(name)??null;
}
function fileCandidates(load) {
  if (load.kind === 'class') return [load.name + '.cls', load.name + '.sty'];
  if (load.kind === 'input') {
    return /\.[A-Za-z0-9]+$/.test(load.name) ? [load.name] : [load.name, load.name + '.tex'];
  }
  return [load.name + '.sty'];
}

// Resolve preamble declarations through the project's own file reader. A
// missing file is not an error: the environment simply stays unresolved and
// the caller keeps Raw instead of guessing.
export function loadEnvironmentDefinitions(source, {readFile = null, maxDepth = 8, origin = 'document', engine = 'xelatex'} = {}) {
  const merged = {preamble: source, definitions: new Map(), commands: new Map(), algorithmCommands: new Map(), theorems: new Map(), floats:new Map(),
    columnTypes:new Map(), tableRegisters:{}, documentClasses: [], packages: [], files: [],
    loadFailures: [],
    tcolorboxEnvironments: new Set(), definitionHistory: [], listingPreamble: '', listingStyles: new Map(),
    exerciseDeclarations: [],
    enumitem: {setlists: [], lists: new Map(), setlistdepth: null},
    packageConfiguration: packageConfiguration(source, {engine}),
    graphics: graphicsConfigurations(source, {engine})};
  const projectPackages = new Set(merged.packageConfiguration.packages.map(pkg=>pkg.name+'.sty'));
  const visited = new Set();
  let documentListingPreamble = '', loadedListingPreamble = '';
  const visit = (text, origin, depth) => {
    const parsed = parseEnvironmentDefinitions(text, {origin, readFile, depth});
    if (projectPackages.has(origin)) {
      // Offsets in a package must never target the main document. Ignore
      // declarations after endinput and signatures hidden in conditionals.
      const tokens = [...staticCommands(text)];
      const stop = tokens.find(token=>token.value==='\\endinput')?.index ?? text.length;
      const offsets = new Set(tokens.filter(token=>token.index<stop).map(token=>token.index));
      for(const [name,entry] of parsed.definitions){
        if(entry.kind!=='environment'||entry.literal||!offsets.has(entry.from))continue;
        merged.projectEnvironments ??= new Map();
        merged.projectEnvironments.set(name,entry.redefinition||merged.projectEnvironments.has(name)?null:entry);
      }
      const declarations = new Set(parsed.commandDeclarations);
      const seen = new Set();
      merged.projectCommands ??= new Map();
      for(const command of declarations){
        if(command.from>=stop)continue;
        if(seen.has(command.name))merged.projectCommands.set(command.name,null);
        seen.add(command.name);
      }
      for(const [name,command] of parsed.commands){
        if(command.from>=stop)continue;
        const unique = declarations.has(command) && offsets.has(command.from) && !merged.projectCommands.has(name);
        merged.projectCommands.set(name,unique ? {...command,from:undefined,to:undefined} : null);
      }
    }
    if(origin==='document'){
      merged.orderedDifferentials=parsed.orderedDifferentials;
      merged.argumentPackages=parsed.argumentPackages;
      merged.aliases=parsed.aliases;
    }
    if (parsed.listingPreamble) {
      if (origin === 'document') documentListingPreamble += parsed.listingPreamble;
      else loadedListingPreamble += parsed.listingPreamble;
    }
    for (const [key, entry] of parsed.listingStyles ?? []) {
      if (origin !== 'document' && merged.listingStyles.get(key)?.origin === 'document') continue;
      merged.listingStyles.set(key, entry);
    }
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
    for (const entry of parsed.definitionHistory ?? []) merged.definitionHistory.push({...entry, origin: entry.origin ?? origin});
    for (const entry of parsed.exerciseDeclarations ?? [])
      merged.exerciseDeclarations.push({...entry, origin: entry.origin ?? origin});
    for (const [name, entry] of parsed.commands) {
      if (origin !== 'document' && merged.commands.get(name)?.origin === 'document') continue;
      merged.commands.set(name, entry);
    }
    for (const [name, entry] of parsed.algorithmCommands ?? []) {
      const previous = merged.algorithmCommands.get(name);
      merged.algorithmCommands.set(name, previous ? {...entry, redefinition: {
        declaration: previous.declaration, origin: previous.origin, source: previous.source,
      }} : entry);
    }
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
      const candidates = fileCandidates(load);
      let readError = null, content = null;
      for (const candidate of candidates) {
        try { content = readFile(candidate); }
        catch (error) {
          readError = {candidate, reason: error?.message ? String(error.message) : 'read failed'};
          content = null;
          continue;
        }
        if (typeof content !== 'string') { content = null; continue; }
        merged.files.push(candidate);
        visit(content, candidate, depth + 1);
        break;
      }
      if (typeof content !== 'string') {
        merged.loadFailures.push({
          kind: load.kind, name: load.name,
          candidates: [...candidates],
          ...(load.origin && {origin: load.origin}),
          ...(load.declaration && {declaration: load.declaration}),
          ...(readError
            ? {candidate: readError.candidate, reason: readError.reason, readError: true}
            : {reason: 'file not available from the project reader'}),
        });
      }
    }
  };
  visit(source, origin, 0);
  if(merged.orderedDifferentials&&(merged.files.includes('physics.sty')||
    merged.packages.some(pkg=>pkg.name==='siunitx')||['dv','derivative','diffd'].some(key=>merged.commands.has(key))))
    merged.orderedDifferentials=false;
  merged.listingPreamble = loadedListingPreamble + documentListingPreamble;
  merged.literalEnvironments = literalCaptureEnvironments(merged);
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
  const result = packages
    .filter(pkg => (pkg.origin && pkg.origin !== 'document') || effective.has(pkg.name))
    .map(pkg => {
      const entry = effective.get(pkg.name);
      if (!entry || (pkg.origin && pkg.origin !== 'document')) return pkg;
      return {...pkg, options: entry.loads[0]?.semanticOptions ?? []};
    });
  if (result.some(pkg => pkg.name === 'fancyvrb-ex') && !result.some(pkg => pkg.name === 'fancyvrb'))
    result.push({name: 'fancyvrb', options: [], impliedBy: 'fancyvrb-ex'});
  return result;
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

// Block 3E step 13 audit facts. These names have no proven owner in the
// audited occurrences. The metadata explains the unresolved boundary; it never
// grants a provider or a structured rendering.
const BLOCK_3E_UNRESOLVED_PROVIDER_AUDIT = new Map([
  ['LVerbatim', {
    id: 'E163',
    reason: 'LVerbatim is unresolved in this document: the seminar \\documentstyle[12pt]{tvz-user} -> tvz-hax/tvz-user/fancybox chain does not prove fancyvrb ownership, and a same-name definition in another document does not apply',
    sameNameProviders: [{kind: 'package', package: 'fancyvrb'}],
  }],
  ['Xverbatim', {
    id: 'E658',
    reason: 'Xverbatim is unresolved in the pst-plot/pst-doc chain: no definition was found in the scanned corpus, so its required argument and body stay literal Raw',
  }],
  ['programlisting', {
    id: 'E773',
    reason: 'programlisting appears in FCLA RREF.tex while the surrounding XML cutover comment says it is unsupported and FCLA latex/styles contains no definition; its pseudo-code-looking body does not grant algorithmicx or any other code structure',
  }],
]);

function cloneLoadFailures(loaded) {
  return (loaded?.loadFailures ?? []).map(failure => ({
    ...failure,
    ...(Array.isArray(failure.candidates) && {candidates: [...failure.candidates]}),
  }));
}

function unresolvedEnvironmentOwner(name, loaded, extra = {}) {
  const audit = BLOCK_3E_UNRESOLVED_PROVIDER_AUDIT.get(name);
  const dependencyFailures = cloneLoadFailures(loaded);
  const reason = extra.reason ?? audit?.reason ??
    'no document, class or loaded package definition resolves this environment';
  return {
    name, owner: 'unresolved', reason,
    ...(audit?.id && {id: audit.id}),
    ...(audit?.sameNameProviders && {
      sameNameProviders: audit.sameNameProviders.map(provider => ({...provider})),
    }),
    ...(dependencyFailures.length && {dependencyFailures}),
    ...extra,
  };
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
  if (name === 'algorithm' || name === 'algorithm*') {
    const packages = effectiveEnvironmentPackages(loaded);
    const active = ['algorithm', 'algorithm2e']
      .filter(pkg => packages.some(entry => entry.name === pkg));
    if (active.length > 1) {
      return {name, owner: 'unresolved', conflict: active,
        reason: 'algorithm and algorithm2e both define the algorithm environment'};
    }
    if (active.length === 1) {
      return {name, owner: 'package', package: active[0]};
    }
    if (name === 'algorithm*') return {name, owner: 'unresolved'};
  }
  if (name === 'algorithmic') {
    const packages = effectiveEnvironmentPackages(loaded);
    const active = ['algpseudocode', 'algorithmicx', 'algorithmic']
      .filter(pkg => packages.some(entry => entry.name === pkg));
    const family = active.filter(pkg => pkg !== 'algorithmic');
    if (active.includes('algorithmic') && family.length) {
      return {name, owner: 'unresolved', conflict: active,
        reason: 'algorithmicx-family and algorithms-bundle providers are both loaded'};
    }
    if (active.includes('algpseudocode')) {
      return {name, owner: 'package', package: 'algpseudocode'};
    }
    if (active.includes('algorithmicx')) {
      return {name, owner: 'package', package: 'algorithmicx'};
    }
    if (active.includes('algorithmic')) {
      return {name, owner: 'package', package: 'algorithmic'};
    }
    return {name, owner: 'unresolved'};
  }
  // Block 3C ownership is factual: an actual document/class/package provider
  // or declaration must prove the name. Similar names never fall through to a
  // generic kernel/package table.
  const exercise = resolveExerciseEnvironment(name, loaded);
  if (exercise) {
    if (exercise.owner === 'document' || exercise.owner === 'unresolved') return exercise;
    const provider = exercise.facts?.provider;
    const providerName = typeof provider === 'string' ? provider : provider?.name;
    const providerKind = typeof provider === 'string'
      ? (['exam', 'examjh'].includes(provider) ? 'class' : 'package')
      : provider?.kind;
    if (providerKind === 'class')
      return {name, owner: 'class', className: providerName, exercise: exercise.facts};
    if (providerKind === 'package')
      return {name, owner: 'package', package: providerName, exercise: exercise.facts};
    if (providerKind === 'local')
      return {name, owner: 'unresolved', reason: exercise.reason, exercise: exercise.facts};
    return exercise;
  }
  // Block 3D has its own provider map: tcolorbox libraries, manual-local
  // styles and class providers are gated by what the document loads. These
  // names never fall through to the kernel or an unrelated package.
  const block3D = block3DEnvironmentOwner(name, loaded);
  if (block3D) return block3D;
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
  return unresolvedEnvironmentOwner(name, loaded);
}

const canonicalDefinition = code => String(code ?? '').replace(/%[^\r\n]*|\s+/g, '');

function definitionArity(entry) {
  const first = entry?.arity?.[0];
  if (first === undefined || first === null) return 0;
  const value = String(first).trim();
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

// Block 3E step 11: record the definition's actual structural type from its
// complete begin/end code. Names never grant these meanings; a local
// redefinition that does not match the audited definition stays Raw.
function definitionLength(value) {
  const text = String(value ?? '').trim();
  return /^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)?\\(?:line|text|column)width|(?:\d+(?:\.\d*)?|\.\d+)\\(?:baselineskip|onelineskip)|(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|mm|cm|in|pc|em|ex))$/.test(text);
}

function definitionMinipageArguments(source, cursor) {
  let index = cursor;
  const optional = [];
  for (let count = 0; count < 3; count++) {
    const option = bracketed(source, index);
    if (!option) break;
    optional.push(option.value.trim());
    index = option.end;
  }
  const width = braced(source, index);
  if (!width || !definitionLength(width.value)) return null;
  if (optional.length && !/^[tcb]$/.test(optional[0])) return null;
  if (optional.length > 1 && !definitionLength(optional[1])) return null;
  if (optional.length > 2 && !/^[tcb]$/.test(optional[2])) return null;
  return {
    end: width.end, position: optional[0] ?? 'c', width: width.value.trim(),
    parameters: optional, widthRaw: width.value,
  };
}

function definitionCommand(source, cursor) {
  const at = skipTrivia(source, cursor);
  if (at >= source.length) return null;
  if (source[at] !== '\\') return {error: true};
  const match = /^\\([A-Za-z@]+)/.exec(source.slice(at));
  if (!match) return {error: true};
  return {name: match[1], start: at, end: at + match[0].length};
}

function parseMinipageDefinition(begin, end) {
  let cursor = 0, minipage = null;
  for (;;) {
    const command = definitionCommand(begin, cursor);
    if (!command) break;
    if (command.error) return null;
    if (command.name === 'minipage') {
      if (minipage) return null;
      const arguments_ = definitionMinipageArguments(begin, command.end);
      if (!arguments_) return null;
      minipage = arguments_;
      cursor = arguments_.end;
      continue;
    }
    if (['par', 'noindent', 'strut', 'hfill'].includes(command.name)) {
      cursor = command.end;
      continue;
    }
    if (command.name === 'vspace') {
      const argument = braced(begin, command.end);
      if (!argument || !definitionLength(argument.value)) return null;
      cursor = argument.end;
      continue;
    }
    return null;
  }
  if (!minipage) return null;
  cursor = 0;
  let ended = false;
  for (;;) {
    const command = definitionCommand(end, cursor);
    if (!command) break;
    if (command.error) return null;
    if (command.name === 'endminipage') {
      if (ended) return null;
      ended = true;
      cursor = command.end;
      continue;
    }
    if (ended && ['par', 'noindent', 'strut', 'hfill'].includes(command.name)) {
      cursor = command.end;
      continue;
    }
    if (ended && command.name === 'vspace') {
      const argument = braced(end, command.end);
      if (!argument || !definitionLength(argument.value)) return null;
      cursor = argument.end;
      continue;
    }
    return null;
  }
  if (!ended) return null;
  return minipage;
}

function parseFlushleftDefinition(begin, end) {
  let cursor = 0, flushleft = false, localParSkip = null;
  const beforeSpacing = [];
  for (;;) {
    const command = definitionCommand(begin, cursor);
    if (!command) break;
    if (command.error) return null;
    if (command.name === 'flushleft') {
      if (flushleft) return null;
      flushleft = true;
      cursor = command.end;
      continue;
    }
    if (!flushleft) return null;
    if (command.name === 'vskip') {
      const at = skipTrivia(begin, command.end);
      const register = /^\\([A-Za-z@]+)/.exec(begin.slice(at));
      if (register) {
        if (register[1] !== 'parskip') return null;
        cursor = at + register[0].length;
        beforeSpacing.push({kind: 'vskip', raw: '\\parskip'});
        continue;
      }
      const dimension = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|mm|cm|in|pc|em|ex)/.exec(begin.slice(at));
      if (!dimension) return null;
      cursor = at + dimension[0].length;
      beforeSpacing.push({kind: 'vskip', raw: dimension[0].trim()});
      continue;
    }
    if (command.name === 'parskip') {
      let at = skipTrivia(begin, command.end);
      if (begin[at] === '=') at = skipTrivia(begin, at + 1);
      const value = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|mm|cm|in|pc|em|ex)/.exec(begin.slice(at));
      if (!value) return null;
      localParSkip = value[0].replace(/\s+/g, '');
      cursor = at + value[0].length;
      continue;
    }
    if (command.name === 'relax') {
      cursor = command.end;
      continue;
    }
    return null;
  }
  if (!flushleft) return null;
  if (canonicalDefinition(end) !== '\\endflushleft') return null;
  return {flushleft: true, localParSkip, beforeSpacing};
}

function definitionBoxEvents(source) {
  let cursor = 0;
  const events = [];
  for (;;) {
    const at = skipTrivia(source, cursor);
    if (at >= source.length) break;
    if (source[at] !== '\\') return null;
    const match = /^\\([A-Za-z@]+)/.exec(source.slice(at));
    if (!match) return null;
    const name = match[1];
    cursor = at + match[0].length;
    if (name === 'begin' || name === 'end') {
      const environment = braced(source, cursor);
      if (!environment) return null;
      const envName = environment.value.trim();
      if (!['addmargin*', 'minipage'].includes(envName)) return null;
      cursor = environment.end;
      if (name === 'end') {
        events.push({type: 'close', name: envName});
        continue;
      }
      if (envName === 'addmargin*') {
        let option = null;
        const bracketedOption = bracketed(source, cursor);
        if (bracketedOption) {
          if (!definitionLength(bracketedOption.value)) return null;
          option = bracketedOption.value;
          cursor = bracketedOption.end;
        }
        const required = braced(source, cursor);
        if (!required || !definitionLength(required.value)) return null;
        cursor = required.end;
        events.push({type: 'open', name: envName, option, required: required.value});
      } else {
        const minipage = definitionMinipageArguments(source, cursor);
        if (!minipage) return null;
        cursor = minipage.end;
        events.push({type: 'open', name: envName, minipage});
      }
      continue;
    }
    if (name === 'rule') {
      let raise = null;
      const option = bracketed(source, cursor);
      if (option) {
        if (!definitionLength(option.value)) return null;
        raise = option.value;
        cursor = option.end;
      }
      const width = braced(source, cursor);
      if (!width || !definitionLength(width.value)) return null;
      const height = braced(source, width.end);
      if (!height || !definitionLength(height.value)) return null;
      cursor = height.end;
      events.push({type: 'rule', raise, width: width.value, height: height.value});
      continue;
    }
    if (name === 'hrule') {
      events.push({type: 'hrule'});
      continue;
    }
    if (['par', 'noindent', 'strut', 'hfill'].includes(name)) {
      events.push({type: 'command', name});
      continue;
    }
    if (name === 'vspace') {
      const argument = braced(source, cursor);
      if (!argument || !definitionLength(argument.value)) return null;
      cursor = argument.end;
      events.push({type: 'command', name, value: argument.value});
      continue;
    }
    return null;
  }
  return events;
}

function parseBoxDefinition(begin, end) {
  const beginEvents = definitionBoxEvents(begin);
  const endEvents = definitionBoxEvents(end);
  if (!beginEvents || !endEvents) return null;
  const stack = [];
  for (const event of beginEvents) {
    if (event.type === 'open') stack.push(event.name);
    else if (event.type === 'close') return null;
  }
  if (!stack.includes('minipage')) return null;
  const expected = [...stack].reverse();
  let closed = 0;
  let rules = beginEvents.filter(event => event.type === 'rule' || event.type === 'hrule').length;
  for (const event of endEvents) {
    if (event.type === 'open') return null;
    if (event.type === 'close') {
      if (event.name !== expected[closed]) return null;
      closed++;
    } else if (event.type === 'rule' || event.type === 'hrule') {
      rules++;
    }
  }
  if (closed !== expected.length) return null;
  if (!stack.includes('addmargin*') && !rules) return null;
  return {
    environments: stack, rules,
    addmargin: stack.includes('addmargin*'),
    minipage: stack.includes('minipage'),
  };
}

export function environmentDefinitionType(entry) {
  if (!entry || entry.kind !== 'environment' || definitionArity(entry) !== 0) return null;
  const begin = String(entry.begin ?? '');
  const end = String(entry.end ?? '');
  const canonicalBegin = canonicalDefinition(begin);
  const canonicalEnd = canonicalDefinition(end);
  if (canonicalBegin === '\\arraycolsep=.222em\\begin{array}[t]' &&
      canonicalEnd === '\\end{array}') {
    return {
      definitionType: 'math-array', kind: 'math-array',
      mathArray: {position: 't', arraycolsep: '.222em'},
    };
  }
  const minipage = parseMinipageDefinition(begin, end);
  if (minipage) {
    return {definitionType: 'minipage', kind: 'minipage', minipage, atomic: true};
  }
  const paragraph = parseFlushleftDefinition(begin, end);
  if (paragraph) {
    return {definitionType: 'paragraph', kind: 'paragraph', paragraph};
  }
  const box = parseBoxDefinition(begin, end);
  if (box) {
    return {
      definitionType: 'box', kind: 'box', box, atomic: true,
      wrapper: box.addmargin ? 'addmargin*' : 'minipage',
    };
  }
  return null;
}

export function definitionEnvironmentDescriptor(name, loaded) {
  const owner = environmentOwner(name, loaded);
  if (owner.owner !== 'document') return null;
  const definition = owner.definition;
  if (!definition || definition.kind !== 'environment') return null;
  const classified = environmentDefinitionType(definition);
  if (!classified) return null;
  const origin = definition.origin ?? 'document';
  const base = definitionOriginName(origin);
  const lower = base.toLowerCase();
  const kind = lower.endsWith('.cls') ? 'class' : lower.endsWith('.sty') ? 'style' : 'document';
  return {
    ...classified, name,
    provider: {
      kind, name: kind === 'document' ? 'document' : base.replace(/\.(?:cls|sty)$/i, ''),
      origin, declaration: definition.declaration ?? null,
    },
    definition,
  };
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

function detectNewlineStyle(text) {
  let crlf = 0, lf = 0, cr = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '\r') {
      if (text[index + 1] === '\n') { crlf++; index++; }
      else cr++;
    } else if (char === '\n') lf++;
  }
  const kinds = [];
  if (crlf) kinds.push('crlf');
  if (lf) kinds.push('lf');
  if (cr) kinds.push('cr');
  return kinds.length === 0 ? 'none' : kinds.length > 1 ? 'mixed' : kinds[0];
}

function literalHeader(source, start, name, info = literalEnvironmentInfo(name)) {
  const marker = '\\begin{' + name + '}';
  if (!source.startsWith(marker, start)) return null;
  if (info?.strictEnd === true || info?.argumentLine === true) {
    const opening = literalEnvironmentOpening(source, start, name, info);
    if (!opening) return null;
    return {
      marker, markerEnd: opening.markerEnd, arguments: opening.arguments,
      cursor: opening.cursor, bodyStart: opening.bodyStart,
      ...(opening.unterminated && {unterminated: true}),
    };
  }
  let cursor = start + marker.length;
  const parameters = [];
  for (;;) {
    cursor += /^[ \t]*/.exec(source.slice(cursor))[0].length;
    const char = source[cursor];
    if (char !== '[' && char !== '{') break;
    const end = groupEnd(source, cursor);
    if (end < 0) return null;
    const raw = source.slice(cursor, end);
    parameters.push({kind: char === '[' ? 'optional' : 'required', raw, value: raw.slice(1, -1)});
    cursor = end;
  }
  const lineEnd = /^[ \t]*(?:\r\n|\r|\n)/.exec(source.slice(cursor));
  return {
    marker, markerEnd: start + marker.length, arguments: parameters, cursor,
    bodyStart: lineEnd ? cursor + lineEnd[0].length : null,
  };
}

function packageEntryExecutable(loaded, name) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === name);
  if (!entry) return true;
  const options = entry.loads?.[0]?.options ?? entry.options ?? [];
  const placeholder = options.some(option =>
    option?.key === '...' || option?.semantic === '...' ||
    String(option?.value ?? '').trim() === '...');
  const opaque = Boolean(entry.opaque || entry.loads?.some(load => load.opaque));
  return !placeholder && !opaque;
}

// minted and minted2 are separate providers. minted2 is the tcolorbox-documented
// legacy minted v2.9 compatibility package (it fakes ver@minted.sty and refuses
// to load beside minted), not another language or a second highlighter. Both
// capture verbatim input and call external Python/Pygments through shell escape,
// so the browser path preserves full source as Raw and never fabricates output.
const MINTED_PROVIDERS = new Map([
  ['minted', {
    role: 'minted', generation: 'v3', legacy: false,
    version: '3.6.0', versionDate: '2025/03/06',
    executable: 'latexminted', minimumExecutableVersion: '0.5.0',
    highlighter: 'Pygments', externalTools: ['latexminted', 'Python', 'Pygments'],
    tempCapture: true, shellEscape: true, cache: true,
    compatibilityPackage: null, compatibilityOf: null, legacyMintedVersion: null,
  }],
  ['minted2', {
    role: 'minted2-legacy-v2', generation: 'v2-legacy', legacy: true,
    version: '2.9', versionDate: '2024/05/09',
    executable: 'pygmentize', interpreter: 'python/python3',
    highlighter: 'Pygments', externalTools: ['pygmentize', 'Python', 'Pygments'],
    tempCapture: true, shellEscape: true, cache: true,
    compatibilityPackage: 'minted2', compatibilityOf: 'minted',
    legacyMintedVersion: '2.9',
  }],
]);

function mintedOptionFields(raw) {
  if (typeof raw !== 'string' || raw.length < 2 || raw[0] !== '[' || raw.at(-1) !== ']') return [];
  const content = raw.slice(1, -1);
  if (!content.trim()) return [];
  const pieces = [];
  let start = 0, depth = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (char === '\\') { i++; continue; }
    if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      pieces.push(content.slice(start, i));
      start = i + 1;
    }
  }
  pieces.push(content.slice(start));
  return pieces.filter(piece => piece.length > 0).map(rawField => {
    let split = -1, fieldDepth = 0;
    for (let i = 0; i < rawField.length; i++) {
      const char = rawField[i];
      if (char === '\\') { i++; continue; }
      if (char === '{' || char === '[') fieldDepth++;
      else if (char === '}' || char === ']') fieldDepth = Math.max(0, fieldDepth - 1);
      else if (char === '=' && fieldDepth === 0) { split = i; break; }
    }
    if (split < 0) return {raw: rawField, key: rawField.trim(), hasValue: false, valueRaw: null};
    return {
      raw: rawField, key: rawField.slice(0, split).trim(), hasValue: true,
      valueRaw: rawField.slice(split + 1),
    };
  });
}

export function mintedEnvironmentDescriptor(name, loaded) {
  if (name !== 'minted') return null;
  const owner = environmentOwner(name, loaded);
  if (owner.owner !== 'package' || !MINTED_PROVIDERS.has(owner.package)) return null;
  const metadata = MINTED_PROVIDERS.get(owner.package);
  const active = effectiveEnvironmentPackages(loaded)
    .filter(pkg => MINTED_PROVIDERS.has(pkg.name)).map(pkg => pkg.name);
  const conflict = active.length > 1 ? [...new Set(active)] : null;
  const options = packageOptionsFor(loaded, owner.package);
  const executable = packageEntryExecutable(loaded, owner.package);
  const reason = owner.package === 'minted2'
    ? 'legacy minted v2.9 compatibility: verbatim temp capture plus external pygmentize/Python/Pygments shell escape; kept as Raw'
    : 'verbatim temp capture plus external latexminted/Python/Pygments shell escape; kept as Raw without an approximate highlighter';
  return {
    kind: 'minted', structured: false, safety: 'raw',
    provider: {kind: 'package', package: owner.package, name: owner.package},
    package: owner.package, role: metadata.role, generation: metadata.generation,
    legacy: metadata.legacy, version: metadata.version, versionDate: metadata.versionDate,
    executable: metadata.executable, highlighter: metadata.highlighter,
    externalTools: [...metadata.externalTools],
    tempCapture: metadata.tempCapture, shellEscape: metadata.shellEscape, cache: metadata.cache,
    ...(metadata.minimumExecutableVersion && {
      minimumExecutableVersion: metadata.minimumExecutableVersion,
    }),
    ...(metadata.interpreter && {interpreter: metadata.interpreter}),
    ...(metadata.compatibilityPackage && {compatibilityPackage: metadata.compatibilityPackage}),
    ...(metadata.compatibilityOf && {compatibilityOf: metadata.compatibilityOf}),
    ...(metadata.legacyMintedVersion && {legacyMintedVersion: metadata.legacyMintedVersion}),
    ...(conflict && {conflict: [...conflict], conflictingProviders: [...conflict]}),
    packageOptions: options, executablePresent: executable,
    reason, rawReason: reason,
  };
}

const FANCYVRB_ENV_NAMES = new Set([
  'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim',
]);
const FANCYVRB_BASE_TYPES = new Set(['Verbatim', 'BVerbatim', 'LVerbatim']);
const FANCYVRB_RAW_BASE_TYPES = new Set(['VerbatimOut', 'SaveVerbatim']);
function fancyvrbPackageActive(loaded) {
  return effectiveEnvironmentPackages(loaded).some(pkg => pkg.name === 'fancyvrb');
}
function fancyvrbPackageAccepted(loaded) {
  if (!packageEntryExecutable(loaded, 'fancyvrb')) return false;
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === 'fancyvrb');
  const options = entry?.loads?.[0]?.options ?? entry?.options ?? [];
  return options.length === 0;
}
export function fancyvrbEnvironmentDescriptor(name, loaded) {
  const owner = environmentOwner(name, loaded);
  if (owner.owner === 'package' && owner.package === 'fancyvrb') {
    if (!FANCYVRB_ENV_NAMES.has(name)) return null;
    if (!fancyvrbPackageAccepted(loaded))
      return {kind: 'unsupported', reason: 'fancyvrb package options are not modelled'};
    const star = name.endsWith('*');
    return {
      kind: 'fancyvrb', baseType: star ? name.slice(0, -1) : name, star,
      defaultsRaw: '', provider: {kind: 'package', package: 'fancyvrb'},
    };
  }
  if (owner.owner === 'document') {
    const definition = owner.definition;
    if (definition?.kind !== 'verbatim-environment') return null;
    const baseType = String(definition.base ?? '').trim();
    if (FANCYVRB_RAW_BASE_TYPES.has(baseType) || !FANCYVRB_BASE_TYPES.has(baseType))
      return {kind: 'unsupported', baseType,
        reason: `fancyvrb base ${baseType} is not modelled`};
    if (!fancyvrbPackageActive(loaded))
      return {kind: 'unsupported', baseType, reason: 'fancyvrb is not loaded'};
    if (!fancyvrbPackageAccepted(loaded))
      return {kind: 'unsupported', baseType, reason: 'fancyvrb package options are not modelled'};
    return {
      kind: 'fancyvrb', baseType,
      star: definition.star === true || name.endsWith('*'),
      defaultsRaw: definition.options ?? '',
      provider: {kind: 'document', origin: definition.origin,
        declaration: definition.declaration},
    };
  }
  return null;
}

// Block 3E step 10: direct wrapper environments whose complete definition was
// read from the owning class/style. The name alone never grants structure; the
// owner, parameter list, safe wrapper body and (for listings) referenced style
// and font alias must all be proven by the actual definition.
const VERBATIM_WRAPPER_SPECS = new Map([
  ['lcode', {origin: 'memsty.sty', className: 'memoir'}],
  ['computercode', {origin: 'bookjhconcrete.sty', className: null}],
]);
const LISTING_WRAPPER_SPECS = new Map([
  ['lstcode', {origin: 'scrguide.cls', className: 'scrguide', style: 'KOMA', normalizedStyle: 'koma'}],
  ['lstoutput', {origin: 'scrguide.cls', className: 'scrguide', style: 'output', normalizedStyle: 'output'}],
]);
export const BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS = new Set([
  ...VERBATIM_WRAPPER_SPECS.keys(), ...LISTING_WRAPPER_SPECS.keys(),
]);

function definitionOriginName(origin) {
  return String(origin ?? '').replace(/\\/g, '/').split('/').pop();
}

function wrapperProviderRecord(definition) {
  const origin = definition?.origin ?? 'document';
  const base = definitionOriginName(origin);
  const lower = base.toLowerCase();
  const kind = lower.endsWith('.cls') ? 'class' : lower.endsWith('.sty') ? 'style' : 'document';
  return {
    kind, name: kind === 'document' ? 'document' : base.replace(/\.(?:cls|sty)$/i, ''),
    origin, declaration: definition?.declaration ?? null,
  };
}

function wrapperUnsupported(name, reason, extra = {}) {
  return {kind: 'unsupported', environment: name, structured: false, safety: 'raw', reason, ...extra};
}

function wrapperCommandAt(source, index) {
  const at = skipTrivia(source, index);
  if (at >= source.length || source[at] !== '\\') return null;
  const match = /^\\([A-Za-z@]+)/.exec(source.slice(at));
  if (!match) return null;
  return {name: match[1], start: at, end: at + match[0].length};
}

function wrapperDimensionToken(source, index) {
  let cursor = skipTrivia(source, index);
  const start = cursor;
  if (source[cursor] === '+' || source[cursor] === '-') {
    cursor++;
    cursor = skipTrivia(source, cursor);
  }
  if (source[cursor] === '\\') {
    const command = /^\\([A-Za-z@]+)/.exec(source.slice(cursor));
    if (!command || !['baselineskip', 'onelineskip', 'gparindent', 'parindent'].includes(command[1]))
      return null;
    cursor += command[0].length;
    return {raw: source.slice(start, cursor).replace(/\s+/g, ''), end: cursor};
  }
  const dimension = /^(?:\d+(?:\.\d*)?|\.\d+)\s*(?:em|ex|pt|bp|mm|cm|in|pc|sp)(?![A-Za-z])/.exec(source.slice(cursor));
  if (!dimension) return null;
  cursor += dimension[0].length;
  return {raw: source.slice(start, cursor).trim().replace(/\s+/g, ''), end: cursor};
}

function wrapperGlue(source, index) {
  const first = wrapperDimensionToken(source, index);
  if (!first) return null;
  let cursor = first.end;
  const parts = [first.raw];
  const seen = new Set();
  for (;;) {
    const at = skipTrivia(source, cursor);
    const word = /^([A-Za-z]+)/.exec(source.slice(at));
    if (!word || !['plus', 'minus'].includes(word[1])) break;
    if (seen.has(word[1])) return null;
    seen.add(word[1]);
    const dimension = wrapperDimensionToken(source, at + word[1].length);
    if (!dimension) return null;
    cursor = dimension.end;
    parts.push(word[1] + ' ' + dimension.raw);
  }
  return {raw: parts.join(' '), end: cursor};
}

function wrapperDimensionArgument(text) {
  const value = skipTriviaSource(text);
  if (!value) return null;
  const token = wrapperDimensionToken(value, 0);
  if (!token || skipTrivia(value, token.end) !== value.length) return null;
  return token.raw;
}
function skipTriviaSource(text) {
  return String(text ?? '').trim();
}

function wrapperVerbatimStartline(text) {
  const source = String(text ?? '');
  const command = wrapperCommandAt(source, 0);
  if (!command || command.name !== 'verbatim@line') return null;
  const argument = braced(source, command.end);
  if (!argument || skipTrivia(source, argument.end) !== source.length) return null;
  const inner = argument.value;
  let cursor = skipTrivia(inner, 0);
  const hskip = /^\\hskip(?![A-Za-z@])/.exec(inner.slice(cursor));
  if (!hskip) return null;
  cursor = skipTrivia(inner, cursor + hskip[0].length);
  const dimension = wrapperDimensionToken(inner, cursor);
  if (!dimension || skipTrivia(inner, dimension.end) !== inner.length) return null;
  return dimension.raw;
}

function safeVerbatimWrapperBegin(text, loaded, name) {
  const source = String(text ?? '');
  const profile = {
    fontSize: null, baselineSkip: null, firstLineIndent: null,
    beforeSpacing: [], compactSpacing: false, noPageBreak: false,
    trailingNoindent: false, grouping: null,
  };
  let cursor = 0;
  for (;;) {
    const command = wrapperCommandAt(source, cursor);
    if (!command) return null;
    cursor = command.end;
    if (command.name === 'verbatim') {
      if (skipTrivia(source, cursor) !== source.length) return null;
      return profile;
    }
    if (command.name === 'begingroup') {
      if (profile.grouping) return null;
      profile.grouping = 'begingroup';
      continue;
    }
    if (command.name === '@zeroseps') {
      if (name !== 'lcode') return null;
      const commandDefinition = loaded?.commands?.get?.('@zeroseps');
      const expected = canonicalDefinition(
        '\\setlength{\\topsep}{\\z@}\\setlength{\\partopsep}{\\z@}\\setlength{\\parskip}{\\z@}');
      if (!commandDefinition ||
          definitionOriginName(commandDefinition.origin).toLowerCase() !== 'memsty.sty' ||
          canonicalDefinition(commandDefinition.body) !== expected) return null;
      profile.compactSpacing = true;
      continue;
    }
    if (command.name === 'nopagebreak') { profile.noPageBreak = true; continue; }
    if (command.name === 'noindent') { profile.trailingNoindent = true; continue; }
    if (command.name === 'small') { profile.fontSize = 'small'; continue; }
    if (command.name === 'vskip') {
      const glue = wrapperGlue(source, cursor);
      if (!glue) return null;
      cursor = glue.end;
      profile.beforeSpacing.push({kind: 'vskip', raw: glue.raw});
      continue;
    }
    if (command.name === 'vspace') {
      const argument = braced(source, cursor);
      const value = argument && wrapperDimensionArgument(argument.value);
      if (!value) return null;
      cursor = argument.end;
      profile.beforeSpacing.push({kind: 'vspace', raw: value});
      continue;
    }
    if (command.name === 'setlength') {
      const target = braced(source, cursor);
      const value = target && braced(source, target.end);
      if (!value || target.value.trim() !== '\\baselineskip') return null;
      const dimension = wrapperDimensionArgument(value.value);
      if (!dimension) return null;
      cursor = value.end;
      profile.baselineSkip = dimension;
      continue;
    }
    if (command.name === 'renewcommand') {
      const target = braced(source, cursor);
      const body = target && braced(source, target.end);
      if (!body || target.value.trim() !== '\\verbatim@startline') return null;
      const indent = wrapperVerbatimStartline(body.value);
      if (!indent) return null;
      cursor = body.end;
      profile.firstLineIndent = indent;
      continue;
    }
    return null;
  }
}

function safeVerbatimWrapperEnd(text) {
  const source = String(text ?? '');
  let cursor = skipTrivia(source, 0);
  if (!source.startsWith('\\endverbatim', cursor)) return null;
  cursor += '\\endverbatim'.length;
  if (/[A-Za-z@]/.test(source[cursor] ?? '')) return null;
  const profile = {
    afterSpacing: [], baselineAdjust: null, pageBreakAfter: null,
    trailingNoindent: false, endgroup: false,
  };
  for (;;) {
    const next = skipTrivia(source, cursor);
    if (next >= source.length) return profile;
    cursor = next;
    const command = wrapperCommandAt(source, cursor);
    if (!command) return null;
    cursor = command.end;
    if (command.name === 'endgroup') { profile.endgroup = true; continue; }
    if (command.name === 'noindent') { profile.trailingNoindent = true; continue; }
    if (command.name === 'nopagebreak') continue;
    if (command.name === 'small') continue;
    if (command.name === 'vspace') {
      const argument = braced(source, cursor);
      const value = argument && wrapperDimensionArgument(argument.value);
      if (!value) return null;
      cursor = argument.end;
      profile.afterSpacing.push({kind: 'vspace', raw: value});
      if (value === '-\\baselineskip') profile.baselineAdjust = value;
      continue;
    }
    if (command.name === 'vskip') {
      const glue = wrapperGlue(source, cursor);
      if (!glue) return null;
      cursor = glue.end;
      profile.afterSpacing.push({kind: 'vskip', raw: glue.raw});
      continue;
    }
    if (command.name === 'pagebreak') {
      const option = bracketed(source, cursor);
      if (!option || !/^[0-4]$/.test(option.value.trim())) return null;
      cursor = option.end;
      profile.pageBreakAfter = Number(option.value.trim());
      continue;
    }
    return null;
  }
}

function verbatimWrapperDescriptor(name, spec, loaded) {
  if (!loaded) return wrapperUnsupported(name, 'environment definitions are missing');
  const owner = environmentOwner(name, loaded);
  if (owner.owner !== 'document') {
    return wrapperUnsupported(name, 'missing definition for direct wrapper ' + name, {owner});
  }
  const definition = owner.definition;
  if (definition?.kind !== 'environment') {
    return wrapperUnsupported(name, 'definition is not a plain newenvironment', {owner});
  }
  if (definitionOriginName(definition.origin).toLowerCase() !== spec.origin.toLowerCase()) {
    return wrapperUnsupported(name, `definition owner ${definition.origin ?? 'document'} does not match ${spec.origin}`, {owner});
  }
  if (spec.className) {
    const classes = (loaded.documentClasses ?? []).map(entry => String(entry.name ?? '').trim().toLowerCase());
    if (!classes.includes(spec.className)) {
      return wrapperUnsupported(name, `definition requires the loaded ${spec.className} class`, {owner});
    }
  }
  const arity = (definition.arity ?? []).map(value => String(value ?? '').trim()).filter(value => value.length > 0);
  if (arity.length) {
    return wrapperUnsupported(name, 'definition parameters do not match the audited wrapper', {owner});
  }
  const begin = safeVerbatimWrapperBegin(definition.begin, loaded, name);
  const end = safeVerbatimWrapperEnd(definition.end);
  if (!begin || !end) {
    return wrapperUnsupported(name, 'wrapper definition contains an unsafe or unparsed macro', {owner});
  }
  if ((begin.grouping === 'begingroup') !== end.endgroup) {
    return wrapperUnsupported(name, 'wrapper begingroup/endgroup are not balanced', {owner});
  }
  const provider = wrapperProviderRecord(definition);
  const parameters = {required: 0, optional: 0};
  const wrapper = {
    kind: 'verbatim',
    environment: name,
    provider,
    parameters,
    fontSize: begin.fontSize,
    baselineSkip: begin.baselineSkip,
    firstLineIndent: begin.firstLineIndent,
    beforeSpacing: begin.beforeSpacing,
    afterSpacing: end.afterSpacing,
    baselineAdjust: end.baselineAdjust,
    compactSpacing: begin.compactSpacing,
    noPageBreak: begin.noPageBreak,
    pageBreakAfter: end.pageBreakAfter,
    grouping: begin.grouping,
    trailingNoindent: begin.trailingNoindent || end.trailingNoindent,
    definition: {
      origin: definition.origin, declaration: definition.declaration,
      begin: definition.begin, end: definition.end,
    },
  };
  return {
    kind: 'verbatim-wrapper', environment: name, structured: true, safety: 'safe-subset',
    provider, base: 'verbatim', parameters, wrapper,
  };
}

function listingStyleDefined(loaded, normalizedStyle, seen = new Set()) {
  if (seen.has(normalizedStyle)) return false;
  seen.add(normalizedStyle);
  const entry = loaded?.listingStyles?.get?.(normalizedStyle);
  if (entry) {
    return (entry.references ?? []).every(reference =>
      listingStyleDefined(loaded, reference, new Set(seen)));
  }
  const source = [loaded?.listingPreamble, loaded?.preamble].filter(Boolean).join('\n');
  for (const match of source.matchAll(/\\lstdefinestyle\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g)) {
    if (normalizeListingName(match[1]) === normalizedStyle) return true;
  }
  return false;
}

function listingsWrapperDescriptor(name, spec, loaded) {
  if (!loaded) return wrapperUnsupported(name, 'environment definitions are missing');
  const owner = environmentOwner(name, loaded);
  if (owner.owner !== 'document') {
    return wrapperUnsupported(name, 'missing definition for direct wrapper ' + name, {owner});
  }
  const definition = owner.definition;
  if (definition?.kind !== 'lstnewenvironment') {
    return wrapperUnsupported(name, 'definition is not an lstnewenvironment', {owner});
  }
  if (definitionOriginName(definition.origin).toLowerCase() !== spec.origin.toLowerCase()) {
    return wrapperUnsupported(name, `definition owner ${definition.origin ?? 'document'} does not match ${spec.origin}`, {owner});
  }
  const classes = (loaded.documentClasses ?? []).map(entry => String(entry.name ?? '').trim().toLowerCase());
  if (!classes.includes(spec.className)) {
    return wrapperUnsupported(name, `definition requires the loaded ${spec.className} class`, {owner});
  }
  const arity = (definition.arity ?? []).map(value => String(value ?? '').trim());
  if (arity.length !== 2 || arity[0] !== '1' || arity[1] !== '') {
    return wrapperUnsupported(name, 'lstnewenvironment parameters do not match [1][]', {owner});
  }
  const beginSource = String(definition.begin ?? '');
  const command = wrapperCommandAt(beginSource, 0);
  if (!command || command.name !== 'lstset') {
    return wrapperUnsupported(name, 'lstnewenvironment begin must be a single \\lstset', {owner});
  }
  const argumentAt = skipTrivia(beginSource, command.end);
  if (beginSource[argumentAt] !== '{') {
    return wrapperUnsupported(name, 'lstset options are missing', {owner});
  }
  const argument = braced(beginSource, command.end);
  if (!argument || skipTrivia(beginSource, argument.end) !== beginSource.length) {
    return wrapperUnsupported(name, 'lstnewenvironment begin has extra wrapper code', {owner});
  }
  const fields = parseListingOptionFields(beginSource, argumentAt + 1, argument.end - 1);
  if (!fields || fields.length !== 3) {
    return wrapperUnsupported(name, 'lstset must contain style, basicstyle and #1 in order', {owner});
  }
  const [styleField, basicField, instanceField] = fields;
  const styleValue = styleField.hasValue ? canonicalDefinition(styleField.valueRaw).toLowerCase() : '';
  if (styleField.key !== 'style' || !styleField.hasValue || styleValue !== spec.normalizedStyle) {
    return wrapperUnsupported(name, `wrapper must select the ${spec.style} style`, {owner});
  }
  if (basicField.key !== 'basicstyle' || !basicField.hasValue ||
      canonicalDefinition(basicField.valueRaw) !== '\\ttfamily\\codesize') {
    return wrapperUnsupported(name, 'wrapper basicstyle must be \\ttfamily\\codesize', {owner});
  }
  if (instanceField.hasValue || instanceField.raw.trim() !== '#1') {
    return wrapperUnsupported(name, 'lstset must end with the #1 instance options slot', {owner});
  }
  if (skipTrivia(String(definition.end ?? ''), 0) !== String(definition.end ?? '').length) {
    return wrapperUnsupported(name, 'lstnewenvironment end must be empty', {owner});
  }
  if (!listingStyleDefined(loaded, spec.normalizedStyle)) {
    return wrapperUnsupported(name, `listing style ${spec.style} is not defined`, {owner});
  }
  const codesize = loaded.commands?.get?.('codesize');
  if (!codesize ||
      definitionOriginName(codesize.origin).toLowerCase() !== 'scrguide.cls' ||
      canonicalDefinition(codesize.body) !== '\\small') {
    return wrapperUnsupported(name, '\\codesize is not the scrguide \\small alias', {owner});
  }
  const provider = wrapperProviderRecord(definition);
  const parameters = {required: 0, optional: 1, arity: ['1', '']};
  const styleRaw = styleField.valueRaw.replace(/%[^\r\n]*/g, '').trim();
  const basicStyleRaw = basicField.valueRaw.trim();
  const wrapper = {
    kind: 'listings',
    environment: name,
    provider,
    parameters,
    styleName: styleRaw,
    styleNormalized: spec.normalizedStyle,
    basicStyleRaw,
    basicStyle: '\\ttfamily\\small',
    codesize: {command: '\\codesize', replacement: '\\small', origin: codesize.origin},
    instanceOptionField: '#1',
    defaultsRaw: beginSource.trim(),
    definition: {
      origin: definition.origin, declaration: definition.declaration,
      begin: definition.begin, end: definition.end,
    },
  };
  return {
    kind: 'listings-wrapper', environment: name, structured: true, safety: 'safe-subset',
    provider, base: 'listings', parameters,
    styleName: styleRaw, styleNormalized: spec.normalizedStyle,
    basicStyleRaw, basicStyle: '\\ttfamily\\small',
    defaultFields: ['style=' + styleRaw, 'basicstyle=\\ttfamily\\small'],
    wrapper,
  };
}

export function directWrapperEnvironmentDescriptor(name, loaded) {
  const verbatimSpec = VERBATIM_WRAPPER_SPECS.get(name);
  if (verbatimSpec) return verbatimWrapperDescriptor(name, verbatimSpec, loaded);
  const listingSpec = LISTING_WRAPPER_SPECS.get(name);
  if (listingSpec) return listingsWrapperDescriptor(name, listingSpec, loaded);
  return null;
}

export function algorithmEnvironmentDescriptor(name, loaded) {
  if (name !== 'algorithm' && name !== 'algorithm*') return null;
  const owner = environmentOwner(name, loaded);
  const unresolved = reason => ({
    kind: 'algorithm', structured: false, safety: 'raw',
    provider: {kind: 'unresolved', name: 'unresolved'}, reason,
  });
  if (owner.owner === 'package' && (owner.package === 'algorithm' || owner.package === 'algorithm2e')) {
    if (!packageEntryExecutable(loaded, owner.package)) {
      return {
        kind: 'algorithm', structured: false, safety: 'raw',
        provider: {kind: 'package', package: owner.package, name: owner.package},
        package: owner.package,
        reason: 'package declaration is opaque or contains placeholder options',
      };
    }
    const options = packageOptionsFor(loaded, owner.package).semantic.map(String);
    if (owner.package === 'algorithm') {
      let style = 'ruled', within = null, displayName = 'Algorithm';
      for (const raw of options) {
        const option = raw.trim();
        if (['plain', 'ruled', 'boxed'].includes(option)) style = option;
        else if (['part', 'chapter', 'section', 'subsection', 'subsubsection'].includes(option)) within = option;
        else if (option === 'nothing') within = null;
        else if (option) displayName = option;
      }
      return {
        kind: 'algorithm', structured: true, safety: 'safe-subset',
        provider: {kind: 'package', package: 'algorithm', name: 'algorithm'},
        package: 'algorithm', environment: name, starred: name.endsWith('*'),
        counter: 'algorithm', extension: 'loa', placement: 'htbp', defaultPlacement: 'htbp',
        style, within, displayName, listName: 'List of ' + displayName + 's',
        captionPosition: ['ruled', 'plaintop'].includes(style) ? 'above' : 'below',
        options,
      };
    }
    const profile = algorithm2eOptionProfile(options);
    if (!profile.supported) {
      return {
        kind: 'algorithm', structured: false, safety: 'raw',
        provider: {kind: 'package', package: 'algorithm2e', name: 'algorithm2e'},
        package: 'algorithm2e', environment: name, starred: name.endsWith('*'),
        options,
        reason: 'algorithm2e option is not modelled: ' + profile.unsupported.join(', '),
      };
    }
    return {
      kind: 'algorithm', structured: true, safety: 'safe-subset',
      provider: {kind: 'package', package: 'algorithm2e', name: 'algorithm2e'},
      package: 'algorithm2e', environment: name, starred: name.endsWith('*'),
      counter: 'algocf', extension: 'loa', placement: 'htbp', defaultPlacement: 'htbp',
      style: profile.style, within: profile.within, displayName: 'Algorithm',
      listName: 'List of Algorithms',
      captionPosition: profile.captionPosition,
      options, algorithm2e: profile,
    };
  }
  if (owner.owner === 'document') {
    const definition = owner.definition;
    let extension = definition?.extension ?? null;
    let placement = definition?.placement ?? null;
    let within = definition?.within ?? null;
    let displayName = definition?.displayName ?? null;
    let listName = definition?.listName ?? null;
    if (definition?.kind === 'float' && definition.declaration === 'DeclareFloatingEnvironment') {
      const options = String((definition.options ?? []).join(','));
      const pairs = new Map([...options.matchAll(/([^=,]+)=([^,]*)/g)]
        .map(match => [match[1].trim(), match[2].trim()]));
      extension = pairs.get('fileext') ?? extension;
      placement = pairs.get('placement') ?? placement ?? 'tbp';
      within = pairs.has('without') ? null : (pairs.get('within') ?? within);
      displayName = pairs.get('name') ?? displayName;
      listName = pairs.get('listname') ?? listName;
    }
    if (definition?.kind === 'float' && !definition.opaque &&
        extension === 'loa' &&
        (definition.declaration === 'newfloat' ||
         definition.declaration === 'DeclareFloatingEnvironment')) {
      const style = 'plain';
      return {
        kind: 'algorithm', structured: true, safety: 'safe-subset',
        provider: {kind: 'document', name: 'document', origin: owner.origin,
          declaration: definition.declaration},
        environment: name, starred: name.endsWith('*'),
        counter: definition.counter ?? 'algorithm', extension: 'loa',
        placement: placement ?? 'htbp',
        defaultPlacement: placement ?? null,
        style, within: within ?? null,
        displayName: displayName ?? 'Algorithm',
        listName: listName ?? 'List of Algorithms',
        captionPosition: 'below',
        options: [],
      };
    }
    return {
      kind: 'algorithm', structured: false, safety: 'raw',
      provider: {kind: 'document', name: 'document', origin: owner.origin,
        declaration: definition?.declaration ?? null},
      reason: 'a local definition is not a proven float declaration',
    };
  }
  return unresolved('algorithm requires a loaded algorithm/algorithm2e float provider or a proven float declaration');
}

export function algorithmicEnvironmentDescriptor(name, loaded) {
  if (name !== 'algorithmic') return null;
  const owner = environmentOwner(name, loaded);
  const unresolved = reason => ({
    kind: 'algorithmic', family: 'unresolved', structured: false, safety: 'raw',
    provider: {kind: 'unresolved', name: 'unresolved'},
    reason: owner.reason ?? reason,
    ...(owner.conflict && {conflict: [...owner.conflict]}),
    options: [],
  });
  if (owner.owner === 'package' && owner.package === 'algorithmic') {
    return {
      kind: 'algorithmic', family: 'algorithms-bundle', structured: false, safety: 'raw',
      provider: {kind: 'package', package: 'algorithmic', name: 'algorithmic'},
      package: 'algorithmic', keywords: false, keywordsProvider: null, noend: false,
      reason: 'the algorithms bundle algorithmic package uses its own uppercase command set; it is not algorithmicx syntax',
    };
  }
  if (owner.owner === 'package' &&
      (owner.package === 'algpseudocode' || owner.package === 'algorithmicx')) {
    const rawDescriptor = (reason, options = []) => ({
      kind: 'algorithmic', family: 'algorithmicx', structured: false, safety: 'raw',
      provider: {kind: 'package', package: owner.package, name: owner.package},
      package: owner.package, keywords: owner.package === 'algpseudocode',
      keywordsProvider: owner.package === 'algpseudocode' ? 'algpseudocode' : null,
      noend: false, options, reason,
    });
    if (!packageEntryExecutable(loaded, owner.package))
      return rawDescriptor('package declaration is opaque or contains placeholder options');
    const options = packageOptionsFor(loaded, owner.package).semantic
      .map(option => String(option).trim()).filter(Boolean);
    if (owner.package === 'algorithmicx') {
      if (options.length) return rawDescriptor('algorithmicx takes no package options', options);
      return {
        kind: 'algorithmic', family: 'algorithmicx', structured: true, safety: 'safe-subset',
        provider: {kind: 'package', package: 'algorithmicx', name: 'algorithmicx'},
        package: 'algorithmicx', corePackage: 'algorithmicx',
        keywords: false, keywordsProvider: null, noend: false, options,
      };
    }
    const allowed = new Set(['noend', 'end', 'noncompatible']);
    if (options.some(option => !allowed.has(option)))
      return rawDescriptor('algpseudocode package option is not modelled', options);
    if (options.includes('noend') && options.includes('end'))
      return rawDescriptor('conflicting noend/end algpseudocode options', options);
    const noend = options.includes('noend');
    return {
      kind: 'algorithmic', family: 'algorithmicx', structured: true, safety: 'safe-subset',
      provider: {kind: 'package', package: 'algpseudocode', name: 'algpseudocode'},
      package: 'algpseudocode', corePackage: 'algorithmicx',
      keywords: true, keywordsProvider: 'algpseudocode', noend, options,
    };
  }
  if (owner.owner === 'document') {
    return {
      kind: 'algorithmic', family: 'document', structured: false, safety: 'raw',
      provider: {kind: 'document', name: 'document', origin: owner.origin,
        declaration: owner.definition?.declaration ?? null},
      reason: 'a local algorithm/environment definition owns algorithmic; it stays Raw',
    };
  }
  return unresolved('algorithmic requires a loaded algorithmicx, algpseudocode or local definition; the algorithms bundle algorithm package alone does not supply algorithmic');
}

// Block 3E step 12: exact provider/definition and side-effect classification.
// Each environment keeps its complete source as Raw; the table records why and
// which owner actually proves it. A lookalike definition that lacks the
// audited markers is reported with verified:false and still stays Raw.
const BLOCK_3E_SIDE_EFFECT_SPECS = new Map([
  ['VerbatimOut', {
    kind: 'verbatim-out', sideEffects: ['writes-file'],
    providers: [{kind: 'package', package: 'fancyvrb'}],
    reason: 'fancyvrb VerbatimOut opens the named file and writes the captured verbatim body to it',
  }],
  ['SaveVerbatim', {
    kind: 'save-verbatim', sideEffects: ['deferred-verbatim'],
    providers: [{kind: 'package', package: 'fancyvrb'}],
    reason: 'fancyvrb SaveVerbatim stores the captured body for later UseVerbatim/BUseVerbatim/LUseVerbatim reuse',
  }],
  ['sourcecode', {
    kind: 'xsim-sourcecode', sideEffects: ['writes-file', 'listings-input'],
    providers: [
      {kind: 'class', className: 'xsim-manual'}, {kind: 'class', className: 'cnltx-doc'},
      {kind: 'document'},
    ],
    definitionMarkers: ['\\XSIMfilewritestart', '\\XSIMfilewritestop'],
    reason: 'sourcecode writes \\jobname.tmp through XSIM and reads it back through listings/tcolorbox',
  }],
  ['fulldocumentlisting', {
    kind: 'tcolorbox-compilable-listing',
    sideEffects: ['writes-files', 'external-compilation', 'freezes-pdf'],
    providers: [{kind: 'style', name: 'tcolorbox.doc.s_main'}, {kind: 'document'}],
    definitionMarkers: ['compilable listing', 'run pdflatex'],
    reason: 'tcolorbox.doc.s_main fulldocumentlisting runs pdflatex and freezes/inserts the compiled PDF',
  }],
  ['code', {
    kind: 'xsim-code', sideEffects: ['writes-file', 'listings-input'],
    providers: [{kind: 'document'}],
    definitionMarkers: ['\\XSIMfilewritestart', '\\XSIMfilewritestop', '\\lstinputlisting'],
    reason: 'the document code environment writes \\jobname.tmp through XSIM then calls \\lstinputlisting',
  }],
  ['exmyownlisting', {
    kind: 'tcolorbox-externalized-example', sideEffects: ['externalization', 'writes-file'],
    providers: [{kind: 'unresolved'}, {kind: 'document'}],
    definitionMarkers: ['\\newtcbexternalizetcolorbox'],
    reason: 'exmyownlisting externalizes the example to the given file; its corpus declaration is hidden inside tcbverbatimwrite',
  }],
  ['insDLJS', {
    kind: 'pdf-javascript', sideEffects: ['executable-pdf-javascript'],
    providers: [{kind: 'package', package: 'insdljs'}],
    reason: 'insdljs embeds executable PDF JavaScript; the body is never evaluated in preview',
  }],
  ['lstquestion', {
    kind: 'exsheets-listings-question',
    sideEffects: ['writes-file', 'counters', 'question-solution-embedding'],
    providers: [{kind: 'package', package: 'exsheets-listings'}],
    reason: 'exsheets-listings writes a jobname-derived .lst file, maintains internal counters and embeds question/solution blocks',
  }],
  ['myjava', {
    kind: 'tcolorbox-minted-example', sideEffects: ['external-highlighter', 'pygments'],
    providers: [{kind: 'unresolved'}, {kind: 'document'}],
    definitionMarkers: ['listing engine=minted', 'minted language='],
    reason: 'myjava uses tcolorbox with minted/Pygments; its corpus declaration is inside a dispExample body',
  }],
  ['myverbatim', {
    kind: 'tcbverbatimwrite-example', sideEffects: ['writes-file'],
    providers: [{kind: 'unresolved'}, {kind: 'document'}],
    definitionMarkers: ['\\tcbverbatimwrite', '\\endtcbverbatimwrite'],
    reason: 'myverbatim writes \\jobname_myverb.tex through tcbverbatimwrite for later \\input; its corpus declaration is inside dispExample',
  }],
  ...['Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample']
    .map(name => [name, {
      kind: 'fancyvrb-ex-example', sideEffects: ['example-capture-and-typeset'],
      providers: [{kind: 'package', package: 'fancyvrb-ex'}],
      reason: `${name} captures the example body to a temporary file and typesets code plus output; kept Raw`,
    }]),
]);

function sideEffectProviderMatches(provider, expected) {
  if (expected.kind === 'package') {
    return provider.kind === 'package' &&
      (provider.package ?? provider.name) === expected.package;
  }
  if (expected.kind === 'class') {
    return provider.kind === 'class' &&
      (provider.className ?? provider.name) === expected.className;
  }
  if (expected.kind === 'style') {
    return provider.kind === 'style' &&
      (provider.name === expected.name || provider.origin === expected.origin);
  }
  return provider.kind === expected.kind;
}

function sideEffectDefinitionSource(owner) {
  const definition = owner?.definition;
  if (!definition) return '';
  return [
    definition.begin, definition.end, definition.source, definition.options,
    definition.beginEndOptions, definition.init, definition.spec,
  ].filter(value => typeof value === 'string').join('\n');
}

export function block3ESideEffectProfile(name, loaded) {
  const spec = BLOCK_3E_SIDE_EFFECT_SPECS.get(name);
  if (!spec) return null;
  const owner = environmentOwner(name, loaded);
  const provider = literalProviderRecord(name, loaded);
  const definitionSource = sideEffectDefinitionSource(owner);
  let verified = (spec.providers ?? []).some(expected => sideEffectProviderMatches(provider, expected));
  if (verified && definitionSource && spec.definitionMarkers?.length) {
    verified = spec.definitionMarkers.every(marker => definitionSource.includes(marker));
  }
  return {
    name, kind: spec.kind, structured: false, safety: 'raw', capture: 'literal',
    owner, provider, verified,
    sideEffects: [...spec.sideEffects],
    reason: spec.reason,
    ...(spec.definitionMarkers?.length && {definitionMarkers: [...spec.definitionMarkers]}),
    ...(!verified && {
      mismatch: 'provider or local definition does not match the audited side-effect source',
    }),
  };
}

export function literalEnvironmentSafety(name, loaded) {
  if (BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS.has(name)) return 'raw';
  if (BLOCK_3E_UNRESOLVED_ENVIRONMENTS.has(name)) {
    // E163 can use the standard fancyvrb step only when fancyvrb is the real
    // loaded provider. Xverbatim and programlisting have no implemented
    // standard package step, so a same-name local definition stays Raw.
    if (name === 'LVerbatim') {
      return fancyvrbEnvironmentDescriptor(name, loaded)?.kind === 'fancyvrb'
        ? 'safe-subset' : 'raw';
    }
    return 'raw';
  }
  if (name === 'algorithm' || name === 'algorithm*') {
    return algorithmEnvironmentDescriptor(name, loaded)?.structured ? 'safe-subset' : 'raw';
  }
  if (name === 'algorithmic') {
    return algorithmicEnvironmentDescriptor(name, loaded)?.structured ? 'safe-subset' : 'raw';
  }
  if (name === 'verbatim' || name === 'verbatim*') {
    const owner = environmentOwner(name, loaded);
    if (owner.owner === 'document') return 'raw';
    if (owner.owner === 'kernel') return 'structured';
    if (owner.owner === 'package' && owner.package === 'verbatim') {
      return packageEntryExecutable(loaded, 'verbatim') ? 'structured' : 'raw';
    }
    return 'raw';
  }
  if (name === 'lstlisting') {
    const owner = environmentOwner(name, loaded);
    if (owner.owner !== 'package' || owner.package !== 'listings') return 'raw';
    return packageEntryExecutable(loaded, 'listings') ? 'safe-subset' : 'raw';
  }
  if (name === 'alltt') {
    const owner = environmentOwner(name, loaded);
    if (owner.owner !== 'package' || owner.package !== 'alltt') return 'raw';
    return packageEntryExecutable(loaded, 'alltt') ? 'safe-subset' : 'raw';
  }
  if (name === 'minted') return 'raw';
  const definition = definitionEnvironmentDescriptor(name, loaded);
  if (definition) return 'safe-subset';
  if (BLOCK_3E_DIRECT_WRAPPER_ENVIRONMENTS.has(name)) {
    return directWrapperEnvironmentDescriptor(name, loaded)?.structured ? 'safe-subset' : 'raw';
  }
  const descriptor = fancyvrbEnvironmentDescriptor(name, loaded);
  if (descriptor?.kind === 'fancyvrb') return 'safe-subset';
  if (descriptor?.kind === 'unsupported') return 'raw';
  return 'raw';
}

function packageOptionsFor(loaded, packageName) {
  const entry = loaded?.packageConfiguration?.packages?.find(item => item.name === packageName);
  if (entry) {
    const load = entry.loads?.[0];
    return {raw: entry.optionsRaw ?? null, semantic: [...(load?.semanticOptions ?? [])]};
  }
  const parsed = (loaded?.packages ?? []).find(item => item.name === packageName);
  return {
    raw: parsed?.options?.length ? parsed.options.join(',') : null,
    semantic: [...(parsed?.options ?? [])],
  };
}

function literalProviderRecord(name, loaded) {
  const owner = environmentOwner(name, loaded);
  if (owner.owner === 'document') {
    const origin = owner.origin ?? 'document';
    const kind = origin.endsWith('.cls') ? 'class' : origin.endsWith('.sty') ? 'style' : 'document';
    const definition = owner.definition;
    let base;
    if (definition?.kind === 'verbatim-environment') {
      const baseOwner = environmentOwner(definition.base, loaded);
      base = baseOwner.owner === 'package' ? baseOwner.package : definition.base;
    }
    return {
      kind, name: kind === 'document' ? 'document' : origin.replace(/\.(?:cls|sty)$/i, ''), origin,
      ...(definition?.declaration && {declaration: definition.declaration}),
      ...(definition?.kind === 'verbatim-environment' && {
        base, baseEnvironment: definition.base,
        ...(definition.star === true && {star: true}),
      }),
      ...(definition?.spec && {spec: definition.spec}),
      ...(definition?.literal === true && {literal: true}),
      packageOptions: {raw: null, semantic: []},
    };
  }
  if (owner.owner === 'package') {
    const record = {
      kind: 'package', name: owner.package, package: owner.package,
      ...(owner.option && {option: owner.option}),
      packageOptions: packageOptionsFor(loaded, owner.package),
    };
    if (name === 'minted') {
      const descriptor = mintedEnvironmentDescriptor(name, loaded);
      if (descriptor) {
        Object.assign(record, {
          role: descriptor.role, generation: descriptor.generation,
          legacy: descriptor.legacy, version: descriptor.version,
          versionDate: descriptor.versionDate,
          executable: descriptor.executable,
          ...(descriptor.minimumExecutableVersion && {
            minimumExecutableVersion: descriptor.minimumExecutableVersion,
          }),
          highlighter: descriptor.highlighter,
          externalTools: [...descriptor.externalTools],
          tempCapture: descriptor.tempCapture, shellEscape: descriptor.shellEscape,
          cache: descriptor.cache,
          ...(descriptor.interpreter && {interpreter: descriptor.interpreter}),
          ...(descriptor.compatibilityPackage && {
            compatibilityPackage: descriptor.compatibilityPackage,
          }),
          ...(descriptor.compatibilityOf && {compatibilityOf: descriptor.compatibilityOf}),
          ...(descriptor.legacyMintedVersion && {
            legacyMintedVersion: descriptor.legacyMintedVersion,
          }),
          ...(descriptor.conflict && {conflict: [...descriptor.conflict]}),
          structured: false, rawReason: descriptor.reason,
        });
      }
    }
    return record;
  }
  if (owner.owner === 'class') {
    const entry = (loaded?.documentClasses ?? [])
      .find(item => String(item.name ?? '').trim().toLowerCase() === String(owner.className).toLowerCase());
    return {
      kind: 'class', name: owner.className, className: owner.className,
      ...(entry?.options?.length && {classOptions: [...entry.options]}),
      packageOptions: {raw: null, semantic: []},
    };
  }
  if (owner.owner === 'kernel') {
    return {kind: 'kernel', name: 'kernel', packageOptions: {raw: null, semantic: []}};
  }
  return {
    kind: 'unresolved', name: 'unresolved', packageOptions: {raw: null, semantic: []},
    ...(owner.reason && {reason: owner.reason}),
    ...(owner.id && {id: owner.id}),
    ...(owner.sameNameProviders && {
      sameNameProviders: owner.sameNameProviders.map(provider => ({...provider})),
    }),
    ...(owner.dependencyFailures?.length && {dependencyFailures: owner.dependencyFailures}),
  };
}

function loadFailureSummary(failures) {
  return failures.map(failure => {
    const files = (failure.candidates?.length ? failure.candidates : [failure.name]).join(', ');
    return `${failure.kind ?? 'file'} ${failure.name} (${files}): ${failure.reason ?? 'unavailable'}`;
  }).join('; ');
}

function literalRecordDiagnostics(record, loaded) {
  const name = record?.name;
  if (!name || name === 'minted') return [];
  const provider = record.provider ?? {kind: 'unresolved', name: 'unresolved'};
  const audit = BLOCK_3E_UNRESOLVED_PROVIDER_AUDIT.get(name);
  const failures = record.dependencyFailures ?? provider.dependencyFailures ?? [];
  const diagnostics = [];
  if (provider.kind === 'unresolved' && record.safety === 'raw') {
    const reason = audit?.reason ?? provider.reason ??
      'no document, class or loaded package definition resolves this environment; the complete source stays Raw';
    diagnostics.push({
      code: 'unresolved-environment-provider', severity: 'warning',
      environment: name,
      ...(audit?.id && {id: audit.id}),
      provider: 'unresolved',
      reason,
      message: name + ' provider is unresolved; the environment is preserved as source',
      detail: reason + (failures.length ? ' Unread dependencies: ' + loadFailureSummary(failures) : ''),
      ...(audit?.sameNameProviders && {
        sameNameProviders: audit.sameNameProviders.map(item => ({...item})),
      }),
      ...(failures.length && {dependencyFailures: failures.map(item => ({...item}))}),
    });
  } else if (audit && record.safety === 'raw') {
    if (provider.kind === 'document') {
      const sameName = audit.sameNameProviders ?? [];
      const namespace = sameName.map(item =>
        item.kind === 'package' ? 'package ' + item.package : item.kind).join(', ');
      const reason = sameName.length
        ? `${name} is owned by a local definition (${provider.origin ?? 'document'}), not by the same-name ${namespace} provider; it stays Raw unless the document actually loads and proves the standard provider`
        : `a local definition owns ${name} (${provider.origin ?? 'document'}), but no standard package step proves its semantics; it stays Raw`;
      diagnostics.push({
        code: sameName.length ? 'same-name-environment-conflict' : 'local-environment-definition-raw',
        severity: 'warning', environment: name,
        ...(audit.id && {id: audit.id}),
        provider: provider.kind,
        ...(provider.origin && {origin: provider.origin}),
        ...(provider.declaration && {declaration: provider.declaration}),
        ...(sameName.length && {sameNameProviders: sameName.map(item => ({...item}))}),
        reason,
        message: name + ' keeps its local owner and stays Raw',
        detail: reason + (failures.length ? ' Unread dependencies: ' + loadFailureSummary(failures) : ''),
        ...(failures.length && {dependencyFailures: failures.map(item => ({
          ...item, ...(Array.isArray(item.candidates) && {candidates: [...item.candidates]}),
        }))}),
      });
    } else {
      const reason = `${name} is provided by ${provider.kind} ` +
        `${provider.package ?? provider.className ?? provider.name ?? 'unresolved'}, but that provider path is not modelled for this environment; it stays Raw`;
      diagnostics.push({
        code: 'environment-provider-raw', severity: 'warning', environment: name,
        ...(audit.id && {id: audit.id}),
        provider: provider.kind,
        ...(provider.package && {package: provider.package}),
        ...(provider.className && {className: provider.className}),
        reason,
        message: name + ' is preserved as Raw by its provider',
        detail: reason + (failures.length ? ' Unread dependencies: ' + loadFailureSummary(failures) : ''),
        ...(failures.length && {dependencyFailures: failures.map(item => ({...item}))}),
      });
    }
  }
  return diagnostics;
}

export function literalEnvironmentDiagnostics(recordOrSource, loaded = null) {
  if (typeof recordOrSource === 'string') {
    const record = literalEnvironmentRecord(recordOrSource, {environmentDefinitions: loaded});
    return record?.diagnostics ?? [];
  }
  const record = recordOrSource;
  if (!record) return [];
  return record.diagnostics ?? literalRecordDiagnostics(record, loaded);
}

export function literalEnvironmentRecord(source, {environmentDefinitions = null, literalEnvironments = null} = {}) {
  const text = String(source ?? '');
  if (!text) return null;
  const start = text.search(/\S/);
  if (start < 0) return null;
  const open = /^\\begin\{([^{}\r\n]+)\}/.exec(text.slice(start));
  if (!open) return null;
  const name = open[1];
  const table = literalEnvironments ?? literalCaptureEnvironments(environmentDefinitions);
  const info = literalEnvironmentInfo(name);
  const header = literalHeader(text, start, name, info);
  const parameters = header?.arguments ?? [];
  const argumentCounts = {
    required: parameters.filter(entry => entry.kind === 'required').length,
    optional: parameters.filter(entry => entry.kind === 'optional').length,
  };
  let closed = false, unbounded = false, body = '', end = '', endLine = '', endMarker = '', suffix = '';
  if (header?.bodyStart != null) {
    const close = literalEnvironmentClose(text, name, header.bodyStart, false, table) ??
      literalEnvironmentClose(text, name, header.bodyStart, false, BLOCK_3E_ENVIRONMENT_INFO);
    if (!close || close.unbounded) {
      unbounded = true;
      body = text.slice(header.bodyStart);
    } else {
      closed = true;
      const after = /^(?:\r\n|\r|\n)/.exec(text.slice(close.end));
      const endLineEnd = close.end + (after ? after[0].length : 0);
      end = text.slice(close.index, endLineEnd);
      endLine = text.slice(close.index, close.end);
      const padding = /^[ \t]*/.exec(endLine)?.[0].length ?? 0;
      endMarker = endLine.slice(padding).trimEnd();
      body = text.slice(header.bodyStart, close.index);
      suffix = text.slice(endLineEnd);
    }
  } else {
    unbounded = true;
    body = text.slice(start + open[0].length);
  }
  const provider = literalProviderRecord(name, environmentDefinitions);
  const safety = literalEnvironmentSafety(name, environmentDefinitions);
  const sideEffect = block3ESideEffectProfile(name, environmentDefinitions);
  const localDefinitions = (environmentDefinitions?.definitionHistory ?? [])
    .filter(entry => entry.name === name)
    .map(entry => ({
      declaration: entry.declaration, origin: entry.origin, begin: entry.begin, end: entry.end,
      literal: entry.literal === true, spec: entry.spec ?? null,
      ...(entry.redefinition && {redefinition: entry.redefinition}), source: entry.source,
    }));
  const current = environmentDefinitions?.definitions?.get(name);
  const record = {
    name,
    source: text,
    prefix: text.slice(0, start),
    suffix,
    begin: header?.bodyStart != null ? text.slice(start, header.bodyStart) : '',
    beginLine: header ? text.slice(start, header.cursor) : text.slice(start, start + open[0].length),
    arguments: parameters,
    argumentCounts,
    body,
    end,
    endLine,
    endMarker,
    closed,
    unbounded,
    newline: detectNewlineStyle(text),
    parameters: info ? {required: info.required, optional: info.optional} : argumentCounts,
    capture: info?.capture ?? (table.has(name) ? 'literal' : 'none'),
    safety,
    provider,
    packageOptions: provider.packageOptions,
    ...(sideEffect && {sideEffect, sideEffects: [...sideEffect.sideEffects],
      rawReason: sideEffect.reason}),
    localDefinitions,
    localDefinition: current ? {
      origin: current.origin, declaration: current.declaration, begin: current.begin, end: current.end,
      literal: current.literal === true, spec: current.spec ?? null,
      ...(current.redefinition && {redefinition: current.redefinition}), source: current.source,
    } : null,
    path: safety === 'structured' ? 'codeBlock'
      : safety === 'safe-subset' ? (name === 'alltt' ? 'alltt container (safe text/math subset) or Raw'
        : name === 'algorithm' || name === 'algorithm*'
          ? (provider.kind === 'package' && provider.package === 'algorithm2e'
            ? 'algorithm2e line/block tree (safe subset) or Raw'
            : 'algorithm float container (safe caption/text/math subset) or Raw')
          : name === 'algorithmic'
            ? 'algorithmic line tree (provider-aware safe subset) or Raw'
            : 'codeBlock (safe subset) or Raw') : 'Raw',
  };
  if (name === 'algorithmic') {
    const descriptor = algorithmicEnvironmentDescriptor(name, environmentDefinitions);
    record.algorithmic = {
      family: descriptor?.family ?? 'unresolved',
      keywords: descriptor?.keywords === true,
      keywordsProvider: descriptor?.keywordsProvider ?? null,
      noend: descriptor?.noend === true,
      options: [...(descriptor?.options ?? [])],
      structured: descriptor?.structured === true,
      ...(descriptor?.reason && {reason: descriptor.reason}),
      ...(descriptor?.conflict && {conflict: [...descriptor.conflict]}),
    };
  }
  if (name === 'algorithm' || name === 'algorithm*') {
    const descriptor = algorithmEnvironmentDescriptor(name, environmentDefinitions);
    if (descriptor?.package === 'algorithm2e' && descriptor.algorithm2e) {
      record.algorithm2e = {
        options: [...descriptor.options],
        style: descriptor.algorithm2e.style,
        blockStyle: descriptor.algorithm2e.blockStyle,
        endStyle: descriptor.algorithm2e.endStyle,
        linesnumbered: descriptor.algorithm2e.linesnumbered,
        within: descriptor.algorithm2e.within,
        semicolon: descriptor.algorithm2e.semicolon,
        captionPosition: descriptor.algorithm2e.captionPosition,
        structured: descriptor.structured,
        ...(descriptor.reason && {reason: descriptor.reason}),
      };
    }
  }
  if (name === 'minted') {
    const optional = parameters.find(argument => argument.kind === 'optional');
    const required = parameters.find(argument => argument.kind === 'required');
    const language = required ? required.value.trim() : null;
    const optionFields = optional ? mintedOptionFields(optional.raw) : [];
    record.minted = {
      provider: provider.kind === 'package' ? provider.package : provider.kind,
      version: provider.version ?? null,
      legacy: provider.legacy === true,
      generation: provider.generation ?? null,
      executable: provider.executable ?? null,
      highlighter: provider.highlighter ?? null,
      shellEscape: provider.shellEscape === true,
      tempCapture: provider.tempCapture === true,
      language, languageRaw: required?.raw ?? null,
      optionsRaw: optional?.raw ?? null,
      optionFields,
      missingLanguage: !required || !language,
    };
    const diagnostics = mintedRawDiagnostics(record);
    if (diagnostics.length) record.diagnostics = diagnostics;
  } else {
    const audit = BLOCK_3E_UNRESOLVED_PROVIDER_AUDIT.get(name);
    const failures = provider.dependencyFailures ??
      (audit && safety === 'raw' ? cloneLoadFailures(environmentDefinitions) : []);
    if ((provider.kind === 'unresolved' || (audit && safety === 'raw')) && failures.length) {
      record.dependencyFailures = failures.map(failure => ({
        ...failure,
        ...(Array.isArray(failure.candidates) && {candidates: [...failure.candidates]}),
      }));
    }
    if (provider.kind === 'unresolved' && provider.reason) record.reason = provider.reason;
    const diagnostics = literalRecordDiagnostics(record, environmentDefinitions);
    if (diagnostics.length) {
      record.diagnostics = [...(record.diagnostics ?? []), ...diagnostics];
      if (!record.reason) record.reason = diagnostics[0].reason ?? diagnostics[0].detail;
    }
  }
  return record;
}

export function mintedRawDiagnostics(recordOrSource, loaded = null) {
  const record = typeof recordOrSource === 'string'
    ? literalEnvironmentRecord(recordOrSource, {environmentDefinitions: loaded})
    : recordOrSource;
  if (!record || record.name !== 'minted') return [];
  const provider = record.provider ?? {kind: 'unresolved', name: 'unresolved'};
  const diagnostics = [];
  if (provider.kind === 'package' && MINTED_PROVIDERS.has(provider.package)) {
    const legacy = provider.package === 'minted2';
    const code = legacy ? 'minted2-raw-legacy-v2' : 'minted-raw-external-tool';
    const message = legacy
      ? 'minted2 is legacy minted v2.9 compatibility; the environment is preserved as source'
      : 'minted uses external tooling; the environment is preserved as source';
    const detail = legacy
      ? 'minted2 reproduces minted v2.9 before loading the tcolorbox minted library. It captures verbatim source to a temporary file and calls external pygmentize/Python/Pygments through shell escape, so Lineae keeps the full source as Raw without approximate highlighting.'
      : 'minted captures verbatim source to a temporary buffer/file and calls external latexminted/Python/Pygments through shell escape, so Lineae keeps the full source as Raw without approximate highlighting.';
    diagnostics.push({
      code, severity: 'warning', environment: 'minted',
      provider: provider.package, package: provider.package,
      version: provider.version ?? null, providerVersion: provider.version ?? null,
      versionDate: provider.versionDate ?? null, role: provider.role ?? null,
      generation: provider.generation ?? null, legacy,
      executable: provider.executable ?? null,
      highlighter: provider.highlighter ?? null,
      shellEscape: provider.shellEscape === true,
      tempCapture: provider.tempCapture === true,
      ...(provider.version && {boundary: `${provider.package} ${provider.version} ${provider.executable ?? 'external highlighter'}`}),
      ...(provider.conflict && {conflict: [...provider.conflict]}),
      message, detail,
    });
  } else if (provider.kind === 'document') {
    diagnostics.push({
      code: 'minted-local-definition', severity: 'warning', environment: 'minted',
      provider: 'document', package: null, version: null,
      role: null, legacy: false,
      message: 'minted is redefined locally; the environment is preserved as source',
      detail: 'A document, class or style definition owns this minted environment, so no built-in provider or highlighting is assumed and the full source stays Raw.',
    });
  } else {
    diagnostics.push({
      code: 'minted-unresolved-provider', severity: 'warning', environment: 'minted',
      provider: provider.package ?? provider.kind ?? 'unresolved', package: null,
      version: null, role: null, legacy: false,
      message: 'minted provider is unresolved; the environment is preserved as source',
      detail: 'Load minted or minted2 in the project preamble to identify the provider; no Pygments output or approximate highlighting is fabricated.',
    });
  }
  if (record.minted?.missingLanguage) {
    diagnostics.push({
      code: 'minted-missing-language', severity: 'warning', environment: 'minted',
      provider: provider.package ?? provider.kind ?? 'unresolved',
      version: provider.version ?? null,
      message: 'minted requires a language argument; the environment is preserved as source',
      detail: 'The mandatory braced language argument could not be resolved from the opening arguments. The raw bytes remain unchanged.',
    });
  }
  return diagnostics;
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

export {
  EXERCISE_ENVIRONMENT_INFO, exerciseEnvironmentOwner, exerciseEnvironmentFacts,
  exerciseProviderOptions, exerciseClassProfile, exercisePackageProfile,
  exerciseDeclarations, EXERCISE_D_ROWS, EXERCISE_P_ROWS, EXERCISE_E_ROWS,
} from './exercise-environments.mjs';

