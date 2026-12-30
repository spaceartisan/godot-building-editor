// Generates the Kestrel-class starship interior recipes.
// Run from the editor root: node authoring/kestrel/generate-transactions.mjs
// Writes tx-*.edit.json next to this script.
// Plan units are metres. The bow points to +X; port is -Z, starboard +Z.
//
// Steps (see build.sh): new -> tx-1-structure -> tx-2-openings -> tx-3-circulation.
// Wall types and doorway shapes are created with wallType.add/openingShape.add
// and assigned in wall.add (wallTypeId, inwardToward).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const D1 = 'floor_1', D2 = 'deck_2', D3 = 'deck_3';
const T = 0.25; // building wall thickness
const P = (x, z) => ({ x, z });
const P3 = (x, y, z) => ({ x, y, z });
// Observation blister on the lounge roof: an octagon, corner to corner 2 x r.
const CUP = { x: -10.2, z: 1.6, r: 2.35 };
const cupola = Array.from({ length: 8 }, (_, k) => { const a = (k + 0.5) * Math.PI / 4, r3 = v => Math.round(v * 1000) / 1000; return [r3(CUP.x + CUP.r * Math.cos(a)), r3(CUP.z + CUP.r * Math.sin(a))]; });
const save = (name, data) => { writeFileSync(join(here, name), JSON.stringify(data, null, 2) + '\n'); };
const tx = (name, operations) => { save(name, { version: 1, operations }); console.log(`${name}: ${operations.length} operations`); };

// ------------------------------------------------------------------ profiles
// Hull: a flared outer skin that bulges 0.35 m outboard just above the deck and
// tucks back in to the plan line under the ceiling (tumblehome). End stations
// stay on the plan line at the building thickness so floors, ceilings and
// story joins keep using the plan footprint.
const st = (height, offset, thickness = T) => ({ height, offset, thickness });
const wallTypes = [
  { id: 'hull', label: 'Tumblehome hull', stations: [st(0, 0), st(0.18, -0.35), st(0.55, -0.35), st(1, 0)] },
  // Bridge canopy: the hull's foot, then glass raked back 0.7 m to the roof line.
  { id: 'canopy', label: 'Raked canopy', stations: [st(0, 0), st(0.18, -0.35), st(0.3, -0.35), st(1, 0)] },
  { id: 'blister', label: 'Observation blister', stations: [st(0, 0), st(0.2, -0.28), st(0.55, -0.34), st(0.82, -0.2), st(1, 0)] },
  // Corridor: hexagonal cross-section, widest at shoulder height. Offset is
  // limited to 0.2 m so the corridor can meet its Standard end stubs in line.
  { id: 'corridor', label: 'Hex corridor', stations: [st(0, 0), st(0.4, -0.2), st(0.62, -0.2), st(1, 0)] },
];
const openingShapes = [
  { id: 'hatch', label: 'Octagon hatch', points: [
    { x: 0.22, y: 0 }, { x: 0.78, y: 0 }, { x: 1, y: 0.16 }, { x: 1, y: 0.84 }, { x: 0.78, y: 1 },
    { x: 0.22, y: 1 }, { x: 0, y: 0.84 }, { x: 0, y: 0.16 }] },
  { id: 'airlock', label: 'Airlock outline', points: [
    { x: 0.16, y: 0 }, { x: 0.84, y: 0 }, { x: 1, y: 0.2 }, { x: 1, y: 0.8 }, { x: 0.88, y: 1 },
    { x: 0.12, y: 1 }, { x: 0, y: 0.8 }, { x: 0, y: 0.2 }] },
  { id: 'blast', label: 'Blast door', points: [
    { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.8 }, { x: 0.85, y: 1 }, { x: 0.15, y: 1 }, { x: 0, y: 0.8 }] },
  // Window outlines (a window needs no flat bottom).
  { id: 'porthole', label: 'Porthole', points: Array.from({ length: 16 }, (_, k) => { const a = (k + 0.5) * Math.PI / 8, c = Math.cos(Math.PI / 16), v = n => Math.round((0.5 + n / c / 2) * 1e4) / 1e4; return { x: v(Math.cos(a)), y: v(Math.sin(a)) }; }) },
  { id: 'viewport', label: 'Long viewport', points: [
    { x: 0.05, y: 0 }, { x: 0.95, y: 0 }, { x: 1, y: 0.3 }, { x: 0.95, y: 1 }, { x: 0.05, y: 1 }, { x: 0, y: 0.3 }] },
  { id: 'pane', label: 'Blister pane', points: [
    { x: 0.04, y: 0 }, { x: 0.96, y: 0 }, { x: 1, y: 0.35 }, { x: 0.86, y: 1 }, { x: 0.14, y: 1 }, { x: 0, y: 0.35 }] },
];

