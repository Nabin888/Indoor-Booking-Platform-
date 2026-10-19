const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
  fs.mkdirSync('.dist/screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
    acceptDownloads: true,
  });
  await context.addInitScript(() => {
    window.burstCount = 0;
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (
            n.nodeType === 1 &&
            (n.dataset?.testid === 'confirmation-burst' ||
              n.querySelector?.('[data-testid="confirmation-burst"]'))
          )
            window.burstCount++;
    }).observe(document, { subtree: true, childList: true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.sharedSummary = text;
        },
      },
    });
    window.open = (url) => {
      window.directionsTarget = String(url);
      return null;
    };
  });
  const page = await context.newPage();
  const errors = [],
    mutations = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method()) &&
      /\/api\/|\/payments/.test(r.url())
    )
      mutations.push(r.url());
  });
  const id = (name) => page.getByTestId(name);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const shot = (name) =>
    page.screenshot({ path: `.dist/screenshots/confirmation-${name}.png`, animations: 'disabled' });
  const open = async (scenario = 'multi') => {
    await page.goto(`http://localhost:8081/booking-preview?scenario=${scenario}`, {
      timeout: 120000,
    });
    await id('confirmation-screen').waitFor({ timeout: 120000 });
  };
  const values = async (time, duration, paid, remaining, total) => {
    for (const [name, value] of [
      ['pass-time', time],
      ['pass-duration', duration],
      ['recorded-paid', paid],
      ['recorded-remaining', remaining],
      ['recorded-total', total],
    ])
      assert.equal(await id(name).textContent(), value, name);
  };
  const layout = async (width, height, scenario) => {
    await page.setViewportSize({ width, height });
    await open(scenario);
    await id('booking-pass').waitFor();
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `No horizontal overflow ${width}`,
    );
    await button('Share booking').scrollIntoViewIfNeeded();
    const box = await button('Share booking').boundingBox();
    assert(box.height >= 44 && box.y + box.height <= height, 'Actions reachable without overlay');
    await button('Share booking').focus();
    await page.keyboard.press('Enter');
    await id('confirmation-notice').waitFor();
    assert(
      parseFloat(
        await button('Share booking').evaluate((el) => getComputedStyle(el).outlineWidth),
      ) >= 2,
      'Visible keyboard focus',
    );
    const shared = await page.evaluate(() => window.sharedSummary);
    assert(
      shared &&
        !shared.includes('DEMO-KHEL-') &&
        !shared.includes('REFERENCE-89421') &&
        !shared.includes('qrToken') &&
        !shared.includes('NPR'),
      'Public summary excludes private identifiers and payments',
    );
    await page.getByText('Your court is booked!', { exact: true }).scrollIntoViewIfNeeded();
    await shot(`${scenario}-${width}x${height}`);
  };
  try {
    await open();
    await id('confirmation-burst').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await id('confirmation-burst').evaluate((el) => getComputedStyle(el).pointerEvents),
      'none',
    );
    await id('confirmation-burst').waitFor({ state: 'hidden', timeout: 3000 });
    assert.equal(await page.evaluate(() => window.burstCount), 1, 'Initial one-shot burst');
    await values('7:00–9:00 PM', '2 hours', 'NPR 320', 'NPR 3,680', 'NPR 4,000');
    assert.equal(await id('pass-date').textContent(), 'Mon, 26 Oct');
    assert.equal(await id('advance-percent').textContent(), '8% advance');
    assert.match(await id('qr-placeholder').textContent(), /DEMO.*NO ENTRY/s);
    assert.equal(await button('Confirm & Pay NPR 320').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Add matchday gear' }).count(), 0);
    const savedBookings = await page.evaluate(() =>
      localStorage.getItem('kheldim.demo.bookings.v1'),
    );
    await page.reload();
    await id('booking-pass').waitFor();
    await button('Share booking').click();
    await id('confirmation-notice').waitFor();
    await page.waitForTimeout(1100); // A full burst duration proves it does not replay after reopening.
    assert.equal(
      await page.evaluate(() => window.burstCount),
      0,
      'Seen confirmation never replays',
    );
    await button('Get directions').click();
    assert.equal(
      await page.evaluate(() => window.directionsTarget),
      'https://www.google.com/maps/dir/?api=1&destination=27.6915%2C85.342',
    );
    const downloadEvent = page.waitForEvent('download');
    await button('Download demo pass').click();
    const download = await downloadEvent;
    assert.match(download.suggestedFilename(), /^DEMO-.*\.svg$/);
    await download.saveAs('.dist/screenshots/confirmation-demo-pass.svg');
    const svg = fs.readFileSync('.dist/screenshots/confirmation-demo-pass.svg', 'utf8');
    assert(
      svg.includes('DEMO BOOKING PASS') &&
        svg.includes('Not valid for entry') &&
        !svg.includes('<image'),
    );
    await button('View my booking').click();
    await page.waitForURL(/view=pass/);
    assert.equal(await page.getByText('Your court is booked!', { exact: true }).count(), 0);
    assert.equal(await id('booking-reference').textContent(), 'DEMO-KHEL-89421');
    await button('Back to My Bookings').click();
    await page.waitForURL(/\/bookings$/);
    for (const [w, h, scenario] of [
      [320, 568, 'multi'],
      [360, 800, 'single'],
      [390, 844, 'multi'],
      [768, 1024, 'multi'],
      [1440, 960, 'multi'],
      [320, 568, 'long'],
    ])
      await layout(w, h, scenario);
    await open('single');
    await values('7:00–8:00 PM', '1 hour', 'NPR 160', 'NPR 1,840', 'NPR 2,000');
    await open('legacy');
    await values('7:00–9:00 PM', '2 hours', 'NPR 400', 'NPR 3,600', 'NPR 4,000');
    assert.equal(await id('advance-percent').textContent(), '10% advance');
    await open('multi');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data) => {
          window.nativeShareSummary = data.text;
        },
      });
    });
    await button('Share booking').click();
    assert.match(await page.evaluate(() => window.nativeShareSummary), /7:00–9:00 PM/);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      navigator.clipboard.writeText = async () => {
        throw Error('Clipboard unavailable');
      };
    });
    await button('Share booking').click();
    await id('copy-summary').waitFor();
    assert(!(await id('copy-summary').textContent()).includes('DEMO-KHEL-89421'));
    await button('Close sharing').click();
    for (const scenario of ['pending', 'failed', 'missing', 'invalid']) {
      await open(scenario);
      await id('neutral-booking').waitFor();
      assert.equal(await id('booking-pass').count(), 0);
      assert.equal(await page.getByText('Your court is booked!', { exact: true }).count(), 0);
      assert(await button('Go to My Bookings').isEnabled());
    }
    await page.goto('http://localhost:8081/booking/nonexistent-booking');
    await id('neutral-booking').waitFor();
    assert.equal(await id('booking-pass').count(), 0);
    assert.equal(await page.getByText('Your court is booked!', { exact: true }).count(), 0);
    await button('Go to My Bookings').click();
    await page.waitForURL(/\/bookings$/);
    assert.deepEqual(mutations, []);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('kheldim.demo.bookings.v1')),
      savedBookings,
      'No booking created',
    );
    await page.setViewportSize({ width: 390, height: 1100 });
    await open();
    await id('booking-pass').waitFor();
    await shot('mobile-full');
    const reduced = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const reducedPage = await reduced.newPage();
    await reducedPage.goto('http://localhost:8081/booking-preview');
    await reducedPage.getByTestId('booking-pass').waitFor();
    await reducedPage.waitForTimeout(1100);
    assert.equal(
      await reducedPage.getByTestId('confirmation-burst').count(),
      0,
      'Reduced motion suppresses burst',
    );
    assert.equal(await reducedPage.getByText('Your court is booked!', { exact: true }).count(), 1);
    await reducedPage.screenshot({
      path: '.dist/screenshots/confirmation-reduced-motion.png',
      animations: 'disabled',
    });
    await reduced.close();
    assert.deepEqual(errors, [], 'No render errors');
    console.log(
      'PASS: recorded money, 1/2-hour details, six responsive/long-name layouts, privacy-safe sharing/copy, directions, demo download, booking navigation, neutral pending/failed/missing/invalid states, one-shot and reduced motion, no booking/payment mutation',
    );
  } catch (error) {
    await shot('failure');
    console.log('Render errors:', errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
