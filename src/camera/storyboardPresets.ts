import type { SceneIr, StoryboardShotSpec, TrackSpec, Vec3 } from "../contracts/ir";
export type StoryboardPresetId = "explainer_3shot" | "orbit_360" | "explode_showcase" | "cutaway_walkthrough";
const r3 = (n: number): number => Math.round(n * 1000) / 1000, rv = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];
export function estimateSceneBounds(scene: SceneIr): { center: Vec3; radius: number } {
  if (!scene.nodes.length) return { center: [0, 0, 0], radius: 4 };
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const n of scene.nodes) { const [x, y, z] = n.position; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
  return { center: rv([(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5]), radius: r3(Math.max(3.5, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ)) * 0.65) };
}
export function buildStoryboardPreset(scene: SceneIr, preset: StoryboardPresetId): StoryboardShotSpec[] {
  const { center, radius } = estimateSceneBounds(scene), [cx, cy, cz] = center, d = Math.max(9.0, radius * 2.5), dur = Math.max(6, scene.solver.duration_s);
  if (preset === "explainer_3shot") {
    const t1 = r3(dur / 3), t2 = r3((dur * 2) / 3);
    return [
      { id: "shot_establish", title: "1. Establishing Overview", caption: `${scene.title} — full assembly framing.`, start_s: 0, end_s: t1, camera_position: rv([cx - d * 0.3, cy + d * 0.12, cz + d * 0.95]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "ease_in_out_cubic", explode_factor: 0 },
      { id: "shot_closeup", title: "2. Cutaway Internals Close-Up", caption: "Inspecting internals & active flow.", start_s: t1, end_s: t2, camera_position: rv([cx + d * 0.15, cy + d * 0.08, cz + d * 0.6]), camera_target: rv([cx + radius * 0.2, cy, cz]), fov_deg: 34, ease: "ease_in_out_cubic", explode_factor: 0 },
      { id: "shot_hero", title: "3. Elevated Hero Summary", caption: "Three-quarter overview.", start_s: t2, end_s: r3(dur), camera_position: rv([cx + d * 0.28, cy + d * 0.28, cz + d]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "ease_in_out_cubic", explode_factor: 0 },
    ];
  }
  if (preset === "orbit_360") { const seg = r3(dur / 4); return [0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 2; return { id: `shot_orbit_${k + 1}`, title: `Orbit ${k * 90}°`, caption: `Orbital view (${k * 90}°).`, start_s: r3(k * seg), end_s: k === 3 ? r3(dur) : r3((k + 1) * seg), camera_position: rv([cx + Math.sin(a) * d, cy + d * 0.18, cz + Math.cos(a) * d]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "linear", explode_factor: 0 }; }); }
  if (preset === "explode_showcase") {
    const t1 = r3(dur * 0.25), t2 = r3(dur * 0.55), t3 = r3(dur * 0.8);
    return [
      { id: "shot_assembled", title: "1. Assembled State", caption: "Baseline cutaway.", start_s: 0, end_s: t1, camera_position: rv([cx, cy + d * 0.1, cz + d * 0.95]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "ease_in_out_cubic", explode_factor: 0 },
      { id: "shot_explode_open", title: "2. Exploded Teardown", caption: "Sub-assemblies separate.", start_s: t1, end_s: t2, camera_position: rv([cx + d * 0.4, cy + d * 0.26, cz + d * 1.15]), camera_target: rv([cx, cy, cz]), fov_deg: 40, ease: "ease_in_out_cubic", explode_factor: 0.85 },
      { id: "shot_explode_detail", title: "3. Sub-Assembly Inspection", caption: "Separated internals.", start_s: t2, end_s: t3, camera_position: rv([cx - d * 0.3, cy + d * 0.18, cz + d * 0.85]), camera_target: rv([cx, cy, cz]), fov_deg: 35, ease: "ease_in_out_cubic", explode_factor: 0.85 },
      { id: "shot_reassemble", title: "4. Reassembly Return", caption: "Operating position.", start_s: t3, end_s: r3(dur), camera_position: rv([cx, cy + d * 0.1, cz + d * 0.95]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "ease_in_out_cubic", explode_factor: 0 },
    ];
  }
  const s = r3(dur / 4);
  return [
    { id: "shot_left", title: "1. Upstream Feed", caption: "Inspecting suction & rotating machinery.", start_s: 0, end_s: s, camera_position: rv([cx - radius * 0.9, cy + d * 0.08, cz + d * 0.65]), camera_target: rv([cx - radius * 0.65, cy, cz]), fov_deg: 36, ease: "ease_in_out_cubic", explode_factor: 0 },
    { id: "shot_center", title: "2. Auto-Routed Header & Valves", caption: "Tracking socket-routed flow line.", start_s: s, end_s: r3(s * 2), camera_position: rv([cx, cy + d * 0.12, cz + d * 0.65]), camera_target: rv([cx, cy, cz]), fov_deg: 35, ease: "ease_in_out_cubic", explode_factor: 0 },
    { id: "shot_right", title: "3. Downstream Vessel & Relief", caption: "Receiving drum cutaway & spring relief.", start_s: r3(s * 2), end_s: r3(s * 3), camera_position: rv([cx + radius * 0.9, cy + d * 0.14, cz + d * 0.65]), camera_target: rv([cx + radius * 0.65, cy, cz]), fov_deg: 36, ease: "ease_in_out_cubic", explode_factor: 0 },
    { id: "shot_wide", title: "4. Full Skid Elevation", caption: "Complete dual-macro cutaway overview.", start_s: r3(s * 3), end_s: r3(dur), camera_position: rv([cx, cy + d * 0.14, cz + d * 1.05]), camera_target: rv([cx, cy, cz]), fov_deg: 38, ease: "ease_in_out_cubic", explode_factor: 0 },
  ];
}
export function compileStoryboardToTracks(shots: StoryboardShotSpec[], existingTracks: TrackSpec[], loopScene: boolean): { tracks: TrackSpec[]; maxDuration: number } {
  const ordered = [...shots].sort((a, b) => a.start_s - b.start_s), preserved = existingTracks.filter((t) => !["camera.position", "camera.target", "camera.fov_deg", "assembly.explode"].includes(t.target));
  if (!ordered.length) return { tracks: preserved, maxDuration: 6 };
  const posKfs: { t: number; v: Vec3; ease: StoryboardShotSpec["ease"] }[] = [], tgtKfs: { t: number; v: Vec3; ease: StoryboardShotSpec["ease"] }[] = [], fovKfs: { t: number; v: number; ease: StoryboardShotSpec["ease"] }[] = [], expKfs: { t: number; v: number; ease: StoryboardShotSpec["ease"] }[] = [];
  let hasExp = false, lastT = -1;
  ordered.forEach((sh, i) => { let t = r3(Math.max(0, sh.start_s)); if (t <= lastT) t = r3(lastT + 0.05); lastT = t; posKfs.push({ t, v: rv(sh.camera_position), ease: i === 0 ? "linear" : sh.ease }); tgtKfs.push({ t, v: rv(sh.camera_target), ease: i === 0 ? "linear" : sh.ease }); fovKfs.push({ t, v: r3(sh.fov_deg), ease: i === 0 ? "linear" : sh.ease }); if (typeof sh.explode_factor === "number") { hasExp = true; expKfs.push({ t, v: r3(sh.explode_factor), ease: i === 0 ? "linear" : sh.ease }); } });
  const end = r3(Math.max(lastT + 0.1, ordered[ordered.length - 1].end_s)), fin = loopScene ? ordered[0] : ordered[ordered.length - 1];
  posKfs.push({ t: end, v: rv(fin.camera_position), ease: fin.ease }); tgtKfs.push({ t: end, v: rv(fin.camera_target), ease: fin.ease }); fovKfs.push({ t: end, v: r3(fin.fov_deg), ease: fin.ease });
  if (hasExp) expKfs.push({ t: end, v: r3(fin.explode_factor ?? 0), ease: fin.ease });
  const next: TrackSpec[] = [...preserved, { id: "sb_cam_pos", target: "camera.position", value_type: "vec3", keyframes: posKfs }, { id: "sb_cam_tgt", target: "camera.target", value_type: "vec3", keyframes: tgtKfs }, { id: "sb_cam_fov", target: "camera.fov_deg", value_type: "scalar", keyframes: fovKfs }];
  if (hasExp) next.push({ id: "sb_explode", target: "assembly.explode", value_type: "scalar", keyframes: expKfs });
  return { tracks: next, maxDuration: end };
}
