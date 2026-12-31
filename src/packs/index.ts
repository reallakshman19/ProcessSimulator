import type { AudienceShellId, DomainPackId } from "../contracts/ir";
import type { MacroGeomDef } from "../macros/geom/types";
import type { MacroSimDef } from "../macros/sim/types";
import { syncPackRoutes, listRouteStrategies } from "../macros/socketRouter";
import { ARCHITECTURE_PACK } from "./architecturePack";
import {
  compileDeclarativeRouteStrategy, getDeclarativeRouteMeta, getDefaultLinkForRouteKind,
  listSocketCompatRules, matchSocketCompatRule, registerPackSocketCompatRules,
  resolveSmartRouteKind, unregisterPackSocketCompatRules, syncPackProfiles,
} from "./declarativeRoutes";
import { KIDS_STEM_PACK } from "./kidsStemPack";
import { MECHANICAL_PACK } from "./mechanicalPack";
import { PROCESS_PIPING_PACK } from "./processPipingPack";
import type { DomainPackV2, LazyDomainPackMeta, PackExporterDef, PackPresetDef, ScalarColormapDef } from "./types";
import {
  compileUniversalPackToDomainPack, computePackFingerprint,
  exportSceneAsUniversalPack, validateUniversalPackV1,
} from "./universalPackLoader";
import {
  clearInstalledUniversalPacks, loadInstalledUniversalPacks, removeStoredUniversalPack,
  saveInstalledUniversalPacks, upsertInstalledUniversalPack,
} from "./universalPackStore";
import type { StoredUniversalPackRecord, UniversalPackV1, UniversalPackValidationIssue } from "./universalPackTypes";

const packRegistry = new Map<string, DomainPackV2>();
const lazyRegistry = new Map<string, { meta: LazyDomainPackMeta; loader: () => Promise<DomainPackV2> }>();
const installedUniversalMap = new Map<string, StoredUniversalPackRecord>();
const listeners = new Set<() => void>();
let registryVersion = 0;

