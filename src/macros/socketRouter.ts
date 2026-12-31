import { CLIP_MASK_MEP, CLIP_MASK_STRUCTURE, type AnnotationSpec, type LengthUnit, type MaterialSpec, type NodeSpec, type Vec3 } from "../contracts/ir";
import type { ImportDiagnostic } from "../import/types";
import { unitScaleFactor } from "../import/unitScale";
import { addV, alignYAxisToVectorDeg, computeBendSetback, distV, midV, normV, subV } from "../import/uxml/orientation";
import type { UxmlAnchor, UxmlComponent, UxmlPipeline, UxmlPort, UxmlSegment, UxmlSupport } from "../import/uxml/types";
import type { ResolvedSocket } from "./geom/types";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];
const pt3 = (v: Vec3) => ({ x: r3(v[0]), y: r3(v[1]), z: r3(v[2]) });

export type RouteKind = "pipe" | "duct_rect" | "structural_member" | "wire" | "water_channel" | (string & {});
export interface SocketRouteInlineItem { id?: string; kind: "VALVE" | "FLANGE" | "REDUCER_CONCENTRIC" | "REDUCER_ECCENTRIC" | "TEE" | "SUPPORT"; at_leg: number; offset_mm: number; length_mm?: number; new_od_mm?: number; support_kind?: "ANCHOR" | "REST" | "GUIDE" | "LINESTOP" | "REST_GUIDE" | "SPRING"; label?: string; }
export interface SocketRouteSpec { line_no: string; route_kind?: RouteKind; spec?: string; from_socket: string; to_socket: string; od_mm: number; width_mm?: number; height_mm?: number; bend_radius_mm?: number; stub_mm?: number; flow_param?: string; flow_color?: string; flow_speed?: number; inline_items?: SocketRouteInlineItem[]; }
export type SocketRouteCompileResult = { ok: true; materials: MaterialSpec[]; nodes: NodeSpec[]; annotations: AnnotationSpec[]; uxmlPipelines: UxmlPipeline[]; uxmlComponents: UxmlComponent[]; uxmlAnchors: UxmlAnchor[]; uxmlPorts: UxmlPort[]; uxmlSegments: UxmlSegment[]; uxmlSupports: UxmlSupport[]; counts: Record<string, number>; diagnostics: ImportDiagnostic[] } | { ok: false; diagnostics: ImportDiagnostic[] };
export interface RouteStrategyContext { route: SocketRouteSpec; routeIndex: number; fromSock: ResolvedSocket; toSock: ResolvedSocket; sourceUnit: LengthUnit; scale: number; materials: MaterialSpec[]; nodes: NodeSpec[]; annotations: AnnotationSpec[]; uxmlPipelines: UxmlPipeline[]; uxmlComponents: UxmlComponent[]; uxmlAnchors: UxmlAnchor[]; uxmlPorts: UxmlPort[]; uxmlSegments: UxmlSegment[]; uxmlSupports: UxmlSupport[]; bump: (k: string) => void; diagnostics: ImportDiagnostic[]; }
export type RouteStrategyFn = (ctx: RouteStrategyContext) => boolean;

const DEF_LEN: Record<string, number> = { VALVE: 420, FLANGE: 90, REDUCER_CONCENTRIC: 260, REDUCER_ECCENTRIC: 260, TEE: 320 };
const routeStrategies = new Map<string, RouteStrategyFn>();
export function registerRouteStrategy(kind: RouteKind, fn: RouteStrategyFn): void { routeStrategies.set(kind, fn); }
// Pack routes overlay the permanent strategies and disappear on disable or replacement.
const packRoutes = new Map<string, RouteStrategyFn>();
export function syncPackRoutes(packs:Iterable<{routeStrategies?:Record<string,RouteStrategyFn>}>) {
  packRoutes.clear();
  for (const pack of packs) for (const [kind, strategy] of Object.entries(pack.routeStrategies ?? {}))
    packRoutes.set(kind,strategy);
}
export function listRouteStrategies(): string[] { return [...new Set([...routeStrategies.keys(),...packRoutes.keys()])]; }

