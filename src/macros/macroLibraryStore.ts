import type { MacroGeomDef } from "./geom/types";
import type { MacroSimDef } from "./sim/types";
export interface SavedMacroLibrary { geom_macros: MacroGeomDef[]; sim_macros: MacroSimDef[]; }
const DB_NAME = "CutawayMotionStudioMacroLibV1", STORE_NAME = "macros", KEY_PACK = "user_macro_pack", LS_KEY = "cms_user_macro_pack_v1";
function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => { try { const req = indexedDB.open(DB_NAME, 1); req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME); }; req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(null); } catch { resolve(null); } });
}
function readLs(): SavedMacroLibrary { try { if (typeof localStorage === "undefined") return { geom_macros: [], sim_macros: [] }; const p = JSON.parse(localStorage.getItem(LS_KEY) || "{}") as Partial<SavedMacroLibrary>; return { geom_macros: Array.isArray(p.geom_macros) ? p.geom_macros : [], sim_macros: Array.isArray(p.sim_macros) ? p.sim_macros : [] }; } catch { return { geom_macros: [], sim_macros: [] }; } }
export async function loadMacroLibrary(): Promise<SavedMacroLibrary> {
  const db = await openDb(); if (!db) return readLs();
  return new Promise((resolve) => { try { const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(KEY_PACK); req.onsuccess = () => { const p = (req.result ?? {}) as Partial<SavedMacroLibrary>; resolve({ geom_macros: Array.isArray(p.geom_macros) ? p.geom_macros : [], sim_macros: Array.isArray(p.sim_macros) ? p.sim_macros : [] }); }; req.onerror = () => resolve(readLs()); } catch { resolve(readLs()); } });
}
export async function persistMacroLibrary(lib: SavedMacroLibrary): Promise<void> {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(LS_KEY, JSON.stringify(lib)); } catch { /* noop */ }
  const db = await openDb(); if (!db) return;
  await new Promise<void>((resolve) => { try { const tx = db.transaction(STORE_NAME, "readwrite"); tx.objectStore(STORE_NAME).put(lib, KEY_PACK); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); } catch { resolve(); } });
}
export function validateMacroPackJson(raw: unknown): { ok: true; pack: SavedMacroLibrary } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Expected JSON object." };
  const o = raw as Record<string, unknown>;
  if (o.schema_version === "macro-geom-v1") return { ok: true, pack: { geom_macros: [o as unknown as MacroGeomDef], sim_macros: [] } };
  if (o.schema_version === "macro-sim-v1") return { ok: true, pack: { geom_macros: [], sim_macros: [o as unknown as MacroSimDef] } };
  const gm = Array.isArray(o.geom_macros) ? (o.geom_macros as MacroGeomDef[]).filter((m) => m?.schema_version === "macro-geom-v1") : [];
  const sm = Array.isArray(o.sim_macros) ? (o.sim_macros as MacroSimDef[]).filter((m) => m?.schema_version === "macro-sim-v1") : [];
  if (!gm.length && !sm.length) return { ok: false, error: "No valid macro-geom-v1 or macro-sim-v1 definitions found." };
  return { ok: true, pack: { geom_macros: gm, sim_macros: sm } };
}
