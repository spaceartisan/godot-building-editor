import { floorView, floorElevation, platformStepBoxes, rectValid } from './model.js';
import { analyzeReachability, REACHABILITY_DEFAULTS, WALKER_RADIUS_RANGE } from './reachability.js';
import { isLadder, isStraightFlight, stairEnds, stairPlanLines } from './stair-layouts.js';
import { stairObstacles } from './walk-obstacles.js';

// The walking test: which walks and standing probes a character does in the
// exported building. Godot (qa/walk-buildings.gd) and Unreal (qa/walk-unreal.py)
// follow the same plan, and walkReport() words both results, for the CLI
// (godot-check --walk, unreal-check --walk) and the web editor.
// - Every stair up and down its walking line, every door and empty passage both
//   ways, every platform's steps up and down.
// - A standing probe on every half metre of floor that the route check reaches:
//   there must be floor at the authored height; too little headroom is listed.
// Door leaves are left out of the way (a game opens them). Open ground is not
// exported, so a walk that starts or ends outside gets a pad to stand on.
export const WALKER_DEFAULTS={radius:.3,height:1.8,slope:45,margin:.001,speed:4,step:.25};
export const WALKER_RANGES={radius:WALKER_RADIUS_RANGE,height:{min:.5,max:3},slope:{min:10,max:80},margin:{min:.0001,max:.1}};
const LIMITS={walks:4000,probes:20000};
const FAR=.6, NEAR=.05, STAND=.5;

// Settings from text or numbers; blank fields take the defaults.
export function parseWalker(values={}){
  const walker={...WALKER_DEFAULTS};
  for(const [key,{min,max}] of Object.entries(WALKER_RANGES)){
    const text=String(values[key]??'').trim();if(!text)continue;
    const value=Number(text);
    if(!Number.isFinite(value)||value<min||value>max)throw new Error(`Walker ${key} must be a number from ${min} to ${max}`);
    walker[key]=value;
  }
  if(walker.height<walker.radius*2)throw new Error(`Walker height must be at least twice its radius (${walker.radius*2} m)`);
  return walker;
}

