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
  assert.equal(await page.locator('.site-nav a[href="/donate/"]').textContent(), '寄付');
  assert.equal(await page.locator('.hero-cta a[href="/donate/"]').textContent(), '寄付');
  assert.equal(await page.locator('.foot-links a[href="/donate/"]').textContent(), '寄付');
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

  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  await page.reload();
  const source = page.locator('#heroSrc');
  const sourceViewport = page.locator('.typeset-strip .src');
  const formula = page.locator('#heroFormula');
  const formulaViewport = page.locator('.typeset-strip .out');
  const formulaHeight = await formulaViewport.evaluate(el => el.offsetHeight);
  assert.equal(await formula.textContent(), '', 'the preview starts empty');
  const visibleFormulas = new Set();
  assert.equal(await sourceViewport.evaluate(el => getComputedStyle(el).overflowX), 'hidden');
  for (let elapsed = 0; elapsed < 10_000; elapsed += 100) {
    if ((await source.textContent()).endsWith('\\]')) break;
    await page.clock.runFor(100);
    const visibleFormula = await formula.textContent();
    assert.ok((await source.textContent()).slice(3).startsWith(visibleFormula));
    if (visibleFormula) visibleFormulas.add(visibleFormula);
  }
  const completeSource = await source.textContent();
  assert.ok(completeSource.endsWith('\\]'), 'the first round finishes');
  const completeFormula = completeSource.slice(3, -3);
  assert.ok(visibleFormulas.size > 3, 'the preview updates as the source is typed');
  assert.equal(await formula.textContent(), completeFormula);
  const scroll = await sourceViewport.evaluate(el => ({
    left: el.scrollLeft,
    end: el.scrollWidth - el.clientWidth,
  }));
  assert.ok(scroll.end > 0, 'the source overflows at mobile width');
  assert.equal(scroll.left, scroll.end, 'the source follows the latest characters');
  await page.clock.runFor(2800);
  assert.equal(await source.textContent(), completeSource, 'the completed source stays visible during the pause');
  assert.equal(await formula.textContent(), completeFormula);
  await page.clock.runFor(200);
  const partialSource = await source.textContent();
  assert.ok(partialSource && partialSource !== completeSource && completeSource.startsWith(partialSource),
    'characters are removed from the end after three seconds');
  assert.ok(await sourceViewport.evaluate(el => el.scrollLeft === el.scrollWidth - el.clientWidth),
    'the viewport follows the end while the source is erased');
  const erasedFormulas = new Set();
  for (let elapsed = 0; elapsed < 3000 && await source.textContent(); elapsed += 50) {
    await page.clock.runFor(50);
    const visibleFormula = await formula.textContent();
    assert.ok((await source.textContent()).slice(3).startsWith(visibleFormula));
    if (visibleFormula) erasedFormulas.add(visibleFormula);
  }
  assert.ok(erasedFormulas.size > 3, 'the preview removes completed stages as the source is erased');
  assert.equal(await source.textContent(), '', 'the erase animation clears the line');
  assert.equal(await formula.textContent(), '');
  assert.equal(await formulaViewport.evaluate(el => el.offsetHeight), formulaHeight,
    'the preview keeps the same height when empty');
  assert.equal(await sourceViewport.evaluate(el => el.scrollLeft), 0);
  await page.clock.runFor(900);
  assert.equal(await source.textContent(), '', 'the source stays empty during the pause');
  await page.clock.runFor(100);
  const restartedSource = await source.textContent();
  assert.ok(restartedSource && restartedSource !== completeSource && completeSource.startsWith(restartedSource),
    'typing restarts from the beginning after one second');
  assert.equal(await sourceViewport.evaluate(el => el.scrollLeft), 0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.clock.runFor(5000);
  assert.equal(await source.textContent(), completeSource, 'reduced motion shows the full source without typing');
  assert.equal(await formula.textContent(), completeFormula, 'reduced motion shows the full preview');
  assert.ok(await sourceViewport.evaluate(el => el.scrollWidth === el.clientWidth),
    'the full static source wraps within mobile width');

  const donateUrl = new URL('/donate/', url).href;
  const donate = await browser.newPage({ locale: 'zh-CN', colorScheme: 'light', viewport: { width: 1280, height: 900 } });
  donate.on('pageerror', error => errors.push(error.message));
  await donate.route('https://cdn.jsdelivr.net/**', route => route.abort());
  assert.equal((await donate.goto(donateUrl)).status(), 200);
  assert.equal(await donate.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await donate.title(), '向Lineae捐款');
  assert.equal(await donate.locator('.donate-hero h1').innerText(), '向Lineae捐款');
  assert.equal(await donate.locator('.site-nav a.nav-link').count(), 0, 'the donate header has no redundant home nav item');
  assert.equal(await donate.locator('.site-head .brand').getAttribute('href'), '/homepage/', 'the donate logo links to the homepage');
  assert.equal(await donate.locator('.site-nav a[href="#philosophy"], .site-nav a[href="#features"]').count(), 0);
  const cards = await donate.locator('.tier').evaluateAll(nodes => nodes.map(node => {
    const link = node.querySelector('[data-donate-plan]');
    return {
      plan: link?.getAttribute('data-donate-plan'),
      price: node.querySelector('.tier-price strong')?.textContent?.trim(),
      href: link?.getAttribute('href'),
      target: link?.getAttribute('target'),
      rel: link?.getAttribute('rel'),
    };
  }));
  assert.deepEqual(cards.map(card => card.plan), ['5', '15', '30', '100']);
  assert.deepEqual(cards.map(card => card.price), ['5', '15', '30', '100']);
  for (const card of cards) {
    assert.match(card.href, /^https:\/\/afdian\.com\//, 'tier links to Afdian');
    assert.equal(card.target, '_blank', 'Afdian opens in a new tab');
    assert.match(card.rel, /noopener/);
  }
  assert.equal(await donate.locator('.donate-notice').innerText(), 'Lineae目前仅支持通过爱发电进行捐款。');
  assert.equal(await donate.locator('.donate-intro p').count(), 2);
  assert.ok((await donate.locator('.donate-intro').innerText()).includes('您的捐款是我们持续打磨Lineae的动力！'));
  assert.ok(await donate.locator('.foot-links a[href="/donate/"]').count() >= 1, 'footer has the donate link');

  const donateResources = await donate.evaluate(() => [
    ...new Set([
      ...Array.from(document.images, img => img.src),
      ...Array.from(document.querySelectorAll('script[src], link[rel=icon], link[rel=stylesheet]'),
        element => element.src || element.href),
    ].filter(resource => new URL(resource).origin === location.origin)),
  ]);
  for (const resource of donateResources) assert.ok((await donate.request.get(resource)).ok(), resource);

  await donate.locator('#langToggle').click();
  await donate.locator('[data-language=en]').click();
  assert.equal(await donate.locator('html').getAttribute('lang'), 'en');
  assert.equal(await donate.title(), 'Donate to Lineae!');
  assert.equal(await donate.locator('.donate-hero h1').innerText(), 'Donate to Lineae!');
  assert.match(await donate.locator('.donate-notice').innerText(), /Afdian/);
  assert.equal(await donate.locator('.foot-links a[href="/donate/"]').innerText(), 'Donate');
  await donate.close();

  assert.deepEqual(errors, []);
  console.log('Staged homepage and donate page, assets, registration, language, appearance and hero typing passed.');
} finally {
  await browser?.close();
  if (server && server.exitCode === null) server.kill();
  await rm(site, { recursive: true, force: true });
}
