import { useRef, useState, useSyncExternalStore } from "react";
import type { AudienceShellId } from "../contracts/ir";
import { triggerDownload } from "../export/canvasRecorder";
import {
  exportSceneAsUniversalPack, getPackRegistryVersion, installUniversalPack,
  listDomainPacks, listInstalledUniversalPacks, subscribePackRegistry,
  toggleUniversalPackEnabled, uninstallUniversalPack,
} from "../macros";
import { buildUniversalPackAiPrompt } from "../packs/universalPackAiPrompt";
import { useStudioStore } from "../state/store";

type ModalTab = "installed" | "import" | "ai" | "publish";

const STARTER_PACK_CATALOG = [
  { id: "universal-foundation", icon: "🧱", label: "Universal Foundation Primitives", desc: "Cross-domain buffer tanks, pumps & transfer lines.", url: "./packs/universal-foundation.cmspack.json" },
  { id: "universal-thermal-hvac", icon: "❄️", label: "Universal Heat Pump & Refrigeration", desc: "Scroll compressors, chiller evaporators & glycol loops.", url: "./packs/universal-thermal-hvac.cmspack.json" },
  { id: "universal-water-civil", icon: "🌊", label: "Universal Water Treatment & Civil", desc: "Elevated water towers, sand filters & gravity mains.", url: "./packs/universal-water-civil.cmspack.json" },
];

