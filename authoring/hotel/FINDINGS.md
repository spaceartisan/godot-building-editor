# Meridian Hotel findings

The hotel (see [README](README.md)) was the first building to use elevators, and the elevator feature was built alongside it. Each finding below was reproduced before the change, in Godot where it concerns Godot behaviour.

## Summary

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| E1 | Moving the exported `Car` node did not move the car's collision. The car's `AnimatableBody3D` was a child of a plain `Node3D` `Car`, and a synced `AnimatableBody3D` follows only its own local transform. In Godot, a ray at the second stop found nothing. The landing door leaves had the same structure. | High (the car could not carry anything) | **Fixed**: `Car` and each `DoorLeft`/`DoorRight` are the `AnimatableBody3D` nodes, with mesh and shapes as children. Without collision they export as `Node3D`. |
| E2 | The door width rule allowed doors whose leaves cannot open. A rule of "fits between the jambs" let a 2.2 m shaft have 1.1 m doors, the old defaults. A centre-opening leaf needs a pocket beside the opening, and those leaves would have slid into the shaft's side walls. | Medium (doors could not open without clipping) | **Fixed**: `doorWidth ≤ width/2 − 0.25` with a message that says why. Defaults became a 2.4 × 2.2 m shaft with 0.9 × 2.1 m doors (2.6 m wide since E6). Each landing exports `metadata/leaf_travel`, the slide that fully opens it. |
| E3 | Closed landing doors exactly filled the opening, so light from the lobby showed as bright seams along the jambs (Godot render from inside the car) | Low (visual) | **Fixed**: the leaves overlap each jamb by 5 cm and reach 2 cm below the landing floor |
| E4 | Elevator problems in the web editor's Checks panel had no **Show** button. The target type `elevator` was unknown to the diagnostic navigation. | Low (usability) | **Fixed**: **Show elevator** goes to the lowest served floor, centres the shaft and opens the **Elevators** panel at that lift |
| E5 | `inspect --entities` did not list elevators | Low | **Fixed** |
| E6 | At the widest allowed door, the opened landing leaves entered the shaft's side walls by 5 cm. `leaf_travel` was half the door plus the jamb overlap, though half the door already clears the opening. | Low (visual, edge case) | **Fixed**: `leaf_travel` is half the door width. The door rule is now width/2 − 0.35 m, because the new car doors pocket inside the car's side walls, which is the tighter fit. |

## Observations (no change)

- **The probes are built in now.** `godot-check --assets` runs an elevator probe on every exported lift (car floor at each stop, closed and opened doors, clear shaft), so other buildings get the same check without a hand-written script. A copy of the export with the car's floor collision removed fails it (`elevator-engine-tests.mjs`).
- **Lifts are not navmesh links.** The Godot navmesh probe reaches every room through the stairs only. That is expected: a navmesh cannot ride a moving platform, and navigation is Godot's job (README **Scope**). The tool's route check does link the landings, so a building that relies on lifts passes it; the game must add `NavigationLink3D`s or its own lift logic. This is now stated in the README's scope table and in this README.
- **Sill gap.** From inside the car, the 0.1 m gap between the car floor and the landing doors catches a sliver of lobby light. Real lifts have this gap too, so it stays.
- **Custom render cameras are not checked.** `godot-check --render` places its automatic eye-level views clear of collision, but `--views` cameras are used exactly as given. A first camera for room 305 stood inside its bathroom wall and rendered a blank grey frame. Choose eyes inside rooms (here, next to the entry door).
- **Recipe order matters.** An opening can only reference a wall added earlier in the same recipe. The generator first added the corridor's south wall after the doors on it, and `edit` stopped with `Unknown host wall: l2-cor-s` before saving anything. The message was clear; the fix was in the generator.

## What worked first time

The full hotel (771 operations, 242 walls, 151 doors, 16 rooms per guest floor with bathrooms) passed `--warnings-as-errors` and the route check on its first complete build. No T-junction, opening-clearance or ceiling problem appeared. Partitions ending on the corridor and facade walls, bathroom corners and doors placed with `at: {x, z}` all validated as written.

## The 1.5.0 rebuild

- **No glass doors.** A lobby behind solid doors looked wrong, and no door could be glazed. `glazed: true` was added for exterior, room and sliding doors.
- **A false eaves warning.** The lobby void on floor 2 was reported as lying under roof eaves, with three stories above it. Only a story with a roof of its own is checked now.
- **Runaway wall meshes.** With `slabsByRoom`, a room boundary that only touched a wall face left a zero-width sliver, and every later boundary on the same line doubled it. Four lobby and corridor walls grew to between 32,000 and 131,000 triangles, nearly all with no area. Godot loaded them; Unreal's import never finished. Faces are now cut only when they lie on both sides of a boundary, and a test compares areas and triangle counts.
- **`godot-check` stopped with "Maximum call stack size exceeded"**: those meshes made lines too long for the scene checker's text pattern. It now reads lines of any length.
- **A false lift failure in Unreal.** `unreal-check` never closed the car doors it had slid open. After five stops, Lift A's door stood in front of Lift B. The check now closes them, and confirms it.
