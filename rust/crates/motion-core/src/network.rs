//! Domain-agnostic Compartment-Link Effort-Flow Network & Upwind Scalar Mixing Solver.
//! Reused across Process Plants, Architectural Thermal/HVAC/Smoke, and Kids STEM Labs.

use crate::ir::SimNetworkSpec;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct NetworkRuntime {
    spec: SimNetworkSpec,
    id_to_idx: HashMap<String, usize>,
    inventory: Vec<f64>,
    potential: Vec<f64>,
    scalars: Vec<HashMap<String, f64>>,
    init_scalars: Vec<HashMap<String, f64>>,
    link_flows: Vec<f64>,
    link_delay_hist: Vec<std::collections::VecDeque<(f64, HashMap<String, f64>)>>,
}

impl NetworkRuntime {
    pub fn new(spec: Option<SimNetworkSpec>) -> Self {
        let s = spec.unwrap_or_default();
        let n = s.compartments.len();
        let m = s.links.len();
        let mut id_to_idx = HashMap::with_capacity(n);
        let mut inventory = Vec::with_capacity(n);
        let mut potential = Vec::with_capacity(n);
        let mut scalars = Vec::with_capacity(n);
        let mut init_scalars = Vec::with_capacity(n);
        for (i, c) in s.compartments.iter().enumerate() {
            id_to_idx.insert(c.id.clone(), i);
            let cap = c.capacity.max(1e-6);
            let q = c.initial_inventory.clamp(0.0, cap);
            inventory.push(q);
            potential.push(Self::eval_potential(c, q));
            scalars.push(c.scalars.clone());
            init_scalars.push(c.scalars.clone());
        }
        Self {
            spec: s,
            id_to_idx,
            inventory,
            potential,
            scalars,
            init_scalars,
            link_flows: vec![0.0; m],
            link_delay_hist: vec![std::collections::VecDeque::new(); m],
        }
    }

    pub fn is_empty(&self) -> bool {
        self.spec.compartments.is_empty()
    }

    #[inline]
    fn eval_potential(c: &crate::ir::SimCompartmentSpec, q: f64) -> f64 {
        let pmin = c.potential_min.unwrap_or(0.0);
        let pmax = c.potential_max.unwrap_or(10.0);
        let gamma = c.gamma.unwrap_or(1.0).max(0.1);
        let frac = (q / c.capacity.max(1e-6)).clamp(0.0, 1.0);
        pmin + (pmax - pmin) * frac.powf(gamma)
    }

    pub fn reset(&mut self) {
        for (i, c) in self.spec.compartments.iter().enumerate() {
            let cap = c.capacity.max(1e-6);
            let q = c.initial_inventory.clamp(0.0, cap);
            self.inventory[i] = q;
            self.potential[i] = Self::eval_potential(c, q);
            self.scalars[i] = c.scalars.clone();
            self.init_scalars[i] = c.scalars.clone();
        }
        self.link_flows.fill(0.0);
        for h in &mut self.link_delay_hist {
            h.clear();
        }
    }

