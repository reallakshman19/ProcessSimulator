import type { Vec3 } from "../../contracts/ir";
import { sha256Hex } from "../sha256";
import type { ImportDiagnostic } from "../types";
import { addV, computeBendSetback, distV, parseDirectionVector } from "./orientation";
import type { BlueprintEquipment, UxmlAdapterGraph, UxmlAnchor, UxmlBlueprintIntentV1, UxmlCompileResult, UxmlComponent, UxmlPipeline, UxmlPort, UxmlSegment, UxmlSupport } from "./types";
import { toUxmlXml } from "./uxmlWriter";
const r3 = (n: number): number => Math.round(n * 1000) / 1000, pt3 = (v: Vec3) => ({ x: r3(v[0]), y: r3(v[1]), z: r3(v[2]) });
const DEF_LEN: Record<string, number> = { FLANGE: 110, BLIND_FLANGE: 110, GASKET: 16, VALVE: 420, REDUCER_CONCENTRIC: 260, REDUCER_ECCENTRIC: 260, TEE: 340, CAP: 160 };
export async function compileBlueprintToUxml(rawIntent: unknown): Promise<UxmlCompileResult> {
  if (!rawIntent || typeof rawIntent !== "object" || Array.isArray(rawIntent)) return { ok: false, diagnostics: [{ severity: "error", code: "BP_NOT_OBJECT", message: "Blueprint root must be object." }] };
  const o = rawIntent as Partial<UxmlBlueprintIntentV1>;
  if (o.schema_version !== "uxml-blueprint-intent-v1") return { ok: false, diagnostics: [{ severity: "error", code: "BP_SCHEMA_VERSION", message: "Expected uxml-blueprint-intent-v1." }] };
  if (!o.title || !o.units?.length) return { ok: false, diagnostics: [{ severity: "error", code: "BP_INCOMPLETE", message: "Requires title & units." }] };
  const intent = o as UxmlBlueprintIntentV1, diags: ImportDiagnostic[] = [], intentSha = await sha256Hex(new TextEncoder().encode(JSON.stringify(intent)).buffer);
  const pipelines: UxmlPipeline[] = [], components: UxmlComponent[] = [], anchors: UxmlAnchor[] = [], ports: UxmlPort[] = [], segments: UxmlSegment[] = [], supports: UxmlSupport[] = [], counts: Record<string, number> = {}, attachments = new Map<string, { point: Vec3; portId: string }>();
  const bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; }, conf = intent.provenance || "AI_BLUEPRINT_ILLUSTRATIVE", unitUpper = intent.units.length.toUpperCase();
  let seq = 1; const nextId = (pre: string, exp?: string) => (exp && !components.some((c) => c.id === exp) ? exp : `${pre}-${String(seq++).padStart(3, "0")}`);
  const addA = (cid: string, role: string, p: Vec3) => { const id = `${cid}_${role}`; anchors.push({ id, componentId: cid, role, point: pt3(p), confidence: conf }); return id; };
  const addP = (cid: string, aid: string, role: string, p: Vec3, bore: number | null, conn: string | null = null) => { const id = `${cid}_PORT_${role}`; ports.push({ id, componentId: cid, anchorId: aid, role, point: pt3(p), bore, connectedPortId: conn }); if (conn) { const other = ports.find((x) => x.id === conn); if (other && !other.connectedPortId) other.connectedPortId = id; } return id; };
  for (const eq of (intent.equipment ?? []) as BlueprintEquipment[]) {
    const d = parseDirectionVector(eq.axis ?? (eq.kind === "VESSEL_VERTICAL" ? "+Y" : "+X")), hl = eq.tan_to_tan_mm * 0.5, ep1 = addV(eq.origin, d, -hl), ep2 = addV(eq.origin, d, hl), eqId = nextId("EQ", eq.id);
    components.push({ id: eqId, type: eq.kind, normalizedType: eq.kind, pipelineRef: eqId, name: eq.name || eqId, bore: eq.od_mm, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: eq.od_mm, lengthMm: eq.tan_to_tan_mm }, cutaway: eq.cutaway !== false }, anchorIds: [addA(eqId, "EP1", ep1), addA(eqId, "EP2", ep2), addA(eqId, "POS", eq.origin)], confidence: conf }); bump("EQUIPMENT");
    const isV = Math.abs(d[1]) > 0.9, r0: Vec3 = isV ? [1, 0, 0] : [0, 1, 0], r90: Vec3 = isV ? [0, 0, 1] : [d[1] * r0[2] - d[2] * r0[1], d[2] * r0[0] - d[0] * r0[2], d[0] * r0[1] - d[1] * r0[0]], sR = eq.od_mm * 0.5;
    for (const nz of eq.nozzles ?? []) {
      const nzId = nextId("NZ", `${eqId}.${nz.id}`), f = Math.max(0, Math.min(1, nz.station_frac)), b = addV(ep1, d, f * eq.tan_to_tan_mm);
      let od: Vec3, sp: Vec3;
      if (nz.role === "AXIAL_START" || (f <= 0.001 && nz.clock_deg === 270 && !isV)) { od = [-d[0], -d[1], -d[2]]; sp = addV(ep1, od, sR * 0.5); }
      else if (nz.role === "AXIAL_END" || (f >= 0.999 && nz.clock_deg === 90 && !isV)) { od = [...d]; sp = addV(ep2, od, sR * 0.5); }
      else { const rad = (nz.clock_deg * Math.PI) / 180; od = [r0[0] * Math.cos(rad) + r90[0] * Math.sin(rad), r0[1] * Math.cos(rad) + r90[1] * Math.sin(rad), r0[2] * Math.cos(rad) + r90[2] * Math.sin(rad)]; sp = addV(b, od, sR); }
      const fp = addV(sp, od, nz.projection_mm), na1 = addA(nzId, "EP1", sp), na2 = addA(nzId, "EP2", fp), np2 = addP(nzId, na2, "NOZZLE_FACE", fp, nz.od_mm, null);
      components.push({ id: nzId, type: "NOZZLE", normalizedType: "NOZZLE", pipelineRef: eqId, name: nzId, bore: nz.od_mm, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: nz.od_mm } }, anchorIds: [na1, na2], portIds: [np2], confidence: conf });
      attachments.set(`${eq.id}.${nz.id}`, { point: fp, portId: np2 }); bump("NOZZLE");
    }
  }
  for (let ri = 0; ri < (intent.routes ?? []).length; ri++) {
    const rt = intent.routes![ri]; pipelines.push({ id: `LINE_${ri + 1}`, pipelineRef: rt.line_no, lineNo: rt.line_no, spec: rt.spec ?? "CONCEPT" });
    let curPt: Vec3 = [0, 0, 0], prevPort: string | null = null;
    if (Array.isArray(rt.start_at)) curPt = [...rt.start_at]; else if (typeof rt.start_at === "string") { const a = attachments.get(rt.start_at); if (!a) return { ok: false, diagnostics: [{ severity: "error", code: "BP_UNKNOWN_ATTACHMENT", message: `Unknown start_at '${rt.start_at}'.` }] }; curPt = [...a.point]; prevPort = a.portId; }
    const dirs = rt.legs.map((l) => parseDirectionVector(l.dir)), verts: Vec3[] = [curPt]; rt.legs.forEach((l, li) => verts.push(addV(verts[li], dirs[li], l.len_mm)));
    let od = rt.od_mm; const br = rt.bend_radius_mm ?? r3(od * 1.5), sbS = new Array(rt.legs.length).fill(0), sbE = new Array(rt.legs.length).fill(0);
    for (let li = 0; li < rt.legs.length - 1; li++) { const { turnRad, setback } = computeBendSetback(dirs[li], dirs[li + 1], br); if (turnRad > 0.02) { sbE[li] = setback; sbS[li + 1] = setback; } }
    const emitPipe = (a: Vec3, b: Vec3, curOd: number) => {
      const L = distV(a, b); if (L < 1e-3) return;
      const pid = nextId("PIPE"), a1 = addA(pid, "EP1", a), a2 = addA(pid, "EP2", b), p1 = addP(pid, a1, "PIPE_END_1", a, curOd, prevPort), p2 = addP(pid, a2, "PIPE_END_2", b, curOd, null);
      prevPort = p2; segments.push({ id: `${pid}_SEG`, componentId: pid, type: "PIPE_RUN", startAnchorId: a1, endAnchorId: a2, bore: curOd, length: r3(L), lengthUnit: unitUpper });
      components.push({ id: pid, type: "PIPE", normalizedType: "PIPE", pipelineRef: rt.line_no, name: `${rt.line_no} Pipe`, bore: curOd, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: curOd } }, anchorIds: [a1, a2], portIds: [p1, p2], confidence: conf }); bump("PIPE");
    };
    for (let li = 0; li < rt.legs.length; li++) {
      const ls = verts[li], ld = dirs[li], u0 = sbS[li], u1 = rt.legs[li].len_mm - sbE[li], items = (rt.inline_items ?? []).filter((x) => x.at_leg === li).sort((a, b) => a.offset_mm - b.offset_mm), body = items.filter((x) => x.kind !== "SUPPORT" && x.kind !== "OLET"), pts = items.filter((x) => x.kind === "SUPPORT" || x.kind === "OLET");
      let cur = u0;
      for (const it of body) {
        const fl = it.length_mm ?? DEF_LEN[it.kind] ?? 200, s0 = it.offset_mm, s1 = s0 + fl;
        if (s0 < cur - 1e-3 || s1 > u1 + 1e-3) return { ok: false, diagnostics: [{ severity: "error", code: "LEG_TOO_SHORT_FOR_INLINE_FITTINGS", message: `Leg ${li} overlap.` }] };
        if (s0 - cur > 1) emitPipe(addV(ls, ld, cur), addV(ls, ld, s0), od);
        const nk = it.kind.replace("_", "-"), fid = nextId(nk.slice(0, 4), it.id), pA = addV(ls, ld, s0), pB = addV(ls, ld, s1), outOd = (it.kind.startsWith("REDUCER") && it.new_od_mm) ? it.new_od_mm : od;
        const fa1 = addA(fid, "EP1", pA), fa2 = addA(fid, "EP2", pB), fp1 = addP(fid, fa1, `${nk}_END_1`, pA, od, prevPort), fp2 = addP(fid, fa2, `${nk}_END_2`, pB, outOd, null);
        prevPort = fp2; components.push({ id: fid, type: nk, normalizedType: nk, pipelineRef: rt.line_no, name: it.label || it.id || nk, bore: od, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: od, reducerSmallOdMm: outOd !== od ? outOd : undefined } }, anchorIds: [fa1, fa2], portIds: [fp1, fp2], confidence: conf }); bump(nk); od = outOd; cur = s1;
      }
      if (u1 - cur > 1) emitPipe(addV(ls, ld, cur), addV(ls, ld, u1), od);
      for (const pIt of pts) { const hp = addV(ls, ld, pIt.offset_mm), sid = nextId("SUP", pIt.id), sk = pIt.support_kind ?? "REST", sa = addA(sid, "SUPPORT_POINT", hp); supports.push({ id: sid, componentId: sid, type: sk, supportAnchorId: sa }); components.push({ id: sid, type: "SUPPORT", normalizedType: "SUPPORT", pipelineRef: rt.line_no, name: pIt.label || `${sid} ${sk}`, bore: od, anchorIds: [sa], supportId: sid, confidence: conf }); bump("SUPPORT"); }
      if (li < rt.legs.length - 1 && sbE[li] > 0.1) { const c = verts[li + 1], e1 = addV(c, ld, -sbE[li]), e2 = addV(c, dirs[li + 1], sbS[li + 1]), eid = nextId("ELB"), ea1 = addA(eid, "EP1", e1), ecp = addA(eid, "CP", c), ea2 = addA(eid, "EP2", e2), ep1 = addP(eid, ea1, "BEND_END_1", e1, od, prevPort), ep2 = addP(eid, ea2, "BEND_END_2", e2, od, null); prevPort = ep2; components.push({ id: eid, type: "ELBOW", normalizedType: "ELBOW", pipelineRef: rt.line_no, name: `${rt.line_no} Elbow`, bore: od, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: od, bendRadiusMm: br } }, anchorIds: [ea1, ecp, ea2], portIds: [ep1, ep2], confidence: conf }); bump("ELBOW"); }
    }
  }
  const graph: UxmlAdapterGraph = { schemaVersion: "uxml-topology-v1", profile: "UXML-TOPOLOGY-FULL", header: { projectId: "CutawayMotionStudio", modelId: intent.title, createdBy: "BlueprintCompiler v0.9", createdAt: new Date().toISOString() }, sources: [{ id: "SRC-AI", format: "AI_BLUEPRINT", name: intent.title, hash: intentSha, role: conf }], mappings: [], units: { coordinates: unitUpper, bore: intent.units.bore.toUpperCase(), length: unitUpper }, pipelines, components, anchors, ports, segments, supports, topologyHints: [], rayEvidence: [], lossContract: [], diagnostics: [], adapter: { name: "blueprint-compiler", version: "0.9.0", animationHints: intent.animation_hints } };
  const xml = toUxmlXml(graph); diags.push({ severity: "info", code: "BP_COMPILE_OK", message: `Compiled '${intent.title}' (${components.length} components).` });
  return { ok: true, graph, xml, diagnostics: diags, counts };
}
