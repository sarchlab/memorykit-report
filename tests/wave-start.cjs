// Generated in memory. No hardware traces or release archive required.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.REPORT_URL || 'http://127.0.0.1:8000/';
const endpoint = base+'wave-start.html';
const example = require('../site/examples/report.json');
const source = 'data/launch.json';
const report = {...example, benchmarks:[{...example.benchmarks[0],id:'empty-kernel-relaunch'}]};
const archive = {
  title:'Test', snapshot:'Fixture', description:'Test archive',
  sections:[{title:'Pre-CU',source,ids:['empty-kernel-relaunch']}],
};

function fixture(stream,wg,threads) {
  const n=threads/64*wg;
  const values=shift=>Array.from({length:n},(_,i)=>i===0?0:shift+i*10);
  // The minimum span occurs at the second smallest spread.
  const c={stream,wg,threads,n:5,p05:values(2),p10:values(4),p50:values(20),p90:values(36),
    fastestStart:values(10),fastestSpan:n*10+40,fastestSpread:n*10,
    span:[40,70,80,90,120].map(s=>s+n*10),spread:[-10,0,10,20,30].map(s=>s+n*10)};
  if (stream==='default') c.sim={v583:{start:values(12),span:n*10+30},pr542:{start:values(28)}};
  return c;
}
const data={version:1,date:'2001-01-01',device:'MI300X',cases:[
  fixture('default',8,256),fixture('default',8,64),fixture('default',4096,256),
  fixture('explicit',1,128),fixture('explicit',8,256),
]};

