# Water hydraulics v1

Select [Geometry.uxml](../water-system/Geometry.uxml) and one companion here in Import → Choose paired UXML. Check the SI inputs and balance before choosing Replace scene and preview. The five cases use the same reference mesh. The previous illustrative examples remain available.

| Companion | Boundary conditions | Level at 8 s before loop reset |
|---|---|---|
| steady.uxml | Solve for full-open equilibrium | 1.3000 m |
| normal.uxml | Start at 1 m with pump running | 1.0066 m |
| pump_trip.uxml | Stop pump at 4 s | 0.9418 m |
| valve_closure.uxml | Close linearly over 3–4 s | 0.9351 m |
| draw_off.uxml | Raise external demand by 50% at 4 s | 0.9760 m |

## Assumptions and limits

This is a reduced-order, uncalibrated model for a single reference assembly. It is unsuitable for equipment sizing, protection studies or operating decisions. No measured curve, certified valve data or plant boundary conditions were supplied.

- The open tank and supply are at atmospheric pressure. Supply free surface is at tank bottom datum. Water density is constant. The tank cross-section A is π(0.788 m)² from the [editor](https://github.com/reallakshman19/2.5_Editor/blob/0464beb812700363402c0125166ff1e34a653c49/core/engineering/water-system.js) defaults of 1600 mm OD and 12 mm wall. The assumed external demand is a boundary flow without a drawn outlet.
- Level h stays within 0.54–2 m to keep the inlet submerged and stay within gauge range. Calculations outside that range fail. The external marker displays h / 2 as a fraction of travel relative to its rest position. Rotor motion is symbolic at four turns per loop. It does not represent rated motor speed.
- Head is measured in metres of water, flow Q in m³/s and quadratic coefficients in s²/m⁵. A running pump develops H − P Q². Pipe and valve losses are (R + V / u²) Q² for opening u. Thus Q = √(max(0,H − h) / (P + R + V / u²)). An ideal check valve prevents reverse flow. A stopped pump or closed valve gives zero inflow.
- The sample H, P, R, V and demand D are 4, 1000, 500, 1500 and 0.03 respectively. At full opening the steady balance is h = H − (P + R + V) D². The steady input requires a null initial level. Dynamic cases integrate A dh/dt = Q − D by explicit midpoint at 1/32 s. The equilibrium shown in review refers to original full-open conditions.
- The model neglects pipe inertia, water hammer, cavitation, motor transients and thermal effects. TypeScript solves on import. Playback uses sampled tracks for level, head, inflow and demand alongside the three mechanical tracks. Editing a track does not rerun hydraulics.

## AI and macro workflow

Load the geometry alone and open AI motion proposal. Use the water prompt with explicitly supplied coefficients or paste [pump_trip.json](pump_trip.json) directly into Motion proposal. Choose Verify motion. Review the inputs, save Simulation.uxml, then approve the preview.

The [schema](../../contracts/water_hydraulics.schema.json) pins the geometry fingerprint. Supply physical inputs only. The host computes all samples and maps the three fixed roles. The compiler upserts parameters, joints and timeline tracks on the matching eight-second rest scene. The companion carries the model inputs so reimport solves again. Preserve the companion to retain input provenance.

Run `npx vite-node examples/water-hydraulics/generate.ts` to regenerate companions and `npx vitest run tests/unit/water_hydraulics.test.ts` to compare macro replay, analytic elapsed time, volume balance, event timing and rejection cases.
