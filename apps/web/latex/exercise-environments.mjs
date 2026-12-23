// Block 3C step 1: factual ownership for exercise/exam environments.
//
// A name is granted only by a class/package the document actually loads, or by
// a declaration/definition read from the document or its project files. Similar
// names (the exam class `questions` versus an xsim custom `questions`) never
// share an owner. This layer records facts only; it does not guess TeX
// semantics from a name and does not open rich-text editing by itself.

const classProvider = name => ({kind: 'class', name});
const packageProvider = name => ({kind: 'package', name});
const EX = classProvider('exam');
const EXAMJH = classProvider('examjh');

const fact = (name, provider, fields = {}) => ({
  name, provider,
  kind: fields.kind ?? 'environment',
  optional: fields.optional ?? 0,
  required: fields.required ?? 0,
  capture: fields.capture ?? 'text',
  external: Boolean(fields.external),
  conditional: Boolean(fields.conditional),
  requiresDeclaration: Boolean(fields.requiresDeclaration),
  requiresDefinition: Boolean(fields.requiresDefinition),
  params: fields.params ?? null,
  reason: fields.reason ?? null,
});

const exam = (name, fields = {}) => fact(name, EX, {kind: 'exam-scope', ...fields});
const examjh = (name, fields = {}) => fact(name, EXAMJH, {kind: 'exam-scope', ...fields});
const xsim = (name, fields = {}) => fact(name, packageProvider('xsim'), {kind: 'xsim-scope', ...fields});
const exsheets = (name, fields = {}) => fact(name, packageProvider('exsheets'), {kind: 'exsheets-scope', ...fields});
const probsoln = (name, fields = {}) => fact(name, packageProvider('probsoln'), {kind: 'probsoln-scope', ...fields});
const answers = (name, fields = {}) => fact(name, packageProvider('answers'), {
  kind: 'association', capture: 'verbatim', external: true, requiresDeclaration: true, ...fields,
});
const localOnly = (name, reason = 'local definition required; the name alone is not trusted') =>
  fact(name, {kind: 'local', name: 'document'}, {
    kind: 'local-definition', requiresDefinition: true, reason,
  });

