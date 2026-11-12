const path = require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.dist/playwright');
const {chromium}=require('playwright');
(async()=>{
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:756}});
page.on('pageerror',e=>console.log('ERROR',e.message));
await page.goto('http://localhost:8081',{timeout:120000});
await page.getByTestId('home-nearby').waitFor({timeout:90000});
await page.getByTestId('quick-book').getByText('Loading…',{exact:true}).waitFor({state:'hidden',timeout:20000});
await page.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode().catch(()=>{}))));
await page.screenshot({path:'.dist/screenshots/home-initial-390x756.png'});
for(const id of ['playspot-header','home-search','quick-book','home-sports','home-nearby','nearby-carousel','playspot-navigation','tab-icon-explore']) console.log(id,await page.getByTestId(id).boundingBox());
await page.getByTestId('playspot-home').evaluate(el=>el.scrollTo({top:el.scrollHeight,behavior:'instant'}));
await page.screenshot({path:'.dist/screenshots/home-courts-initial-390x756.png'});
console.log('price/button',await page.getByTestId('court-price-apex-badminton').boundingBox(),await page.getByTestId('court-book-apex-badminton').boundingBox());
await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