export function PackManagerModal({
  open,
  onClose,
  audience,
  onSelectPreset,
}: {
  open: boolean;
  onClose: () => void;
  audience: AudienceShellId;
  onSelectPreset?: (presetId: string) => void;
}) {
  const scene = useStudioStore((s) => s.scene);
  const lib = useStudioStore((s) => s.userMacroLibrary);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<ModalTab>("installed");
  const [pasteText, setPasteText] = useState("");
  const [urlInput, setUrlInput] = useState("./packs/universal-foundation.cmspack.json");
  const [statusMsg, setStatusMsg] = useState("");
  const [errIssues, setErrIssues] = useState<{ path: string; message: string }[]>([]);
  const [aiIdea, setAiIdea] = useState("Data Center Liquid Cooling Loop");
  const [pubLabel, setPubLabel] = useState("");
  const [pubIcon, setPubIcon] = useState("🌐");

  useSyncExternalStore(subscribePackRegistry, getPackRegistryVersion, getPackRegistryVersion);

  const revision = useRef(0);
  const invalidate = () => {
    setErrIssues([]);
    setStatusMsg("");
    return ++revision.current;
  };

  if (!open) return null;

  const activePacks = listDomainPacks();
  const installedCustom = listInstalledUniversalPacks();
  const installedIds = new Set(installedCustom.map((r) => r.id));

  const installFromRawJson = async (text: string, source: "file_import" | "json_paste" | "url_fetch" | "starter_catalog", request = invalidate()) => {
    if (request !== revision.current) return;
    try {
      const parsed = JSON.parse(text);
      const res = await installUniversalPack(parsed, { persist: true, source });
      if (request !== revision.current) return;
      if (!res.ok) {
        setErrIssues(res.issues);
        setStatusMsg(`Validation failed (${res.issues.length} issue(s)).`);
        return;
      }
      setStatusMsg(`Installed "${res.record.pack.label}" (v${res.record.pack.version}, ${res.record.fingerprint.slice(0, 10)}…).`);
      const firstPreset = res.record.pack.presets?.find((p) => p.audiences.includes(audience)) ?? res.record.pack.presets?.[0];
      if (firstPreset && onSelectPreset) onSelectPreset(firstPreset.id);
      setTab("installed");
    } catch (e) {
      if (request !== revision.current) return;
      setErrIssues([{ path: "$", message: String(e) }]);
      setStatusMsg("Invalid JSON.");
    }
  };

  const handleFetchPack = async (url: string, source: "url_fetch" | "starter_catalog") => {
    const request = invalidate();
    setStatusMsg(`Fetching ${url}…`);
    setErrIssues([]);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      await installFromRawJson(text, source, request);
    } catch (e) {
      if (request !== revision.current) return;
      setErrIssues([{ path: "url", message: `Failed to fetch '${url}': ${String(e)}` }]);
      setStatusMsg("Fetch failed.");
    }
  };

  const handlePublishActiveScene = async (alsoInstall: boolean) => {
    if (!scene) return;
    const request = invalidate();
    const pack = exportSceneAsUniversalPack(scene, {
      label: pubLabel.trim() || scene.title,
      icon: pubIcon.trim() || "🌐",
      geomMacros: lib.geom_macros,
      simMacros: lib.sim_macros,
    });
    const text = JSON.stringify(pack, null, 2) + "\n";
    triggerDownload(new Blob([text], { type: "application/json" }), `${pack.id}.cmspack.json`);
    if (alsoInstall) {
      await installUniversalPack(pack, { persist: true, source: "published_scene" });
      if (request !== revision.current) return;
      setStatusMsg(`Published & installed ${pack.id}.cmspack.json!`);
    } else {
      setStatusMsg(`Downloaded ${pack.id}.cmspack.json!`);
    }
  };

  const aiPromptText = buildUniversalPackAiPrompt(aiIdea);

  return (
    <div data-testid="pack-manager-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-sky-700/60 bg-slate-900 text-xs text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-base">📦</span>
            <div>
              <div className="text-sm font-bold text-sky-300">Universal Pack Manager (.cmspack.json)</div>
              <div className="text-[10.5px] text-slate-400">Zero-code runtime packs • OPFS/IndexedDB persistent • Active: {activePacks.length} pack(s)</div>
            </div>
          </div>
          <button data-testid="close-pack-manager-btn" onClick={() => { invalidate(); onClose(); }} className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white">✕ Close</button>
        </div>

        <div className="flex border-b border-slate-800 bg-slate-900 text-[11px] font-semibold">
          {([
            ["installed", `Installed & Starters (${installedCustom.length})`],
            ["import", "Import / Drop JSON"],
            ["ai", "AI Pack Prompt"],
            ["publish", "Publish Scene"],
          ] as [ModalTab, string][]).map(([id, lbl]) => (
            <button key={id} data-testid={`pack-tab-${id}`} onClick={() => { if (id !== tab) invalidate(); setTab(id); }} className={`px-4 py-2.5 ${tab === id ? "border-b-2 border-sky-400 bg-slate-800/60 text-sky-300" : "text-slate-400 hover:text-slate-200"}`}>
              {lbl}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div data-testid="pack-manager-status" className="border-b border-slate-800 bg-slate-950/70 px-4 py-2 text-[11px] text-emerald-300">
            {statusMsg}
            {errIssues.length > 0 && (
              <div className="mt-1 space-y-0.5 text-red-300">
                {errIssues.map((it, i) => <div key={i}><strong>{it.path}:</strong> {it.message}</div>)}
              </div>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === "installed" && (
            <>
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Starter Universal Packs (Zero-Bundle-Cost .cmspack.json)</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {STARTER_PACK_CATALOG.map((sp) => {
                    const isInst = installedIds.has(sp.id);
                    return (
                      <div key={sp.id} className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                        <div>
                          <div className="font-semibold text-slate-100">{sp.icon} {sp.label}</div>
                          <div className="mt-1 text-[10px] text-slate-400">{sp.desc}</div>
                        </div>
                        <button
                          data-testid={`install-starter-${sp.id}`}
                          onClick={() => void handleFetchPack(sp.url, "starter_catalog")}
                          className={`mt-2.5 w-full rounded-lg py-1 font-semibold ${isInst ? "border border-emerald-600/60 bg-emerald-950/50 text-emerald-200" : "bg-sky-600 text-white hover:bg-sky-500"}`}
                        >
                          {isInst ? "↻ Reinstall / Load" : "+ Install Pack"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Custom Installed Universal Packs ({installedCustom.length})</div>
                {installedCustom.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-700 p-3 text-center text-slate-400">
                    No custom .cmspack.json packs installed yet. Install a Starter Pack above or drop your own JSON in the Import tab.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {installedCustom.map((rec) => (
                      <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                        <div>
                          <div className="font-semibold text-slate-100">
                            {rec.pack.icon ?? "📦"} {rec.pack.label} <span className="font-mono text-[10px] text-slate-400">v{rec.pack.version}</span>
                          </div>
                          <div className="font-mono text-[9.5px] text-slate-400">
                            id:{rec.id} • sha256:{rec.fingerprint.slice(0, 12)} • {(rec.pack.route_profiles ?? []).length} routes • {(rec.pack.presets ?? []).length} presets
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 cursor-pointer">
                            <input type="checkbox" checked={rec.enabled} onChange={(e) => void toggleUniversalPackEnabled(rec.id, e.target.checked)} />
                            <span>{rec.enabled ? "ON" : "OFF"}</span>
                          </label>
                          <button onClick={() => triggerDownload(new Blob([JSON.stringify(rec.pack, null, 2)], { type: "application/json" }), `${rec.id}.cmspack.json`)} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 hover:border-sky-400">⬇</button>
                          <button onClick={() => void uninstallUniversalPack(rec.id)} className="rounded border border-red-700/70 bg-red-950/60 px-2 py-1 text-red-200 hover:bg-red-900">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 border-t border-slate-800 pt-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">All Active Runtime Packs ({activePacks.length})</div>
                <div className="flex flex-wrap gap-1.5">
                  {activePacks.map((p) => (
                    <span key={p.id} className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[10.5px] text-slate-200">
                      {p.icon ?? "📦"} {p.label} <span className="text-slate-400">({p.presets?.length ?? 0})</span>
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "import" && (
            <div className="space-y-3">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) { const request = invalidate(); void f.text().then((t) => installFromRawJson(t, "file_import", request)); }
                }}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-sky-700/60 bg-slate-950/60 p-5 text-center"
              >
                <div className="text-sm font-semibold text-sky-300">Drop a .cmspack.json file here</div>
                <input ref={fileRef} data-testid="pack-file-input" type="file" accept=".json,.cmspack.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { const request = invalidate(); void f.text().then((t) => installFromRawJson(t, "file_import", request)); } }} />
                <button onClick={() => fileRef.current?.click()} className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500">Browse .cmspack.json File</button>
              </div>

              <div className="flex gap-2">
                <input value={urlInput} onChange={(e) => { invalidate(); setUrlInput(e.target.value); }} placeholder="https://… or ./packs/my.cmspack.json" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px]" />
                <button onClick={() => void handleFetchPack(urlInput, "url_fetch")} className="rounded-lg border border-emerald-600 bg-emerald-950/60 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-900">Fetch URL</button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase text-slate-400">Or Paste UniversalPackV1 JSON</div>
                <textarea data-testid="pack-paste-textarea" value={pasteText} onChange={(e) => { invalidate(); setPasteText(e.target.value); }} rows={8} placeholder='{"schema_version": "universal-pack-v1", ...}' className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-[10.5px]" spellCheck={false} />
                <button data-testid="install-pasted-pack-btn" onClick={() => void installFromRawJson(pasteText, "json_paste")} className="rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500">Validate &amp; Install Pack</button>
              </div>
            </div>
          )}

          {tab === "ai" && (
            <div className="space-y-3">
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-sky-400">Describe Any New Domain Pack</div>
                <input value={aiIdea} onChange={(e) => setAiIdea(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs" />
              </div>
              <textarea readOnly value={aiPromptText} rows={11} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 font-mono text-[10.5px] text-slate-300" />
              <button onClick={() => { void navigator.clipboard?.writeText(aiPromptText); setStatusMsg("Copied AI Universal Pack prompt to clipboard!"); }} className="rounded-lg bg-sky-600 px-4 py-1.5 font-semibold text-white hover:bg-sky-500">📋 Copy Prompt for LLM</button>
            </div>
          )}

          {tab === "publish" && (
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-slate-300">
                Bundle the active scene (<strong>{scene?.title ?? "None"}</strong>), your custom macros, and default CSV/HTML exporters into a single portable <code>.cmspack.json</code> file.
              </div>
              <div className="grid grid-cols-4 gap-2">
                <input value={pubIcon} onChange={(e) => setPubIcon(e.target.value)} placeholder="🌐" className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-center" />
                <input value={pubLabel} onChange={(e) => setPubLabel(e.target.value)} placeholder={scene?.title ?? "My Custom Pack"} className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5" />
              </div>
              <div className="flex gap-2">
                <button data-testid="publish-download-pack-btn" disabled={!scene} onClick={() => void handlePublishActiveScene(false)} className="rounded-lg border border-sky-500 bg-sky-950/70 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-900 disabled:opacity-40">⬇ Download .cmspack.json</button>
                <button data-testid="publish-install-pack-btn" disabled={!scene} onClick={() => void handlePublishActiveScene(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40">🚀 Download &amp; Install Locally</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