// Same-name providers are kept separate. The order here is documentation only:
// resolution follows the actual document definitions and package load order.
export const EXERCISE_ENVIRONMENT_INFO = new Map([
  ['answer', [
    answers('answer'), xsim('answer', {requiresDeclaration: true, kind: 'custom-pair'}),
    localOnly('answer', 'qhas or another local definition must supply the environment'),
  ]],
  ['solution', [
    exam('solution', {optional: 1, conditional: true}),
    examjh('solution', {optional: 1, conditional: true}),
    xsim('solution', {optional: 1, conditional: true}),
    exsheets('solution', {optional: 1, conditional: true}),
    probsoln('solution', {conditional: true}),
    localOnly('solution', 'qhas or another local definition must supply the environment'),
  ]],
  ['exercise', [
    xsim('exercise', {optional: 1}),
    answers('exercise'),
    localOnly('exercise'),
  ]],
  ['question', [
    exsheets('question', {optional: 1, required: 1, params: '[options]{points}'}),
    xsim('question', {optional: 1, requiresDeclaration: true, kind: 'custom-pair'}),
    localOnly('question', 'qhas/exam title/local definition must own the environment'),
  ]],
  ['hint', [
    xsim('hint', {optional: 1, requiresDeclaration: true, kind: 'custom-pair'}),
    localOnly('hint'),
  ]],
  ['exparts', [localOnly('exparts')]],
  ['exparts*', [localOnly('exparts*')]],
  ['ex', [localOnly('ex')]],
  ['Mquestion', [localOnly('Mquestion')]],
  ['sol', [
    examjh('sol', {kind: 'examjh-target'}),
    localOnly('sol'),
  ]],
  ['prob', [localOnly('prob')]],
  ['questions', [
    exam('questions'), examjh('questions'), localOnly('questions'),
  ]],
  ['problem', [
    xsim('problem', {optional: 1, requiresDeclaration: true, kind: 'custom-pair'}),
    localOnly('problem'),
  ]],
  ['parts', [exam('parts'), examjh('parts')]],
  ['subparts', [exam('subparts'), examjh('subparts')]],
  ['subsubparts', [exam('subsubparts'), examjh('subsubparts')]],
  ['tasks', [
    fact('tasks', packageProvider('tasks'), {kind: 'tasks-list'}),
    localOnly('tasks'),
  ]],
  ['exes', [localOnly('exes')]],
  ['exercises', [
    fact('exercises', packageProvider('bookans'), {kind: 'answers-list', requiresDefinition: true}),
    fact('exercises', packageProvider('answerjh'), {kind: 'answers-list', requiresDefinition: true}),
    localOnly('exercises'),
  ]],
  ['defproblem', [
    probsoln('defproblem', {optional: 2, required: 1, capture: 'database',
      params: '[n][default args]{label}[option]'}),
  ]],
  ['onlyproblem', [probsoln('onlyproblem', {optional: 1, conditional: true})]],
  ['onlysolution', [probsoln('onlysolution', {optional: 1, conditional: true})]],
  ['ans', [
    answers('ans', {kind: 'association-target', capture: 'text', external: false}),
    localOnly('ans'),
  ]],
  ['exercisegroup', [localOnly('exercisegroup')]],
  ['procedure', [localOnly('procedure')]],
  ['choices', [
    exam('choices', {kind: 'exam-choices'}), examjh('choices', {kind: 'exam-choices'}),
    localOnly('choices'),
  ]],
  ['probtag', [localOnly('probtag')]],
  ['oneparchoices', [exam('oneparchoices', {kind: 'exam-choices'}), examjh('oneparchoices', {kind: 'exam-choices'})]],
  ['oneparcheckboxes', [exam('oneparcheckboxes', {kind: 'exam-choices'}), examjh('oneparcheckboxes', {kind: 'exam-choices'})]],
  ['checkboxes', [exam('checkboxes', {kind: 'exam-choices'}), examjh('checkboxes', {kind: 'exam-choices'})]],
  ['texercise', [localOnly('texercise')]],
  ['choice', [
    localOnly('choice', 'xsim examples define their own list; it is not an exam item'),
  ]],
  ['multiplechoice', [
    xsim('multiplechoice', {optional: 1, requiresDeclaration: true, kind: 'custom-pair'}),
    exsheets('multiplechoice', {optional: 1, requiresDeclaration: true, kind: 'tasks-list'}),
    localOnly('multiplechoice'),
  ]],
  ['TheSolution', [exam('TheSolution', {conditional: true}), examjh('TheSolution', {conditional: true})]],
  ['shortsolution', [
    xsim('shortsolution', {optional: 1, requiresDefinition: true, kind: 'local-definition'}),
    localOnly('shortsolution'),
  ]],
  ['examtitle', [
    xsim('examtitle', {requiresDefinition: true, kind: 'local-definition'}),
    localOnly('examtitle'),
  ]],
  ['exlist', [localOnly('exlist')]],
  ['exlist*', [localOnly('exlist*')]],
  ['problemquote', [localOnly('problemquote')]],
  ['question*', [
    exsheets('question*', {optional: 1, required: 1, requiresDeclaration: true, kind: 'custom-pair'}),
  ]],
  ['solution*', [
    exsheets('solution*', {optional: 1, requiresDeclaration: true, kind: 'custom-pair'}),
  ]],
  ['solutionbox', [exam('solutionbox', {required: 1, conditional: true, kind: 'exam-solution-box'}),
    examjh('solutionbox', {required: 1, conditional: true, kind: 'exam-solution-box'})]],
  ['solutions', [
    fact('solutions', packageProvider('bookans'), {kind: 'answers-list', requiresDefinition: true}),
    localOnly('solutions'),
  ]],
  ['solutions*', [localOnly('solutions*')]],
  ['verbexami', [localOnly('verbexami')]],
  ['verbexamii', [localOnly('verbexamii')]],
  ['lstquestion', [
    fact('lstquestion', packageProvider('exsheets-listings'), {
      kind: 'lst-pair', optional: 1, capture: 'verbatim', external: true,
    }),
  ]],
  ['lstsolution', [
    fact('lstsolution', packageProvider('exsheets-listings'), {
      kind: 'lst-pair', optional: 1, capture: 'verbatim', external: true,
    }),
  ]],
  ['textenum', [probsoln('textenum', {kind: 'inline-list'})]],
]);

