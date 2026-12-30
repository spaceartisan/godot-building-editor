# Kestrel-class courier: an AI-authored starship interior

A second stress test of the authoring workflow, after [Ravenhold](../ravenhold/README.md). It is a ship interior on two decks, with an observation blister on top. It exercises **custom wall profiles** (flared hull, slanted glass canopy, hexagonal corridors) and **custom openings** (octagon hatches, airlocks, blast doors, round portholes, wide viewports). The goal is walkable game space, not a spacecraft model: there are no engines, thrusters or weapons. The tool issues it exposed are listed in [FINDINGS.md](FINDINGS.md). It is **not** added to the example catalog. In 1.5.0 it was rebuilt to use what the tool has gained since: curved and shaped glass, sliding doors, ladders and glass handrails.

![The ship from its bow quarter, rendered by Godot 4.7](godot-renders/01-bow-quarter.png)

The images in `godot-renders/` are Godot 4.7 renders of the exported `.tscn`, made with `godot-check --render --views authoring/kestrel/views.json`. The scene is unmodified. Empty materials show as Godot's default grey. The renderer adds only a camera, sky, sun, ambient light, a short-range camera headlamp and a clear render-only material on `Glass` surfaces.

## Layout

The bow points to +X. Port is −Z, starboard +Z.

| Deck | Elevation / walls | Spaces |
| --- | --- | --- |
| Deck 1: engineering and cargo | 0 m / 3.2 m | Cargo bay with an aft blast-door ramp and the main companionway; hexagonal central corridor; Engineering and Reactor room to port; Storage, Airlock (inner and outer airlock hatches) and Life support to starboard; Sensor bay in the pointed bow |
| Deck 2: crew | 3.38 m / 3.0 m | Observation lounge (wide viewports, stair arrival with glass rails); hexagonal corridor; Crew quarters 1–2 and Captain's quarters to port; Mess (arched opening to the lounge) and Med bay to starboard; Bridge behind a sliding hatch, inside a canopy of slanted glass on every side of the bow |
| Deck 3: blister | on top of Deck 2 / 2.4 m | An eight-sided glass observation blister over the lounge, reached by ladder |

Construction:

- **Hull (`hull` wall type):** tumblehome. It flares 0.35 m outboard from 18% to 55% of the story height, then tucks back to the plan line under the ceiling. Round portholes follow the curve, frame and glass.
- **Canopy (`canopy`) and blister (`blister`):** the bridge and lookout walls lean in towards the top, with glass that follows them.
- **Corridors (`corridor` wall type):** hexagonal cross-section, 0.2 m wider on each side at shoulder height. All cabin hatches are empty passages cut through the bend, and their reveals follow the profile.
- **Doorway shapes:**
  - `hatch` (octagon): cabin hatches, plus framed hatch doors on the Standard bulkheads.
  - `airlock`: both airlock hatches and the lounge/mess arch.
  - `blast`: the cargo ramp and the corridor blast doors.
  - `porthole`, `viewport` and `pane`: windows only.
- **Standard walls:** bulkheads with sliding doors, and cabin partitions.
- **Circulation:** one flight with glass handrails climbs 3.38 m from the cargo bay to the lounge, with a guard round its opening. A ladder joins the sensor bay to the bridge, and another the lounge to the blister. A game climbs them; they have markers and no script.

Totals: 42 walls (24 shaped), 19 doors (6 with leaves, 4 of them sliding), 29 windows, 3 stairs (2 of them ladders), 6 railings, 23 lights, 17 regions and 2 markers.

## Files

| Path | What it is |
| --- | --- |
| `output/kestrel.building.json` | **The editable building** (schema 10). Load it in the web editor to continue by hand. |
| `output/assets/` | Exported `kestrel_class_courier.tscn` and its door scenes |
| `output/checks.json` | `validate --warnings-as-errors --reachability` report |
| `output/navmesh-reachability.json` | Godot navmesh probe results (18 targets) |
| `generate-transactions.mjs` | Generates the recipes from one layout description |
| `tx-1-structure`, `tx-2-openings`, `tx-3-circulation`, `tx-4-lighting` `.edit.json` | Transaction recipes (73, 48, 7 and 23 operations) |
| `probe-targets.json` | Navmesh probe targets for `../ravenhold/probe/run-reachability.mjs` |
| `build.sh` | Rebuilds everything from a blank building |
| `views.json` | Render cameras |
| `godot-renders/` | Curated Godot renders (`renders.json` gives each camera); `surface-colors/` and `interior-check/` show checks of the first version |