const round=v=>Math.round(v*1e4)/1e4;
export function planWalks(building,settings={}){
  const walker={...WALKER_DEFAULTS,...settings},{radius}=walker;
  const {probe}=analyzeReachability(building,{radius,bodyHeight:walker.height,probe:true});
  const walks=[],skipped=[],probes=[],floors=building.floors||[];
  const near=(fi,p,height)=>probe.at(fi,p.x,p.z).filter(c=>c.terrain||Math.abs(c.height-height)<=REACHABILITY_DEFAULTS.stepHeight+1e-6)[0];
  const obstacles=stairObstacles(building),step=REACHABILITY_DEFAULTS.stepHeight;
  // The farthest standing place along dir from p, between `from` and `to`; the
  // way there has to be clear in plan too. Short of something in the way (a wall
  // behind a stair's foot) it keeps the collision margin and half a cell off it.
  // A handrail, a flight or the filled space beneath one ends the way as well, but
  // only beyond `free`: one closer than that really is in the way, and the walk
  // goes on to run into it.
  const stand=(fi,p,dir,from,to,height,{own=null,free=from}={})=>{
    const places=[],base=floorElevation(building,fi);let blocked=false,open=null;
    for(let d=from;d<=to+1e-6;d+=.05){const q={x:p.x+dir.x*d,z:p.z+dir.z*d},cell=near(fi,q,height);if(!cell){blocked=true;break;}const y=cell.terrain?height:cell.height;
      if(open===null&&obstacles.hit(q,base+y+step,base+y+walker.height,radius+walker.margin,own))open=places.length;
      places.push({...q,d,height:y,terrain:cell.terrain});}
    if(open!==null){const last=places[open-1],place=last&&places.slice(0,open).findLast(q=>q.d<=last.d-walker.margin-.05+1e-6);if(place&&place.d>=free-1e-6)return place;}
    const last=places.at(-1);if(!blocked||!last)return last||null;
    return places.findLast(q=>q.d<=last.d-walker.margin-.05+1e-6)||places[0];
  };
  const add=(name,where,points,startY,endY,{step=true,pads=[],target})=>{
    const path=points.map(p=>[round(p.x),round(p.z)]);
    for(const [suffix,line,from,to] of [[where[0],path,startY,endY],[where[1],path.slice().reverse(),endY,startY]])walks.push({name:`${name}, ${suffix}`,path:line,startY:round(from),endY:round(to),step,pads,target});
  };
  // Ground to stand on, just under the height it stands in for.
  const pad=(p,dir,length,y)=>({x:round(p.x),z:round(p.z),dir:[round(dir.x),round(dir.z)],length:round(length+radius*2),width:round(radius*4),y:round(y-.002)});
  const back=d=>({x:-d.x,z:-d.z});
  floors.forEach((f,fi)=>{
    const view=floorView(building,fi),y=floorElevation(building,fi),floorName=`Floor ${fi+1}`;
    for(const s of view.stairs||[]){
      const label=`${floorName}: ${s.label||s.id}`,target={type:'stair',id:s.id,floorId:f.id};
      if(isLadder(s)){skipped.push({name:label,reason:'a ladder is climbed by the game, not walked',target});continue;}
      if(!floors[fi+1]){skipped.push({name:label,reason:'it has no upper floor',target});continue;}
      let line,down,up;
      if(isStraightFlight(s)){
        up={north:{x:0,z:-1},south:{x:0,z:1},east:{x:1,z:0},west:{x:-1,z:0}}[s.direction]||{x:0,z:-1};down=back(up);
        const half=Number(s.run)/2;line=[{x:s.x-up.x*half,z:s.z-up.z*half},{x:s.x+up.x*half,z:s.z+up.z*half}];
      }else{const ends=stairEnds(s);line=stairPlanLines(s,radius+walker.margin).path;down=back(ends.bottom.dir);up=ends.top.dir;}
      const own={own:s},foot=stand(fi,line[0],down,.15,FAR+radius,0,own),head=stand(fi+1,line.at(-1),up,.15,FAR+radius,0,own);
      if(!foot||!head){skipped.push({name:label,reason:`its ${foot?'upper arrival':'lower entrance'} is blocked in the plan (see the route check)`,target});continue;}
      const upperY=floorElevation(building,fi+1);
      add(label,['up','down'],[foot,...line,head],y+foot.height,upperY+head.height,{step:false,target,
        pads:[...(foot.terrain?[pad(line[0],down,foot.d,y)]:[]),...(head.terrain?[pad(line.at(-1),up,head.d,upperY)]:[])]});
    }
    for(const o of view.openings||[]){
      if(o.type!=='door')continue;
      const w=view.walls.find(q=>q.id===o.wallId);if(!w)continue;
      const dx=w.b.x-w.a.x,dz=w.b.z-w.a.z,length=Math.hypot(dx,dz);if(length<1e-6)continue;
      const label=`${floorName}: ${o.label||o.id}`,target={type:'opening',id:o.id,floorId:f.id},c={x:w.a.x+dx*o.t,z:w.a.z+dz*o.t},n={x:-dz/length,z:dx/length};
      if(Number(o.width)<=radius*2){skipped.push({name:label,reason:`it is ${o.width} m wide, too narrow for a ${radius*2} m wide walker`,target});continue;}
      const reach=Math.max(.02,Number(view.wallThickness)||.18)/2,through={free:reach+radius},a=stand(fi,c,n,reach+NEAR,reach+radius+FAR,0,through),b=stand(fi,c,back(n),reach+NEAR,reach+radius+FAR,0,through);
      if(!a||!b){skipped.push({name:label,reason:'there is no free floor on one side of it in the plan',target});continue;}
      add(label,['one way','the other way'],[a,c,b],y+a.height,y+b.height,{target,pads:[[a,n],[b,back(n)]].filter(([p])=>p.terrain).map(([p,dir])=>pad(c,dir,p.d,y))});
    }
    for(const p of view.platforms||[]){
      if(!rectValid(p)||!platformStepBoxes(p).length)continue;
      const label=`${floorName}: steps of ${p.label||p.id}`,target={type:'platform',id:p.id,floorId:f.id},{edge}=p.steps,treads=platformStepBoxes(p),base=Number(p.steps.base)||0,height=Number(p.height)||0;
      const sign=edge.startsWith('min')?-1:1,out=edge.endsWith('X')?{x:sign,z:0}:{x:0,z:sign},at=edge.endsWith('X')?{x:p[edge],z:treads[0].pos.z}:{x:treads[0].pos.x,z:p[edge]};
      const run=treads.length*.28,first={x:at.x+out.x*run,z:at.z+out.z*run},foot=stand(fi,first,out,.15,FAR+radius,base),deck=stand(fi,at,back(out),.15,FAR+radius,height);
      if(!foot||!deck){skipped.push({name:label,reason:`${foot?'the deck beyond them':'the floor before them'} is blocked in the plan`,target});continue;}
      add(label,['up','down'],[foot,first,at,deck],y+foot.height,y+deck.height,{target,pads:foot.terrain?[pad(first,out,foot.d,y+base)]:[]});
    }
  });
  // Standing probes, thinned out in a very large building. A place beside a
  // change of height (an edge, a tread) is left to the walks.
  if(probe.extent)for(let gap=STAND;;gap*=2){
    probes.length=0;
    floors.forEach((f,fi)=>{
      const y=floorElevation(building,fi),{minX,maxX,minZ,maxZ}=probe.extent;
      for(let z=minZ+gap/2;z<maxZ;z+=gap)for(let x=minX+gap/2;x<maxX;x+=gap)for(const c of probe.at(fi,x,z)){
        if(!c.reached||c.terrain)continue;
        let level=true;
        for(let k=0;k<8&&level;k++){const a=k*Math.PI/4;for(const q of probe.at(fi,x+Math.cos(a)*radius,z+Math.sin(a)*radius))if(q.level===c.level&&(q.terrain||Math.abs(q.height-c.height)>1e-3))level=false;}
        if(level)probes.push([round(x),round(y+c.height),round(z),fi]);
      }
    });
    if(probes.length<=LIMITS.probes){
      if(!probes.length&&floors.length)skipped.push({name:'Places to stand',reason:'the route check reaches no floor from outside (no door, or the way is blocked)'});
      return {version:1,walker,spacing:gap,walks,probes,skipped};
    }
  }
  return {version:1,walker,spacing:STAND,walks,probes,skipped};
}

