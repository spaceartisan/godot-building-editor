# Analemma findings

What building [Analemma](README.md) showed about the tool. Each item was fixed in the tool rather than designed around, in shared code, for the web editor and the CLI, Godot and Unreal.

| Finding | Status |
| --- | --- |
| A1 A window with a frame could not stand in a wall that bends or leans; only an empty hole could | **Added:** frame, glazing bars, glass and collision follow the wall's profile |
| A2 Outlines (`shapeId`) worked on doors only, so glass could not taper with a dome facet or be round | **Added:** windows take any shared outline, and one without a flat bottom, such as a circle |
| A3 A window near a leaning corner was refused for the narrowest point of the whole wall | **Fixed:** where two walls meet, only the heights of the window count, and the wall above it is cut at the corner |
| A4 Shaped walls became thousands of thin plates of collision in the `.glb` (11,014 pieces for this tower) | **Fixed:** they are exported as the solids they are built from: 2,690 pieces in all, and solid inside |
| A5 A sliver among those pieces made Unreal drop nearly all of a mesh's collision; `unreal-check` caught it | **Fixed:** shaped windows are cut in level bands, and pieces under 2 mm are left out |
| A6 `godot-check --render` left whole storeys black: Godot's Compatibility renderer draws 32 lights, 8 per mesh, by default | **Fixed** for renders, which now allow 256 and 32. A game sets its own limits, see LLM_GUIDE |
| A7 An open-topped dome warned about roof and ceiling joints it does not have | **Fixed:** no warning for the top edge of a top storey with no ceiling and no roof |
| A8 The lift shaft always rises to the full height of its top storey, so it filled the dome | Open. The lift stops one storey lower here |
| A9 Framed doors still need a straight stretch of wall | Accepted: a door leaf is flat. The dome has a 2.9 m upright foot for its doors |
