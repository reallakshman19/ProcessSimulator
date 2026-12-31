# Pump, control valve and tank • illustrative golden fixture

In ProcessSimulator, open Import → Choose paired UXML. Select Geometry.uxml and one scenario UXML together. Check for 12 parts and 3 animated parts. Choose Replace scene and preview. Undo restores the previous scene.

| Companion | Event | Level at 8 s before reset |
| --- | --- | --- |
| Normal.uxml | Pump running and valve open | 90% |
| ValveClosure.uxml | Valve closes linearly from 3 to 4 s | 45% |
| PumpTrip.uxml | Rotor stops at 4 s | 50% |
| DrawOff.uxml | Withdrawal starts at 4 s | 30% |

The external marker starts at 10%. Each 0.25 s step uses the midpoint net rate in fractions per second, 0.1 × running × opening minus withdrawal. Withdrawal is 0.15 while active. The rotor completes four turns in eight seconds at full speed. The stem travels 150 mm and the marker travels up to 2 m. These are scripted animations. They make no hydraulic predictions and do not qualify an engineering solver.

## Reusing this example with AI

1. In [2.5_Editor](https://github.com/reallakshman19/2.5_Editor/tree/0464beb812700363402c0125166ff1e34a653c49), use Equipment 3D → Process palette → Insert into model → Show in canvas. Export simulation geometry as Water system with Keep process motion selected. The checked-in Geometry.uxml is the Chromium download. Preserve it byte for byte. Even small differences in mesh rounding can change the fingerprint.
2. For a new export, use describeGeometry in [pairedMotionIntent.ts](../../src/macros/pairedMotionIntent.ts). Give the AI the resulting fingerprint and movable part IDs, axes and travel limits. Confirm the intended roles and events with the user. Never reuse this example's fingerprint for a different export.
3. Request one [motion intent](../../contracts/paired_motion_intent.schema.json) like [Normal.intent.json](Normal.intent.json). Samples pair time in seconds with a fraction of declared travel. A rotor fraction of 0.5 means 720 degrees here. The editor owns the mesh and pivot. The AI supplies motion samples only.
4. Pass the proposal and original geometry to compileMotionIntent. It validates the pair, produces the companion XML and replays macro-operations-v1 parameter, joint and track upserts against the rest scene. Review the staged result before replacement.

## Verification

Run `npx vite-node examples/water-system/generate.ts` from the simulator root to rebuild the four intents and companions. This leaves golden.json untouched. Run `npx vitest run tests/unit/water_system.test.ts` to verify hashes, macro replay, pivot stability and motion. Review changed files before updating any reference hashes. The browser test is tests/e2e/water-system.spec.ts.