// ------------------------------------------------------------------ walls
const walls = [];
// inwardToward: a plan point on the side the profile's positive offset faces.
function wall(floorId, id, a, b, role, label, profile = null, inwardToward = null) {
  if (walls.some(w => w.id === id)) throw new Error(`duplicate wall ${id}`);
  walls.push({ floorId, id, a: P(...a), b: P(...b), role, label, ...(profile ? { wallTypeId: profile } : {}), ...(inwardToward ? { inwardToward: P(...inwardToward) } : {}) });
}
function loop(floorId, key, pts, label, profiles) {
  pts.forEach((p, i) => wall(floorId, `${key}${i + 1}`, p, pts[(i + 1) % pts.length], 'exterior', `${label} ${i + 1}`, profiles[i]));
}
// A corridor wall: a hex-profile run with a short Standard stub at each end,
// because a shaped wall may not end midway along a bulkhead (FINDINGS K4).
// The profile's inward side faces the corridor centreline (z = 0).
function corridor(floorId, key, z, x0, x1, label) {
  const stub = 0.6;
  wall(floorId, `${key}_stub_aft`, [x0, z], [x0 + stub, z], 'interior', `${label} aft stub`);
  wall(floorId, `${key}`, [x0 + stub, z], [x1 - stub, z], 'interior', label, 'corridor', [(x0 + x1) / 2, 0]);
  wall(floorId, `${key}_stub_fwd`, [x1 - stub, z], [x1, z], 'interior', `${label} forward stub`);
}

// Deck 1: engineering and cargo. Hull loop (all shaped) with a pointed bow.
loop(D1, 'd1_hull', [[-18, -7], [12, -7], [20, -2], [20, 2], [12, 7], [-18, 7]], 'Deck 1 hull',
  ['hull', 'hull', 'hull', 'hull', 'hull', 'hull']);
wall(D1, 'd1_cargo_bulkhead', [-6, -7], [-6, 7], 'interior', 'Cargo bulkhead');
wall(D1, 'd1_bow_bulkhead', [10, -7], [10, 7], 'interior', 'Sensor bay bulkhead');
corridor(D1, 'd1_corr_port', -1.25, -6, 10, 'Deck 1 corridor port');
corridor(D1, 'd1_corr_stbd', 1.25, -6, 10, 'Deck 1 corridor starboard');
wall(D1, 'd1_eng_reactor', [3, -7], [3, -1.25], 'interior', 'Engineering / reactor');
wall(D1, 'd1_store_airlock', [1, 1.25], [1, 7], 'interior', 'Storage / airlock');
wall(D1, 'd1_airlock_life', [5, 1.25], [5, 7], 'interior', 'Airlock / life support');

// Deck 2: crew. The hull runs all the way round; the three bow walls lean back as
// one glazed canopy, whose frames and glass follow the profile's bends.
loop(D2, 'd2_hull', [[-14, -5.5], [10, -5.5], [16, -1.5], [16, 1.5], [10, 5.5], [-14, 5.5]], 'Deck 2 hull',
  ['hull', 'canopy', 'canopy', 'canopy', 'hull', 'hull']);
// Deck 3: the blister alone.
loop(D3, 'd3_cupola', cupola, 'Blister', Array(8).fill('blister'));
wall(D2, 'd2_lounge_bulkhead', [-6, -5.5], [-6, 5.5], 'interior', 'Lounge bulkhead');
wall(D2, 'd2_bridge_bulkhead', [9, -5.5], [9, 5.5], 'interior', 'Bridge bulkhead');
corridor(D2, 'd2_corr_port', -1.25, -6, 9, 'Deck 2 corridor port');
corridor(D2, 'd2_corr_stbd', 1.25, -6, 9, 'Deck 2 corridor starboard');
wall(D2, 'd2_q1_q2', [-1.5, -5.5], [-1.5, -1.25], 'interior', 'Quarters 1 / 2');
wall(D2, 'd2_q2_q3', [3.75, -5.5], [3.75, -1.25], 'interior', 'Quarters 2 / 3');
wall(D2, 'd2_mess_med', [2, 1.25], [2, 5.5], 'interior', 'Mess / med bay');

