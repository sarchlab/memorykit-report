(() => {
  'use strict';
  const root = document.getElementById('report'), status = document.getElementById('load-status');
  const source = new URLSearchParams(location.search).get('report') || 'examples/report.json';
  let previous = '', structure = '', view, lastReport;
  const hidden = new Map();
  const node = (tag, text, className) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (className) n.className = className;
    return n;
  };
  const formatBytes = x => {
    const n = 2**x, scale = n >= 2**30 ? 2**30 : n >= 2**20 ? 2**20 : 1024;
    return Number((n/scale).toPrecision(3)) + ' ' + (scale === 2**30 ? 'GiB' : scale === 2**20 ? 'MiB' : 'KiB');
  };
  function validate(r) {
    if (r.version !== 1 || !Array.isArray(r.models) || r.models.length < 2 ||
        !Array.isArray(r.benchmarks) || !r.ui) throw Error('Invalid report structure');
    const ids = new Set();
    for (const b of r.benchmarks) {
      if (!b.id || ids.has(b.id) || !Array.isArray(b.groups)) throw Error('Invalid benchmark');
      ids.add(b.id);
      for (const g of b.groups) for (const p of g.panels) {
        if (!Array.isArray(p.points) || p.points.some(a => a.length !== r.models.length+1 ||
            a.some((x,i) => i===0 ? !Number.isFinite(x) : x!==null && !Number.isFinite(x)))) {
          throw Error('Invalid plot points');
        }
      }
    }
  }
  function shape(r) {
    // Only rendered metadata determines whether the layout needs rebuilding.
    const {title,description,links,models,benchmarks,summaryDescription,ui}=r;
    return JSON.stringify({title,description,links,models,benchmarks,summaryDescription,ui},
      (key,value) => key === 'points' ? null : value);
  }
  function rememberScroll() {
    if (!view || scrollY === 0) return;
    const probe = innerHeight / 4;
    const section = view.sections.find(s => s.element.getBoundingClientRect().bottom > probe);
    if (!section) return {y:scrollY};

    const panel = [...section.panels].find(([, card]) => {
      const {top,bottom} = card.getBoundingClientRect();
      return top <= probe && bottom > probe;
    });
    return {
      y:scrollY,
      id:section.element.id,
      sectionTop:section.element.getBoundingClientRect().top,
      panel:panel?.[0],
      panelTop:panel?.[1].getBoundingClientRect().top,
    };
  }
  function restoreScroll(position) {
    const section = view.sections.find(s => s.element.id === position.id);
    const panel = section?.panels.get(position.panel);
    const element = panel || section?.element;
    const top = panel ? position.panelTop : position.sectionTop;
    const y = element ? scrollY + element.getBoundingClientRect().top - top : position.y;
    if (Math.abs(scrollY - y) >= 1) scrollTo({top:y,behavior:'instant'});
  }
  function makeView(r) {
    if (view) { view.observer.disconnect(); view.charts.forEach(c => c.plot.dispose?.()); }
    root.replaceChildren();
    const header = node('header'), nav = node('nav', null, 'benchmark-nav'), options = node('div', null, 'options');
    header.append(node('h1',r.title),node('p',r.description));
    nav.setAttribute('aria-label',r.ui.navigation);
    const series = r.models.map(m => ({label:m.label,color:m.color,markers:true,width:1.8,hidden:hidden.get(m.id)||false}));
    const charts=[], sections=[], summaries=[];
    const updateBarHeight = () => root.style.setProperty('--series-bar-height', options.offsetHeight+'px');
    const observer = new ResizeObserver(entries => {
      for (const {target} of entries) {
        if (target === options) updateBarHeight();
        else target.parentElement.style.setProperty('--heading-height',target.getBoundingClientRect().height+'px');
      }
    });
    root.append(header);
    for (const [i,m] of r.models.entries()) {
      const b=node('button',m.label);b.type='button';b.style.borderBottom='3px solid '+m.color;b.setAttribute('aria-pressed',String(!series[i].hidden));
      b.onclick=()=>{series[i].hidden=!series[i].hidden;hidden.set(m.id,series[i].hidden);b.setAttribute('aria-pressed',String(!series[i].hidden));update(lastReport,true)};
      options.append(b);
    }
    header.append(nav);
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', 'Curve visibility');
    root.append(options);
    updateBarHeight();
    observer.observe(options);
    for (const b of r.benchmarks) {
      const link=node('a',null,'benchmark-button');link.href='#'+b.id;
      const errors=node('span',null,'benchmark-errors');link.append(node('strong',b.title),errors);nav.append(link);
      summaries.push({id:b.id,el:errors});
      const section=node('section',null,'report-section');section.id=b.id;
      const heading=node('h2',b.title);section.append(heading,node('p',b.description));root.append(section);observer.observe(heading);
      const panels=new Map();
      sections.push({element:section,panels});
      for (const [index,g] of b.groups.entries()) {
        const grid=node('div',null,'plot-grid');section.append(node('h3',g.title),grid);
        for (const p of g.panels) {
          const card=node('div',null,'panel'),canvas=node('canvas');
          canvas.setAttribute('aria-label',p.title);card.append(node('h4',p.title),canvas,node('small'));grid.append(card);
          panels.set(JSON.stringify([g.title,p.title]),card);
        }
        const plot=StrideCharts.mount(grid,{series,xLabel:g.xLabel,yLabel:g.yLabel,xMin:g.xMin,xMax:g.xMax,formatX:g.xFormat==='bytesLog2'?formatBytes:undefined,darkAuto:false,ui:r.ui});
        charts.push({id:b.id,index,plot});
      }
    }
    const footer=node('footer');footer.append(node('p',r.summaryDescription));root.append(footer);
    const controls=node('div',null,'scroll-controls'),top=node('button',r.ui.backToTop),next=node('button',r.ui.nextBenchmark);
    controls.setAttribute('role','navigation');controls.setAttribute('aria-label',r.ui.navigation);root.append(controls);controls.append(top,next);
    const nextSection=()=>sections.find(({element})=>element.getBoundingClientRect().top>options.getBoundingClientRect().bottom+2)?.element;
    const behavior=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
    top.onclick=()=>scrollTo({top:0,behavior:behavior()});
    next.onclick=()=>{const n=nextSection();if(n)n.scrollIntoView({block:'start',behavior:behavior()})};
    return {charts,series,summaries,sections,observer,navigation:()=>{
      top.disabled=scrollY<2;
      const n=nextSection();next.disabled=!n;next.title=n?n.querySelector('h2').textContent:r.ui.lastBenchmark;
    }};
  }
  function update(r, reset=false) {
    const benches=new Map(r.benchmarks.map(b=>[b.id,b]));
    for (const c of view.charts) c.plot.set(benches.get(c.id).groups[c.index].panels.map(p=>p.points),reset);
    for (const {id,el} of view.summaries) {
      const rows=benches.get(id).groups.flatMap(g=>g.panels.flatMap(p=>p.points));
      el.replaceChildren(...r.models.slice(1).map((m,i)=>{
        const errors=rows.filter(a=>Number.isFinite(a[1])&&a[1]!==0&&Number.isFinite(a[i+2])).map(a=>Math.abs(a[i+2]-a[1])/Math.abs(a[1])*100);
        const mean=errors.length?errors.reduce((a,b)=>a+b,0)/errors.length:null;
        const max=errors.length?errors.reduce((max, value) => Math.max(max, value), 0):null;
        const row=node('span',m.label+' · '+r.ui.mean+' '+(mean===null?'—':mean.toFixed(1)+'%')+' · '+r.ui.max+' '+(max===null?'—':max.toFixed(1)+'%'));
        row.style.color=m.color;row.title=errors.length+' '+r.ui.pairedPoints;return row;
      }));
    }
    view.navigation();
  }
  async function refresh() {
    try {
      const response=await fetch(source,{cache:'no-store'});
      if(!response.ok)throw Error('HTTP '+response.status);
      const raw=await response.text();if(raw===previous)return;
      const r=JSON.parse(raw);validate(r);
      const initial=!view;
      const position=rememberScroll();
      const next=shape(r);
      if(next!==structure){view=makeView(r);structure=next;}
      lastReport=r;document.title=r.title;update(r,!previous);status.hidden=true;previous=raw;
      if(position)restoreScroll(position);
      if(initial&&location.hash)document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
      view.navigation();
    } catch(e) {
      status.hidden=false;status.textContent='Unable to load report. Provide a report JSON file with ?report=path/to/report.json. '+e.message;
    } finally {setTimeout(refresh,30000)}
  }
  window.addEventListener('scroll',()=>view?.navigation(),{passive:true});
  window.addEventListener('resize',()=>{view?.charts.forEach(c=>c.plot.draw());view?.navigation()});
  refresh();
})();
