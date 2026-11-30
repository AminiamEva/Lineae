import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox } from 'playwright';

const site = await mkdtemp(join(tmpdir(), 'lineae-homepage-'));
let server;
let browser;
try {
  execFileSync('bash', ['scripts/ci/stage-homepage.sh', site], {
    env: { ...process.env, GITHUB_SHA: process.env.GITHUB_SHA ?? 'local' },
    stdio: 'inherit',
  });
  await mkdir(join(site, 'assets/brand'), { recursive: true });
  await copyFile('apps/web/assets/brand/lineae-logo.png', join(site, 'assets/brand/lineae-logo.png'));
  server = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', site]);
  const [startup] = await once(server.stdout, 'data');
  const port = startup.toString().match(/port (\d+)/)?.[1];
  assert.ok(port, startup.toString());
  const url = `http://127.0.0.1:${port}/homepage/`;
  const engine = { chromium, firefox }[process.env.HOMEPAGE_BROWSER ?? 'chromium'];
  browser = await engine.launch();
  const page = await browser.newPage({ locale: 'fr-FR', colorScheme: 'dark', viewport: { width: 320, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  assert.equal((await page.goto(url)).status(), 200);
  assert.equal(await page.locator('html').getAttribute('lang'), 'fr');
  assert.equal(await page.locator('meta[name=color-scheme]').getAttribute('content'), 'dark');
  assert.equal(await page.locator('meta[name=darkreader-lock]').count(), 1);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.locator('#langToggle').click();
  await page.locator('[data-language=ja]').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja');
  await page.locator('#themeToggle').click();
  await page.locator('[data-appearance=dark]').click();
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

  const requiredResources = await page.evaluate(() => [
    ...new Set([
      ...Array.from(document.images, img => img.src),
      ...Array.from(document.querySelectorAll('script[src], link[rel=icon], link[rel=stylesheet]'),
        el => el.src || el.href),
    ].filter(resource => new URL(resource).origin === location.origin)),
  ]);
  for (const resource of requiredResources) assert.ok((await page.request.get(resource)).ok(), resource);
  const registrations = page.locator('.site-registration a');
  assert.deepEqual((await registrations.allTextContents()).map(text => text.trim()),
    ['苏ICP备2026089130号-1', '沪公网安备31010902101712号']);
  assert.deepEqual(errors, []);
  console.log('Staged homepage, assets, registration, language and system appearance passed.');
} finally {
  await browser?.close();
  if (server && server.exitCode === null) server.kill();
  await rm(site, { recursive: true, force: true });
}