// The audit's exact D/P/E rows. They are data, not runtime aliases: the tests
// assert the counts and literal option spelling, while runtime ownership still
// goes through the definitions/load facts above.
export const EXERCISE_D_ROWS = Object.freeze([
  ['D007', 'examjh', 'answers, nolegalese, 11pt'],
  ['D028', 'examjh', 'noanswers, nolegalese, 11pt'],
  ['D030', 'examjh', '11pt,answers'],
  ['D036', 'examjh', 'answers, nolegalese'],
  ['D044', 'exam', 'addpoints'],
  ['D045', 'examjh', '11pt'],
  ['D056', 'exam', 'answers'],
  ['D103', 'exam', '12pt'],
  ['D104', 'examjh', '11pt,noanswers'],
  ['D105', 'examjh', 'answers'],
  ['D132', '../../jh/examjh', '11pt,spaceforname'],
  ['D149', 'answers', 'fleqn,twoside'],
  ['D204', 'exam', ''],
  ['D205', 'exam', '12pt,addpoints'],
  ['D206', 'exam', '12pt,addpoints,answers'],
  ['D207', 'exam', 'addpoints,12pt'],
  ['D208', 'exam', 'answers,12pt'],
  ['D209', 'exam', 'cancelspace'],
  ['D216', 'lab', 'rerun=always'],
].map(([id, className, options]) => ({id, className, options})));

export const EXERCISE_P_ROWS = Object.freeze([
  ['P049', 'xsim', ''],
  ['P138', 'probsoln', ''],
  ['P208', 'xsim', 'use-files'],
  ['P249', 'qhas', ''],
  ['P270', 'xsim', 'clear-aux'],
  ['P289', 'exsheets', ''],
  ['P413', 'exsheets-listings', ''],
  ['P609', 'xsimverb', ''],
  ['P642', 'answerjh', ''],
  ['P643', 'answers', ''],
  ['P731', 'bookans', 'single,write'],
  ['P732', 'bookjh', ''],
  ['P784', 'exsheets', '<options>'],
  ['P785', 'exsheets', 'use-ref'],
  ['P979', 'probsoln', 'usedefaultargs'],
  ['P1038', 'texosquery', ''],
  ['P1064', 'usualjh', ''],
  ['P1072', 'xsim', 'no-files'],
].map(([id, packageName, options]) => ({id, packageName, options})));

export const EXERCISE_E_ROWS = Object.freeze([
  ['E007', 'answer'], ['E010', 'solution'], ['E016', 'exercise'], ['E018', 'question'],
  ['E020', 'hint'], ['E029', 'exparts'], ['E033', 'ex'], ['E053', 'Mquestion'],
  ['E059', 'sol'], ['E061', 'prob'], ['E062', 'questions'], ['E068', 'exparts*'],
  ['E070', 'problem'], ['E083', 'parts'], ['E085', 'tasks'], ['E108', 'exes'],
  ['E115', 'exercises'], ['E248', 'defproblem'], ['E250', 'onlyproblem'],
  ['E251', 'onlysolution'], ['E266', 'step'], ['E279', 'ans'], ['E309', 'exercisegroup'],
  ['E332', 'procedure'], ['E355', 'choices'], ['E373', 'probtag'], ['E404', 'oneparchoices'],
  ['E406', 'Question'], ['E433', 'oneparcheckboxes'], ['E441', 'subparts'],
  ['E465', 'exs'], ['E491', 'texercise'], ['E507', 'choice'], ['E526', 'multiplechoice'],
  ['E544', 'TheSolution'], ['E624', 'shortsolution'], ['E630', 'subsubparts'],
  ['E678', 'checkboxes'], ['E708', 'examtitle'], ['E709', 'exer'], ['E710', 'exlist'],
  ['E772', 'problemquote'], ['E780', 'question*'], ['E790', 'solution*'],
  ['E791', 'solutionbox'], ['E792', 'solutions'], ['E816', 'verbexami'],
  ['E817', 'verbexamii'],
].map(([id, name]) => ({id, name})));

// The theorem-only names in the audit. They must stay outside the environment
// provider table so the 2A theorem path remains authoritative.
export const EXERCISE_THEOREM_ONLY = new Set(['exer', 'step', 'Question', 'exs']);

