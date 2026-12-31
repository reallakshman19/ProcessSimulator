# Process Piping hydraulic networks

The built-in Process Piping pack supplies the [hydraulic-network-v1 contract](../../contracts/hydraulic_network.schema.json). The profile is independent of the sample filenames, hashes and equipment tags. It needs explicit assignments to the current geometry. The host calculates trajectories and supplies macro operations. AI supplies editable input data only.

## Try a network

Open Import → Choose paired UXML and select the geometry and companion together.

| Geometry | Companion | Expected level at 8 s before reset |
|---|---|---|
| [Original editor download](../water-system/Geometry.uxml) | [Golden.simulation.uxml](Golden.simulation.uxml) | A 1.006584 m |
| [Twin.uxml](Twin.uxml) | [Twin.simulation.uxml](Twin.simulation.uxml) | A 0.905991 m and B 0.779901 m |

To author a case, load the geometry alone and expand AI motion proposal → Process Piping → hydraulic network. Provide the prompt, confirmed assignments, hydraulic connections, coefficients, operating limits and boundary conditions to the AI. Paste its JSON or use [Twin.json](Twin.json) directly. Verify motion, inspect SI inputs and part assignments, and review the predicted levels and transferred volumes. Save Simulation.uxml to retain model inputs. Replace scene and preview starts the loop. Undo restores the prior scene.

For a steady example use [Golden.json](Golden.json) with analysis set to steady and initial_m set to null. The expected level is 1.3 m. For custom projects obtain a fresh digest and exact part IDs from the prompt. The host checks the fingerprint, unique assignments, motion types and gauge stroke. A person must confirm physical correspondence, port topology and values. A matching mesh fingerprint alone cannot establish these.

## Reference and assumptions

Twin.uxml was produced with the [editor export helper](https://github.com/reallakshman19/2.5_Editor/blob/0464beb812700363402c0125166ff1e34a653c49/tests/water-export.mjs) at commit 0464beb. The input records were the concatenation of `waterComponents({prefix:"A-"})` and `waterComponents({prefix:"B-",y:3000,tankDiameter:2000,tankHeight:2700,stroke:200})`. Dimensions are in mm. The tank area uses the inside diameter after subtracting two 12 mm walls. The twin export was generated in Node. Keep the downloaded files together because an independent export may have a different fingerprint.

Both trains share an assumed supply at zero head. Pump A trips at 4 s. Valve B closes linearly from 5 to 6 s. ExternalTransfer is an assumed one-way hydraulic connection from A to B outside the drawn model. It transfers about 0.070052 m³. Supply and withdrawal boundaries are also external. Pump and loss coefficients are synthetic. No pipe dimensions or coefficients are inferred from the mesh.

## Model limits

- Choose 1–8 prescribed-head boundaries, 1–8 constant-area open tanks and 1–16 directed pipes. All heads share one datum. Tanks have head equal to base_m plus level. Each pipe has ideal reverse-flow prevention, optional pump and optional valve. Parallel paths and tank-to-tank transfer are supported. No zero-volume junctions or reverse flow.
- In SI, flow is √(max(0, upstream head + pump shutoff head − downstream head) / (pipe resistance + pump curve coefficient + valve resistance / opening²)). Omit absent terms. All quadratic coefficients use s²/m⁵. A tripped pump or closed valve isolates the link. Pump head is shutoff head minus curve coefficient times squared flow.
- Net inflow minus demand equals area times rate of level change. Dynamic runs use explicit midpoint at 1/32 s. A comparison with 1/16 s rejects local level differences above 1 µm per 1/8 s output interval. This is a local diagnostic without a bound on global error. Events start at integer seconds. The horizon is 1–60 s.
- Steady runs use coupled scalar bisections for up to 80 sweeps. Each tank must have an active path to a prescribed head and absolute flow imbalance below 10⁻⁹ m³/s. Failure to converge does not prove no solution exists. Cases outside declared level limits fail. The final inventory discrepancy must be below 10⁻⁷ m³ per tank.
- Level gauges use full travel from zero to max_m. Stems display opening fraction. Rotors show a symbolic sweep over the run until trip. TypeScript computes samples at import. Editing playback tracks does not recompute hydraulics. The companion remains the input of record.
- Uncalibrated educational examples only. The model omits inertia, pressure transients, cavitation, thermal effects and detailed drive dynamics. Independent engineering qualification remains outstanding.

Run `npx vite-node examples/hydraulic-network/generate.ts` to regenerate companions from the two JSON inputs. Run `npx vitest run tests/unit/hydraulic_network.test.ts` for conservation, analytic steady balances, geometry checks and replay. The browser workflow is in tests/e2e/hydraulic-network.spec.ts.
