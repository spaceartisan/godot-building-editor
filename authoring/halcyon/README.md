# Halcyon: a limit test of the authoring workflow

The third AI-authored stress test, after [Ravenhold](../ravenhold/README.md) and [Kestrel](../kestrel/README.md). Its job was to find where the tool breaks. It has two parts:

1. **Halcyon**, a mixed-use complex, built through CLI transactions alone. It has 11 levels: two basements, a two-level podium mall, a roof terrace and twin office towers joined by a sky bridge.
2. **Limit probes** (`probes/run-limits.mjs`), which push the tool past normal buildings. They cover thousands of walls, hundreds of floors, near-degenerate angles, far coordinates and every documented limit.

What broke, what was fixed and what still needs a decision are in [FINDINGS.md](FINDINGS.md). Halcyon is **not** added to the example catalog.

![The entrance bay, sky bridge and towers, rendered by Godot 4.7](godot-renders/02-entrance-bay.png)

In 1.5.0 the complex was rebuilt with what the tool has gained since: four lifts, a glass skylight dome, a curved glass sky bridge, glass sliding shopfronts and glass railings.

## Layout

North is −Z. The podium is 80 × 40 m (x −40..40, z −20..20), with an angled entrance bay to the south.

| Level | Base / walls | What it exercises |
| --- | --- | --- |
| B2 parking | −7 m / 3.2 m | 32 square pillars built as 0.6 m interior wall loops (128 walls); both stair cores; the foot of the car ramp |
| B1 plant | −3.5 m / 3.2 m | Four plant rooms behind a service wall; a loading hall with the top of the 12 m car ramp and its rails |
| L1 mall | 0 m / 4.5 m | Podium outline with an angled bay whose glazing bellies out over the street (`bay` wall type). A 24-sided rotunda whose bulging wall type (`bulge`) faces its centre, with four round-arch passages (`arch` doorway shape). Eight storefronts with glass sliding doors and display windows, and five glass sliding entrances. |
| L2 food court | 4.8 m / 4.0 m | `floor.duplicate` of L1, with the rotunda and entrances removed. A 24-corner polygon **void** over the rotunda, ringed by 24 glass rails. |
| L3 roof terrace | 9.1 m / 3.2 m | An 80 × 40 m Floor Footprint terrace with glass parapet rails, both tower bases and the **atrium skylight**: 16 glass facets on a quarter ellipse (`skylight` wall type, tapered `skyglass` panes) round an open oculus, over a void that continues the atrium. With roof `none`, the terrace outside the tower outlines is open sky, while the tower rooms keep their automatic ceilings. |
| L4–L7 offices | 12.6–23.1 m | Copies of L3 made with `floor.duplicate` (top-down, so every ID reads `<floor>-<L3 id>`), with the terrace removed and the corridor-end doors swapped for windows |
| L6 sky bridge | 19.6 m | A glass tube (`tube` wall type) with ten 4.7 m panes that follow its curve, between the towers' corridor doors. Short Standard stubs and half-depth collars step it out of each tower (Kestrel FINDINGS K6). `wall.split` splits each tower's inner wall where the bridge meets it, so the outline closes around the bridge (FINDINGS H1). |
| L8 | 26.6 m | West tower only. The east tower's roof becomes a railed roof deck reached by the east core. |
| L9 penthouse | 30.1 m / top 33.3 m | West tower under a manual flat roof |

Circulation: two switchback cores (x ±29..34, z −6..6), with 19 flights of 1.6 m stairs at 0.175 m risers and handrails on both sides, wall-mounted where there is a wall. The west core runs from B2 to L9 and the east core from B2 to the L8 roof deck. Two detailed lifts stand in each tower's lobby, serving every level its core does (42 stops). A 3.5 m car ramp joins B2 and B1. `stair.guard` rails each flight's opening on its open sides, skipping sides the shaft walls already close (FINDINGS H11).

