# Ravenhold Castle: an AI-authored building made with the CLI workflow

An enterable four-level castle blockout, built entirely through the CLI: `node cli.mjs new` followed by four version-1 transaction recipes, with no hand-written JSON edits. It began as a test of the authoring workflow ([LLM_GUIDE.md](../../LLM_GUIDE.md), [AUTHORING_REVIEW.md](../../AUTHORING_REVIEW.md)). The tool issues it exposed are listed, with their fixes, in [FINDINGS.md](FINDINGS.md). It is **not** added to the example catalog. The reachability regression test (`reachability-tests.mjs`) does read its building JSON.

![The gatehouse and its battered towers, rendered by Godot 4.7](godot-renders/01-gatehouse.png)

In 1.5.0 the castle was rebuilt with what the tool has gained since: sloping tower feet, pointed arches, a rose window, spiral tower stairs, wall handrails and torchlight.

The images in `godot-renders/` are Godot 4.7 renders of the exported `.tscn`, made with `godot-check --render --views authoring/ravenhold/views.json`. The scene is unmodified: empty materials show as Godot's default grey, and only a camera, sky, sun and ambient light were added.

## Brief and assumptions

"A cool castle" was interpreted as follows:

- An enterable, walkable blockout: a square curtain wall with four corner towers, a gatehouse and a free-standing keep inside an open courtyard.
- Towers stand taller than the curtain wall, and the keep is taller than the towers.
- The wall walks are open to the sky, with crenellated parapets.
- Every enclosed level has rooms, lit by torch-coloured lights. Furniture and gameplay are out of scope.
- Towers and gatehouse stand on **battered feet** (`batter` wall type): the outer face runs 0.9 m out at the ground, the inside stays plumb.
- Gates, the great doors and the windows of the hall, chapel, ranges and keep are **pointed arches** (`pointed`). The chapel has a 2.4 m **rose window** (`rose`) between two lancets.
- Materials are left empty, as the exporter intends.

| Level | Elevation | Contents |
| --- | --- | --- |
| Ground (4.0 m walls) | 0 m | Gate tunnel with two guard rooms and two stores; great hall; north and south barracks; storehouse; stables; four tower rooms; keep undercroft; courtyard |
| Ramparts (3.5 m) | 4.18 m | Wall walks (2.5 m clear on the north, east and west; 4 m on the south). Four tower rooms, guest chambers, chapel, armory, garrison hall, gatehouse winch room and the keep's great chamber |
| Tower tops (3.5 m) | 7.86 m | Four crenellated tower roofs, the gatehouse roof and the keep's lord's chamber |
| Keep roof (3.0 m) | 11.54 m | Crenellated keep roof terrace |

Circulation:

- **Courtyard to walls:** two courtyard stairs climb to the south wall walks.
- **Towers:** a 3.2 m spiral in the outer corner of each tower climbs from the ground to the ramparts and on to the roof. Its open quarter faces the room on every level. The wall walks pass through the tower rooms.
- **Gatehouse:** a stair runs from the winch room to the gatehouse top.
- **Keep:** three stacked flights connect all four levels.
- **Guarding:** picket railings surround every stair opening and line the south walks' courtyard edge. Every flight has handrails, on wall brackets where it runs beside a wall.

The model has 116 walls (9 battered), 91 doors and windows (36 door openings: 33 with door scenes, plus two gates and a stable doorway left as empty passages), 118 crenels on 29 parapet walls, 14 stairs (8 spirals), 32 railings, 51 lights, 3 independent gable roofs and 41 regions.

## Files

| Path | What it is |
| --- | --- |
| `output/ravenhold_castle.building.json` | **The editable building.** Load it in the web editor to continue by hand. |
| `output/assets/` | Exported `ravenhold_castle.tscn` and 33 relative door scenes |
| `output/checks.json`, `output/reachability-checks.json` | Saved check reports: strict validation, and the `--reachability` route check |
| `output/navmesh-reachability.json` | Godot navmesh traversal probe results (47 targets) |
| `output/history-v2/` | Probe results from the earlier hand-edited version, cited in FINDINGS F1 |
| `generate-transactions.mjs` | Generates the four transaction recipes from one layout description |
| `tx-1-structure` … `tx-4-roofs.edit.json` | The recipes, applied in order to `node cli.mjs new` |
| `views.json` | Render cameras |
| `probe/` | Godot navmesh reachability probe: an independent check alongside the built-in static one |
| `build.sh` | Rebuilds everything from a blank building |
| `godot-renders/` | Curated Godot renders; `renders.json` gives each camera. `surface-colors/` is from the first version. |

