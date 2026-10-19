const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('Failed to load resource'))
      errors.push(e.text());
  });
  const screenshot = (name) =>
    page.screenshot({ path: `.dist/screenshots/${name}.png`, animations: 'disabled' });
  try {
    const manifest = JSON.parse(
      fs.readFileSync('apps/mobile/assets/playspot/manifest.json', 'utf8'),
    );
    for (const asset of manifest.assets) {
      assert(
        fs.statSync(`apps/mobile/assets/playspot/${asset.file}`).size > 0,
        `Figma asset ${asset.name} exists locally`,
      );
    }
    for (const [width, height] of [
      [319, 656],
      [390, 802],
      [390, 844],
      [360, 800],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('http://localhost:8081', { timeout: 120000 });
      await page.getByTestId('featured-the-court-hub').waitFor({ timeout: 120000 });
      await page
        .locator('img')
        .evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode().catch(() => {}))));
      assert(
        await page
          .locator('img')
          .evaluateAll((imgs) => imgs.every((img) => img.complete && img.naturalWidth > 0)),
        'All visible Figma photos and SVGs decode',
      );
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        'No horizontal page overflow',
      );
      await screenshot(`playspot-home-${width}x${height}`);
      const positions = await Promise.all(
        [
          'playspot-header',
          'home-search',
          'quick-book',
          'home-sports',
          'home-nearby',
          'home-featured',
          'playspot-navigation',
        ].map(async (id) => ({ id, box: await page.getByTestId(id).boundingBox() })),
      );
      console.log(width, JSON.stringify(positions));
      if (width === 319) {
        const featured = positions.find((p) => p.id === 'home-featured').box;
        const nav = positions.at(-1).box;
        assert(
          featured.y + featured.height <= nav.y + 1,
          'All reference sections fit above the navigation',
        );
      }
    }
    for (const [tab, ready, file] of [
      ['My Bookings', 'My bookings', 'my-bookings'],
      ['Book Now', 'All Sports Categories', 'book-now'],
      ['Chat', 'Your team conversations', 'chat-inbox'],
      ['Stores', 'Turf Gear Catalog', 'stores'],
      ['Home', 'Quick Book', 'home'],
    ]) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await page.getByText(ready, { exact: true }).waitFor();
      await screenshot(`playspot-${file}`);
      assert.equal(
        await page.getByRole('tab').count(),
        5,
        'The five primary destinations remain accessible',
      );
    }
    await page.getByRole('button', { name: 'Find Table Tennis courts', exact: true }).click();
    await page.getByRole('button', { name: 'Browse Table Tennis', exact: true }).waitFor();
    assert.match(page.url(), /sportId=table-tennis/, 'Sport shortcut opens its filtered screen');
    await page.getByRole('tab', { name: 'Home', exact: true }).click();
    await page.getByRole('button', { name: 'Choose venue', exact: true }).click();
    await page.getByText('Choose your venue', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close choices', exact: true }).click();
    assert.deepEqual(errors, [], 'No render or navigation errors');
    console.log(
      'PASS: reference layout, four viewports, all five tabs, sport filtering, Quick Book choices',
    );
  } catch (error) {
    await screenshot('playspot-failure');
    console.log('URL', page.url(), 'Errors', errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
