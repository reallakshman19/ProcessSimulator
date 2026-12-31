import type { SimCompartmentSpec, SimNetworkSpec } from "../contracts/ir";

/**
 * Domain-agnostic Compartment-Link Effort-Flow Network & Upwind Scalar Transport Solver.
 * Zero React or Three.js dependencies; bit-for-bit algorithmic parity with Rust `network.rs`.
 */
export class SimNetworkRuntime {
  private spec: SimNetworkSpec;
  private idToIdx = new Map<string, number>();
  private inventory: number[] = [];
  private potential: number[] = [];
  private scalars: Record<string, number>[] = [];
  private initScalars: Record<string, number>[] = [];
  private linkFlows: number[] = [];
  private linkDelayHist: Array<Array<{ dt: number; scalars: Record<string, number> }>> = [];

  constructor(spec?: SimNetworkSpec) {
    this.spec = spec ?? { compartments: [], links: [] };
    this.spec.compartments.forEach((c, i) => this.idToIdx.set(c.id, i));
    this.inventory = new Array(this.spec.compartments.length).fill(0);
    this.potential = new Array(this.spec.compartments.length).fill(0);
    this.scalars = this.spec.compartments.map(() => ({}));
    this.initScalars = this.spec.compartments.map((c) => ({ ...(c.scalars ?? {}) }));
    this.linkFlows = new Array(this.spec.links.length).fill(0);
    this.linkDelayHist = this.spec.links.map(() => []);
    this.reset();
  }

  get isEmpty(): boolean { return this.spec.compartments.length === 0; }

  private evalPotential(c: SimCompartmentSpec, q: number): number {
    const pMin = c.potential_min ?? 0, pMax = c.potential_max ?? 10, gamma = Math.max(0.1, c.gamma ?? 1);
    const frac = Math.max(0, Math.min(1, q / Math.max(c.capacity, 1e-6)));
    return pMin + (pMax - pMin) * Math.pow(frac, gamma);
  }

  reset(): void {
    this.spec.compartments.forEach((c, i) => {
      const cap = Math.max(c.capacity, 1e-6);
      const q = Math.max(0, Math.min(cap, c.initial_inventory));
      this.inventory[i] = q;
      this.potential[i] = this.evalPotential(c, q);
      this.scalars[i] = { ...(c.scalars ?? {}) };
      this.initScalars[i] = { ...(c.scalars ?? {}) };
    });
    this.linkFlows.fill(0);
    this.linkDelayHist.forEach((q) => { q.length = 0; });
  }

  private sampleDelayedUpstream(lIdx: number, upIdx: number, delayS: number, oldScalars: Record<string, number>[]): Record<string, number> {
    if (delayS <= 1e-6) return oldScalars[upIdx];
    const hist = this.linkDelayHist[lIdx];
    let acc = 0;
    for (let k = hist.length - 1; k >= 0; k--) {
      acc += hist[k].dt;
      if (acc >= delayS) return hist[k].scalars;
    }
    return this.initScalars[upIdx] ?? oldScalars[upIdx];
  }

