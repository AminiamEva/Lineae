import {packageConfiguration} from './packages.mjs';
import {sourceStructure} from './source-structure.mjs';
import {
  KERNEL_COMMANDS, KERNEL_LENGTH_REGISTERS, KERNEL_ENVIRONMENTS_FROM_TEX, CLASS_COMMANDS, PACKAGE_COMMANDS,
} from './known-command-catalog.mjs';
import {KERNEL_ENVIRONMENTS, PACKAGE_ENVIRONMENTS, CLASS_ENVIRONMENTS} from './environment-definitions.mjs';
import {mathSymbols} from './math-symbols.mjs';

const kernelCommands = new Set([...KERNEL_COMMANDS, ...KERNEL_LENGTH_REGISTERS, ...mathSymbols.filter(name => /^[A-Za-z@]+$/.test(name))]);
const kernelEnvironments = new Set([...KERNEL_ENVIRONMENTS, ...KERNEL_ENVIRONMENTS_FROM_TEX]);

const definitionPattern = /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand)\*?\s*\{?\\([A-Za-z@]+)|\\(?:def|gdef|edef|xdef|let)\s*\\([A-Za-z@]+)|\\(?:cs_new|cs_new_protected|cs_gset|cs_set|cs_set_protected)(?::[A-Za-z]+)?\s*\\([A-Za-z@]+)|\\(?:newenvironment|renewenvironment|NewDocumentEnvironment|RenewDocumentEnvironment|ProvideDocumentEnvironment|DeclareDocumentEnvironment)\*?\s*\{([^{}]+)\}|\\newtheorem\*?\{([^{}]+)\}|\\(?:newlength|newdimen|newskip|newmuskip|newcount|newbox|newsavebox|newtoks|newread|newwrite|newinsert)\s*\{?\\([A-Za-z@]+)\}?/g;
const explSyntax = /\\(?:ExplSyntaxOn|ProvidesExplPackage|ProvidesExplClass|ProvidesExplFile)\b/;

export function collectDefinitions(source, into = {commands: new Set(), environments: new Set()}) {
  definitionPattern.lastIndex = 0;
  for (const match of source.matchAll(definitionPattern)) {
    const command = match[1] || match[2] || match[3] || match[6];
    const environment = match[4] || match[5];
    if (command) into.commands.add(command);
    if (environment) into.environments.add(environment);
  }
  return into;
}

function addCatalog(targetCommands, targetEnvironments, entry) {
  if (!entry) return false;
  if (entry.complete === false) return false;
  for (const name of entry.commands ?? []) targetCommands.add(name);
  for (const name of entry.environments ?? []) targetEnvironments.add(name);
  return true;
}

function projectText(file) {
  return file?.draft ?? file?.saved ?? file?.text ?? '';
}

function unresolvedInputs(source) {
  const names = [];
  for (const token of sourceStructure(source)) {
    if (token.kind !== 'command' || !['\\input', '\\include', '\\InputIfFileExists'].includes(token.value)) continue;
    const match = /^\{([^{}]+)\}/.exec(source.slice(token.end));
    if (!match || /[\\#]/.test(match[1])) return null;
    names.push(match[1].trim());
  }
  return names;
}

function resolveProjectFile(files, name) {
  if (!files) return null;
  const candidates = [name, name.endsWith('.tex') ? name : name + '.tex', name.endsWith('.sty') ? name : name + '.sty', name.endsWith('.cls') ? name : name + '.cls'];
  for (const candidate of candidates) {
    const file = files.get(candidate) ?? [...files.values()].find(entry => entry.path === candidate);
    if (file && !file.missing) return file;
  }
  return null;
}

export function resolveKnownCommands(source, project = null) {
  const commands = new Set(kernelCommands);
  const environments = new Set(kernelEnvironments);
  collectDefinitions(source, {commands, environments});
  if (explSyntax.test(source)) return {complete: false, commands, environments};

  const className = (/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(source)?.[1] ?? '').trim();
  if (className) {
    const localClass = project?.files ? resolveProjectFile(project.files, className.endsWith('.cls') ? className : className + '.cls') : null;
    if (localClass) {
      const text = projectText(localClass);
      if (explSyntax.test(text)) return {complete: false, commands, environments};
      collectDefinitions(text, {commands, environments});
    }
    else if (!addCatalog(commands, environments, CLASS_COMMANDS[className])) {
      return {complete: false, commands, environments};
    }
    for (const name of CLASS_ENVIRONMENTS.get(className) ?? []) environments.add(name);
  }

  const configuration = packageConfiguration(source, {engine: 'xelatex'});
  for (const pkg of configuration.packages) {
    if (!pkg.name || /[\\#]/.test(pkg.name)) return {complete: false, commands, environments};
    const localPackage = project?.files ? resolveProjectFile(project.files, pkg.name.endsWith('.sty') ? pkg.name : pkg.name + '.sty') : null;
    if (localPackage) {
      const text = projectText(localPackage);
      if (explSyntax.test(text)) return {complete: false, commands, environments};
      collectDefinitions(text, {commands, environments});
      continue;
    }
    if (!addCatalog(commands, environments, PACKAGE_COMMANDS[pkg.name])) {
      return {complete: false, commands, environments};
    }
    for (const name of PACKAGE_ENVIRONMENTS.get(pkg.name) ?? []) environments.add(name);
  }

  const inputs = unresolvedInputs(source);
  if (!inputs) return {complete: false, commands, environments};
  for (const name of inputs) {
    const file = resolveProjectFile(project?.files, name);
    if (!file) return {complete: false, commands, environments};
    const text = projectText(file);
    if (explSyntax.test(text)) return {complete: false, commands, environments};
    collectDefinitions(text, {commands, environments});
    const nested = resolveKnownCommands(text, project);
    if (!nested.complete) return {complete: false, commands, environments};
    for (const command of nested.commands) commands.add(command);
    for (const environment of nested.environments) environments.add(environment);
  }

  if (project?.files) {
    for (const file of project.files.values()) {
      if (file.missing) continue;
      if (!/\.(?:sty|cls|tex)$/i.test(file.path ?? '')) continue;
      const text = projectText(file);
      if (explSyntax.test(text)) return {complete: false, commands, environments};
      collectDefinitions(text, {commands, environments});
    }
  }

  return {complete: true, commands, environments};
}

export function nearestKnownName(name, known) {
  let best = null;
  for (const candidate of known) {
    if (Math.abs(candidate.length - name.length) > 1) continue;
    if (editDistance(name, candidate) === 1) {
      if (best) return null;
      best = candidate;
    }
  }
  return best;
}

function editDistance(left, right) {
  if (left === right) return 0;
  if (Math.abs(left.length - right.length) > 1) return 2;
  let i = 0, j = 0, edits = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { i++; j++; continue; }
    if (++edits > 1) return edits;
    if (left.length > right.length) i++;
    else if (right.length > left.length) j++;
    else { i++; j++; }
  }
  return edits + (left.length - i) + (right.length - j);
}

export function isKnownPrefix(name, known) {
  if (!name) return true;
  for (const candidate of known) {
    if (candidate.startsWith(name) && candidate !== name) return true;
  }
  return false;
}