Totals: 11 floors, 418 walls (52 shaped), 145 doors (21 of them glass sliding pairs), 275 windows, 20 stairs/ramps, 4 lifts, 83 railings, 229 lights, 5 markers, 148 regions, 3 Floor Footprints and 3 manual roofs. That's 973 transaction operations in 4 files.

## Files

| Path | What it is |
| --- | --- |
| `output/halcyon.building.json` | **The editable building** (schema 10). Load it in the web editor to continue by hand. |
| `output/checks.json` | `validate --warnings-as-errors --reachability --from "0,24"` report |
| `output/navmesh-reachability.json` | Godot navmesh probe (23 targets and route legs) |
| `generate-transactions.mjs` | Generates the four recipes from one layout description |
| `tx-1-podium`, `tx-2-towers`, `tx-3-circulation`, `tx-4-finish` `.edit.json` | Recipes (379, 313, 44 and 237 operations) |
| `views.json`, `probe-targets.json` | Render cameras, and navmesh targets for `../ravenhold/probe/run-reachability.mjs` |
| `build.sh` | Rebuilds everything from a blank building |
| `probes/run-limits.mjs` | The limit probes. They write `limits.json` and per-probe buildings and assets to a new directory. |
| `godot-renders/` | Curated Godot renders (`renders.json` lists every camera). `surface-colors/` (the shell check) and `limits/` (before/after images for the findings) are from the first version. |

The exported scene (one `.tscn`, 141 door scenes and 4 lift scenes) isn't committed. `build.sh` regenerates it in under a minute. From the editor root, pass a new work directory:

```bash
authoring/halcyon/build.sh ../halcyon-work /path/to/godot
node authoring/halcyon/probes/run-limits.mjs ../halcyon-limits /path/to/godot
```

## Review evidence (AUTHORING_REVIEW §2)

Environment for the 1.5.0 rebuild: Windows 10, Node 22.19, Godot 4.7 and Unreal Engine 5.8. The first version was checked on Linux with Godot 4.5.1; the images in `surface-colors/` and `limits/` are from it.

| Review item | Status | Evidence |
| --- | --- | --- |
| Schema and authoring validation | Verified | Every recipe passes its dry run and save with `--warnings-as-errors`, as does the final validation (0 errors, 0 warnings). The first pass hit H1 and H2 and exposed H3; all three are fixed, and the recipes now use `wall.split` and `stair.guard`. |
| Routes (static check) | Verified | `--reachability --from "0,24"`: every walkable m² is reached on all 11 floors (`output/checks.json`) |
| Routes (Godot navmesh) | Verified | 23 of 23 targets from inside the entrance bay: every level, the B2→B1 ramp, the bridge from corridor to corridor and the west core from L4 to L9 |
| Walked by a player | Verified | `godot-check --walk` and `unreal-check --walk`: 330 of 330 walks finished in both engines, 0 failures. All 4 lifts pass at all 42 stops. |
| Intended floors | Verified | Automatic coverage matches the outlines. Stair, lift and ramp openings are cut; the atrium is open from L1 to the skylight. |
| Open-air areas | Verified in Godot renders | The terrace, the oculus and the east roof deck are open to the sky |
| Profiles and shaped openings | Verified in Godot renders | The rotunda's bulge and round arches, the bay, the skylight and the sky bridge render as authored |
| Lighting shells | Verified on the first version | Grey siding, green slab tops, blue undersides and brown roofs; the bay, bridge and tower roofs are separate. This pass found H8. |
| Export | Verified | `godot-check`: 146 scenes, 0 failures |
| Door swing | Not verified | Doors are left open in the walks; a game's own script moves them |
| Materials | Intentionally omitted | Empty by default |

## Known limits of this blockout

- There's no terrain. The basements show above ground in exterior renders.
- The towers stand on the podium roof with no transfer structure below them. L2 has no walls under the tower walls.