// ------------------------------------------------------------------ regions
const regions = [
  [D1, 'r_cargo', 'Cargo bay', -18, -6, -7, 7],
  [D1, 'r_engineering', 'Engineering', -6, 3, -7, -1.25],
  [D1, 'r_reactor', 'Reactor room', 3, 10, -7, -1.25],
  [D1, 'r_d1_corridor', 'Deck 1 corridor', -6, 10, -1.25, 1.25],
  [D1, 'r_storage', 'Storage', -6, 1, 1.25, 7],
  [D1, 'r_airlock', 'Airlock', 1, 5, 1.25, 7],
  [D1, 'r_life', 'Life support', 5, 10, 1.25, 7],
  [D1, 'r_sensor', 'Sensor bay', 10, 20, -7, 7],
  [D2, 'r_lounge', 'Observation lounge', -14, -6, -5.5, 5.5],
  [D2, 'r_d2_corridor', 'Deck 2 corridor', -6, 9, -1.25, 1.25],
  [D2, 'r_q1', 'Crew quarters 1', -6, -1.5, -5.5, -1.25],
  [D2, 'r_q2', 'Crew quarters 2', -1.5, 3.75, -5.5, -1.25],
  [D2, 'r_q3', 'Captain\'s quarters', 3.75, 9, -5.5, -1.25],
  [D2, 'r_mess', 'Mess', -6, 2, 1.25, 5.5],
  [D2, 'r_med', 'Med bay', 2, 9, 1.25, 5.5],
  [D2, 'r_bridge', 'Bridge', 9, 16, -5.5, 5.5],
  [D3, 'r_blister', 'Observation blister', CUP.x - 2, CUP.x + 2, CUP.z - 2, CUP.z + 2],
];

tx('tx-1-structure.edit.json', [
  { op: 'building.update', value: { name: 'Kestrel-class courier', wallThickness: T, wallHeight: 3, floorThickness: 0.18, roof: { type: 'flat', overhang: 0 } } },
  { op: 'floor.update', id: D1, value: { label: 'Deck 1: engineering and cargo', wallHeight: 3.2 } },
  { op: 'floor.add-top', id: D2, aboveFloorId: D1, value: { label: 'Deck 2: crew' } },
  { op: 'floor.add-top', id: D3, aboveFloorId: D2, value: { label: 'Deck 3: observation blister', wallHeight: 2.4 } },
  ...wallTypes.map(({ id, label, stations }) => ({ op: 'wallType.add', id, value: { label, stations } })),
  ...openingShapes.map(({ id, label, points }) => ({ op: 'openingShape.add', id, value: { label, points } })),
  ...walls.map(({ floorId, id, ...value }) => ({ op: 'wall.add', floorId, id, value })),
  ...regions.map(([floorId, id, label, minX, maxX, minZ, maxZ]) => ({ op: 'region.add', floorId, id, value: { label, minX, maxX, minZ, maxZ } })),
]);

// ------------------------------------------------------------------ openings
const openings = [];
const door = (floorId, id, wallId, at, label, width, height, shapeId, doorStyle = 'empty', leaves = 1) =>
  openings.push({ op: 'opening.add', floorId, id, value: { type: 'door', wallId, at: P(...at), label, width, height, doorStyle, ...(shapeId ? { shapeId } : {}), ...(leaves === 2 ? { leaves } : {}) } });
const window_ = (floorId, id, wallId, at, label, width, height, sill, windowStyle = 'plain', shapeId = null) =>
  openings.push({ op: 'opening.add', floorId, id, value: { type: 'window', wallId, at: P(...at), label, width, height, sill, windowStyle, ...(shapeId ? { shapeId } : {}) } });

