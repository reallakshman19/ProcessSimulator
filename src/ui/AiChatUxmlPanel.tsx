import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { triggerDownload } from "../export/canvasRecorder";
import { importUxml, type ImportDiagnostic } from "../import";
import { extractUxmlTopologyDigest, mergeUxmlSimOverlay, type UxmlTopologyDigest } from "../import/uxml/uxmlDigest";
import { buildMacroChatToUxmlPrompt } from "../macros/chatPromptBuilder";
import { extractJsonPayload, preflightAndDryRunMacroJson, type MacroDryRunResult } from "../macros/dryRunVerifier";
import { buildImageToMacroPrompt, buildUxmlOverlayPrompt } from "../macros/visionPromptBuilder";
import { useStudioStore } from "../state/store";

import { getDomainPack, getPackRegistryVersion, listDomainPacks, subscribePackRegistry } from "../packs";
import { packCapabilities, packExample, packPrompt, verifyPackIntent } from "../macros/packIntent";

type InputMode = "text" | "image" | "uxml" | "pack";

const STARTER_CHAT_V2 = {
  schema_version: "macro-assembly-v2",
  title: "Heated Water HX Skid with PID Cooling Control",
  units: { length: "mm" },
  instances: [
    { id: "P-101", macro_id: "pump.centrifugal@1", inputs: { impeller_od_mm: 420 }, pos_mm: [-4200, 0, 0] },
    { id: "E-101", macro_id: "hx.shell_tube@1", inputs: { shell_od_mm: 1300, tube_len_mm: 4200 }, place: { relative_to: "P-101", offset_mm: [4200, 700, 0] } },
    { id: "FCV-101", macro_id: "valve.control_globe@1", inputs: { body_od_mm: 300 }, place: { relative_to: "E-101", offset_mm: [-2400, -1400, 0] } },
  ],
  socket_routes: [
    { line_no: "HOT-101", route_kind: "insulated_pipe", from_socket: "P-101.discharge", to_socket: "E-101.shell_in", od_mm: 219.1 },
    { line_no: "CW-102", from_socket: "FCV-101.outlet", to_socket: "E-101.tube_in", od_mm: 168.3 },
  ],
  pid_loops: [
    { id: "TIC-101", measure: "E-101:shell_side.temp", setpoint: 54, manipulate: "FCV-101.opening", reverse_acting: true },
  ],
  scenarios: [
    { id: "normal", label: "Normal Auto PID", icon: "✅", overrides: { "P-101.speed": 1.0, "FCV-101.health": 1.0 } },
    { id: "cw_trip", label: "Cooling Water Trip!", icon: "🚨", overrides: { "FCV-101.health": 0.05 } },
  ],
  animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 16 },
};