export function buildOrthogonalSocketWaypointsMm(start: Vec3, startDir: Vec3, end: Vec3, endDir: Vec3, stubMm: number): Vec3[] {
  const sDir = normV(startDir), eDir = normV(endDir);
  const sStub = addV(start, sDir, stubMm), eStub = addV(end, eDir, stubMm);
  const raw: Vec3[] = [start, sStub]; let cur: Vec3 = [...sStub];
  const absD = [Math.abs(sDir[0]), Math.abs(sDir[1]), Math.abs(sDir[2])];
  const domAxis: 0 | 1 | 2 = absD[1] >= absD[0] && absD[1] >= absD[2] ? 1 : absD[0] >= absD[2] ? 0 : 2;
  const orthoAxes = ([0, 1, 2] as (0 | 1 | 2)[]).filter((ax) => ax !== domAxis);
  const deltaAlongStart = (eStub[0] - sStub[0]) * sDir[0] + (eStub[1] - sStub[1]) * sDir[1] + (eStub[2] - sStub[2]) * sDir[2];
  const axes: (0 | 1 | 2)[] = deltaAlongStart > 1.0 ? [domAxis, ...orthoAxes] : [...orthoAxes, domAxis];
  for (const ax of axes) if (Math.abs(eStub[ax] - cur[ax]) > 1.0) { const next: Vec3 = [...cur]; next[ax] = eStub[ax]; raw.push(next); cur = next; }
  raw.push(eStub, end);
  const clean: Vec3[] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = clean[clean.length - 1]; if (distV(prev, raw[i]) < 1.0) continue;
    if (clean.length >= 2) { const d1 = normV(subV(prev, clean[clean.length - 2])), d2 = normV(subV(raw[i], prev)); if (d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2] > 0.999) { clean[clean.length - 1] = raw[i]; continue; } }
    clean.push(raw[i]);
  }
  return clean;
}

