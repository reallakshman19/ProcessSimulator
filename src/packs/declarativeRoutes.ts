import { CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, type Vec3 } from "../contracts/ir";
import { addV, alignYAxisToVectorDeg, distV, midV, normV, subV } from "../import/uxml/orientation";
import { buildOrthogonalSocketWaypointsMm, type RouteStrategyFn } from "../macros/socketRouter";
import type { DeclarativeDefaultLinkSpec, DeclarativeRouteProfileSpec, SocketCompatRuleSpec } from "./universalPackTypes";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];

const routeProfileMetaMap = new Map<string, DeclarativeRouteProfileSpec>();
const compatRulesByPack = new Map<string, SocketCompatRuleSpec[]>();

const activeProfiles = new Map<string, DeclarativeRouteProfileSpec>();
export function syncPackProfiles(packs:Iterable<{routeProfiles?:DeclarativeRouteProfileSpec[]}>) {
  activeProfiles.clear();
  for (const pack of packs) for (const profile of pack.routeProfiles ?? [])
    activeProfiles.set(profile.kind,profile);
}

export function registerDeclarativeRouteMeta(profile: DeclarativeRouteProfileSpec): void {
  routeProfileMetaMap.set(profile.kind, profile);
}

export function getDeclarativeRouteMeta(kind: string): DeclarativeRouteProfileSpec | undefined {
  return activeProfiles.get(kind) ?? routeProfileMetaMap.get(kind);
}

export function getDefaultLinkForRouteKind(kind: string): DeclarativeDefaultLinkSpec | undefined {
  return getDeclarativeRouteMeta(kind)?.default_link;
}

export function registerPackSocketCompatRules(packId: string, rules: SocketCompatRuleSpec[]): void {
  if (!rules.length) compatRulesByPack.delete(packId);
  else compatRulesByPack.set(packId, [...rules]);
}

export function unregisterPackSocketCompatRules(packId: string): void {
  compatRulesByPack.delete(packId);
}

export function listSocketCompatRules(): SocketCompatRuleSpec[] {
  const out: SocketCompatRuleSpec[] = [];
  for (const list of compatRulesByPack.values()) out.push(...list);
  return out;
}

// Built-in cross-domain compatibility defaults (always available, supplemented by installed Universal Packs)
const BUILTIN_COMPAT_RULES: SocketCompatRuleSpec[] = [
  { id: "std_pipe", from_roles: ["OUTLET", "INLET", "NOZZLE", "DISCHARGE", "SUCTION"], to_roles: ["INLET", "OUTLET", "NOZZLE", "SUCTION"], default_route_kind: "pipe", bidirectional: true, label: "Process Pipe" },
  { id: "std_duct", from_roles: ["DUCT"], to_roles: ["DUCT"], default_route_kind: "duct_rect", bidirectional: true, label: "HVAC Duct" },
  { id: "std_power", from_roles: ["POWER_OUT", "POWER_IN"], to_roles: ["POWER_IN", "POWER_OUT"], default_route_kind: "wire", bidirectional: true, label: "Electric Wire" },
  { id: "std_water", from_roles: ["WATER_OUT", "WATER_IN"], to_roles: ["WATER_IN", "WATER_OUT"], default_route_kind: "water_channel", bidirectional: true, label: "Water Channel" },
  { id: "std_hyd", from_roles: ["HYD_PORT"], to_roles: ["HYD_PORT"], default_route_kind: "hydraulic_hose", bidirectional: true, label: "Hydraulic Hose" },
  { id: "std_belt", from_roles: ["BELT_PORT"], to_roles: ["BELT_PORT"], default_route_kind: "belt_drive", bidirectional: true, label: "Belt Drive" },
  { id: "std_struct", from_roles: ["STRUCTURAL", "FRAME_MATE"], to_roles: ["STRUCTURAL", "FRAME_MATE"], default_route_kind: "structural_member", bidirectional: true, label: "Structural Member" },
  { id: "std_sig", from_roles: ["CONTROL_SIGNAL", "SENSOR_OUT"], to_roles: ["CONTROL_SIGNAL", "SIGNAL_IN"], default_route_kind: "instrument_signal", bidirectional: true, label: "Control Signal" },
];

export function matchSocketCompatRule(
  fromRole: string,
  toRole: string,
  extraRules?: SocketCompatRuleSpec[],
): SocketCompatRuleSpec | null {
  const f = fromRole.toUpperCase(), t = toRole.toUpperCase();
  const all = [...(extraRules ?? []), ...listSocketCompatRules(), ...BUILTIN_COMPAT_RULES];
  for (const rule of all) {
    const fSet = new Set(rule.from_roles.map((r) => r.toUpperCase()));
    const tSet = new Set(rule.to_roles.map((r) => r.toUpperCase()));
    const forward = (fSet.has("*") || fSet.has(f)) && (tSet.has("*") || tSet.has(t));
    const reverse = Boolean(rule.bidirectional) && (fSet.has("*") || fSet.has(t)) && (tSet.has("*") || tSet.has(f));
    if (forward || reverse) return rule;
  }
  return null;
}

