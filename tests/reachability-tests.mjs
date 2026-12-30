import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { applyTransaction } from '../src/transactions.js';
import { prepareDocument } from '../src/diagnostics.js';
import { makeEmptyBuilding } from '../src/model.js';
import { analyzeReachability, parseRouteStarts, reachabilityWarnings } from '../src/reachability.js';
import { createEditorHarness } from '../qa/editor-harness.mjs';

// Static route check: open ground -> doors/passages -> stairs -> every floor area.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const blank=(()=>{const b=makeEmptyBuilding();b.floors[0].id='floor_1';return prepareDocument(b).building;})();
const build=(operations,base=blank)=>{const r=applyTransaction(base,{version:1,operations});assert.equal(r.ok,true,JSON.stringify(r.errors));return r.building;};
const room=(floorId,prefix)=>[[-4,-3,4,-3],[4,-3,4,3],[4,3,-4,3],[-4,3,-4,-3]].map(([ax,az,bx,bz],i)=>({op:'wall.add',floorId,id:`${prefix}${i}`,value:{a:{x:ax,z:az},b:{x:bx,z:bz},role:'exterior'}}));
const door=(floorId,id,wallId,at,width=1)=>({op:'opening.add',floorId,id,value:{type:'door',wallId,at,width,height:2.1}});