function stripComments(source) {
  return String(source ?? '').replace(/(^|[^\\])%[^\r\n]*/g, '$1');
}

function rawPackageOptions(loaded, className, packageName) {
  const source = stripComments(loaded?.preamble ?? '');
  if (className) {
    const match = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(source);
    if (match && match[2].trim() === className) return match[1] ?? '';
  }
  if (packageName) {
    for (const match of source.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g)) {
      const names = match[2].split(',').map(value => value.trim());
      if (names.includes(packageName)) return match[1] ?? '';
    }
  }
  return null;
}

function optionArray(value) {
  return String(value ?? '').split(',').map(item => item.trim()).filter(Boolean);
}

function parsedClassDeclarations(loaded) {
  const source = stripComments(loaded?.preamble ?? '');
  const out = [];
  for (const match of source.matchAll(/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g))
    out.push({name: match[2].trim(), optionsRaw: match[1] ?? '', options: optionArray(match[1] ?? '')});
  return out;
}

function parsedPackageDeclarations(loaded) {
  const source = stripComments(loaded?.preamble ?? '');
  const out = [];
  for (const match of source.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g)) {
    const optionsRaw = match[1] ?? '';
    for (const name of match[2].split(',').map(value => value.trim()).filter(Boolean))
      out.push({name, optionsRaw, options: optionArray(optionsRaw)});
  }
  return out;
}

// Document classes and packages as loaded, with pristine option spelling and
// order. A literal `<options>` is a manual placeholder, never executable.
export function exerciseProviderOptions(loaded) {
  const rawClasses = (loaded?.documentClasses ?? []).map(entry => {
    const name = String(entry?.name ?? '').trim();
    const raw = rawPackageOptions(loaded, name, null);
    const options = optionArray(Array.isArray(entry?.options) ? entry.options.join(',') : raw);
    return {name, optionsRaw: raw ?? options.join(','), options};
  });
  const classes = rawClasses.length ? rawClasses : parsedClassDeclarations(loaded);
  const rawPackages = (loaded?.packages ?? []).map(entry => {
    const name = String(entry?.name ?? '').trim();
    const raw = rawPackageOptions(loaded, null, name);
    const options = optionArray(Array.isArray(entry?.options) ? entry.options.join(',') : raw);
    return {name, optionsRaw: raw ?? options.join(','), options,
      ...(entry?.origin && entry.origin !== 'document' && {origin: entry.origin})};
  });
  const packages = rawPackages.length ? rawPackages : parsedPackageDeclarations(loaded);
  const placeholder = value => value === '<options>' || value.includes('<options>');
  const unresolved = (loaded?.loadFailures ?? []).map(item =>
    typeof item === 'string' ? item : item?.name).filter(Boolean);
  return {classes, packages,
    placeholders: [...packages, ...classes].filter(item => placeholder(item.optionsRaw)).map(item => item.name),
    unresolved};
}

function loadedClasses(loaded) {
  return new Set((loaded?.documentClasses ?? [])
    .map(entry => String(entry?.name ?? entry ?? '').trim().toLowerCase()).filter(Boolean));
}

function loadedPackages(loaded) {
  const names = (loaded?.packages ?? []).map(entry => String(entry?.name ?? entry ?? '').trim());
  return [...new Set(names.filter(Boolean))];
}

