import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';
import {analyzeCtexSource} from '../apps/web/latex/ctex-source.mjs';
import {projectDependencies, safeProjectPath} from '../apps/web/src/editor/project-zip.mjs';
import {packageReferences} from '../apps/web/src/project/reference-paths.mjs';
import {
  TEMPLATE_CATEGORIES, TEMPLATE_LAYOUTS, TEMPLATE_PAPERS, TEMPLATE_SCENES, TEMPLATE_SUBCATEGORIES,
} from '../apps/web/src/project/project-templates.mjs';
import {listTexTemplates} from '../apps/web/src/ui/tex-templates.mjs';

const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const projects = join(web, 'templates/projects');
const thirdParty = join(web, 'templates/third-party');
const catalog = JSON.parse(readFileSync(join(projects, 'catalog.json'), 'utf8'));
const singleFiles = listTexTemplates();
const engines = new Set(['lualatex', 'xelatex']);
const standardClasses = new Set(['article', 'report', 'book', 'letter', 'slides', 'proc', 'ltxdoc', 'ltxguide', 'ltnews', 'minimal']);
const compile = process.env.LINEAE_TEMPLATE_COMPILE === '1';
const decoder = new TextDecoder('utf-8', {fatal: true});

function checkPath(path) {
  // These paths are also interpolated into fetch URLs by the web client.
  assert.ok(safeProjectPath(path) && !/[?#%]/.test(path), `invalid template path: ${path}`);
}

function readAsset(path) {
  checkPath(path);
  let current = web;
  for (const part of path.split('/')) {
    current = join(current, part);
    assert.ok(!lstatSync(current).isSymbolicLink(), `linked template asset: ${path}`);
  }
  assert.ok(lstatSync(current).isFile(), `expected a regular file: ${path}`);
  return readFileSync(current);
}

function filesUnder(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    if (entry.isDirectory()) {
      return filesUnder(join(directory, entry.name)).map(path => `${entry.name}/${path}`);
    }
    assert.ok(entry.isFile(), `unexpected non-regular file: ${join(directory, entry.name)}`);
    return [entry.name];
  });
}

function checkText(text, field) {
  assert.ok(typeof text === 'string' && text.trim(), `missing ${field}`);
}

function checkLocalized(text, field) {
  for (const language of ['zh', 'en']) checkText(text?.[language], `${field}.${language}`);
}

function checkMetadata(template) {
  assert.match(template.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  checkLocalized(template.name, 'name');
  checkLocalized(template.description, 'description');
  assert.ok(Object.hasOwn(TEMPLATE_CATEGORIES, template.category), `unknown category: ${template.category}`);
  assert.ok(Object.hasOwn(TEMPLATE_SUBCATEGORIES, template.subcategory), `unknown subcategory: ${template.subcategory}`);
  assert.ok(Object.hasOwn(TEMPLATE_PAPERS, template.paper), `unknown paper size: ${template.paper}`);
  assert.ok(Object.hasOwn(TEMPLATE_LAYOUTS, template.layout), `unknown layout: ${template.layout}`);
  assert.ok(Array.isArray(template.scenes) && template.scenes.length > 0, 'missing scenes');
  assert.equal(new Set(template.scenes).size, template.scenes.length, 'duplicate scene');
  for (const scene of template.scenes) assert.ok(Object.hasOwn(TEMPLATE_SCENES, scene), `unknown scene: ${scene}`);
  if ('warning' in template) checkLocalized(template.warning, 'warning');
  assert.ok(Array.isArray(template.tags) && template.tags.length > 0, 'missing search tags');
  assert.equal(new Set(template.tags).size, template.tags.length, 'duplicate search tag');
  for (const tag of template.tags) checkText(tag, 'tag');
  assert.ok(['zh', 'en'].includes(template.language), `unknown language: ${template.language}`);
  assert.ok(engines.has(template.engine), `unsupported native engine: ${template.engine}`);
}

function checkPreview(path, prefix) {
  checkPath(path);
  assert.ok(path.startsWith(prefix) && path.endsWith('.png'), `invalid preview path: ${path}`);
  const png = readAsset(path);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', path);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR', path);
  assert.ok(png.readUInt32BE(16) > 1 && png.readUInt32BE(20) > 1, `empty preview: ${path}`);
  assert.equal(png.toString('ascii', png.length - 8, png.length - 4), 'IEND', path);
}

