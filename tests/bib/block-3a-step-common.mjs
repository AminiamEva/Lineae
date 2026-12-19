import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const readSafe = path => existsSync(path) ? readFileSync(path, 'utf8') : null;
export const readBufferSafe = path => existsSync(path) ? readFileSync(path) : null;
export const flatten = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export const compact = value => String(value ?? '').replace(/\s+/g, '');
export const deLigature = value => String(value ?? '')
  .replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl')
  .replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl');

export function expectContains(errors, haystack, needle, label) {
  if (!String(haystack ?? '').includes(needle)) errors.push(`${label} missing: ${needle}`);
}
export function expectNotContains(errors, haystack, needle, label) {
  if (String(haystack ?? '').includes(needle)) errors.push(`${label} unexpectedly contains: ${needle}`);
}
export function expectOrder(errors, haystack, first, second, label) {
  const a = haystack.indexOf(first);
  const b = haystack.indexOf(second);
  if (a < 0 || b < 0 || a >= b) errors.push(`${label} order wrong: ${first} (${a}) before ${second} (${b})`);
}

export function fontsSignature(raw) {
  const lines = String(raw ?? '').replace(/\r\n/g, '\n').split('\n');
  return lines.slice(2)
    .filter(line => line.trim())
    .map(line => line.trim().replace(/\b[A-Z]{6}\+/, '').replace(/\s+/g, ' '))
    .join('\n');
}

export function bboxSignature(bbox) {
  return (bbox?.parsed?.pages ?? []).map(page => page.lines.map(line => ({
    text: line.text,
    xMin: Number(line.xMin),
    yMin: Number(line.yMin),
    xMax: Number(line.xMax),
    yMax: Number(line.yMax),
  })));
}

export function compareLayout(left, right) {
  const errors = [];
  const a = bboxSignature(left);
  const b = bboxSignature(right);
  if (a.length !== b.length) {
    errors.push(`bbox page count differs: ${a.length} vs ${b.length}`);
    return errors;
  }
  for (let page = 0; page < a.length; page += 1) {
    if (a[page].length !== b[page].length) {
      errors.push(`bbox line count differs on page ${page + 1}: ${a[page].length} vs ${b[page].length}`);
      continue;
    }
    for (let index = 0; index < a[page].length; index += 1) {
      const x = a[page][index], y = b[page][index];
      if (x.text !== y.text) {
        errors.push(`bbox text differs page ${page + 1} line ${index}: ${x.text} vs ${y.text}`);
        break;
      }
      for (const key of ['xMin', 'yMin', 'xMax', 'yMax']) {
        if (Math.abs(x[key] - y[key]) > 0.2) {
          errors.push(`bbox ${key} differs page ${page + 1} line ${index}: ${x[key]} vs ${y[key]}`);
          break;
        }
      }
    }
  }
  return errors;
}

export function flatLines(bbox) {
  return (bbox?.parsed?.pages ?? []).flatMap((page, pageIndex) =>
    page.lines.map(line => ({page: pageIndex + 1, ...line})));
}

export function run(toolchain, directory, tool, args, phase, timeout = 120000) {
  const result = spawnSync(tool, args, {
    cwd: directory, encoding: 'utf8', env: toolchain.env, timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    tool, phase, command: `${tool} ${args.join(' ')}`,
    exit: result.status, signal: result.signal ?? null,
    error: result.error?.message ?? null,
    stdout: result.stdout ?? '', stderr: result.stderr ?? '',
  };
}

export function compileBiblatex(toolchain, directory, {
  tex, bib = null, bibBytes = null, bibName = 'refs.bib', backend = 'biber',
  extraFiles = [], maxPostRuns = 5, expectedBackendFailure = false,
}) {
  writeFileSync(join(directory, 'main.tex'), tex);
  if (bibBytes) writeFileSync(join(directory, bibName), bibBytes);
  else if (bib !== null) writeFileSync(join(directory, bibName), bib);
  const steps = [];
  const errors = [];
  const runXe = phase => {
    const step = run(toolchain, directory, toolchain.commands.xelatex,
      ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], phase);
    steps.push(step);
    if (step.exit !== 0) errors.push(`xelatex ${phase} exit ${step.exit}${step.error ? ': ' + step.error : ''}`);
    return step;
  };
  runXe('initial');
  let backendStep = null;
  if (!errors.length) {
    const command = backend === 'bibtex' ? 'bibtex' : 'biber';
    if (!toolchain.commands[command]) errors.push(`${command} unavailable`);
    else {
      backendStep = run(toolchain, directory, toolchain.commands[command],
        [backend === 'bibtex' ? 'main' : 'main'], command);
      steps.push(backendStep);
      if (expectedBackendFailure) {
        if (backendStep.exit === 0) errors.push(`${command} unexpectedly succeeded`);
      } else if (backendStep.exit !== 0) errors.push(`${command} exit ${backendStep.exit}`);
    }
  }
  let stable = false;
  let xelatexRuns = 1;
  if (!errors.length && !expectedBackendFailure) {
    let previous = null;
    for (let index = 1; index <= maxPostRuns; index += 1) {
      runXe(`post-backend-${index}`);
      xelatexRuns += 1;
      if (errors.length) break;
      const aux = readSafe(join(directory, 'main.aux'));
      if (previous !== null && aux === previous) { stable = true; break; }
      previous = aux;
    }
    if (!errors.length && !stable) errors.push(`aux did not stabilise within ${maxPostRuns} runs after backend`);
  }
  const artifactNames = ['bcf', 'bbl', 'blg', 'aux', 'log'];
  const artifacts = Object.fromEntries(artifactNames.map(name =>
    [name, readSafe(join(directory, `main.${name}`))]));
  for (const entry of extraFiles) {
    const [key, file] = Array.isArray(entry) ? entry : [entry, `main.${entry}`];
    artifacts[key] = readSafe(join(directory, file));
  }
  let info = null, text = null, fonts = null, bbox = null;
  if (!expectedBackendFailure) {
    info = toolchain.readPdfInfo(directory);
    text = toolchain.readPdfText(directory);
    fonts = toolchain.readPdfFonts(directory);
    bbox = toolchain.readPdfBbox(directory);
    if (!info?.parsed?.pages) errors.push('pdfinfo failed');
    if (text === null) errors.push('pdftotext failed');
    if (!fonts?.raw?.trim()) errors.push('pdffonts failed');
    if (!bbox?.parsed?.pages?.length) errors.push('bbox extraction failed');
  }
  return {steps, errors, stable, xelatexRuns, artifacts, info, text, fonts, bbox};
}

export function makeWorkDirectory(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}
