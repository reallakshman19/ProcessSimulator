import { useRef, useState } from "react";
import { loadPair, pairLimit, writeSimulation, type Simulation } from "../import/uxml/paired";
import { useStudioStore } from "../state/store";

export function PairedImport() {
  const [pending,setPending]=useState<Awaited<ReturnType<typeof loadPair>>>();
  const [notice,setNotice]=useState("");
  const [download,setDownload]=useState("");
  const generation=useRef(0);

  async function stage(files:File[]) {
    const token=++generation.current;
    setPending(undefined);
    setDownload("");
    setNotice("Checking files…");
    try {
      if (!files.length || files.length>2 || files.some(f=>f.size>pairLimit))
        throw Error("Choose one or two UXML files up to 64 MiB each.");
      const [first,second]=await Promise.all(files.map(f=>f.text()));
      let companion=second;
      if (files.length===1) {
        const template:Simulation={mode:"illustrative",duration:4,bindings:[]};
        const geometry=await loadPair(first,await writeSimulation(first,template));
        for (const part of geometry.assembly.parts) {
          if (part.motion) template.bindings.push({part:part.id,samples:[[0,0],[2,1],[4,0]]});
        }
        companion=await writeSimulation(first,template);
      }
      const result=await loadPair(first,companion);
      if (token!==generation.current) return;
      setPending(result);
      if (files.length===1) setDownload(companion);
      setNotice(result.scene.title+" · "+result.scene.nodes.length+" parts · "+
        result.simulation.bindings.length+" animated · "+result.simulation.duration+" s");
    } catch (e) {
      if (token===generation.current) setNotice(e instanceof Error?e.message:String(e));
    }
  }

  return <section className="rounded border border-slate-700 p-2.5 space-y-2">
    <h3 className="font-semibold text-sky-400">Paired UXML · illustrative</h3>
    <p>Choose Geometry and Simulation together, or Geometry alone to preview a four-second stroke on each declared moving part. Fixed parts stay still.</p>
    <input type="file" multiple accept=".uxml" aria-label="Choose paired UXML"
      onChange={e=>{void stage(Array.from(e.target.files??[])); e.target.value="";}}/>
    <p role="status">{notice}</p>
    {pending && <>
      {download && <a className="block underline" download="Simulation.uxml"
        href={"data:application/xml;charset=utf-8,"+encodeURIComponent(download)}>Save Simulation.uxml</a>}
      <button className="rounded bg-sky-800 px-3 py-1" onClick={()=>{
        const store=useStudioStore.getState();
        if (!store.loadSceneObject(pending.scene)) { setNotice("Scene rejected. Check diagnostics."); return; }
        store.setPlaying(pending.simulation.bindings.length>0);
        setPending(undefined);
        setNotice("Loaded "+pending.scene.title);
      }}>Replace scene and preview</button>
    </>}
  </section>;
}
