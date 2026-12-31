import type { DomainPackId } from "../contracts/ir";
import { validateUniversalPackV1 } from "./universalPackLoader";
import type { StoredUniversalPackRecord } from "./universalPackTypes";

export type PackStoreBackend = "OPFS" | "INDEXED_DB" | "LOCAL_STORAGE" | "MEMORY";

const OPFS_FILE = "cms_universal_packs_v1.json";
const IDB_NAME = "CutawayMotionStudioUniversalPacksV1";
const IDB_STORE = "packs";
const IDB_KEY = "installed_list";
const LS_KEY = "cms_universal_packs_v1";

let memoryStoreJson: string | null = null;

async function writeOpfs(text: string): Promise<boolean> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage || typeof storage.getDirectory !== "function") return false;
    const root = await storage.getDirectory();
    const fh = await root.getFileHandle(OPFS_FILE, { create: true });
    const wr = await fh.createWritable();
    await wr.write(text);
    await wr.close();
    return true;
  } catch { return false; }
}

async function readOpfs(): Promise<string | null> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage || typeof storage.getDirectory !== "function") return null;
    const root = await storage.getDirectory();
    const fh = await root.getFileHandle(OPFS_FILE, { create: false });
    return await (await fh.getFile()).text();
  } catch { return null; }
}

async function removeOpfs(): Promise<void> {
  try {
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage || typeof storage.getDirectory !== "function") return;
    await (await storage.getDirectory()).removeEntry(OPFS_FILE);
  } catch { /* noop */ }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function writeIdb(text: string): Promise<boolean> {
  const db = await openIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(text, IDB_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

async function readIdb(): Promise<string | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function removeIdb(): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

function parseRecords(raw: string | null): StoredUniversalPackRecord[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const valid: StoredUniversalPackRecord[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<StoredUniversalPackRecord>;
      const chk = validateUniversalPackV1(rec.pack);
      if (!chk.ok) continue;
      valid.push({
        id: chk.pack.id,
        fingerprint: typeof rec.fingerprint === "string" ? rec.fingerprint : "",
        installed_at_iso: typeof rec.installed_at_iso === "string" ? rec.installed_at_iso : new Date().toISOString(),
        enabled: rec.enabled !== false,
        source: rec.source ?? "file_import",
        pack: chk.pack,
      });
    }
    return valid;
  } catch { return []; }
}

export async function saveInstalledUniversalPacks(
  records: StoredUniversalPackRecord[],
): Promise<{ ok: boolean; backend: PackStoreBackend }> {
  const text = JSON.stringify(records);
  memoryStoreJson = text;
  let backend: PackStoreBackend = "MEMORY";
  if (await writeOpfs(text)) backend = "OPFS";
  if (await writeIdb(text) && backend === "MEMORY") backend = "INDEXED_DB";
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LS_KEY, text);
      if (backend === "MEMORY") backend = "LOCAL_STORAGE";
    }
  } catch { /* noop */ }
  return { ok: true, backend };
}

export async function loadInstalledUniversalPacks(): Promise<{ records: StoredUniversalPackRecord[]; backend: PackStoreBackend | null }> {
  const opfsRaw = await readOpfs();
  if (opfsRaw !== null) return { records: parseRecords(opfsRaw), backend: "OPFS" };

  const idbRaw = await readIdb();
  if (idbRaw !== null) return { records: parseRecords(idbRaw), backend: "INDEXED_DB" };

  try {
    if (typeof localStorage !== "undefined") {
      const lsRaw = localStorage.getItem(LS_KEY);
      if (lsRaw !== null) return { records: parseRecords(lsRaw), backend: "LOCAL_STORAGE" };
    }
  } catch { /* noop */ }

  if (memoryStoreJson !== null) return { records: parseRecords(memoryStoreJson), backend: "MEMORY" };
  return { records: [], backend: null };
}

export async function upsertInstalledUniversalPack(record: StoredUniversalPackRecord): Promise<StoredUniversalPackRecord[]> {
  const { records } = await loadInstalledUniversalPacks();
  const next = [...records.filter((r) => r.id !== record.id), record];
  await saveInstalledUniversalPacks(next);
  return next;
}

export async function removeStoredUniversalPack(packId: DomainPackId): Promise<StoredUniversalPackRecord[]> {
  const { records } = await loadInstalledUniversalPacks();
  const next = records.filter((r) => r.id !== packId);
  await saveInstalledUniversalPacks(next);
  return next;
}

export async function clearInstalledUniversalPacks(): Promise<void> {
  memoryStoreJson = null;
  await removeOpfs();
  await removeIdb();
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(LS_KEY);
  } catch { /* noop */ }
}