// Deck 1
door(D1, 'o_cargo_ramp', 'd1_hull6', [-18, 0], 'Aft cargo ramp', 4.4, 2.9, 'blast');
door(D1, 'o_airlock_outer', 'd1_hull5', [3, 7], 'Outer airlock hatch', 1.6, 2.4, 'airlock');
door(D1, 'o_cargo_corridor', 'd1_cargo_bulkhead', [-6, 0], 'Cargo bay blast door', 2, 2.6, null, 'sliding', 2);
door(D1, 'o_cargo_engineering', 'd1_cargo_bulkhead', [-6, -4.25], 'Cargo / engineering hatch', 1.2, 2.2, 'hatch', 'room');
door(D1, 'o_cargo_storage', 'd1_cargo_bulkhead', [-6, 4.25], 'Cargo / storage hatch', 1.2, 2.2, 'hatch', 'room');
door(D1, 'o_engineering', 'd1_corr_port', [-0.5, -1.25], 'Engineering hatch', 1.2, 2.2, 'hatch');
door(D1, 'o_reactor', 'd1_corr_port', [6.5, -1.25], 'Reactor hatch', 1.2, 2.2, 'hatch');
door(D1, 'o_storage', 'd1_corr_stbd', [-2.5, 1.25], 'Storage hatch', 1.2, 2.2, 'hatch');
door(D1, 'o_airlock_inner', 'd1_corr_stbd', [3, 1.25], 'Inner airlock hatch', 1.6, 2.4, 'airlock');
door(D1, 'o_life', 'd1_corr_stbd', [7.5, 1.25], 'Life support hatch', 1.2, 2.2, 'hatch');
door(D1, 'o_sensor', 'd1_bow_bulkhead', [10, 0], 'Sensor bay door', 1.2, 2.3, null, 'sliding');
// Deck 2
door(D2, 'o_lounge_corridor', 'd2_lounge_bulkhead', [-6, 0], 'Lounge blast door', 2, 2.5, null, 'sliding', 2);
door(D2, 'o_lounge_mess', 'd2_lounge_bulkhead', [-6, 3.4], 'Lounge / mess arch', 2.4, 2.4, 'airlock');
door(D2, 'o_q1', 'd2_corr_port', [-3.75, -1.25], 'Quarters 1 hatch', 1.1, 2.2, 'hatch');
door(D2, 'o_q2', 'd2_corr_port', [1.125, -1.25], 'Quarters 2 hatch', 1.1, 2.2, 'hatch');
door(D2, 'o_q3', 'd2_corr_port', [6.4, -1.25], 'Captain\'s quarters hatch', 1.1, 2.2, 'hatch');
door(D2, 'o_mess', 'd2_corr_stbd', [-1.5, 1.25], 'Mess hatch', 1.6, 2.3, 'airlock');
door(D2, 'o_med', 'd2_corr_stbd', [5.5, 1.25], 'Med bay hatch', 1.4, 2.3, 'hatch');
door(D2, 'o_bridge', 'd2_bridge_bulkhead', [9, 0], 'Bridge door', 1.6, 2.3, null, 'sliding', 2);
window_(D2, 'w_lounge_aft', 'd2_hull6', [-14, 0], 'Observation window', 8.5, 1.95, 0.55, 'four_pane', 'viewport');
window_(D2, 'w_bridge_port', 'd2_hull2', [13, -3.5], 'Bridge port canopy', 6.1, 1.95, 0.62);
window_(D2, 'w_bridge_bow', 'd2_hull3', [16, 0], 'Bridge bow canopy', 2.4, 1.95, 0.62);
window_(D2, 'w_bridge_stbd', 'd2_hull4', [13, 3.5], 'Bridge starboard canopy', 6.1, 1.95, 0.62);
window_(D2, 'w_lounge_port', 'd2_hull1', [-10.5, -5.5], 'Lounge port viewport', 4.2, 1.5, 0.8, 'four_pane', 'viewport');
window_(D2, 'w_lounge_stbd', 'd2_hull5', [-10.5, 5.5], 'Lounge starboard viewport', 4.2, 1.5, 0.8, 'four_pane', 'viewport');
window_(D2, 'w_mess', 'd2_hull5', [-2, 5.5], 'Mess viewport', 4.2, 1.5, 0.8, 'four_pane', 'viewport');
// Portholes: round windows, high enough to look out of. Their frames and glass
// follow the hull's bend (55% of the story: 1.76 m on Deck 1, 1.65 m on Deck 2).
const portholes = [
  [D1, 'd1_hull1', -14.5, -7, 'Cargo bay port aft'], [D1, 'd1_hull1', -9.5, -7, 'Cargo bay port'], [D1, 'd1_hull1', -3, -7, 'Engineering aft'], [D1, 'd1_hull1', 0, -7, 'Engineering'], [D1, 'd1_hull1', 6.5, -7, 'Reactor room'],
  [D1, 'd1_hull5', -14.5, 7, 'Cargo bay starboard aft'], [D1, 'd1_hull5', -9.5, 7, 'Cargo bay starboard'], [D1, 'd1_hull5', -2.5, 7, 'Storage'], [D1, 'd1_hull5', 7.5, 7, 'Life support'],
  [D2, 'd2_hull1', -3.75, -5.5, 'Quarters 1'], [D2, 'd2_hull1', 1.1, -5.5, 'Quarters 2'], [D2, 'd2_hull1', 6.4, -5.5, 'Captain\'s quarters'],
  [D2, 'd2_hull5', 4.2, 5.5, 'Med bay aft'], [D2, 'd2_hull5', 6.8, 5.5, 'Med bay'],
];
portholes.forEach(([floorId, wallId, x, z, label], i) => window_(floorId, `w_port_${String(i + 1).padStart(2, '0')}`, wallId, [x, z], `${label} porthole`,
  1.1, 1.1, 1.0, 'plain', 'porthole'));
