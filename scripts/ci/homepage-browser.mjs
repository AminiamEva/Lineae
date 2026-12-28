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
  assert.deepEqual(
    await page.locator('.site-nav > a').evaluateAll(links => links.map(link => link.getAttribute('href'))),
    ['#philosophy', '#features', '#previews', '#tech', '#start', '/docs/', '/donate/'],
    'the header lists the sections, then docs and donate, and nothing else'
  );
  const navColors = await page.locator('.site-nav a.nav-link').evaluateAll(links => links.map(link => getComputedStyle(link).color));
  assert.equal(new Set(navColors.slice(0, 5)).size, 1, 'section links share one colour');
  assert.equal(navColors[5], navColors[6], 'docs and donate share the primary ink colour');
  assert.notEqual(navColors[0], navColors[5], 'section links are lighter than the page links');
  assert.equal(await page.locator('.hero-cta a[href="/donate/"]').textContent(), '寄付');
  assert.equal(await page.locator('.foot-links a[href="/donate/"]').textContent(), '寄付');
  await page.locator('#themeToggle').click();
  await page.locator('[data-appearance=dark]').click();
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

  await page.setViewportSize({ width: 1440, height: 900 });
  const intro = await page.locator('.hero-intro').boundingBox();
  const demo = await page.locator('.hero-carousel').boundingBox();
  assert.ok(intro.x + intro.width < demo.x && demo.width <= 1440 * .55);
  assert.ok(Math.abs(intro.y + intro.height / 2 - demo.y - demo.height / 2) < 1);
  const prev = page.locator('.carousel-arrow.prev');
  const next = page.locator('.carousel-arrow.next');
  assert.ok(await prev.isDisabled());
  const count = await page.locator('.carousel-slide').count();
  const waitForSlide = index => page.waitForFunction(target => {
    const track = document.querySelector('.carousel-track');
    const top = track.getBoundingClientRect().top + track.clientTop;
    return Math.abs(track.children[target].getBoundingClientRect().top - top) < 1;
  }, index);
  for (let i = 1; i < count; i++) {
    await next.click();
    await waitForSlide(i);
  }
  await page.waitForSelector('.carousel-arrow.next:disabled');
  for (let i = count - 2; i >= 0; i--) {
    await prev.click();
    await waitForSlide(i);
  }
  await page.waitForSelector('.carousel-arrow.prev:disabled');
  await page.waitForSelector('.carousel-arrow.next:enabled');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();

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
  await page.clock.resume();
  await verifyDocumentationPreferences(page);
}

