// A tiny in-memory fixture exercises the archive without measured files.
const {chromium} = require('playwright');
const assert = require('assert/strict');
const base = process.env.REPORT_URL || 'http://127.0.0.1:8000/';
const source = 'data/test-report.json';
const diagnostic = 'data/diagnostic.json';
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
    {title:'CU', description:'Execution', source,ids:['second'],diagnostics:[{source:diagnostic,ids:['study']}]}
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
      const categories = {
        ...group, xLabel:'Row stride (B)', xValues:[0,1,2,3,4,5], xLabels:[256,384,448,512,576,1024],
        xMin:0, xMax:5, showErrors:false,
        pairedY:true,
        panels:[
          {title:'Read',points:[0,1,2,3,4,5].map(i=>[i,i,2*i,null])},
          {title:'Write',points:[0,1,2,3,4,5].map(i=>[i,-i,20*i,null])},
        ],
      };
      const study = {...make('study','Counter study'), groups:[
        {...categories,slug:'2-dwords'}, {...categories,slug:'4-dwords',title:'Second width'},
      ]};
      await p.route('**/'+diagnostic,route=>route.fulfill({json:{
        ...report,description:'Measured separately',benchmarks:[study],
      }}));
      await p.route('**/'+extra,route=>route.fulfill({json:{...report,benchmarks:report.benchmarks.slice(0,1),
        links:[{label:'Download',href:'data/result.csv'},{label:'External',href:'https://example.org/'}]}}));
      await p.goto(base);
      await p.locator('.catalog').waitFor();
      assert.equal(await p.locator('canvas').count(),0);
      assert.equal(await p.locator('.collection').count(),2);
      assert.equal(await p.locator('.entry[href]').count(),3);
      assert.match(await p.locator('.result-count').innerText(),/^2 of 2 benchmarks · 1 of 1 unscored diagnostics/);
      const diagnostics = p.locator('.entry[href*="diagnostic"]');
      assert.match(await diagnostics.innerText(),/Diagnostic · no score/);
      assert.doesNotMatch(await diagnostics.innerText(),/%/);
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
      await p.goto(base);
      await p.getByRole('searchbox').fill('counter study');
      assert.match(await p.locator('.result-count').innerText(),/^0 of 2 benchmarks · 1 of 1 unscored diagnostics/);
      await diagnostics.click();
      await p.locator('#study').waitFor();
      assert.equal(await p.locator('.section-note').innerText(),'Measured separately');
      assert.equal(await p.locator('.panel small').first().innerText(),'');
      const checkPair = async () => {
        const canvas=p.locator('.panel canvas');
        await p.waitForSelector('.panel:nth-child(2) canvas[data-y-domain]');
        const domain=await canvas.first().getAttribute('data-y-domain');
        assert.equal(await canvas.last().getAttribute('data-y-domain'),domain);
        return domain;
      };
      const full=await checkPair();
      assert.ok(Number(full.split(',')[0])<0);
      assert.ok(Number(full.split(',')[1])>=100);
      const model=p.locator('.options button').nth(1);
      await model.click();
      assert.notEqual(await checkPair(),full);
      await model.click();
      const axis = p.locator('.stride-tools small');
      assert.match(await axis.innerText(), /256, 384, 448, 512, 576, 1024/);
      await p.getByRole('button',{name:'Zoom in on this row'}).click();
      assert.match(await axis.innerText(), /384, 448, 512, 576/);
      const zoom=await checkPair();
      assert.notEqual(zoom,full);
      await p.locator('.expand-chart').first().click();
      assert.equal(await p.locator('dialog canvas').getAttribute('data-y-domain'),zoom);
      assert.match(await p.locator('dialog .stride-tools small').innerText(),/384, 448, 512, 576/);
      await p.getByRole('button',{name:'Close'}).click();
      await p.getByRole('button',{name:'Next group'}).click();
      assert.equal(new URL(p.url()).searchParams.get('group'),'4-dwords');
      await p.reload();
      assert.equal(await p.locator('h3').innerText(),'Second width');
      assert.equal(await p.locator('.tabs [aria-current="page"]').innerText(),'CU');
      await p.locator('.selector select').selectOption('?report='+source+'#second');
      await p.locator('#second').waitFor();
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
