const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.dist/playwright');
const {chromium}=require('playwright');
const sports=[['futsal','Futsal'],['badminton','Badminton'],['basketball','Basketball'],['table-tennis','Table Tennis'],['cricket','Box cricket'],['snooker','Snooker']];
(async()=>{
  fs.mkdirSync('.dist/screenshots',{recursive:true});
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const decoded=async locator=>locator.evaluate(async el=>{
    const img=el.tagName==='IMG'?el:el.querySelector('img');
    if(!img)throw Error('Sport image element missing');
    await img.decode();
    const r=el.getBoundingClientRect(), p=el.parentElement.getBoundingClientRect();
    return{width:img.naturalWidth,height:img.naturalHeight,source:img.currentSrc||img.src,fit:getComputedStyle(img).objectFit,centerX:Math.abs(r.x+r.width/2-p.x-p.width/2),centerY:Math.abs(r.y+r.height/2-p.y-p.height/2),background:getComputedStyle(el.parentElement).backgroundColor};
  });
  try{
    await page.goto('http://localhost:8081',{timeout:120000});
    const section=page.getByTestId('home-sports');
    await section.waitFor({timeout:120000});
    const metrics=[];
    for(const [id] of sports.slice(0,5)){
      const data=await decoded(section.getByTestId('sport-icon-'+id));
      assert(data.width>0 && data.height>0);
      assert(decodeURIComponent(data.source).includes('/sports/'), data.source);
      assert.equal(data.fit,'contain');assert(data.centerX<1 && data.centerY<1);
      metrics.push({id,...data});
    }
    const selectedBackground=metrics[0].background;
    assert.notEqual(selectedBackground,metrics[1].background);
    await section.screenshot({path:'.dist/screenshots/sports-icons.png'});
    await section.getByRole('button',{name:'Find Badminton courts',exact:true}).click();
    await page.getByRole('button',{name:'Browse Badminton',exact:true}).waitFor();
    assert.match(page.url(),/sportId=badminton/);
    const selectedBorder=await page.getByRole('button',{name:'Browse Badminton',exact:true}).evaluate(el=>getComputedStyle(el).borderTopColor);
    for(const [id,label] of sports){
      const category=page.getByRole('button',{name:'Browse '+label,exact:true});
      const data=await decoded(category.getByTestId('sport-icon-'+id));
      assert(data.width>0);
      await category.click();
      assert.equal(await category.evaluate(el=>getComputedStyle(el).borderTopColor),selectedBorder);
    }
    assert.equal(await page.getByTestId('sport-icon-snooker').count(),2);
    await page.screenshot({path:'.dist/screenshots/sport-categories.png'});
    await page.getByRole('tab',{name:'Home',exact:true}).click();
    const badminton=await decoded(page.getByTestId('home-sports').getByTestId('sport-icon-badminton'));
    assert.equal(badminton.background,selectedBackground,'Selected circle uses the same lime');
    await page.getByRole('button',{name:'Choose sport',exact:true}).click();
    await page.getByText('Choose your sport',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Table Tennis',exact:true}).click();
    await page.getByTestId('quick-book').getByTestId('sport-icon-table-tennis').waitFor();
    for(const [width,height] of [[360,800],[390,844]]){
      await page.setViewportSize({width,height});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
      const table=await decoded(page.getByTestId('home-sports').getByTestId('sport-icon-table-tennis'));
      assert.equal(table.background,selectedBackground);assert(table.centerX<1 && table.centerY<1);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: all six local sport PNGs decode; Home artwork is centered; lime selection, category filtering, Quick Book sport changes, and 360/390px layouts work; no browser errors.');
    console.log(JSON.stringify(metrics.map(({id,width,height,centerX,centerY,background})=>({id,width,height,centerX,centerY,background}))));
  }catch(error){await page.screenshot({path:'.dist/screenshots/sport-icons-failure.png'});console.error(error);console.error('URL: '+page.url());throw error;}
  finally{await browser.close();}
})().catch(()=>{process.exitCode=1});
