// Render option parsing and usage (no Godot needed). The engine suite's
// render-engine-tests.mjs exercises actual Godot rendering.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseViews } from '../godot-render.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),cli=path.join(root,'cli.mjs');
const good={views:[{name:'front',eye:[0,2,20],look:[0,2,0]},{name:'Top_2',eye:[0,40,1],look:[0,0,0],fov:40}]};
assert.deepEqual(parseViews(JSON.stringify(good)).map(v=>[v.name,v.fov]),[['front',60],['Top_2',40]]);
assert.equal(parseViews(JSON.stringify(good.views)).length,2,'a bare array is accepted');
for(const [bad,pattern] of [
  ['{',/invalid JSON/],[{views:[]},/1–200/],[{views:[{name:'../x',eye:[0,0,1],look:[0,0,0]}]},/slug/],
  [{views:[{name:'a',eye:[0,0,1],look:[0,0,0]},{name:'A',eye:[0,0,1],look:[0,0,0]}]},/unique/],
  [{views:[{name:'a',eye:[0,0],look:[0,0,0]}]},/finite/],[{views:[{name:'a',eye:[0,0,0],look:[0,0,0]}]},/must differ/],
  [{views:[{name:'a',eye:[0,0,1],look:[0,0,0],fov:5}]},/10–120/],[{views:[{name:'a',eye:[0,0,1],look:[0,0,0],hide:'Floor_02'}]},/hide/],[{views:[{name:'a',eye:[0,0,1],look:[0,0,0],hide:['']}]},/hide/],[{views:[{name:'a',eye:[0,0,1],look:[0,0,0],size:1}]},/unknown field/]
])assert.throws(()=>parseViews(typeof bad==='string'?bad:JSON.stringify(bad)),pattern);
assert.deepEqual(parseViews(JSON.stringify({views:[{name:'cut',eye:[0,9,1],look:[0,0,0],hide:['Floor_02','*/Roof']}]}))[0].hide,['Floor_02','*/Roof'],'hide patterns pass through');
assert.equal('hide' in parseViews(JSON.stringify({views:[{name:'cut',eye:[0,9,1],look:[0,0,0],hide:[]}]}))[0],false,'an empty hide list is dropped');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'building-render-usage-'));
const run=(args,expected)=>{const r=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:temp,encoding:'utf8',timeout:30000});assert.equal(r.status,expected,r.stdout+r.stderr);return JSON.parse(r.stdout);};
try{
  assert.match(run(['godot-check','--render'],2).error,/requires --out and --assets or building files/);
  // GeminiGame: building files go straight to godot-check; their own options are checked first.
  const two=path.join(root,'examples/twostory.building.json');
  assert.match(run(['godot-check',two,'--assets','x'],2).error,/building files or --assets/);
  assert.match(run(['godot-check',two,'--game-layer','x.json'],2).error,/needs --project/);
  assert.match(run(['godot-check','--assets','x','--profile','generic'],2).error,/apply to building files/);
  for(const t of ['0','3601','1.5'])assert.match(run(['godot-check',two,'--timeout',t],2).error,/--timeout must be an integer from 1 through 3600/);
  const bad=path.join(temp,'bad.building.json');fs.writeFileSync(bad,'{');
  assert.equal(run(['godot-check',bad,'--godot','/nonexistent/godot'],1).ok,false,'an invalid building is reported before Godot runs');
  assert.match(run(['godot-check','--assets','x','--out','y'],2).error,/require --render/);
  assert.match(run(['godot-check','--assets','x','--views','v.json'],2).error,/require --render/);
  assert.match(run(['godot-check','--assets','x','--surface-colors'],2).error,/require --render/);
  fs.mkdirSync(path.join(temp,'exists'));
  run(['export',path.join(root,'examples/twostory.building.json'),'--out','assets'],0);
  assert.match(run(['godot-check','--assets','assets','--render','--out','exists','--godot','/nonexistent/godot'],3).error,/Destination already exists/,'destination is checked before Godot runs');
  // --replace: only a previous render folder (PNGs and renders.json) is replaced, checked before the engine runs.
  fs.mkdirSync(path.join(temp,'renders'));fs.writeFileSync(path.join(temp,'renders','renders.json'),'{}');fs.writeFileSync(path.join(temp,'renders','a.png'),'');
  fs.writeFileSync(path.join(temp,'exists','notes.txt'),'mine');
  assert.match(run(['godot-check','--assets','x','--replace'],2).error,/require --render/);
  assert.match(run(['godot-check','--assets','assets','--render','--out','exists','--replace','--godot','/nonexistent/godot'],3).error,/only replaces a previous render folder/);
  assert.match(run(['godot-check','--assets','assets','--render','--out','renders','--replace','--godot','/nonexistent/godot'],3).error,/Cannot run Godot/,'a render folder passes the destination check');
  assert.equal(fs.readFileSync(path.join(temp,'exists','notes.txt'),'utf8'),'mine');
  fs.writeFileSync(path.join(temp,'bad-views.json'),'{"views":[]}');
  assert.match(run(['godot-check','--assets','assets','--render','--out','new','--views','bad-views.json','--godot','/nonexistent/godot'],2).error,/1–200/,'views are validated before Godot runs');
  assert.equal(fs.existsSync(path.join(temp,'new')),false);
  console.log('PASS render views/usage: view validation, required --assets/--out, protected destination, --replace only for render folders');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
{
  // Display route (feedback: Windows was refused without DISPLAY). Shared by the
  // CLI and the web editor's Render in Godot server route.
  const { displayRoute } = await import('../godot-render.mjs');
  const none=()=>false,xvfb=()=>true;
  assert.equal(displayRoute({platform:'win32',env:{},hasXvfb:none}),'direct');
  assert.equal(displayRoute({platform:'darwin',env:{},hasXvfb:none}),'direct');
  assert.equal(displayRoute({platform:'linux',env:{DISPLAY:':0'},hasXvfb:none}),'direct');
  assert.equal(displayRoute({platform:'linux',env:{WAYLAND_DISPLAY:'wayland-0'},hasXvfb:none}),'direct');
  assert.equal(displayRoute({platform:'linux',env:{},hasXvfb:xvfb}),'xvfb');
  assert.equal(displayRoute({platform:'linux',env:{},hasXvfb:none}),null);
  console.log('PASS render display route: Windows/macOS direct; Linux DISPLAY, WAYLAND_DISPLAY, xvfb-run or none');
}
{
  // Without the canvas backend or a Godot executable, preview explains both options.
  const env={...process.env,CANVAS_MODULE:path.join(os.tmpdir(),'no-such-canvas')};delete env.GODOT_BIN;
  const r=spawnSync(process.execPath,[path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),'cli.mjs'),'preview',path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),'examples/farmhouse.building.json'),'--out',path.join(os.tmpdir(),`never-${process.pid}.png`)],{env,encoding:'utf8'});
  assert.equal(r.status,3);assert.match(r.stdout+r.stderr,/Preview needs @napi-rs\/canvas, or a Godot executable \(--godot PATH or GODOT_BIN\)/);
  console.log('PASS preview without canvas: names the canvas install and the Godot fallback');
}
