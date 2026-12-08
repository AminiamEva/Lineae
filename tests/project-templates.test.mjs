import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {projectDependencies} from '../apps/web/src/editor/project-zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const templates = resolve(root, 'apps/web/templates/projects');
const catalog = JSON.parse(readFileSync(join(templates, 'catalog.json'), 'utf8'));
const CATEGORIES = new Set(['academic', 'report', 'thesis', 'homework']);
const ENGINES = new Set(['lualatex', 'xelatex']);

function filesUnder(directory, prefix = '') {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? filesUnder(join(directory, entry.name), path) : [path];
  });
}

function readTemplate(template, path) {
  return readFileSync(join(templates, template.id, path), 'utf8');
}

function packagesIn(template) {
  const packages = new Set();
  const classes = new Set();
  for (const path of template.files.filter(file => file.endsWith('.tex'))) {
    const source = readTemplate(template, path)
      .replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
    for (const match of source.matchAll(/\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) {
      classes.add(match[1].trim());
    }
    for (const match of source.matchAll(/\\usepackage\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) {
      for (const name of match[1].split(',')) if (name.trim()) packages.add(name.trim());
    }
  }
  for (const name of classes) {
    // A ctex document class provides the ctex dependency without \usepackage{ctex}.
    if (/^ctex(?:art|rep|book|beamer)$/.test(name)) packages.add('ctex');
  }
  return {packages, classes};
}

test('catalog declares complete, unique template metadata', () => {
  assert.equal(catalog.schemaVersion, 1);
  assert.ok(Array.isArray(catalog.templates) && catalog.templates.length > 0);
  const ids = new Set();
  for (const template of catalog.templates) {
    assert.ok(template.id && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(template.id), `bad id: ${template.id}`);
    assert.ok(!ids.has(template.id), `duplicate id: ${template.id}`);
    ids.add(template.id);
    for (const field of ['name', 'description']) {
      for (const language of ['zh', 'en']) {
        assert.equal(typeof template[field]?.[language], 'string', `${template.id}.${field}.${language}`);
        assert.ok(template[field][language].trim(), `${template.id}.${field}.${language} is empty`);
      }
    }
    assert.ok(CATEGORIES.has(template.category), `${template.id}: unknown category`);
    assert.ok(['zh', 'en'].includes(template.language), `${template.id}: unknown language`);
    assert.ok(ENGINES.has(template.engine), `${template.id}: unknown engine`);
    assert.match(template.version, /^\d+\.\d+\.\d+$/);
    assert.match(template.license, /^[A-Za-z0-9.+-]+$/);
    assert.equal(template.compatibility?.native, 'verified', `${template.id}: native compile is not verified`);
    assert.ok(['full', 'partial'].includes(template.compatibility?.browser));
    assert.ok(template.compatibility?.note?.zh && template.compatibility?.note?.en);
    assert.ok(template.preview.startsWith('assets/templates/projects/') && template.preview.endsWith('.png'));
    if (template.language === 'zh') {
      assert.match(template.name.zh, /\p{Script=Han}/u, `${template.id}: Chinese name has no Chinese text`);
    }
  }
});

test('declared files match the template directories and are self-contained', () => {
  for (const template of catalog.templates) {
    const directory = join(templates, template.id);
    assert.ok(statSync(directory).isDirectory(), `${template.id}: missing directory`);
    assert.deepEqual([...template.files].sort(), filesUnder(directory).sort(), `${template.id}: file list drifted`);
    assert.ok(template.files.includes(template.entry), `${template.id}: entry is not listed`);
    for (const path of template.files) {
      assert.ok(!path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..'), `${template.id}: unsafe path ${path}`);
    }
    const entry = readTemplate(template, template.entry);
    assert.match(entry, /\\documentclass/, `${template.id}: entry has no document class`);
    assert.match(entry, /\\begin\{document\}/);
    assert.match(entry, /\\end\{document\}/);
    const known = new Set(template.files);
    for (const file of template.files.filter(path => path.endsWith('.tex'))) {
      for (const dependency of projectDependencies(readTemplate(template, file))) {
        assert.ok(known.has(dependency), `${template.id}: ${file} refers to missing ${dependency}`);
      }
    }
  }
});

test('declared dependencies match the packages the sources load', () => {
  for (const template of catalog.templates) {
    const {packages} = packagesIn(template);
    assert.deepEqual([...template.dependencies].sort(), [...packages].sort(), `${template.id}: dependency metadata drifted`);
  }
});

test('compiled preview exists for every template', () => {
  for (const template of catalog.templates) {
    const preview = resolve(root, 'apps/web', template.preview);
    const bytes = readFileSync(preview);
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${template.id}: preview is not a PNG`);
    assert.ok(bytes.length > 10_000, `${template.id}: preview looks blank`);
  }
});

function texEngine() {
  const name = process.env.LINEAE_TEX_ENGINE ?? 'lualatex';
  try {
    execFileSync(name, ['--version'], {stdio: 'ignore'});
    return name;
  } catch {
    return null;
  }
}

const engine = process.env.LINEAE_TEMPLATE_COMPILE === '1' ? texEngine() : null;

test('templates compile with the native TeX engine', {skip: !engine && 'set LINEAE_TEMPLATE_COMPILE=1 with LuaLaTeX installed'}, () => {
  for (const template of catalog.templates) {
    const work = mkdtempSync(join(tmpdir(), 'lineae-template-'));
    try {
      cpSync(join(templates, template.id), work, {recursive: true});
      const run = (command, args) => execFileSync(engine, [command, ...args], {
        cwd: work, stdio: 'pipe', timeout: 120_000,
      });
      run('-interaction=nonstopmode', ['-halt-on-error', template.entry]);
      if (template.files.some(path => path.endsWith('.bib'))) {
        execFileSync('bibtex', [template.entry.replace(/\.tex$/, '')], {cwd: work, stdio: 'pipe', timeout: 120_000});
      }
      for (let pass = 0; pass < 2; pass++) run('-interaction=nonstopmode', ['-halt-on-error', template.entry]);
      const pdf = join(work, template.entry.replace(/\.tex$/, '.pdf'));
      assert.ok(existsSync(pdf) && statSync(pdf).size > 20_000, `${template.id}: no PDF produced`);
    } finally {
      rmSync(work, {recursive: true, force: true});
    }
  }
});