  step(params: Record<string, number>, limits: Map<string, [number, number]>, dt: number): void {
    const comps = this.spec.compartments, links = this.spec.links;
    const n = comps.length, m = links.length;
    if (n === 0 || dt <= 0) return;

    for (let i = 0; i < n; i++) this.potential[i] = this.evalPotential(comps[i], this.inventory[i]);

    const netDq = new Float64Array(n);
    const outgoing = new Float64Array(n), incoming = new Float64Array(n);
    for (let lIdx = 0; lIdx < m; lIdx++) {
      const lk = links[lIdx];
      const a = this.idToIdx.get(lk.from_compartment), b = this.idToIdx.get(lk.to_compartment);
      if (a === undefined || b === undefined) { this.linkFlows[lIdx] = 0; continue; }
      let u = lk.opening_param !== undefined ? Math.max(0, Math.min(1, (params[lk.opening_param] ?? 0) * (lk.opening_scale ?? 1))) : 1.0;
      if (lk.relief_threshold !== undefined) {
        const over = (this.potential[a] - lk.relief_threshold) / (Math.max(Math.abs(lk.relief_threshold), 1) * 0.15);
        u *= Math.max(0, Math.min(1, over));
      }
      const boost = lk.boost_param !== undefined ? (params[lk.boost_param] ?? 0) * (lk.boost_gain ?? 1) : 0;
      if (lk.kind === "heat_transfer") {
        const exKey = lk.exchange_scalar || "temp";
        const ta = this.scalars[a][exKey] ?? 0, tb = this.scalars[b][exKey] ?? 0;
        const dE = (ta - tb) + boost;
        const alpha = Math.max(0.2, Math.min(2.0, lk.exponent ?? 1.0));
        let qDot = Math.abs(dE) < 1e-12 || u <= 1e-9 ? 0 : u * lk.conductance * Math.sign(dE) * Math.pow(Math.abs(dE), alpha);
        if (lk.one_way && qDot < 0) qDot = 0;
        this.linkFlows[lIdx] = qDot;
        continue;
      }
      const grav = (lk.elevation_delta ?? 0) * (lk.gravity_coeff ?? 0.1);
      const dE = (this.potential[a] - this.potential[b]) + boost - grav;
      const alpha = Math.max(0.2, Math.min(2.0, lk.exponent ?? 0.5));
      let flow = Math.abs(dE) < 1e-12 || u <= 1e-9 ? 0 : u * lk.conductance * Math.sign(dE) * Math.pow(Math.abs(dE), alpha);
      if (lk.one_way && flow < 0) flow = 0;
      this.linkFlows[lIdx] = flow;
      outgoing[flow >= 0 ? a : b] += Math.abs(flow);
      incoming[flow >= 0 ? b : a] += Math.abs(flow);
    }

    // Share the start-of-step inventory and free space across ALL incident
    // flows. Use the same limited transfer for both endpoints and advection.
    for (let i = 0; i < n; i++) {
      const q = this.inventory[i], free = comps[i].capacity - q;
      outgoing[i] = !comps[i].is_boundary && outgoing[i] * dt > q ? q / (outgoing[i] * dt) : 1;
      incoming[i] = !comps[i].is_boundary && incoming[i] * dt > free ? free / (incoming[i] * dt) : 1;
    }
    for (let i = 0; i < m; i++) {
      const lk = links[i], raw = this.linkFlows[i];
      if (!raw || lk.kind === "heat_transfer") continue;
      const a = this.idToIdx.get(lk.from_compartment)!, b = this.idToIdx.get(lk.to_compartment)!;
      const flow = raw * Math.min(outgoing[raw > 0 ? a : b], incoming[raw > 0 ? b : a]);
      this.linkFlows[i] = flow;
      netDq[a] -= flow;
      netDq[b] += flow;
    }

    const oldScalars = this.scalars.map((sc) => ({ ...sc }));
    const linkUpScalars: Record<string, number>[] = new Array(m);
    for (let lIdx = 0; lIdx < m; lIdx++) {
      const lk = links[lIdx], f = this.linkFlows[lIdx];
      const a = this.idToIdx.get(lk.from_compartment), b = this.idToIdx.get(lk.to_compartment);
      if (a === undefined || b === undefined || Math.abs(f) < 1e-12 || lk.kind === "heat_transfer") continue;
      const upIdx = f > 0 ? a : b;
      const delayS = Math.max(0, lk.delay_s ?? 0);
      linkUpScalars[lIdx] = this.sampleDelayedUpstream(lIdx, upIdx, delayS, oldScalars);
      if (delayS > 1e-6) {
        const hist = this.linkDelayHist[lIdx];
        hist.push({ dt, scalars: { ...oldScalars[upIdx] } });
        let total = hist.reduce((s, e) => s + e.dt, 0);
        while (hist.length > 1 && total - hist[0].dt >= delayS + dt) {
          total -= hist.shift()!.dt;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const c = comps[i];
      if (c.is_boundary) continue;
      const qEff = Math.max(this.inventory[i], c.capacity * 0.05, 1e-4);
      const keys = new Set<string>([
        ...Object.keys(this.scalars[i]),
        ...Object.keys(c.scalar_sources ?? {}),
        ...Object.keys(c.scalar_source_params ?? {}),
      ]);
      for (let lIdx = 0; lIdx < m; lIdx++) {
        if (links[lIdx].kind === "heat_transfer" && (links[lIdx].from_compartment === c.id || links[lIdx].to_compartment === c.id)) {
          keys.add(links[lIdx].exchange_scalar || "temp");
        }
      }
      for (const k of keys) {
        const cCur = oldScalars[i][k] ?? 0;
        let flux = c.scalar_sources?.[k] ?? 0;
        const sp = c.scalar_source_params?.[k];
        if (sp) flux += params[sp] ?? 0;
        for (let lIdx = 0; lIdx < m; lIdx++) {
          const lk = links[lIdx], f = this.linkFlows[lIdx];
          if (Math.abs(f) < 1e-12) continue;
          const a = this.idToIdx.get(lk.from_compartment), b = this.idToIdx.get(lk.to_compartment);
          if (a === undefined || b === undefined) continue;
          if (lk.kind === "heat_transfer") {
            const exKey = lk.exchange_scalar || "temp";
            if (k === exKey) {
              if (b === i) flux += f;
              else if (a === i) flux -= f;
            }
            continue;
          }
          const upMap = linkUpScalars[lIdx];
          if (b === i && f > 0) flux += f * ((upMap?.[k] ?? oldScalars[a][k] ?? cCur) - cCur);
          else if (a === i && f < 0) flux += (-f) * ((upMap?.[k] ?? oldScalars[b][k] ?? cCur) - cCur);
        }
        this.scalars[i][k] = cCur + (dt / qEff) * flux;
      }
    }

    for (let i = 0; i < n; i++) {
      const c = comps[i];
      if (!c.is_boundary) {
        let src = c.source_rate ?? 0;
        if (c.source_param) src += (params[c.source_param] ?? 0) * (c.source_gain ?? 1);
        const cap = Math.max(c.capacity, 1e-6);
        this.inventory[i] = Math.max(0, Math.min(cap, this.inventory[i] + (netDq[i] + src) * dt));
      }
      this.potential[i] = this.evalPotential(c, this.inventory[i]);
    }
    this.writeBackParams(params, limits);
  }

  writeBackParams(params: Record<string, number>, limits: Map<string, [number, number]>): void {
    const setClamped = (pid: string, v: number) => {
      const lim = limits.get(pid);
      params[pid] = lim ? Math.max(lim[0], Math.min(lim[1], v)) : v;
    };
    this.spec.compartments.forEach((c, i) => {
      if (c.inventory_param) setClamped(c.inventory_param, this.inventory[i]);
      if (c.potential_param) setClamped(c.potential_param, this.potential[i]);
      if (c.level_param) setClamped(c.level_param, Math.max(0, Math.min(1, this.inventory[i] / Math.max(c.capacity, 1e-6))));
      if (c.scalar_params) {
        for (const [k, pid] of Object.entries(c.scalar_params)) {
          if (this.scalars[i][k] !== undefined) setClamped(pid, this.scalars[i][k]);
        }
      }
    });
    this.spec.links.forEach((lk, i) => {
      if (lk.flow_param) setClamped(lk.flow_param, this.linkFlows[i]);
    });
  }

  snapshotMaps(): { flows: Record<string, number>; potentials: Record<string, number>; levels: Record<string, number> } {
    const flows: Record<string, number> = {}, potentials: Record<string, number> = {}, levels: Record<string, number> = {};
    this.spec.links.forEach((lk, i) => { flows[lk.id] = this.linkFlows[i]; });
    this.spec.compartments.forEach((c, i) => {
      potentials[c.id] = this.potential[i];
      levels[c.id] = Math.max(0, Math.min(1, this.inventory[i] / Math.max(c.capacity, 1e-6)));
    });
    return { flows, potentials, levels };
  }
}
