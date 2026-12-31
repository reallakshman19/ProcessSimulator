import { useState } from "react";
import { triggerDownload } from "../export/canvasRecorder";
import { buildModeAPrompt, buildModeBDirectorPrompt, compileBlueprintToUxml, EXAMPLE_BLUEPRINTS, importUxml, type ImportDiagnostic } from "../import";
import {
  buildDualMacroAiPrompt,
  buildStage1ModelAiPrompt,
  buildStage2DirectorAiPrompt,
  compileOrApplyMacroJson,
  EXAMPLE_MACRO_ASSEMBLIES,
  TWO_STAGE_BENCHMARKS,
  validateMacroPackJson,
  type MacroAssemblyCompileResult,
  type MacroAssemblyV1,
} from "../macros";
import { useStudioStore, type DirectorOverlaySpec } from "../state/store";
import { AiChatUxmlPanel } from "./AiChatUxmlPanel";

type AiMode = "dual_macro" | "chat_uxml" | "two_stage" | "uxml_route" | "mode_b";
const extractJsonBlock = (raw: string) => { const t = raw.trim(), f = t.match(/```(?:json)?\s*([\s\S]*?)```/i); return f ? f[1].trim() : t; };

export function AiBlueprintPanel() {
  const {
    scene,
    resolvedSockets,
    userMacroLibrary,
    saveMacrosToLibrary,
    removeMacroFromLibrary,
    applyCompiledMacroScene,
    runTwoStagePipeline,
    registerImportedSubtree,
    applyDirectorOverlay,
    setAudioEnabled,
    setPlaying,
  } = useStudioStore();
  const [mode, setMode] = useState<AiMode>("dual_macro"), [brief, setBrief] = useState("");
  const [jsonText, setJsonText] = useState(() => JSON.stringify(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data, null, 2));
  const [modelJsonText, setModelJsonText] = useState(() => JSON.stringify(TWO_STAGE_BENCHMARKS.separator_3phase.model, null, 2));
  const [opsJsonText, setOpsJsonText] = useState(() => JSON.stringify(TWO_STAGE_BENCHMARKS.separator_3phase.operations, null, 2));
  const [autoAudio, setAutoAudio] = useState(false);
  const [copyMsg, setCopyMsg] = useState(""), [statusMsg, setStatusMsg] = useState(""), [diags, setDiags] = useState<ImportDiagnostic[]>([]);
  const [lastMacroOk, setLastMacroOk] = useState<Extract<MacroAssemblyCompileResult, { ok: true }> | null>(null);
  const [endpointUrl, setEndpointUrl] = useState("http://localhost:11434/v1/chat/completions"), [modelName, setModelName] = useState("llama3.1"), [apiKey, setApiKey] = useState(""), [busy, setBusy] = useState(false);
  if (!scene) return null;

  const activePrompt =
    mode === "dual_macro"
      ? buildDualMacroAiPrompt(brief, userMacroLibrary.geom_macros, userMacroLibrary.sim_macros, scene)
      : mode === "two_stage"
        ? buildStage1ModelAiPrompt(brief, userMacroLibrary.geom_macros)
        : mode === "uxml_route"
          ? buildModeAPrompt(brief)
          : buildModeBDirectorPrompt(scene, brief);

  const copyText = async (txt: string, label: string) => {
    try { await navigator.clipboard.writeText(txt); setCopyMsg(label); } catch { setCopyMsg("Clipboard blocked."); }
    setTimeout(() => setCopyMsg(""), 3500);
  };
  const handleCopyPrompt = () => copyText(activePrompt, "Schema + Active Macro Catalog prompt copied!");

  const preflightDualMacro = (): Extract<MacroAssemblyCompileResult, { ok: true }> | null => {
    setStatusMsg(""); setLastMacroOk(null);
    let parsed: unknown; try { parsed = JSON.parse(extractJsonBlock(jsonText)); } catch (e) { setDiags([{ severity: "error", code: "JSON_PARSE", message: String(e) }]); return null; }
    const res = compileOrApplyMacroJson(parsed, scene, scene.units.length, userMacroLibrary.geom_macros, userMacroLibrary.sim_macros);
    setDiags(res.diagnostics); if (!res.ok) return null;
    setLastMacroOk(res); setStatusMsg(`Preflight OK: ${res.scene.nodes.length} nodes, ${Object.keys(res.sockets).length} sockets, ${res.scene.rules.length} rules.`); return res;
  };
  const handleCompileAndLoad = async () => {
    const res = preflightDualMacro(); if (!res) return;
    const asm = res.scene.macro_assembly as Partial<MacroAssemblyV1> | undefined;
    if ((asm?.geom_macros?.length ?? 0) > 0 || (asm?.sim_macros?.length ?? 0) > 0) await saveMacrosToLibrary(asm?.geom_macros ?? [], asm?.sim_macros ?? []);
    applyCompiledMacroScene(res.scene, res.sockets);
    setStatusMsg(`Applied Macro/Ops (${res.scene.nodes.length} nodes, ${Object.keys(res.sockets).length} sockets, ${res.scene.rules.length} rules).`);
  };

  const handleLoadModelStage1 = async () => {
    setStatusMsg("");
    let parsedModel: unknown;
    try { parsedModel = JSON.parse(extractJsonBlock(modelJsonText)); } catch (e) { setDiags([{ severity: "error", code: "MODEL_JSON_PARSE", message: String(e) }]); return; }
    const res = runTwoStagePipeline(parsedModel, undefined, { autoPlay: false });
    setDiags(res.diagnostics);
    if (!res.ok || !res.scene) return;
    const asm = res.scene.macro_assembly as Partial<MacroAssemblyV1> | undefined;
    if ((asm?.geom_macros?.length ?? 0) > 0 || (asm?.sim_macros?.length ?? 0) > 0) await saveMacrosToLibrary(asm?.geom_macros ?? [], asm?.sim_macros ?? []);
    setStatusMsg(`Loaded Stage (1) Model: ${res.scene.nodes.length} nodes, ${Object.keys(res.sockets ?? {}).length} sockets.`);
  };

  const handleApplyOpsStage2 = () => {
    setStatusMsg("");
    let parsedOps: unknown;
    try { parsedOps = JSON.parse(extractJsonBlock(opsJsonText)); } catch (e) { setDiags([{ severity: "error", code: "OPS_JSON_PARSE", message: String(e) }]); return; }
    const res = compileOrApplyMacroJson(parsedOps, scene, scene.units.length, userMacroLibrary.geom_macros, userMacroLibrary.sim_macros);
    setDiags(res.diagnostics);
    if (!res.ok) return;
    applyCompiledMacroScene(res.scene, res.sockets);
    if (autoAudio) setAudioEnabled(true);
    setPlaying(true);
    setStatusMsg(`Applied Stage (2) Ops (${res.scene.rules.length} rules, ${res.scene.emitters.length} emitters, ${res.scene.timeline.tracks.length} tracks).`);
  };

  const handleRunTwoStage = async () => {
    setStatusMsg("");
    let parsedModel: unknown, parsedOps: unknown = undefined;
    try { parsedModel = JSON.parse(extractJsonBlock(modelJsonText)); } catch (e) { setDiags([{ severity: "error", code: "MODEL_JSON_PARSE", message: String(e) }]); return; }
    if (opsJsonText.trim()) {
      try { parsedOps = JSON.parse(extractJsonBlock(opsJsonText)); } catch (e) { setDiags([{ severity: "error", code: "OPS_JSON_PARSE", message: String(e) }]); return; }
    }
    const res = runTwoStagePipeline(parsedModel, parsedOps, { autoPlay: true });
    setDiags(res.diagnostics);
    if (!res.ok || !res.scene) return;
    const asm = res.scene.macro_assembly as Partial<MacroAssemblyV1> | undefined;
    if ((asm?.geom_macros?.length ?? 0) > 0 || (asm?.sim_macros?.length ?? 0) > 0) await saveMacrosToLibrary(asm?.geom_macros ?? [], asm?.sim_macros ?? []);
    if (autoAudio) setAudioEnabled(true);
    setStatusMsg(`2-Stage Complete: ${res.scene.nodes.length} nodes, ${res.scene.rules.length} rules, ${res.scene.emitters.length} emitters, ${res.scene.timeline.tracks.length} tracks.`);
  };

  const handleDownloadUxml = async () => {
    if (mode === "dual_macro") { const res = lastMacroOk ?? preflightDualMacro(); if (!res) return; if (!res.uxmlXml) { setStatusMsg("Patch applied (no UXML generated for non-macro SceneIr)."); return; } triggerDownload(new Blob([res.uxmlXml], { type: "application/xml" }), `${res.scene.scene_id}.uxml`); setStatusMsg(`Downloaded ${res.scene.scene_id}.uxml.`); return; }
    if (mode === "uxml_route") { let parsed: unknown; try { parsed = JSON.parse(extractJsonBlock(jsonText)); } catch (e) { setDiags([{ severity: "error", code: "JSON_PARSE", message: String(e) }]); return; } const c = await compileBlueprintToUxml(parsed); setDiags(c.diagnostics); if (c.ok) triggerDownload(new Blob([c.xml], { type: "application/xml" }), "uxml_route_blueprint.uxml"); }
  };
  const handleCompileUxmlRoute = async () => {
    setStatusMsg(""); let parsed: unknown; try { parsed = JSON.parse(extractJsonBlock(jsonText)); } catch (e) { setDiags([{ severity: "error", code: "JSON_PARSE", message: String(e) }]); return; }
    const c = await compileBlueprintToUxml(parsed); setDiags(c.diagnostics); if (!c.ok) return;
    const imp = await importUxml("ai_route_blueprint.uxml", new TextEncoder().encode(c.xml).buffer, { targetSceneUnit: scene.units.length });
    setDiags([...c.diagnostics, ...imp.diagnostics]); if (imp.ok) { registerImportedSubtree(imp.asset, imp.subtree, true); setStatusMsg(`Imported route (${imp.subtree.nodes.length} nodes).`); }
  };
  const handleApplyModeB = () => { try { const r = applyDirectorOverlay(JSON.parse(extractJsonBlock(jsonText)) as DirectorOverlaySpec); setDiags([{ severity: "info", code: "MODE_B_OK", message: `Applied overlay (${r.addedCallouts} callouts).` }]); setStatusMsg("Mode B applied."); } catch (e) { setDiags([{ severity: "error", code: "MODE_B_JSON_ERR", message: String(e) }]); } };
  const handleImportMacroPack = async (file: File) => { try { const chk = validateMacroPackJson(JSON.parse(await file.text())); if (!chk.ok) { setDiags([{ severity: "error", code: "MACRO_PACK_ERR", message: chk.error }]); return; } await saveMacrosToLibrary(chk.pack.geom_macros, chk.pack.sim_macros); setStatusMsg(`Saved ${chk.pack.geom_macros.length} geom + ${chk.pack.sim_macros.length} sim macro(s).`); } catch (e) { setDiags([{ severity: "error", code: "MACRO_PACK_ERR", message: String(e) }]); } };
  const handleByok = async () => {
    if (!endpointUrl.trim()) return; setBusy(true); setStatusMsg("Calling LLM..."); setDiags([]);
    try {
      let msgs: { role: "system" | "user" | "assistant"; content: string }[] = [{ role: "system", content: "Return ONLY valid JSON." }, { role: "user", content: activePrompt }];
      for (let attempt = 0; attempt < 2; attempt++) {
        const headers: Record<string, string> = { "Content-Type": "application/json" }; if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
        const resp = await fetch(endpointUrl.trim(), { method: "POST", headers, body: JSON.stringify({ model: modelName.trim(), temperature: 0.2, messages: msgs }) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const cleaned = extractJsonBlock(((await resp.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "");
        if (mode === "two_stage") setModelJsonText(cleaned); else setJsonText(cleaned);
        if (mode === "dual_macro") {
          try { const chk = compileOrApplyMacroJson(JSON.parse(cleaned), scene, scene.units.length, userMacroLibrary.geom_macros, userMacroLibrary.sim_macros); setDiags(chk.diagnostics); if (chk.ok) { setLastMacroOk(chk); setStatusMsg(`Compiled (attempt ${attempt + 1}).`); break; } if (attempt === 0) msgs = [...msgs, { role: "assistant", content: cleaned }, { role: "user", content: `Fix:\n${chk.diagnostics.map((d) => `${d.code}: ${d.message}`).join("\n")}` }]; }
          catch (e) { if (attempt === 0) msgs = [...msgs, { role: "assistant", content: cleaned }, { role: "user", content: `JSON error: ${String(e)}` }]; else throw e; }
        } else break;
      }
    } catch (e) { setDiags([{ severity: "error", code: "BYOK_ERROR", message: String(e) }]); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-5 gap-1 rounded border border-slate-800 bg-slate-950/70 p-1 text-[8.5px] font-semibold">
        <button data-testid="ai-mode-dual-btn" onClick={() => { setMode("dual_macro"); setJsonText(JSON.stringify(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data, null, 2)); setDiags([]); setLastMacroOk(null); }} className={`rounded py-1 ${mode === "dual_macro" ? "bg-sky-700 text-white" : "text-slate-400"}`}>Dual</button>
        <button data-testid="ai-mode-chat-uxml-btn" onClick={() => { setMode("chat_uxml"); setDiags([]); setLastMacroOk(null); }} className={`rounded py-1 ${mode === "chat_uxml" ? "bg-cyan-700 text-white" : "text-slate-400"}`}>Chat→UXML</button>
        <button data-testid="ai-mode-twostage-btn" onClick={() => { setMode("two_stage"); setDiags([]); setLastMacroOk(null); }} className={`rounded py-1 ${mode === "two_stage" ? "bg-emerald-700 text-white" : "text-slate-400"}`}>2-Stage</button>
        <button data-testid="ai-mode-route-btn" onClick={() => { setMode("uxml_route"); setJsonText(JSON.stringify(EXAMPLE_BLUEPRINTS.separator_skid.data, null, 2)); setDiags([]); setLastMacroOk(null); }} className={`rounded py-1 ${mode === "uxml_route" ? "bg-teal-700 text-white" : "text-slate-400"}`}>UXML</button>
        <button data-testid="ai-mode-b-btn" onClick={() => { setMode("mode_b"); setJsonText(JSON.stringify({ storyboard_preset: "cutaway_walkthrough", cutaway_axis: "z", callouts: [] }, null, 2)); setDiags([]); setLastMacroOk(null); }} className={`rounded py-1 ${mode === "mode_b" ? "bg-indigo-700 text-white" : "text-slate-400"}`}>Director</button>
      </div>

      {mode === "chat_uxml" ? (
        <AiChatUxmlPanel />
      ) : (
        <>
          <div className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-1.5">
            <textarea data-testid="ai-brief-input" rows={2} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Describe equipment macros, kinetics, lighting, camera, and simulation rules..." className="w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-[10.5px]" />
            {mode === "two_stage" ? (
              <div className="grid grid-cols-2 gap-1">
                <button data-testid="copy-stage1-prompt-btn" onClick={() => void copyText(buildStage1ModelAiPrompt(brief, userMacroLibrary.geom_macros), "Stage (1) 3D Model prompt copied!")} className="rounded bg-slate-800 py-1 px-1.5 text-[9.5px] font-semibold text-sky-300 border border-slate-700">Copy Prompt (1) Model</button>
                <button data-testid="copy-stage2-prompt-btn" onClick={() => void copyText(buildStage2DirectorAiPrompt(brief, scene, resolvedSockets), "Stage (2) Kinetics/Lighting/Camera prompt copied!")} className="rounded bg-slate-800 py-1 px-1.5 text-[9.5px] font-semibold text-amber-300 border border-slate-700">Copy Prompt (2) Ops</button>
              </div>
            ) : (
              <button data-testid="copy-ai-prompt-btn" onClick={() => void handleCopyPrompt()} className="w-full rounded bg-slate-800 py-1 font-semibold text-sky-300 border border-slate-700">Copy Schema + Active Macro Catalog Prompt</button>
            )}
            {copyMsg && <div className="text-[10px] text-emerald-300">{copyMsg}</div>}
          </div>

          {mode === "two_stage" && (
            <div className="space-y-2.5 rounded border border-emerald-800/60 bg-slate-950/70 p-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-semibold uppercase text-emerald-300">2-Stage Agent Pipeline</span>
                <button
                  onClick={() => {
                    setModelJsonText(JSON.stringify(TWO_STAGE_BENCHMARKS.separator_3phase.model, null, 2));
                    setOpsJsonText(JSON.stringify(TWO_STAGE_BENCHMARKS.separator_3phase.operations, null, 2));
                  }}
                  className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[9.5px] text-sky-300"
                >
                  3-Phase Sample
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-sky-300">(1) 3D Model JSON</span>
                  <label className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[9.5px]">
                    Load .json
                    <input data-testid="two-stage-model-file" type="file" accept=".json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setModelJsonText(await f.text()); }} />
                  </label>
                </div>
                <textarea data-testid="two-stage-model-textarea" value={modelJsonText} onChange={(e) => setModelJsonText(e.target.value)} rows={4} spellCheck={false} className="w-full rounded border border-slate-700 bg-slate-950 p-1.5 font-mono text-[9.5px] text-slate-200" />
                <button data-testid="two-stage-load-model-btn" onClick={() => void handleLoadModelStage1()} className="w-full rounded border border-sky-700 bg-sky-900/50 py-1 text-[10px] font-semibold text-sky-200">Load Model (1) Only</button>
              </div>
              <div className="space-y-1 border-t border-slate-800 pt-2">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-amber-300">(2) Kinetics / Light / Cam Ops</span>
                  <label className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[9.5px]">
                    Load .json
                    <input data-testid="two-stage-ops-file" type="file" accept=".json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setOpsJsonText(await f.text()); }} />
                  </label>
                </div>
                <textarea data-testid="two-stage-ops-textarea" value={opsJsonText} onChange={(e) => setOpsJsonText(e.target.value)} rows={4} spellCheck={false} className="w-full rounded border border-slate-700 bg-slate-950 p-1.5 font-mono text-[9.5px] text-slate-200" />
                <button data-testid="two-stage-apply-ops-btn" onClick={handleApplyOpsStage2} className="w-full rounded border border-amber-700 bg-amber-900/40 py-1 text-[10px] font-semibold text-amber-200">Apply Ops (2) to Active</button>
              </div>
              <label className="flex items-center justify-between border-t border-slate-800 pt-1.5 text-[10px] text-slate-300">
                <span>Auto-enable procedural audio</span>
                <input type="checkbox" checked={autoAudio} onChange={(e) => setAutoAudio(e.target.checked)} />
              </label>
              <button data-testid="two-stage-run-btn" onClick={() => void handleRunTwoStage()} className="w-full rounded bg-emerald-600 py-1.5 font-semibold text-white">Import (1) + (2) &amp; Play Animation</button>
            </div>
          )}

          {mode === "dual_macro" && (
            <div className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-1">
              <div className="text-[10px] font-semibold uppercase text-slate-400">Built-In Dual-Macro Assemblies</div>
              {Object.entries(EXAMPLE_MACRO_ASSEMBLIES).map(([k, v]) => <button key={k} data-testid={`load-asm-${k}`} onClick={() => { setJsonText(JSON.stringify(v.data, null, 2)); setDiags([]); setLastMacroOk(null); }} className="w-full rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-left text-[10px] hover:bg-slate-700">{v.label}</button>)}
            </div>
          )}
          <details className="rounded border border-slate-800 bg-slate-950/60 p-2">
            <summary className="cursor-pointer font-semibold text-[10px] uppercase text-slate-400">Optional BYOK / Local Ollama</summary>
            <div className="mt-1.5 space-y-1 text-[10px]">
              <input type="text" value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono" />
              <div className="grid grid-cols-2 gap-1"><input type="text" value={modelName} onChange={(e) => setModelName(e.target.value)} className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono" /><input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API Key" className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono" /></div>
              <button onClick={() => void handleByok()} disabled={busy} className="w-full rounded bg-indigo-600 py-1 font-semibold text-white">{busy ? "Running..." : "Generate with LLM"}</button>
            </div>
          </details>
          {mode !== "two_stage" && (
            <div className="space-y-1.5">
              <textarea data-testid="ai-blueprint-textarea" value={jsonText} onChange={(e) => { setJsonText(e.target.value); setLastMacroOk(null); }} rows={7} spellCheck={false} className="w-full rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[9.5px] text-slate-200" />
              {mode === "dual_macro" && (<div className="space-y-1.5"><button data-testid="dual-macro-compile-load-btn" onClick={() => void handleCompileAndLoad()} className="w-full rounded bg-emerald-600 py-1.5 font-semibold text-white">Compile 3D + Routes + Sim &amp; Load Scene</button><div className="grid grid-cols-2 gap-1.5"><button data-testid="dual-macro-preflight-btn" onClick={preflightDualMacro} className="rounded border border-slate-700 bg-slate-800 py-1">Preflight Validate</button><button data-testid="bp-download-uxml-btn" onClick={() => void handleDownloadUxml()} className="rounded border border-sky-700 bg-sky-900/60 py-1 text-sky-200">Download .uxml</button></div></div>)}
              {mode === "uxml_route" && <button data-testid="bp-compile-import-btn" onClick={() => void handleCompileUxmlRoute()} className="w-full rounded bg-teal-600 py-1.5 font-semibold text-white">Compile Route → UXML &amp; Import</button>}
              {mode === "mode_b" && <button data-testid="apply-mode-b-btn" onClick={handleApplyModeB} className="w-full rounded bg-indigo-600 py-1.5 font-semibold text-white">Apply Read-Only Director Overlay</button>}
            </div>
          )}
          {lastMacroOk && <div data-testid="bp-preflight-summary" className="rounded border border-sky-700 bg-slate-950/80 p-2 font-mono text-[9.5px] space-y-0.5"><div className="text-sky-300">Ops: {Object.entries(lastMacroOk.geomCounts).map(([k, v]) => `${k}:${v}`).join(" • ")}</div><div className="text-emerald-300">Sockets ({Object.keys(lastMacroOk.sockets).length}): {Object.keys(lastMacroOk.sockets).slice(0, 6).join(", ")}</div><div className="text-amber-300">Sim: {lastMacroOk.scene.params.length} params • {lastMacroOk.scene.rules.length} rules</div></div>}
          {statusMsg && <div data-testid="ai-status-msg" className="rounded border border-emerald-600/50 bg-emerald-950/40 px-2 py-1.5 text-[10px] text-emerald-200">{statusMsg}</div>}
          {diags.length > 0 && <div data-testid="ai-blueprint-diags" className="space-y-1">{diags.map((d, i) => <div key={i} className={`rounded border px-2 py-1 text-[10px] ${d.severity === "error" ? "border-red-500/60 bg-red-950/60 text-red-200" : d.severity === "warn" ? "border-amber-500/60 bg-amber-950/50 text-amber-200" : "border-slate-700 bg-slate-900 text-slate-300"}`}><strong className="font-mono">{d.code}:</strong> {d.message}</div>)}</div>}
        </>
      )}

      <details data-testid="macro-library-panel" className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-1.5">
        <summary className="cursor-pointer font-semibold text-[10px] uppercase text-emerald-300">Persistent User Macro Library ({userMacroLibrary.geom_macros.length} Geom • {userMacroLibrary.sim_macros.length} Sim)</summary>
        <div className="mt-1.5 flex gap-1">
          <label className="flex-1 cursor-pointer rounded border border-slate-700 bg-slate-800 py-1 text-center text-[10px]">Import .macro.json<input data-testid="import-macro-pack-input" type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImportMacroPack(f); }} /></label>
          <button onClick={() => triggerDownload(new Blob([JSON.stringify(userMacroLibrary, null, 2)], { type: "application/json" }), "custom_macros.macro.json")} className="flex-1 rounded border border-slate-700 bg-slate-800 py-1 text-[10px]">Export Pack</button>
        </div>
        {userMacroLibrary.geom_macros.map((m) => <div key={m.macro_id} className="flex justify-between rounded bg-slate-900 px-1.5 py-1 text-[9.5px] font-mono"><span className="truncate text-sky-300">GEOM: {m.macro_id}</span><button onClick={() => void removeMacroFromLibrary("geom", m.macro_id)} className="text-red-400">✕</button></div>)}
        {userMacroLibrary.sim_macros.map((m) => <div key={m.macro_id} className="flex justify-between rounded bg-slate-900 px-1.5 py-1 text-[9.5px] font-mono"><span className="truncate text-amber-300">SIM: {m.macro_id}</span><button onClick={() => void removeMacroFromLibrary("sim", m.macro_id)} className="text-red-400">✕</button></div>)}
      </details>
    </div>
  );
}
