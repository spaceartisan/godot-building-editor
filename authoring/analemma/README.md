# Analemma: a solar observatory that turns with the hours

An analemma is the figure of eight the noon sun draws in the sky over a year. This tower is built like a clock: you enter at dawn, climb one hour per storey, and arrive under a glass dome at noon. Every terrace is turned **15° further than the one below**, the angle the sun moves in an hour. It is a showcase meant to stretch the tool; what it exposed, and what was added because of it, is in [FINDINGS.md](FINDINGS.md). It is **not** in the example catalog.

![The tower from the south-east](godot-renders/01-tower.png)

The images are Godot 4.7 renders of the exported `.tscn` (`godot-check --render --views`), with the exported lights and empty materials. No ground is drawn, so the underground cistern shows below the hall.

| | |
| --- | --- |
| ![Turning terraces and the dome](godot-renders/02-above.png) | ![Under the dome](godot-renders/03-dome.png) |
| ![Moon windows and the crossing stairs](godot-renders/04-moons.png) | ![Analemma window and moon gate](godot-renders/05-analemma-window.png) |
| ![Dawn arches in the hall](godot-renders/08-hall.png) | ![The night cistern](godot-renders/09-cistern.png) |

## Storeys

| Floor | Elevation | What is there |
| --- | --- | --- |
| Night cistern | −4.7 m | Battered walls, twelve pillars, a raised water stage with steps, blue light; the foot of the spiral |
| Lantern hall | 0 m | 24 bulging bays with curved four-pane glass, an ogee gate at each compass point, an arcade of twelve ogee arches under the drum |
| 06:00 Garden terrace | 5.5 m | A round terrace on the hall's roof, cable rails |
| 07:00 Library | 10 m | Bookcase fins between four-pane windows |
| 08:00 Workshops | 14.5 m | Four corner rooms with sliding doors |
| 09:00 Gallery | 19 m | Screens with circular moon gates; four windows in the shape of the analemma |
| 10:00 Sky garden | 23.5 m | No outside walls: sixteen radial piers and corner planters |
| 11:00 Astronomer | 28 m | Twelve windows that go through the phases of the moon, full in the south |
| 12:00 Observatory | 32.5 m | A 9.6 m dome; each glass gore runs in one curved piece from the floor to the crown; a telescope stage |

**Circulation.** A square well runs up the middle with a lift standing free in it, reached over a bridge. Open flights with glass handrails cross the well, west side on one storey and east side on the next. The lift stops at 11:00; the last hour is climbed on foot. A spiral with cable rails leads down to the cistern.

Totals: 9 floors, 220 walls, 48 doors and passages, 96 windows, 8 stairs, 1 lift with 8 stops, 74 lights. The light goes from blue at night through red at dawn to white at noon.

## What it uses

- Wall types: `lantern` (bulging), `buttress` (battered) and `dome`, facing inward with `inwardToward`.
- Shared outlines on doors (`ogee`, `moon`) and on windows (`gore`, seven moon phases, `analemma`), and window glass that follows a curved wall.
- Regions as terraces and wells (`solid` and `void`), one storey with `boundaryMode: "intentional_open"`, a basement by `floor.insert`.
- Glass, cable and picket rails, `topRailSurface`, `stair.guard`, a deck with railed steps, half-height walls, sliding double doors.

## Checks

- `new --ops` with `--warnings-as-errors`: 0 errors, 0 warnings. `output/checks.json` has the route check.
- `godot-check --walk` (Godot 4.7): 116 of 116 walks, no failures. It notes about 1 m² of low headroom, under the round sides of the moon gates.
- `unreal-check --walk` (Unreal Engine 5.8): 116 of 116 walks, no failures; all 2,690 collision pieces arrive.

## Files

| Path | What it is |
| --- | --- |
| `output/analemma.building.json` | **The editable building** (schema 10). Open it in the web editor to continue by hand |
| `output/checks.json` | `validate --warnings-as-errors --reachability` report |
| `generate-transactions.mjs`, `storeys.mjs` | Work out the geometry and write the recipe |
| `analemma.edit.json` | The recipe: 601 operations |
| `views.json`, `godot-renders/` | Cameras and pictures |
| `build.sh` | Rebuilds everything into a new directory |

From the editor root:

```bash
authoring/analemma/build.sh ../analemma-work /path/to/godot
```
