import assert from 'node:assert/strict';
import { runPromoSuite } from './promo-browser.mjs';

async function verifyDonate(page) {
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await page.title(), '支持 Lineae · 捐献');
  assert.equal(await page.locator('.donate-hero h1').innerText(), '向Lineae捐款');
  assert.equal(await page.locator('.site-nav a.nav-link').count(), 1, 'the donate header links only to the documentation');
  assert.equal(await page.locator('.site-nav a.nav-link').getAttribute('href'), '/docs/');
  assert.equal(await page.locator('.site-nav a.nav-link').innerText(), '文档');
  assert.equal(await page.locator('.site-nav a:not(.nav-link)').count(), 0, 'the donate header has no other links');
  assert.equal(await page.locator('.site-head .brand').getAttribute('href'), '/homepage/', 'the donate logo links to the homepage');
  assert.equal(await page.locator('.site-nav a[href="#philosophy"], .site-nav a[href="#features"]').count(), 0);
  const cards = await page.locator('.tier').evaluateAll(nodes => nodes.map(node => {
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
  assert.equal(await page.locator('.donate-notice').innerText(), 'Lineae目前仅支持通过爱发电进行捐款。');
  assert.equal(await page.locator('.donate-intro p').count(), 2);
  assert.ok((await page.locator('.donate-intro').innerText()).includes('您的捐款是我们持续打磨Lineae的动力！'));
  assert.ok(await page.locator('.foot-links a[href="/donate/"]').count() >= 1, 'footer has the donate link');

  await page.locator('#langToggle').click();
  await page.locator('[data-language=en]').click();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.title(), 'Donate to Lineae!');
  assert.equal(await page.locator('.donate-hero h1').innerText(), 'Donate to Lineae!');
  assert.equal(await page.locator('.site-nav a.nav-link').innerText(), 'Docs');
  assert.match(await page.locator('.donate-notice').innerText(), /Afdian/);
  assert.equal(await page.locator('.foot-links a[href="/donate/"]').innerText(), 'Donate');
}

await runPromoSuite('donate', { locale: 'zh-CN', colorScheme: 'light', viewport: { width: 1280, height: 900 } }, verifyDonate);
