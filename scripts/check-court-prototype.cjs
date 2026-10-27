const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const previewUrl = process.env.BOOKING_PREVIEW_URL || 'http://localhost:8081';
(async () => {
  fs.mkdirSync('.dist/screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [],
    mutations = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method()) &&
      /localhost:3001|\/api\/v1\//.test(r.url())
    )
      mutations.push(r.url());
  });
  await page.clock.setFixedTime(new Date('2026-10-26T00:00:00Z')); // 5:45 AM Kathmandu, all morning slots still upcoming
  const id = (name) => page.getByTestId(name);
  const selected = () =>
    page
      .locator('[data-testid^="slot-"][role="button"][aria-pressed="true"]')
      .evaluateAll((items) => items.map((el) => Number(el.dataset.testid.slice(5))));
  const screenshot = (name) =>
    page.screenshot({ path: `.dist/screenshots/court-${name}.png`, animations: 'disabled' });
  const open = async () => {
    await page.goto(`${previewUrl}/venue/royal-futsal`, { timeout: 120000 });
    await page.getByText('Royal Futsal Arena', { exact: true }).waitFor({ timeout: 120000 });
  };
  const totals = async (court, gear, total, advance, remaining) => {
    for (const [testID, value] of [
      ['court-subtotal', court],
      ['gear-subtotal', gear],
      ['booking-total', total],
      ['pay-now', advance],
      ['pay-at-venue', remaining],
    ])
      assert.equal(await id(testID).textContent(), value, testID);
    assert.equal(
      await id('prototype-checkout').getAttribute('aria-label'),
      `Confirm & Pay ${advance}`,
    );
  };
  const visibleFooter = async () => {
    for (const name of [
      'checkout-panel',
      'court-subtotal',
      'gear-subtotal',
      'booking-total',
      'pay-now',
      'pay-at-venue',
      'prototype-checkout',
    ]) {
      const box = await id(name).boundingBox();
      assert(
        box && box.y >= 0 && box.y + box.height <= page.viewportSize().height + 1,
        `${name} fully visible without scrolling`,
      );
    }
    const scroll = await id('court-controls').boundingBox();
    const footer = await id('checkout-panel').boundingBox();
    if (page.viewportSize().width < 1024)
      assert(scroll.y + scroll.height <= footer.y + 1, 'Scrolling content ends above footer');
    else assert(footer.x >= scroll.x + scroll.width, 'Desktop payment stays beside content');
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'No horizontal overflow',
    );
    return footer;
  };
  try {
    for (const [width, height] of [
      [320, 568],
      [360, 800],
      [390, 844],
      [768, 1024],
      [1440, 960],
    ]) {
      await page.setViewportSize({ width, height });
      await open();
      await visibleFooter();
      assert(await id('prototype-checkout').isDisabled());
      assert.equal(await page.locator('[data-testid^="slot-"][role="button"]').count(), 15);
      const boxes = await page
        .locator('[data-testid^="slot-"][role="button"]')
        .evaluateAll((items) =>
          items.map((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, h: r.height };
          }),
        );
      assert.equal(new Set(boxes.map((b) => b.y)).size, 5, 'Five rows');
      assert.equal(new Set(boxes.map((b) => b.x)).size, 3, 'Three columns');
      assert(
        boxes.every((b) => b.h >= 44),
        'Comfortable slot touch targets',
      );
      if (width === 390) {
        const gear = await id('gear-toggle').boundingBox(),
          footer = await id('checkout-panel').boundingBox();
        assert(gear.y + gear.height <= footer.y, 'Default collapsed screen fits 390 × 844');
      }
      assert.equal(
        await page.getByRole('button', { name: 'Venue details', exact: true }).count(),
        0,
      );
      assert.equal(await id('duration-picker').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'View bill', exact: true }).count(), 0);
      await screenshot(`${width}x${height}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    const stored = await page.evaluate(() => localStorage.getItem('kheldim.demo.bookings.v1'));
    assert.match(await id('selected-date').textContent(), /^Today, Mon, 26 Oct$/);
    assert(await id('slot-12').isDisabled());
    assert(await id('slot-17').isDisabled());
    for (const h of [18, 19, 20]) await id(`slot-${h}`).click();
    assert.deepEqual(await selected(), [18, 19, 20]);
    assert.equal(await id('selected-duration').textContent(), '3 hours selected');
    assert.equal(await id('booking-summary').textContent(), 'Court 2 · 6–9 PM · 3 hours');
    await totals('NPR 6,100', 'NPR 0', 'NPR 6,100', 'NPR 488', 'NPR 5,612');
    await visibleFooter();
    await screenshot('three-hours');
    await id('slot-19').click();
    assert.deepEqual(await selected(), [18, 20]);
    assert.equal(await id('booking-summary').textContent(), 'Court 2 · 6–7 PM, 8–9 PM · 2 hours');
    await totals('NPR 4,100', 'NPR 0', 'NPR 4,100', 'NPR 328', 'NPR 3,772');
    await page.getByRole('button', { name: 'Clear selected hours', exact: true }).click();
    await id('slot-6').click();
    await id('slot-8').click();
    assert.deepEqual(await selected(), [6, 8]);
    assert.equal(await id('booking-summary').textContent(), 'Court 2 · 6–7 AM, 8–9 AM · 2 hours');
    await id('slot-11').click();
    assert.deepEqual(await selected(), [6, 8, 11]);
    const before = await visibleFooter();
    await id('gear-toggle').click();
    await page.getByRole('button', { name: 'Add Boots', exact: true }).click({ clickCount: 2 });
    await page.getByRole('button', { name: 'Add Socks', exact: true }).click();
    await totals('NPR 3,900', 'NPR 480', 'NPR 4,380', 'NPR 350.40', 'NPR 4,029.60');
    const after = await visibleFooter();
    assert.equal(before.y, after.y, 'Expanding gear does not move footer');
    await id('quantity-socks').scrollIntoViewIfNeeded();
    await visibleFooter();
    const socks = await id('quantity-socks').boundingBox();
    assert(socks.y + socks.height <= after.y, 'Last gear row reachable above footer');
    await screenshot('gear-expanded');
    await page.getByRole('button', { name: 'Remove Boots', exact: true }).click();
    await totals('NPR 3,900', 'NPR 280', 'NPR 4,180', 'NPR 334.40', 'NPR 3,845.60');
    await id('court-1').click();
    assert.deepEqual(await selected(), [6, 11]);
    assert.match(
      await id('selection-notice').textContent(),
      /Removed 8–9 AM.*Other selected hours are kept/,
    );
    await id('court-2').click();
    await id('slot-8').click();
    await id('date-picker').click();
    await page.getByText('Tue, 27 Oct', { exact: true }).click();
    assert.deepEqual(await selected(), [6, 11]);
    assert.equal(await id('selected-date').textContent(), 'Tue, 27 Oct');
    assert.match(await id('selection-notice').textContent(), /Removed 8–9 AM/);
    await id('prototype-checkout').click();
    assert.match(await id('checkout-status').textContent(), /Checkout setup required/);
    await id('checkout-requirement-dialog').waitFor();
    await page.getByText('Sandbox checkout is not connected', { exact: true }).waitFor();
    await page
      .getByText('No payment has been started and this court is not reserved.', { exact: true })
      .waitFor();
    for (const [width, height] of [
      [320, 568],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      const back = page.getByRole('button', { name: 'Back to booking', exact: true });
      await back.scrollIntoViewIfNeeded();
      const box = await back.boundingBox();
      assert(
        box && box.height >= 44 && box.y >= 0 && box.y + box.height <= height,
        'Checkout dialog action stays reachable',
      );
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'No dialog overflow',
      );
    }
    await screenshot('checkout-setup-dialog');
    await page.getByRole('button', { name: 'Back to booking', exact: true }).click();
    await id('checkout-requirement-dialog').waitFor({ state: 'hidden' });
    assert.match(page.url(), /\/venue\/royal-futsal/);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('kheldim.demo.bookings.v1')),
      stored,
    );
    assert.deepEqual(mutations, [], 'No booking/auth/payment mutations');
    await page
      .getByRole('button', { name: 'Dismiss choices', exact: true })
      .waitFor({ state: 'hidden' });
    await id('court-1').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="court-1"]').getAttribute('aria-pressed') === 'true',
      undefined,
      { timeout: 5000 },
    );
    assert.equal(await id('court-1').getAttribute('aria-pressed'), 'true');
    assert(
      parseFloat(await id('court-1').evaluate((el) => getComputedStyle(el).outlineWidth)) >= 2,
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await open();
    await page.addStyleTag({
      content:
        '[data-testid="court-booking-screen"] [dir="auto"] { font-size: 18px !important; line-height: 25px !important; }',
    });
    await visibleFooter();
    await id('gear-toggle').click();
    await page.getByRole('button', { name: 'Add Socks', exact: true }).click();
    await visibleFooter();
    await screenshot('larger-text');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${previewUrl}/venue/royal-futsal`);
    await page.clock.setFixedTime(new Date('2026-10-26T00:45:00Z')); // 6:30 AM
    await page.reload();
    await page.getByText('Royal Futsal Arena', { exact: true }).waitFor();
    assert(await id('slot-6').isDisabled());
    assert.match(await id('slot-6').textContent(), /Elapsed/);
    assert(await id('slot-7').isEnabled());
    await visibleFooter();
    assert.deepEqual(errors, []);
    console.log(
      'PASS: always-visible payment, 5 layouts, 15 slots/3 columns, independent toggles/grouping, mixed rates/gear/8%, court/date/elapsed revalidation, larger text, keyboard focus, local-only checkout',
    );
  } catch (error) {
    await screenshot('failure');
    console.log('Render errors:', errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
