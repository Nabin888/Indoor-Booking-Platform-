const fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
const fixtures = require('../packages/domain/dist/fixtures.js');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-10-26T00:00:00Z'));
  const venue = {
    ...fixtures.venues.find((v) => v.id === 'royal-futsal'),
    equipment: [
      { id: 'boots', name: 'Boots', price: 10000, stock: 10, sizes: [], detail: 'Per booking' },
    ],
  };
  const bookingId = '59c02b8e-dfa5-4682-8e0c-d638a89d13d5';
  let recorded = null;
  let verifyComplete = false;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace('/api/v1', '');
    let data = [];
    if (p === '/config')
      data = {
        advanceBps: 800,
        commissionBps: 800,
        developmentPayments: false,
        paymentEnvironment: 'uat',
        nativeVerificationReady: false,
      };
    else if (p === '/sports') data = fixtures.sports;
    else if (p === '/venues') data = [venue];
    else if (p === '/venues/royal-futsal') data = venue;
    else if (p === '/auth/login/start') data = { expiresIn: 300, resendAfter: 60 };
    else if (p === '/auth/login/verify')
      data = {
        accessToken: 'test-only',
        refreshToken: 'test-only',
        user: {
          id: 'test-player',
          name: 'Test Player',
          phone: '+9779800000000',
          role: 'PLAYER',
          points: 0,
        },
      };
    else if (p === '/bookings' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      assert(input.slotIds?.length >= 1, 'All selected slot IDs are sent');
      const timeSlots = input.slotIds.map((id) => {
        const hour = Number(id.slice(-12));
        const startsAt = new Date(
          `2026-10-26T${String(hour).padStart(2, '0')}:00:00+05:45`,
        ).toISOString();
        return {
          startsAt,
          endsAt: new Date(Date.parse(startsAt) + 3600000).toISOString(),
          price: 130000,
        };
      });
      recorded = {
        id: bookingId,
        venueId: venue.id,
        venueName: venue.name,
        courtName: venue.courts[0].name,
        startsAt: timeSlots[0].startsAt,
        endsAt: timeSlots.at(-1).endsAt,
        timeSlots,
        total: timeSlots.length * 130000 + 10000,
        equipmentTotal: 10000,
        status: 'PAYMENT_PENDING',
        expiresAt: '2026-10-26T00:10:00Z',
        code: 'UI-TEST-ONLY',
        source: 'APP',
      };
      recorded.advance = Math.round(recorded.total * 0.08);
      recorded.remaining = recorded.total - recorded.advance;
      data = recorded;
    } else if (p === `/bookings/${bookingId}`) data = recorded;
    else if (p === `/payments/${bookingId}/intent`)
      data = { bookingId, checkoutUrl: 'https://checkout.test/' };
    else if (p === `/payments/${bookingId}/verify`) {
      if (!verifyComplete)
        return route.fulfill({
          status: 409,
          json: { success: false, error: { message: 'Payment is not complete yet.' } },
        });
      recorded.status = 'CONFIRMED';
      data = recorded;
    } else if (p.endsWith('/availability'))
      data = Array.from({ length: 15 }, (_, i) => {
        const hour = i + 6;
        const startsAt = new Date(
          `2026-10-26T${String(hour).padStart(2, '0')}:00:00+05:45`,
        ).toISOString();
        return {
          id: `00000000-0000-4000-8000-${String(hour).padStart(12, '0')}`,
          courtId: url.searchParams.get('courtId'),
          startsAt,
          endsAt: new Date(Date.parse(startsAt) + 3600000).toISOString(),
          price: hour === 20 ? 210000 : hour >= 18 ? 200000 : hour === 9 ? 150000 : 120000,
          available: hour !== 12,
        };
      });
    await route.fulfill({ json: { success: true, data } });
  });
  try {
    await page.goto('http://localhost:8082/venue/royal-futsal', { timeout: 120000 });
    await page.getByTestId('hour-grid').waitFor({ timeout: 120000 });
    const footer = async () => {
      for (const n of [
        'checkout-panel',
        'court-subtotal',
        'gear-subtotal',
        'booking-total',
        'pay-now',
        'pay-at-venue',
      ]) {
        const b = await page.getByTestId(n).boundingBox();
        assert(b && b.y >= 0 && b.y + b.height <= page.viewportSize().height + 1, n + ' visible');
      }
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'no overflow',
      );
    };
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [320, 568],
      [1200, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await footer();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const h of [18, 19, 20]) await page.getByTestId('slot-' + h).click();
    assert.equal(await page.getByTestId('booking-total').textContent(), 'NPR 6,100');
    assert.equal(await page.getByTestId('pay-now').textContent(), 'NPR 488');
    assert.equal(await page.getByTestId('pay-at-venue').textContent(), 'NPR 5,612');
    await page.getByRole('button', { name: 'Add matchday gear', exact: true }).click();
    await page.getByRole('button', { name: 'Add Boots', exact: true }).click();
    await footer();
    assert.equal(await page.getByTestId('booking-total').textContent(), 'NPR 6,200');
    assert.equal(await page.getByTestId('pay-now').textContent(), 'NPR 496');
    for (const h of [18, 19, 20]) await page.getByTestId('slot-' + h).click();
    for (const h of [6, 8]) await page.getByTestId('slot-' + h).click();
    assert.match(
      await page.getByTestId('booking-summary').textContent(),
      /6\u20137 AM, 8\u20139 AM/,
    );
    assert.equal(await page.getByTestId('selected-duration').textContent(), '2 hours selected');
    assert.equal(await page.getByTestId('slot-12').getAttribute('aria-disabled'), 'true');
    await page.getByTestId('slot-8').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.getByTestId('slot-8').getAttribute('aria-pressed'), 'false');
    await footer();
    await page.screenshot({ path: '.dist/screenshots/live-booking-payment.png' });
    await page.getByRole('button', { name: 'Sign in to book', exact: true }).click();
    await page.getByLabel('Mobile number', { exact: true }).fill('9800000000');
    await page.getByLabel('Password', { exact: true }).fill('Futsal#2026');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByPlaceholder('000000').fill('123456');
    await page.getByRole('button', { name: 'Verify & log in', exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: /^Review & Pay/ }).click();
    await page.getByTestId('review-total').waitFor();
    assert.equal(
      await page.getByTestId('review-total').textContent(),
      'NPR 1,400',
      'Review uses server prices',
    );
    assert.equal(await page.getByTestId('review-advance').textContent(), 'NPR 112');
    await page.evaluate(() => {
      window.open = () => ({
        closed: true,
        location: {
          replace: (url) => {
            window.testCheckoutUrl = url;
          },
        },
        close() {},
      });
    });
    await page.getByRole('button', { name: /Pay with eSewa/ }).click();
    await page.getByText('Payment is not complete yet.', { exact: true }).waitFor();
    assert.equal(
      await page.getByText('Your court is booked!', { exact: true }).count(),
      0,
      'An unverified result never shows success',
    );
    verifyComplete = true;
    await page.getByRole('button', { name: 'Check payment status', exact: true }).click();
    await page.getByTestId('confirmation-screen').waitFor();
    assert.equal(await page.getByTestId('recorded-paid').textContent(), 'NPR 112');
    assert.deepEqual(errors, []);
    console.log(
      'API-mode UI passed: responsive totals, multiple ranges, gear, keyboard, server-priced review, unverified-result rejection, and verified confirmation.',
    );
  } catch (error) {
    await page.screenshot({ path: '.dist/screenshots/live-booking-error.png' });
    console.log((await page.locator('body').innerText()).slice(-5000));
    throw error;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
