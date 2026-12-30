// demos/ in Godot: each demo recipe goes straight into godot-check (building
// file input) with --require-collision, and with the demo game layer against a
// project that holds its res:// files. Core and CLI checks: demos-tests.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),demos=path.join(root,'demos');
if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the demo engine checks');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'demos-engine-'));
const cli=(args,expected=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args,'--json'],{cwd:temp,encoding:'utf8',timeout:600000,maxBuffer:32e6});assert.equal(r.status,expected,r.stdout+r.stderr);return JSON.parse(r.stdout);};
try{
  // A stand-in game project: the layer's res:// files exist (godot-check never loads them).
  const project=path.join(temp,'game');fs.mkdirSync(project);fs.writeFileSync(path.join(project,'project.godot'),'config_version=5\n');
  for(const ref of new Set(fs.readFileSync(path.join(demos,'game.layer.json'),'utf8').match(/res:\/\/[^"]+/g))){const f=path.join(project,ref.slice(6));fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'[gd_resource type="StandardMaterial3D" format=3]\n');}
  const recipes=fs.readdirSync(demos).filter(n=>n.endsWith('.edit.json'));
  for(const name of recipes){
    const out=name.replace('.edit.json','.json');
    cli(['new','--ops',path.join(demos,name),'--out',out,'--warnings-as-errors']);
    const plain=cli(['godot-check',out,'--require-collision']);
    // Every scene the demo exports was checked: the building and each of its door scenes.
    const scenes=cli(['export',out,'--out',`scenes-${out}`]).generated.filter(p=>p.endsWith('.tscn')).length;
    assert.equal(plain.ok,true);assert.ok(scenes>=2&&plain.checks.scenes===scenes&&plain.checks.failures===0,`${name}: ${scenes} scenes, ${JSON.stringify(plain.checks)}`);
    const layered=cli(['godot-check',out,'--game-layer',path.join(demos,'game.layer.json'),'--project',project,'--require-collision']);
    assert.equal(layered.ok,true);assert.equal(layered.checks.scenes,plain.checks.scenes);
  }
  console.log(`PASS demos in Godot: ${recipes.length} demo recipes pass godot-check FILE --require-collision, plain and with the demo game layer`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
