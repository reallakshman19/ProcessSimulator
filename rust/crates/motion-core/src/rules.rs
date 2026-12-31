use crate::expr::eval_expr;
use crate::ir::RuleSpec;
use std::collections::HashMap;
use std::f64::consts::TAU;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HysteresisState {
    Low = 0,
    Rising = 1,
    High = 2,
    Falling = 3,
}

#[derive(Debug, Clone)]
pub struct RuleRuntime {
    pub state: HysteresisState,
    pub output_val: f64,
    pub pid_integral: f64,
    pub pid_prev_err: f64,
    pub pid_initialized: bool,
}

impl Default for RuleRuntime {
    fn default() -> Self {
        Self {
            state: HysteresisState::Low,
            output_val: 0.0,
            pid_integral: 0.0,
            pid_prev_err: 0.0,
            pid_initialized: false,
        }
    }
}

pub fn eval_table_1d(points: &[[f64; 2]], x: f64) -> f64 {
    if points.is_empty() {
        return 0.0;
    }
    if x <= points[0][0] || points.len() == 1 {
        return points[0][1];
    }
    let last = points.len() - 1;
    if x >= points[last][0] {
        return points[last][1];
    }
    let (mut lo, mut hi) = (0usize, last);
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if points[mid][0] <= x {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    points[lo][1]
        + (points[hi][1] - points[lo][1])
            * ((x - points[lo][0]) / (points[hi][0] - points[lo][0]).max(1e-12))
}

pub fn step_rules(
    rules: &[RuleSpec],
    overrides: &HashMap<String, f64>,
    runtimes: &mut [RuleRuntime],
    params: &mut HashMap<String, f64>,
    limits: &HashMap<String, (f64, f64)>,
    sim_time_s: f64,
    dt: f64,
    sun_azimuth_deg: f64,
    sun_elevation_deg: f64,
) {
    for (rule, rt) in rules.iter().zip(runtimes.iter_mut()) {
        // Manual mode freezes the controller, including its integral term.
        if overrides.contains_key(&rule.output_param) {
            continue;
        }
        match rule.kind.as_str() {
            "threshold_hysteresis" => {
                let x = rule
                    .input_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let hi = rule.set_high.unwrap_or(1.0);
                let lo = rule.reset_low.unwrap_or(0.0);
                let ot = rule.open_time_s.unwrap_or(0.2).max(1e-4);
                let ct = rule.close_time_s.unwrap_or(0.4).max(1e-4);
                match rt.state {
                    HysteresisState::Low => {
                        if x >= hi {
                            rt.state = HysteresisState::Rising;
                        }
                    }
                    HysteresisState::Rising => {
                        rt.output_val = (rt.output_val + dt / ot).min(1.0);
                        if rt.output_val >= 1.0 {
                            rt.state = HysteresisState::High;
                        }
                    }
                    HysteresisState::High => {
                        rt.output_val = 1.0;
                        if x <= lo {
                            rt.state = HysteresisState::Falling;
                        }
                    }
                    HysteresisState::Falling => {
                        rt.output_val = (rt.output_val - dt / ct).max(0.0);
                        if rt.output_val <= 0.0 {
                            rt.state = HysteresisState::Low;
                        }
                    }
                }
                params.insert(rule.output_param.clone(), rt.output_val);
                if let Some(sp) = &rule.state_param {
                    params.insert(sp.clone(), rt.state as u8 as f64);
                }
            }
            "linear_map" => {
                let x = rule
                    .input_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let imin = rule.in_min.unwrap_or(0.0);
                let imax = rule.in_max.unwrap_or(1.0);
                let omin = rule.out_min.unwrap_or(0.0);
                let omax = rule.out_max.unwrap_or(1.0);
                let span = imax - imin;
                let u = if span.abs() < 1e-9 {
                    0.0
                } else {
                    ((x - imin) / span).clamp(0.0, 1.0)
                };
                params.insert(rule.output_param.clone(), omin + (omax - omin) * u);
            }
            "clamp" => {
                let x = rule
                    .input_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                params.insert(
                    rule.output_param.clone(),
                    x.clamp(rule.out_min.unwrap_or(0.0), rule.out_max.unwrap_or(1.0)),
                );
            }
            "sine_wave" => {
                params.insert(
                    rule.output_param.clone(),
                    rule.bias.unwrap_or(0.0)
                        + rule.amplitude.unwrap_or(1.0)
                            * (TAU * rule.frequency_hz.unwrap_or(0.5) * sim_time_s).sin(),
                );
            }
            "integrator_balance" => {
                let i = rule
                    .inlet_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let o = rule
                    .outlet_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let r = rule
                    .relief_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let cur = params.get(&rule.output_param).copied().unwrap_or(0.0);
                let (lo, hi) = limits
                    .get(&rule.output_param)
                    .copied()
                    .unwrap_or((f64::MIN, f64::MAX));
                params.insert(
                    rule.output_param.clone(),
                    (cur + rule.gain.unwrap_or(1.0) * (i - o - r) * dt).clamp(lo, hi),
                );
            }
            "pid" => {
                let pv = rule
                    .input_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or(0.0);
                let sp = rule
                    .setpoint_param
                    .as_ref()
                    .and_then(|k| params.get(k))
                    .copied()
                    .unwrap_or_else(|| rule.setpoint.unwrap_or(0.5));
                let raw_err = if rule.reverse_acting.unwrap_or(false) {
                    pv - sp
                } else {
                    sp - pv
                };
                let kp = rule.kp.unwrap_or(1.0);
                let ki = rule.ki.unwrap_or(0.2);
                let kd = rule.kd.unwrap_or(0.0);
                let bias = rule.bias.unwrap_or(0.5);
                let (p_lo, p_hi) = limits
                    .get(&rule.output_param)
                    .copied()
                    .unwrap_or((0.0, 1.0));
                let out_min = rule.out_min.unwrap_or(p_lo);
                let out_max = rule.out_max.unwrap_or(p_hi);
                let deriv = if rt.pid_initialized && dt > 1e-6 {
                    (raw_err - rt.pid_prev_err) / dt
                } else {
                    0.0
                };
                let next_int = rt.pid_integral + raw_err * dt;
                let u_raw = bias + kp * raw_err + ki * next_int + kd * deriv;
                let u_clamped = u_raw.clamp(out_min, out_max);
                // Anti-windup: commit integral only if unsaturated or driving back inside bounds
                if (u_raw >= out_min && u_raw <= out_max)
                    || (u_raw > out_max && raw_err < 0.0)
                    || (u_raw < out_min && raw_err > 0.0)
                {
                    rt.pid_integral = next_int;
                }
                rt.pid_prev_err = raw_err;
                rt.pid_initialized = true;
                rt.output_val = u_clamped;
                params.insert(rule.output_param.clone(), u_clamped);
            }
            "expr" => {
                if let Some(ex) = &rule.expression {
                    let sun_factor = sun_elevation_deg.to_radians().sin().clamp(0.0, 1.0);
                    let mut env = params.clone();
                    env.insert("sim_time_s".to_string(), sim_time_s);
                    env.insert("dt".to_string(), dt);
                    env.insert("sun_factor".to_string(), sun_factor);
                    env.insert("sun_elevation_deg".to_string(), sun_elevation_deg);
                    env.insert("sun_azimuth_deg".to_string(), sun_azimuth_deg);
                    if let Ok(v) = eval_expr(ex, &env) {
                        let (lo, hi) = limits
                            .get(&rule.output_param)
                            .copied()
                            .unwrap_or((f64::MIN, f64::MAX));
                        params.insert(rule.output_param.clone(), v.clamp(lo, hi));
                    }
                }
            }
            "table_1d" => {
                if let Some(pts) = &rule.points {
                    let x = rule
                        .input_param
                        .as_ref()
                        .and_then(|k| params.get(k))
                        .copied()
                        .unwrap_or(0.0);
                    let (lo, hi) = limits
                        .get(&rule.output_param)
                        .copied()
                        .unwrap_or((f64::MIN, f64::MAX));
                    params.insert(
                        rule.output_param.clone(),
                        eval_table_1d(pts, x).clamp(lo, hi),
                    );
                }
            }
            _ => {}
        }
    }
}
