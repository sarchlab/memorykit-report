(function () {
  'use strict';
  const palette = ['#B17A12','#10806F','#808890','#A24D46','#5969AE'];
  const fmt = (n) => Number.isFinite(n) ? (Math.abs(n)<0.005?0:n).toLocaleString('en-US',{maximumFractionDigits:2}) : '—';
  function step(span, count) {
    const raw = span / count, power = 10 ** Math.floor(Math.log10(raw));
    return ([1,2,2.5,5,10].find(x => x >= raw/power) || 10) * power;
  }
  function ticks(lo, hi, count) {
    const inc = step(hi-lo,count), list = [];
    for(let t=Math.ceil(lo/inc-1e-8)*inc;t<=hi+1e-8;t+=inc) list.push(t);
    return list;
  }
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const boundsText = (a,b) => fmt(a)+'–'+fmt(b);
  const styles=document.createElement('style');
  styles.textContent=`
    .stride-chart .expand-chart{position:absolute;top:4px;right:4px;display:grid;place-items:center;width:36px;height:32px;padding:0;background:white;color:#23574a;border:1px solid #c8d4cc;border-radius:6px;cursor:pointer}
    .stride-chart:has(.expand-chart)>:is(h3,h4,h5,figcaption){padding-right:40px;min-height:30px}
    .expanded-stride{position:fixed;inset:0;box-sizing:border-box;margin:0;border:0;width:100%;max-width:none;height:100%;height:100dvh;max-height:none;background:white;color:#18292a;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));overflow:auto}
    .expanded-stride[open]{display:flex;flex-direction:column;gap:6px}
    .expanded-stride header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:6px}
    .expanded-stride h2{margin:0;font-size:clamp(16px,2.1vw,24px);min-width:0;overflow-wrap:anywhere}
    .expanded-stride header button{padding:6px 12px;cursor:pointer;flex:none}
    .expanded-stride .canvas-host{flex:1;min-height:120px;display:flex}
    .expanded-stride .canvas-host>div{flex:1;min-width:0;position:relative}
    .expanded-stride canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:pan-x pan-y}
    .expanded-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:14px}
    .expanded-legend span::before{content:'';display:inline-block;width:1rem;height:3px;vertical-align:middle;margin-right:5px;background:var(--curve)}
    body:has(dialog.expanded-stride[open]){overflow:hidden}
  `;
  document.head.append(styles);
  // Opt in on long reports. Keep DOM and zoom state for every panel, but
  // only retain backing stores for the viewport plus a short scroll margin.
  const viewportOnly = document.currentScript?.hasAttribute('data-viewport') && 'IntersectionObserver' in window;
  const painters = new WeakMap();
  function release(canvas) {
    canvas.width = 0;
    canvas.height = 0;
    delete canvas.coordinates;
  }
  const observer = viewportOnly && new IntersectionObserver(entries => {
    for (const entry of entries) {
      const canvas = entry.target, item = painters.get(canvas);
      if (!item) continue;
      item.active = entry.isIntersecting;
      if (item.active) item.paint();
      else release(canvas);
    }
  }, {rootMargin:'420px 80px'});
  function mount(strip, config) {
    let expanded;
    const cards = Array.from(strip.children);
    const formatX = config.formatX || fmt;
    const state = {full:null, zoom:null, data:[], selected:null, drag:null};
    const tools = document.createElement('div');
    tools.className='stride-tools'; tools.innerHTML='<button type="button" aria-label="Zoom in on this row" title="Zoom in on this row">+</button><button type="button" aria-label="Zoom out on this row" title="Zoom out on this row">−</button><button type="button" title="Reset zoom for this row">Reset</button><small></small>';
    strip.before(tools);
    function clearTip() {
      state.selected=null;
      cards.forEach(card=>card.querySelector('.stride-tip').hidden=true);
    }
    function zoom(domain) {
      const f=state.full;
      if(!f)return;
      if(domain) {
        domain=domain.map((v,i)=>clamp(v,i<2?f[0]:f[2],i<2?f[1]:f[3]));
        if(domain[1]-domain[0]<(f[1]-f[0])/500||domain[3]-domain[2]<(f[3]-f[2])/500)return;
      }
      state.zoom=domain;clearTip();draw();
    }
    function scale(factor,center) {
      if(!state.full)return;
      const d=state.zoom||state.full,c=center||[(d[0]+d[1])/2,(d[2]+d[3])/2];
      zoom(d.map((v,i)=>c[i<2?0:1]+(v-c[i<2?0:1])*factor));
    }
    const buttons=tools.querySelectorAll('button');
    buttons[0].onclick=()=>scale(0.65);buttons[1].onclick=()=>scale(1/0.65);buttons[2].onclick=()=>zoom(null);
    function render(card,idx) {
      const canvas=card.querySelector('canvas');
      if (observer && !config.inDialog && !painters.get(canvas)?.active) return;
      const rect=canvas.getBoundingClientRect();
      if(!rect.width||!state.data[idx])return;
      const d=state.zoom||state.full,ratio=Math.min(window.devicePixelRatio||1,viewportOnly?2:Infinity);
      const w=rect.width,h=rect.height,l=42,t=12,r=12,b=38,pw=w-l-r,ph=h-t-b;
      const width=Math.round(w*ratio),height=Math.round(h*ratio);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const ctx=canvas.getContext('2d');
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,w,h);
      const x=v=>l+pw*(v-d[0])/(d[1]-d[0]),y=v=>t+ph*(1-(v-d[2])/(d[3]-d[2]));
      canvas.coordinates=(px,py)=>[d[0]+clamp((px-l)/pw,0,1)*(d[1]-d[0]),d[3]-clamp((py-t)/ph,0,1)*(d[3]-d[2])];
      const dark=matchMedia('(prefers-color-scheme:dark)').matches&&config.darkAuto;
      ctx.font='11px system-ui';ctx.fillStyle=dark?'#cdd8d3':'#50605c';ctx.strokeStyle=dark?'#43564c':'#dee5e1';ctx.textAlign='right';
      for(const v of ticks(d[2],d[3],4)){
        ctx.beginPath();ctx.moveTo(l,y(v));ctx.lineTo(w-r,y(v));ctx.stroke();ctx.fillText(Math.abs(v)>=1000?fmt(v/1000)+'k':fmt(v),l-5,y(v)+3);
      }
      ctx.textAlign='center';
      for(const v of ticks(d[0],d[1],4))ctx.fillText(formatX(v),x(v),h-b+14);
      ctx.fillText(config.xLabel,l+pw/2,h-4);
      ctx.save();ctx.translate(10,t+ph/2);ctx.rotate(-Math.PI/2);ctx.fillText(config.yLabel||'ns / round',0,0);ctx.restore();
      ctx.save();ctx.beginPath();ctx.rect(l,t,pw,ph);ctx.clip();
      const rows=state.data[idx];
      (config.paintOrder||config.series.map((_,i)=>i)).forEach(j=>{
        const s=config.series[j]; if(s.hidden)return;ctx.strokeStyle=ctx.fillStyle=s.color||palette[j];ctx.lineWidth=s.width||1.55;ctx.setLineDash(s.dash||[]);ctx.beginPath();let start=true;
        for(const a of rows){const val=a[j+1];if(!Number.isFinite(val)){start=true;continue}
          if(start)ctx.moveTo(x(a[0]),y(val));else ctx.lineTo(x(a[0]),y(val));start=false;}
        ctx.stroke();ctx.setLineDash([]);
        if(s.markers)for(const a of rows)if(Number.isFinite(a[j+1])&&a[0]>=d[0]&&a[0]<=d[1]){
          ctx.beginPath();ctx.arc(x(a[0]),y(a[j+1]),1.65,0,2*Math.PI);ctx.fill();}
      });
      if(state.selected?.idx===idx){
        const a=state.selected.row;ctx.strokeStyle=dark?'#fff':'#213a33';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x(a[0]),t);ctx.lineTo(x(a[0]),h-b);ctx.stroke();ctx.setLineDash([]);
        config.series.forEach((s,j)=>{if(!s.hidden&&Number.isFinite(a[j+1])){ctx.fillStyle=s.color||palette[j];ctx.beginPath();ctx.arc(x(a[0]),y(a[j+1]),3,0,Math.PI*2);ctx.fill();}});
      }
      if(state.drag?.idx===idx){const a=state.drag;ctx.fillStyle='rgba(38,123,108,.18)';ctx.fillRect(a.x,a.y,a.xx-a.x,a.yy-a.y);}
      ctx.restore();
      canvas.dataset.yDomain=[d[2],d[3]].join(',');canvas.dataset.xDomain=[d[0],d[1]].join(',');
    }
    function draw(){
      if(!state.full)return;
      const d=state.zoom||state.full;
      tools.lastChild.textContent=config.xLabel+' '+formatX(d[0])+'–'+formatX(d[1])+' · '+(config.yLabel||'ns / round')+' '+boundsText(d[2],d[3]);
      cards.forEach(render);
    }
    function point(card,idx,px,py){
      const canvas=card.querySelector('canvas');if(!canvas.coordinates)return;
      const x=canvas.coordinates(px,py)[0],d=state.zoom||state.full;
      const row=state.data[idx].reduce((best,a)=>a[0]<d[0]||a[0]>d[1]||best&&Math.abs(best[0]-x)<=Math.abs(a[0]-x)?best:a,null);
      if(!row)return;
      clearTip();state.selected={idx,row};
      const tip=card.querySelector('.stride-tip');tip.textContent=[config.xLabel+' '+formatX(row[0]),...config.series.flatMap((s,j)=>s.hidden?[]:[s.label+'  '+(config.formatValue?config.formatValue(row,j):fmt(row[j+1]))])].join('\n');
      tip.hidden=false;tip.style.left=clamp(px+8,3,card.clientWidth-tip.offsetWidth-3)+'px';
      tip.style.top=clamp(canvas.offsetTop+py-tip.offsetHeight-8,0,card.clientHeight-tip.offsetHeight-2)+'px';draw();
    }
    function openExpanded(card,idx,opener){
      const dialog=document.createElement('dialog');
      dialog.className='expanded-stride';
      dialog.innerHTML='<header><h2></h2><button type="button" autofocus>Close</button></header><div class="expanded-legend"></div><div class="canvas-host"><div><canvas></canvas></div></div>';
      const heading=card.querySelector('h3,h4,h5,figcaption')?.textContent.trim();
      const context=[strip.closest('section')?.querySelector('h2')?.textContent,tools.previousElementSibling?.matches('h3,h4')?tools.previousElementSibling.textContent:'',heading].filter(Boolean);
      const title=context.join(' · ')||card.querySelector('canvas').getAttribute('aria-label')||'Chart';
      dialog.querySelector('h2').textContent=title;
      dialog.setAttribute('aria-label',title);
      dialog.querySelector('canvas').setAttribute('aria-label',title);
      const legend=dialog.querySelector('.expanded-legend');
      config.series.forEach((series,i)=>{
        if(series.hidden)return;
        const label=document.createElement('span');
        label.textContent=series.label;
        label.style.setProperty('--curve',series.color||palette[i]);
        legend.append(label);
      });
      document.body.append(dialog);
      dialog.showModal();
      const host=dialog.querySelector('.canvas-host');
      const chart=mount(host,{...config,inDialog:true});
      expanded={idx,chart};
      chart.set([state.data[idx]],false,state.zoom||state.full);
      const observer=new ResizeObserver(()=>chart.draw());
      observer.observe(host);
      dialog.querySelector('header button').onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>{
        observer.disconnect();expanded=null;release(dialog.querySelector('canvas'));dialog.remove();opener.focus({preventScroll:true});
      },{once:true});
    }
    cards.forEach((card,idx)=>{
      card.classList.add('stride-chart');const canvas=card.querySelector('canvas');
      if (observer && !config.inDialog) {
        release(canvas);
        painters.set(canvas, { active:false, paint:()=>{if(state.full)render(card,idx);} });
        observer.observe(canvas);
      }
      if(!config.inDialog){
        const button=document.createElement('button');
        button.type='button';button.className='expand-chart';button.title='View full screen';
        button.setAttribute('aria-label','View full screen: '+(canvas.getAttribute('aria-label')||card.querySelector('h4,h5')?.textContent||'Chart'));
        button.setAttribute('aria-haspopup','dialog');
        button.innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4"/></svg>';
        button.onclick=()=>{if(state.full)openExpanded(card,idx,button)};
        card.append(button);
      }
      const tip=document.createElement('output');tip.className='stride-tip';tip.hidden=true;card.append(tip);
      const pos=e=>{const rect=canvas.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top]};
      canvas.onpointermove=e=>{const [px,py]=pos(e);
        if(state.drag?.idx===idx){state.drag.xx=px;state.drag.yy=py;draw();}
        else if(e.pointerType!=='touch')point(card,idx,px,py);};
      canvas.onpointerdown=e=>{if(e.button!==0)return;const [px,py]=pos(e);
        if(e.pointerType==='touch')return;canvas.setPointerCapture(e.pointerId);state.drag={idx,x:px,y:py,xx:px,yy:py};};
      canvas.onpointerup=e=>{if(!canvas.coordinates)return;const [px,py]=pos(e),a=state.drag;state.drag=null;
        if(a?.idx===idx&&Math.abs(px-a.x)>8&&Math.abs(py-a.y)>8){const [x,y]=canvas.coordinates(px,py),[xx,yy]=canvas.coordinates(a.x,a.y);zoom([Math.min(x,xx),Math.max(x,xx),Math.min(y,yy),Math.max(y,yy)]);}
        else point(card,idx,px,py);};
      canvas.onpointercancel=()=>{state.drag=null;clearTip();draw();};
      canvas.onpointerleave=e=>{if(!state.drag&&e.pointerType!=='touch'){clearTip();draw();}};
      canvas.ondblclick=()=>zoom(null);
      canvas.addEventListener('wheel',e=>{if((e.ctrlKey||e.metaKey)&&canvas.coordinates){e.preventDefault();scale(e.deltaY>0?1.2:1/1.2,canvas.coordinates(...pos(e)));}},{passive:false});
    });
    return {set(data, reset=false, domain=null) {
      if(reset){state.zoom=null;clearTip();}
      state.data=data;let ymin=0,ymax=0;
      if (!config.inDialog) cards.forEach((card, i) => {
        const rows = data[i] || [];
        let note = card.querySelector('small');
        if (!note) { note = document.createElement('small'); card.append(note); }
        note.style.whiteSpace = 'pre-line';
        note.textContent = config.series.map((series, j) => {
          const count = rows.filter(row => Number.isFinite(row[j + 1])).length;
          const label = series.label.split(' · ')[0] + ' ' + count + '/' + rows.length;
          if (j === 0) return label;
          const errors = rows.filter(row => Number.isFinite(row[1]) && row[1] !== 0 &&
            Number.isFinite(row[j + 1])).map(row =>
              Math.abs(row[j + 1] - row[1]) / Math.abs(row[1]) * 100);
          if (!errors.length) return label + ' · '+config.ui.meanRelativeError+' — · '+config.ui.maxError+' —';
          const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
          const max = Math.max(...errors);
          return label + ' · '+config.ui.meanRelativeError+' ' + mean.toFixed(1) +
            '% · '+config.ui.maxError+' ' + max.toFixed(1) + '%';
        }).join('\n');
      });
      for(const rows of data)for(const a of rows)for(let j=0;j<config.series.length;j++){const y=a[j+1];if(!config.series[j].hidden&&Number.isFinite(y)){ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}}
      if(config.bounds){ymin=Math.min(ymin,config.bounds[0]);ymax=Math.max(ymax,config.bounds[1]);}
      const unit=step(Math.max(ymax-ymin,1),4);
      state.full=domain||[config.xMin,config.xMax,Math.floor(ymin/unit)*unit,Math.max(unit,Math.ceil(ymax/unit)*unit)];
      draw();
      if(expanded)expanded.chart.set([data[expanded.idx]],reset,state.zoom||state.full);
    },draw,dispose() {
      for (const card of cards) {
        const canvas = card.querySelector('canvas');
        if (observer) observer.unobserve(canvas); painters.delete(canvas); release(canvas);
      }
      tools.remove();
    }};

  }
  window.StrideCharts={mount};
})();
