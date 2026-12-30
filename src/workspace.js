// Panel layout of the web editor: the tabs of the right sidebar, any of which can
// be popped out as a floating window, and hiding either sidebar. Layout only; it
// never touches the building. Remembered per browser.
const KEY='building_studio_workspace_v1',NARROW=720,MARGIN=8,MIN_W=240,MIN_H=160;

export function createWorkspace({document,window,storage}){
  const $=s=>document.querySelector(s),root=$('#workspace');
  const panels=new Map([...document.querySelectorAll('[data-panel]')].map(p=>[p.dataset.panel,p]));
  const tabs=new Map([...document.querySelectorAll('[data-panel-tab]')].map(t=>[t.dataset.panelTab,t]));
  const initial=()=>({active:'properties',windows:{},tools:true,dock:true});
  let state=initial(),order=[];
  try{
    const saved=JSON.parse(storage?.getItem(KEY)||'null');
    if(saved&&typeof saved==='object'){
      if(tabs.has(saved.active))state.active=saved.active;
      for(const flag of ['tools','dock'])if(typeof saved[flag]==='boolean')state[flag]=saved[flag];
      for(const [id,w] of Object.entries(saved.windows||{}))if(panels.has(id)&&['x','y','w','h'].every(k=>Number.isFinite(w?.[k])))state.windows[id]={x:w.x,y:w.y,w:w.w,h:w.h};
    }
  }catch{}
  order=Object.keys(state.windows);
  const size=()=>({w:Number(window.innerWidth)||1280,h:Number(window.innerHeight)||800});
  // Phones and narrow windows have no room for floating windows: every panel is a tab there.
  const narrow=()=>size().w<=NARROW;
  const floating=id=>!!state.windows[id]&&!narrow();
  const save=()=>{try{storage?.setItem(KEY,JSON.stringify(state));}catch{}};
  const clamp=w=>{
    const s=size(),width=Math.min(Math.max(MIN_W,w.w),s.w-2*MARGIN),height=Math.min(Math.max(MIN_H,w.h),s.h-2*MARGIN);
    return {w:width,h:height,x:Math.max(MARGIN,Math.min(s.w-width-MARGIN,w.x)),y:Math.max(MARGIN,Math.min(s.h-height-MARGIN,w.y))};
  };
  function render(){
    // Help has no tab; docked (narrow) it shows below the active tab.
    const docked=[...tabs.keys()].filter(id=>!floating(id));
    const active=docked.includes(state.active)?state.active:docked[0];
    for(const [id,panel] of panels){
      const out=floating(id),shown=out||(tabs.has(id)?id===active&&(state.dock||narrow()):!!state.windows[id]);
      panel.hidden=!shown;panel.classList.toggle('floating',out);
      const place=out?clamp(state.windows[id]):null;
      for(const [css,key] of [['left','x'],['top','y'],['width','w'],['height','h']])panel.style[css]=place?`${place[key]}px`:'';
      panel.style.zIndex=out?String(40+order.indexOf(id)):'';
      const button=panel.querySelector('[data-panel-toggle]'),title=panel.getAttribute('aria-label');
      button.textContent=!tabs.has(id)?'Close':out?'Dock':'Pop out';
      button.title=!tabs.has(id)?`Close ${title}`:out?`Put ${title} back in the sidebar`:`Open ${title} in its own window`;
      const header=panel.querySelector('[data-panel-title]');
      if(out){header.setAttribute('tabindex','0');header.setAttribute('aria-label',`${title} window: arrow keys move it, Shift+arrow keys resize it`);}
      else{header.removeAttribute?.('tabindex');header.removeAttribute?.('aria-label');}
    }
    for(const [id,tab] of tabs){
      tab.setAttribute('aria-selected',String(floating(id)||(id===active&&state.dock)));
      tab.classList.toggle('detached',floating(id));
    }
    root.classList.toggle('dock-closed',!narrow()&&(!state.dock||!docked.length));
    root.classList.toggle('tools-closed',!narrow()&&!state.tools);
    $('#toggle-tools-btn').setAttribute('aria-pressed',String(state.tools));
  }
  const update=()=>{render();save();};
  const raise=id=>{if(order.at(-1)===id)return;order=[...order.filter(v=>v!==id),id];render();};
  function show(id){
    if(!panels.has(id))return;
    if(floating(id)){raise(id);return;}
    if(!tabs.has(id)){popOut(id);return;}
    if(state.active===id&&state.dock)return;
    state.active=id;state.dock=true;update();
  }
  function popOut(id){
    const s=size(),n=order.length,help=!tabs.has(id),w=help?360:320,h=Math.min(help?460:520,s.h-120);
    state.windows[id]=clamp({x:s.w-w-(help?420:400)-n*28,y:110+n*28,w,h});
    order=[...order.filter(v=>v!==id),id];
    if(state.active===id)state.active=[...tabs.keys()].find(v=>!state.windows[v])||id;
    update();
    if(help&&narrow())panels.get(id).scrollIntoView?.({block:'nearest'});
  }
  function dock(id){delete state.windows[id];order=order.filter(v=>v!==id);if(tabs.has(id)){state.active=id;state.dock=true;}update();}
  function reset(){state=initial();order=[];update();}

  for(const [id,tab] of tabs){
    tab.addEventListener('click',()=>{
      // Clicking the open tab again folds the sidebar away and gives the plan its room.
      if(!floating(id)&&!narrow()&&state.dock&&tab.getAttribute('aria-selected')==='true'){state.dock=false;update();}
      else show(id);
    });
    tab.addEventListener('keydown',e=>{
      const step={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[e.key];if(!step)return;
      e.preventDefault();const ids=[...tabs.keys()];tabs.get(ids[(ids.indexOf(id)+step+ids.length)%ids.length]).focus();
    });
  }
  for(const [id,panel] of panels){
    const header=panel.querySelector('[data-panel-title]');let drag=null;
    panel.querySelector('[data-panel-toggle]').addEventListener('click',()=>state.windows[id]?dock(id):popOut(id));
    panel.addEventListener('pointerdown',()=>{if(floating(id))raise(id);});
    header.addEventListener('pointerdown',e=>{
      if(!floating(id)||e.button||e.target?.closest?.('button'))return;
      const at=clamp(state.windows[id]);drag={dx:e.clientX-at.x,dy:e.clientY-at.y};header.setPointerCapture?.(e.pointerId);e.preventDefault();header.focus?.({preventScroll:true});
    });
    header.addEventListener('pointermove',e=>{if(!drag)return;state.windows[id]=clamp({...state.windows[id],x:e.clientX-drag.dx,y:e.clientY-drag.dy});render();});
    for(const end of ['pointerup','pointercancel'])header.addEventListener(end,()=>{if(drag){drag=null;save();}});
    header.addEventListener('keydown',e=>{
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!d||!floating(id)||e.target!==header)return;
      e.preventDefault();const w=clamp(state.windows[id]);
      state.windows[id]=clamp(e.shiftKey?{...w,w:w.w+d[0]*20,h:w.h+d[1]*20}:{...w,x:w.x+d[0]*20,y:w.y+d[1]*20});update();
    });
    // The corner grip is the browser's own (CSS resize); keep the size it leaves.
    panel.addEventListener('pointerup',()=>{
      if(!floating(id))return;const r=panel.getBoundingClientRect(),w=state.windows[id];
      if(Math.abs(r.width-w.w)>1||Math.abs(r.height-w.h)>1){state.windows[id]=clamp({...w,w:r.width,h:r.height});update();}
    });
  }
  $('#toggle-tools-btn').addEventListener('click',()=>{state.tools=!state.tools;update();});
  $('#help-btn').addEventListener('click',()=>state.windows.help?dock('help'):popOut('help'));
  $('#reset-layout-btn').addEventListener('click',reset);
  window.addEventListener('resize',render);
  render();
  return {show,popOut,dock,reset,state:()=>structuredClone(state)};
}