registerRouteStrategy("pipe", (ctx) => {
  const { route: rt, routeIndex: ri, fromSock, toSock, sourceUnit, scale, materials, nodes, annotations, uxmlPipelines, uxmlComponents, uxmlAnchors, uxmlPorts, uxmlSegments, uxmlSupports, bump, diagnostics } = ctx;
  if (!materials.some((m) => m.id === "m_route_valve")) {
    materials.push({ id: "m_route_valve", preset: "steel", color: "#f59e0b", metalness: 0.68, roughness: 0.28, opacity: 1 }, { id: "m_route_fitting", preset: "steel", color: "#475569", metalness: 0.72, roughness: 0.32, opacity: 1 }, { id: "m_route_support", preset: "steel", color: "#10b981", metalness: 0.56, roughness: 0.38, opacity: 1 });
  }
  const odMm = rt.od_mm, bendR = rt.bend_radius_mm ?? r3(odMm * 1.5), stubMm = rt.stub_mm ?? Math.max(bendR * 1.35, 350);
  const wpsMm = buildOrthogonalSocketWaypointsMm(fromSock.posMm, fromSock.dirWorld, toSock.posMm, toSock.dirWorld, stubMm);
  if (wpsMm.length < 2) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Route '${rt.line_no}' sockets coincident.` }); return false; }
  const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_"), pipeMatId = `m_pipe_${slug}`, grpId = `route_${slug}`;
  materials.push({ id: pipeMatId, preset: "steel", color: "#1e3a5f", metalness: 0.48, roughness: 0.3, opacity: 0.96, flow_stripe: true, flow_speed: rt.flow_speed ?? 1.5, flow_color: rt.flow_color ?? "#38bdf8" });
  nodes.push({ id: grpId, parent_id: null, name: `Pipe Route: ${rt.line_no}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP });
  uxmlPipelines.push({ id: `LINE_${ri + 1}`, pipelineRef: rt.line_no, lineNo: rt.line_no, spec: rt.spec ?? "CONCEPT" });
  const legCount = wpsMm.length - 1, legDirs: Vec3[] = [], legLens: number[] = [];
  for (let li = 0; li < legCount; li++) { legDirs.push(normV(subV(wpsMm[li + 1], wpsMm[li]))); legLens.push(distV(wpsMm[li], wpsMm[li + 1])); }
  const sbS = new Array<number>(legCount).fill(0), sbE = new Array<number>(legCount).fill(0);
  for (let li = 0; li < legCount - 1; li++) { const { turnRad, setback } = computeBendSetback(legDirs[li], legDirs[li + 1], bendR); if (turnRad > 0.02) { const e = Math.min(setback, Math.min(legLens[li], legLens[li + 1]) * 0.45); sbE[li] = e; sbS[li + 1] = e; } }
  nodes.push({ id: `${grpId}_spline`, parent_id: grpId, name: `${rt.line_no} Flow Header`, kind: "tube", material_id: pipeMatId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, explode_vector: [0, 0.5, 0.5], geom: { radius: r3(odMm * 0.5 * scale), corner_mode: "fillet_elbow", bend_radius: r3(bendR * scale), tubular_segments: Math.min(128, Math.max(32, legCount * 20)), closed: false, points: wpsMm.map((p) => r3v([p[0] * scale, p[1] * scale, p[2] * scale])) }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined });
  bump("SOCKET_ROUTE");
  let prevPort: string | null = fromSock.uxmlPortId ?? null, curOd = odMm;
  const addAnc = (cid: string, role: string, p: Vec3) => { const id = `${cid}_${role}`; uxmlAnchors.push({ id, componentId: cid, role, point: pt3(p), confidence: "AI_BLUEPRINT_ILLUSTRATIVE" }); return id; };
  const addPrt = (cid: string, aid: string, role: string, p: Vec3, bore: number, conn: string | null) => {
    const id = `${cid}_PORT_${role}`; uxmlPorts.push({ id, componentId: cid, anchorId: aid, role, point: pt3(p), bore, connectedPortId: conn });
    if (conn) { const o = uxmlPorts.find((x) => x.id === conn); if (o && !o.connectedPortId) o.connectedPortId = id; }
    return id;
  };
  for (let li = 0; li < legCount; li++) {
    const lS = wpsMm[li], lD = legDirs[li], u0 = sbS[li], u1 = legLens[li] - sbE[li];
    const legItems = (rt.inline_items ?? []).filter((x) => x.at_leg === li).sort((a, b) => a.offset_mm - b.offset_mm);
    const body = legItems.filter((x) => x.kind !== "SUPPORT"), sups = legItems.filter((x) => x.kind === "SUPPORT");
    let cur = u0;
    const emitPipe = (a: number, b: number, tag: string) => {
      if (b - a < 1) return;
      const pA = addV(lS, lD, a), pB = addV(lS, lD, b), cid = `PIPE_${slug}_L${li}_${tag}`;
      const a1 = addAnc(cid, "EP1", pA), a2 = addAnc(cid, "EP2", pB), pr1 = addPrt(cid, a1, "PIPE_END_1", pA, curOd, prevPort), pr2 = addPrt(cid, a2, "PIPE_END_2", pB, curOd, null);
      prevPort = pr2;
      uxmlSegments.push({ id: `${cid}_SEG`, componentId: cid, type: "PIPE_RUN", startAnchorId: a1, endAnchorId: a2, bore: curOd, length: r3(b - a), lengthUnit: sourceUnit.toUpperCase() });
      uxmlComponents.push({ id: cid, type: "PIPE", normalizedType: "PIPE", pipelineRef: rt.line_no, name: `${rt.line_no} Leg ${li}`, bore: curOd, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: curOd } }, anchorIds: [a1, a2], portIds: [pr1, pr2], confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
      bump("PIPE");
    };
    for (let ii = 0; ii < body.length; ii++) {
      const it = body[ii], fl = it.length_mm ?? DEF_LEN[it.kind] ?? 200, s0 = it.offset_mm, s1 = s0 + fl;
      if (s0 < cur - 1e-3 || s1 > u1 + 1e-3) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_OVERLAP", message: `Route '${rt.line_no}' leg ${li}: overlap.` }); return false; }
      emitPipe(cur, s0, `S${ii}`);
      const pA = addV(lS, lD, s0), pB = addV(lS, lD, s1), pM = midV(pA, pB), cid = it.id || `${it.kind}_${slug}_L${li}_${ii}`, nk = it.kind.replace("_", "-"), outOd = (it.kind.startsWith("REDUCER") && it.new_od_mm) ? it.new_od_mm : curOd;
      const a1 = addAnc(cid, "EP1", pA), a2 = addAnc(cid, "EP2", pB), pr1 = addPrt(cid, a1, `${nk}_END_1`, pA, curOd, prevPort), pr2 = addPrt(cid, a2, `${nk}_END_2`, pB, outOd, null);
      prevPort = pr2;
      uxmlComponents.push({ id: cid, type: nk, normalizedType: nk, pipelineRef: rt.line_no, name: it.label || cid, bore: curOd, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: curOd, reducerSmallOdMm: outOd !== curOd ? outOd : undefined } }, anchorIds: [a1, a2], portIds: [pr1, pr2], confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
      const midS: Vec3 = r3v([pM[0] * scale, pM[1] * scale, pM[2] * scale]), rp = Math.max(0.04, curOd * 0.5 * scale), lenS = Math.max(0.08, fl * scale), nid = `${grpId}_${cid}`.replace(/[^a-zA-Z0-9_]/g, "_");
      if (it.kind === "VALVE") {
        nodes.push({ id: nid, parent_id: grpId, name: it.label || cid, kind: "group", position: midS, rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, explode_vector: [0, 0.8, 0.5] });
        nodes.push({ id: `${nid}_body`, parent_id: nid, name: `${cid} Body`, kind: "capsule", material_id: "m_route_valve", position: [0, 0, 0], rotation_deg: alignYAxisToVectorDeg(lD), scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_MEP, geom: { radius: r3(rp * 1.45), length: r3(lenS * 0.55) } });
        nodes.push({ id: `${nid}_wheel`, parent_id: nid, name: `${cid} Wheel`, kind: "torus", material_id: "m_route_valve", position: [0, r3(rp * 3.1), 0], rotation_deg: [90, 0, 0], scale: [1, 1, 1], visible: true, geom: { radius: r3(rp * 1.15), tube: r3(Math.max(0.02, rp * 0.16)) } });
        annotations.push({ id: `ann_${nid}`, kind: "label", text: it.label || cid, anchor: r3v([midS[0], midS[1] + rp * 3.3, midS[2]]), offset_px: [0, -24] });
      } else {
        nodes.push({ id: nid, parent_id: grpId, name: it.label || cid, kind: "cylinder", material_id: "m_route_fitting", position: midS, rotation_deg: alignYAxisToVectorDeg(lD), scale: [1, 1, 1], visible: true, geom: it.kind.startsWith("REDUCER") ? { radius_bottom: r3(rp * 1.08), radius_top: r3(outOd * 0.5 * scale * 1.08), height: r3(lenS) } : { radius: r3(rp * 1.5), height: r3(lenS) } });
      }
      bump(nk); curOd = outOd; cur = s1;
    }
    emitPipe(cur, u1, "TAIL");
    for (let si = 0; si < sups.length; si++) {
      const sup = sups[si]; if (sup.offset_mm > legLens[li] + 1e-3) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_OVERLAP", message: `Support offset out of range.` }); return false; }
      const pSup = addV(lS, lD, sup.offset_mm), sid = sup.id || `SUP_${slug}_L${li}_${si}`, sk = sup.support_kind ?? "REST_GUIDE", sa = addAnc(sid, "SUPPORT_POINT", pSup);
      uxmlSupports.push({ id: sid, componentId: sid, type: sk, supportAnchorId: sa });
      uxmlComponents.push({ id: sid, type: "SUPPORT", normalizedType: "SUPPORT", pipelineRef: rt.line_no, name: sup.label || `${sid} ${sk}`, bore: curOd, anchorIds: [sa], supportId: sid, confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
      const supS: Vec3 = r3v([pSup[0] * scale, pSup[1] * scale, pSup[2] * scale]), rp = Math.max(0.05, curOd * 0.5 * scale), nid = `${grpId}_${sid}`.replace(/[^a-zA-Z0-9_]/g, "_");
      nodes.push({ id: nid, parent_id: grpId, name: sup.label || `${sid} ${sk}`, kind: sk === "SPRING" ? "coil" : "box", material_id: "m_route_support", position: r3v([supS[0], supS[1] + (sk === "SPRING" ? rp * 2.1 : -rp * 1.4), supS[2]]), rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, explode_vector: [0, -0.7, 0], geom: sk === "SPRING" ? { radius: r3(rp * 0.65), height: r3(rp * 2.5), turns: 5 } : { width: r3(rp * 2.0), height: r3(rp * 1.1), depth: r3(rp * 2.2) } });
      annotations.push({ id: `ann_${nid}`, kind: "label", text: sup.label || `${sid} ${sk}`, anchor: supS, offset_px: [0, 26] });
      bump("SUPPORT");
    }
    if (li < legCount - 1 && sbE[li] > 0.1) {
      const c = wpsMm[li + 1], e1 = addV(c, lD, -sbE[li]), e2 = addV(c, legDirs[li + 1], sbS[li + 1]), eid = `ELB_${slug}_${li}`;
      const ea1 = addAnc(eid, "EP1", e1), ecp = addAnc(eid, "CP", c), ea2 = addAnc(eid, "EP2", e2), ep1 = addPrt(eid, ea1, "BEND_END_1", e1, curOd, prevPort), ep2 = addPrt(eid, ea2, "BEND_END_2", e2, curOd, null);
      prevPort = ep2;
      uxmlComponents.push({ id: eid, type: "ELBOW", normalizedType: "ELBOW", pipelineRef: rt.line_no, name: `${rt.line_no} Elbow ${li + 1}`, bore: curOd, derived: { isConceptualBlueprint: true, engineeringGeometry: { odMm: curOd, bendRadiusMm: bendR } }, anchorIds: [ea1, ecp, ea2], portIds: [ep1, ep2], confidence: "AI_BLUEPRINT_ILLUSTRATIVE" });
      bump("ELBOW");
    }
  }
  if (prevPort && toSock.uxmlPortId) { const lp = uxmlPorts.find((p) => p.id === prevPort); if (lp) lp.connectedPortId = toSock.uxmlPortId; }
  diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed '${rt.line_no}' (${rt.from_socket} → ${rt.to_socket}).` });
  return true;
});

registerRouteStrategy("duct_rect", (ctx) => {
  const { route: rt, fromSock, toSock, scale, materials, nodes, bump, diagnostics } = ctx;
  const wMm = rt.width_mm ?? rt.od_mm, hMm = rt.height_mm ?? r3(wMm * 0.6), stubMm = rt.stub_mm ?? Math.max(wMm * 1.2, 300);
  const wps = buildOrthogonalSocketWaypointsMm(fromSock.posMm, fromSock.dirWorld, toSock.posMm, toSock.dirWorld, stubMm);
  if (wps.length < 2) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Duct '${rt.line_no}' coincident.` }); return false; }
  const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_"), matId = `m_duct_${slug}`, grpId = `duct_${slug}`;
  materials.push({ id: matId, preset: "matte", color: "#94a3b8", metalness: 0.35, roughness: 0.45, opacity: 1, edge_outline: true });
  nodes.push({ id: grpId, parent_id: null, name: `Duct Run: ${rt.line_no}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, tags: ["layer:mep"] });
  for (let i = 0; i < wps.length - 1; i++) {
    const a = wps[i], b = wps[i + 1], lenMm = distV(a, b); if (lenMm < 1) continue;
    const mid = midV(a, b), dir = normV(subV(b, a));
    nodes.push({ id: `${grpId}_seg_${i}`, parent_id: grpId, name: `${rt.line_no} Duct Leg ${i}`, kind: "box", material_id: matId, position: r3v([mid[0] * scale, mid[1] * scale, mid[2] * scale]), rotation_deg: alignYAxisToVectorDeg(dir), scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_MEP, tags: ["layer:mep"], geom: { width: r3(wMm * scale), height: r3(lenMm * scale), depth: r3(hMm * scale) } });
    bump("DUCT_LEG");
  }
  diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed rectangular duct '${rt.line_no}'.` });
  return true;
});

