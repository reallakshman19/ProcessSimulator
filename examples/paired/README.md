# Paired UXML valve example

Use Import → Paired UXML and select Geometry.uxml and Simulation.uxml together.
Review the three parts and choose Replace scene and preview. The stem travels
80 mm in two seconds and returns in two seconds. The pipe and body stay fixed.
Undo restores the previous scene. Geometry alone can generate this same
illustrative companion using Save Simulation.uxml.

Geometry comes from valveFixture() in tests/paired-geometry.mjs in
reallakshman19/2.5_Editor at deec46148806d95589cd6e4c7a63478f650d8aa5.
To regenerate it from that repository, run

    node --input-type=module -e "import {valveFixture} from './tests/paired-geometry.mjs';import {writeFileSync} from 'node:fs';writeFileSync('Geometry.uxml',valveFixture())"

Both files use metres, Y-up world coordinates and seconds. The geometry header
identifies the project and revision. The companion also stores SHA-256 of
the UTF-8 geometry XML after BOM removal and newline normalization. A mismatch
requires regenerating the companion. This detects changes, not authorship.

Each motion binding names one declared prismatic part. Samples are pairs of
seconds and stroke fraction in [0,1]. This preview has no hydraulic solver,
AI inference, pack dependencies or engineering accuracy claim. Materials and
nested authoring hierarchy are outside this first mesh interchange.
