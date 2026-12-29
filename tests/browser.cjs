const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert/strict');
const base=process.env.REPORT_URL||'http://127.0.0.1:8000/';
const fixture=JSON.parse(fs.readFileSync(require('path').join(__dirname,'../site/examples/report.json')));
(async()=>{
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
try{
for(const width of [390,1440]){
const p=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'}),errors=[];
p.on('pageerror',e=>errors.push(e.message));
await p.goto(base + '?report=examples/report.json',{waitUntil:'networkidle'});
await p.waitForFunction(()=>document.querySelectorAll('canvas').length===496);
assert.equal(await p.locator('.report-section').count(),12);
assert.equal(await p.locator('.benchmark-button').count(),12);
const stats=await p.locator('.benchmark-errors').allInnerTexts();
assert(stats.every(t=>t.includes('20.0%')&&t.includes('5.0%')));
assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);

await p.locator('.options button').nth(2).click();assert.equal(await p.locator('.options button').nth(2).getAttribute('aria-pressed'),'false');
await p.locator('.benchmark-button').nth(1).click();await p.waitForTimeout(80);
assert.equal(await p.evaluate(()=>location.hash),'#store');
await p.evaluate(()=>window.scrollBy(0,180));
const sticky = await p.evaluate(()=>{
  const rect = selector => document.querySelector(selector).getBoundingClientRect();
  return {barTop:rect('.options').top,barBottom:rect('.options').bottom,
          titleTop:rect('#store h2').top,titleBottom:rect('#store h2').bottom,
          subtitleTop:rect('#store h3').top};
});
assert(Math.abs(sticky.barTop)<1);
assert(sticky.titleTop>=sticky.barBottom-1);
assert(sticky.subtitleTop>=sticky.titleBottom-1);
const toggle=p.locator('.options button').nth(2);
await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'true');
await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'false');
await p.locator('#store .expand-chart').first().click();assert.equal(await p.locator('dialog[open]').count(),1);assert(!(await p.locator('dialog[open] .expanded-legend').innerText()).includes('Candidate'));
await p.locator('dialog[open] header button').click();
assert.deepEqual(errors,[]);console.log(width,'12 benchmarks, 496 plots, known synthetic errors, navigation and toggles OK');
await p.close()
}
for(const width of [390,1440]){
const p=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
const r=structuredClone(fixture);
r.benchmarks=r.benchmarks.slice(0,3);
for(const b of r.benchmarks)b.groups=b.groups.slice(0,3);
const earlier=r.benchmarks[0], target=r.benchmarks[1];
const panel=p.locator('[id="'+target.id+'"] .panel').nth(3);
await p.addInitScript(()=>{
  const schedule=window.setTimeout;
  window.setTimeout=(fn,delay,...args)=>{
    if(delay===30000){window.refreshReport=fn;return;}
    return schedule(fn,delay,...args);
  };
});
await p.route('**/scroll-fixture.json',route=>route.fulfill({json:r}));
await p.goto(base + '?report=scroll-fixture.json#'+earlier.id);
await panel.waitFor();
const before=await panel.evaluate(card=>{
  window.originalCard=card;
  window.scrollTo({top:window.scrollY+card.getBoundingClientRect().top-150,behavior:'instant'});
  return card.getBoundingClientRect().top;
});
r.progress={completed:42};
target.groups[1].panels[0].points[0][2]=141;
await p.evaluate(()=>window.refreshReport());
assert.equal(await panel.evaluate(card=>card===window.originalCard),true,'Progress updates must not rebuild the chart');
assert(Math.abs(before-(await panel.boundingBox()).y)<2,'A data refresh must keep the visible chart in place');
const updated='Updated report layout';
r.title=updated;
earlier.groups.push({...earlier.groups[0],title:'Additional earlier charts'});
await p.evaluate(()=>window.refreshReport());
await p.waitForFunction(title=>document.title===title,updated);
assert(Math.abs(before-(await panel.boundingBox()).y)<2,'A layout refresh must keep the visible chart in place');
assert.equal(await p.evaluate(()=>window.originalCard.isConnected),false);
assert.equal(await p.evaluate(()=>location.hash),'#'+earlier.id);
await p.close();
console.log(width,'report refresh preserves the visible chart after earlier charts are inserted');
}
const p=await browser.newPage();
await p.goto(base + '?report=missing.json');
await p.locator('#load-status').filter({hasText:'HTTP 404'}).waitFor();
assert.equal(await p.locator('.report-section').count(),0);assert((await p.locator('#load-status').innerText()).includes('HTTP 404'));console.log('Missing report has no benchmark catalog');
const r=structuredClone(fixture);r.title='A different report';r.benchmarks=[{id:'entirely-new',title:'Arbitrary benchmark name',description:'Defined only in JSON',groups:[{title:'Dynamic group',xLabel:'X',yLabel:'Y',xMin:0,xMax:3,panels:[{title:'Dynamic panel',points:[[0,0,50,10],[1,100,120,105],[2,200,240,210],[3,100,null,null]]}]}]}];
await p.route('**/custom.json',route=>route.fulfill({json:r}));
await p.goto(base + '?report=custom.json',{waitUntil:'networkidle'});
assert.equal(await p.title(),'A different report');assert.equal(await p.locator('.report-section').count(),1);assert.equal(await p.locator('h2').innerText(),'Arbitrary benchmark name');assert.equal(await p.locator('canvas').count(),1);
const a=await p.locator('.benchmark-errors').innerText();assert(a.includes('20.0%')&&a.includes('5.0%'));console.log('Arbitrary benchmark loaded from JSON; nulls and zero references excluded');
await p.close()
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
