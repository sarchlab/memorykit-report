(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const modes = { default:'Default', explicit:'One nonblocking' };
  const references = { p50:'P50', p10:'P10', p05:'P5', fastest:'Fastest' };
  const models = { v583:'v5.8.3', pr542:'#542' };
  const controls = ['stream','wg','threads','wave','target'];
  const number = new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format;
  const min = a => a.reduce((x,y)=>Math.min(x,y),Infinity);
  const max = a => a.reduce((x,y)=>Math.max(x,y),-Infinity);
  const waves = c => Math.ceil(c.threads/64);
  const labels = new URLSearchParams(location.search);
  const hidden = new Set((labels.get('hide') || '').split(',').filter(id=>[...Object.keys(models),'band'].includes(id)));
  let plot,shareURL;

  function validate(data) {
    const positive = n => Number.isSafeInteger(n) && n>0;
    const ns = n => Number.isFinite(n) && n>=0;
    const samples = (a,n) => Array.isArray(a) && a.length===n && a.every(ns);
    const fail = () => {throw Error('Invalid single-launch data');};
    if (data.version!==1 || data.device!=='MI300X' || !Array.isArray(data.cases) || !data.cases.length) fail();
    const seen = new Set();
    for (const c of data.cases) {
      const key = [c.stream,c.wg,c.threads].join('/');
      const count = waves(c)*c.wg;
      if (seen.has(key) || !Object.hasOwn(modes,c.stream) || !positive(c.wg) ||
          !positive(c.threads) || !positive(c.n)) fail();
      seen.add(key);
      if (!['p05','p10','p50','p90','fastestStart'].every(k=>samples(c[k],count)) ||
          !c.p50.every((x,i)=>c.p05[i]<=c.p10[i] && c.p10[i]<=x && x<=c.p90[i]) ||
          !samples(c.spread,c.n) || !samples(c.span,c.n) ||
          min(c.fastestStart)!==0 || max(c.fastestStart)!==c.fastestSpread ||
          c.fastestSpan!==min(c.span) || c.fastestSpread>c.fastestSpan ||
          !c.spread.includes(c.fastestSpread)) fail();
      for (const key of Object.keys(models)) {
        const sim = c.sim?.[key];
        if (sim!=null && (!samples(sim.start,count) || min(sim.start)!==0 ||
            (sim.span!=null && (!ns(sim.span) || max(sim.start)>sim.span)))) fail();
      }
    }
  }

  // A span is a per-process statistic. Taking the range of a P50 curve
  // instead can hide delays that move from one wave to another.
  function quantile(sorted,p) {
    const x=(sorted.length-1)*p, i=Math.floor(x);
    return sorted[i] + (x-i)*(sorted[Math.ceil(x)]-sorted[i]);
  }
  function node(tag,text,cls) {
    const el=document.createElement(tag);
    if (text!=null) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function choose(id,options,selected,fallback) {
    const select=byId(id);
    select.replaceChildren(...options.map(([v,title])=>new Option(title,v)));
    const has=key=>options.some(([v])=>v===String(key));
    select.value=has(selected)?selected:has(fallback)?fallback:options[0][0];
    return select.value;
  }
  function geometry(cases,key) {
    const values=[...new Set(cases.map(c=>c[key]))].sort((a,b)=>a-b);
    return values.map(n=>[String(n),number(n)]);
  }
  function selectCase(cases,wanted) {
    const modesAvailable=Object.entries(modes).filter(([name])=>cases.some(c=>c.stream===name));
    const stream=choose('stream',modesAvailable,wanted.stream,'default');
    const onStream=cases.filter(c=>c.stream===stream);
    const wg=Number(choose('wg',geometry(onStream,'wg'),wanted.wg,8));
    const size=onStream.filter(c=>c.wg===wg);
    const threads=Number(choose('threads',geometry(size,'threads'),wanted.threads,256));
    const active=size.find(c=>c.threads===threads);
    const ids=Array.from({length:waves(active)},(_,i)=>[String(i),'Wave '+i]);
    choose('wave',[['all','All'],...ids],wanted.wave,'all');
    choose('target',Object.entries(references),wanted.target,'p50');
    return active;
  }
  function saveLink() {
    const url=new URL(location.href);
    for(const id of controls) url.searchParams.set(id,byId(id).value);
    for (const id of ['window','offset']) {
      if (byId('window').value==='all') url.searchParams.delete(id);
      else url.searchParams.set(id,byId(id).value);
    }
    if (hidden.size) url.searchParams.set('hide',[...hidden].join(','));
    else url.searchParams.delete('hide');
    shareURL=url.href;
    // WebKit rate-limits history changes. A shared link must still describe
    // the selected view, even when the address bar cannot be refreshed.
    if (shareURL!==location.href) {
      try { history.replaceState(null,'',url); } catch { /* keep the active view */ }
    }
    byId('copy-result').textContent='';
  }
  function workgroupWindow(c,wanted,update) {
    const sizes=[16,64,256,1024].filter(size=>size<c.wg);
    byId('window-controls').hidden=!sizes.length;
    choose('window',[['all','All WGs'],...sizes.map(s=>[String(s),number(s)+' WGs'])],wanted.window,'all');
    const offset=byId('offset'), prev=byId('previous'), next=byId('next');
    function reset(position) {
      const size=Number(byId('window').value)||c.wg;
      byId('paging').hidden=size===c.wg;
      offset.max=c.wg-size;
      offset.value=Number(position)||0;
      prev.onclick=()=>{offset.value=Number(offset.value)-size;update();};
      next.onclick=()=>{offset.value=Number(offset.value)+size;update();};
    }
    reset(wanted.offset);
    offset.oninput=()=>update(false);
    offset.onchange=saveLink;
    byId('window').onchange=()=>{reset(offset.value);update();};
  }
  function legend(c,target,redraw) {
    const series=[{...StrideCharts.style('hardware',0),label:'MI300X '+references[target]}];
    const row=byId('series');
    const label=node('strong');
    label.append(StrideCharts.key(series[0]),series[0].label);
    row.replaceChildren(label);
    function toggle(id,icon,text) {
      const button=node('button');
      button.append(icon,text);
      button.setAttribute('aria-pressed',String(!hidden.has(id)));
      button.onclick=()=>{
        if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
        button.setAttribute('aria-pressed',String(!hidden.has(id)));
        redraw();
      };
      row.append(button);
    }
    toggle('band',node('span',null,'shade'),'P10–P90');
    for (const [id,name] of Object.entries(models)) {
      if (!c.sim?.[id]) continue;
      const style=StrideCharts.style(id,id==='v583'?1:2);
      series.push({...style,id,label:name,get hidden(){return hidden.has(id);}});
      toggle(id,StrideCharts.key(style),name);
    }
    if (series.length===1) row.append(node('small','Hardware only'));
    return series;
  }
  function starts(c,target,series) {
    plot?.dispose();
    const panels=byId('panels');
    panels.replaceChildren();
    const reference=target==='fastest'?c.fastestStart:c[target];
    const selected=byId('wave').value;
    const ids=selected==='all'?Array.from({length:waves(c)},(_,i)=>i):[Number(selected)];
    const band=!hidden.has('band');
    const shown=series.slice(1).filter(s=>!s.hidden);
    const offset=Number(byId('offset').value);
    const size=Number(byId('window').value)||c.wg;
    byId('previous').disabled=offset===0;
    byId('next').disabled=offset+size>=c.wg;
    const groups=Array.from({length:size},(_,i)=>offset+i);
    let high=0;
    const tables=ids.map(wave=>{
      const card=node('div',null,'panel');
      const canvas=node('canvas');
      canvas.setAttribute('aria-label','Wave '+wave+' start delay by workgroup, ns');
      card.append(node('h3','Wave '+wave),canvas);
      const rows=groups.map(wg=>{
        const i=wg*waves(c)+wave;
        const point=[wg,reference[i]];
        high=Math.max(high,reference[i],band?c.p90[i]:0);
        for(const s of series.slice(1)) {
          const value=c.sim[s.id].start[i];
          if (!s.hidden) high=Math.max(high,value);
          point.push(value);
        }
        if (band) point.push(c.p10[i],c.p90[i]);
        return point;
      });
      if(shown.length) {
        const errors=shown.map(s=>{
          const col=series.indexOf(s)+1;
          const mae=rows.reduce((sum,r)=>sum+Math.abs(r[col]-r[1]),0)/rows.length;
          return s.label+' '+number(mae)+' ns';
        });
        card.append(node('small','MAE · '+errors.join('  /  ')));
      }
      panels.append(card);
      return rows;
    });
    plot=StrideCharts.mount(panels,{
      series, bounds:[0,Math.max(10,high)], band:band?'P10–P90':null,showErrors:false,
      xMin:c.wg===1 ? -0.5 : offset,xMax:c.wg===1 ? 0.5 : offset+size-1,xValues:groups,
      formatX:x=>number(Math.max(0,Math.min(c.wg-1,Math.round(x)))),
      xLabel:'Workgroup ID',yLabel:'Start delay (ns)',
    });
    plot.set(tables,true);
  }

  function histogram(samples,markers,description,readout) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('role','slider');
    svg.setAttribute('tabindex','0');
    svg.setAttribute('aria-label',description);
    svg.setAttribute('viewBox','0 0 400 155');
    function draw(tag,attributes,text) {
      const item=document.createElementNS(svg.namespaceURI,tag);
      for(const [key,val] of Object.entries(attributes)) item.setAttribute(key,val);
      if (text!=null) item.textContent=text;
      svg.append(item);
      return item;
    }
    const upper=Math.max(10,max(samples),max(markers.map(m=>m.value)));
    const lower=Math.min(min(samples),min(markers.map(m=>m.value)));
    // Bin edges align to the 10 ns clock tick. Keep all observations visible.
    const step=Math.max(10,Math.ceil((upper-lower)/250)*10);
    const left=Math.floor(lower/step)*step;
    const bins=new Array(Math.floor((upper-left)/step)+1).fill(0);
    samples.forEach(value=>bins[Math.floor((value-left)/step)]++);
    const right=left+bins.length*step;
    const peak=max(bins);
    const x=value=>38+326*(value-left)/(right-left);
    const y=value=>115-100*value/peak;
    for (const count of new Set([0,Math.round(peak/2),peak])) {
      draw('line',{x1:38,x2:364,y1:y(count),y2:y(count),stroke:'var(--grid)'});
      draw('text',{x:32,y:y(count)+4,'text-anchor':'end'},number(count));
    }
    for (const value of [left,(left+right)/2,right]) {
      draw('text',{x:x(value),y:132,'text-anchor':'middle'},number(value));
    }
    draw('text',{x:201,y:151,'text-anchor':'middle'},'Time (ns)');
    function binLabel(i) {
      const start=left+i*step;
      return number(start)+' to <'+number(start+step)+' ns · '+bins[i]+' of '+samples.length+' launches';
    }
    const cursor=draw('rect',{y:7,width:326/bins.length,height:108,fill:'var(--hover)'});
    let index=0;
    function select(i) {
      index=Math.max(0,Math.min(bins.length-1,i));
      cursor.setAttribute('x',x(left+index*step));
      svg.setAttribute('aria-valuenow',index);
      svg.setAttribute('aria-valuetext',binLabel(index));
      readout.textContent=binLabel(index);
    }
    svg.setAttribute('aria-valuemin',0);
    svg.setAttribute('aria-valuemax',bins.length-1);
    select(Math.floor((markers[0].value-left)/step));
    svg.onpointerup=e=>{
      const local=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      select(Math.floor((local.x-38)/326*bins.length));
    };
    svg.onkeydown=e=>{
      const move={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:bins.length-1};
      if (!Object.hasOwn(move,e.key)) return;
      e.preventDefault();
      select(move[e.key]);
    };
    bins.forEach((count,i)=>{
      if (!count) return;
      draw('rect',{x:x(left+i*step)+1,y:y(count),width:326/bins.length-2,
        height:y(0)-y(count),fill:'var(--hardware)',opacity:.52});
    });
    for(const {s,value} of markers) {
      draw('line',{x1:x(value),x2:x(value),y1:6,y2:115,stroke:'var('+s.tone+')',
        'stroke-width':2.5,'stroke-dasharray':s.dash.join(' ')||'none'});
    }
    return svg;
  }
  function distributions(c,target,series) {
    const panels=byId('distributions');
    panels.replaceChildren();
    for(const key of ['spread','span']) {
      const spread=key==='spread';
      const title=spread?'Start spread':'Kernel span';
      const definition=spread?'Latest first read − earliest first read':'Latest end read − earliest first read';
      const samples=c[key].slice().sort((a,b)=>a-b);
      const ref=target==='fastest' ? (spread?c.fastestSpread:c.fastestSpan) :
        quantile(samples,{p05:.05,p10:.10,p50:.50}[target]);
      const markers=[{s:series[0],value:ref}];
      for(const s of series.slice(1)) {
        const sim=c.sim[s.id];
        const value=spread?max(sim.start):sim.span;
        if (!s.hidden && value!=null) markers.push({s,value});
      }
      const panel=node('div',null,'panel');
      const stats=node('div',null,'stats');
      for(const {s,value} of markers) {
        const stat=node('span',s.label+' '+number(value)+' ns');
        stat.style.color='var('+s.tone+')';
        stats.append(stat);
      }
      const summary=[.1,.5,.9].map(p=>'P'+p*100+' '+number(quantile(samples,p))).join('  ·  ')+' ns';
      const readout=node('output');
      panel.append(node('h3',title),node('p',definition),histogram(samples,markers,title+' · '+summary,readout),
        readout,stats,node('p',summary));
      panels.append(panel);
    }
  }
  function render(cases,wanted) {
    const c=selectCase(cases,wanted);
    const target=byId('target').value;
    byId('sample').textContent=number(c.n)+' independent processes · '+number(waves(c))+
      (waves(c)===1?' wave':' waves')+' per WG · '+number(waves(c)*c.wg)+
      (waves(c)*c.wg===1?' wave':' waves')+' per launch';
    byId('reference').textContent=target==='fastest' ?
      'All waves from the single launch with the shortest kernel span.' :
      references[target]+' across processes at each wave position. Select a point to inspect its timing.';
    const series=legend(c,target,redraw);
    function updateWindow(save=true) {
      if (save) saveLink();
      starts(c,target,series);
    }
    workgroupWindow(c,wanted,updateWindow);
    function redraw() {
      updateWindow();
      distributions(c,target,series);
    }
    redraw();
  }
  async function load() {
    const response=await fetch('studies/single-wave.json',{cache:'no-store'});
    if (!response.ok) throw Error('Single-launch data unavailable');
    const data=await response.json();
    validate(data);
    MemoryKitCatalog.masthead(byId('masthead'),data.date);
    const metadata=['Measured '+data.date];
    if (data.imageSha256) metadata.push('Image SHA-256 '+data.imageSha256);
    for (const [id,label] of Object.entries(models)) {
      if (data.commits?.[id]) metadata.push(label+' '+data.commits[id]);
    }
    byId('provenance').textContent=metadata.join('\n');
    document.querySelector('article').hidden=false;
    render(data.cases,Object.fromEntries(labels));
    byId('load-status').hidden=true;
    for(const id of controls) {
      byId(id).onchange=()=>render(data.cases,Object.fromEntries(
        [...controls,'window','offset'].map(id=>[id,byId(id).value])));
    }
    byId('copy').onclick=async()=>{
      try {
        await navigator.clipboard.writeText(shareURL);
        byId('copy-result').textContent='Link copied';
      } catch {
        byId('copy-result').textContent=shareURL;
      }
    };
    window.addEventListener('resize',()=>plot.draw());
    window.addEventListener('themechange',()=>plot.redrawTheme());
  }
  load().catch(error=>{
    document.querySelector('article').hidden=true;
    if (!byId('masthead').childElementCount) MemoryKitCatalog.masthead(byId('masthead'),'');
    byId('load-status').textContent='Cannot display wave starts. '+error.message;
  });
})();