To reproduce everything from the editor root, pass a new work directory:

```bash
authoring/ravenhold/build.sh ../ravenhold-work /path/to/godot
```

`build.sh` output matched a manual step-by-step application of the same recipes byte-for-byte.

## Authoring sequence

1. **`new`:** a blank one-floor building (floor ID `floor_1`).
2. **`tx-1-structure`** (165 operations):
   - `building.update` sets 0.5 m walls and `roof.type: none`.
   - Floor updates set story heights, and every floor gets `autoCeiling: false`, so the walks and tops stay open.
   - The battered wall type and the two window outlines, then three top floors, 41 regions and 116 walls are added.
3. **`tx-2-openings`** (120 operations): 91 doors and windows placed by world point (`at`), plus 29 `wall.crenellate` operations.
4. **`tx-3-circulation`** (85 operations): 14 stairs with handrails, 8 `stair.guard`s, 12 railings and 51 lights.
5. **`tx-4-roofs`** (3 operations): fully specified `roof.add` gables over the upper range rooms.

Every recipe passed its dry run and save with `--warnings-as-errors`.

## Review evidence (AUTHORING_REVIEW §2)

Environment for the 1.5.0 rebuild: Windows 10, Node 22.19, Godot 4.7 and Unreal Engine 5.8. The first version was checked on Linux with Godot 4.5.1; `godot-renders/surface-colors/` is from it.

| Review item | Status | Evidence |
| --- | --- | --- |
| Schema and authoring validation | Verified | `validate --warnings-as-errors`: 0 errors, 0 warnings (`output/checks.json`) |
| Routes (static check) | Verified | `validate --reachability`: every labelled room, walk and roof on all four floors connects to open ground, with no exceptions. The four dead corners beside the old tower stairs went with the spirals. |
| Routes (Godot navmesh) | Verified | All 47 probe checks pass: 37 destinations and 10 route legs, including each tower's rampart room to its roof and keep undercroft to keep roof (`output/navmesh-reachability.json`). |
| Walked by a player | Verified | `godot-check --walk` and `unreal-check --walk`: 100 of 100 walks finished in both engines, 0 failures, up and down every spiral |
| Intended floors | Verified | `inspect` coverage matches the authored regions minus stair openings |
| Courtyard and open walks | Verified | Ground slab under the courtyard. No ceilings or roofs over the courtyard, walks or tops: `roof.type none` and `autoCeiling: false`. The Godot renders confirm this. |
| Parapets and guards | Verified in Godot renders | 118 crenels (0.8 m wide, 0.7 m deep) between merlons of at least 1 m on the 1.7 m parapets. Picket railings at every stair opening. |
| Architectural brief | Verified in Godot renders | Gatehouse, tower and aerial views show the gatehouse, battered towers, keep, crenellations and roofs |
| Interiors as exported | Verified in Godot renders | Eye-level views of the gate tunnel, courtyard, great hall, a tower spiral, a wall walk, the chapel and the great chamber |
| Export | Verified | `godot-check`: 34 scenes, 0 failures |
| Door swing | Not verified | Doors are left open in the walks; a game's own script moves them |
| Lighting shells | Verified on the first version | After the F14 exporter fix: grey siding wraps every corner, story seams are closed, InsideFaces only face rooms, and EdgeFaces appear only on wall tops, reveals and crenels (`godot-renders/surface-colors/`) |
| Materials | Intentionally omitted | Empty by default |

## Known limits of this blockout

- Wall thickness is building-wide (0.5 m) unless a wall type says otherwise, so interior partitions are as thick as the curtain wall (FINDINGS F6).
- The upper-range roofs are simple gables with no gable fill (`gableEnds: none`). They rely on the abutting tower walls, which rise above the ridge, to close their ends.
- There is no terrain outside the walls. The gate opens onto nothing until the scene is placed on game terrain.
- The straight flights are fairly steep (about 40°, 0.175 m risers on 0.21 m treads).
- The Godot renders add a sun and ambient light. Lighting in a game scene will differ.