(async()=>{
  const browser=process.env.WEBKIT ? await webkit.launch() :
    await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
  try {
    for (const width of [320,390,1440]) {
      const p=await browser.newPage({
        viewport:{width,height:846},isMobile:width<600,hasTouch:width<600,colorScheme:'dark',
      });
      p.setDefaultTimeout(5500);
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      const route='**/studies/single-wave.json';
      await p.route(route,r=>r.fulfill({json:data}));
      await p.route('**/data/catalog.json',r=>r.fulfill({json:archive}));
      await p.route('**/'+source,r=>r.fulfill({json:report}));
      const el=id=>p.locator('#'+id);
      const fits=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      const panels=p.locator('#panels canvas');
      await p.goto(base);
      const link=p.locator('.entry[href="wave-start.html"]');
      assert.match(await link.innerText(),/Diagnostic · no score/);
      await link.click();
      await panels.first().waitFor();
      assert.equal(await el('wg').inputValue(),'8');
      assert.equal(await el('threads').inputValue(),'256');
      assert.equal(await el('target').inputValue(),'p50');
      assert.equal(await panels.count(),4);
      assert.match(await p.locator('#panels small').first().innerText(),/v5.8.3 7 ns.*#542 7 ns/);
      assert.match(await p.locator('#panels small').last().innerText(),/v5.8.3 8 ns.*#542 8 ns/);
      assert.equal(await p.locator('#distributions .panel').count(),2);
      assert.match(await p.locator('#distributions .stats').first().innerText(),/P50 330 ns/);
      assert.doesNotMatch(await p.locator('#distributions .stats').last().innerText(),/#542/);
      const bins=p.locator('#distributions svg').first();
      await bins.focus();
      await p.keyboard.press('End');
      assert.match(await p.locator('#distributions output').first().innerText(),/350 to <360 ns · 1 of 5/);
      await bins.click({position:{x:1,y:20}});
      assert.match(await p.locator('#distributions output').first().innerText(),/310 to <320 ns · 1 of 5/);
      await fits();
      const palette=()=>p.locator('#series .curve-key').evaluateAll(
        keys=>keys.map(k=>getComputedStyle(k).color));
      const dark=await palette();
      assert.equal(new Set(dark).size,3);
      await p.locator('.theme').selectOption('light');
      assert.notDeepEqual(await palette(),dark);
      await panels.nth(1).click({position:{x:56,y:60}});
      const tip=p.locator('#panels .stride-tip').nth(1);
      assert.match(await tip.innerText(),/Workgroup ID 0.*P50  +30.*P10–P90  +14–46/s);
      await p.locator('.expand-chart').first().click();
      await p.locator('dialog[open] canvas').waitFor();
      assert.match(await p.locator('.expanded-legend').innerText(),/Shading · P10–P90/);
      await p.getByRole('button',{name:'Close'}).click();
      await el('wave').selectOption('1');
      assert.equal(await panels.count(),1);
      for(const [target,mae] of [['p05',10],['p10',8],['fastest',2]]) {
        await el('target').selectOption(target);
        assert.match(await p.locator('#panels small').innerText(),new RegExp('v5.8.3 '+mae+' ns'));
      }
      assert.match(await p.locator('#distributions .stats').first().innerText(),/Fastest 320 ns/);
      assert.match(await p.locator('#distributions .stats').last().innerText(),/Fastest 360 ns/);
      await p.getByRole('button',{name:'#542'}).click();
      await p.getByRole('button',{name:'P10–P90'}).click();
      const shared=p.url();
      await p.reload();
      await panels.first().waitFor();
      assert.equal(p.url(),shared);
      assert.equal(await el('target').inputValue(),'fastest');
      assert.equal(await el('wave').inputValue(),'1');
      assert.doesNotMatch(await p.locator('#panels small').innerText(),/#542/);
      assert.equal(await p.locator('.stride-tools').count(),1);
      await el('wg').selectOption('4096');
      await el('wave').selectOption('all');
      assert.equal(await panels.count(),4);
      assert.equal(await panels.first().getAttribute('data-x-domain'),'0,4095');
      await el('window').selectOption('16');
      await el('next').click();
      assert.equal(await panels.first().getAttribute('data-x-domain'),'16,31');
      await el('offset').focus();
      await p.keyboard.press('End');
      assert.equal(await panels.first().getAttribute('data-x-domain'),'4080,4095');
      assert.equal(await el('next').isDisabled(),true);
      await p.reload();
      await panels.first().waitFor();
      assert.equal(await panels.last().getAttribute('data-x-domain'),'4080,4095');
      await el('previous').click();
      assert.equal(await panels.first().getAttribute('data-x-domain'),'4064,4079');
      await fits();
      await el('stream').selectOption('explicit');
      assert.equal(await el('wg').inputValue(),'8');
      assert.equal(await el('window-controls').isHidden(),true);
      assert.equal(await panels.first().getAttribute('data-x-domain'),'0,7');
      assert.match(await el('series').innerText(),/Hardware only/);
      assert.equal(await p.locator('#panels small').count(),0);
      await el('wg').selectOption('1');
      assert.equal(await panels.first().getAttribute('data-x-domain'),'-0.5,0.5');
      await fits();
      // WebKit can reject history writes when a user changes controls rapidly.
      await p.evaluate(()=>{
        history.replaceState=()=>{throw new DOMException('Too frequent','SecurityError');};
        Object.defineProperty(navigator,'clipboard',{value:{writeText:url=>{window.copied=url;}}});
      });
      await el('wg').selectOption('8');
      assert.equal(await panels.first().getAttribute('data-x-domain'),'0,7');
      await el('copy').click();
      assert.equal(new URL(await p.evaluate(()=>window.copied)).searchParams.get('wg'),'8');
      await p.goto(base+'?report='+source+'#empty-kernel-relaunch');
      await p.getByLabel('Pre-CU benchmark').selectOption('wave-start.html');
      await panels.first().waitFor();
      await p.unroute(route);
      await p.route(route,r=>r.fulfill({json:{...data,cases:[{...data.cases[0],p05:[0]}]}}));
      await p.goto(endpoint);
      await p.getByText(/Invalid single-launch data/).waitFor();
      assert.equal(await panels.count(),0);
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(width,'single-launch overview, selectors, distributions, charts, malformed data OK');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
