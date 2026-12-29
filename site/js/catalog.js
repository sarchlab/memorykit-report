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
  const href = (source, id) => '?report=' + source + '#' + encodeURIComponent(id);
  const title = (item, i) => String(i+1).padStart(2,'0') + '  ' + item.title;
  function link(text, target, cls) {
    const a = element('a', text, cls);
    a.href = target;
    return a;
  }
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
    const items = groups.flatMap(({section,diagnostic,source:path,ids}) => ids.map(id => {
      const report = reports.get(path);
      const benchmark = report.benchmarks.find(b=>b.id===id);
      if (!benchmark) throw Error('Missing benchmark ' + id + ' in ' + path);
      return {section, diagnostic, report, benchmark, target:href(path,id)};
    }));
    // The supplementary packet-scope data repeat four launch entries.
    // Keep their own definition and links without double counting the overview.
    const choices = supplement ? reports.get(source).benchmarks.map(benchmark => ({
      section:sections.find(s => s.title === supplement.title),
      report:reports.get(source), benchmark, target:href(source,benchmark.id)
    })) : items;
    function selected() {
      const id = decodeURIComponent(location.hash.slice(1));
      return choices.find(item => item.benchmark.id===id && (!source || item.report===reports.get(source))) ||
        (source ? choices.find(item=>item.report===reports.get(source)) : null);
    }
    function header(parent, active) {
      const masthead = element('div',null,'masthead');
      masthead.append(link('MemoryKit','./','brand'),element('span','Archive · ' + catalog.snapshot,'stamp'));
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
      parent.append(masthead,tabs);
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
        const labels = element('div',null,'entry labels');
        const cols = element('span',null,'values');
        for (const col of ['Model','Mean','Max','Paired']) cols.append(element('span',col));
        labels.append(element('span','Benchmark'),cols);
        card.append(labels);
        const rows = items.filter(item=>item.section===s).map(({benchmark:b,report:r,target,diagnostic})=>{
          const row = link(null,target,'entry');
          row.append(element('strong',b.title));
          const results = element('span',null,'metrics');
          if (diagnostic) results.append(element('span','Diagnostic · no score'));
          const scores = diagnostic ? [] : stats(r,b);
          for (const {label,mean,max,paired,total,color} of scores) {
            const values = element('span',null,'values');
            const model = element('span',label,'model');
            model.style.setProperty('--series',color);
            values.append(model,element('span',mean),element('span',max),element('span',paired+'/'+total));
            results.append(values);
          }
          row.append(results);
          card.append(row);
          return {row, diagnostic, keywords:[s.title,s.description,b.title,b.id,b.description].join(' ').toLowerCase()};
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
    function detail(parent, current, appendLinks) {
      const {section,report,benchmark} = current;
      header(parent,section);
      const bar = element('div',null,'selector');
      const label = element('label',section.title);
      const select = element('select');
      for (const item of choices.filter(c=>c.section===section)) {
        const option = element('option',item.benchmark.title);
        option.value = item.target;
        option.selected = item === current;
        select.append(option);
      }
      select.onchange = () => location.href = select.value;
      label.append(select);
      bar.append(label);
      const details = element('details');
      details.append(element('summary','Method, sources & downloads'),element('p',benchmark.description));
      if (!current.diagnostic) details.append(element('p',catalog.description),element('p',report.description));
      appendLinks(details,report.links);
      if (!supplement) appendLinks(details,section.links);
      if (report.provenance) details.append(element('pre',JSON.stringify(report.provenance,null,2)));
      bar.append(details);
      const note = current.diagnostic ? report.description : section.description;
      parent.append(bar,element('p',note,'section-note'));
      if (current.diagnostic) parent.classList.add('diagnostic');
    }
    return {selected,overview,detail,next:item=>choices[choices.indexOf(item)+1]};
  }
  return {load};
})();
