// Block 3C step 1: factual ownership for exercise/exam environments.
// A name is granted only by a class/package the document actually loads, or by
// a definition/theorem read from the document. Similar names (for example the
// exam class `questions` versus an xsim custom `questions`) never share an
// owner. This module intentionally does not open rich-text editing yet.

const environment = (name, providers, options = {}) => ({
  name, providers, requiresDeclaration: Boolean(options.requiresDeclaration),
  capture: options.capture ?? null, external: Boolean(options.external),
  reason: options.reason ?? null,
});

export const EXERCISE_ENVIRONMENT_INFO = new Map([
  ['questions', [environment('questions', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['parts', [environment('parts', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['subparts', [environment('subparts', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['subsubparts', [environment('subsubparts', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['solution', [
    environment('solution', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}]),
    environment('solution', [{kind: 'package', name: 'xsim'}]),
    environment('solution', [{kind: 'package', name: 'exsheets'}]),
    environment('solution', [{kind: 'package', name: 'probsoln'}]),
  ]],
  ['choices', [environment('choices', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['checkboxes', [environment('checkboxes', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['oneparchoices', [environment('oneparchoices', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['oneparcheckboxes', [environment('oneparcheckboxes', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['TheSolution', [environment('TheSolution', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['solutionbox', [environment('solutionbox', [{kind: 'class', name: 'exam'}, {kind: 'class', name: 'examjh'}])]],
  ['exercise', [environment('exercise', [{kind: 'package', name: 'xsim'}])]],
  ['answer', [
    environment('answer', [{kind: 'package', name: 'answers'}], {capture: 'verbatim', external: true}),
    environment('answer', [{kind: 'package', name: 'bookans'}], {capture: 'verbatim', external: true}),
    environment('answer', [{kind: 'package', name: 'answerjh'}], {capture: 'verbatim', external: true}),
  ]],
  ['ans', [environment('ans', [{kind: 'package', name: 'bookans'}, {kind: 'package', name: 'answerjh'}])]],
  ['sol', [environment('sol', [{kind: 'class', name: 'examjh'}])]],
  ['exercises', [environment('exercises', [{kind: 'package', name: 'bookans'}, {kind: 'package', name: 'answerjh'}])]],
  ['exparts', [environment('exparts', [{kind: 'package', name: 'answerjh'}])]],
  ['exparts*', [environment('exparts*', [{kind: 'package', name: 'answerjh'}])]],
  ['textenum', [environment('textenum', [{kind: 'package', name: 'probsoln'}])]],
  ['defproblem', [environment('defproblem', [{kind: 'package', name: 'probsoln'}], {capture: 'database'})]],
  ['onlyproblem', [environment('onlyproblem', [{kind: 'package', name: 'probsoln'}])]],
  ['onlysolution', [environment('onlysolution', [{kind: 'package', name: 'probsoln'}])]],
  ['question', [environment('question', [{kind: 'package', name: 'exsheets'}])]],
  ['question*', [environment('question*', [{kind: 'package', name: 'exsheets'}], {requiresDeclaration: true})]],
  ['solution*', [environment('solution*', [{kind: 'package', name: 'exsheets'}], {requiresDeclaration: true})]],
  ['lstquestion', [environment('lstquestion', [{kind: 'package', name: 'exsheets-listings'}], {capture: 'verbatim', external: true})]],
  ['lstsolution', [environment('lstsolution', [{kind: 'package', name: 'exsheets-listings'}], {capture: 'verbatim', external: true})]],
]);

function stripComments(source) {
  return String(source ?? '').replace(/(^|[^\\])%[^\r\n]*/g, '$1');
}

function pairNames(value) {
  const out = [];
  for (const match of String(value ?? '').matchAll(/\b(exercise-env|solution-env)\s*=\s*\{?([A-Za-z@*]+)\}?/g))
    out.push({kind: match[1].startsWith('exercise-env') ? 'exercise' : 'solution', name: match[2]});
  return out;
}

// Actual declarations are the only source of custom exercise pairs. Package
// presence alone never grants `question*`, `answer`, or a custom xsim pair.
export function exerciseDeclarations(loaded) {
  const source = stripComments(loaded?.preamble ?? '');
  const pairs = new Map();
  const add = (name, entry) => {
    if (!name) return;
    const previous = pairs.get(name);
    if (!previous) pairs.set(name, entry);
    else pairs.set(name, {...entry, redefinition: previous});
  };
  for (const match of source.matchAll(/\\DeclareExerciseType\s*\{([^{}]+)\}\s*\{([^{}]*)\}/g)) {
    const type = match[1].trim();
    const names = pairNames(match[2]);
    const exercise = names.find(item => item.kind === 'exercise')?.name;
    const solution = names.find(item => item.kind === 'solution')?.name;
    add(exercise, {provider: 'xsim', kind: 'custom-pair', type, role: 'exercise', solution, source: match[0]});
    add(solution, {provider: 'xsim', kind: 'custom-pair', type, role: 'solution', exercise, source: match[0]});
  }
  for (const match of source.matchAll(/\\(?:New|Renew)QuSolPair\s*\{([^{}]+)\}\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g))
    add(match[1].trim(), {provider: 'exsheets', kind: 'custom-pair', role: 'question',
      solution: match[2].trim(), source: match[0]});
  for (const match of source.matchAll(/\\(?:New|Renew)LstQuSolPair\s*\{([^{}]+)\}\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g))
    add(match[1].trim(), {provider: 'exsheets-listings', kind: 'custom-lst-pair', role: 'question',
      solution: match[2].trim(), capture: 'verbatim', external: true, source: match[0]});
  for (const match of source.matchAll(/\\(?:New|Renew)association\s*\{([^{}]+)\}\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g))
    add(match[1].trim(), {provider: 'answers', kind: 'association', target: match[2].trim(),
      handle: match[3].trim(), capture: 'verbatim', external: true, source: match[0]});
  return pairs;
}

function loadedNames(loaded, key) {
  const values = loaded?.[key] ?? [];
  return new Set(values.map(value => typeof value === 'string' ? value : value?.name).filter(Boolean));
}

// Returns null for names outside this block, otherwise the first provider the
// document actually loads. Document definitions and theorem declarations win
// over every static provider fact.
export function exerciseEnvironmentOwner(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name);
  const declared = exerciseDeclarations(loaded).get(name);
  if (!entries && !declared) return null;
  if (loaded?.definitions?.has?.(name))
    return {name, owner: 'document', definition: loaded.definitions.get(name)};
  if (loaded?.theorems?.has?.(name))
    return {name, owner: 'document', theorem: loaded.theorems.get(name)};
  if (declared) return {name, owner: 'raw', declared: true, facts: declared};
  const classes = loadedNames(loaded, 'documentClasses');
  const packages = loadedNames(loaded, 'packages');
  const candidates = entries.filter(entry => entry.providers.some(provider =>
    provider.kind === 'class' ? classes.has(provider.name) : packages.has(provider.name)));
  // A custom pair must be declared in the document; loading the package alone
  // does not grant the name.
  const available = candidates.filter(entry => !entry.requiresDeclaration);
  if (!available.length) return {name, owner: 'unresolved', candidates, reason: candidates.length
    ? 'custom exercise pair requires an actual declaration' : 'no exercise provider is loaded'};
  return {name, owner: 'raw', facts: available[0], candidates: available};
}

export function exerciseEnvironmentFacts(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name);
  if (!entries) return null;
  return {name, entries, owner: exerciseEnvironmentOwner(name, loaded), support: 'raw'};
}

export function exerciseProviderOptions(loaded) {
  const source = stripComments(loaded?.preamble ?? '');
  const classMatch = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(source);
  const classes = classMatch ? [{name: classMatch[2].trim(), optionsRaw: classMatch[1] ?? '',
    options: (classMatch[1] ?? '').split(',').map(value => value.trim()).filter(Boolean)}] : [];
  const packages = [];
  for (const match of source.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g)) {
    const names = match[2].split(',').map(value => value.trim()).filter(Boolean);
    const optionsRaw = match[1] ?? '';
    for (const name of names) packages.push({name, optionsRaw,
      options: optionsRaw.split(',').map(value => value.trim()).filter(Boolean)});
  }
  const placeholder = value => value === '<options>' || value.includes('<options>');
  return {classes, packages,
    placeholders: packages.filter(item => placeholder(item.optionsRaw)).map(item => item.name),
    unresolved: (loaded?.loadFailures ?? []).map(item => typeof item === 'string' ? item : item?.name).filter(Boolean)};
}
export function exerciseClassProfile(loaded) {
  const profile = exerciseProviderOptions(loaded);
  const entry = profile.classes.find(item => item.name === 'exam' || item.name === 'examjh');
  if (!entry) return null;
  let printAnswers = false;
  let addPoints = false;
  let cancelSpace = false;
  let size = '10pt';
  for (const option of entry.options) {
    if (option === 'answers') printAnswers = true;
    else if (option === 'noanswers') printAnswers = false;
    else if (option === 'addpoints') addPoints = true;
    else if (option === 'cancelspace') cancelSpace = true;
    else if (option === '11pt' || option === '12pt') size = option;
  }
  return {className: entry.name, optionsRaw: entry.optionsRaw, options: entry.options,
    printAnswers, addPoints, cancelSpace, size,
    counters: ['questions', 'parts', 'subparts', 'subsubparts']};
}
