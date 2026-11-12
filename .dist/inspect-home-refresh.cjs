const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve('.dist/playwright');
const { chromium } = require('playwright');
(async () => {
 const browser = await chromium.launch({headless:true});
 const page = await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',e=>console.log('ERROR',e.stack));
 await page.goto('http://localhost:8081',{timeout:120000});
 await page.getByTestId('home-nearby').waitFor({timeout:90000});
 await page.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode().catch(()=>{}))));
 await page.screenshot({path:'.dist/screenshots/home-reference-refresh.png'});
 for(const id of ['quick-book','home-sports','home-nearby','home-featured','playspot-navigation']) console.log(id,await page.getByTestId(id).boundingBox());
 await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
