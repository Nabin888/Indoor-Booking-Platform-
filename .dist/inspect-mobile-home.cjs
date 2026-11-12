const fs=require('node:fs'),path=require('node:path');
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.dist/playwright');
const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://localhost:8081',{timeout:120000});
  await page.getByTestId('home-nearby').waitFor({timeout:60000});
  await page.getByTestId('home-featured').waitFor({timeout:60000});
  await page.locator('img').evaluateAll(images=>Promise.all(images.map(image=>image.decode().catch(()=>{}))));
  console.log(JSON.stringify({errors,layout:await page.getByTestId('playspot-home').evaluate(el=>({scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,scrollTop:el.scrollTop})),sections:await Promise.all(['playspot-header','home-search','quick-book','home-sports','home-nearby','home-featured','playspot-navigation'].map(async id=>({id,box:await page.getByTestId(id).boundingBox()}))),photos:await page.locator('[data-testid^="nearby-"] img').evaluateAll(images=>images.map(image=>({loaded:image.complete&&image.naturalWidth>0,url:image.currentSrc}))),quickText:await page.getByTestId('quick-book').innerText()}));
  await page.screenshot({path:'.dist/screenshots/home-mobile-larger-390.png'});
  await page.getByTestId('home-featured').scrollIntoViewIfNeeded();
  await page.screenshot({path:'.dist/screenshots/home-mobile-featured-390.png'});
  await page.setViewportSize({width:320,height:656});
  await page.getByTestId('playspot-home').evaluate(el=>el.scrollTo(0,0));
  await page.screenshot({path:'.dist/screenshots/home-mobile-larger-320.png'});
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1});
