//! Deterministic seeded particle system writing into a fixed-capacity Float32 slab.
//! Layout (stride = 8 floats): [x, y, z, vx, vy, phase_id, size, age].

use crate::ir::{ColliderSpec, EmitterSpec};
use std::collections::HashMap;

pub const PARTICLE_STRIDE: usize = 8;

#[derive(Debug, Clone)]
pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 {
                0x9E37_79B9_7F4A_7C15
            } else {
                seed
            },
        }
    }

    pub fn next_f64(&mut self) -> f64 {
        // xorshift64*
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        let out = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        ((out >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    pub fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.next_f64()
    }
}

#[derive(Debug, Clone)]
struct ParticleMeta {
    vz: f64,
    life_s: f64,
    gravity: [f64; 3],
    drag: f64,
    alive: bool,
}

#[derive(Debug, Clone)]
pub struct ParticleSystem {
    capacity: usize,
    slab: Vec<f32>,
    meta: Vec<ParticleMeta>,
    emit_accum: Vec<f64>,
    cursor: usize,
    active_count: usize,
    rng: Rng,
}

impl ParticleSystem {
    pub fn new(capacity: usize, emitter_count: usize, seed: u64) -> Self {
        Self {
            capacity,
            slab: vec![0.0; capacity * PARTICLE_STRIDE],
            meta: vec![
                ParticleMeta {
                    vz: 0.0,
                    life_s: 1.0,
                    gravity: [0.0, 0.0, 0.0],
                    drag: 0.0,
                    alive: false,
                };
                capacity
            ],
            emit_accum: vec![0.0; emitter_count],
            cursor: 0,
            active_count: 0,
            rng: Rng::new(seed),
        }
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn active_count(&self) -> usize {
        self.active_count
    }

    pub fn slab(&self) -> &[f32] {
        &self.slab
    }

    pub fn reset(&mut self, seed: u64) {
        self.slab.fill(0.0);
        for m in &mut self.meta {
            m.alive = false;
        }
        self.emit_accum.fill(0.0);
        self.cursor = 0;
        self.active_count = 0;
        self.rng = Rng::new(seed);
    }

    pub fn step(
        &mut self,
        emitters: &[EmitterSpec],
        colliders: &[ColliderSpec],
        params: &HashMap<String, f64>,
        dt: f64,
    ) {
        if self.capacity == 0 {
            return;
        }
        if self.emit_accum.len() != emitters.len() {
            self.emit_accum.resize(emitters.len(), 0.0);
        }

        // Drop excess whole spawns instead of overwriting the entire ring repeatedly.
        let mut budget = self.capacity;
        // 1. Spawn from emitters
        for (i, em) in emitters.iter().enumerate() {
            let rate_scale = em
                .rate_param
                .as_ref()
                .and_then(|k| params.get(k))
                .copied()
                .unwrap_or(1.0)
                .max(0.0);
            let speed_scale = em
                .speed_param
                .as_ref()
                .and_then(|k| params.get(k))
                .copied()
                .unwrap_or(1.0)
                .max(0.0);
            self.emit_accum[i] += em.rate_per_s * rate_scale * dt;
            let requested = self.emit_accum[i].max(0.0);
            let count = (requested.floor() as usize).min(budget);
            budget -= count;
            self.emit_accum[i] = if requested.is_finite() {
                requested.fract()
            } else {
                0.0
            };
            for _ in 0..count {
                self.spawn_one(em, speed_scale);
            }
        }

        // 2. Integrate + collide + retire
        let mut active = 0usize;
        for i in 0..self.capacity {
            if !self.meta[i].alive {
                continue;
            }
            let base = i * PARTICLE_STRIDE;
            let age = self.slab[base + 7] as f64 + dt;
            if age >= self.meta[i].life_s {
                self.meta[i].alive = false;
                self.slab[base + 6] = 0.0; // size 0 hides slot cleanly in GPU shader
                continue;
            }
            let drag_factor = (1.0 - self.meta[i].drag * dt).max(0.0);
            let g = self.meta[i].gravity;

            let mut vx = (self.slab[base + 3] as f64 + g[0] * dt) * drag_factor;
            let mut vy = (self.slab[base + 4] as f64 + g[1] * dt) * drag_factor;
            let mut vz = (self.meta[i].vz + g[2] * dt) * drag_factor;

            let mut x = self.slab[base] as f64 + vx * dt;
            let mut y = self.slab[base + 1] as f64 + vy * dt;
            let mut z = self.slab[base + 2] as f64 + vz * dt;

            let mut killed = false;
            for col in colliders {
                match col.kind.as_str() {
                    "box_bounce" => {
                        let dx = x - col.center[0];
                        let dy = y - col.center[1];
                        let dz = z - col.center[2];
                        if dx.abs() <= col.half_extents[0]
                            && dy.abs() <= col.half_extents[1]
                            && dz.abs() <= col.half_extents[2]
                        {
                            let px = col.half_extents[0] - dx.abs();
                            let py = col.half_extents[1] - dy.abs();
                            let pz = col.half_extents[2] - dz.abs();
                            if px <= py && px <= pz {
                                let sgn = if dx >= 0.0 { 1.0 } else { -1.0 };
                                x = col.center[0] + sgn * col.half_extents[0];
                                vx = -vx * col.restitution;
                            } else if py <= pz {
                                let sgn = if dy >= 0.0 { 1.0 } else { -1.0 };
                                y = col.center[1] + sgn * col.half_extents[1];
                                vy = -vy * col.restitution;
                            } else {
                                let sgn = if dz >= 0.0 { 1.0 } else { -1.0 };
                                z = col.center[2] + sgn * col.half_extents[2];
                                vz = -vz * col.restitution;
                            }
                        }
                    }
                    "floor_plane" => {
                        let yf = col.y_floor.unwrap_or(col.center[1]);
                        if y < yf {
                            y = yf;
                            vy = -vy * col.restitution;
                        }
                    }
                    "baffle_deflect" => {
                        let dx = x - col.center[0];
                        let dy = y - col.center[1];
                        let dz = z - col.center[2];
                        if dx.abs() <= col.half_extents[0]
                            && dy.abs() <= col.half_extents[1]
                            && dz.abs() <= col.half_extents[2]
                        {
                            let px = col.half_extents[0] - dx.abs();
                            let py = col.half_extents[1] - dy.abs();
                            let pz = col.half_extents[2] - dz.abs();
                            let spd = (vx * vx + vy * vy + vz * vz).sqrt().max(0.2);
                            if px <= py && px <= pz {
                                let sgn = if dx >= 0.0 { 1.0 } else { -1.0 };
                                x = col.center[0] + sgn * col.half_extents[0];
                                vx = -vx * col.restitution * 0.25;
                                let sy = if dy >= 0.0 { 1.0 } else { -1.0 };
                                let sz = if dz >= 0.0 { 1.0 } else { -1.0 };
                                vy += sy * spd * (0.45 + col.restitution * 0.5);
                                vz += sz * spd * 0.2 * col.restitution;
                            } else if py <= pz {
                                let sgn = if dy >= 0.0 { 1.0 } else { -1.0 };
                                y = col.center[1] + sgn * col.half_extents[1];
                                vy = -vy * col.restitution * 0.35;
                                vx += 0.35 * spd;
                            } else {
                                let sgn = if dz >= 0.0 { 1.0 } else { -1.0 };
                                z = col.center[2] + sgn * col.half_extents[2];
                                vz = -vz * col.restitution * 0.35;
                            }
                        }
                    }
                    "cylinder_contain" => {
                        let hx = col.half_extents[0].max(1e-4);
                        if x < col.center[0] - hx {
                            x = col.center[0] - hx;
                            if vx < 0.0 {
                                vx = -vx * col.restitution;
                            }
                        } else if x > col.center[0] + hx {
                            x = col.center[0] + hx;
                            if vx > 0.0 {
                                vx = -vx * col.restitution;
                            }
                        }
                        let dy = y - col.center[1];
                        let dz = z - col.center[2];
                        let r_max = col.half_extents[1].max(1e-4);
                        let r = dy.hypot(dz);
                        if r > r_max {
                            let ny = dy / r;
                            let nz = dz / r;
                            y = col.center[1] + ny * r_max;
                            z = col.center[2] + nz * r_max;
                            let v_dot = vy * ny + vz * nz;
                            if v_dot > 0.0 {
                                let scale = 1.0 + col.restitution;
                                vy -= scale * v_dot * ny;
                                vz -= scale * v_dot * nz;
                            }
                        }
                    }
                    "kill_outside" => {
                        if (x - col.center[0]).abs() > col.half_extents[0]
                            || (y - col.center[1]).abs() > col.half_extents[1]
                            || (z - col.center[2]).abs() > col.half_extents[2]
                        {
                            killed = true;
                            break;
                        }
                    }
                    _ => {}
                }
            }

            if killed {
                self.meta[i].alive = false;
                self.slab[base + 6] = 0.0;
                continue;
            }

            self.slab[base] = x as f32;
            self.slab[base + 1] = y as f32;
            self.slab[base + 2] = z as f32;
            self.slab[base + 3] = vx as f32;
            self.slab[base + 4] = vy as f32;
            self.slab[base + 7] = age as f32;
            self.meta[i].vz = vz;
            active += 1;
        }
        self.active_count = active;
    }

    fn spawn_one(&mut self, em: &EmitterSpec, speed_scale: f64) {
        let idx = self.cursor % self.capacity;
        self.cursor = (self.cursor + 1) % self.capacity;
        let jit = em.jitter.unwrap_or([0.0, 0.0, 0.0]);
        let x = em.origin[0] + self.rng.range(-jit[0], jit[0]);
        let y = em.origin[1] + self.rng.range(-jit[1], jit[1]);
        let z = em.origin[2] + self.rng.range(-jit[2], jit[2]);

        let dir_len = (em.direction[0].powi(2) + em.direction[1].powi(2) + em.direction[2].powi(2))
            .sqrt()
            .max(1e-9);
        let spread_rad = em.spread_deg.to_radians() * 0.5;
        let jx = self.rng.range(-spread_rad, spread_rad);
        let jy = self.rng.range(-spread_rad, spread_rad);
        let jz = self.rng.range(-spread_rad, spread_rad);

        let mut dx = em.direction[0] / dir_len + jx;
        let mut dy = em.direction[1] / dir_len + jy;
        let mut dz = em.direction[2] / dir_len + jz;
        let dnorm = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-9);
        dx /= dnorm;
        dy /= dnorm;
        dz /= dnorm;

        let speed = self.rng.range(em.speed_min, em.speed_max.max(em.speed_min)) * speed_scale;
        let base = idx * PARTICLE_STRIDE;
        self.slab[base] = x as f32;
        self.slab[base + 1] = y as f32;
        self.slab[base + 2] = z as f32;
        self.slab[base + 3] = (dx * speed) as f32;
        self.slab[base + 4] = (dy * speed) as f32;
        self.slab[base + 5] = em.phase_id as f32;
        self.slab[base + 6] = em.size as f32;
        self.slab[base + 7] = 0.0;

        self.meta[idx] = ParticleMeta {
            vz: dz * speed,
            life_s: em.life_s,
            gravity: em.gravity,
            drag: em.drag,
            alive: true,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn baffle_deflect_and_cylinder_contain_keep_particles_bounded() {
        let mut sys = ParticleSystem::new(16, 1, 42);
        let emitters = vec![EmitterSpec {
            id: "em".to_string(),
            origin: [-2.0, 0.0, 0.0],
            jitter: None,
            direction: [1.0, 0.0, 0.0],
            spread_deg: 2.0,
            speed_min: 4.0,
            speed_max: 4.0,
            rate_per_s: 200.0,
            life_s: 3.0,
            size: 0.1,
            phase_id: 0,
            color: "#38bdf8".to_string(),
            gravity: [0.0, -1.0, 0.0],
            drag: 0.0,
            rate_param: None,
            speed_param: None,
            style: Some("droplet".to_string()),
            glow: None,
        }];
        let colliders = vec![
            ColliderSpec {
                id: "baffle".to_string(),
                kind: "baffle_deflect".to_string(),
                center: [-1.5, 0.0, 0.0],
                half_extents: [0.15, 0.8, 0.8],
                restitution: 0.4,
                y_floor: None,
            },
            ColliderSpec {
                id: "drum".to_string(),
                kind: "cylinder_contain".to_string(),
                center: [0.0, 0.0, 0.0],
                half_extents: [3.0, 1.0, 1.0],
                restitution: 0.25,
                y_floor: None,
            },
        ];
        let params = HashMap::new();
        for _ in 0..80 {
            sys.step(&emitters, &colliders, &params, 0.016);
        }
        assert!(sys.active_count() > 0);
        let mut max_r = 0.0_f64;
        for i in 0..sys.capacity() {
            let b = i * PARTICLE_STRIDE;
            if sys.slab()[b + 6] > 0.0 {
                let y = sys.slab()[b + 1] as f64;
                let z = sys.slab()[b + 2] as f64;
                max_r = max_r.max(y.hypot(z));
            }
        }
        assert!(max_r <= 1.001, "particle escaped drum radius: {max_r}");
    }
}
