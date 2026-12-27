// Run after building the editor and staging the private pages. The login
// endpoint is intercepted in this test so no real account service is needed.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const site = resolve(process.argv[2]);
const state = await mkdtemp(join(tmpdir(), 'lineae-site-'));
const server = spawn(process.execPath, ['scripts/serve.mjs', 'apps/web', '0', '--collab-accounts'], {
  env: { ...process.env, LINEAE_COLLAB_STATE: state, LINEAE_COLLAB_SITE: site,
    LINEAE_COLLAB_ORIGIN: 'http://127.0.0.1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  const [line] = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw Error('Test server stopped'); }),
  ]);
  const baseURL = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser = await chromium.launch();
  const page = await browser.newPage({ baseURL, locale: 'en-US', viewport: {width: 1280,height: 840} });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('https://**/*', route => route.abort());
  const token = 'a'.repeat(32);
  let loggedOut = false;
  await page.route('**/api/v1/account/*', async route => {
    const req = route.request();
    assert.equal(req.method(), 'POST');
    if (req.url().endsWith('/logout')) {
      assert.equal(req.headers().authorization, 'Bearer ' + token);
      loggedOut = true;
      return route.fulfill({json: {}});
    }
    assert.ok(req.url().endsWith('/login'));
    const {username, password} = req.postDataJSON();
    if (password !== 'example') return route.fulfill({status: 401,json: {}});
    return route.fulfill({json: {user: {username},token,expiresIn: 3600}});
  });
  for (const path of ['/', '/docs/', '/docs/supported-commands/', '/donate', '/en/docs/', '/en/docs/supported-commands/']) {
    assert.ok((await page.request.get(path)).ok(), path);
  }
  for (const path of ['/en/homepage/', '/homepage/']) {
    await page.goto(path);
    assert.deepEqual(await page.locator('.hero-cta a').evaluateAll(links =>
      links.map(a => [a.textContent.trim() || a.getAttribute('aria-label'), a.getAttribute('href')])), [
      ['Demo','https://lineae.aminiam.com/'], ['Sign Up','/register'], ['Login','/login'],
      ['Donate','/donate'], ['GitHub','https://github.com/AminiamEva/Lineae'],
    ]);
  }
  await page.locator('.hero-cta [href="/register"]').click();
  assert.equal(await page.locator('input').count(), 0);
  await page.locator('[href="/login"]').click();
  await page.locator('[name=username]').fill('reader');
  await page.locator('[name=password]').fill('wrong');
  await page.locator('form button').click();
  await page.getByText('Incorrect username or password.').waitFor();
  assert.equal(page.url(), baseURL + '/login');
  await page.locator('[name=password]').fill('example');
  await page.locator('form button').click();
  await page.waitForURL(baseURL + '/projects');
  assert.equal(await page.locator('#username').textContent(), 'reader');
  assert.ok(await page.evaluate(key => !JSON.stringify([history.state, localStorage, sessionStorage]).includes(key), token));
  await page.locator('#logout').click();
  await page.waitForURL(baseURL + '/login');
  assert.ok(loggedOut);
  await page.goto('/projects');
  assert.equal(page.url(), baseURL + '/login');
  assert.deepEqual(errors, []);
  console.log('Account site navigation and login passed.');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await rm(state, {recursive:true,force:true});
}
