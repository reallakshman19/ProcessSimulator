import type { AudienceShellId, SceneIr } from "../contracts/ir";
import { validateSceneIr } from "../contracts/validate";

export interface AutosaveSnapshot {
  schema_version: "autosave-v1";
  shell: AudienceShellId;
  savedAtIso: string;
  scene: SceneIr;
}

const STORAGE_PREFIX = "cms_autosave_v1_";
const memoryFallback = new Map<string, string>();

function storageKey(shell: AudienceShellId): string {
  return `${STORAGE_PREFIX}${shell}`;
}

export function parseAndValidateAutosave(raw: unknown): AutosaveSnapshot | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  if (rec.schema_version !== "autosave-v1") return null;
  if (typeof rec.shell !== "string" || !rec.shell.trim()) return null;
  if (typeof rec.savedAtIso !== "string" || Number.isNaN(Date.parse(rec.savedAtIso))) return null;
  const v = validateSceneIr(rec.scene);
  if (!v.ok) return null;
  return {
    schema_version: "autosave-v1",
    shell: rec.shell,
    savedAtIso: rec.savedAtIso,
    scene: v.scene,
  };
}

export async function saveAutosaveSnapshot(scene: SceneIr, shell: AudienceShellId = "studio"): Promise<boolean> {
  const payload: AutosaveSnapshot = {
    schema_version: "autosave-v1",
    shell,
    savedAtIso: new Date().toISOString(),
    scene,
  };
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return false;
  }
  const key = storageKey(shell);
  memoryFallback.set(key, serialized);
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export async function loadAutosaveSnapshot(shell: AudienceShellId = "studio"): Promise<AutosaveSnapshot | null> {
  const key = storageKey(shell);
  let raw: string | null = null;
  try {
    if (typeof localStorage !== "undefined") {
      raw = localStorage.getItem(key);
    }
  } catch {
    raw = null;
  }
  const memory = parseAndValidateAutosave(memoryFallback.get(key));
  const disk = parseAndValidateAutosave(raw);
  const local = memory?.shell === shell ? memory : null;
  if (disk?.shell !== shell) return local;
  // In the same millisecond, the last save in this tab wins.
  return local && Date.parse(local.savedAtIso) >= Date.parse(disk.savedAtIso) ? local : disk;
}

export async function clearAutosaveSnapshot(shell: AudienceShellId = "studio"): Promise<void> {
  const key = storageKey(shell);
  memoryFallback.delete(key);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {
    /* noop */
  }
}

export function createDebouncedAutosaver(delayMs = 1500, onSaved?: (durable: boolean) => void): {
  schedule: (scene: SceneIr, shell?: AudienceShellId) => void;
  cancel: () => void;
  flush: () => Promise<void>;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { scene: SceneIr; shell: AudienceShellId } | null = null;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  const flush = async () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const item = pending;
    pending = null;
    if (item) {
      const durable = await saveAutosaveSnapshot(item.scene, item.shell);
      onSaved?.(durable);
    }
  };

  const schedule = (scene: SceneIr, shell: AudienceShellId = "studio") => {
    pending = { scene, shell };
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void flush(), delayMs);
  };

  return { schedule, cancel, flush };
}