const sealed=build(room('floor_1','w'));
{
  const r=analyzeReachability(sealed);
  assert.equal(r.ok,false);assert.equal(r.unreachable.length,1);assert.ok(Math.abs(r.unreachable[0].area-40)<3,`room interior ~ (8-0.5)x(6-0.5) minus clearance: ${r.unreachable[0].area}`);
  const open=analyzeReachability(build([door('floor_1','d','w0',{x:0,z:-3})],sealed));
  assert.equal(open.ok,true,JSON.stringify(open.unreachable));assert.equal(open.floors[0].reachedArea,open.floors[0].walkableArea);
  const passage=analyzeReachability(build([{...door('floor_1','d','w0',{x:0,z:-3}),value:{...door('floor_1','d','w0',{x:0,z:-3}).value,doorStyle:'empty'}}],sealed));
  assert.equal(passage.ok,true,'empty passages count as openings');
  const narrow=analyzeReachability(build([door('floor_1','d','w0',{x:0,z:-3},.45)],sealed));
  assert.equal(narrow.ok,false,'a door narrower than the walker diameter does not connect');
  const windowOnly=analyzeReachability(build([{op:'opening.add',floorId:'floor_1',id:'win',value:{type:'window',wallId:'w0',at:{x:0,z:-3},width:1.2,height:1.2}}],sealed));
  assert.equal(windowOnly.ok,false,'windows are not routes');
  console.log('PASS rooms: doors and empty passages connect; sealed rooms, windows and too-narrow doors do not');
}
{
  // Two floors joined by a stair; the upper floor is reachable only through it.
  const twoStory=build([door('floor_1','d','w0',{x:-2,z:-3}),{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},...room('up','u'),
    {op:'stair.add',floorId:'floor_1',id:'s',value:{x:2,z:0.5,width:1.2,run:4,direction:'north'}}],sealed);
  const ok=analyzeReachability(twoStory);
  assert.equal(ok.ok,true,JSON.stringify(ok.unreachable));assert.deepEqual(ok.stairIssues,[]);
  const noStair=analyzeReachability(build([{op:'stair.remove',floorId:'floor_1',id:'s'}],twoStory));
  assert.deepEqual(noStair.unreachable.map(u=>u.floorId),['up']);
  // A wall across the upper arrival blocks the route and is reported on the stair.
  const blocked=analyzeReachability(build([{op:'wall.add',floorId:'up',id:'bar',value:{a:{x:.5,z:-1.8},b:{x:3.5,z:-1.8}}}],twoStory));
  assert.ok(blocked.stairIssues.some(s=>s.stairId==='s'&&s.issue==='upper-arrival-blocked'),JSON.stringify(blocked.stairIssues));
  assert.ok(blocked.unreachable.some(u=>u.floorId==='up'));
  console.log('PASS stairs: link lower entrance to upper arrival; removal and blocked arrivals are reported');
}
{
  // Negative fixture: the supplied castle has no stairs; nothing above ground is reachable.
  const castle=prepareDocument(JSON.parse(fs.readFileSync(path.join(root,'qa/fixtures/castle-review-source.building.json'),'utf8'))).building;
  const r=analyzeReachability(castle);
  assert.deepEqual(r.floors.map(f=>f.reachedArea>0),[true,false,false,false]);
  assert.ok(r.unreachable.some(u=>u.floorIndex===2&&u.regionLabels.includes('Wall walk')));
  // Ravenhold: every labelled room, walk and roof is reached, up its tower spirals too.
  const raven=prepareDocument(JSON.parse(fs.readFileSync(path.join(root,'authoring/ravenhold/output/ravenhold_castle.building.json'),'utf8'))).building;
  const rr=analyzeReachability(raven);
  assert.deepEqual(rr.unreachable,[]);
  // Without its spirals each tower top is cut off, and so is nothing else.
  const flat=structuredClone(raven);for(const f of flat.floors)f.stairs=f.stairs.filter(s=>s.shape!=='spiral');
  const cut=analyzeReachability(flat).unreachable;assert.equal(cut.length,4);assert.ok(cut.every(u=>u.regionLabels.some(l=>/tower top$/.test(l))),JSON.stringify(cut));
  assert.deepEqual(rr.stairIssues,[]);
  console.log('PASS castles: stairless fixture flags every upper level; Ravenhold reaches every room, and no tower top without its spirals');
}
{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-reach-'));
  const run=(args,expected)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,encoding:'utf8',timeout:60000,maxBuffer:32e6});assert.equal(r.status,expected,r.stdout+r.stderr);return JSON.parse(r.stdout);};
  try{
    const fixture=path.join(root,'qa/fixtures/castle-review-source.building.json');
    assert.equal(run(['validate',fixture,'--warnings-as-errors'],0).results[0].warnings.length,0,'without the flag the route check does not run');
    const strict=run(['validate',fixture,'--reachability','--warnings-as-errors'],1);
    assert.ok(strict.results[0].warnings.some(w=>/cannot be reached/.test(w.message)&&w.targets[0].type==='floor'&&typeof w.targets[0].floorId==='string'));
    // Saved reports resolve the floor target (same format as other floor diagnostics).
    run(['validate',fixture,'--reachability','--out','targets.json'],0);
    assert.ok(JSON.parse(fs.readFileSync(path.join(temp,'targets.json'),'utf8')).results[0].warnings.some(w=>/cannot be reached/.test(w.message)&&w.targets?.[0]?.type==='floor'&&w.targets[0].floorId));
    assert.equal(strict.results[0].reachability.ok,false);
    run(['validate',fixture,'--reachability','--out','report.json'],0);
    assert.match(fs.readFileSync(path.join(temp,'report.json'),'utf8'),/cannot be reached/);
    const inspected=run(['inspect',fixture,'--reachability'],0);assert.equal(inspected.results[0].reachability.floors.length,4);
    console.log('PASS CLI --reachability: opt-in warnings, strict failure, saved report and inspect result');
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
{
  // Route start points (Kestrel K4): a sealed interior is checked from inside.
  const starts=parseRouteStarts('0,0',sealed);
  assert.deepEqual(starts,[{x:0,z:0,floorId:'floor_1'}],'floor defaults to the ground floor');
  const r=analyzeReachability(sealed,{starts});
  assert.equal(r.ok,true,JSON.stringify(r.unreachable));assert.equal(r.floors[0].reachedArea,r.floors[0].walkableArea);
  // A start inside a wall is reported, not silently ignored.
  const bad=reachabilityWarnings(sealed,{starts:parseRouteStarts('4,0',sealed)});
  assert.match(bad.warnings[0].message,/route start \(4, 0\) is not on walkable floor/);assert.match(bad.warnings[1].message,/cannot be reached from outside or the route start/);
  // Several starts, explicit floors, and shared parse errors.
  const two=build([{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},...room('up','u')],sealed);
  assert.equal(analyzeReachability(two,{starts:parseRouteStarts('0,0; 1,1,up',two)}).ok,true);
  assert.equal(analyzeReachability(two,{starts:parseRouteStarts('0,0',two)}).ok,false,'the upper floor still needs its own route or start');
  assert.deepEqual(parseRouteStarts('  ',sealed),[]);
  assert.throws(()=>parseRouteStarts('1',sealed),/expected x,z or x,z,floorId/);
  assert.throws(()=>parseRouteStarts('1,2,nope',sealed),/unknown floor ID nope/);
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'route-start-')),'sealed.json');fs.writeFileSync(file,JSON.stringify(sealed));
  const cli=args=>spawnSync(process.execPath,[path.join(root,'cli.mjs'),'validate',file,...args,'--json'],{encoding:'utf8'});
  const out=JSON.parse(cli(['--reachability','--from','0,0','--warnings-as-errors']).stdout);
  assert.equal(out.ok,true);assert.deepEqual(out.results[0].reachability.starts,[{x:0,z:0,floorId:'floor_1',ok:true}]);
  assert.equal(cli(['--from','0,0']).status,2,'--from requires --reachability');
  console.log('PASS route start: sealed interiors from inside, reported bad starts, several floors, CLI --from');
}
{
  // Shaped walls (Kestrel K5): a profile leaning into a corridor narrows it
  // at body height. Corridor walls 1.2 m apart: Standard walls leave 1.02 m;
  // leaning 0.35 m in from each side leaves 0.32 m, less than the walker.
  const corridor=(profiled)=>{
    const ops=[{op:'wall.add',floorId:'floor_1',id:'cn',value:{a:{x:-2,z:-.6},b:{x:2,z:-.6}}},{op:'wall.add',floorId:'floor_1',id:'cs',value:{a:{x:-2,z:.6},b:{x:2,z:.6}}},
      {op:'wall.add',floorId:'floor_1',id:'bn',value:{a:{x:-2,z:-3},b:{x:-2,z:-.6}}},{op:'wall.add',floorId:'floor_1',id:'bs',value:{a:{x:-2,z:.6},b:{x:-2,z:3}}},
      door('floor_1','d','w3',{x:-4,z:0})];
    const b=build(ops,sealed);
    if(profiled){b.wallTypes=[{id:'lean',label:'Lean',stations:[{height:0,offset:0,thickness:.18},{height:.2,offset:.35,thickness:.18},{height:.8,offset:.35,thickness:.18},{height:1,offset:0,thickness:.18}]}];
      Object.assign(b.floors[0].walls.find(w=>w.id==='cn'),{wallTypeId:'lean',inwardSide:'right'});Object.assign(b.floors[0].walls.find(w=>w.id==='cs'),{wallTypeId:'lean',inwardSide:'left'});}
    return analyzeReachability(b);
  };
  assert.equal(corridor(false).ok,true,'Standard corridor walls leave room to pass');
  const narrowed=corridor(true);
  assert.equal(narrowed.ok,false,'inward-leaning profiles block the corridor');
  console.log('PASS profile barriers: inward-leaning shaped walls narrow the route at body height');
}
{
  // Raised platforms (GeminiGame bridge): decks are walked at their own height
  // and reached by their steps or by a deck beside them within one step.
  const deck=(id,minX,maxX,minZ,maxZ,height,more={},floorId='floor_1')=>({op:'platform.add',floorId,id,value:{label:id,minX,maxX,minZ,maxZ,height,kind:'deck',...more}});
  const rail=(id,ax,az,bx,bz,elevation)=>({op:'railing.add',floorId:'floor_1',id,value:{a:{x:ax,z:az},b:{x:bx,z:bz},elevation}});
  const hall=build([door('floor_1','d','w0',{x:0,z:-3})],sealed);
  const check=(ops,options,base=hall)=>{const b=build(ops,base);return {...reachabilityWarnings(b,options),building:b};};
  const raised=r=>r.result.unreachable.flatMap(u=>(u.platforms||[]).map(p=>p.id)).sort(),floors=r=>r.result.unreachable.filter(u=>!u.platforms);

  // A walkway across the whole room, with the only door on one side of it.
  const none=check([deck('walk',-4,4,-.6,.6,.54)]);
  assert.deepEqual(raised(none),['walk']);assert.equal(floors(none).length,1);assert.ok(floors(none)[0].centroid.z>.6,'the floor behind the walkway is cut off');
  assert.match(none.warnings.find(w=>/raised platform/.test(w.message)).message,/walk \(0\.54 m\)\. Give it steps/);
  assert.deepEqual(none.warnings.find(w=>/raised platform/.test(w.message)).targets,[{type:'platform',id:'walk',floorId:'floor_1'}]);
  const up=check([deck('walk',-4,4,-.6,.6,.54,{steps:{edge:'minZ',at:0,width:1.2}})]);
  assert.deepEqual(raised(up),[]);assert.equal(floors(up).length,1,'steps on one side reach the deck, not the floor behind it');
  const over=[deck('near',-4,4,-.6,0,.54,{steps:{edge:'minZ',at:0,width:1.2}}),deck('far',-4,4,0,.6,.54,{steps:{edge:'maxZ',at:1,width:1.2}})];
  assert.deepEqual(check(over).warnings,[],'up one flight, across two touching decks and down the other');
  assert.deepEqual(check(over,{radius:.35}).warnings,[],'also with a wider walker');
  assert.equal(floors(check([...over,rail('bar',-4,0,4,0,.54)])).length,1,'a railing on the deck blocks it');
  assert.deepEqual(check([...over,{op:'wall.add',floorId:'floor_1',id:'low',value:{a:{x:-3.5,z:0},b:{x:3.5,z:0},height:.4}}]).warnings,[],'a wall that ends below the deck does not');

  // The same on an upper floor, whose slab is cut out beneath a platform.
  const two=build([{op:'floor.add-top',id:'up',aboveFloorId:'floor_1'},...room('up','u')],hall),starts=parseRouteStarts('0,-2,up',two);
  assert.deepEqual(check(over.map(o=>({...o,floorId:'up'})),{starts},two).warnings,[]);
  assert.deepEqual(raised(check([deck('walk',-4,4,-.6,.6,.54,{},'up')],{starts},two)),['walk']);
  // Steps up from a neighbouring lower deck.
  assert.deepEqual(check([deck('low',-1,1,0,1.5,.36,{steps:{edge:'minZ'}}),deck('high',-1,1,1.5,2.9,.54)]).warnings,[]);

  // One step (0.25 m) needs no steps; more does.
  for(const [height,ok] of [[.1,true],[.25,true],[.3,false],[-.2,true],[-.5,false]])assert.equal(raised(check([deck('p',-1,1,0,2,height)])).length===0,ok,`platform at ${height} m`);
  // A deck's side holds the walker off: 0.4 m between two decks is too narrow.
  const gap=w=>check([deck('a',-4,-w/2,-.6,.6,.54,{steps:{edge:'minZ'}}),deck('b',w/2,4,-.6,.6,.54,{steps:{edge:'minZ'}})]);
  assert.equal(floors(gap(.4)).length,1);assert.deepEqual(gap(.9).warnings,[]);

  // A mezzanine: walk beneath it, not onto it, and its railing does not block the floor below.
  const tall=build([{op:'floor.update',id:'floor_1',value:{wallHeight:5}}],hall);
  const mezzanine=check([deck('mezz',-4,4,-.6,.6,2.5),rail('edge',-4,-.55,4,-.55,2.5)],{},tall);
  assert.deepEqual(raised(mezzanine),['mezz']);assert.deepEqual(floors(mezzanine),[]);
  assert.equal(floors(check([deck('low',-4,4,-.6,.6,1.5)],{},tall)).length,1,'too low to walk beneath');
  assert.deepEqual(raised(check([deck('mezz',-4,-1,1.5,2.9,1.8,{steps:{edge:'maxX',width:1.2}})],{},tall)),[],'a long flight reaches a high deck');

  // Outside: a porch and its steps down to grade.
  assert.deepEqual(check([deck('stoop',-1,1,-4.5,-3,0,{steps:{edge:'minZ',base:-.54}})]).warnings,[]);
  assert.deepEqual(raised(check([deck('stage',-2,2,5,8,1)])),['stage']);

  // The CLI and the web editor give the same warnings, and the web names the platform.
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-reach-platform-'));
  try{
    const messages=none.warnings.map(w=>w.message);
    for(const [name,b] of [['none',none.building],['over',build(over,hall)]])fs.writeFileSync(path.join(temp,`${name}.json`),JSON.stringify(b));
    const cli=name=>spawnSync(process.execPath,[path.join(root,'cli.mjs'),'validate',`${name}.json`,'--reachability','--warnings-as-errors','--json'],{cwd:temp,encoding:'utf8'});
    const bad=cli('none'),good=cli('over');
    assert.equal(bad.status,1);assert.deepEqual(JSON.parse(bad.stdout).results[0].warnings.map(w=>w.message),messages);
    assert.equal(good.status,0,good.stdout+good.stderr);
    const w=await createEditorHarness(),$w=w.$,items=()=>$w('#validation-results').children.filter(li=>/reached/.test(li.children[0].textContent));
    await w.loadBuildingData(structuredClone(none.building));const toggle=$w('#route-check-toggle');toggle.checked=true;await toggle.dispatch('change');
    assert.deepEqual(items().map(li=>li.children[0].textContent),messages);
    const button=items().find(li=>/raised platform/.test(li.children[0].textContent)).children[1].children[0];assert.match(button.textContent,/platform/i);
    await button.dispatch('click');assert.match($w('#status-text').textContent,/walk/);
    await w.loadBuildingData(build(over,hall));assert.deepEqual(items(),[]);assert.deepEqual(w.errors,[]);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log('PASS raised platforms: steps, touching decks, step height, railings, gaps, mezzanines and grade; CLI and web agree');
}