registerRouteStrategy("structural_member", (ctx) => {
  const { route: rt, fromSock, toSock, scale, materials, nodes, bump, diagnostics } = ctx;
  const lenMm = distV(fromSock.posMm, toSock.posMm);
  if (lenMm < 1) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Member '${rt.line_no}' coincident.` }); return false; }
  const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_"), wMm = rt.width_mm ?? rt.od_mm, hMm = rt.height_mm ?? rt.od_mm;
  const mid = midV(fromSock.posMm, toSock.posMm), dir = normV(subV(toSock.posMm, fromSock.posMm)), matId = `m_member_${slug}`;
  materials.push({ id: matId, preset: "steel", color: "#64748b", metalness: 0.55, roughness: 0.42, opacity: 1, edge_outline: true });
  nodes.push({ id: `member_${slug}`, parent_id: null, name: `Member: ${rt.line_no}`, kind: "box", material_id: matId, position: r3v([mid[0] * scale, mid[1] * scale, mid[2] * scale]), rotation_deg: alignYAxisToVectorDeg(dir), scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_STRUCTURE, tags: ["layer:structure"], geom: { width: r3(wMm * scale), height: r3(lenMm * scale), depth: r3(hMm * scale) } });
  bump("STRUCTURAL_MEMBER");
  diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Span structural member '${rt.line_no}'.` });
  return true;
});