function declarationRecords(loaded) {
  if (Array.isArray(loaded?.exerciseDeclarations) && loaded.exerciseDeclarations.length)
    return loaded.exerciseDeclarations;
  // Direct parser callers may not merge declarations yet. Recover only literal
  // preamble declarations; loaded files still have to come through the loader.
  const source = stripComments(loaded?.preamble ?? '');
  const records = [];
  for (const match of source.matchAll(/\\DeclareExerciseType\s*\{([^{}]+)\}\s*\{([^{}]*)\}/g)) {
    const keys = {};
    for (const field of match[2].split(',')) {
      const pair = /^\s*([A-Za-z0-9-]+)\s*=\s*([\s\S]*?)\s*$/.exec(field);
      if (pair) keys[pair[1]] = pair[2].replace(/^\{|\}$/g, '').trim();
    }
    records.push({kind: 'exercise-type', provider: 'xsim', type: match[1].trim(), keys,
      exerciseEnv: keys['exercise-env'] ?? null, solutionEnv: keys['solution-env'] ?? null});
  }
  for (const match of source.matchAll(/\\(?:New|Renew)QuSolPair\s*\{([^{}]+)\}\s*(?:\[[^\]]*\]\s*){0,2}\{([^{}]+)\}/g))
    records.push({kind: 'qu-sol-pair', provider: 'exsheets',
      exerciseEnv: match[1].trim(), solutionEnv: match[2].trim()});
  for (const match of source.matchAll(/\\(?:New|Renew)LstQuSolPair\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}\s*\{([^{}]+)\}\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}\s*\{([^{}]+)\}/g))
    records.push({kind: 'lst-qu-sol-pair', provider: 'exsheets-listings',
      exerciseEnv: match[1].trim(), exerciseRef: match[2].trim(),
      solutionEnv: match[3].trim(), solutionRef: match[4].trim()});
  for (const match of source.matchAll(/\\(?:New|Renew)association\s*\{([^{}]+)\}\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g))
    records.push({kind: 'association', provider: 'answers',
      association: match[1].trim(), target: match[2].trim(), handle: match[3].trim()});
  for (const match of source.matchAll(/\\(?:New|Renew)Tasks(?:Environment)?\s*(?:\[[^\]]*\]\s*)?(?:\{[^{}]+\}\s*)?\{([^{}]+)\}/g))
    records.push({kind: 'tasks-environment', provider: 'tasks', environment: match[1].trim()});
  return records;
}

function packageOptionFlags(loaded, packageName) {
  const declared = loaded?.packageConfiguration?.packages.find(entry => entry.name === packageName);
  const record = loaded?.packages?.find(entry => entry?.name === packageName);
  const options = declared?.effectiveOptionKeys ?? (record?.options ?? []).map(String);
  return {
    useFiles: options.includes('use-files'),
    noFiles: options.includes('no-files'),
    clearAux: options.includes('clear-aux'),
    placeholder: options.some(option => option.includes('<options>')),
  };
}

function packageSourceState(loaded, name) {
  const configuration = loaded?.packageConfiguration;
  if (!configuration) return null;
  const entry = configuration.packages.find(item => item.name === name);
  const ignoredLoads = configuration.ignoredDeclarations.filter(load => load.name === name);
  const repeatedLoads = configuration.repeatedLoads.filter(repeat => repeat.name === name);
  const placeholderOptions = (entry?.options ?? []).filter(option =>
    [option.key, option.value].some(value => /^(?:\.\.\.|<options>)$/.test(String(value ?? '').trim())));
  const opaque = Boolean(entry?.loads.some(load => load.opaque));
  const clashes = repeatedLoads.filter(repeat => repeat.latexClash);
  const transitive = !entry && loaded.packages.some(pkg => pkg.name === name && pkg.origin && pkg.origin !== 'document');
  const issue = placeholderOptions.length ? 'placeholder options'
    : opaque ? 'nonliteral options'
    : clashes.length ? 'conflicting package options'
    : !entry && !transitive && ignoredLoads.length ? 'package load outside document scope'
    : null;
  return {entry, ignoredLoads, repeatedLoads, placeholderOptions, opaque, clashes, issue};
}

function recordForName(record) {
  if (record.kind === 'exercise-type') {
    return [
      [record.exerciseEnv, {role: 'exercise', sibling: record.solutionEnv}],
      [record.solutionEnv, {role: 'solution', sibling: record.exerciseEnv}],
    ].filter(([name]) => name);
  }
  if (record.kind === 'qu-sol-pair' || record.kind === 'lst-qu-sol-pair') {
    return [
      [record.exerciseEnv, {role: 'question', sibling: record.solutionEnv}],
      [record.solutionEnv, {role: 'solution', sibling: record.exerciseEnv}],
    ].filter(([name]) => name);
  }
  if (record.kind === 'association') {
    return [
      [record.association, {role: 'source', target: record.target, handle: record.handle}],
      [record.target, {role: 'target', source: record.association, handle: record.handle}],
    ].filter(([name]) => name);
  }
  if (record.kind === 'tasks-environment')
    return [[record.environment, {role: 'tasks'}]].filter(([name]) => name);
  return [];
}