export function resolveSmartRouteKind(fromRole: string, toRole: string, fallback = "pipe"): string {
  return matchSocketCompatRule(fromRole, toRole)?.default_route_kind ?? fallback;
}

/**
 * Compiles a 100% declarative `DeclarativeRouteProfileSpec` into a live `RouteStrategyFn`.
 */
export function compileDeclarativeRouteStrategy(profile: DeclarativeRouteProfileSpec, register = true): RouteStrategyFn {
  if (register) registerDeclarativeRouteMeta(profile);
  return (ctx) => {
    const { route: rt, fromSock, toSock, scale, materials, nodes, bump, diagnostics } = ctx;
    const distMm = distV(fromSock.posMm, toSock.posMm);
    if (distMm < 10) {
      diagnostics.push({ severity: "error", code: "SOCKET_ROUTE_DEGENERATE", message: `Route '${rt.line_no}' (${profile.kind}) sockets coincident.` });
      return false;
    }

    const slug = rt.line_no.replace(/[^a-zA-Z0-9_]/g, "_");
    const kindSlug = profile.kind.replace(/[^a-zA-Z0-9_]/g, "_");
    const baseMatId = `m_${kindSlug}_${slug}`;
    const preset = profile.material_preset ?? "anodized";
    const clipMask = profile.clip_mask ?? CLIP_MASK_MEP;
    const tags = [...(profile.tags ?? []), `route:${profile.kind}`];
    const rScale = profile.radius_scale ?? 0.45;
    const radScene = r3(Math.max(24, rt.od_mm * rScale) * scale);
    const flowOn = profile.flow_stripe ?? true;
    const flowSpeed = rt.flow_speed ?? profile.flow_speed ?? 1.7;
    const flowColor = rt.flow_color ?? profile.flow_color ?? "#38bdf8";

    materials.push({
      id: baseMatId,
      preset,
      color: profile.color,
      emissive: preset === "emissive" ? profile.color : undefined,
      metalness: preset === "matte" ? 0.12 : preset === "fluid" ? 0.08 : 0.55,
      roughness: preset === "matte" ? 0.78 : preset === "fluid" ? 0.2 : 0.32,
      opacity: preset === "glass" ? 0.55 : preset === "fluid" ? 0.9 : 0.98,
      flow_stripe: flowOn,
      flow_speed: flowSpeed,
      flow_color: flowColor,
      edge_outline: profile.section_kind === "rect_box",
    });

    const buildWaypointsMm = (): Vec3[] => {
      if (profile.path_mode === "straight") return [fromSock.posMm, toSock.posMm];
      if (profile.path_mode === "catmull_sag") {
        const stub = rt.stub_mm ?? Math.min(480, Math.max(160, distMm * 0.22));
        const p0 = fromSock.posMm, p1 = addV(p0, normV(fromSock.dirWorld), stub);
        const p4 = toSock.posMm, p3 = addV(p4, normV(toSock.dirWorld), stub);
        const sagMm = distMm * (profile.sag_ratio ?? 0.16);
        const p2: Vec3 = [(p1[0] + p3[0]) * 0.5, (p1[1] + p3[1]) * 0.5 - sagMm, (p1[2] + p3[2]) * 0.5];
        return [p0, p1, p2, p3, p4];
      }
      const bendR = rt.bend_radius_mm ?? r3(rt.od_mm * 1.4);
      const stub = rt.stub_mm ?? Math.max(bendR * 1.3, 300);
      return buildOrthogonalSocketWaypointsMm(fromSock.posMm, fromSock.dirWorld, toSock.posMm, toSock.dirWorld, stub);
    };

    const wpsMm = buildWaypointsMm();
    const toSc = (p: Vec3): Vec3 => r3v([p[0] * scale, p[1] * scale, p[2] * scale]);
    const ptsScene = wpsMm.map(toSc);
    const cornerMode = profile.path_mode === "catmull_sag" || profile.path_mode === "straight" ? "catmull_rom" : "fillet_elbow";
    const bendScene = r3(Math.max(0.08, (rt.bend_radius_mm ?? rt.od_mm * 1.3) * scale));
    const segs = Math.min(128, Math.max(28, (wpsMm.length - 1) * 18));

    if (profile.path_mode === "twin_parallel") {
      const grpId = `${kindSlug}_${slug}`;
      const secMatId = `m_${kindSlug}_sec_${slug}`;
      materials.push({
        id: secMatId,
        preset,
        color: profile.secondary_color ?? "#1e293b",
        metalness: preset === "matte" ? 0.12 : 0.55,
        roughness: preset === "matte" ? 0.78 : 0.32,
        opacity: 0.98,
        flow_stripe: flowOn,
        flow_speed: -flowSpeed,
        flow_color: flowColor,
      });
      const dir = normV(subV(toSock.posMm, fromSock.posMm));
      const perp: Vec3 = Math.abs(dir[0]) > 0.05 || Math.abs(dir[1]) > 0.05 ? normV([-dir[1], dir[0], 0]) : [0, 1, 0];
      const offMm = Math.max(60, rt.od_mm * (profile.separation_ratio ?? 0.5));
      const ptsA = wpsMm.map((p) => toSc(addV(p, perp, offMm)));
      const ptsB = wpsMm.map((p) => toSc(addV(p, perp, -offMm)));
      nodes.push(
        { id: grpId, parent_id: null, name: `${profile.label}: ${rt.line_no}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags },
        { id: `${grpId}_a`, parent_id: grpId, name: `${rt.line_no} Line A`, kind: "tube", material_id: baseMatId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags, geom: { radius: radScene, corner_mode: cornerMode, bend_radius: bendScene, tubular_segments: segs, closed: false, points: ptsA }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined },
        { id: `${grpId}_b`, parent_id: grpId, name: `${rt.line_no} Line B`, kind: "tube", material_id: secMatId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags, geom: { radius: radScene, corner_mode: cornerMode, bend_radius: bendScene, tubular_segments: segs, closed: false, points: ptsB }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined },
      );
      bump(profile.kind.toUpperCase());
      diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed declarative '${profile.kind}' (${rt.line_no}).` });
      return true;
    }

    if (profile.section_kind === "rect_box") {
      const grpId = `${kindSlug}_${slug}`;
      const wMm = rt.width_mm ?? rt.od_mm, hMm = rt.height_mm ?? r3(wMm * 0.6);
      nodes.push({ id: grpId, parent_id: null, name: `${profile.label}: ${rt.line_no}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags });
      for (let i = 0; i < wpsMm.length - 1; i++) {
        const a = wpsMm[i], b = wpsMm[i + 1], lenMm = distV(a, b);
        if (lenMm < 1) continue;
        const mid = midV(a, b), dir = normV(subV(b, a));
        nodes.push({ id: `${grpId}_seg_${i}`, parent_id: grpId, name: `${rt.line_no} Leg ${i}`, kind: "box", material_id: baseMatId, position: toSc(mid), rotation_deg: alignYAxisToVectorDeg(dir), scale: [1, 1, 1], visible: true, clippable: true, clip_mask: clipMask, tags, geom: { width: r3(wMm * scale), height: r3(lenMm * scale), depth: r3(hMm * scale) } });
      }
      bump(profile.kind.toUpperCase());
      diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed declarative rect '${profile.kind}' (${rt.line_no}).` });
      return true;
    }

    if (profile.section_kind === "jacketed_tube") {
      const grpId = `${kindSlug}_${slug}`, jackMatId = `m_${kindSlug}_jacket_${slug}`;
      materials.push({ id: jackMatId, preset: "anodized", color: profile.jacket_color ?? "#cbd5e1", metalness: 0.6, roughness: 0.36, opacity: profile.jacket_opacity ?? 0.45 });
      nodes.push(
        { id: grpId, parent_id: null, name: `${profile.label}: ${rt.line_no}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags },
        { id: `${grpId}_core`, parent_id: grpId, name: `${rt.line_no} Core`, kind: "tube", material_id: baseMatId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags, geom: { radius: radScene, corner_mode: cornerMode, bend_radius: bendScene, tubular_segments: segs, closed: false, points: ptsScene }, bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined },
        { id: `${grpId}_jacket`, parent_id: grpId, name: `${rt.line_no} Outer Jacket`, kind: "tube", material_id: jackMatId, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, explode_vector: [0, 0.5, 0.4], tags, geom: { radius: r3(radScene * 1.52), corner_mode: cornerMode, bend_radius: bendScene, tubular_segments: segs, closed: false, points: ptsScene } },
      );
      bump(profile.kind.toUpperCase());
      diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed declarative jacketed '${profile.kind}' (${rt.line_no}).` });
      return true;
    }

    // Default: single continuous tube
    nodes.push({
      id: `${kindSlug}_${slug}`, parent_id: null, name: `${profile.label}: ${rt.line_no}`, kind: "tube", material_id: baseMatId,
      position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: clipMask, tags,
      geom: { radius: radScene, corner_mode: cornerMode, bend_radius: bendScene, tubular_segments: segs, closed: false, points: ptsScene },
      bindings: rt.flow_param ? { flow_param: rt.flow_param } : undefined,
    });
    bump(profile.kind.toUpperCase());
    diagnostics.push({ severity: "info", code: "SOCKET_ROUTE_OK", message: `Routed declarative tube '${profile.kind}' (${rt.line_no}).` });
    return true;
  };
}
