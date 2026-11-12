const path = require('node:path');
const assert = require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const {chromium} = require('playwright');
(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors = [], api = [];
  const base = process.env.CHECK_APP_URL || 'http://localhost:8081';
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {if(new URL(response.url()).pathname.startsWith('/api/v1')) api.push({path:new URL(response.url()).pathname,status:response.status(),origin:new URL(response.url()).origin});});
  try {
    await page.goto(base,{timeout:120000});
    await page.getByText('Quick Book',{exact:true}).waitFor({timeout:120000});
    await page.locator('[data-testid^="nearby-"]').first().waitFor({timeout:30000});
    assert.equal(await page.locator('[data-testid^="nearby-"]').count(),2);
    assert.equal(await page.locator('[data-testid^="featured-"]').count(),3);
    const photo = page.locator('[data-testid^="nearby-"] img').first();
    await photo.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const image = document.querySelector('[data-testid^="nearby-"] img');
      return image && image.complete && image.naturalWidth>0;
    });
    await page.getByTestId('home-featured').scrollIntoViewIfNeeded();
    assert.equal(await page.getByText('Cannot connect. Check your internet connection and try again.',{exact:true}).count(),0);
    await page.screenshot({path:'.dist/screenshots/running-home.png'});
    await page.goto(`${base}/venue/royal-futsal`,{timeout:120000});
    await page.getByTestId('hour-grid').waitFor({timeout:60000});
    assert.equal(await page.locator('[data-testid^="slot-"]').count(),15);
    const footer = await page.getByTestId('checkout-panel').boundingBox();
    assert(footer && footer.y>=0 && footer.y+footer.height<=845);
    assert.deepEqual(errors,[]);
    assert(api.some(row=>row.path==='/api/v1/venues'&&row.status===200));
    assert(api.some(row=>row.path.includes('/availability')&&row.status===200));
    assert(api.every(row=>row.status<400),JSON.stringify(api));
    assert(api.every(row=>row.origin===base), 'Local API requests use the current frontend origin');
    await page.screenshot({path:'.dist/screenshots/running-court.png'});
    console.log('PASS: frontend home and booking screen use the running API, 15 hourly tiles and visible checkout; no browser errors.');
    console.log(JSON.stringify(api));
  } catch(error) {
    console.log(JSON.stringify({errors,api,body:(await page.locator('body').innerText()).slice(0,4000)}));
    await page.screenshot({path:'.dist/screenshots/running-error.png'});
    throw error;
  } finally {await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
