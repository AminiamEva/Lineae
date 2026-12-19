#!/usr/bin/env node
/**
 * Block 3A step 14 acceptance aggregator.
 *
 * Reads the freshly rerun step 1 baseline and step 2-13 reports plus the
 * focused unit-test/build/verify-xelatex logs, verifies that every audited P/E
 * ID has evidence and a capability category, computes stable hashes for all
 * recorded case evidence, and writes a machine-readable capability table.
 *
 * This script never executes or claims TeX/backend execution itself; it audits
 * the reports produced by the step harnesses in the evidence directory.
 *
 * Usage (from repository root):
 *   node tests/bib/block-3a-step14.mjs [--evidence=<dir>] [--out=<report.json>]
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const ROOT = process.cwd();
const EVIDENCE = resolve(arg('evidence') ?? join('tests', 'bib', 'block-3a', 'evidence', 'step14-20261216'));
const OUT = resolve(arg('out') ?? join(EVIDENCE, 'step14-report.json'));

const sha256 = value => createHash('sha256').update(value).digest('hex');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const readTextSafe = path => existsSync(path) ? readFileSync(path, 'utf8') : null;

const errors = [];
const fail = message => errors.push(message);

const matrix = readJson(join('tests', 'fixtures', 'xelatex-3a', 'acceptance.json'));
const packages = matrix.packages;
const environments = matrix.environments;
const allRows = [...packages, ...environments];

if (packages.length !== 111) fail(`expected 111 P IDs, got ${packages.length}`);
if (environments.length !== 12) fail(`expected 12 E IDs, got ${environments.length}`);
if (new Set(allRows.map(row => row.id)).size !== 123) fail('audited IDs are not unique');

// ---------------------------------------------------------------------------
// Collect report status objects, report hashes and hashed case evidence.
// ---------------------------------------------------------------------------

function collectStatusRecords(value, path = '', out = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStatusRecords(item, `${path}[${index}]`, out));
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  if (typeof value.status === 'string') {
    out.push({
      path,
      status: value.status,
      id: value.id ?? null,
      name: value.name ?? value.case ?? null,
      reason: value.reason ?? null,
    });
  }
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') collectStatusRecords(child, path ? `${path}.${key}` : key, out);
  }
  return out;
}

const EVIDENCE_FIELDS = [
  'steps', 'xelatexSteps', 'artifacts', 'pdf', 'aux', 'bbl', 'blg', 'bst', 'runs', 'fonts', 'text',
  'bbox', 'bboxLines', 'bboxPages', 'pages', 'source', 'modelChecks', 'browser', 'browserModel',
  'browserDisplays', 'browserRows', 'freshness', 'artifactStats', 'stable',
  'xelatexRuns', 'auxStable', 'auxBibcite', 'roundtrip', 'roundtripCompare', 'reimport', 'projection',
  'history', 'blockTypes', 'serializedBytes', 'selectors', 'owner', 'configuration',
  'default', 'use', 'numbered', 'unnumbered', 'variants', 'corpusScopes', 'biber', 'scan',
  'glossaryLines', 'glossaryLine', 'browserProvider', 'browserVersion', 'browserPostPunctuation',
  'citationRoundtrips', 'blockSpacing',
];

function hashCaseEvidence(record) {
  const fieldHashes = {};
  const payload = {};
  for (const key of EVIDENCE_FIELDS) {
    if (!(key in record)) continue;
    const value = record[key];
    payload[key] = value;
  }
  const text = JSON.stringify(payload);
  if (Object.keys(payload).length) fieldHashes.combined = sha256(text);
  for (const key of ['steps', 'artifacts', 'pdf', 'text', 'fonts', 'bbox', 'aux', 'bbl', 'blg', 'browser', 'history']) {
    if (!(key in record) || record[key] === null || record[key] === undefined) continue;
    fieldHashes[key] = sha256(JSON.stringify(record[key]));
  }
  return {
    id: record.id ?? null,
    name: record.name ?? record.case ?? record.workflow ?? null,
    workflow: record.workflow ?? null,
    options: record.options ?? null,
    status: record.status ?? null,
    fieldHashes,
  };
}

function findBaselineReport(directory) {
  if (!existsSync(directory)) return null;
  const stack = [directory];
  const found = [];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      let stats;
      try { stats = statSync(full); } catch { continue; }
      if (stats.isDirectory()) stack.push(full);
      else if (entry === 'baseline-report.json') found.push({ path: full, mtime: stats.mtimeMs });
    }
  }
  found.sort((a, b) => b.mtime - a.mtime);
  return found[0]?.path ?? null;
}

const stepReports = new Map();
const steps = [];
const caseEvidence = [];
const allLimitations = [];
const toolVersionsByStep = {};

const baselinePath = findBaselineReport(join(EVIDENCE, 'baseline-run'));
if (!baselinePath) fail('missing rerun step 1 baseline report under baseline-run/');
if (baselinePath) {
  const baseline = readJson(baselinePath);
  const statuses = collectStatusRecords(baseline);
  const failures = statuses.filter(item => item.status === 'FAIL');
  if (failures.length) fail(`baseline contains FAIL status: ${JSON.stringify(failures)}`);
  if (statuses.length < 3) fail(`baseline has too few status records: ${statuses.length}`);
  steps.push({
    step: 1,
    report: relative(ROOT, baselinePath),
    sha256: sha256(readFileSync(baselinePath)),
    statusCounts: countStatuses(statuses),
    caseEvidence: (baseline.cases ?? []).map(hashCaseEvidence),
  });
  toolVersionsByStep.baseline = baseline.tools ?? null;
}

function countStatuses(items) {
  const counts = {};
  for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;
  return counts;
}

for (let step = 2; step <= 13; step += 1) {
  const reportPath = join(EVIDENCE, `step${step}-report.json`);
  const logPath = join(EVIDENCE, `step${step}.log`);
  if (!existsSync(reportPath)) {
    fail(`missing step ${step} report: ${reportPath}`);
    continue;
  }
  const report = readJson(reportPath);
  stepReports.set(step, report);
  const statuses = collectStatusRecords(report);
  const failures = statuses.filter(item => item.status === 'FAIL');
  if (failures.length) fail(`step ${step} contains FAIL status: ${JSON.stringify(failures.map(item => ({ path: item.path, id: item.id, name: item.name })))}`);
  if (typeof report.failures === 'number' && report.failures !== 0) fail(`step ${step} reports failures=${report.failures}`);
  const unverified = statuses.filter(item => item.status === 'UNVERIFIED');
  for (const item of unverified) {
    const text = JSON.stringify(item);
    if (!/P276|P864/.test(text) && !/P276|P864/.test(item.path)) {
      fail(`step ${step} unexpected UNVERIFIED status: ${JSON.stringify(item)}`);
    }
  }
  const allowedStatuses = new Set(['PASS', 'UNVERIFIED', 'not-applicable']);
  for (const item of statuses) {
    if (!allowedStatuses.has(item.status)) fail(`step ${step} unexpected status ${item.status} at ${item.path}`);
    if (item.status === 'not-applicable' && step !== 13) fail(`step ${step} unexpected not-applicable status at ${item.path}`);
  }
  const records = [
    ...(report.cases ?? []).map(item => ({ section: 'cases', record: item })),
    ...(report.corpusExamples ?? []).map(item => ({ section: 'corpusExamples', record: item })),
    ...(report.corpusScopes ?? []).map(item => ({ section: 'corpusScopes', record: item })),
    ...(report.comparisons ?? []).map(item => ({ section: 'comparisons', record: item })),
    ...(report.p276 ? [{ section: 'p276', record: report.p276 }] : []),
  ];
  const hashed = records.map(({ section, record }) => ({ section, ...hashCaseEvidence(record) }));
  caseEvidence.push({ step, report: relative(ROOT, reportPath), cases: hashed });
  const logText = readTextSafe(logPath);
  steps.push({
    step,
    report: relative(ROOT, reportPath),
    reportSha256: sha256(readFileSync(reportPath)),
    log: logText === null ? null : relative(ROOT, logPath),
    logSha256: logText === null ? null : sha256(logText),
    statusCounts: countStatuses(statuses),
    failures: typeof report.failures === 'number' ? report.failures : null,
    caseCount: records.length,
    caseEvidence: hashed,
  });
  const reportTools = report.versions ?? report.tools ?? null;
  if (reportTools) toolVersionsByStep[`step${step}`] = reportTools;
  if (Array.isArray(report.unverified)) {
    for (const item of report.unverified) {
      allLimitations.push({ step, limitation: typeof item === 'string' ? item : item });
    }
  }
}

// Step 13 is static by design: keep its explicit non-PDF statement visible.
const step13 = stepReports.get(13);
if (step13) {
  if (step13.externalToolsExecuted !== false) fail('step 13 must declare externalToolsExecuted:false');
  if (step13.pdf?.status !== 'not-applicable') fail('step 13 must declare pdf.status:not-applicable');
}

// Expected unverified outcomes must be explicitly present.
const step4 = stepReports.get(4);
if (step4 && (step4.p276?.status !== 'UNVERIFIED' || step4.p276?.id !== 'P276')) {
  fail('step 4 must record P276 as UNVERIFIED');
}
const step9 = stepReports.get(9);
if (step9 && !(step9.cases ?? []).some(item => item.id === 'P864' && item.status === 'UNVERIFIED')) {
  fail('step 9 must record P864 as UNVERIFIED');
}

// ---------------------------------------------------------------------------
// Per-ID capability classification and evidence binding.
// ---------------------------------------------------------------------------

const extraSteps = {
  P191: [13],
  P368: [13],
  P947: [13],
  P630: [13],
  P677: [10],
  P678: [10],
  P679: [10],
  E636: [13],
  E637: [13],
};

const rawReasons = {
  P368: '字面 ... 为文档占位符，不是可执行选项集，保持源码保真 Raw。',
  P947: '字面 ... 为文档占位符，不是可执行选项集，保持源码保真 Raw。',
  P630: '版本敏感：本机 TeX Live 2025 acro 3.8（2022/04/01）对 accsupp 加载选项/属性不支持；保持 Raw，不改写为 short-acc。',
  P782: '类专用：仅在 europasscv 类内与配套 biblatex 配置验证；类外不视作可执行支持，浏览器不伪造标签。',
  E196: '文档/自定义环境（jurabib 手册示例），不是宏包公共书目 API；整块环境保真 Raw。',
  E236: '文档/自定义环境（biblatex author-year 示例），整块环境保真 Raw。',
  E399: '文档/自定义环境（LaTeX News 文档），不能自动视为 bibliography；整块环境保真 Raw。',
  E670: '文档/自定义环境（memoir 文档候选），按局部/类/未解析边界处理；整块环境保真 Raw。',
};

const unverifiedReasons = {
  P276: '本机 TeX Live 2025 缺 biblatex-apa.sty/依赖（apa.bbx 存在但样式依赖不全），未真实编译；不退回普通 author-year。',
  P864: '本机 TeX Live 2025 缺 histrings.sty/hisort.sty/hiabbrev.sty，hicite 真实 XeLaTeX 尝试失败；不替换包。',
};

const browserEvidenceByStep = {
  2: ['tests/references.test.mjs', 'tests/xelatex-references.test.mjs', 'tests/block-3a-step1.test.mjs'],
  3: ['tests/bib/tex-citations.test.mjs', 'tests/ui/citation-library.test.mjs', 'tests/references.test.mjs'],
  4: ['tests/bib/tex-citations.test.mjs', 'tests/references.test.mjs', 'step4 browserModel/scopeIsolation'],
  5: ['tests/bib/tex-citations.test.mjs', 'tests/references.test.mjs', 'step5 browser/history'],
  6: ['tests/bib/tex-citations.test.mjs', 'tests/references.test.mjs', 'step6 browser/history'],
  7: ['tests/bib/tex-citations.test.mjs', 'tests/references.test.mjs', 'step7 browser/history'],
  8: ['tests/block-3a-step1.test.mjs', 'tests/environment-definitions.test.mjs', 'step8 browser/history'],
  9: ['tests/bib/tex-citations.test.mjs', 'step9 browser/history'],
  10: ['tests/environment-definitions.test.mjs', 'tests/references.test.mjs', 'step10 browser static checks'],
  11: ['tests/block-3a-step11.test.mjs', 'step11 browser/history'],
  12: ['tests/block-3a-step12.test.mjs', 'step12 browser/history'],
  13: ['tests/block-3a-step13.test.mjs', 'step13 browser/history'],
};

function reportEntries(step) {
  const report = stepReports.get(step);
  if (!report) return [];
  const entries = [];
  for (const [section, records] of [
    ['cases', report.cases],
    ['corpusExamples', report.corpusExamples],
    ['corpusScopes', report.corpusScopes],
    ['comparisons', report.comparisons],
  ]) {
    if (Array.isArray(records)) for (const record of records) entries.push({ section, record });
  }
  if (report.p276) entries.push({ section: 'p276', record: report.p276 });
  return entries;
}

function matchRowsForId(step, row) {
  const entries = reportEntries(step);
  if (row.id === 'E107') {
    return step === 2 ? entries.filter(entry => entry.section === 'cases') : [];
  }
  if (row.id === 'E396' || row.id === 'E397') {
    return step === 8
      ? entries.filter(entry => JSON.stringify(entry.record).includes(row.name))
      : [];
  }
  const escaped = row.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escaped}([^0-9]|$)`);
  return entries.filter(entry => pattern.test(JSON.stringify(entry.record)));
}

function hasPdfEvidence(record, depth = 0) {
  if (!record || typeof record !== 'object' || depth > 5) return false;
  if (Array.isArray(record)) return record.some(item => hasPdfEvidence(item, depth + 1));
  const pdf = record.pdf;
  if (pdf && typeof pdf === 'object' && (
    pdf.text || pdf.pages || pdf.fonts || pdf.bboxPages || pdf.bboxLines || pdf.info
  )) return true;
  if (typeof record.text === 'string' && record.text.length && record.pages > 0) return true;
  if (typeof record.text === 'string' && record.text.length && record.fonts) return true;
  const skipped = new Set(['steps', 'xelatexSteps', 'artifacts', 'browser', 'browserModel', 'browserRows', 'source', 'errors']);
  for (const [key, value] of Object.entries(record)) {
    if (skipped.has(key)) continue;
    if (value && typeof value === 'object' && hasPdfEvidence(value, depth + 1)) return true;
  }
  return false;
}

const capabilities = [];
for (const row of allRows) {
  const primaryStep = row.step;
  const requiredSteps = [...new Set([primaryStep, ...(extraSteps[row.id] ?? [])])];
  const matchedByStep = {};
  let evidencePdf = false;
  for (const step of requiredSteps) {
    const entries = matchRowsForId(step, row);
    matchedByStep[step] = entries.map(entry => ({
      section: entry.section,
      id: entry.record.id ?? null,
      name: entry.record.name ?? entry.record.case ?? entry.record.workflow ?? null,
      status: entry.record.status ?? null,
    }));
    if (entries.some(entry => hasPdfEvidence(entry.record))) evidencePdf = true;
  }

  const unverified = row.disposition === 'unverified';
  const raw = row.disposition.startsWith('raw-');
  const supported = row.disposition === 'supported';

  if (supported) {
    for (const step of requiredSteps) {
      const entries = matchRowsForId(step, row);
      if (!entries.length) {
        fail(`${row.id} has no matched evidence in step ${step}`);
        continue;
      }
      const passing = entries.filter(entry => entry.record.status === 'PASS');
      if (!passing.length) fail(`${row.id} has no PASS evidence in step ${step}`);
      if (step !== 13 && !passing.some(entry => hasPdfEvidence(entry.record))) {
        fail(`${row.id} PASS evidence in step ${step} lacks PDF text/font/bbox evidence`);
      }
    }
    if (!evidencePdf) fail(`${row.id} supported ID has no PDF evidence`);
  } else if (unverified) {
    const entries = matchRowsForId(primaryStep, row);
    const unverifiedEntry = entries.find(entry => entry.record.status === 'UNVERIFIED');
    if (!unverifiedEntry) fail(`${row.id} unverified ID lacks UNVERIFIED evidence in step ${primaryStep}`);
  } else if (raw) {
    if (row.id === 'P368' || row.id === 'P947') {
      const primaryReport = stepReports.get(primaryStep);
      const boundaryKey = row.id === 'P368' ? 'p368' : 'p947';
      const boundary = primaryReport?.rawBoundaries?.[boundaryKey];
      if (!boundary || boundary.sourcePreserved !== true) {
        fail(`${row.id} primary raw boundary evidence missing`);
      }
      const step13Matches = matchRowsForId(13, row);
      if (!step13Matches.some(entry => entry.record.status === 'PASS')) {
        fail(`${row.id} step 13 PASS evidence missing`);
      }
    } else {
      for (const step of requiredSteps) {
        const entries = matchRowsForId(step, row);
        if (!entries.some(entry => entry.record.status === 'PASS')) {
          fail(`${row.id} raw disposition lacks PASS evidence in step ${step}`);
        }
      }
      if (row.id === 'P782') {
        const entries = matchRowsForId(primaryStep, row);
        if (!entries.some(entry => entry.record.status === 'PASS' && hasPdfEvidence(entry.record))) {
          fail('P782 class-scoped real PDF evidence missing');
        }
      }
    }
  } else {
    fail(`${row.id} unknown disposition ${row.disposition}`);
  }

  const labels = [];
  if (supported) {
    labels.push('静态支持并有浏览器测试', '有真实 XeLaTeX+外部工具 PDF 证据');
  } else if (unverified) {
    labels.push('未验证及原因');
  } else if (raw) {
    labels.push('有意 Raw');
    if (row.id === 'P782') {
      labels.push('静态支持并有浏览器测试', '有真实 XeLaTeX+外部工具 PDF 证据（类内边界）');
    }
  }
  capabilities.push({
    id: row.id,
    kind: row.id.startsWith('P') ? 'package' : 'environment',
    name: row.name,
    options: row.options ?? null,
    step: row.step,
    disposition: row.disposition,
    flags: row.flags ?? [],
    labels,
    browserTests: supported || row.id === 'P782'
      ? browserEvidenceByStep[primaryStep] ?? []
      : row.id === 'P276' || row.id === 'P864'
        ? ['step4/step9 provider/browser unsupported model checks']
        : primaryStep === 13
          ? ['tests/block-3a-step13.test.mjs']
          : [],
    evidencePdf: evidencePdf,
    evidenceSteps: requiredSteps,
    matchedEvidence: matchedByStep,
    reason: unverified ? unverifiedReasons[row.id] : raw ? rawReasons[row.id] : null,
    note: row.note,
  });
}

for (const id of Object.keys(unverifiedReasons)) {
  if (!capabilities.some(item => item.id === id && item.reason === unverifiedReasons[id])) {
    fail(`missing unverified reason for ${id}`);
  }
}

const categoryCounts = {};
for (const item of capabilities) {
  const key = item.disposition === 'supported'
    ? 'supported-static-browser-and-real-pdf'
    : item.disposition.startsWith('raw-')
      ? `intentional-raw:${item.disposition}`
      : `unverified:${item.disposition}`;
  categoryCounts[key] = (categoryCounts[key] ?? 0) + 1;
}

// ---------------------------------------------------------------------------
// Existing test/build/verify logs saved beside this report.
// ---------------------------------------------------------------------------

function parseNodeTestLog(text) {
  if (!text) return null;
  const pick = label => {
    const match = text.match(new RegExp(`(?:ℹ|#)\\s*${label}\\s+(\\d+)`));
    return match ? Number(match[1]) : null;
  };
  const tests = pick('tests'), pass = pick('pass'), failed = pick('fail');
  return { tests, pass, fail: failed };
}

const unitLogPath = join(EVIDENCE, 'unit-tests.log');
const unitText = readTextSafe(unitLogPath);
const unitTests = parseNodeTestLog(unitText);
if (!unitText) fail('missing unit-tests.log in step14 evidence directory');
else if (unitTests?.fail !== 0 || !(unitTests?.pass > 0)) fail(`unit test log records failures: ${JSON.stringify(unitTests)}`);

const buildLogPath = join(EVIDENCE, 'build.log');
const buildText = readTextSafe(buildLogPath);
if (!buildText) fail('missing build.log in step14 evidence directory');
else if (!/Done in\s+\d/i.test(buildText)) fail('build log does not show a successful esbuild build');
const editorBundle = join('apps', 'web', 'editor.mjs');
if (!existsSync(editorBundle)) fail('apps/web/editor.mjs missing after build');

const verifyDir = join(EVIDENCE, 'verify-xelatex');
function findFileRecursive(directory, filename) {
  if (!existsSync(directory)) return null;
  const stack = [directory];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      let stats;
      try { stats = statSync(full); } catch { continue; }
      if (stats.isDirectory()) stack.push(full);
      else if (entry === filename) return full;
    }
  }
  return null;
}
const verifyReportPath = findFileRecursive(verifyDir, 'acceptance-report.json');
const verifyLogPath = join(EVIDENCE, 'verify-xelatex.log');
const verifyLogText = readTextSafe(verifyLogPath);
if (!verifyReportPath) {
  fail('missing verify-xelatex acceptance report under verify-xelatex/');
} else {
  const verifyReport = readJson(verifyReportPath);
  if (!(verifyReport.cases ?? []).length) fail('verify-xelatex acceptance report has no cases');
  const bad = (verifyReport.cases ?? []).filter(item => item.status !== 'PASS');
  if (bad.length) fail(`verify-xelatex has non-PASS cases: ${JSON.stringify(bad)}`);
}
if (!verifyLogText) fail('missing verify-xelatex.log');

const metadataPath = join(EVIDENCE, 'verification-metadata.json');
const metadataText = readTextSafe(metadataPath);
let verificationMetadata = null;
if (!metadataText) {
  fail('missing verification-metadata.json with commands and exit codes');
} else {
  try {
    verificationMetadata = JSON.parse(metadataText);
  } catch (error) {
    fail(`verification-metadata.json is invalid JSON: ${error.message}`);
  }
  if (verificationMetadata) {
    for (const key of ['unitTests', 'build', 'verifyXelatex']) {
      const entry = verificationMetadata[key];
      if (!entry) fail(`verification-metadata.json missing ${key}`);
      else if (entry.exitCode !== 0) fail(`${key} recorded nonzero exit code ${entry.exitCode}`);
      else if (!entry.command) fail(`${key} metadata missing command`);
      else if (!entry.log || !existsSync(join(EVIDENCE, entry.log))) fail(`${key} metadata log missing: ${entry.log}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Capability table markdown (generated from the same classifications).
// ---------------------------------------------------------------------------

function markdownTable(rows, withOptions) {
  const header = withOptions
    ? '| ID | 包 | 选项（逐字） | 分类 | 证据/边界 |'
    : '| ID | 环境 | 分类 | 证据/边界 |';
  const separator = withOptions
    ? '| --- | --- | --- | --- | --- |'
    : '| --- | --- | --- | --- |';
  const lines = [header, separator];
  for (const item of rows) {
    const label = item.labels.join(' + ');
    const evidence = item.reason
      ? `${item.reason} 证据：${item.evidenceSteps.map(step => `step${step}-report.json`).join('、')}。`
      : `证据：${item.evidenceSteps.map(step => `step${step}-report.json`).join('、')}；静态/浏览器测试：${(item.browserTests ?? []).join('、') || '—'}。`;
    if (withOptions) {
      lines.push(`| ${item.id} | \`${item.name}\` | ${item.options === null ? '—' : `\`${item.options}\``} | ${label} | ${evidence} |`);
    } else {
      lines.push(`| ${item.id} | \`${item.name}\` | ${label} | ${evidence} |`);
    }
  }
  return lines.join('\n');
}

const capabilityMarkdown = [
  '# 块3A 第14步最终能力表（逐 ID）',
  '',
  '本表由 `tests/bib/block-3a-step14.mjs` 从 `tests/fixtures/xelatex-3a/acceptance.json` 与第 14 步重跑证据报告生成。',
  '',
  '分类：静态支持并有浏览器测试 / 有真实 XeLaTeX+外部工具 PDF 证据 / 有意 Raw / 未验证及原因。P782 在 europasscv 类内有真实 PDF 证据并在类外保持有意 Raw；其余 Raw/未验证 ID 逐项给出原因，不用同包其他选项的成功覆盖。',
  '',
  '证据目录：`tests/bib/block-3a/evidence/step14-20261216/`。工具版本、每步命令/退出码/日志、适用产物与稳定哈希见 `step14-report.json` 及各 `stepN-report.json`。',
  '',
  '## 宏包（111 项）',
  '',
  markdownTable(capabilities.filter(item => item.kind === 'package'), true),
  '',
  '## 环境（12 项）',
  '',
  markdownTable(capabilities.filter(item => item.kind === 'environment'), false),
  '',
].join('\n');

writeFileSync(join(EVIDENCE, 'capability-table.md'), capabilityMarkdown);

const report = {
  step: 14,
  date: new Date().toISOString().slice(0, 10),
  scope: 'full regression aggregation over freshly rerun step 1-13 evidence, unit tests, verify-xelatex acceptance and npm run build',
  evidenceDirectory: relative(ROOT, EVIDENCE),
  counts: {
    packages: packages.length,
    environments: environments.length,
    total: allRows.length,
    capabilities: capabilities.length,
    categories: categoryCounts,
  },
  externalTools: {
    executedByStepHarnesses: true,
    browserPolicy: 'browser static analysis/tests never invoke or claim XeLaTeX/BibTeX/Biber/makeindex/xindy/makeglossaries execution',
    toolVersionsByStep,
  },
  verificationRuns: {
    unitTests: unitTests ? {
      path: relative(ROOT, unitLogPath),
      sha256: sha256(unitText),
      ...unitTests,
    } : null,
    build: buildText ? {
      path: relative(ROOT, buildLogPath),
      sha256: sha256(buildText),
      editorBundle: { path: editorBundle, sha256: sha256(readFileSync(editorBundle)), bytes: statSync(editorBundle).size },
      success: /Done in\s+\d/i.test(buildText),
    } : null,
    verifyXelatex: verifyReportPath ? {
      report: relative(ROOT, verifyReportPath),
      reportSha256: sha256(readFileSync(verifyReportPath)),
      log: verifyLogText ? relative(ROOT, verifyLogPath) : null,
      logSha256: verifyLogText ? sha256(verifyLogText) : null,
    } : null,
  },
  steps,
  capabilities,
  capabilityTableMarkdown: relative(ROOT, join(EVIDENCE, 'capability-table.md')),
  verificationMetadata: metadataText ? {
    path: relative(ROOT, metadataPath),
    sha256: sha256(metadataText),
    commands: verificationMetadata,
  } : null,
  limitations: [
    '浏览器预览只做静态语义/DOM分析，不执行 XeLaTeX/BibTeX/Biber/makeindex/xindy/makeglossaries，不读取 .aux/.bbl/.bcf/.idx/.ind/.glo/.gls 等运行产物；最终视觉权威始终是 compiled XeLaTeX PDF。',
    'HTML/浏览器没有 shell-escape 或真实外部工具执行能力；外部工具只在测试临时目录实际运行，浏览器与预览不宣称执行或产物结果。',
    'P276（biblatex style=apa）与 P864（hicite journalfonts,italcase）受本机缺失依赖限制未验证，未用同包其他选项成功替代。',
    '有意 Raw 项（P368/P947/P630/E196/E236/E399/E670 及 P782 类外边界）保持源码保真，不提供猜测渲染；真实 PDF 行为属于原文档类/宏包上下文。',
    '本轮未启动 web 服务，未验证运行中服务实际提供更新后的 apps/web/editor.mjs；仅验证 npm run build 产物。',
    '仅使用 XeLaTeX 编译验证；LuaLaTeX 仅在工具版本探测中出现，未运行也未验证。',
    ...allLimitations,
  ],
  failures: errors.length,
  errors,
};

writeFileSync(OUT, JSON.stringify(report, null, 2));
for (const step of steps) {
  console.log(`${step.step === 1 ? 'baseline' : `step ${step.step}`}: ${JSON.stringify(step.statusCounts)}${step.failures ? ` failures=${step.failures}` : ''}`);
}
console.log(`Capabilities: ${capabilities.length} (${Object.entries(categoryCounts).map(([key, value]) => `${key}=${value}`).join(', ')})`);
console.log(`Report written to ${OUT}`);
console.log(`${errors.length ? 'FAIL' : 'PASS'}: step 14 acceptance (${capabilities.length} IDs, ${errors.length} errors)`);
if (errors.length) {
  for (const message of errors) console.error('ERROR:', message);
  process.exitCode = 1;
}
