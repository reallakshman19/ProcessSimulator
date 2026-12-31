import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validators } from "../../scripts/generate-intent-validators.mjs";
import example from "../../examples/paired/pump.pack-intent.json";
import { listDomainPacks, installUniversalPack, uninstallUniversalPack, ensureDomainPackLoaded,
  getDomainPack, getDeclarativeRouteMeta, listRouteStrategies, MECHANICAL_PACK } from "../../src/packs";
import { packCapabilities, packExample, packPrompt, verifyPackIntent } from "../../src/macros/packIntent";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";

it("ships exactly the validators generated from both AI schemas",()=>{
  expect(readFileSync("src/contracts/intentValidators.mjs","utf8")).toBe(validators());
});
it("verifies every built-in example including the lazy electrical pack",async()=>{
  await ensureDomainPackLoaded("electrical-microgrid");
  for(const pack of listDomainPacks()) {
    const intent=packExample(pack);
    expect(intent,pack.id).toBeTruthy();
    const result=verifyPackIntent(JSON.stringify(intent),pack.id);
    expect(result.metrics.stepsExecuted).toBe(8);
    expect(result.uxmlXml).toContain("UXML-STUDIO-FULL");
    const prompt=packPrompt(pack,"goal",intent);
    for(const def of [...pack.geomMacros,...pack.simMacros]) expect(prompt).toContain(def.macro_id);
  }
});
it("compiles the pump curve, specific rotor and connected discharge",()=>{
  const r=verifyPackIntent(JSON.stringify(example),"process-piping");
  expect(r.sockets["P-301.discharge"]).toBeDefined();
  expect(r.scene.nodes.some(n=>n.bindings?.spin_param==="speed_ratio")).toBe(true);
  expect(r.scene.rules.some(rule=>rule.expression?.includes("9 * speed_ratio"))).toBe(true);
  expect(r.uxmlXml).toContain("Feed");
});
it("refuses stale identities, arbitrary operations, undeclared fields, unit and reference errors",()=>{
  for (const mutate of [
    x=>x.pack.version="0", x=>x.pack.fingerprint="0".repeat(64), x=>x.operations=[],
    x=>x.instances[0].macro_id="missing", x=>x.instances[0].inputs.typo={value:2,unit:"bar"},
    x=>x.instances[0].inputs.vane_count.value=5.5, x=>x.instances[0].inputs.vane_count.value=500,
    x=>x.instances[0].inputs.nozzle_od_mm.unit="ft", x=>x.instances[1].id="P-301",
    x=>x.sim_instances[0].macro_id="missing", x=>x.sim_instances[0].part_map={},
    x=>x.sim_instances[0].part_map.rotor_group="P-301.missing",
    x=>x.sim_instances[0].socket_map.suction="P-301.no",x=>x.socket_routes[0].route_kind="wire",
    x=>x.socket_routes[0].from_socket="missing", x=>x.sim_instances[0].inputs.shutoff_head_bar.value="9"
  ] as Array<(x:any)=>unknown>) {
    const input=structuredClone(example);
    mutate(input);
    expect(()=>verifyPackIntent(JSON.stringify(input),"process-piping")).toThrow();
  }
});
it("drives a gantry from the advertised stroke and frequency",()=>{
  const intent={...example,pack:packCapabilities(MECHANICAL_PACK).pack,
    instances:[{id:"G",macro_id:"mech.linear_gantry@1",pos_mm:[0,0,0],inputs:{}},
      {id:"D",macro_id:"mech.gear_pair@1",pos_mm:[4000,0,0],inputs:{}}],
    socket_routes:[],sim_instances:[{id:"cycle",macro_id:"sim.mech_gantry_cycle@1",
      inputs:{stroke_m:{value:.75,unit:"m"},cycle_hz:{value:.5,unit:"Hz"}},
      part_map:{carriage:"G.carriage_block",pinion:"D.pinion_group",driven:"D.driven_group"},
      socket_map:{mount_left:"G.mount_left",tool_mount:"G.tool_mount"}}]};
  const {scene}=verifyPackIntent(JSON.stringify(intent),"mechanical");
  const sim=new TsFallbackEngine(scene);
  for(let i=0;i<30;i++) sim.step(.016);
  expect(sim.step(.016).params.carriage_x).toBeCloseTo(.75,3);
});
it("binds installed packs to contents even on a same-version replacement",async()=>{
  const raw=JSON.parse(readFileSync("public/packs/universal-foundation.cmspack.json","utf8"));
  const installed=await installUniversalPack(raw,{persist:false});
  expect(installed.ok).toBe(true);
  try {
    const proposal=packExample(getDomainPack(raw.id)!);
    expect(proposal).toBeTruthy();
    const original=JSON.stringify(proposal);
    const kind=raw.route_profiles[0].kind;
    expect(listRouteStrategies()).toContain(kind);
    expect(getDeclarativeRouteMeta(kind)).toBeDefined();
    const replaced=await installUniversalPack({...raw,label:"Changed",route_profiles:[]},{persist:false});
    expect(listRouteStrategies()).not.toContain(kind);
    expect(getDeclarativeRouteMeta(kind)).toBeUndefined();
    expect(replaced.ok).toBe(true);
    expect(()=>verifyPackIntent(original,raw.id)).toThrow(/fingerprint/);
    await installUniversalPack(raw,{persist:false,enabled:false});
    expect(getDomainPack(raw.id)).toBeUndefined();
    expect(listRouteStrategies()).not.toContain(kind);
    expect(getDeclarativeRouteMeta(kind)).toBeUndefined();
    expect(()=>verifyPackIntent(original,raw.id)).toThrow();
  } finally {await uninstallUniversalPack(raw.id);}
});

it("does not advertise pack IDs shadowed by another provider",async()=>{
  const original=getDomainPack("process-piping")!;
  const duplicate=original.geomMacros.find(d=>d.macro_id==="pump.centrifugal@1")!;
  const raw=JSON.parse(readFileSync("public/packs/universal-foundation.cmspack.json","utf8"));
  raw.geom_macros[0].macro_id=duplicate.macro_id;
  const installed=await installUniversalPack(raw,{persist:false});
  expect(installed.ok).toBe(true);
  try {
    expect(packCapabilities(original).geometry.map(g=>g.macro_id)).not.toContain(duplicate.macro_id);
    expect(()=>verifyPackIntent(JSON.stringify(example),original.id)).toThrow(/ambiguous/);
  } finally {await uninstallUniversalPack(raw.id);}
});
