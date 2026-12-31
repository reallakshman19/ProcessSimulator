import type { EngineFrame, SceneIr } from "../contracts/ir";
import type { PackExportArtifact, PackExporterDef } from "./types";
import type { DeclarativeExportTemplateSpec } from "./universalPackTypes";

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeCsvCell(raw: string | number): string {
  const s = String(raw);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

interface ExportRow {
  section: string;
  id: string;
  label: string;
  metric: string;
  value: string;
  unit: string;
}

function collectExportRows(
  tpl: DeclarativeExportTemplateSpec,
  scene: SceneIr,
  frame: EngineFrame | null,
): ExportRow[] {
  const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
  const rows: ExportRow[] = [];

  for (const sec of tpl.sections) {
    if (sec === "params") {
      for (const p of scene.params) {
        rows.push({
          section: "param",
          id: p.id,
          label: p.label,
          metric: p.control,
          value: (params[p.id] ?? p.value).toFixed(3),
          unit: p.unit,
        });
      }
    } else if (sec === "compartments") {
      for (const c of scene.sim_network?.compartments ?? []) {
        const lvl = frame?.network_levels?.[c.id] ?? (c.initial_inventory / Math.max(c.capacity, 1e-6));
        const pot = frame?.network_potentials?.[c.id] ?? 0;
        rows.push({
          section: "compartment",
          id: c.id,
          label: c.label ?? c.id,
          metric: c.is_boundary ? "boundary" : "holdup",
          value: `${(lvl * 100).toFixed(1)}% (P=${pot.toFixed(2)})`,
          unit: "level",
        });
      }
    } else if (sec === "links") {
      for (const l of scene.sim_network?.links ?? []) {
        const f = frame?.network_flows?.[l.id] ?? 0;
        const kind = l.kind ?? "flow";
        rows.push({
          section: "link",
          id: l.id,
          label: l.label ?? `${l.from_compartment} -> ${l.to_compartment}`,
          metric: kind,
          value: f.toFixed(4),
          unit: kind === "heat_transfer" ? "kW" : "u/s",
        });
      }
    } else if (sec === "nodes") {
      for (const n of scene.nodes) {
        rows.push({
          section: "node",
          id: n.id,
          label: n.name,
          metric: n.kind,
          value: `[${n.position.map((v) => v.toFixed(2)).join(", ")}]`,
          unit: scene.units.length,
        });
      }
    } else if (sec === "joints") {
      for (const j of scene.joints ?? []) {
        rows.push({
          section: "joint",
          id: j.id,
          label: j.id,
          metric: j.kind,
          value: "ratio" in j ? `ratio=${j.ratio}` : "kinematic",
          unit: "-",
        });
      }
    } else if (sec === "scenarios") {
      for (const sc of scene.scenarios ?? []) {
        rows.push({
          section: "scenario",
          id: sc.id,
          label: sc.label,
          metric: "preset",
          value: sc.description ?? Object.keys(sc.param_overrides ?? {}).join("; "),
          unit: "-",
        });
      }
    }
  }
  return rows;
}

function buildCsvArtifact(tpl: DeclarativeExportTemplateSpec, scene: SceneIr, frame: EngineFrame | null): PackExportArtifact {
  const rows = collectExportRows(tpl, scene, frame);
  const suffix = tpl.filename_suffix ?? tpl.id;
  const lines = [
    `# ${escapeCsvCell(tpl.title_prefix ?? tpl.label)},${escapeCsvCell(scene.scene_id)},t=${(frame?.sim_time_s ?? 0).toFixed(2)}s`,
    "section,id,label,metric,value,unit",
    ...rows.map((r) => [r.section, r.id, r.label, r.metric, r.value, r.unit].map(escapeCsvCell).join(",")),
  ];
  return { filename: `${scene.scene_id}_${suffix}.csv`, mimeType: "text/csv", content: lines.join("\n") + "\n" };
}

function buildHtmlCardArtifact(tpl: DeclarativeExportTemplateSpec, scene: SceneIr, frame: EngineFrame | null): PackExportArtifact {
  const rows = collectExportRows(tpl, scene, frame);
  const accent = tpl.accent_color ?? "#0284c7";
  const suffix = tpl.filename_suffix ?? tpl.id;
  const safeTitle = escapeHtml(tpl.title_prefix ? `${tpl.title_prefix}: ${scene.title}` : scene.title);
  const safeDesc = escapeHtml(scene.description ?? scene.scope_notice);
  const tbody = rows.map((r) =>
    `<tr><td>${escapeHtml(r.section)}</td><td><strong>${escapeHtml(r.label)}</strong></td><td>${escapeHtml(r.metric)}</td><td style="font-family:monospace">${escapeHtml(r.value)}</td><td>${escapeHtml(r.unit)}</td></tr>`
  ).join("");
  const hypBlock = tpl.include_hypothesis_box
    ? `<div class="card"><h2>Observations &amp; Notes</h2><div class="notes">Record your hypothesis and observed changes as you adjust the controls.</div></div>`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:#f8fafc;color:#0f172a}
    .sheet{max-width:880px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:14px;overflow:hidden}
    .hdr{background:${escapeHtml(accent)};color:#fff;padding:20px 24px}
    .hdr h1{margin:0 0 4px;font-size:22px}.hdr p{margin:0;font-size:13px;opacity:.92}
    .body{padding:18px 24px;display:grid;gap:14px}
    .card{border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px}
    h2{margin:0 0 8px;font-size:13px;text-transform:uppercase;color:${escapeHtml(accent)}}
    table{width:100%;border-collapse:collapse;font-size:12.5px}
    th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e2e8f0}
    th{background:#f1f5f9;font-size:11px;text-transform:uppercase;color:#475569}
    .notes{min-height:64px;border:1px dashed #94a3b8;border-radius:8px;padding:8px;font-size:12px;color:#64748b}
    .ftr{padding:10px 24px;background:#f1f5f9;font-size:11px;color:#64748b}
    @media print{body{padding:0;background:#fff}.sheet{border:none}}
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr"><h1>${safeTitle}</h1><p>${safeDesc}</p></div>
    <div class="body">
      ${hypBlock}
      <div class="card">
        <h2>Simulation Data Snapshot (t = ${(frame?.sim_time_s ?? 0).toFixed(2)} s)</h2>
        <table><thead><tr><th>Section</th><th>Name</th><th>Kind</th><th>Value</th><th>Unit</th></tr></thead><tbody>${tbody}</tbody></table>
      </div>
    </div>
    <div class="ftr">Exported by CutawayMotionStudio Universal Pack Engine (v0.20)</div>
  </div>
</body>
</html>`;
  return { filename: `${scene.scene_id}_${suffix}.html`, mimeType: "text/html", content: html };
}

/**
 * Compiles a 100% declarative `DeclarativeExportTemplateSpec` into a safe `PackExporterDef`.
 */
export function compileDeclarativeExporter(tpl: DeclarativeExportTemplateSpec): PackExporterDef {
  return {
    id: tpl.id,
    label: tpl.label,
    extension: tpl.format === "html_card" ? "html" : "csv",
    exportScene: (scene, frame) =>
      tpl.format === "html_card" ? buildHtmlCardArtifact(tpl, scene, frame) : buildCsvArtifact(tpl, scene, frame),
  };
}