export function AiChatUxmlPanel() {
  const { scene, userMacroLibrary, applyCompiledMacroScene, registerImportedSubtree, loadSceneObject } = useStudioStore();
  const imgInputRef = useRef<HTMLInputElement>(null);
  const uxmlInputRef = useRef<HTMLInputElement>(null);

  const [inputMode, setInputMode] = useState<InputMode>("text");
  const [userBrief, setUserBrief] = useState("Build a heated water skid with feed pump, shell-and-tube HX, PID cooling valve, and Cooling Water Trip scenario.");
  const [iterativeEdit, setIterativeEdit] = useState(false);

  // Image upload state
  const [imageName, setImageName] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);

  // Raw UXML upload state
  const [sourceUxmlName, setSourceUxmlName] = useState("");
  const [sourceUxmlXml, setSourceUxmlXml] = useState<string | null>(null);
  const [uxmlDigest, setUxmlDigest] = useState<UxmlTopologyDigest | null>(null);

  const [jsonText, setJsonText] = useState(() => JSON.stringify(STARTER_CHAT_V2, null, 2));
  const [result, setResult] = useState<MacroDryRunResult | null>(null);
  const [mergedUxmlXml, setMergedUxmlXml] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("http://localhost:11434/v1/chat/completions");
  const [modelName, setModelName] = useState("llama3.1");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);

  const registry = useSyncExternalStore(subscribePackRegistry, getPackRegistryVersion);
  const [packId,setPackId] = useState("process-piping");
  const [proposal,setProposal] = useState("");
  const selected = inputMode === "pack" ? getDomainPack(packId) : undefined;
  const packInfo = useMemo(() => {
    if (!selected) return null;
    const capabilities = packCapabilities(selected);
    const example = packExample(selected);
    return {capabilities, example};
  },[selected,registry]);
  const selectedPrompt = useMemo(()=>selected && packInfo ? packPrompt(selected,userBrief,packInfo.example) : "",
    [selected,packInfo,userBrief]);
  const groundedPrompt =
    inputMode === "pack"
      ? selectedPrompt
      :
    inputMode === "image"
      ? buildImageToMacroPrompt({ userNotes: userBrief, imageName, customGeomMacros: userMacroLibrary.geom_macros, customSimMacros: userMacroLibrary.sim_macros })
      : inputMode === "uxml" && uxmlDigest
        ? buildUxmlOverlayPrompt(uxmlDigest, userBrief)
        : buildMacroChatToUxmlPrompt({
            userRequest: userBrief,
            customGeomMacros: userMacroLibrary.geom_macros,
            customSimMacros: userMacroLibrary.sim_macros,
            currentMacroAssembly: iterativeEdit ? (scene?.macro_assembly ?? null) : null,
          });

  const revision = useRef(0);
  const invalidate = () => {
    setStatusMsg("");
    setResult(null);
    setMergedUxmlXml(null);
    setBusy(false);
    return ++revision.current;
  };

  useEffect(() => {
    if (inputMode === "pack") invalidate();
  },[registry, inputMode]);

  const handleImageFile = (file: File) => {
    const request = invalidate();
    setImageDataUrl(null);
    setImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (request !== revision.current) return;
      if (typeof reader.result === "string") {
        setImageDataUrl(reader.result);
        setStatusMsg(`Attached image "${file.name}". Copy prompt (or Send to Vision LLM) to generate macro JSON.`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSourceUxmlFile = async (file: File) => {
    const request = invalidate();
    setSourceUxmlName("");
    setSourceUxmlXml(null);
    setUxmlDigest(null);
    const text = await file.text();
    if (request !== revision.current) return;
    const res = extractUxmlTopologyDigest(text);
    if (!res.ok) {
      setStatusMsg(`UXML parse failed: ${res.diagnostics.map((d) => d.message).join("; ")}`);
      return;
    }
    setSourceUxmlName(file.name);
    setSourceUxmlXml(text);
    setUxmlDigest(res.digest);
    setStatusMsg(`Digested "${file.name}" (${res.digest.totalComponents} comps, ${res.digest.pipelines.length} line(s), ${res.digest.upAxis}). Ready for AI overlay!`);
  };

  const runVerify = (): Extract<MacroDryRunResult, { ok: true }> | { overlayXml: string } | null => {
    invalidate();
    if (inputMode === "pack") {
      try {
        const verified = verifyPackIntent(proposal,packId);
        setResult(verified);
        setStatusMsg("Verified illustrative assembly with " + packId + ".");
        return verified;
      } catch (error) {
        setStatusMsg("Pack proposal blocked. " + (error instanceof Error ? error.message : String(error)));
        return null;
      }
    }
    const clean = extractJsonPayload(jsonText);
    try {
      const parsed = JSON.parse(clean) as { schema_version?: string };
      if (parsed.schema_version === "uxml-sim-overlay-v1") {
        if (!sourceUxmlXml) {
          setStatusMsg("Upload the source .uxml file above first so the overlay can merge onto its CAD geometry.");
          return null;
        }
        const merged = mergeUxmlSimOverlay(sourceUxmlXml, parsed);
        if (!merged.ok) {
          setStatusMsg(`Overlay error: ${merged.diagnostics.map((d) => d.message).join("; ")}`);
          return null;
        }
        setMergedUxmlXml(merged.xml);
        setStatusMsg(merged.diagnostics[0]?.message ?? "Merged dedicated UXML-STUDIO-FULL!");
        return { overlayXml: merged.xml };
      }
    } catch { /* fall through to macro verifier for detailed diagnostics */ }

    const r = preflightAndDryRunMacroJson(jsonText, {
      targetSceneUnit: scene?.units.length ?? "m",
      customGeomMacros: userMacroLibrary.geom_macros,
      customSimMacros: userMacroLibrary.sim_macros,
      dryRunSteps: 8,
    });
    setResult(r);
    if (!r.ok) {
      setStatusMsg(`Preflight / Dry-Run blocked (${r.diagnostics.filter((d) => d.severity === "error").length} error(s)).`);
      return null;
    }
    setStatusMsg(`Dry-Run OK (${r.metrics.stepsExecuted} steps): ${r.metrics.nodeCount} nodes, ${r.metrics.compartmentCount} compartments, ${r.metrics.ruleCount} rules.`);
    return r;
  };

  const handleLoadAndSimulate = async () => {
    const ok = runVerify();
    if (!ok) return;
    if ("overlayXml" in ok) {
      const request = revision.current;
      const imp = await importUxml(
        sourceUxmlName ? sourceUxmlName.replace(/\.uxml$/i, "_live.uxml") : "enriched.uxml",
        new TextEncoder().encode(ok.overlayXml).buffer,
        { targetSceneUnit: scene?.units.length ?? "m" },
      );
      if (request !== revision.current) return;
      if (!imp.ok) {
        setStatusMsg(`Enriched UXML import failed: ${imp.diagnostics.map((d) => d.message).join("; ")}`);
        return;
      }
      if (imp.subtree.fullScene) loadSceneObject(imp.subtree.fullScene);
      else registerImportedSubtree(imp.asset, imp.subtree, true);
      setStatusMsg(`Loaded & simulating enriched UXML (${imp.subtree.nodes.length} nodes)!`);
      return;
    }
    applyCompiledMacroScene(ok.scene, ok.sockets);
    setStatusMsg(`Loaded & simulating "${ok.scene.title}"!`);
  };

  const handleDownloadUxml = () => {
    if (mergedUxmlXml) {
      const name = sourceUxmlName ? sourceUxmlName.replace(/\.uxml$/i, "_studio_live.uxml") : "enriched_studio.uxml";
      triggerDownload(new Blob([mergedUxmlXml], { type: "application/xml" }), name);
      setStatusMsg(`Downloaded ${name} (UXML-STUDIO-FULL)!`);
      return;
    }
    const ok = inputMode !== "pack" && result && result.ok ? result : runVerify();
    if (!ok) return;
    if ("overlayXml" in ok) {
      const name = sourceUxmlName ? sourceUxmlName.replace(/\.uxml$/i, "_studio_live.uxml") : "enriched_studio.uxml";
      triggerDownload(new Blob([ok.overlayXml], { type: "application/xml" }), name);
      setStatusMsg(`Downloaded ${name} (UXML-STUDIO-FULL)!`);
      return;
    }
    triggerDownload(new Blob([ok.uxmlXml], { type: "application/xml" }), `${ok.scene.scene_id}.uxml`);
    setStatusMsg(`Downloaded ${ok.scene.scene_id}.uxml (UXML-STUDIO-FULL)!`);
  };

  const handleCallEndpoint = async (promptToSend: string) => {
    const request = invalidate();
    setBusy(true);
    setStatusMsg("Querying LLM endpoint…");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
      // Build OpenAI-compatible multimodal message when an image is attached
      const userContent =
        inputMode === "image" && imageDataUrl
          ? [{ type: "text", text: promptToSend }, { type: "image_url", image_url: { url: imageDataUrl } }]
          : promptToSend;
      const resp = await fetch(endpointUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ model: modelName, temperature: 0.1, messages: [{ role: "user", content: userContent }] }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json() as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty model response.");
      if (request !== revision.current) return;
      if (inputMode === "pack") setProposal(content); else setJsonText(content);
      setStatusMsg("Received AI response — click Dry-Run or ▶ Load & Sim.");
    } catch (e) {
      if (request !== revision.current) return;
      setStatusMsg(`Endpoint error: ${String(e)}`);
    } finally {
      if (request === revision.current) setBusy(false);
    }
  };

  const diags: ImportDiagnostic[] = result?.diagnostics ?? [];

  return (
    <div data-testid="ai-chat-uxml-panel" className="space-y-2.5 text-[11px]">
      <div className="grid grid-cols-2 gap-1 text-[10px] font-semibold">
        {([
          ["text", "💬 Text Chat"],
          ["image", "🖼️ From Image"],
          ["uxml", "📐 Enrich UXML"],
          ["pack", "Pack assembly"],
        ] as [InputMode, string][]).map(([m, lbl]) => (
          <button key={m} data-testid={`chat-input-mode-${m}`} onClick={() => { if (m !== inputMode) invalidate(); setInputMode(m); }} className={`rounded py-1 border ${inputMode === m ? "bg-sky-700 border-sky-400 text-white" : "bg-slate-800 border-slate-700 text-slate-300"}`}>
            {lbl}
          </button>
        ))}
      </div>

      <div className="rounded border border-sky-800/60 bg-sky-950/25 p-2 space-y-1.5">
        {inputMode === "pack" && <div className="space-y-2">
          <label>Loaded pack
            <select aria-label="Loaded pack" value={packId} className="block w-full rounded bg-slate-900 p-1"
              onChange={e=>{invalidate();setProposal("");setPackId(e.target.value);}}>
              {!selected && <option value={packId} disabled>Pack unavailable</option>}
              {listDomainPacks().map(p=><option key={p.id} value={p.id}>{p.label} · {p.version}</option>)}
            </select>
          </label>
          {packInfo ? <>
            <p>{packInfo.capabilities.geometry.length} modelling macros · {packInfo.capabilities.simulation.length} simulation macros · {packInfo.capabilities.route_kinds.length} route kinds</p>
            <p>Illustrative Studio UXML. Review the prompt before sharing pack data.</p>
            <details><summary>Review schema, capabilities and prompt</summary>
              <textarea readOnly aria-label="Pack prompt" rows={8} className="w-full bg-slate-950 font-mono" value={groundedPrompt}/>
            </details>
            {packInfo.example ? <button className="text-sky-300 underline" onClick={()=>{
              invalidate();setProposal(JSON.stringify(packInfo.example,null,2));
            }}>Use verified example</button> : <p>No standalone geometry example passed verification.</p>}
          </> : <p>Choose a loaded pack to refresh the prompt.</p>}
        </div>}
        {inputMode === "image" && (
          <div className="space-y-1.5">
            <input ref={imgInputRef} data-testid="chat-image-input" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageFile(f); }} />
            <button onClick={() => imgInputRef.current?.click()} className="w-full rounded border border-dashed border-sky-500/70 bg-slate-950/70 py-1.5 text-[10.5px] font-semibold text-sky-200 hover:bg-slate-900">
              {imageName ? `🖼️ Attached: ${imageName} (Change)` : "📤 Upload P&ID / Sketch / Photo"}
            </button>
            {imageDataUrl && <img src={imageDataUrl} alt="Uploaded sketch preview" className="max-h-24 w-full rounded border border-slate-700 object-contain bg-slate-950" />}
          </div>
        )}

        {inputMode === "uxml" && (
          <div className="space-y-1.5">
            <input ref={uxmlInputRef} data-testid="chat-source-uxml-input" type="file" accept=".uxml,.xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleSourceUxmlFile(f); }} />
            <button onClick={() => uxmlInputRef.current?.click()} className="w-full rounded border border-dashed border-cyan-500/70 bg-slate-950/70 py-1.5 text-[10.5px] font-semibold text-cyan-200 hover:bg-slate-900">
              {sourceUxmlName ? `📐 Loaded: ${sourceUxmlName} (Change)` : "📤 Upload Raw CEG / Plant .uxml"}
            </button>
            {uxmlDigest && (
              <div data-testid="uxml-digest-card" className="rounded border border-cyan-800/60 bg-slate-950/80 p-1.5 font-mono text-[9.5px] text-cyan-200">
                <div>{uxmlDigest.totalComponents} comps • {uxmlDigest.pipelines.length} line(s) • {uxmlDigest.upAxis}</div>
                <div className="text-slate-400 truncate">Lines: {uxmlDigest.pipelines.map((p) => `${p.pipelineRef}(${p.temperatureC ?? "?"}C)`).join(", ")}</div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="font-bold uppercase text-[10px] text-sky-300">
            1. {inputMode === "image" ? "Image Instructions" : inputMode === "uxml" ? "Simulation Goal" : "Describe Plant / Model"}
          </span>
          {inputMode === "text" && (
            <label className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
              <input type="checkbox" checked={iterativeEdit} onChange={(e) => setIterativeEdit(e.target.checked)} />
              <span>Edit active</span>
            </label>
          )}
        </div>
        <textarea data-testid="chat-uxml-brief" value={userBrief} onChange={(e) => { if(inputMode==="pack") invalidate(); setUserBrief(e.target.value); }} rows={2} className="w-full rounded border border-slate-700 bg-slate-950 p-1.5 text-[11px]" />
        <div className="flex gap-1.5">
          <button
            data-testid="copy-grounded-prompt-btn" disabled={!groundedPrompt}
            onClick={() => { void navigator.clipboard?.writeText(groundedPrompt); setStatusMsg(`Copied grounded ${inputMode === "pack" ? "pack assembly" : inputMode === "uxml" ? "UxmlSimOverlayV1" : "MacroAssemblyV2"} prompt!`); }}
            className="flex-1 rounded bg-sky-700 py-1 font-semibold text-white hover:bg-sky-600"
          >
            📋 Copy AI Prompt
          </button>
          <button
            disabled={busy || !groundedPrompt}
            onClick={() => void handleCallEndpoint(groundedPrompt)}
            className="rounded border border-emerald-600 bg-emerald-950/60 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-900 disabled:opacity-40"
          >
            {busy ? "…" : "⚡ Send to LLM"}
          </button>
        </div>
        <details className="text-[10px] text-slate-400">
          <summary className="cursor-pointer hover:text-slate-200">Optional Local Ollama / Vision OpenAI Endpoint</summary>
          <div className="mt-1.5 space-y-1">
            <input value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10px]" placeholder="http://localhost:11434/v1/chat/completions" />
            <div className="grid grid-cols-2 gap-1">
              <input value={modelName} onChange={(e) => setModelName(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10px]" placeholder="gpt-4o / llama3.2-vision" />
              <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10px]" placeholder="API key (optional)" />
            </div>
          </div>
        </details>
      </div>

      <div className="space-y-1.5">
        <div className="font-bold uppercase text-[10px] text-slate-300">2. Paste AI JSON {inputMode === "pack" ? "(pack-assembly-intent-v1)" : "(MacroAssemblyV2 or UxmlSimOverlayV1)"}</div>
        <textarea data-testid="chat-uxml-json" value={inputMode === "pack" ? proposal : jsonText} onChange={(e) => { invalidate(); (inputMode === "pack" ? setProposal : setJsonText)(e.target.value); }} rows={8} className="w-full rounded border border-slate-700 bg-slate-950 p-1.5 font-mono text-[10px]" spellCheck={false} />
        <div className="grid grid-cols-3 gap-1">
          <button data-testid="chat-dryrun-btn" onClick={() => { runVerify(); }} className="rounded border border-slate-600 bg-slate-800 py-1 font-semibold hover:border-sky-400">🔍 Dry-Run</button>
          <button data-testid="chat-load-sim-btn" onClick={() => void handleLoadAndSimulate()} className="rounded bg-emerald-600 py-1 font-semibold text-white hover:bg-emerald-500">▶ Load &amp; Sim</button>
          <button data-testid="chat-download-uxml-btn" onClick={handleDownloadUxml} className="rounded border border-cyan-500/70 bg-cyan-950/60 py-1 font-semibold text-cyan-200 hover:bg-cyan-900">⬇ .uxml</button>
        </div>
      </div>

      {statusMsg && <div data-testid="chat-uxml-status" className="rounded border border-slate-800 bg-slate-950/80 px-2 py-1 text-[10.5px] text-emerald-300">{statusMsg}</div>}

      {result && result.ok && (
        <div data-testid="chat-dryrun-metrics" className="rounded border border-emerald-800/60 bg-emerald-950/20 p-2 font-mono text-[10px] text-emerald-200 space-y-0.5">
          <div>OK • t={result.metrics.simTimeS}s ({result.metrics.stepsExecuted} steps) • {result.metrics.nodeCount} nodes • {result.metrics.socketCount} sockets</div>
          <div>Network: {result.metrics.compartmentCount} compartments, {result.metrics.linkCount} links, {result.metrics.ruleCount} rules</div>
        </div>
      )}

      {result && !result.ok && (
        <div data-testid="chat-repair-box" className="rounded border border-red-600/60 bg-red-950/40 p-2 space-y-1.5">
          <div className="font-bold text-red-300 text-[10px]">Preflight / Dry-Run Errors</div>
          {diags.filter((d) => d.severity === "error").map((d, i) => (
            <div key={i} className="text-[10px] text-red-200"><strong>{d.code}:</strong> {d.message}</div>
          ))}
          <div className="flex gap-1.5 pt-1">
            <button data-testid="copy-repair-prompt-btn" onClick={() => { void navigator.clipboard?.writeText(result.repairPrompt); setStatusMsg("Copied auto-repair prompt for AI!"); }} className="flex-1 rounded bg-amber-600 py-1 font-semibold text-white hover:bg-amber-500">
              🛠 Copy Auto-Repair Prompt
            </button>
            <button disabled={busy} onClick={() => void handleCallEndpoint(result.repairPrompt)} className="rounded border border-amber-500 px-2 py-1 text-amber-200">
              Retry LLM
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