registerRouteStrategy("wire", (ctx) => {
  const { route: rt, fromSock, toSock, scale, materials, nodes, bump, diagnostics } = ctx;
  const wps = buildOrthogonalSocketWaypointsMm(fromSock.posMm, fromSock.dirWorld, toSock.posMm, toSock.dirWorld, rt.stub_mm ?? 320);
  if (wps.length < 2) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Wire '${rt.line_no}' coincident.` }); return false; }
  const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_"), matId = `m_wire_${slug}`;
  materials.push({ id: matId, preset: "steel", color: "#92400e", metalness: 0.6, roughness: 0.3, opacity: 1, flow_stripe: true, flow_speed: rt.flow_speed ?? 2.4, flow_color: rt.flow_color ?? "#facc15" });
  nodes.push({ id: `wire_${slug}`, parent_id: null, name: `Power Cable: ${rt.line_no}`, kind: "tube", material_id: matId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: ["layer:power"], geom: { radius: r3(Math.max(35, rt.od_mm * 0.35) * scale), corner_mode: "catmull_rom", bend_radius: r3(240 * scale), tubular_segments: 48, closed: false, points: wps.map((p) => r3v([p[0] * scale, p[1] * scale, p[2] * scale])) }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined });
  bump("WIRE");
  diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed electric wire '${rt.line_no}'.` });
  return true;
});

