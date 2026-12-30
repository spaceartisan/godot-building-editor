// Compiled feedback in Godot: physics rays through stacked openings and the
// band between them, steps down to grade, main_entrance metadata, and
// godot-check --project on game-layer exports (an elevator on its own layer too).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {elevatorRecipe} from '../qa/elevator-fixture.mjs';
import {shopRecipe} from '../qa/compiled-feedback-fixture.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.env.GODOT_BIN)throw new Error('Set GODOT_BIN for the compiled feedback checks');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'compiled-feedback-engine-')),project=path.join(temp,'game');
const cli=(args,status=0)=>{const r=spawnSync(process.execPath,[path.join(root,'cli.mjs'),...args],{cwd:temp,encoding:'utf8',timeout:300000,maxBuffer:64e6});assert.equal(r.status,status,r.stdout+r.stderr);return r.stdout;};
const write=(name,text)=>{const f=path.join(temp,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);};
try{
  write('game/project.godot','config_version=5\n[application]\nconfig/name="Compiled feedback checks"\n');
  write('game/wood.tres','[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\n');
  // The check must not run the game's code: this script would end the run.
  write('game/door.gd','extends Node3D\nfunc _init() -> void:\n\tOS.crash("game code ran")\n');
  write('game/parts.tscn','[gd_scene format=3]\n\n[node name="Parts" type="Node3D"]\n');
  const layer={version:1,materials:{Door:'res://wood.tres',OutsideFaces:'res://wood.tres'},nodeMaterials:[{part:'platform',material:'res://wood.tres'}],scripts:{door:'res://door.gd'},doorChildren:[{name:'Parts',scene:'res://parts.tscn'}],
    collision:[{part:'exterior_wall',layer:2},{part:'elevator_car',layer:32},{part:'elevator_door',layer:32},{part:'elevator_shaft',layer:2}]};
  write('layer.json',JSON.stringify(layer));write('shop.edit.json',JSON.stringify({version:1,operations:shopRecipe}));
  cli(['new','--ops','shop.edit.json','--out','shop.json','--warnings-as-errors']);cli(['export','shop.json','--out','game/plain']);cli(['export','shop.json','--out','layered','--game-layer','layer.json']);
  const scene=fs.readdirSync(path.join(project,'plain')).find(f=>f.endsWith('.tscn')&&!/door/.test(f));
  write('game/check.gd',`extends SceneTree
func _initialize() -> void:
	_run.call_deferred()
func _hit(space: PhysicsDirectSpaceState3D, from: Vector3, to: Vector3) -> Variant:
	var hit := space.intersect_ray(PhysicsRayQueryParameters3D.create(from, to))
	return [hit.position.x, hit.position.y, hit.position.z] if hit else null
func _run() -> void:
	var house: Node3D = (load("res://plain/${scene}") as PackedScene).instantiate()
	root.add_child(house)
	# The window frames and doors have their own collision; only the wall's openings matter here.
	for node in house.find_children("*", "CollisionShape3D", true, false):
		if str(node.name).begins_with("Window") or str(node.get_path()).contains("/Doors/"):
			node.disabled = true
	await physics_frame
	await physics_frame
	var space := house.get_world_3d().direct_space_state
	var report := {"wall": {}, "steps": []}
	# Straight through the south wall (z = 4) from outside, at heights above the floor (0.7 m up).
	for probe in [["door", -0.5, 1.0], ["band", -0.5, 2.5], ["window_west", -0.5, 3.2], ["window_east", 0.5, 3.2], ["between", 0.0, 3.2], ["above", -0.5, 3.95], ["beside", 1.0, 1.0]]:
		report["wall"][probe[0]] = _hit(space, Vector3(probe[1], 0.7 + probe[2], 4.15), Vector3(probe[1], 0.7 + probe[2], 3))
	# Down onto the deck, each step, and past the last one.
	for z in [5.0, 5.64, 5.92, 6.2, 6.6]:
		report["steps"].append(_hit(space, Vector3(0, 2, z), Vector3(0, -1, z)))
	var marked := house.find_children("*", "Node3D", true, false).filter(func(n): return n.get_meta("main_entrance", false) == true)
	report["main"] = marked.map(func(n): return str(house.get_path_to(n)))
	print("COMPILED_FEEDBACK " + JSON.stringify(report))
	quit(0)
`);
  const r=spawnSync(process.env.GODOT_BIN,['--headless','--path',project,'--script','check.gd'],{encoding:'utf8',timeout:120000});
  const line=(r.stdout||'').split('\n').find(l=>l.startsWith('COMPILED_FEEDBACK '));assert.ok(line,r.stdout+r.stderr);
  const c=JSON.parse(line.slice('COMPILED_FEEDBACK '.length));
  for(const open of ['door','window_west','window_east'])assert.equal(c.wall[open],null,`${open} is a hole`);
  for(const solid of ['band','between','above','beside'])assert.ok(c.wall[solid]&&Math.abs(c.wall[solid][2]-4.09)<.01,`${solid} is wall: ${JSON.stringify(c.wall[solid])}`);
  const tops=c.steps.map(p=>p&&Math.round(p[1]*1000)/1000);assert.deepEqual(tops,[.7,.525,.35,.175,null],'three risers from the deck to the ground at 0');
  assert.deepEqual(c.main.sort(),['Floor_01/Geometry/Doors/Door_001_Shop_door','Floor_01/Openings/Door_001_Shop_door']);
  console.log('PASS stacked openings, steps down to grade and main_entrance in Godot: rays pass the door and both windows, hit the wall between them, and land on each step');

  // --project: pass on the game-layer export, fail without it and on a missing file.
  const ok=JSON.parse(cli(['godot-check','--assets','layered','--project','game','--require-collision','--json']));
  assert.equal(ok.checks.failures,0);assert.deepEqual(ok.preflight.projectResources,['res://door.gd','res://parts.tscn','res://wood.tres']);
  write('lift.edit.json',JSON.stringify({version:1,operations:elevatorRecipe}));cli(['new','--ops','lift.edit.json','--out','tower.json']);
  cli(['export','tower.json','--out','tower','--game-layer','layer.json']);
  const tower=JSON.parse(cli(['godot-check','--assets','tower','--project','game','--json']));
  assert.ok(tower.checks.elevators>0&&tower.checks.physicsRays>0&&tower.checks.failures===0,'elevator probes see cars and doors on their own layers');
  fs.rmSync(path.join(project,'wood.tres'));assert.equal(JSON.parse(cli(['godot-check','--assets','layered','--project','game','--json'],1)).ok,false);
  console.log(`PASS godot-check --project: a game-layer export and a three-storey building with its lift on its own layer pass without running the game's scripts; a missing material fails`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
