import assert from 'node:assert/strict';
import { runPromoSuite } from './promo-browser.mjs';

async function verifyHomepage(page) {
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

  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
  await page.reload();
  const source = page.locator('#heroSrc');
  const sourceViewport = page.locator('.typeset-strip .src');
  assert.equal(await sourceViewport.evaluate(el => getComputedStyle(el).overflowX), 'hidden');
  for (let elapsed = 0; elapsed < 10_000; elapsed += 100) {
    if ((await source.textContent()).endsWith('\\]')) break;
    await page.clock.runFor(100);
  }
  const completeSource = await source.textContent();
  assert.ok(completeSource.endsWith('\\]'), 'the first round finishes');
  const scroll = await sourceViewport.evaluate(el => ({
    left: el.scrollLeft,
    end: el.scrollWidth - el.clientWidth,
  }));
  assert.ok(scroll.end > 0, 'the source overflows at mobile width');
  assert.equal(scroll.left, scroll.end, 'the source follows the latest characters');
  await page.clock.runFor(2800);
  assert.equal(await source.textContent(), completeSource, 'the completed source stays visible during the pause');
  await page.clock.runFor(200);
  const restartedSource = await source.textContent();
  assert.ok(restartedSource && restartedSource !== completeSource && completeSource.startsWith(restartedSource),
    'typing restarts from the beginning after three seconds');
  assert.equal(await sourceViewport.evaluate(el => el.scrollLeft), 0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.clock.runFor(5000);
  assert.equal(await source.textContent(), completeSource, 'reduced motion shows the full source without typing');
  assert.ok(await sourceViewport.evaluate(el => el.scrollWidth === el.clientWidth),
    'the full static source wraps within mobile width');
}

await runPromoSuite('homepage', { locale: 'fr-FR', colorScheme: 'dark', viewport: { width: 320, height: 800 } }, verifyHomepage);
