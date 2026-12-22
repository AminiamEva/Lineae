import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  BLOCK_3D_ENVIRONMENT_INFO, BLOCK_3D_EXECUTION_BOUNDARIES,
} from '../apps/web/latex/environment-definitions.mjs';
import {BLOCK_3D_PACKAGE_NAMES, block3DPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {BOX_ENVIRONMENTS} from '../apps/web/latex/text-environments.mjs';
import {RASTER_CLIPPING_ENVIRONMENTS, RASTER_ENVIRONMENTS} from '../apps/web/latex/tcolorbox-raster.mjs';
import {CUSTOM_ENVIRONMENT_BY_NAME} from '../apps/web/latex/custom-environments.mjs';
import {FRAMED_ENVIRONMENTS} from '../apps/web/latex/framed-box.mjs';
import {MDFRAMED_ENVIRONMENTS} from '../apps/web/latex/mdframed-box.mjs';

const audit = name => readFileSync(
  new URL(`../docs/xelatex-documentclass-audit/${name}`, import.meta.url), 'utf8');
const block3D = (() => {
  const text = audit('02-work-breakdown.md');
  const start = text.indexOf('### 块 3D：');
  const end = text.indexOf('### 块 3E：', start);
  assert.ok(start >= 0 && end > start);
  return text.slice(start, end);
})();
const normalize = value => {
  const text = String(value ?? '').trim();
  return text === '—' || text === '-' || text === '' ? null : text.replace(/^`|`$/g, '');
};
const packageRows = (() => {
  const start = block3D.indexOf('#### 宏包（18 项）');
  const end = block3D.indexOf('#### 环境（53 项）');
  return [...block3D.slice(start, end).matchAll(
    /^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(([, id, name, options]) => ({id, name, options: normalize(options)}));
})();
const environmentRows = [...block3D.slice(block3D.indexOf('#### 环境（53 项）'))
  .matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
  .map(([, id, name]) => ({id, name}));
const plan3dIds = [...new Set([...audit('03-block-3d.md').matchAll(/^\| (P\d+|E\d+) \|/gm)]
  .map(match => match[1]))];

test('the audit table and the implementation name exactly 18 packages and 53 environments', () => {
  assert.equal(packageRows.length, 18);
  assert.equal(environmentRows.length, 53);
  const ids = [...packageRows.map(row => row.id), ...environmentRows.map(row => row.id)];
  assert.equal(new Set(ids).size, 71, 'no ID is duplicated across the two tables');
  assert.deepEqual(new Set(plan3dIds), new Set(ids), '03-block-3d names exactly the same IDs');
  assert.deepEqual(packageRows.map(row => row.id), [
    'P052', 'P093', 'P154', 'P243', 'P255', 'P256', 'P290', 'P313', 'P535',
    'P645', 'P926', 'P927', 'P1032', 'P1033', 'P1034', 'P1035', 'P1036', 'P1067',
  ]);
  assert.equal(new Set(packageRows.map(row => row.name)).size, 9,
    'nine distinct package names cover the eighteen declarations');
  for (const row of packageRows) assert.ok(BLOCK_3D_PACKAGE_NAMES.has(row.name), row.name);
  assert.deepEqual(environmentRows.map(row => row.name).sort(),
    [...BLOCK_3D_ENVIRONMENT_INFO.keys()].sort());
  for (const name of ['textbox*', 'shaded*', 'boxtheorem L', 'boxtheorem M',
    'boxtheorem S', 'tcbposter@coverage']) {
    assert.ok(BLOCK_3D_ENVIRONMENT_INFO.has(name), name);
  }
});

test('the step 1 option bytes survive for all 18 declarations', () => {
  for (const row of packageRows) {
    const declaration = '\\usepackage' + (row.options == null ? '' : '[' + row.options + ']') +
      '{' + row.name + '}';
    const configuration = block3DPackageConfiguration('\\documentclass{article}\n' + declaration + '\n');
    const view = configuration.byName[row.name];
    assert.ok(view, row.name);
    assert.equal(view.optionsRaw, row.options, row.id);
    assert.equal(configuration.declarations[0].optionsRaw, row.options, row.id);
    assert.equal(configuration.declarations[0].from != null, true, row.id);
  }
});

test('supported, raster and Raw boundaries are explicit and disjoint', () => {
  const supported = new Set(['shaded', 'shaded*', 'leftbar', 'mdframed', 'tcolorbox']);
  assert.deepEqual(new Set(BOX_ENVIRONMENTS.keys()), supported);
  assert.deepEqual(new Set(FRAMED_ENVIRONMENTS), new Set(['shaded', 'shaded*', 'leftbar']));
  assert.deepEqual(new Set(MDFRAMED_ENVIRONMENTS), new Set(['mdframed']));
  assert.deepEqual(new Set(RASTER_ENVIRONMENTS), new Set(['tcbraster']));
  assert.deepEqual(new Set(RASTER_CLIPPING_ENVIRONMENTS), new Set([
    'tcbclipinterior', 'tcbclipframe', 'tcbinvclipframe', 'tcbcliptitle',
  ]));
  for (const name of RASTER_CLIPPING_ENVIRONMENTS) {
    const info = BLOCK_3D_ENVIRONMENT_INFO.get(name);
    assert.equal(info.tikzScope, true, name);
    assert.equal(info.support, 'raw', name);
  }
  for (const name of BLOCK_3D_EXECUTION_BOUNDARIES.keys()) {
    assert.equal(BOX_ENVIRONMENTS.has(name), false, name);
    assert.equal(BLOCK_3D_ENVIRONMENT_INFO.get(name).capture === 'literal' ||
      name === 'fitting' || name === 'boxarraystore' || name === 'tcbposter@coverage', true, name);
  }
  for (const id of ['E315', 'E453', 'E519', 'E586', 'E716', 'E742', 'E744', 'E746',
    'E752', 'E781']) {
    assert.ok([...CUSTOM_ENVIRONMENT_BY_NAME.values()].some(entry => entry.id === id), id);
  }
  const allRaw = [...BLOCK_3D_ENVIRONMENT_INFO.keys()].filter(name => !supported.has(name));
  assert.equal(allRaw.length, 48, '53 total minus five directly structured names');
});
