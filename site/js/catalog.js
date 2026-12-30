// A catalog indexes immutable report snapshots. The JSON files keep the
// original benchmark definitions, axes, labels and model order.
window.MemoryKitCatalog = (() => {
  'use strict';
  function element(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  const preference = 'memorykit.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let mode = 'system';
  try { mode = localStorage.getItem(preference) || mode; } catch { /* storage is optional */ }
  if (!['light','dark'].includes(mode)) mode='system';
  function applyTheme() {
    document.documentElement.dataset.theme = mode==='system' ? (system.matches?'dark':'light') : mode;
    window.dispatchEvent(new Event('themechange'));
  }
  system.addEventListener('change',applyTheme);
  applyTheme();
  function themePicker() {
    const picker = element('select',null,'theme');
    picker.setAttribute('aria-label','Color theme');
    for (const label of ['System','Light','Dark']) picker.add(new Option(label,label.toLowerCase()));
    picker.value=mode;
    picker.onchange=()=>{
      mode=picker.value;
      try { localStorage.setItem(preference,mode); } catch { /* keep the current view usable */ }
      applyTheme();
    };
    return picker;
  }
  const href = (source, id) => '?report=' + source + '#' + encodeURIComponent(id);
  const title = (item, i) => String(i+1).padStart(2,'0') + '  ' + item.title;
  function link(text, target, cls) {
    const a = element('a', text, cls);
    a.href = target;
    return a;
  }
  function masthead(parent, stamp) {
    const row = element('div',null,'masthead');
    row.append(link('MemoryKit','./','brand'),element('span',stamp,'stamp'),themePicker());
    parent.append(row);
  }
  const waveStart = {
    target:'wave-start.html',diagnostic:true,
    benchmark:{
      title:'Empty kernel · Wave start delay',id:'single-wave-start',
      description:'One stream, one launch, first-clock timing by workgroup and wave',
    },
  };
  // The two Tile sweeps share controls but retain distinct sources and IDs.
  const tilePattern = /^(tile-stride|strided-tile)-(4|16)$/;
  function tileInfo(id) {
    const match=tilePattern.exec(id);
    if (!match) return;
    const waves=Number(match[2]), stride=match[1]==='tile-stride';
    return {waves,stride,axis:stride?'Row stride (B)':'Row width (dwords)',
      fixed:stride?'Fix width at 2, 4, 8 or 16 dwords':'Fix stride at '+(waves===4?256:384)+' B'};
  }
  function tileName(tile) {
    return 'Tile · '+tile.axis+' · '+tile.waves+' waves';
  }
  const accessNote='Errors include timing and counters. A near-zero reference stall count can produce a very large percentage.';
  async function load(source, validate) {
    const res = await fetch('data/catalog.json', {cache:'no-store'});
    if (res.status === 404) return;
    if (!res.ok) throw Error('Catalog HTTP ' + res.status);
    const catalog = await res.json();
    const sections = catalog.sections.filter(s => s.ids.length);
    const supplement = catalog.supplements?.find(s => s.source === source);
    // Diagnostics belong under the same hardware section but can use a
    // different set of models. Never pool their points with scored series.
    const groups = sections.flatMap(section => [
      {section,source:section.source,ids:section.ids},
      ...(section.diagnostics || []).map(({source,ids}) => ({section,source,ids,diagnostic:true})),
    ]);
    const sources = new Set(groups.map(g => g.source));
    if (source && !sources.has(source) && !supplement) return;
    if (supplement) sources.add(source);
    const reports = new Map();
    await Promise.all([...sources].map(async path => {
      if (!/^data\/[a-z0-9._-]+\.json$/i.test(path)) throw Error('Invalid catalog path');
      const response = await fetch(path, {cache:'no-store'});
      if (!response.ok) throw Error(path + ' HTTP ' + response.status);
      const r = await response.json();
      validate(r);
      if (r.synthetic) throw Error('Synthetic report in archive');
      reports.set(path,r);
    }));
    const all = groups.flatMap(({section,diagnostic,source:path,ids}) => ids.map(id => {
      const report = reports.get(path);
      const benchmark = report.benchmarks.find(b=>b.id===id);
      if (!benchmark) throw Error('Missing benchmark ' + id + ' in ' + path);
      const tile = diagnostic && tileInfo(id);
      return {section, diagnostic, report, benchmark, target:href(path,id),tile};
    }));
    const items = sections.flatMap(s=>{
      const entries=all.filter(item=>item.section===s);
      // This study is self-contained. Its processes never enter a release score.
      if (s.ids.includes('empty-kernel-relaunch')) entries.push({...waveStart,section:s});
      if (!entries.some(item=>item.tile)) return entries;
      const rank=i=>['read','store'].includes(i.benchmark.id) ? 0 : i.tile ? (i.tile.stride?1:2) : 3;
      return entries.sort((a,b)=>rank(a)-rank(b));
    });
    // The supplementary packet-scope data repeat four launch entries.
    // Keep their own definition and links without double counting the overview.
    const choices = supplement ? reports.get(source).benchmarks.map(benchmark => ({
      section:sections.find(s => s.title === supplement.title),
      report:reports.get(source), benchmark, target:href(source,benchmark.id)
    })) : items;
    function selected() {
      const id = decodeURIComponent(location.hash.slice(1));
      return choices.find(item => item.report && item.benchmark.id===id && (!source || item.report===reports.get(source))) ||
        (source ? choices.find(item=>item.report===reports.get(source)) : null);
    }
    function header(parent, active) {
      masthead(parent,catalog.snapshot);
      const tabs = element('nav',null,'tabs');
      tabs.setAttribute('aria-label','Hardware sections');
      const overview = link('Overview','./');
      if (!active) overview.setAttribute('aria-current','page');
      tabs.append(overview);
      for (const s of sections) {
        const a = link(s.title,href(s.source,s.ids[0]));
        if (s === active) a.setAttribute('aria-current','page');
        tabs.append(a);
      }
      parent.append(tabs);
      requestAnimationFrame(()=>{
        const current=tabs.querySelector('[aria-current]');
        if (current) tabs.scrollLeft=current.offsetLeft-tabs.offsetLeft-(tabs.clientWidth-current.offsetWidth)/2;
      });
    }
    function overview(root, stats) {
      header(root);
      const intro = element('div',null,'intro');
      const search = element('input');
      search.type = 'search';
      search.placeholder = 'Filter benchmarks';
      search.setAttribute('aria-label',search.placeholder);
      const caption = element('div');
      caption.append(element('h1',catalog.title),element('p',catalog.description));
      intro.append(caption,search);
      const count = element('p',null,'result-count');
      count.setAttribute('role','status');
      const body = element('div',null,'catalog');
      root.append(intro,count,body);
      const cards = sections.map((s,i)=>{
        const card = element('section',null,'collection');
        const heading = element('h2');
        heading.append(link(title(s,i),href(s.source,s.ids[0])));
        card.append(heading,element('p',s.description));
        const entries=items.filter(item=>item.section===s);
        const scored=entries.filter(item=>!item.diagnostic);
        const single=scored.length && scored.every(({report:r,benchmark:b})=>
          r.models.length===2 && !b.modelLabels && r.models[1].label===scored[0].report.models[1].label);
        if (single) {
          const model=scored[0].report.models[1];
          const badge=element('span',model.label,'model');
          badge.style.setProperty('--series','var('+StrideCharts.style(model.id,1).tone+')');
          heading.after(badge);
          card.classList.add('single-model');
        }
        function labels(caption) {
          const row=element('div',null,'entry labels');
          const cols=element('span',null,'values');
          if (!single) cols.append(element('span','Model'));
          for (const col of ['Mean','Max','Paired']) cols.append(element('span',col));
          row.append(element('span',caption),cols);
          return row;
        }
        const hasTiles=entries.some(item=>item.tile);
        card.append(labels(hasTiles?'Lane stride':'Benchmark'));
        const tiles=new Map();
        let afterTiles=false;
        const rows=entries.map(({benchmark:b,report:r,target,diagnostic,tile})=>{
          const row=link(null,target,'entry');
          if (tile) {
            if (!tiles.size) {
              card.append(element('p',accessNote,'error-note'),
                element('h3','Strided Tile · unscored','tile-title'));
            }
            if (!tiles.has(tile.axis)) {
              const lane=element('div',null,'tile-row');
              const caption=element('div');
              caption.append(element('strong','X · '+tile.axis),element('span',
                tile.stride ? 'Fixed width · 2 / 4 / 8 / 16 dwords' : 'Fixed stride · 256 B / 384 B'));
              lane.append(caption);
              card.append(lane);
              tiles.set(tile.axis,lane);
            }
            row.classList.add('wave-link');
            row.textContent=tile.waves+' waves';
            row.setAttribute('aria-label',tileName(tile)+' · '+tile.fixed);
            tiles.get(tile.axis).append(row);
          } else {
            if (tiles.size && !afterTiles) {
              card.append(labels('Other access patterns'));
              afterTiles=true;
            }
            row.append(element('strong',b.title));
            const results=element('span',null,'metrics');
            if (diagnostic) results.append(element('span','Diagnostic · no score'));
            const scores=diagnostic ? [] : stats(r,b);
            for (const {label,mean,max,paired,total,color} of scores) {
              const values=element('span',null,'values');
              if (!single) {
                const model=element('span',label,'model');
                model.style.setProperty('--series',color);
                values.append(model);
              }
              values.append(element('span',mean),element('span',max),element('span',paired+'/'+total));
              results.append(values);
            }
            row.append(results);
            card.append(row);
          }
          return {row, diagnostic, keywords:[s.title,s.description,b.title,b.id,b.description,
            tile?.axis,tile?.fixed].join(' ').toLowerCase()};
        });
        body.append(card);
        return {card,rows};
      });
      const diagnostics = items.filter(i=>i.diagnostic).length;
      function filter() {
        const words = search.value.toLowerCase().trim().split(/\s+/);
        let matches = 0, studies = 0;
        for (const {card,rows} of cards) {
          for (const {row,diagnostic,keywords} of rows) {
            row.hidden = !words.every(w=>keywords.includes(w));
            if (!row.hidden && diagnostic) studies++;
            if (!row.hidden && !diagnostic) matches++;
          }
          card.hidden = rows.every(({row})=>row.hidden);
        }
        const extra = diagnostics ? ' · ' + studies + ' of ' + diagnostics + ' unscored diagnostics' : '';
        count.textContent = matches + ' of ' + (items.length-diagnostics) + ' benchmarks' + extra +
          ' · Mean and maximum relative error · Paired points / eligible reference points';
      }
      search.oninput = filter;
      filter();
      const footer = element('footer');
      footer.append(element('p',items[0].report.summaryDescription));
      root.append(footer);
    }
    function detail(parent, current, appendLinks, group=0) {
      const {section,report,benchmark,tile} = current;
      header(parent,section);
      const bar = element('div',null,'selector');
      const select = element('select');
      select.setAttribute('aria-label',section.title+' benchmark');
      const entries=choices.filter(c=>c.section===section);
      const hasTiles=entries.some(item=>item.tile);
      const optgroups=new Map();
      for (const item of entries) {
        const option=element('option',item.tile ? tileName(item.tile) : item.benchmark.title);
        option.value = item.target;
        option.selected = item === current;
        if (hasTiles) {
          const name=item.tile ? 'Strided Tile' : ['read','store'].includes(item.benchmark.id) ?
            'Lane stride' : 'Other access patterns';
          if (!optgroups.has(name)) {
            const part=element('optgroup');
            part.label=name;optgroups.set(name,part);select.append(part);
          }
          optgroups.get(name).append(option);
        } else select.append(option);
      }
      function destination(item) {
        if (!tile?.stride || !item.tile?.stride) return item.target;
        const slug=group===-1 ? 'all' : benchmark.groups[group]?.slug;
        return slug ? item.target.replace('#','&group='+encodeURIComponent(slug)+'#') : item.target;
      }
      select.onchange = () => location.href=destination(entries.find(item=>item.target===select.value));
      bar.append(select);
      if (tile) {
        parent.classList.add('tile-header');
        const waves=element('nav',null,'wave-toggle');
        waves.setAttribute('aria-label','Wave count');
        for (const item of entries.filter(i=>i.tile?.stride===tile.stride)) {
          const a=link(item.tile.waves+' waves',destination(item));
          if (item===current) a.setAttribute('aria-current','page');
          waves.append(a);
        }
        bar.append(waves);
      }
      const details = element('details');
      details.append(element('summary','Method & downloads'));
      if (tile) appendLinks(details,benchmark.links);
      details.append(element('p',benchmark.description));
      if (!current.diagnostic) details.append(element('p',catalog.description),element('p',report.description));
      appendLinks(details,report.links);
      if (!supplement) appendLinks(details,section.links);
      if (report.provenance) details.append(element('pre',JSON.stringify(report.provenance,null,2)));
      bar.append(details);
      const note=element('p',current.diagnostic ? report.description : section.description,'section-note');
      if (tile) details.append(note);
      parent.append(bar);
      if (!tile) parent.append(note);
      if (current.diagnostic) parent.classList.add('diagnostic');
    }
    return {selected,overview,detail,next:item=>choices[choices.indexOf(item)+1]};
  }
  return {load,masthead,waveStart};
})();
