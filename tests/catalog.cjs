// A tiny in-memory fixture exercises the archive without measured files.
const {chromium} = require('playwright');
const assert = require('assert/strict');
const base = process.env.REPORT_URL || 'http://127.0.0.1:8000/';
const source = 'data/test-report.json';
const extra = 'data/supplement.json';
const fixture = require('../site/examples/report.json');
const group = {
  title:'Single launch', xLabel:'Workgroups', yLabel:'Time (ns)', xMin:1, xMax:4,
  xValues:[1,2,4], errorMetric:'symmetric-time',
  panels:[{title:'One wave',points:[[1,100,50,null],[2,100,null,200],[4,0,100,100]]}]
};
const make = (id,title)=>({id,title,description:'Test data',groups:[group,{...group,title:'Repeat'}]});
const report = {...fixture,synthetic:false,benchmarks:[make('first','Empty kernel'),make('second','Load')]};
const manifest = {
  title:'Test archive', snapshot:'Test date', description:'Example only',
  sections:[
    {title:'Pre-CU', description:'Full kernel time', source,ids:['first']},
    {title:'CU', description:'Execution', source,ids:['second']}
  ],
  supplements:[{title:'Pre-CU',source:extra}]
};
(async()=>{
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
  try {
    for (const width of [320,390,1440]) {
      const p = await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.route('**/data/catalog.json',route=>route.fulfill({json:manifest}));
      await p.route('**/'+source,route=>route.fulfill({json:report}));
      await p.route('**/'+extra,route=>route.fulfill({json:{...report,benchmarks:report.benchmarks.slice(0,1),
        links:[{label:'Download',href:'data/result.csv'},{label:'External',href:'https://example.org/'}]}}));
      await p.goto(base);
      await p.locator('.catalog').waitFor();
      assert.equal(await p.locator('canvas').count(),0);
      assert.equal(await p.locator('.collection').count(),2);
      assert.equal(await p.locator('.entry[href]').count(),2);
      const entry = p.locator('.entry[href]').first();
      assert.match(await entry.innerText(),/50\.0%/);
      assert.match(await entry.innerText(),/2\/4/);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      await p.getByRole('searchbox').fill('empty');
      assert.equal(await p.locator('.collection:visible').count(),1);
      await entry.click();
      await p.locator('#first').waitFor();
      assert.equal(await p.locator('canvas').count(),1);
      assert.match(await p.locator('.panel small').innerText(),/Mean symmetric error 100.0%/);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      const toggle = p.locator('.options button').nth(2);
      await toggle.click();
      await p.getByRole('button',{name:'Next group'}).click();
      assert.equal(await p.locator('h3').innerText(),'Repeat');
      assert.equal(await toggle.getAttribute('aria-pressed'),'false');
      await p.locator('.groups select').selectOption('-1');
      assert.equal(await p.locator('canvas').count(),2);
      await p.locator('.tabs a').last().click();
      await p.locator('#second').waitFor();
      assert.equal(await p.locator('#first').count(),0);
      await p.goBack();
      await p.locator('#first').waitFor();
      await p.goto(base+'?report='+extra);
      await p.locator('summary').click();
      assert.equal(await p.locator('.report-links a').count(),1);
      assert.equal(await p.locator('.report-links a').getAttribute('href'),base+'data/result.csv');
      await p.goto(base+'#second');
      await p.locator('#second').waitFor();
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(width,'catalog search, coverage, chart errors, group selection, navigation and links OK');
    }
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
