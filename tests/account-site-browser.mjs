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
  await page.route('**/projects', async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.continue();
    assert.equal(req.headers().authorization, 'Bearer ' + token);
    assert.deepEqual(req.postDataJSON(), {op:'list'});
    return route.fulfill({json:{projects:[
      {id:'a',main:'Notes.tex',role:'owner',members:[]},
      {id:'b',main:'Lab report.tex',role:'owner',members:[{name:'partner'}]},
      {id:'c',main:'Article.tex',role:'viewer',members:[]},
    ]}});
  });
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
  await page.locator('#login form button').click();
  await page.getByText('Incorrect username or password.').waitFor();
  assert.equal(page.url(), baseURL + '/login');
  await page.locator('[name=password]').fill('example');
  await page.locator('#login form button').click();
  await page.waitForURL(baseURL + '/projects');
  assert.equal(await page.locator('#username').textContent(), 'reader');
  assert.ok(await page.evaluate(key => !JSON.stringify([history.state, localStorage, sessionStorage]).includes(key), token));
  const names = () => page.locator('tbody tr td:nth-child(2)').allTextContents();
  await page.getByText('Notes.tex', {exact:true}).waitFor();
  assert.equal(await page.locator('.site-head').count(), 1);
  await page.click('[data-filter=own]');
  assert.deepEqual(await names(), ['Notes.tex','Lab report.tex']);
  await page.click('[data-filter=shared]');
  assert.deepEqual(await names(), ['Lab report.tex','Article.tex']);
  await page.fill('.search input', 'arti');
  assert.deepEqual(await names(), ['Article.tex']);
  await page.click('.star');
  await page.click('[data-filter=starred]');
  assert.deepEqual(await names(), ['Article.tex']);
  await page.check('#select-all');
  await page.click('#assign');
  await page.fill('#tag-dialog input','Paper');
  await page.click('#tag-dialog [value=save]');
  await page.click('#tag-list button');
  await page.check('tbody input');
  await page.click('#move');
  await page.click('[data-filter=trash]');
  assert.equal((await names()).length, 1);
  await page.check('#select-all');
  await page.click('#move');
  assert.deepEqual(await names(), []);
  await page.click('#more');
  assert.ok(await page.getByText('Subscription').isDisabled());
  await page.click('#settings');
  await page.waitForURL(baseURL + '/me');
  assert.equal(await page.textContent('#account-name'), 'reader');
  await page.click('#back');
  await page.waitForURL(baseURL + '/projects');
  await page.setViewportSize({width:375,height:740});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.locator('.filters nav').evaluate(nav => nav.scrollWidth <= nav.clientWidth));
  await page.click('#more');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#profile-menu').isHidden());
  await page.click('#more');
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
