import {scientificCommandPackages} from './scientific-commands.mjs';

// \let aliases that the source scanner cannot attribute to the package.
const packageAliases = {
  'old-arrows': ['to', 'varto', 'gets', 'vargets'],
  mathdots: ['ddots', 'iddots', 'vdots', 'dddot', 'ddddot'],
  eurosym: ['euro'],
};
const physicsTrig = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh',
  'tanh', 'coth', 'arcsin', 'arccos', 'arctan', 'trigbraces', 'trigopt']);

function addAll(commands, entry) {
  if (Array.isArray(entry)) {
    for (const command of entry) commands.add(command);
    return;
  }
  // stmaryrd: the default declares the complete list; `only` exposes exactly
  // the option closure recorded by the package.
  for (const command of entry.all) commands.add(command);
}

function stmaryrdClosure(entry, options) {
  if (!options) return entry.all;
  const keys = options.map(option => option.key);
  if (!keys.includes('only')) return entry.all;
  const selected = new Set();
  for (const key of keys) {
    if (key === 'only') continue;
    for (const command of entry.options[key] ?? []) selected.add(command);
    // \DeclareOption* makes the option name itself a selectable command.
    if (entry.all.includes(key)) selected.add(key);
  }
  return entry.all.filter(command => selected.has(command));
}

// Command names whose glyph or macro definition a loaded scientific package
// can change. Keeping a formula that uses one of them as Raw prevents the
// editor's MathLive normalization from silently selecting a different glyph.
export function scientificSourceCommands(configuration, resolvedPackages = []) {
  const commands = new Set();
  const providers = new Map(configuration.providers.map(provider => [provider.name, provider]));
  const direct = new Set();
  const add = (name, entry, options) => {
    let list = Array.isArray(entry) ? entry : null;
    if (name === 'stmaryrd' && !Array.isArray(entry)) list = stmaryrdClosure(entry, options);
    else if (!list) {
      list = [];
      addAll(commands, entry);
    }
    // notrig keeps the standard trig operators; the rest of physics applies.
    if (name === 'physics' && options?.some(option => option.key === 'notrig'))
      list = list.filter(command => !physicsTrig.has(command));
    for (const command of list) commands.add(command);
    for (const command of packageAliases[name] ?? []) commands.add(command);
  };
  for (const load of configuration.declarations) {
    const entry = scientificCommandPackages[load.name];
    if (!entry) continue;
    if (load.scope !== 'document' || load.opaque) {
      add(load.name, entry, null);
      continue;
    }
    if (direct.has(load.name)) continue;
    direct.add(load.name);
    add(load.name, entry, providers.get(load.name)?.effectiveOptions ?? null);
  }
  // A project-local .sty can load the package with options or order the source
  // resolver cannot prove. Keep every known command Raw in that case.
  for (const load of resolvedPackages) {
    const entry = scientificCommandPackages[load.name];
    if (entry && !direct.has(load.name)) addAll(commands, entry);
  }
  return commands;
}
