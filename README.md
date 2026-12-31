# Cutaway Motion Studio v0.22.0 — Generalized 5-Layer Simulation Platform

A scalable, zero-backend 3D simulation, cutaway, and interactive STEM platform built to expand seamlessly across **Process Simulation**, **Architecture / Building Simulation**, **Mechanical Kinematics**, and **Kids' STEM Science Projects**.

## 5-Layer Generalized Architecture

1. **Layer 1 — Neutral Core Contracts (`src/contracts/ir.ts`, `validate.ts`, `contracts/*.schema.json`)**
   - Single backwards-compatible `SceneIr` contract supporting `sim_network` (Compartments + Flow Links + Carried Scalars), `rules` (including closed-loop `pid` controllers), `scenarios` (one-click upsets & "What If?" experiments), `joints` (`revolute`, `prismatic`, `gear_couple`, `explode_group`, `crank_slider`, `ik_2bone`), 6-plane Section Boxes, selective `clip_mask`, and GPU `reveal` sweeps.
2. **Layer 2 — Headless Universal Simulation Kernel (`rust/crates/motion-core/`, `src/sim/`)**
   - **Universal Compartment–Link Effort–Flow Solver (`network.rs` / `simNetwork.ts`):** One 4-equation physics core drives process drums/pumps/PSVs, building thermal/HVAC/door-coupled smoke, hydroelectric dams, and cutaway volcanoes.
   - **PID Control with Anti-Windup (`rules.rs`), Rigid Kinematics & 2-Bone Analytic IK (`engine.rs`), and Zero-Copy `Float32Array` `node_slab` streaming.**
3. **Layer 3 — Pluggable Domain Packs & Connectors (`src/packs/`, `src/macros/socketRouter.ts`, `src/import/`)**
   - `process-piping` (`pipe`), `architecture` (`duct_rect`, `structural_member`, DXF 3D Floorplan Extruder, IFC/BIM Importer), `mechanical` (`structural_member`), and `kids-stem` (`wire`, `water_channel`, Hydro Dam, Solar House, Cutaway Volcano).
   - Register new domain packs via `registerDomainPack()` and new connector types via `registerRouteStrategy()` with zero core changes.
4. **Layer 4 — Universal Presentation Engine (`src/render/`, `src/runtime/useSimulationRuntime.ts`, `src/ui/SimMonitorPanel.tsx`, `WhenThenRuleBuilder.tsx`)**
   - Zero-React 60 FPS `SceneCanvas`, GPU `InstancedMesh` batching, reveal/ghost shaders, soft sun shadows, live multi-pen **Strip-Chart Trend Recorder**, **Scenario / "What If?" Trigger Bar**, and visual **"When → Then" Cause-and-Effect Rule Builder**.
5. **Layer 5 — Swappable Audience UI Shells (`src/shells/`)**
   - **Pro Studio Shell (`?shell=studio`):** Full engineering, architecture, CAD/BIM, timeline, and JSON workspace.
   - **Kids STEM Lab Shell (`?shell=kids`):** Friendly project cards, "What If?" buttons, big sliders, "When → Then" rules, and 1-click presentation video recording.
   - Register additional shells (e.g., Architect Mode, Kiosk Viewer) via `registerAudienceShell()`.

## Quick Start

```bash
npm ci
cargo test --manifest-path rust/Cargo.toml --workspace
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm run build:wasm
npm run typecheck
npm test
npm run dev
```

Open `http://localhost:5173/?shell=kids` to launch directly in Kids STEM Lab mode, or toggle between **Pro Studio** and **Kids Lab** live in the header.