registerRouteStrategy("water_channel", (ctx) => {
  const { route: rt, fromSock, toSock, scale, materials, nodes, bump, diagnostics } = ctx;
  const wps = buildOrthogonalSocketWaypointsMm(fromSock.posMm, fromSock.dirWorld, toSock.posMm, toSock.dirWorld, rt.stub_mm ?? 350);
  if (wps.length < 2) { diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Water channel '${rt.line_no}' coincident.` }); return false; }
  const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_"), matId = `m_water_ch_${slug}`;
  materials.push({ id: matId, preset: "fluid", color: "#0369a1", metalness: 0.1, roughness: 0.2, opacity: 0.9, flow_stripe: true, flow_speed: rt.flow_speed ?? 1.8, flow_color: rt.flow_color ?? "#38bdf8" });
  nodes.push({ id: `channel_${slug}`, parent_id: null, name: `Water Channel: ${rt.line_no}`, kind: "tube", material_id: matId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: ["layer:water"], geom: { radius: r3(Math.max(80, rt.od_mm * 0.5) * scale), corner_mode: "fillet_elbow", bend_radius: r3(320 * scale), tubular_segments: 48, closed: false, points: wps.map((p) => r3v([p[0] * scale, p[1] * scale, p[2] * scale])) }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined });
  bump("WATER_CHANNEL");
  diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed water channel '${rt.line_no}'.` });
  return true;
});