function declarationFacts(loaded) {
  const map = new Map();
  const add = (name, entry) => {
    if (!name) return;
    const previous = map.get(name);
    map.set(name, {...entry, ...(previous && {redefinition: previous})});
  };
  const packages = new Set(loadedPackages(loaded));
  const packageOrder = loadedPackages(loaded);
  const lastPackage = names => {
    for (let i = packageOrder.length - 1; i >= 0; i--)
      if (names.includes(packageOrder[i])) return packageOrder[i];
    return null;
  };
  const declarations = declarationRecords(loaded);
  for (const record of declarations) {
    for (const [name, details] of recordForName(record)) {
      let capture = 'text';
      if (record.kind === 'association' && details.role === 'source') capture = 'verbatim';
      else if (record.kind === 'lst-qu-sol-pair') capture = 'verbatim';
      else if (record.kind === 'exercise-type' && packages.has('xsim') &&
        packageOptionFlags(loaded, 'xsim').useFiles) capture = 'file-body';
      const external = record.kind === 'association' ||
        (record.kind === 'lst-qu-sol-pair') ||
        (record.kind === 'exercise-type' && packageOptionFlags(loaded, 'xsim').useFiles);
      add(name, {
        provider: record.provider, kind: record.kind, role: details.role,
        optional: record.kind === 'exercise-type' ? 1 :
          record.kind === 'association' ? 0 : 1,
        required: record.kind === 'qu-sol-pair' && details.role === 'question' ? 1 : 0, capture, external,
        conditional: details.role === 'solution',
        ...(details.sibling && {sibling: details.sibling}),
        ...(details.target && {target: details.target}),
        ...(details.source && {sourceEnvironment: details.source}),
        ...(details.handle && {handle: details.handle}),
        ...(record.type && {type: record.type}),
        ...(record.keysRaw && {keysRaw: record.keysRaw}),
        ...(record.itemCommand && {itemCommand: record.itemCommand}),
        origin: record.origin ?? 'document',
        declaration: record.declaration ?? record.kind,
        source: record.source ?? null,
      });
    }
  }
  // Defaults shipped inside an installed/real package are still declarations of
  // that provider; they exist only when the package is loaded, and when two
  // packages provide the same name the last loaded package wins.
  if (!map.has('exercise') && lastPackage(['xsim'])) {
    add('exercise', {provider: 'xsim', kind: 'default-pair', role: 'exercise', optional: 1,
      capture: packageOptionFlags(loaded, 'xsim').useFiles ? 'file-body' : 'text',
      external: packageOptionFlags(loaded, 'xsim').useFiles, sibling: 'solution',
      origin: 'xsim.sty', declaration: 'DeclareExerciseType(default)'});
  }
  if (!map.has('solution')) {
    const provider = lastPackage(['xsim', 'exsheets', 'probsoln']);
    if (provider === 'xsim') add('solution', {provider: 'xsim', kind: 'default-pair', role: 'solution',
      optional: 1, capture: packageOptionFlags(loaded, 'xsim').useFiles ? 'file-body' : 'text',
      external: packageOptionFlags(loaded, 'xsim').useFiles, conditional: true,
      sibling: 'exercise', origin: 'xsim.sty', declaration: 'DeclareExerciseType(default)'});
    else if (provider === 'exsheets') add('solution', {provider: 'exsheets', kind: 'default-pair',
      role: 'solution', optional: 1, conditional: true, capture: 'text',
      origin: 'exsheets.sty', declaration: 'NewQuSolPair(default)'});
    else if (provider === 'probsoln') add('solution', {provider: 'probsoln', kind: 'default-pair',
      role: 'solution', conditional: true, capture: 'text',
      origin: 'probsoln.sty', declaration: 'newenvironment(solution)'});
  }
  if (!map.has('question') && lastPackage(['exsheets'])) {
    add('question', {provider: 'exsheets', kind: 'default-pair', role: 'question',
      optional: 1, required: 1, params: '[options]{points}', capture: 'text',
      origin: 'exsheets.sty', declaration: 'NewQuSolPair(default)'});
  }
  if (packages.has('exsheets-listings')) {
    if (!map.has('lstquestion')) add('lstquestion', {provider: 'exsheets-listings',
      kind: 'lst-pair', role: 'question', optional: 1, capture: 'verbatim', external: true,
      origin: 'exsheets-listings.sty', declaration: 'NewLstQuSolPair(default)'});
    if (!map.has('lstsolution')) add('lstsolution', {provider: 'exsheets-listings',
      kind: 'lst-pair', role: 'solution', optional: 1, capture: 'verbatim', external: true,
      origin: 'exsheets-listings.sty', declaration: 'NewLstQuSolPair(default)'});
  }
  return map;
}

