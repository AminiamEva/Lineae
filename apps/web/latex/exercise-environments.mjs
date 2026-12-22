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

function loadedNames(loaded, key) {
  const values = loaded?.[key] ?? [];
  return new Set(values.map(value => typeof value === 'string' ? value : value?.name).filter(Boolean));
}

// Returns null for names outside this block, otherwise the first provider the
// document actually loads. Document definitions and theorem declarations win
// over every static provider fact.
export function exerciseEnvironmentOwner(name, loaded) {
  const entries = EXERCISE_ENVIRONMENT_INFO.get(name);
  if (!entries) return null;
  if (loaded?.definitions?.has?.(name))
    return {name, owner: 'document', definition: loaded.definitions.get(name)};
  if (loaded?.theorems?.has?.(name))
    return {name, owner: 'document', theorem: loaded.theorems.get(name)};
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