// Blister: eight tapered panes that follow the bulge from bench height to the lid.
cupola.forEach((p, i) => { const q = cupola[(i + 1) % 8]; window_(D3, `w_cupola_${i + 1}`, `d3_cupola${i + 1}`, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], `Blister pane ${i + 1}`, 1.4, 1.6, 0.45, 'plain', 'pane'); });
tx('tx-2-openings.edit.json', openings);

// ------------------------------------------------------------------ circulation
// One flight climbs east along the cargo bay's port side and lands in the lounge.
// Rise = 3.2 m wall + 0.18 m slab = 3.38 m over 20 risers of 0.169 m.
// Two ladders save the space of a flight: sensor bay to bridge, lounge to blister.
const glass = { sides: 'both', style: 'glass', height: 1.05, topRailSurface: true };
tx('tx-3-circulation.edit.json', [
  { op: 'stair.add', floorId: D1, id: 'st_main', value: { label: 'Main companionway', x: -11, z: -4.2, width: 1.5, run: 5, direction: 'east', style: 'steps', steps: 20, blockBelow: false, handrail: glass } },
  { op: 'stair.guard', floorId: D1, id: 'st_main' },
  { op: 'stair.add', floorId: D1, id: 'ld_bridge', value: { label: 'Bridge escape ladder', style: 'ladder', x: 10.9, z: 2.7, direction: 'west' } },
  { op: 'stair.guard', floorId: D1, id: 'ld_bridge', value: { style: 'two_rail', height: 1 } },
  { op: 'stair.add', floorId: D2, id: 'ld_blister', value: { label: 'Blister ladder', style: 'ladder', x: CUP.x + 0.9, z: CUP.z, direction: 'west' } },
  { op: 'marker.add', floorId: D2, id: 'mk_helm', value: { label: 'Helm', position: P3(13.6, 0, 0), details: 'Pilot position, facing the canopy (+X).' } },
  { op: 'marker.add', floorId: D3, id: 'mk_lookout', value: { label: 'Lookout', position: P3(CUP.x, 0, CUP.z), details: 'All-round view.' } },
]);

// ------------------------------------------------------------------ lighting
// Cool ceiling lights: one per room (more along the corridors and in the cargo
// bay), 0.35 m under the ceiling, no shadows. Range covers the room.
const ceiling = { [D1]: 3.2 - 0.35, [D2]: 3.0 - 0.35, [D3]: 2.4 - 0.3 };
// Mood: amber in engineering, teal at the reactor, red in the airlock, warm where the crew lives.
const mood = { r_engineering: [1, 0.72, 0.4], r_reactor: [0.35, 0.95, 0.85], r_airlock: [1, 0.3, 0.22], r_lounge: [1, 0.86, 0.68], r_mess: [1, 0.84, 0.64], r_q1: [1, 0.86, 0.7], r_q2: [1, 0.86, 0.7], r_q3: [1, 0.86, 0.7], r_bridge: [0.55, 0.72, 1], r_blister: [0.6, 0.75, 1] };
const lights = [];
for (const [floorId, id, label, minX, maxX, minZ, maxZ] of regions) {
  const lx = maxX - minX, lz = maxZ - minZ, count = Math.max(1, Math.round(Math.max(lx, lz) / 7));
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count, x = lx >= lz ? minX + lx * t : (minX + maxX) / 2, z = lx >= lz ? (minZ + maxZ) / 2 : minZ + lz * t;
    lights.push({ op: 'light.add', floorId, id: `light_${id.slice(2)}${count > 1 ? `_${i + 1}` : ''}`, value: {
      label: `${label} light${count > 1 ? ` ${i + 1}` : ''}`, position: { x, y: ceiling[floorId], z },
      color: (([r, g, b]) => ({ r, g, b }))(mood[id] || [0.82, 0.9, 1]), energy: 1.1, range: Math.round(Math.max(4, Math.hypot(Math.min(lx, 7), lz) * 0.8) * 10) / 10, shadows: false } });
  }
}
tx('tx-4-lighting.edit.json', lights);