function notifyPackChange(): void { registryVersion++; for (const fn of listeners) fn(); }
export function subscribePackRegistry(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function getPackRegistryVersion(): number { return registryVersion; }

export function registerDomainPack(pack: DomainPackV2): void {
  registerPackSocketCompatRules(pack.id,pack.socketRules ?? []);
  packRegistry.set(pack.id, pack);
  syncPackRoutes(packRegistry.values());
  syncPackProfiles(packRegistry.values());
  lazyRegistry.delete(pack.id);
  notifyPackChange();
}
export function unregisterDomainPack(packId: DomainPackId): void {
  unregisterPackSocketCompatRules(packId);
  packRegistry.delete(packId);
  syncPackRoutes(packRegistry.values());
  syncPackProfiles(packRegistry.values());
  notifyPackChange();
}
export function registerLazyDomainPack(meta: LazyDomainPackMeta, loader: () => Promise<DomainPackV2>): void { if (!packRegistry.has(meta.id)) { lazyRegistry.set(meta.id, { meta, loader }); notifyPackChange(); } }
export function listLazyDomainPacks(audience?: AudienceShellId): LazyDomainPackMeta[] { const all = Array.from(lazyRegistry.values()).map((x) => x.meta); return audience ? all.filter((m) => m.audiences.includes(audience)) : all; }
export async function ensureDomainPackLoaded(packId: DomainPackId): Promise<DomainPackV2 | null> {
  const ex = packRegistry.get(packId); if (ex) return ex;
  const entry = lazyRegistry.get(packId); if (!entry) return null;
  const loaded = await entry.loader(); registerDomainPack(loaded); return loaded;
}

/**
 * Validates, compiles, registers, and optionally persists a `.cmspack.json` UniversalPackV1 at runtime.
 */
export async function installUniversalPack(
  raw: unknown,
  opts: { persist?: boolean; enabled?: boolean; source?: StoredUniversalPackRecord["source"] } = {},
): Promise<{ ok: true; record: StoredUniversalPackRecord; domainPack: DomainPackV2 } | { ok: false; issues: UniversalPackValidationIssue[] }> {
  const chk = validateUniversalPackV1(raw);
  if (!chk.ok) return chk;
  const fingerprint = await computePackFingerprint(chk.pack);
  const record: StoredUniversalPackRecord = {
    id: chk.pack.id,
    fingerprint,
    installed_at_iso: new Date().toISOString(),
    enabled: opts.enabled !== false,
    source: opts.source ?? "file_import",
    pack: chk.pack,
  };
  const domainPack = compileUniversalPackToDomainPack(chk.pack);
  installedUniversalMap.set(record.id, record);
  if (record.enabled) registerDomainPack(domainPack);
  else unregisterDomainPack(record.id);
  if (opts.persist !== false) await upsertInstalledUniversalPack(record);
  return { ok: true, record, domainPack };
}

export async function toggleUniversalPackEnabled(packId: DomainPackId, enabled: boolean): Promise<boolean> {
  const rec = installedUniversalMap.get(packId);
  if (!rec) return false;
  const updated: StoredUniversalPackRecord = { ...rec, enabled };
  installedUniversalMap.set(packId, updated);
  if (enabled) registerDomainPack(compileUniversalPackToDomainPack(updated.pack));
  else unregisterDomainPack(packId);
  await upsertInstalledUniversalPack(updated);
  return true;
}

export async function uninstallUniversalPack(packId: DomainPackId): Promise<void> {
  installedUniversalMap.delete(packId);
  unregisterDomainPack(packId);
  await removeStoredUniversalPack(packId);
}

export function listInstalledUniversalPacks(): StoredUniversalPackRecord[] {
  return Array.from(installedUniversalMap.values());
}

export async function hydrateInstalledUniversalPacks(): Promise<StoredUniversalPackRecord[]> {
  const { records } = await loadInstalledUniversalPacks();
  for (const rec of records) {
    rec.fingerprint = await computePackFingerprint(rec.pack);
    installedUniversalMap.set(rec.id, rec);
    if (rec.enabled) registerDomainPack(compileUniversalPackToDomainPack(rec.pack));
    else unregisterDomainPack(rec.id);
  }
  if (records.length) notifyPackChange();
  return records;
}

export function listDomainPacks(audience?: AudienceShellId): DomainPackV2[] { const all = Array.from(packRegistry.values()); return audience ? all.filter((p) => p.audiences.includes(audience)) : all; }
export function getDomainPack(packId: DomainPackId): DomainPackV2 | undefined { return packRegistry.get(packId); }
export function listPackPresets(audience?: AudienceShellId, packId?: DomainPackId | "all"): PackPresetDef[] {
  const out: PackPresetDef[] = [];
  for (const p of listDomainPacks(audience)) {
    if (packId && packId !== "all" && p.id !== packId) continue;
    for (const pr of p.presets ?? []) if (!audience || pr.audiences.includes(audience)) out.push(pr);
  }
  return out;
}
export function getPackPresetById(presetId: string): PackPresetDef | undefined {
  for (const p of packRegistry.values()) { const hit = p.presets?.find((pr) => pr.id === presetId); if (hit) return hit; }
  return undefined;
}
export function listPackColormaps(packId?: DomainPackId): ScalarColormapDef[] {
  const out: ScalarColormapDef[] = [];
  for (const p of packRegistry.values()) { if (packId && p.id !== packId) continue; if (p.colormaps) out.push(...Object.values(p.colormaps)); }
  return out;
}
export function getAllPackColormapsMap(): Record<string, ScalarColormapDef> {
  const out: Record<string, ScalarColormapDef> = {};
  for (const p of packRegistry.values()) if (p.colormaps) Object.assign(out, p.colormaps);
  return out;
}
export function listPackExporters(packIds?: DomainPackId[]): PackExporterDef[] {
  const filter = packIds && packIds.length > 0 ? new Set<string>(packIds) : null;
  const out: PackExporterDef[] = [];
  for (const p of packRegistry.values()) { if (filter && !filter.has(p.id)) continue; if (p.exporters) out.push(...p.exporters); }
  return out;
}
export function getAllPackGeomMacros(audience?: AudienceShellId): MacroGeomDef[] { const out: MacroGeomDef[] = []; for (const p of listDomainPacks(audience)) out.push(...p.geomMacros); return out; }
export function getAllPackSimMacros(audience?: AudienceShellId): MacroSimDef[] { const out: MacroSimDef[] = []; for (const p of listDomainPacks(audience)) out.push(...p.simMacros); return out; }
export function buildAllGeomMacroCatalogSummary(customMacros: MacroGeomDef[] = []): Record<string, unknown>[] {
  const map = new Map<string, { pack: string; def: MacroGeomDef }>();
  for (const p of packRegistry.values()) for (const m of p.geomMacros) map.set(m.macro_id, { pack: p.id, def: m });
  for (const m of customMacros) map.set(m.macro_id, { pack: "user", def: m });
  return Array.from(map.values()).map(({ pack, def: m }) => ({ pack, macro_id: m.macro_id, title: m.title, inputs: Object.fromEntries(Object.entries(m.inputs_schema).map(([k, v]) => [k, `${v.type} (${v.unit}${v.min !== undefined ? `, ${v.min}..${v.max}` : ""}, def=${String(v.default)})`])), sockets: Object.keys(m.sockets) }));
}
export function buildAllSimMacroCatalogSummary(customMacros: MacroSimDef[] = []): Record<string, unknown>[] {
  const map = new Map<string, { pack: string; def: MacroSimDef }>();
  for (const p of packRegistry.values()) for (const m of p.simMacros) map.set(m.macro_id, { pack: p.id, def: m });
  for (const m of customMacros) map.set(m.macro_id, { pack: "user", def: m });
  return Array.from(map.values()).map(({ pack, def: m }) => ({ pack, macro_id: m.macro_id, title: m.title, required_sockets: m.required_sockets, controls: m.controls.map((c) => `${c.id} (${c.unit})`), states: m.states.map((s) => `${s.id} (${s.unit})`) }));
}

registerDomainPack(PROCESS_PIPING_PACK);
registerDomainPack(ARCHITECTURE_PACK);
registerDomainPack(MECHANICAL_PACK);
registerDomainPack(KIDS_STEM_PACK);

registerLazyDomainPack(
  {
    id: "electrical-microgrid",
    label: "Electrical Microgrid & Renewables",
    icon: "🔋",
    description: "Solar PV, cutaway BESS Li-ion battery storage, bidirectional inverter, DC/AC bus routes, and grid-islanding.",
    audiences: ["studio", "architect", "kids"],
  },
  async () => (await import("./microgridPack")).ELECTRICAL_MICROGRID_PACK,
);

export {
  ARCHITECTURE_PACK, clearInstalledUniversalPacks, compileDeclarativeRouteStrategy,
  compileUniversalPackToDomainPack, computePackFingerprint, exportSceneAsUniversalPack,
  getDeclarativeRouteMeta, getDefaultLinkForRouteKind, KIDS_STEM_PACK, listRouteStrategies,
  listSocketCompatRules, loadInstalledUniversalPacks, matchSocketCompatRule, MECHANICAL_PACK,
  PROCESS_PIPING_PACK, registerPackSocketCompatRules, resolveSmartRouteKind,
  saveInstalledUniversalPacks, validateUniversalPackV1,
};
export type { DomainPack, DomainPackV2, LazyDomainPackMeta, PackExportArtifact, PackExporterDef, PackNetworkTemplate, PackPresetDef, ScalarColormapDef, ScalarColormapStop } from "./types";
export type { DeclarativeDefaultLinkSpec, DeclarativeExportSection, DeclarativeExportTemplateSpec, DeclarativeRoutePathMode, DeclarativeRouteProfileSpec, DeclarativeRouteSectionKind, SocketCompatRuleSpec, StoredUniversalPackRecord, UniversalPackPresetSpec, UniversalPackV1, UniversalPackValidationIssue, UniversalPackValidationResult } from "./universalPackTypes";
