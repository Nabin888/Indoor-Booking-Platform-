const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const basketball = PNG.sync.read(fs.readFileSync('apps/mobile/assets/sports/basketball.png'));
const bounds = { left: basketball.width, top: basketball.height, right: 0, bottom: 0 };
for (let y = 0; y < basketball.height; y++)
  for (let x = 0; x < basketball.width; x++) {
    if (basketball.data[(y * basketball.width + x) * 4 + 3] > 0) {
      bounds.left = Math.min(bounds.left, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.right = Math.max(bounds.right, x + 1);
      bounds.bottom = Math.max(bounds.bottom, y + 1);
    }
  }
const close = (actual, expected, tolerance, message) =>
  assert(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
(async () => {
  fs.mkdirSync('.dist/screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('Failed to load resource'))
      errors.push(e.text());
  });
  const screenshot = (name) =>
    page.screenshot({ path: `.dist/screenshots/${name}.png`, animations: 'disabled' });
  const cards = () => page.locator('[data-testid^="nearby-"]:not([data-testid="nearby-carousel"])');
  const ready = async () => {
    await page.getByTestId('home-nearby').waitFor({ timeout: 120000 });
    await page
      .locator('img')
      .evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode().catch(() => {}))));
    await page
      .getByTestId('playspot-home')
      .evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForFunction(
      () => document.querySelector('[data-testid="playspot-home"]').scrollTop === 0,
    );
  };
  try {
    const manifest = JSON.parse(
      fs.readFileSync('apps/mobile/assets/playspot/manifest.json', 'utf8'),
    );
    for (const asset of manifest.assets)
      assert(
        fs.statSync(`apps/mobile/assets/playspot/${asset.file}`).size > 0,
        `Official asset ${asset.name} is packaged`,
      );
    for (const [width, height] of [
      [390, 756],
      [360, 698],
      [390, 844],
      [360, 800],
      [1000, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('http://localhost:8081', { timeout: 120000 });
      await ready();
      assert(
        await page
          .locator('img')
          .evaluateAll((imgs) => imgs.every((img) => img.complete && img.naturalWidth > 0)),
        'Rendered venue photos and packaged equipment images decode',
      );
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        'No horizontal page overflow',
      );
      assert.equal(await page.getByTestId('home-featured').count(), 0, 'No Featured section');
      assert.equal(
        await page.getByText(/Featured (?:Premium Arenas|Venues)/).count(),
        0,
        'No Featured heading',
      );
      const positions = await Promise.all(
        [
          'playspot-header',
          'home-search',
          'quick-book',
          'home-sports',
          'home-nearby',
          'nearby-carousel',
          'playspot-navigation',
        ].map(async (id) => ({ id, box: await page.getByTestId(id).boundingBox() })),
      );
      const get = (id) => positions.find((p) => p.id === id).box;
      for (let i = 1; i < 5; i++)
        assert(
          positions[i].box.y >= positions[i - 1].box.y + positions[i - 1].box.height - 1,
          `${positions[i].id} follows preceding section`,
        );
      const nav = get('playspot-navigation');
      const surface = await page.getByTestId('navigation-surface').boundingBox();
      const carousel = get('nearby-carousel');
      assert(nav.y + nav.height <= height + 1, 'Navigation fits the viewport');
      const raised = await page.getByTestId('tab-icon-explore').boundingBox();
      assert(
        surface.y - raised.y >= 12 && surface.y - raised.y <= 16,
        'Center Book Now circle rises 12–16px above the visible navigation surface',
      );
      const centerTab = await page
        .getByRole('tab', { name: 'Book Now', exact: true })
        .boundingBox();
      assert(
        raised.y >= centerTab.y && raised.y + raised.height <= centerTab.y + centerTab.height,
        'The complete raised circle remains inside its interactive tab target',
      );
      assert.deepEqual(
        await page
          .getByRole('tab')
          .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('aria-label'))),
        ['Home', 'My Bookings', 'Book Now', 'Chats', 'Stores'],
        'Exact five tab labels and order',
      );
      const search = await page
        .getByRole('button', { name: 'Search venues', exact: true })
        .boundingBox();
      const filter = await page
        .getByRole('button', { name: 'Filter courts', exact: true })
        .boundingBox();
      assert(search.height >= 48 && search.height <= 54, 'Search is 48–54px high');
      close(filter.height, search.height, 1, 'Filter and search heights match');
      const placeholder = page
        .getByTestId('home-search')
        .getByText('Search location, venue or sport...', { exact: true });
      await placeholder.waitFor();
      assert(
        await placeholder.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().width <= el.clientWidth + 1;
        }),
        'The entire search placeholder fits without ellipsis',
      );
      const quick = page.getByTestId('quick-book');
      assert(
        !/Book your slot|just (?:in )?2 taps|^\s*[123]\s*$/im.test(await quick.innerText()),
        'No Quick Book tagline or numbered steps',
      );
      await quick.getByText('Arenas', { exact: true }).waitFor();
      const arenaName = quick
        .getByRole('button', { name: 'Choose venue', exact: true })
        .getByText(/Banesh(?:wor|owr) Recreation Center/, { exact: true });
      assert(
        await arenaName.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        'The selected arena name fits neatly within its two text lines',
      );
      const [sport, venue, date, time] = await Promise.all(
        ['Choose sport', 'Choose venue', 'Choose date', 'Choose time'].map((name) =>
          quick.getByRole('button', { name, exact: true }).boundingBox(),
        ),
      );
      const book = await quick.getByRole('button', { name: 'Book Now', exact: true }).boundingBox();
      close(sport.y, venue.y, 1, 'Sport and Arenas share first row');
      close(date.y, time.y, 1, 'Date and Time share second row');
      close(sport.x, date.x, 1, 'Left column aligns');
      close(venue.x, time.x, 1, 'Right column aligns');
      close(sport.width, venue.width, 1, 'Equal-width columns');
      assert(
        date.y >= sport.y + sport.height && book.y >= date.y + date.height,
        'Grid rows and CTA never overlap',
      );
      close(book.x, sport.x, 1, 'CTA starts at first column');
      close(book.x + book.width, time.x + time.width, 1, 'CTA ends at second column');
      for (const field of [sport, venue, date, time, book])
        assert(
          field.height >= 44 && field.x >= 0 && field.x + field.width <= width + 1,
          'Quick Book controls keep comfortable targets within page',
        );
      const sports = page.getByTestId('home-sports');
      assert.deepEqual(
        await sports
          .getByRole('button', { name: /^Find / })
          .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
        [
          'Find Futsal courts',
          'Find Cricsal courts',
          'Find Badminton courts',
          'Find Basketball courts',
          'Find More courts',
        ],
        'Exact sports order',
      );
      for (const id of ['futsal', 'cricket', 'badminton', 'basketball']) {
        const icon = sports.getByTestId(`sport-icon-${id}`);
        assert.equal(
          (await icon.locator('img').count()) +
            (await icon.evaluate((el) => Number(el.tagName === 'IMG'))),
          1,
          `${id} uses equipment imagery`,
        );
      }
      const centered = await sports.getByTestId('sport-icon-basketball').evaluate((el) => {
        const image = el.querySelector('img').getBoundingClientRect(),
          frame = el.getBoundingClientRect();
        return {
          image: { x: image.x, y: image.y, width: image.width, height: image.height },
          frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
        };
      });
      close(
        centered.image.x +
          ((bounds.left + bounds.right) / 2 / basketball.width) * centered.image.width,
        centered.frame.x + centered.frame.width / 2,
        0.1,
        'Basketball is centered horizontally',
      );
      close(
        centered.image.y +
          ((bounds.top + bounds.bottom) / 2 / basketball.height) * centered.image.height,
        centered.frame.y + centered.frame.height / 2,
        0.1,
        'Basketball is centered vertically',
      );
      assert((await cards().count()) >= 2, 'At least two complete cards are in the carousel');
      const boxes = await cards().evaluateAll((elements) =>
        elements.map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        }),
      );
      const first = boxes[0],
        second = boxes[1];
      assert.equal(
        await cards().first().getAttribute('data-testid'),
        'nearby-royal-futsal',
        'Royal Futsal uses the existing closest identified reference venue photograph',
      );
      assert.match(
        await cards().first().locator('img').first().getAttribute('src'),
        /717da/,
        'Royal Futsal uses its packaged official Home photograph',
      );
      for (const box of boxes)
        close(box.width, first.width, 0.5, 'Every carousel card has equal width');
      if (width < 600) {
        close(carousel.x, 0, 0.5, 'Carousel extends to left screen edge');
        close(carousel.width, width, 0.5, 'Carousel extends to right screen edge');
        close(first.x - carousel.x, 16, 0.5, 'First card has16px left inset');
        close(second.x - first.x - first.width, 10, 0.5, 'Card gap is10px');
        close(
          first.width,
          (carousel.width - 16 - 10) / 1.45,
          0.75,
          'Card width follows measured1.45-card composition',
        );
        close(
          (carousel.x + carousel.width - second.x) / second.width,
          0.45,
          0.01,
          '45% of the next card is visible',
        );
      }
      for (const card of await cards().all()) {
        const box = await card.boundingBox();
        const id = (await card.getAttribute('data-testid')).slice('nearby-'.length);
        const price = await card.getByTestId(`court-price-${id}`).boundingBox(),
          button = await card.getByTestId(`court-book-${id}`).boundingBox();
        const photo = card.locator('img').first(),
          missing = card.getByTestId(`photo-unavailable-${id}`);
        const photoBox = (await photo.count())
          ? await photo.boundingBox()
          : await missing.boundingBox();
        close(
          photoBox.height / photoBox.width,
          300 / 578,
          0.01,
          'Photo preserves reference crop proportions',
        );
        assert(price.x + price.width <= button.x + 1, 'Court price is to left of Book Now');
        close(
          price.y + price.height / 2,
          button.y + button.height / 2,
          2,
          'Price and button share bottom row',
        );
        assert(
          button.width < box.width * 0.65 && button.height >= 44,
          'Court CTA stays compact and touchable',
        );
        assert(
          button.y + button.height <= box.y + box.height &&
            price.x >= box.x &&
            button.x + button.width <= box.x + box.width + 1,
          'Card price/button row fits without clipping',
        );
        assert(
          await card.evaluate((el) =>
            [...el.querySelectorAll('*')].every(
              (child) => child.scrollWidth <= child.clientWidth + 1,
            ),
          ),
          'Card text does not overflow its own layout box',
        );
      }
      console.log(width, JSON.stringify({ positions, cardWidths: boxes.map((b) => b.width) }));
      await screenshot(`home-reference-${width}x${height}`);
      await page.getByTestId('playspot-home').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForFunction(() => {
        const home = document.querySelector('[data-testid="playspot-home"]');
        return Math.abs(home.scrollHeight - home.clientHeight - home.scrollTop) <= 1;
      });
      const firstBook = await cards()
          .first()
          .getByRole('button', { name: /^Book / })
          .boundingBox(),
        after = await page.getByTestId('playspot-navigation').boundingBox();
      assert(
        firstBook.y >= 0 && firstBook.y + firstBook.height <= after.y,
        'Scrolling reveals full first-card CTA above navigation',
      );
      close(after.y, nav.y, 0.5, 'Navigation stays fixed while Home scrolls');
      await screenshot(`home-courts-${width}x${height}`);
      await page.getByTestId('nearby-carousel').evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      await page.waitForFunction(() => {
        const carousel = document.querySelector('[data-testid="nearby-carousel"]');
        return Math.abs(carousel.scrollWidth - carousel.clientWidth - carousel.scrollLeft) <= 1;
      });
      const lastBook = await cards()
        .last()
        .getByRole('button', { name: /^Book / })
        .boundingBox();
      assert(
        lastBook.x >= carousel.x &&
          lastBook.x + lastBook.width <= carousel.x + carousel.width + 1 &&
          lastBook.y >= 0 &&
          lastBook.y + lastBook.height <= after.y,
        'Last court CTA is reachable without being covered by fixed navigation',
      );
      await page.getByTestId('nearby-carousel').evaluate((el) => {
        el.scrollLeft = 0;
      });
      await ready();
    }
    for (const [tab, text] of [
      ['My Bookings', 'My bookings'],
      ['Book Now', 'All Sports Categories'],
      ['Chats', 'Your team conversations'],
      ['Stores', 'Turf Gear Catalog'],
      ['Home', 'Quick Book'],
    ]) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await page.getByText(text, { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('tab').count(),
        5,
        'All five destinations remain available',
      );
    }
    await ready();
    for (const name of ['Search venues', 'Filter courts']) {
      await page.getByRole('button', { name, exact: true }).click();
      await page.getByText('All Sports Categories', { exact: true }).waitFor();
      await page.getByRole('tab', { name: 'Home', exact: true }).click();
      await ready();
    }
    await page.getByRole('button', { name: 'Find Cricsal courts', exact: true }).click();
    await page.getByRole('button', { name: /^Browse (?:Box )?cricket$/i }).waitFor();
    assert.match(page.url(), /sportId=cricket/, 'Cricsal retains cricket filter navigation');
    await page.getByRole('tab', { name: 'Home', exact: true }).click();
    await ready();
    for (const [name, title] of [
      ['Choose sport', 'Choose your sport'],
      ['Choose venue', 'Choose your venue'],
      ['Choose date', 'Choose a date'],
      ['Choose time', 'Choose a time'],
    ]) {
      await page.getByRole('button', { name, exact: true }).click();
      await page.getByText(title, { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Close choices', exact: true }).click();
    }
    const favorite = cards()
      .first()
      .getByRole('button', { name: /^(?:Save|Unsave) / });
    await favorite.scrollIntoViewIfNeeded();
    const original = await favorite.getAttribute('aria-label');
    await favorite.click();
    assert.notEqual(await favorite.getAttribute('aria-label'), original, 'Favorites toggle');
    await favorite.click();
    assert.equal(
      await favorite.getAttribute('aria-label'),
      original,
      'Favorites restore initial local state',
    );
    assert.deepEqual(errors, [], 'No render or navigation errors');
    console.log(
      'PASS: exact reference section order,2x2 Quick Book, equipment artwork,1.45-card composition, inline price/button, raised fixed navigation, four phone sizes and desktop, plus tabs/search/filter/pickers/favorites',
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
