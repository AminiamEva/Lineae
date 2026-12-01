const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const output = path.resolve(process.env.HYBRID_FIX_RESULTS || 'test-results/hybrid-fixes');
const checks = [
  'source-standalone-save',
  'bug-101-open',
  'bug-102-fidelity',
  'bug-103-fidelity',
  'bug-104-fidelity',
  'bug-105-close',
  'bug-105-concurrency',
  'bug-106-107-acceptance',
  'bug-106-boundary-acceptance',
  'bug-106-insert-paragraph',
  'bug-106-formula-authoring',
  'bug-106-code-exit',
  'bug-106-empty-paragraph',
  'unknown-env-history',
  'unknown-env-matrix',
  'unknown-env-original',
];
if (process.platform === 'win32') checks.push('bug-105-external-browser');

const selected = process.env.HYBRID_FIX_CASES?.split(',') ?? checks;
for (const check of selected) {
  if (!checks.includes(check)) throw new Error('Unknown regression: ' + check);
  const qaRun = path.join(output, check);
  mkdirSync(qaRun, { recursive: true });
  const env = {
    ...process.env,
    QA_RUN: qaRun,
    FIX_TRIALS: process.env.FIX_TRIALS ?? '1',
    LINEAE_BROWSER_CHECKS: check,
  };
  if (process.env.QA_SMOKE === '0') delete env.QA_SMOKE;
  else env.QA_SMOKE ??= '1';
  const command = spawnSync(process.execPath, ['tests/source-eol-browser.cjs'], {
    env,
    stdio: 'inherit',
  });
  if (command.error) throw command.error;
  if (command.status !== 0) process.exitCode = 1;
}