export function compileSocketRoutes(routes: SocketRouteSpec[], sockets: Record<string, ResolvedSocket>, sourceUnit: LengthUnit, targetSceneUnit: "m" | "mm" | "ft"): SocketRouteCompileResult {
  const diags: ImportDiagnostic[] = [], scale = unitScaleFactor(sourceUnit, targetSceneUnit);
  const materials: MaterialSpec[] = [], nodes: NodeSpec[] = [], annotations: AnnotationSpec[] = [], uxmlPipelines: UxmlPipeline[] = [], uxmlComponents: UxmlComponent[] = [], uxmlAnchors: UxmlAnchor[] = [], uxmlPorts: UxmlPort[] = [], uxmlSegments: UxmlSegment[] = [], uxmlSupports: UxmlSupport[] = [], counts: Record<string, number> = {};
  const bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  if (!routes.length) return { ok: true, materials, nodes, annotations, uxmlPipelines, uxmlComponents, uxmlAnchors, uxmlPorts, uxmlSegments, uxmlSupports, counts, diagnostics: diags };
  for (let ri = 0; ri < routes.length; ri++) {
    const rt = routes[ri], fromSock = sockets[rt.from_socket], toSock = sockets[rt.to_socket];
    if (!fromSock) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_ROUTE_SOCKET", message: `Route '${rt.line_no}' from_socket '${rt.from_socket}' not found.` }] };
    if (!toSock) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_ROUTE_SOCKET", message: `Route '${rt.line_no}' to_socket '${rt.to_socket}' not found.` }] };
    const kind = rt.route_kind ?? "pipe", strategy = packRoutes.get(kind) ?? routeStrategies.get(kind);
    if (!strategy) return { ok: false, diagnostics: [{ severity: "error", code: "UNKNOWN_ROUTE_KIND", message: `No route strategy registered for '${kind}'.` }] };
    if (!strategy({ route: rt, routeIndex: ri, fromSock, toSock, sourceUnit, scale, materials, nodes, annotations, uxmlPipelines, uxmlComponents, uxmlAnchors, uxmlPorts, uxmlSegments, uxmlSupports, bump, diagnostics: diags })) return { ok: false, diagnostics: diags };
  }
  return { ok: true, materials, nodes, annotations, uxmlPipelines, uxmlComponents, uxmlAnchors, uxmlPorts, uxmlSegments, uxmlSupports, counts, diagnostics: diags };
}
