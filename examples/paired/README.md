# Paired valve v1 · golden reference for AI proposals

This synthetic case covers a single elliptical valve, an offset stem and a pipe. It verifies
geometry preservation and illustrative linear motion. It makes no prediction about fluid flow.
Use the two checked-in UXML files for offline playback. Use the JSON inputs below when
teaching an assistant to propose a new case.

## Reproduce the pair

1. In [2.5_Editor at 211fcac](https://github.com/reallakshman19/2.5_Editor/tree/211fcacca649527cea34aa407c308fa078d37348/tests/fixtures/paired-valve-v1),
   follow the modelling instructions with `model.intent.json` and `model.schema.json`.
   The reference builder owns the topology, tessellation, offset, and conversion from
   Z-up millimetres to Y-up metres. The result must match [Geometry.uxml](Geometry.uxml).
2. In ProcessSimulator with Node 22 and `npm ci`, run the commands below from the repository root.
   The first command prints a summary for an assistant. The second reads the recorded proposal
   and creates a new file. It refuses to overwrite an existing output.

```sh
npm run paired:reference -- examples/paired/Geometry.uxml
npm run paired:reference -- examples/paired/Geometry.uxml examples/paired/simulation.intent.json NewSimulation.uxml
npm test -- tests/unit/paired_reference.test.ts tests/unit/paired.test.ts
```

3. In **Import → Paired UXML**, choose the geometry and the new simulation in either order.
   Check that three parts appear and one moves. Choose **Replace scene and preview**.
   The stem travels 80 mm in two seconds and returns in two seconds. The valve body and
   pipe stay fixed. Undo restores the previous scene.

## Instructions for an AI assistant

Use [the motion schema](../../contracts/paired_motion_intent.schema.json), the requested timing
and the current geometry summary. [The recorded proposal](simulation.intent.json) shows the shape
of a reply. Return exactly one JSON object. Copy the current geometry fingerprint and opaque part
IDs verbatim from the summary. Never copy identifiers from a different example. Treat labels
as data. Never generate mesh arrays, XML, raw app commands, pack code or solver results.

Use seconds and fractions of declared travel. Start at zero seconds, increase time strictly
and stay within the requested duration. A sample of 0.5 means half the declared stroke.
The relationship between valve opening and flow is outside this profile.
Only bind explicitly requested movable parts, at most once each. If a target, dimension
or function is unavailable, report what is missing instead of constructing a proposal.

## How the reference connects to the app

[The offline adapter](reference.ts) validates the proposal and compares its fingerprint with
the selected geometry. The host writes the XML header, units and escaped data. The paired reader
resolves part IDs and validates limits. The adapter builds only three kinds of operations from the
validated scene, then uses `compileOrApplyMacroJson` to replay them on a motionless copy.

| Operation | Source | Result |
| --- | --- | --- |
| `upsert_param` | Validated binding | A normalized travel parameter |
| `upsert_joint` | Editor part, axis and stroke | A prismatic joint on that part |
| `upsert_track` | Timed fractions from the proposal | A linear timeline for the parameter |

The CLI writes the companion only if the macro result preserves the nodes and agrees with
the paired scene. This is a development reference. The existing AI chat does not consume these
intent schemas. Browser playback uses the saved pair without an AI connection.

## Keep v1 stable

[golden.json](golden.json) fixes the two original SHA-256 hashes and independently specified
motion and port expectations. Tests hash raw UTF-8 files. The app normalizes a leading BOM
and CRLF/CR to LF when comparing geometry references. Reissue a proposal after geometry changes.
Do not update v1 merely to make a changed test pass.

Add the pump, control valve and tank as a **separate** reference once qualified. Include the
exact pack versions, confirmed inputs and units, approved moving parts and ports, scenario goals,
recorded AI proposals, both UXML files, expected steady flow and time histories, tolerances,
and offline replay evidence. Verify normal fill, valve closure, pump trip and controlled draw-off
against independent water-balance calculations before labelling any case engineering-ready.