function templateDirectory(template) {
  return template.directory ?? `templates/projects/${template.id}`;
}

function projectSources(template) {
  const directory = join(web, templateDirectory(template));
  assert.ok(lstatSync(directory).isDirectory(), `missing project source directory: ${template.id}`);
  assert.deepEqual([...template.files].sort(), filesUnder(directory).sort(), 'catalog file list drifted');
  const sources = new Map();
  for (const path of template.files) {
    checkPath(path);
    // The template loader copies UTF-8 text. No built artifacts, fonts or binary assets.
    assert.match(path, /\.(?:tex|bib|sty|cls|bst|csv|tsv|txt|md)$/i, `unexpected source type: ${path}`);
    const text = decoder.decode(readAsset(`${templateDirectory(template)}/${path}`));
    assert.ok(!text.includes('\0'), `binary data in text asset: ${path}`);
    sources.set(path, text);
  }
  return sources;
}

function checkProseEdits(sources, id, requireProse = true) {
  let checked = 0;
  for (const [path, source] of sources) {
    if (!path.endsWith('.tex')) continue;
    const full = parseDocument(source);
    const options = full ? undefined : {fragment: true};
    const parsed = full ?? parseDocument(source, options);
    const doc = {type: 'doc', content: parsed.blocks.flatMap(block => importBlocks(block))};
    const projection = sourceProjection(source, doc, options);
    assert.equal(projection?.text, source, id + '/' + path + ': source round trip');
    // Exercise prose separately from preserved raw blocks, including in chapter files.
    for (const [index, block] of doc.content.entries()) {
      if (block.type !== 'paragraph') continue;
      const changed = structuredClone(block);
      const span = changed.content?.find(node =>
        node.type === 'text' && node.text.trim().length >= 4 && !node.marks?.length);
      if (!span) continue;
      const marker = 'LineaeProseCheck';
      span.text = marker + span.text;
      const edited = {...doc, content: doc.content.with(index, changed)};
      const changes = richSourceChanges(projection, edited, {editProse: true});
      const where = id + '/' + path + ': paragraph ' + index;
      const result = changes?.toSorted((a, b) => b.from - a.from).reduce((text, edit) =>
        text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
      assert.ok(result?.includes(marker), where + ' did not receive the edit');
      assert.equal(result.replace(marker, ''), source, where + ' changed surrounding source');
      checked++;
    }
  }
  assert.ok(checked || !requireProse, id + ': expected at least one editable prose paragraph');
}

function checkSources(entry, engine, sources) {
  checkPath(entry);
  assert.ok(entry.endsWith('.tex') && sources.has(entry), `missing TeX entry: ${entry}`);
  const source = sources.get(entry);
  const {className, baseClassName} = analyzeCtexSource(source);
  assert.ok(className, 'entry is missing a document class');
  assert.match(source, /\\begin\{document\}/);
  assert.match(source, /\\end\{document\}/);
  const directive = /^%\s*!TEX\s+program\s*=\s*(\S+)/im.exec(source);
  if (directive) assert.equal(directive[1].toLowerCase(), engine, 'engine directive differs from catalog');

  const packages = new Set();
  if (className !== baseClassName) packages.add('ctex');
  else if (!standardClasses.has(className) && !sources.has(className + '.cls')) packages.add(className);
  for (const [path, text] of sources) {
    if (!/\.(?:tex|sty|cls)$/i.test(path)) continue;
    for (const reference of projectDependencies(text)) {
      const name = reference.replace(/^\.\//, '');
      if (!sources.has(name) && !/^example-image(?:-[a-z])?$/i.test(name)) {
        assert.fail(`${path} refers to missing project resource: ${reference}`);
      }
    }
    for (const {path: name} of packageReferences(text)) {
      if (!sources.has(name + '.sty')) packages.add(name);
    }
  }
  return packages;
}

test('all original templates have current bundled thumbnails', () => {
  const generator=fileURLToPath(new URL('../scripts/template-thumbnails.mjs',import.meta.url));
  execFileSync(process.execPath,[generator,'--originals','--check'],{stdio:'pipe'});
});

test('catalog lists every project directory once and template IDs are unique', () => {
  assert.equal(catalog.schemaVersion, 1);
  assert.ok(Array.isArray(catalog.templates) && catalog.templates.length > 0);
  for (const id of ['report-xetex', 'book-xetex']) {
    assert.ok(singleFiles.some(template => template.id === id), `missing built-in document template: ${id}`);
  }
  const ids = [...catalog.templates, ...singleFiles].map(template => template.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate template id');
  const directories = readdirSync(projects, {withFileTypes: true})
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  const original = catalog.templates.filter(template => !template.directory);
  const imported = catalog.templates.filter(template => template.directory);
  assert.deepEqual(original.map(template => template.id).sort(), directories.sort());
  const importedDirectories = readdirSync(thirdParty, {withFileTypes: true})
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(imported.map(template => template.id).sort(), importedDirectories.sort());
  for (const template of imported) {
    assert.equal(template.directory, `templates/third-party/${template.id}`);
  }
  const license = decoder.decode(readAsset('templates/projects/LICENSE'));
  assert.match(license, /written for Lineae/i, 'project sources require an originality declaration');
  assert.match(license, /CC0[ -]1\.0/i, 'missing CC0 dedication');
});

test('template filters have stable IDs and bilingual labels', () => {
  for (const labels of [TEMPLATE_CATEGORIES, TEMPLATE_SUBCATEGORIES, TEMPLATE_SCENES, TEMPLATE_PAPERS, TEMPLATE_LAYOUTS]) {
    for (const [id, pair] of Object.entries(labels)) {
      assert.match(id, /^[a-z]+(?:-[a-z]+|[0-9]+)*$/);
      assert.ok(Array.isArray(pair) && pair.length === 2, id);
      pair.forEach(label => checkText(label, id));
    }
  }
  assert.deepEqual(Object.keys(TEMPLATE_CATEGORIES), [
    'papers', 'reports', 'books', 'education', 'applications', 'business', 'technical', 'letters',
    'notes', 'writing', 'poster', 'presentation',
  ]);
  assert.deepEqual(Object.keys(TEMPLATE_SCENES), [
    'research', 'university', 'school', 'business', 'engineering', 'career', 'publishing',
    'competition', 'public', 'personal',
  ]);
});

test('reviewed templates carry their distribution warnings and page formats', () => {
  const byId = new Map([...catalog.templates, ...singleFiles].map(item => [item.id, item]));
  for (const id of ['course-exam-zh', 'linear-algebra-exercises-zh', 'reading-practice-en']) {
    const {warning} = byId.get(id);
    checkLocalized(warning, id);
    assert.match(warning.zh, /答案/);
    assert.match(warning.en, /answer/i);
  }
  assert.equal(byId.get('quiz-answer-sheet-zh').warning, undefined);
  assert.equal(byId.get('communication-signal-lab-zh').layout, 'landscape');
  assert.equal(byId.get('twocolumn-paper-en').layout, 'double');
  assert.equal(byId.get('graph-coursebook-zh').paper, 'custom');
  assert.equal(byId.get('book-xetex').paper, 'default');
});

test('library combines type, category, multilingual aliases and tags', async () => {
  const {templateFilter} = await import('../apps/web/src/ui/start-template-library.mjs');
  const all = [...singleFiles.map(item => ({...item, kind: 'file'})),
    ...catalog.templates.map(item => ({...item, kind: 'project'}))];
  const ids = (query, kind) => all.filter(templateFilter(query, kind)).map(item => item.id);
  assert.ok(ids('  abstract 占位圖  ', 'file').includes('report-xetex'));
  assert.ok(ids('數學作業 Problem SET').includes('math-homework'));
  assert.ok(ids('电子 RC', 'project').includes('circuit-lab-zh'));
  assert.ok(ids('résumé 个人', 'project').includes('resume-zh'));
  assert.ok(ids('resume 个人', 'project').includes('resume-zh'));
  assert.ok(ids('theses').includes('thesis-multifile'));
  assert.ok(ids('教学与学习').includes('math-homework'));
  assert.ok(ids('multi-file dissertation', 'project').includes('thesis-multifile'));
  assert.deepEqual(ids('电子 RC', 'file'), []);
  assert.equal(ids('  ').length, all.length);
});

for (const template of catalog.templates) {
  test(`project template: ${template.id}`, async t => {
    checkMetadata(template);
    if (template.language === 'zh') assert.match(template.name.zh, /\p{Script=Han}/u);
    assert.match(template.version, /^\d+\.\d+\.\d+$/);
    const imported = Boolean(template.directory);
    if (imported) {
      assert.ok(['LPPL-1.3', 'LPPL-1.3c', 'CC-BY-4.0'].includes(template.license), 'unsupported third-party license');
      assert.ok(template.licenseUrl?.startsWith('https://ctan.org/license/'), 'third-party template requires a license URL');
      assert.ok(template.source?.author && template.source.package && template.source.version && template.source.file &&
        template.source.url && template.source.copyright, 'third-party template requires complete source metadata');
      assert.equal(template.source.modified, false, 'third-party template source must be unmodified');
      assert.equal(template.translations, undefined, 'third-party templates are not rewritten as translations');
    } else {
      assert.equal(template.license, 'CC0-1.0', 'license differs from project sources dedication');
    }
    assert.equal(template.compatibility?.native, 'verified');
    assert.ok(['full', 'partial', 'unverified'].includes(template.compatibility?.browser));
    checkLocalized(template.compatibility.note, 'compatibility.note');
    checkPreview(template.preview, imported ? 'assets/templates/third-party/' : 'assets/templates/projects/');

    const sources = projectSources(template);
    checkProseEdits(sources, template.id, !imported);
    const packages = checkSources(template.entry, template.engine, sources);
    if (imported) {
      const notice = sources.get('NOTICE.txt');
      assert.ok(notice && notice.includes(template.license) && notice.includes(template.source.url),
        'third-party template requires a NOTICE.txt with its licence and source URL');
    } else {
      const entryComments = sources.get(template.entry).split(/\r?\n/).filter(line => /^\s*%/.test(line)).join('\n');
      assert.match(entryComments, /Lineae/i, 'entry requires a Lineae source credit');
      assert.ok(entryComments.includes(template.license), 'entry requires its declared license');
    }
    assert.deepEqual([...template.dependencies].sort(), [...packages].sort(), 'package/class metadata drifted');
    await testNative(t, template.engine, template.entry, sources);
  });
}

for (const template of singleFiles) {
  test(`single-file template: ${template.id}`, async t => {
    checkMetadata(template);
    checkLocalized(template.editingNote, 'editingNote');
    checkPreview(template.cover, 'assets/templates/');
    assert.equal(basename(template.filename), template.filename, 'single-file template needs a plain filename');
    t.mock.method(globalThis, 'fetch', async path => {
      assert.ok(typeof path === 'string' && path.startsWith('templates/'), `non-local single-file source: ${path}`);
      return new Response(readAsset(path));
    });
    const sources = new Map([[template.filename, await template.loadSource()]]);
    checkSources(template.filename, template.engine, sources);
    await testNative(t, template.engine, template.filename, sources);
  });
}

test('both editions load their own preview and self-contained sources', async t => {
  const {loadProjectTemplate} = await import('../apps/web/src/project/project-templates.mjs');
  const {templateEdition,templateLanguages} = await import('../apps/web/src/ui/template-editions.mjs');
  t.mock.method(globalThis, 'fetch', async path => new Response(readAsset(path)));
  for (const template of [...catalog.templates,...singleFiles]) {
    const imported = Boolean(template.directory);
    const expectedLanguages = imported ? [template.language] : ['en','zh'];
    assert.deepEqual(templateLanguages(template).sort(), expectedLanguages.sort(), template.id);
    const [language] = imported ? [template.language] : template.translations;
    const edition = templateEdition(template,language);
    checkPreview(edition.cover, imported ? 'assets/templates/third-party/' : 'assets/templates/editions/');
    let sources;
    if (template.entry) {
      const project = await loadProjectTemplate(template.id,language);
      assert.equal(project.language,language);
      assert.equal(project.preview,edition.cover);
      assert.deepEqual(project.files.map(file=>file.path),template.files);
      sources = new Map(project.files.map(file=>[file.path,file.text]));
      assert.deepEqual(filesUnder(join(web,edition.directory)).sort(),[...template.files].sort());
    } else {
      sources = new Map([[template.filename,await template.loadSource(language)]]);
    }
    const entry = template.entry ?? template.filename;
    const text = sources.get(entry);
    if (!imported) assert.notEqual(text, template.entry ? projectSources(template).get(entry) : await template.loadSource());
    checkSources(entry,template.engine,sources);
    checkProseEdits(sources,template.id+'/'+language,!imported);
    if (compile) await t.test(template.id+'/'+language, async subtest => testNative(subtest,template.engine,entry,sources));
  }
});

async function testNative(t, engine, entry, sources) {
  await t.test(`compile with ${engine}`, {skip: !compile && 'set LINEAE_TEMPLATE_COMPILE=1 for reviewed sources'}, () => {
    // Reviewed, bundled sources only. A temp directory and disabled shell escape are not a sandbox.
    const work = mkdtempSync(join(tmpdir(), 'lineae-template-'));
    try {
      for (const [path, text] of sources) {
        const target = join(work, path);
        mkdirSync(dirname(target), {recursive: true});
        writeFileSync(target, text);
      }
      const run = (command, args) => {
        try {
          execFileSync(command, args, {cwd: work, stdio: 'pipe', timeout: 120_000, encoding: 'utf8'});
        } catch (error) {
          if (error.code === 'ENOENT') throw new Error(`Required native tool missing from PATH: ${command}`);
          throw new Error(`${command} failed: ${error.message}\n${(error.stdout ?? '').slice(-3000)}`);
        }
      };
      const latex = () => run(engine, ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', './' + entry]);
      const job = basename(entry, '.tex');
      latex();
      const usesBibtex = filesUnder(work).filter(path => path.endsWith('.aux')).some(path =>
        /^\\bibdata\{/m.test(readFileSync(join(work, path), 'utf8')));
      if (usesBibtex) run('bibtex', ['./' + job]);

      const unresolved = /^.*(?:Citation|Reference)\b[^\n]*\bundefined\b.*$|^.*There were undefined (?:references|citations).*$/im;
      const rerun = /^LaTeX Warning: Label\(s\) may have changed.*$|^Package rerunfilecheck Warning: File .+ has changed.*$/m;
      for (let pass = 2; pass <= 5; pass++) {
        latex();
        const log = readFileSync(join(work, job + '.log'), 'utf8');
        const warning = unresolved.exec(log) ?? rerun.exec(log);
        if (warning && pass < 5) continue;
        assert.ok(!warning, `unresolved after ${pass} ${engine} passes: ${warning?.[0]}`);
        const missingGlyph = /^Missing character:.*$/m.exec(log);
        assert.ok(!missingGlyph, `final ${engine} log: ${missingGlyph?.[0]}`);
        break;
      }
      const pdf = readFileSync(join(work, job + '.pdf'));
      assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
      assert.match(pdf.subarray(-1024).toString('latin1'), /%%EOF\s*$/);
    } finally {
      rmSync(work, {recursive: true, force: true});
    }
  });
}
