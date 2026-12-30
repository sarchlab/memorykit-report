(() => {
  'use strict';
  const root = document.getElementById('report'), status = document.getElementById('load-status');
  const requested = new URLSearchParams(location.search).get('report');
  const source = requested || 'examples/report.json';
  let catalog;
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
  const formatCount = x => {
    const n = 2**x;
    return n >= 1024 ? Number((n/1024).toPrecision(3)) + 'k' : Number(n.toPrecision(3));
  };
  function validate(r) {
    if (r.version !== 1 || !Array.isArray(r.models) || r.models.length < 2 ||
        !Array.isArray(r.benchmarks) || !r.ui) throw Error('Invalid report structure');
    const ids = new Set();
    for (const b of r.benchmarks) {
      if (!b.id || ids.has(b.id) || !Array.isArray(b.groups)) throw Error('Invalid benchmark');
      ids.add(b.id);
      for (const g of b.groups) {
        if (g.pairedY && g.panels.length % 2) throw Error('Paired charts require an even number of panels');
        if (g.xLabels && (!Array.isArray(g.xLabels) || !Array.isArray(g.xValues) ||
            g.xLabels.length !== g.xValues.length || g.xValues.some((v,i)=>v!==i))) {
          throw Error('Category labels require consecutive X indices starting at zero');
        }
        for (const p of g.panels) {
          if (!Array.isArray(p.points) || p.points.some(a => a.length !== r.models.length+1 ||
              a.some((x,i) => i===0 ? !Number.isFinite(x) : x!==null && !Number.isFinite(x)))) {
            throw Error('Invalid plot points');
          }
        }
      }
    }
  }
  function appendLinks(parent, links) {
    if (!links?.length) return;
    const list = node('div', null, 'report-links');
    for (const {label, href} of links) {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin || !label) continue;
      const link = node('a', label);
      link.href = url.href;
      list.append(link);
    }
    if (list.childElementCount) parent.append(list);
  }
  function shape(r) {
    // Only rendered metadata determines whether the layout needs rebuilding.
    const {title,description,links,models,benchmarks,summaryDescription,ui,synthetic}=r;
    return JSON.stringify({title,description,links,models,benchmarks,summaryDescription,ui,synthetic},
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
  function stats(report, benchmark) {
    const rows = benchmark.groups.flatMap(g => g.showErrors===false ? [] : g.panels.flatMap(p=>p.points))
      .filter(row => Number.isFinite(row[1]) && row[1]!==0);
    const percent = n => n==null ? '—' : n.toFixed(1)+'%';
    return report.models.slice(1).map((model,i)=>{
      let sum=0, max=0, paired=0;
      for (const row of rows) {
        if (!Number.isFinite(row[i+2])) continue;
        const error = Math.abs(row[i+2]-row[1])/Math.abs(row[1])*100;
        sum+=error;
        max=Math.max(error,max);
        paired++;
      }
      return {label:benchmark.modelLabels?.[model.id] || model.label,
        mean:percent(paired ? sum/paired : null), max:percent(paired ? max : null),
        paired,total:rows.length,color:"var("+StrideCharts.style(model.id,i+1).tone+")"};
    });
  }
  function groupPicker(groups,selected,change) {
    const bar=node('div',null,'groups');
    const prev=node('button','←'),next=node('button','→'),select=node('select');
    prev.setAttribute('aria-label','Previous group');
    next.setAttribute('aria-label','Next group');
    select.setAttribute('aria-label','Chart group');
    groups.forEach((g,i)=>select.add(new Option((i+1)+' / '+groups.length+' · '+g.title,i)));
    select.add(new Option('All groups',-1));
    select.value=selected;
    select.onchange=()=>change(Number(select.value));
    prev.disabled=selected<1;
    next.disabled=selected<0||selected===groups.length-1;
    prev.onclick=()=>change(selected-1);
    next.onclick=()=>change(selected+1);
    bar.append(prev,select,next);
    return bar;
  }
  function makeView(r,current,group=0) {
    if (view) { view.observer.disconnect(); view.charts.forEach(c => c.plot.dispose?.()); }
    root.replaceChildren();
    const header = node('header'), nav = node('nav', null, 'benchmark-nav'), options = node('div', null, 'options');
    if (current) catalog.detail(header,current,appendLinks,group);
    else {
      if (source==='examples/report.json'||r.synthetic) header.append(node('strong','Synthetic example · no hardware measurements','demo'));
      header.append(node('h1',r.title),node('p',r.description));
    }
    nav.setAttribute('aria-label',r.ui.navigation);
    const series = r.models.map((m,i) => ({...StrideCharts.style(m.id,i),label:m.label,hidden:hidden.get(m.id)||false}));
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
      const b=node('button');b.type='button';b.append(StrideCharts.key(series[i]),m.label);b.setAttribute('aria-pressed',String(!series[i].hidden));
      b.onclick=()=>{series[i].hidden=!series[i].hidden;hidden.set(m.id,series[i].hidden);b.setAttribute('aria-pressed',String(!series[i].hidden));update(lastReport,true)};
      options.append(b);
    }
    if (!current) {
      if (source==='examples/report.json') {
        const study=MemoryKitCatalog.waveStart;
        const link=node('a','MI300X study · '+study.benchmark.title,'study-link');
        link.href=study.target;
        header.prepend(link);
      }
      appendLinks(header, r.links);
      header.append(nav);
    }
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', 'Curve visibility');
    root.append(options);
    updateBarHeight();
    observer.observe(options);
    for (const b of current ? [current.benchmark] : r.benchmarks) {
      if (!current) {
        const link=node('a',null,'benchmark-button');
        link.href='#'+b.id;
        const errors=node('span',null,'benchmark-errors');
        link.append(node('strong',b.title),errors);
        nav.append(link);
        summaries.push({id:b.id,el:errors});
      }
      const section=node('section',null,'report-section');section.id=b.id;
      const heading=node('h2',current?.tile ? 'Strided Tile · '+current.tile.axis : b.title);
      if (current?.tile) heading.hidden=true;
      section.append(heading);
      if (!current) section.append(node('p',b.description));
      if (!current?.tile) appendLinks(section,b.links);
      root.append(section);
      observer.observe(heading);
      if (current && b.groups.length>1) {
        section.append(groupPicker(b.groups,group,index=>{
          const top = section.querySelector('.groups').getBoundingClientRect().top;
          if (b.groups[0].slug) {
            const url = new URL(location.href);
            url.searchParams.set('group', index < 0 ? 'all' : b.groups[index].slug);
            history.replaceState(null,'',url);
          }
          showArchive(index);
          const picker=root.querySelector('.groups');
          scrollBy(0,picker.getBoundingClientRect().top-top);
          picker.querySelector('select').focus({preventScroll:true});
        }));
      }
      const panels=new Map();
      sections.push({element:section,panels});
      const chartSeries = b.modelLabels ? series.map((s,i) => ({
        ...s, label:b.modelLabels[r.models[i].id] || s.label,
        get hidden() { return s.hidden; },
      })) : series;
      for (const [index,g] of b.groups.entries()) {
        if (current && group>=0 && index!==group) continue;
        const tile=current?.tile;
        const title=tile ? tile.waves+' waves · '+(tile.stride ? g.title.split(' · ')[0] : tile.fixed) : g.title;
        const grid=node('div',null,'plot-grid');section.append(node('h3',title),grid);
        for (const p of g.panels) {
          const card=node('div',null,'panel'),canvas=node('canvas');
          canvas.setAttribute('aria-label',p.title);card.append(node('h4',p.title),canvas,node('small'));grid.append(card);
          panels.set(JSON.stringify([g.title,p.title]),card);
        }
        const plot=StrideCharts.mount(grid,{series:chartSeries,xLabel:g.xLabel,yLabel:g.yLabel,
          xMin:g.xMin,xMax:g.xMax,xValues:g.xValues,xLabels:g.xLabels,pairedY:g.pairedY,
          zeroLine:g.zeroLine,showErrors:g.showErrors,errorMetric:g.errorMetric,
          formatX:{bytesLog2:formatBytes,countLog2:formatCount}[g.xFormat],ui:r.ui});
        charts.push({id:b.id,index,plot});
      }
    }
    const footer=node('footer');footer.append(node('p',r.summaryDescription));root.append(footer);
    const controls=node('div',null,'scroll-controls'),top=node('button',r.ui.backToTop),next=node('button',r.ui.nextBenchmark);
    controls.setAttribute('role','navigation');controls.setAttribute('aria-label',r.ui.navigation);root.append(controls);controls.append(top,next);
    const nextSection=()=>sections.find(({element})=>element.getBoundingClientRect().top>options.getBoundingClientRect().bottom+2)?.element;
    const behavior=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
    top.onclick=()=>scrollTo({top:0,behavior:behavior()});
    if (current) {
      controls.classList.add('archive-controls');
      const following=catalog.next(current);
      next.textContent=following ? 'Next benchmark →' : 'Overview';
      next.title=following?.benchmark.title || 'Overview';
      next.onclick=()=>location.href=following?.target || './';
      return {charts,series,summaries,sections,observer,navigation:()=>{top.disabled=scrollY<2;}};
    }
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
      const benchmark=benches.get(id);
      el.replaceChildren(...stats(r,benchmark).map(({label,mean,max,color,paired})=>{
        const row=node('span',label+' · '+r.ui.mean+' '+mean+' · '+r.ui.max+' '+max);
        row.style.color=color;
        row.title=paired+' '+r.ui.pairedPoints;
        return row;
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
  const redrawTheme=()=>view?.charts.forEach(c=>c.plot.redrawTheme());
  window.addEventListener('themechange',redrawTheme);
  window.addEventListener('scroll',()=>view?.navigation(),{passive:true});
  window.addEventListener('resize',()=>{view?.charts.forEach(c=>c.plot.draw());view?.navigation()});
  function showArchive(group) {
    const active=catalog.selected();
    status.hidden=true;
    if (active) {
      const groups=active.benchmark.groups;
      if (group===undefined && groups[0]?.slug) {
        const slug=new URLSearchParams(location.search).get('group');
        group=slug==='all' ? -1 : Math.max(0, groups.findIndex(g=>g.slug===slug));
      }
      lastReport=active.report;
      document.title=active.benchmark.title+' · MemoryKit';
      view=makeView(lastReport,active,group);
      update(lastReport,true);
    } else {
      view?.observer.disconnect();
      view?.charts.forEach(c=>c.plot.dispose());
      view=null;
      document.title='MemoryKit Report';
      root.replaceChildren();
      catalog.overview(root,stats);
    }
  }
  async function start() {
    try {
      if (requested!=='examples/report.json') catalog=await MemoryKitCatalog.load(requested,validate);
      if (!catalog) return refresh();
      showArchive();
      window.addEventListener('hashchange',()=>{showArchive();scrollTo(0,0);});
    } catch (e) {
      status.hidden=false;
      status.textContent='Unable to load the archive. '+e.message;
    }
  }
  start();
})();