From the editor root, pass a new work directory:

```bash
authoring/kestrel/build.sh ../kestrel-work /path/to/godot
```

## Authoring sequence

1. `node cli.mjs new`, then `tx-1-structure`:
   - `building.update`: 0.25 m walls, 3 m default story, flat roof, no overhang.
   - Deck 1 gets 3.2 m walls; `floor.add-top` adds Deck 2.
   - `wallType.add` creates the 4 profiles and `openingShape.add` the 6 outlines (schema 10).
   - 42 walls and 17 regions are added. Shaped walls get `wallTypeId` in `wall.add`; each corridor wall's `inwardToward` points at the corridor centreline.
2. `tx-2-openings`: 19 doors and 29 windows with `shapeId`, all placed by world point (`at`).
3. `tx-3-circulation`: the stair with its handrail and guard, two ladders and the lookout rails.
4. `tx-4-lighting`: 23 omni lights (`light.add`), shadows off, coloured by room.

The whole ship is built with CLI commands only. The first version needed a scoped JSON edit for the wall types, shapes and assignments (FINDINGS K1, now fixed); the CLI-only rebuild matched it exactly. Every recipe passed its dry run and save with `--warnings-as-errors`. The profile and junction rules shaped the plan up front instead (FINDINGS K6).

## Review evidence (AUTHORING_REVIEW §2)

Environment for the 1.5.0 rebuild: Windows 10, Node 22.19, Godot 4.7 and Unreal Engine 5.8. The first version was checked on Linux with Godot 4.5.1; the images in `surface-colors/` and `interior-check/` are from it.

| Review item | Status | Evidence |
| --- | --- | --- |
| Schema and authoring validation | Verified | 0 errors, 0 warnings (`output/checks.json`) |
| Routes (static check) | Verified | `--reachability`: every walkable m² on all three decks is reached, entering by the cargo ramp and outer airlock hatch; the blister through its ladder. Shaped walls block by their profile's reach up to body height. |
| Routes (Godot navmesh) | Verified | 18/18 probe checks pass from a start inside the cargo ramp: all 16 rooms, airlock to Deck 1 corridor through the inner hatch, and cargo bay to bridge (`output/navmesh-reachability.json`). A navmesh does not climb ladders. |
| Walked by a player | Verified | `godot-check --walk` and `unreal-check --walk`: 40 of 40 walks finished in both engines, 0 failures; the 2 ladders are listed as not walked |
| Intended floors | Verified | Automatic coverage matches the hull loops, minus the stair and ladder openings |
| Profiles and shaped openings as exported | Verified in Godot renders | The flared hull, canopy, blister, hex corridors, portholes and every hatch shape render as authored |
| Lighting shells | Verified on the first version | Grey siding outside, pink inside, orange/yellow corridor sides, teal only on reveals and wall tops (`godot-renders/surface-colors/`). This pass found and fixed the z-fighting skirt underside (FINDINGS K0). |
| Export | Verified | `godot-check`: 7 scenes, 0 failures |
| Ceiling finish | Verified in Godot renders | One flat ceiling per deck after the K2 fix; there's no longer a step where Deck 2 ends (`godot-renders/interior-check/ceiling-step-before-after.png`) |
| Door swing | Not verified | Doors are left open in the walks; a game's own script moves them |
| Lights | Verified in Godot renders | 23 exported `OmniLight3D` nodes light every room (`godot-renders/`) |
| Materials | Intentionally omitted | Empty by default |

## Known limits of this blockout

- It sits on the ground plane: there's no terrain, and the cargo ramp is a doorway at floor level with no ramp.
- Ship "hull" features such as nacelles, fins or curved roofs are out of scope and would be separate art.