// The server takes plans from the web page: numbers and sizes only.
export function checkWalkPlan(plan){
  const bad=why=>{throw new Error(`Walk plan: ${why}`);},number=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e6,list=(v,max)=>Array.isArray(v)&&v.length<=max;
  if(!plan||typeof plan!=='object'||plan.version!==1)bad('expected version 1');
  let walker;try{walker=parseWalker(plan.walker);}catch(e){bad(e.message);}
  if(!list(plan.walks,LIMITS.walks)||!list(plan.probes,LIMITS.probes))bad('too many walks or probes');
  const walks=plan.walks.map(w=>{
    if(!list(w?.path,200)||w.path.length<2||!w.path.every(p=>list(p,2)&&p.length===2&&p.every(number))||!number(w.startY)||!number(w.endY)||!list(w.pads,4))bad('invalid walk');
    const pads=w.pads.map(p=>{if(!p||![p.x,p.z,p.y,p.length,p.width].every(number)||!list(p.dir,2)||!p.dir.every(number)||p.dir.length!==2)bad('invalid pad');return {x:p.x,z:p.z,y:p.y,dir:p.dir,length:p.length,width:p.width};});
    return {path:w.path,startY:w.startY,endY:w.endY,step:w.step!==false,pads};
  });
  if(!plan.probes.every(p=>list(p,4)&&p.length===4&&p.every(number)))bad('invalid probe');
  return {version:1,walker,walks,probes:plan.probes};
}

const spot=p=>`(${p.map(v=>Number(v.toFixed(2))).join(', ')})`;
// One wording for both engines. result: {walks:[{ok,at,fell,blocker}],
// missing:[probe index], low:[[probe index, clear height, blocker]]}.
export function walkReport(plan,result){
  if(result.walks?.length!==plan.walks.length)throw new Error(`The engine reported ${result.walks?.length??0} of ${plan.walks.length} walks`);
  const failures=[],lowHeadroom=[],issues=[];
  const fail=(message,target)=>{failures.push(message);issues.push({message,...(target?{target}:{})});};
  result.walks.forEach((w,i)=>{
    if(w.ok)return;const walk=plan.walks[i];
    fail(`${walk.name}: the walker ${w.fell?'fell through':'stopped'} at ${spot(w.at)}${w.blocker&&!w.fell?` against ${w.blocker}`:''}`,walk.target);
  });
  const area=plan.spacing**2,byFloor=indices=>{const m=new Map();for(const i of indices){const fi=plan.probes[i][3];m.set(fi,[...(m.get(fi)||[]),i]);}return m;};
  for(const [fi,list] of byFloor(result.missing||[]))fail(`Floor ${fi+1}: no floor to stand on at ${list.length} of its probes (about ${(list.length*area).toFixed(1)} m²), for example at ${spot(plan.probes[list[0]].slice(0,3))}`);
  const low=new Map((result.low||[]).map(l=>[l[0],l]));
  for(const [fi,list] of byFloor(low.keys())){
    const worst=list.map(i=>low.get(i)).sort((a,b)=>a[1]-b[1])[0];
    lowHeadroom.push(`Floor ${fi+1}: a ${plan.walker.height} m walker cannot stand on about ${(list.length*area).toFixed(1)} m², for example at ${spot(plan.probes[worst[0]].slice(0,3))}: ${worst[1].toFixed(2)} m clear${worst[2]?` (${worst[2]})`:''}`);
  }
  return {ok:!failures.length,walker:plan.walker,walks:plan.walks.length,walked:result.walks.filter(w=>w.ok).length,probes:plan.probes.length,failures,issues,lowHeadroom,skipped:plan.skipped};
}
export const walkSummary=r=>`${r.walked} of ${r.walks} walks finished · ${r.probes} places to stand checked · ${r.failures.length} failures${r.lowHeadroom.length?` · low headroom on ${r.lowHeadroom.length} floor${r.lowHeadroom.length>1?'s':''}`:''}${r.skipped.length?` · ${r.skipped.length} not walked`:''}`;
