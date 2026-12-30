(function () {
  'use strict';
  // Geometry and dash patterns are shared by the canvas and SVG keys.
  const patterns = [
    ['hardware', [], 'M-3,0a3,3 0 1,0 6,0a3,3 0 1,0 -6,0'],
    ['main', [9,5], 'M-3,-3h6v6h-6Z'],
    ['candidate', [8,4], 'M0,-4L4,0L0,4L-4,0Z'],
    ['experiment', [4,8], 'M-3,-3L3,3M-3,3L3,-3'],
  ].map(([name,dash,marker])=>({tone:'--'+name,dash,marker,path:new Path2D(marker)}));
  function style(id,index) {
    const slots = {hardware:0,mi300x:0,main:1,pr534:2,pr540:2,experiment:3,ab:2,ref:3};
    return patterns[Object.hasOwn(slots,id) ? slots[id] : index%patterns.length];
  }
  function key(series) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 32 12');
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('curve-key');
    svg.style.color='var('+series.tone+')';
    // Only local, fixed pattern definitions enter the markup.
    svg.innerHTML='<path d="M0 6H32" stroke-width="2.2" stroke-dasharray="'+series.dash.join(' ')+'"/>'+
      '<path transform="translate(16 6)" stroke-width="1.8" d="'+series.marker+'"/>';
    return svg;
  }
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
    .stride-chart .expand-chart{position:absolute;top:4px;right:4px;display:grid;place-items:center;width:36px;height:32px;padding:0;background:var(--surface);color:var(--accent);border:1px solid var(--border);border-radius:6px;cursor:pointer}
    .stride-chart:has(.expand-chart)>:is(h3,h4,h5,figcaption){padding-right:40px;min-height:30px}
    .expanded-stride{position:fixed;inset:0;box-sizing:border-box;margin:0;border:0;width:100%;max-width:none;height:100%;height:100dvh;max-height:none;background:var(--bg);color:var(--fg);padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));overflow:auto}
    .expanded-stride[open]{display:flex;flex-direction:column;gap:6px}
    .expanded-stride header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:6px}
    .expanded-stride h2{margin:0;font-size:clamp(16px,2.1vw,24px);min-width:0;overflow-wrap:anywhere}
    .expanded-stride header button{padding:6px 12px;cursor:pointer;flex:none}
    .expanded-stride .canvas-host{flex:1;min-height:120px;display:flex}
    .expanded-stride .canvas-host>div{flex:1;min-width:0;position:relative}
    .expanded-stride canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:pan-x pan-y}
    .expanded-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:14px}
    .expanded-legend span{display:inline-flex;gap:6px;align-items:center}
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
    const formatX = config.xLabels ? i=>config.xLabels[i] : (config.formatX || fmt);
    const state = {full:null, zoom:null, data:[], selected:null, drag:null};
    const tools = document.createElement('div');
    tools.className='stride-tools'; tools.innerHTML='<button type="button" aria-label="Zoom in on this row" title="Zoom in on this row">+</button><button type="button" aria-label="Zoom out on this row" title="Zoom out on this row">−</button><button type="button" title="Reset zoom for this row">Reset</button><small></small>';
    strip.before(tools);
    function clearTip() {
      state.selected=null;
      cards.forEach(card=>card.querySelector('.stride-tip').hidden=true);
    }
    // Keep the row's X window linked. Y zoom is a fraction of each panel's range.
    function panelDomain(idx) {
      const [x0,x1,lo,hi]=state.zoom||state.full;
      const [bottom,top]=state.ranges[idx];
      if(!state.zoom)return [x0,x1,bottom,top];
      return [x0,x1,bottom+lo*(top-bottom),bottom+hi*(top-bottom)];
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
      const d=panelDomain(idx),ratio=Math.min(window.devicePixelRatio||1,viewportOnly?2:Infinity);
      const w=rect.width,h=rect.height,l=56,t=12,r=12,b=38,pw=w-l-r,ph=h-t-b;
      const width=Math.round(w*ratio),height=Math.round(h*ratio);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const ctx=canvas.getContext('2d');
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,w,h);
      const x=v=>l+pw*(v-d[0])/(d[1]-d[0]),y=v=>t+ph*(1-(v-d[2])/(d[3]-d[2]));
      const [, , y0, y1]=state.zoom||state.full;
      canvas.coordinates=(px,py)=>[d[0]+clamp((px-l)/pw,0,1)*(d[1]-d[0]),y1-clamp((py-t)/ph,0,1)*(y1-y0)];
      const css=getComputedStyle(canvas);
      const color=token=>css.getPropertyValue(token).trim();
      ctx.font='11px system-ui';ctx.fillStyle=color('--muted');ctx.strokeStyle=color('--grid');ctx.textAlign='right';
      for(const v of ticks(d[2],d[3],4)){
        ctx.beginPath();ctx.moveTo(l,y(v));ctx.lineTo(w-r,y(v));ctx.stroke();
        const scale=Math.abs(v)>=1e6?1e6:Math.abs(v)>=1e3?1e3:1;
        const precision=clamp(Math.ceil(-Math.log10(step(d[3]-d[2],4)/scale))+1,2,8);
        const text=Number((v/scale).toFixed(precision))+(scale===1e6?'M':scale===1e3?'k':'');
        ctx.fillText(text,l-5,y(v)+3,l-22);
      }
      if(config.zeroLine&&d[2]<=0&&d[3]>=0){
        ctx.save();ctx.strokeStyle=color('--muted');ctx.setLineDash([4,3]);
        ctx.beginPath();ctx.moveTo(l,y(0));ctx.lineTo(w-r,y(0));ctx.stroke();ctx.restore();
      }
      ctx.textAlign='center';
      const xTicks=config.xValues?.filter(v=>v>=d[0]&&v<=d[1]) || ticks(d[0],d[1],4);
      const labels=xTicks.map(v=>String(formatX(v)));
      const unit=labels[0]?.match(/ (KiB|MiB|GiB)$/)?.[0];
      const common=unit&&labels.every(label=>label.endsWith(unit));
      const tickLabels=labels.map(label=>common?label.slice(0,-unit.length):label);
      // Keep the endpoints visible and omit overlapping labels, never samples.
      let edge=-Infinity;
      const last=tickLabels.length-1;
      const leftOfLast=last<0?w:Math.min(x(xTicks[last])-ctx.measureText(tickLabels[last]).width/2,w-ctx.measureText(tickLabels[last]).width-1);
      tickLabels.forEach((label,i)=>{
        const half=ctx.measureText(label).width/2;
        const center=Math.min(x(xTicks[i]),w-half-1);
        if(center-half<edge || (i<last && center+half+6>leftOfLast))return;
        ctx.fillText(label,center,h-b+14);
        edge=center+half+6;
      });
      ctx.fillText(common?config.xLabel+' ('+unit.trim()+')':config.xLabel,l+pw/2,h-4,pw);
      ctx.save();ctx.translate(10,t+ph/2);ctx.rotate(-Math.PI/2);ctx.fillText(config.yLabel||'ns / round',0,0,ph+14);ctx.restore();
      ctx.save();ctx.beginPath();ctx.rect(l-5,t-5,pw+10,ph+10);ctx.clip();
      const rows=state.data[idx];
      // Optional lower and upper bounds follow the curve columns on a row.
      if (config.band && rows.length) {
        ctx.save();
        ctx.fillStyle=ctx.strokeStyle=color(config.series[0].tone);
        ctx.globalAlpha=.18;
        ctx.beginPath();
        for (const row of rows) ctx.lineTo(x(row[0]),y(row.at(-2)));
        for (let i=rows.length-1;i>=0;i--) ctx.lineTo(x(rows[i][0]),y(rows[i].at(-1)));
        if (rows.length===1) { ctx.lineWidth=8;ctx.stroke(); }
        else ctx.fill();
        ctx.restore();
      }
      (config.paintOrder||config.series.map((_,i)=>i)).forEach(j=>{
        const s=config.series[j]; if(s.hidden)return;ctx.strokeStyle=ctx.fillStyle=color(s.tone);ctx.lineWidth=2.2;ctx.setLineDash(s.dash);ctx.beginPath();let start=true;
        for(const a of rows){const val=a[j+1];if(!Number.isFinite(val)){start=true;continue}
          if(start)ctx.moveTo(x(a[0]),y(val));else ctx.lineTo(x(a[0]),y(val));start=false;}
        ctx.stroke();ctx.setLineDash([]);
        // Dense sweeps still draw every segment. Avoid covering them with marks.
        const visible=rows.filter(a=>a[0]>=d[0] && a[0]<=d[1] && Number.isFinite(a[j+1]));
        const sparse=visible.length<2 || pw/(visible.length-1)>=12;
        ctx.lineWidth=1.8;
        for (const a of visible) {
          if (sparse) {
            ctx.save();ctx.translate(x(a[0]),y(a[j+1]));ctx.stroke(s.path);ctx.restore();
          } else {
            ctx.beginPath();ctx.arc(x(a[0]),y(a[j+1]),1.25,0,2*Math.PI);ctx.fill();
          }
        }
      });
      if(state.selected?.idx===idx){
        const a=state.selected.row;ctx.strokeStyle=color('--fg');ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x(a[0]),t);ctx.lineTo(x(a[0]),h-b);ctx.stroke();ctx.setLineDash([]);
        config.series.forEach((s,j)=>{if(!s.hidden&&Number.isFinite(a[j+1])){ctx.fillStyle=color(s.tone);ctx.beginPath();ctx.arc(x(a[0]),y(a[j+1]),3,0,Math.PI*2);ctx.fill();}});
      }
      if(state.drag?.idx===idx){const a=state.drag;ctx.fillStyle=color('--brush');ctx.fillRect(a.x,a.y,a.xx-a.x,a.yy-a.y);}
      ctx.restore();
      canvas.dataset.yDomain=[d[2],d[3]].join(',');canvas.dataset.xDomain=[d[0],d[1]].join(',');
    }
    function draw(){
      if(!state.full)return;
      const d=state.zoom||state.full;
      // Category indices have no physical meaning between plotted samples.
      const visible=config.xLabels && config.xValues.filter(x=>x>=d[0] && x<=d[1]);
      const range=visible ? visible.map(formatX).join(', ') : formatX(d[0])+'–'+formatX(d[1]);
      tools.lastChild.textContent=config.xLabel+' '+range+' · '+(config.yLabel||'ns / round')+(cards.length===1?' '+boundsText(...panelDomain(0).slice(2)):'');
      cards.forEach(render);
    }
    function point(card,idx,px,py){
      const canvas=card.querySelector('canvas');if(!canvas.coordinates)return;
      const x=canvas.coordinates(px,py)[0],d=state.zoom||state.full;
      const row=state.data[idx].reduce((best,a)=>a[0]<d[0]||a[0]>d[1]||best&&Math.abs(best[0]-x)<=Math.abs(a[0]-x)?best:a,null);
      if(!row)return;
      clearTip();state.selected={idx,row};
      const tip=card.querySelector('.stride-tip');tip.textContent=[config.xLabel+' '+formatX(row[0]),...config.series.flatMap((s,j)=>s.hidden||!Number.isFinite(row[j+1])?[]:[s.label+'  '+(config.formatValue?config.formatValue(row,j):fmt(row[j+1]))])].join('\n');
      if (config.band) tip.textContent+='\n'+config.band+'  '+boundsText(row.at(-2),row.at(-1));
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
        if(series.hidden || !state.data[idx].some(row=>Number.isFinite(row[i+1])))return;
        const label=document.createElement('span');
        label.append(key(series),series.label);
        legend.append(label);
      });
      if (config.band) {
        const range=document.createElement('span');
        range.textContent='Shading · '+config.band;
        range.style.color='var('+config.series[0].tone+')';
        legend.append(range);
      }
      document.body.append(dialog);
      dialog.showModal();
      const host=dialog.querySelector('.canvas-host');
      const chart=mount(host,{...config,inDialog:true});
      expanded={idx,chart,dialog};
      chart.set([state.data[idx]],false,panelDomain(idx));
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
      state.data=data;
      if (!config.inDialog && config.showErrors !== false) cards.forEach((card, i) => {
        const rows = data[i] || [];
        let note = card.querySelector('small');
        if (!note) { note = document.createElement('small'); card.append(note); }
        note.style.whiteSpace = 'pre-line';
        note.textContent = config.series.flatMap((series, j) => {
          const count = rows.filter(row => Number.isFinite(row[j + 1])).length;
          if (!count) return [];
          const label = series.label.split(' · ')[0] + ' ' + count + '/' + rows.length;
          if (j === 0) return label;
          const timing = config.errorMetric === 'symmetric-time';
          const errors = rows.flatMap(row => {
            const reference = row[1], simulated = row[j + 1];
            if (!Number.isFinite(reference) || !Number.isFinite(simulated)) return [];
            const denominator = timing ? Math.min(reference, simulated) : Math.abs(reference);
            return denominator > 0 ? [Math.abs(simulated - reference) / denominator * 100] : [];
          });
          const meanLabel = timing ? (config.ui.meanSymmetricError || 'Mean symmetric error') : config.ui.meanRelativeError;
          if (!errors.length) return label + ' · '+meanLabel+' — · '+config.ui.maxError+' —';
          const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
          const max = Math.max(...errors);
          return label + ' · '+meanLabel+' ' + mean.toFixed(1) +
            '% · '+config.ui.maxError+' ' + max.toFixed(1) + '%';
        }).join('\n');
      });
      state.full=[domain?.[0]??config.xMin,domain?.[1]??config.xMax,0,1];
      const rangeFor=rows=>{
        if(domain)return domain.slice(2);
        let ymin=0,ymax=0;
        for(const row of rows)config.series.forEach((series,j)=>{
          const y=row[j+1];
          if(series.hidden||!Number.isFinite(y))return;
          ymin=Math.min(ymin,y);
          ymax=Math.max(ymax,y);
        });
        if(config.bounds){ymin=Math.min(ymin,config.bounds[0]);ymax=Math.max(ymax,config.bounds[1]);}
        if(config.band)for(const row of rows){ymin=Math.min(ymin,row.at(-2));ymax=Math.max(ymax,row.at(-1));}
        if(ymin===ymax)return [0,1];
        const unit=step(ymax-ymin,4);
        return [Math.floor(ymin/unit)*unit,Math.ceil(ymax/unit)*unit];
      };
      if (config.pairedY && !domain) {
        // A full-screen chart inherits its parent pair's current zoom domain.
        state.ranges=[];
        for (let i=0; i<data.length; i+=2) {
          const range=rangeFor(data[i].concat(data[i+1]));
          state.ranges.push(range,range);
        }
      } else state.ranges=data.map(rangeFor);
      draw();
      if(expanded)expanded.chart.set([data[expanded.idx]],reset,panelDomain(expanded.idx));
    },draw,redrawTheme(){draw();expanded?.chart.draw();},dispose() {
      expanded?.dialog.close();
      for (const card of cards) {
        const canvas = card.querySelector('canvas');
        if (observer) observer.unobserve(canvas); painters.delete(canvas); release(canvas);
      }
      tools.remove();
    }};

  }
  window.StrideCharts={mount,style,key};
})();