async function verifyDocumentationPreferences(page) {
  const docs = await page.context().newPage();
  const errors = [];
  docs.on('pageerror', error => errors.push(error.message));
  try {
    assert.equal((await docs.goto(new URL('/docs/', page.url()).href)).status(), 200);
    assert.equal(await docs.locator('html').getAttribute('lang'), 'ja');
    assert.equal(await docs.locator('html').getAttribute('data-theme'), 'dark');
    const note = docs.locator('.note').first();
    const palette = new URL('/homepage/src/homepage.css', docs.url()).pathname;
    const href = await docs.locator(`link[rel=stylesheet][href^="${palette}"]`).getAttribute('href');
    assert.ok((await docs.request.get(new URL(href, docs.url()).href)).ok(), 'documentation loads the shared palette');
    const noteColors = () => note.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.borderLeftColor];
    });
    assert.deepEqual(await noteColors(), ['oklch(0.3 0.01 120)', 'rgb(213, 218, 200)']);
    assert.equal(await docs.locator('#siteNav a').textContent(), '寄付');
    assert.equal(await docs.locator('main').getAttribute('lang'), 'en');
    assert.equal(await docs.locator('.foot-inner').evaluate(el => getComputedStyle(el).display), 'grid');
    assert.match(await docs.locator('.guide-language-note').textContent(), /英語/);
    const screenshots = docs.locator("img[data-screenshot-en]");
    const verifyScreenshots = async english => {
      const images = await screenshots.evaluateAll(nodes => nodes.map(image => ({
        url: image.src, english: image.src.endsWith("-en.png"),
      })));
      assert.ok(images.length > 0);
      for (const { url, english: isEnglish } of images) {
        assert.equal(isEnglish, english, url);
        assert.ok((await docs.request.get(url)).ok(), url);
      }
    };
    await verifyScreenshots(true);
    const japaneseSearch = docs.locator('#quick-search');
    assert.equal(await japaneseSearch.locator('h2').textContent(), 'クイック検索');
    await japaneseSearch.getByRole('searchbox').fill('figure');
    await japaneseSearch.getByText('視覚的に編集可能', {exact:true}).first().waitFor();
    await japaneseSearch.getByText(/float パッケージでソース位置に固定/).first().waitFor();


    await docs.locator('#langToggle').click();
    assert.equal(await docs.locator('#languagePicker [data-language]:visible').count(), 5);
    await docs.locator('[data-language=en]').click();
    assert.equal(await docs.locator('h1').textContent(), 'Documentation');
    assert.equal(await docs.locator('#quick-start h2').textContent(), 'Quick start');
    await verifyScreenshots(true);
    await docs.locator('#langToggle').click();
    await docs.locator('[data-language=zh]').click();
    await verifyScreenshots(false);
    await docs.locator('#langToggle').click();
    await docs.locator('[data-language=en]').click();

    const quick = docs.locator('#quick-search');
    await quick.getByRole('searchbox').fill('\\begin{figure}[H]');
    const figure = quick.locator('.command-results > li').first();
    await figure.getByText('Visually editable', {exact:true}).waitFor();
    await figure.getByText('[H]', {exact:true}).waitFor();
    assert.match(await figure.textContent(), /float package/);
    assert.ok(await quick.getByText('Related', {exact:true}).count());
    const listLink = quick.getByRole('link', {name:'Full list of supported commands'});
    const catalogue = await docs.context().newPage();
    try {
      const href = await listLink.getAttribute('href');
      assert.equal(new URL(href, docs.url()).pathname, '/docs/supported-commands/');
      assert.ok((await catalogue.goto(new URL(href, docs.url()).href)).ok());
      assert.deepEqual(await catalogue.locator('#siteNav a').allTextContents(), await docs.locator('#siteNav a').allTextContents());
      assert.equal(await catalogue.locator('.site-head a[href*="supported-commands"]').count(),0);

      await catalogue.getByRole('combobox', {name:'Support status'}).selectOption('render');
      await catalogue.getByRole('searchbox').fill('\\tableofcontents');
      await catalogue.locator('.command-results').getByText('Render only', {exact:true}).first().waitFor();
      await catalogue.getByRole('searchbox').fill('\\Verb!a+b!');
      assert.equal(await catalogue.locator('.command-results .command-title code').first().textContent(), '\\Verb');
      await catalogue.getByRole('combobox').selectOption('module');
      await catalogue.getByRole('searchbox').fill('\\lstinline!a+b!');
      assert.equal(await catalogue.locator('.command-results .command-title code').first().textContent(), '\\lstinline');
      await catalogue.getByRole('searchbox').fill('supported-cmd-missing');
      await catalogue.getByText(/No related commands found/).waitFor();

      await catalogue.getByRole('combobox').selectOption('packageIndex');
      await catalogue.getByRole('searchbox').fill('\\RequirePackage{xstring, import}');
      const packages = catalogue.locator('.command-results .command-title code');
      await packages.nth(1).waitFor();
      assert.deepEqual(await packages.allTextContents(), ['\\usepackage{xstring}', '\\usepackage{import}']);
      await catalogue.getByRole('combobox').selectOption('fields');
      await catalogue.getByRole('searchbox').fill('\\StrLeft{Alpha}{2}');
      const call = catalogue.locator('.command-results > li').first();
      assert.deepEqual(await call.locator('details[open] dt').allTextContents(), ['{…}', '{…}', '[…]']);
      await catalogue.getByRole('combobox').selectOption('compile');
      await catalogue.getByRole('searchbox').fill('\\usepackage[backend=biber]{biblatex}');
      const bibliography = catalogue.locator('.command-results > li').first();
      await bibliography.getByText('[backend=biber]', {exact:true}).waitFor();
      assert.match(await bibliography.textContent(), /Tested engine · XeLaTeX/);
      assert.match(await bibliography.textContent(), /External tools · Biber/);
      assert.doesNotMatch(await bibliography.textContent(), /Required engine/);
      await catalogue.getByRole('combobox').selectOption('');
      await catalogue.getByRole('combobox').selectOption('packageIndex');
      await catalogue.getByRole('searchbox').fill('\\usepackage{siunitx}');
      await catalogue.locator('.command-results > li').first().getByText('Package · incomplete', {exact:true}).waitFor();
      await catalogue.getByRole('combobox').selectOption('');
      await catalogue.getByRole('searchbox').fill('\\sisetup');
      await catalogue.locator('.command-results > li').first().getByText('round-precision=2', {exact:true}).waitFor();
      await catalogue.getByRole('searchbox').fill('\\usepackage[xetex]{hyperref}');
      const hyperref = catalogue.locator('.command-results > li').first();
      await hyperref.getByText('[xetex]', {exact:true}).waitFor();
      assert.match(await hyperref.textContent(), /Required engine · XeLaTeX/);

      for(const [language, title, status] of [
        ['fr', 'Commandes prises en charge', 'Éditable visuellement'],
        ['de', 'Unterstützte Befehle', 'Visuell bearbeitbar'],
      ]) {
        await catalogue.locator('#langToggle').click();
        await catalogue.locator('[data-language='+language+']').click();
        assert.equal(await catalogue.locator('h1').textContent(),title);
        await catalogue.getByRole('combobox').selectOption('');
        await catalogue.getByRole('searchbox').fill('figure');
        await catalogue.locator('.command-results .command-badge').getByText(status, {exact:true}).first().waitFor();
      }
      await catalogue.locator('#langToggle').click();
      await catalogue.locator('[data-language=en]').click();

    } finally {
      await catalogue.close();
    }

    assert.equal(await docs.locator('.side a[href="#header-footer"]').textContent(), '08Header & Footer');
    assert.equal(await docs.locator('.guide-language-note').isHidden(), true);

    await docs.locator('#themeToggle').click();
    await docs.locator('[data-appearance=light]').click();
    await page.waitForFunction(() => document.documentElement.lang === 'en' && document.documentElement.dataset.theme === 'light');
    assert.deepEqual(await noteColors(), ['oklch(0.92 0.01 120)', 'rgb(98, 102, 85)']);
    await docs.locator('#langToggle').click();
    await docs.locator('[data-language=zh]').click();
    assert.equal(await docs.locator('h1').textContent(), '文档');
    assert.equal(await docs.locator('#quick-start h2').textContent(), '快速开始');

    await docs.setViewportSize({ width: 1280, height: 720 });
    await docs.locator('#header-footer').evaluate(section => section.scrollIntoView());
    await docs.waitForFunction(() => document.querySelector('.side a[href="#header-footer"]')?.getAttribute('aria-current') === 'true');
    const headerFooterNav = await docs.evaluate(() => {
      const side = document.querySelector('.side');
      const link = document.querySelector('.side a[href="#header-footer"]');
      const sideBox = side.getBoundingClientRect();
      const linkBox = link.getBoundingClientRect();
      return {
        current: link.getAttribute('aria-current'),
        visible: linkBox.top >= sideBox.top - 1 && linkBox.bottom <= sideBox.bottom + 1,
        sideScroll: side.scrollTop,
      };
    });
    assert.equal(headerFooterNav.current, 'true');
    assert.equal(headerFooterNav.visible, true, 'the active docs nav item stays in view');
    assert.ok(headerFooterNav.sideScroll > 0, 'the docs sidebar scrolls with the page');
    await docs.evaluate(() => window.scrollTo(0, 0));
    await docs.waitForFunction(() => document.querySelector('.side a[href="#quick-start"]')?.getAttribute('aria-current') === 'true');
    await docs.setViewportSize({ width: 320, height: 800 });

    await docs.locator('#menuToggle').click();
    await docs.locator('#siteNav a[href="/donate/"]').click();
    await docs.waitForURL('**/donate/');
    assert.equal(await docs.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await docs.locator('html').getAttribute('data-theme'), 'light');

    await docs.evaluate(() => {
      localStorage.removeItem('lineae-promo-appearance');
      localStorage.setItem('lineae-docs-appearance', 'dark');
    });
    await docs.reload();
    assert.equal(await docs.locator('html').getAttribute('data-theme'), 'dark');
    assert.equal(await docs.evaluate(() => localStorage.getItem('lineae-promo-appearance')), 'dark');
    assert.deepEqual(errors, []);
  } finally {
    await docs.close();
  }
}

await runPromoSuite('homepage', { locale: 'fr-FR', colorScheme: 'dark', viewport: { width: 320, height: 800 } }, verifyHomepage);