    fn sample_delayed_upstream<'a>(
        &'a self,
        l_idx: usize,
        up_idx: usize,
        delay_s: f64,
        old_scalars: &'a [HashMap<String, f64>],
    ) -> &'a HashMap<String, f64> {
        if delay_s <= 1e-6 {
            return &old_scalars[up_idx];
        }
        let hist = &self.link_delay_hist[l_idx];
        let mut acc = 0.0;
        for (dt_entry, map) in hist.iter().rev() {
            acc += *dt_entry;
            if acc >= delay_s {
                return map;
            }
        }
        &self.init_scalars[up_idx]
    }

    pub fn step(
        &mut self,
        params: &mut HashMap<String, f64>,
        limits: &HashMap<String, (f64, f64)>,
        dt: f64,
    ) {
        let n = self.spec.compartments.len();
        let m = self.spec.links.len();
        if n == 0 || dt <= 0.0 {
            return;
        }

        // 1. Evaluate current potentials
        for i in 0..n {
            self.potential[i] = Self::eval_potential(&self.spec.compartments[i], self.inventory[i]);
        }

        // 2. Compute flow across every link: F = u * G * sign(dE) * |dE|^alpha
        let mut net_dq = vec![0.0f64; n];
        let mut outgoing = vec![0.0; n];
        let mut incoming = vec![0.0; n];
        for l_idx in 0..m {
            let lk = &self.spec.links[l_idx];
            let (Some(&a), Some(&b)) = (
                self.id_to_idx.get(&lk.from_compartment),
                self.id_to_idx.get(&lk.to_compartment),
            ) else {
                self.link_flows[l_idx] = 0.0;
                continue;
            };
            let mut u = lk
                .opening_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .map(|v| (v * lk.opening_scale.unwrap_or(1.0)).clamp(0.0, 1.0))
                .unwrap_or(1.0);
            if let Some(thr) = lk.relief_threshold {
                let over = (self.potential[a] - thr) / (thr.abs().max(1.0) * 0.15);
                u *= over.clamp(0.0, 1.0);
            }
            let boost = lk
                .boost_param
                .as_deref()
                .and_then(|k| params.get(k).copied())
                .unwrap_or(0.0)
                * lk.boost_gain.unwrap_or(1.0);
            let grav = lk.elevation_delta.unwrap_or(0.0) * lk.gravity_coeff.unwrap_or(0.1);
            if lk.kind.as_deref() == Some("heat_transfer") {
                let ex_key = lk.exchange_scalar.as_deref().unwrap_or("temp");
                let ta = self.scalars[a].get(ex_key).copied().unwrap_or(0.0);
                let tb = self.scalars[b].get(ex_key).copied().unwrap_or(0.0);
                let d_e = (ta - tb) + boost;
                let alpha = lk.exponent.unwrap_or(1.0).clamp(0.2, 2.0);
                let mut q_dot = if d_e.abs() < 1e-12 || u <= 1e-9 {
                    0.0
                } else {
                    u * lk.conductance * d_e.signum() * d_e.abs().powf(alpha)
                };
                if lk.one_way && q_dot < 0.0 {
                    q_dot = 0.0;
                }
                self.link_flows[l_idx] = q_dot;
                continue;
            }
            let d_e = (self.potential[a] - self.potential[b]) + boost - grav;
            let alpha = lk.exponent.unwrap_or(0.5).clamp(0.2, 2.0);
            let mut flow = if d_e.abs() < 1e-12 || u <= 1e-9 {
                0.0
            } else {
                u * lk.conductance * d_e.signum() * d_e.abs().powf(alpha)
            };
            if lk.one_way && flow < 0.0 {
                flow = 0.0;
            }
            self.link_flows[l_idx] = flow;
            let (sender, receiver) = if flow >= 0.0 { (a, b) } else { (b, a) };
            outgoing[sender] += flow.abs();
            incoming[receiver] += flow.abs();
        }

        // Share sender inventory and receiver headroom over the entire step.
        for (i, c) in self.spec.compartments.iter().enumerate() {
            let q = self.inventory[i];
            let free = c.capacity - q;
            outgoing[i] = if !c.is_boundary && outgoing[i] * dt > q {
                q / (outgoing[i] * dt)
            } else {
                1.0
            };
            incoming[i] = if !c.is_boundary && incoming[i] * dt > free {
                free / (incoming[i] * dt)
            } else {
                1.0
            };
        }
        for (i, lk) in self.spec.links.iter().enumerate() {
            let raw = self.link_flows[i];
            if raw == 0.0 || lk.kind.as_deref() == Some("heat_transfer") {
                continue;
            }
            let a = self.id_to_idx[&lk.from_compartment];
            let b = self.id_to_idx[&lk.to_compartment];
            let (sender, receiver) = if raw > 0.0 { (a, b) } else { (b, a) };
            let flow = raw * outgoing[sender].min(incoming[receiver]);
            self.link_flows[i] = flow;
            net_dq[a] -= flow;
            net_dq[b] += flow;
        }

        // 3. Upwind scalar advection (with optional transport delay_s) & heat_transfer exchange
        let old_scalars = self.scalars.clone();
        let mut link_up_scalars: Vec<Option<HashMap<String, f64>>> = vec![None; m];
        for l_idx in 0..m {
            let lk = &self.spec.links[l_idx];
            let f = self.link_flows[l_idx];
            if f.abs() < 1e-12 || lk.kind.as_deref() == Some("heat_transfer") {
                continue;
            }
            let (Some(&a), Some(&b)) = (
                self.id_to_idx.get(&lk.from_compartment),
                self.id_to_idx.get(&lk.to_compartment),
            ) else {
                continue;
            };
            let up_idx = if f > 0.0 { a } else { b };
            let delay_s = lk.delay_s.unwrap_or(0.0).max(0.0);
            let sampled = self
                .sample_delayed_upstream(l_idx, up_idx, delay_s, &old_scalars)
                .clone();
            link_up_scalars[l_idx] = Some(sampled);
            if delay_s > 1e-6 {
                let hist = &mut self.link_delay_hist[l_idx];
                hist.push_back((dt, old_scalars[up_idx].clone()));
                let mut total: f64 = hist.iter().map(|e| e.0).sum();
                while hist.len() > 1 {
                    let front_dt = hist.front().map(|e| e.0).unwrap_or(0.0);
                    if total - front_dt >= delay_s + dt {
                        total -= front_dt;
                        hist.pop_front();
                    } else {
                        break;
                    }
                }
            }
        }
        for i in 0..n {
            let c = &self.spec.compartments[i];
            if c.is_boundary {
                continue;
            }
            let q_eff = self.inventory[i].max(c.capacity * 0.05).max(1e-4);
            // Collect scalar keys relevant to this compartment
            let mut keys: Vec<String> = self.scalars[i].keys().cloned().collect();
            for k in c.scalar_sources.keys().chain(c.scalar_source_params.keys()) {
                if !keys.contains(k) {
                    keys.push(k.clone());
                }
            }
            for lk in &self.spec.links {
                if lk.kind.as_deref() == Some("heat_transfer")
                    && (lk.from_compartment == c.id || lk.to_compartment == c.id)
                {
                    let ex = lk.exchange_scalar.as_deref().unwrap_or("temp").to_string();
                    if !keys.contains(&ex) {
                        keys.push(ex);
                    }
                }
            }
            for k in &keys {
                let c_cur = old_scalars[i].get(k).copied().unwrap_or(0.0);
                let mut flux = c.scalar_sources.get(k).copied().unwrap_or(0.0);
                if let Some(pid) = c.scalar_source_params.get(k) {
                    flux += params.get(pid).copied().unwrap_or(0.0);
                }
                for l_idx in 0..m {
                    let lk = &self.spec.links[l_idx];
                    let f = self.link_flows[l_idx];
                    if f.abs() < 1e-12 {
                        continue;
                    }
                    let (Some(&a), Some(&b)) = (
                        self.id_to_idx.get(&lk.from_compartment),
                        self.id_to_idx.get(&lk.to_compartment),
                    ) else {
                        continue;
                    };
                    if lk.kind.as_deref() == Some("heat_transfer") {
                        let ex_key = lk.exchange_scalar.as_deref().unwrap_or("temp");
                        if k == ex_key {
                            if b == i {
                                flux += f;
                            } else if a == i {
                                flux -= f;
                            }
                        }
                        continue;
                    }
                    let up_map = link_up_scalars[l_idx].as_ref();
                    if b == i && f > 0.0 {
                        let c_up = up_map
                            .and_then(|u| u.get(k))
                            .or_else(|| old_scalars[a].get(k))
                            .copied()
                            .unwrap_or(c_cur);
                        flux += f * (c_up - c_cur);
                    } else if a == i && f < 0.0 {
                        let c_up = up_map
                            .and_then(|u| u.get(k))
                            .or_else(|| old_scalars[b].get(k))
                            .copied()
                            .unwrap_or(c_cur);
                        flux += (-f) * (c_up - c_cur);
                    }
                }
                let next_val = c_cur + (dt / q_eff) * flux;
                self.scalars[i].insert(k.clone(), next_val);
            }
        }

        // 4. Integrate compartment inventories & update potentials
        for i in 0..n {
            let c = &self.spec.compartments[i];
            if !c.is_boundary {
                let mut src = c.source_rate.unwrap_or(0.0);
                if let Some(sp) = c.source_param.as_deref() {
                    src += params.get(sp).copied().unwrap_or(0.0) * c.source_gain.unwrap_or(1.0);
                }
                let cap = c.capacity.max(1e-6);
                self.inventory[i] = (self.inventory[i] + (net_dq[i] + src) * dt).clamp(0.0, cap);
            }
            self.potential[i] = Self::eval_potential(c, self.inventory[i]);
        }

        // 5. Write back compartment & link telemetry to SceneIr params
        self.write_back_params(params, limits);
    }

    pub fn write_back_params(
        &self,
        params: &mut HashMap<String, f64>,
        limits: &HashMap<String, (f64, f64)>,
    ) {
        let mut set_clamped = |pid: &str, v: f64| {
            let (lo, hi) = limits.get(pid).copied().unwrap_or((f64::MIN, f64::MAX));
            params.insert(pid.to_string(), v.clamp(lo, hi));
        };
        for (i, c) in self.spec.compartments.iter().enumerate() {
            if let Some(pid) = c.inventory_param.as_deref() {
                set_clamped(pid, self.inventory[i]);
            }
            if let Some(pid) = c.potential_param.as_deref() {
                set_clamped(pid, self.potential[i]);
            }
            if let Some(pid) = c.level_param.as_deref() {
                set_clamped(
                    pid,
                    (self.inventory[i] / c.capacity.max(1e-6)).clamp(0.0, 1.0),
                );
            }
            for (sc_key, pid) in &c.scalar_params {
                if let Some(&val) = self.scalars[i].get(sc_key) {
                    set_clamped(pid, val);
                }
            }
        }
        for (l_idx, lk) in self.spec.links.iter().enumerate() {
            if let Some(pid) = lk.flow_param.as_deref() {
                set_clamped(pid, self.link_flows[l_idx]);
            }
        }
    }

    pub fn snapshot_maps(
        &self,
    ) -> (
        HashMap<String, f64>,
        HashMap<String, f64>,
        HashMap<String, f64>,
    ) {
        let mut flows = HashMap::with_capacity(self.spec.links.len());
        for (i, lk) in self.spec.links.iter().enumerate() {
            flows.insert(lk.id.clone(), self.link_flows[i]);
        }
        let mut pots = HashMap::with_capacity(self.spec.compartments.len());
        let mut lvls = HashMap::with_capacity(self.spec.compartments.len());
        for (i, c) in self.spec.compartments.iter().enumerate() {
            pots.insert(c.id.clone(), self.potential[i]);
            lvls.insert(
                c.id.clone(),
                (self.inventory[i] / c.capacity.max(1e-6)).clamp(0.0, 1.0),
            );
        }
        (flows, pots, lvls)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::{SimCompartmentSpec, SimFlowLinkSpec};

    #[test]
    fn branching_flows_share_inventory_and_headroom() {
        let spec: SimNetworkSpec = serde_json::from_value(serde_json::json!({
            "compartments": [
                {"id":"a","capacity":1,"initial_inventory":1},
                {"id":"b","capacity":1,"initial_inventory":0},
                {"id":"c","capacity":1,"initial_inventory":0}
            ],
            "links":[
                {"id":"ab","from_compartment":"a","to_compartment":"b","conductance":1000},
                {"id":"ca","from_compartment":"c","to_compartment":"a","conductance":1000}
            ]
        }))
        .unwrap();
        let mut net = NetworkRuntime::new(Some(spec));
        net.step(&mut HashMap::new(), &HashMap::new(), 0.016);
        for (actual, expected) in net.inventory.iter().zip([0.0, 0.5, 0.5]) {
            assert!((actual - expected).abs() < 1e-12);
        }
        net.inventory = vec![0.0, 1.0, 1.0];
        net.step(&mut HashMap::new(), &HashMap::new(), 0.016);
        for (actual, expected) in net.inventory.iter().zip([1.0, 0.5, 0.5]) {
            assert!((actual - expected).abs() < 1e-12);
        }
    }

    #[test]
    fn connected_compartments_conserve_mass_and_equilibrate() {
        let spec = SimNetworkSpec {
            compartments: vec![
                SimCompartmentSpec {
                    id: "a".into(),
                    label: None,
                    capacity: 100.0,
                    initial_inventory: 80.0,
                    potential_min: Some(0.0),
                    potential_max: Some(10.0),
                    gamma: Some(1.0),
                    is_boundary: false,
                    source_rate: None,
                    source_param: None,
                    source_gain: None,
                    scalars: HashMap::from([("temp".into(), 80.0)]),
                    scalar_sources: HashMap::new(),
                    scalar_source_params: HashMap::new(),
                    inventory_param: None,
                    potential_param: None,
                    level_param: None,
                    scalar_params: HashMap::new(),
                },
                SimCompartmentSpec {
                    id: "b".into(),
                    label: None,
                    capacity: 100.0,
                    initial_inventory: 20.0,
                    potential_min: Some(0.0),
                    potential_max: Some(10.0),
                    gamma: Some(1.0),
                    is_boundary: false,
                    source_rate: None,
                    source_param: None,
                    source_gain: None,
                    scalars: HashMap::from([("temp".into(), 20.0)]),
                    scalar_sources: HashMap::new(),
                    scalar_source_params: HashMap::new(),
                    inventory_param: None,
                    potential_param: None,
                    level_param: None,
                    scalar_params: HashMap::new(),
                },
            ],
            links: vec![SimFlowLinkSpec {
                id: "l1".into(),
                label: None,
                kind: None,
                exchange_scalar: None,
                from_compartment: "a".into(),
                to_compartment: "b".into(),
                conductance: 5.0,
                exponent: Some(1.0),
                opening_param: None,
                opening_scale: None,
                boost_param: None,
                boost_gain: None,
                elevation_delta: None,
                gravity_coeff: None,
                one_way: false,
                relief_threshold: None,
                delay_s: None,
                flow_param: None,
            }],
        };
        let mut net = NetworkRuntime::new(Some(spec));
        let (mut params, limits) = (HashMap::new(), HashMap::new());
        for _ in 0..400 {
            net.step(&mut params, &limits, 0.02);
        }
        let total = net.inventory[0] + net.inventory[1];
        assert!((total - 100.0).abs() < 1e-6, "Mass conserved: {total}");
        assert!((net.inventory[0] - 50.0).abs() < 0.25);
        assert!((net.inventory[1] - 50.0).abs() < 0.25);
        assert!(net.scalars[1]["temp"] > 50.0, "Hot scalar advected into B");
    }

    #[test]
    fn heat_transfer_exchanges_temp_without_mixing_mass_and_delay_holds_pulse() {
        let mut spec = SimNetworkSpec {
            compartments: vec![
                SimCompartmentSpec {
                    id: "hot".into(),
                    label: None,
                    capacity: 50.0,
                    initial_inventory: 50.0,
                    potential_min: None,
                    potential_max: None,
                    gamma: None,
                    is_boundary: false,
                    source_rate: None,
                    source_param: None,
                    source_gain: None,
                    scalars: HashMap::from([("temp".into(), 90.0)]),
                    scalar_sources: HashMap::new(),
                    scalar_source_params: HashMap::new(),
                    inventory_param: None,
                    potential_param: None,
                    level_param: None,
                    scalar_params: HashMap::new(),
                },
                SimCompartmentSpec {
                    id: "cold".into(),
                    label: None,
                    capacity: 50.0,
                    initial_inventory: 20.0,
                    potential_min: None,
                    potential_max: None,
                    gamma: None,
                    is_boundary: false,
                    source_rate: None,
                    source_param: None,
                    source_gain: None,
                    scalars: HashMap::from([("temp".into(), 20.0)]),
                    scalar_sources: HashMap::new(),
                    scalar_source_params: HashMap::new(),
                    inventory_param: None,
                    potential_param: None,
                    level_param: None,
                    scalar_params: HashMap::new(),
                },
            ],
            links: vec![SimFlowLinkSpec {
                id: "hx".into(),
                label: None,
                kind: Some("heat_transfer".into()),
                exchange_scalar: Some("temp".into()),
                from_compartment: "hot".into(),
                to_compartment: "cold".into(),
                conductance: 4.0,
                exponent: Some(1.0),
                opening_param: None,
                opening_scale: None,
                boost_param: None,
                boost_gain: None,
                elevation_delta: None,
                gravity_coeff: None,
                one_way: false,
                relief_threshold: None,
                delay_s: None,
                flow_param: None,
            }],
        };
        let mut net = NetworkRuntime::new(Some(spec.clone()));
        let (mut params, limits) = (HashMap::new(), HashMap::new());
        for _ in 0..100 {
            net.step(&mut params, &limits, 0.02);
        }
        assert!((net.inventory[0] - 50.0).abs() < 1e-6);
        assert!((net.inventory[1] - 20.0).abs() < 1e-6);
        assert!(net.scalars[0]["temp"] < 90.0 && net.scalars[1]["temp"] > 20.0);

        // Verify delay_s buffers concentration pulse
        spec.compartments[0].is_boundary = true;
        spec.compartments[0].scalars.insert("dye".into(), 0.0);
        spec.compartments[1].capacity = 250.0;
        spec.compartments[1].scalars.insert("dye".into(), 0.0);
        spec.links = vec![SimFlowLinkSpec {
            id: "pipe".into(),
            label: None,
            kind: Some("flow".into()),
            exchange_scalar: None,
            from_compartment: "hot".into(),
            to_compartment: "cold".into(),
            conductance: 3.0,
            exponent: Some(1.0),
            opening_param: None,
            opening_scale: None,
            boost_param: None,
            boost_gain: None,
            elevation_delta: None,
            gravity_coeff: None,
            one_way: true,
            relief_threshold: None,
            delay_s: Some(0.5),
            flow_param: None,
        }];
        let mut dnet = NetworkRuntime::new(Some(spec));
        dnet.step(&mut params, &limits, 0.05);
        dnet.scalars[0].insert("dye".into(), 100.0);
        for _ in 0..5 {
            dnet.step(&mut params, &limits, 0.05); // total 0.30s < 0.5s delay
        }
        let dye_early = dnet.scalars[1]["dye"];
        assert!(
            dye_early < 1e-6,
            "Delayed pulse must not arrive before 0.5s: {dye_early}"
        );
        for _ in 0..30 {
            dnet.step(&mut params, &limits, 0.05); // total 1.80s > 0.5s delay
        }
        assert!(dnet.scalars[1]["dye"] > 20.0);
    }
}