// Actual declarations are the only source of custom exercise pairs. Package
// presence alone never grants `question*`, `answer`, or a custom xsim pair.
export function exerciseDeclarations(loaded) {
  return declarationFacts(loaded);
}

// A local qhas definition is still a document definition, but its provider is
// recorded so later steps do not confuse it with exsheets or xsim.
function qhasDefinition(definition) {
  const origin = String(definition?.origin ?? '').replace(/\\/g, '/').split('/').pop();
  if (origin !== 'qhas.sty') return null;
  const source = [definition?.begin, definition?.end, definition?.source].filter(Boolean).join('\n');
  if (!/GlobalQCounter|QCounter|writeverbatim|thehints|theanswers|thesolutions|Mquestion/.test(source))
    return null;
  return {provider: 'qhas', origin: definition.origin};
}

function providerOrder(loaded) {
  const order = new Map();
  let index = 0;
  for (const entry of loaded?.documentClasses ?? []) {
    const name = String(entry?.name ?? entry ?? '').trim().toLowerCase();
    if (name) order.set('class:' + name, index++);
  }
  for (const name of loadedPackages(loaded)) order.set('package:' + name, index++);
  return order;
}

function staticCandidates(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name) ?? [];
  const classes = loadedClasses(loaded);
  const packages = new Set(loadedPackages(loaded));
  const order = providerOrder(loaded);
  const candidates = [];
  for (const entry of entries) {
    if (entry.requiresDefinition) continue;
    const provider = entry.provider;
    if (provider.kind === 'class' && classes.has(provider.name.toLowerCase())) {
      candidates.push({entry, order: order.get('class:' + provider.name.toLowerCase()) ?? -1});
    } else if (provider.kind === 'package' && packages.has(provider.name) && !entry.requiresDeclaration) {
      candidates.push({entry, order: order.get('package:' + provider.name) ?? -1});
    }
  }
  candidates.sort((a, b) => b.order - a.order);
  return candidates;
}

// Returns null for names outside this block, otherwise the owner the current
// document actually proves. Document definitions/theorems win over every
// static provider fact; package defaults are resolved in load order.
export function exerciseEnvironmentOwner(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name);
  const declared = exerciseDeclarations(loaded).get(name);
  if (!entries && !declared) return null;

  const definition = loaded?.definitions?.get(name);
  if (definition) {
    const qhas = qhasDefinition(definition);
    return {name, owner: 'document', definition,
      ...(qhas && {localProvider: qhas.provider, origin: qhas.origin,
        reason: 'recorded local qhas definition; its semantics are not inferred from another provider'}),
    };
  }
  const theorem = loaded?.theorems?.get(name);
  if (theorem) return {name, owner: 'document', theorem};

  const candidates = declared ? [] : staticCandidates(name, loaded);
  const entry = declared ?? candidates.at(-1)?.entry;
  if (entry) {
    const provider = declared ? declared.provider : entry.provider.name;
    if (declared || entry.provider.kind === 'package') {
      const packageIssue = packageSourceState(loaded, provider)?.issue;
      if (packageIssue) return {name, owner: 'unresolved', provider, packageIssue, reason: packageIssue};
    }
    return {name, owner: 'raw', provider, facts: entry,
      ...(declared ? {declared: true, reason: `${provider} declaration owns this environment`}
        : {candidates: candidates.map(candidate => candidate.entry)})};
  }
  const missingDeclaration = entries.filter(entry => entry.requiresDeclaration && !entry.requiresDefinition);
  return {name, owner: 'unresolved', candidates: entries,
    reason: missingDeclaration.length
      ? 'custom exercise pair requires an actual declaration'
      : entries.some(entry => entry.requiresDefinition)
        ? 'an actual local definition is required; the name alone is not trusted'
        : 'no exercise provider is loaded'};
}

