import { useEffect, useRef, useState } from "react";
import type { AudienceShellId } from "../contracts/ir";
import {
  clearAutosaveSnapshot,
  createDebouncedAutosaver,
  loadAutosaveSnapshot,
  type AutosaveSnapshot,
} from "../state/autosaveStore";
import { useStudioStore } from "../state/store";

export function AutosaveBanner({ shell }: { shell: AudienceShellId }) {
  const scene = useStudioStore((s) => s.scene);
  const loadSceneObject = useStudioStore((s) => s.loadSceneObject);
  const [candidate, setCandidate] = useState<AutosaveSnapshot | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const autosaverRef = useRef(createDebouncedAutosaver(1600, durable => setSaveFailed(!durable)));
  const initialSceneIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadAutosaveSnapshot(shell).then((snap) => {
      if (!active || !snap) return;
      if (!snap.scene.scene_id) return;
      if (JSON.stringify(snap.scene) !== JSON.stringify(useStudioStore.getState().scene)) setCandidate(snap);
    });
    return () => {
      active = false;
      autosaverRef.current.cancel();
    };
  }, [shell]);

  useEffect(() => {
    if (!scene) return;
    if (initialSceneIdRef.current === null) {
      initialSceneIdRef.current = scene.scene_id;
      return;
    }
    if (candidate && !dismissed) return;
    autosaverRef.current.schedule(scene, shell);
  }, [scene, shell, candidate, dismissed]);

  if (saveFailed) return <div role="alert" className="bg-amber-950 p-2 text-xs text-amber-100">
    Autosave could not write to browser storage. Export a scene file before closing this tab.
  </div>;
  if (!candidate || dismissed) return null;

  return (
    <div
      data-testid="autosave-banner"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-700/50 bg-amber-950/60 px-3 py-1.5 text-[11px] text-amber-100"
    >
      <div>
        💾 Unsaved recovery snapshot found for <strong>{candidate.scene.title}</strong> ({new Date(candidate.savedAtIso).toLocaleTimeString()})
      </div>
      <div className="flex items-center gap-1.5">
        <button
          data-testid="autosave-restore-btn"
          onClick={() => {
            loadSceneObject(candidate.scene);
            setDismissed(true);
          }}
          className="rounded bg-amber-600 px-2.5 py-0.5 font-semibold text-white hover:bg-amber-500"
        >
          Restore
        </button>
        <button
          data-testid="autosave-dismiss-btn"
          onClick={() => {
            setDismissed(true);
            void clearAutosaveSnapshot(shell);
          }}
          className="rounded border border-amber-600/60 bg-slate-900 px-2 py-0.5 text-amber-200 hover:bg-slate-800"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