export function exerciseEnvironmentFacts(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name);
  if (!entries) return null;
  return {name, entries, owner: exerciseEnvironmentOwner(name, loaded), support: 'raw'};
}

function profileOptions(loaded) {
  const profile = exerciseProviderOptions(loaded);
  const classEntry = profile.classes.find(item => {
    const base = item.name.replace(/\\/g, '/').split('/').pop();
    return base === 'exam' || base === 'examjh';
  });
  const packageEntries = profile.packages.filter(item =>
    ['xsim', 'exsheets', 'exsheets-listings', 'probsoln', 'answers', 'bookans',
      'answerjh', 'bookjh', 'qhas', 'xsimverb', 'tasks', 'texosquery', 'usualjh', 'lab'].includes(item.name));
  return {profile, classEntry, packageEntries};
}

export function exerciseClassProfile(loaded) {
  const {classEntry} = profileOptions(loaded);
  if (!classEntry) return null;
  let printAnswers = false;
  let addPoints = false;
  let cancelSpace = false;
  let size = '10pt';
  for (const option of classEntry.options) {
    const value = String(option).trim();
    if (value === 'answers') printAnswers = true;
    else if (value === 'noanswers') printAnswers = false;
    else if (value === 'addpoints') addPoints = true;
    else if (value === 'cancelspace') cancelSpace = true;
    else if (value === '11pt' || value === '12pt') size = value;
  }
  const base = classEntry.name.replace(/\\/g, '/').split('/').pop();
  const unresolved = (loaded?.loadFailures ?? []).some(failure =>
    failure?.kind === 'class' && String(failure.name) === classEntry.name);
  const classFileRead = (loaded?.files ?? []).some(file => {
    const normalized = String(file).replace(/\\/g, '/');
    const name = classEntry.name.replace(/\\/g, '/');
    return normalized.endsWith(name + '.cls') || normalized.endsWith(name + '.sty') ||
      normalized === name;
  });
  return {className: classEntry.name, baseClassName: base,
    relativeClassName: /[\\/]/.test(classEntry.name),
    classFileResolved: !unresolved, classFileRead,
    optionsRaw: classEntry.optionsRaw, options: classEntry.options,
    printAnswers, addPoints, cancelSpace, size,
    counters: ['question', 'partno', 'subpart', 'subsubpart']};
}

// These are observations from the 3C TeX Live 2026 reference, not local
// installation checks. A project can supply its own package definitions.
const EXERCISE_REFERENCE_AVAILABILITY = new Map([
  ...['xsim', 'probsoln', 'exsheets', 'exsheets-listings', 'xsimverb', 'answers', 'texosquery']
    .map(name => [name, 'installed']),
  ...['qhas', 'answerjh', 'bookans', 'bookjh', 'usualjh']
    .map(name => [name, 'unavailable']),
]);

export function exercisePackageProfile(loaded) {
  const {packageEntries} = profileOptions(loaded);
  const names = new Set();
  return packageEntries.flatMap(entry => {
    const {name} = entry;
    if (names.has(name)) return [];
    names.add(name);
    const state = packageSourceState(loaded, name);
    const declared = state?.entry;
    return [{
      name, role: name === 'texosquery' ? 'utility' : 'exercise',
      referenceAvailability: EXERCISE_REFERENCE_AVAILABILITY.get(name) ?? null,
      optionsRaw: declared ? declared.optionsRaw : entry.optionsRaw,
      options: declared?.effectiveOptionKeys ?? entry.options,
      placeholder: Boolean(state?.placeholderOptions.length || entry.optionsRaw.includes('<options>')),
      flags: packageOptionFlags(loaded, name),
      ...(entry.origin && {origin: entry.origin}),
      ...(declared && {from: declared.from, to: declared.to}),
      loads: declared?.loads ?? [], ignoredLoads: state?.ignoredLoads ?? [],
      repeatedLoads: state?.repeatedLoads ?? [], latexOptionClashes: state?.clashes ?? [],
      opaque: state?.opaque ?? false, issue: state?.issue ?? null,
    }];
  });
}
