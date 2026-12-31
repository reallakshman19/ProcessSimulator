//! Pure interpolation and easing curves shared across timeline tracks.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EaseKind {
    Linear,
    Step,
    Smoothstep,
    EaseInCubic,
    EaseOutCubic,
    EaseInOutCubic,
    SpringDamped,
}

/// Maps normalized progress `t` in `[0, 1]` through the requested curve.
pub fn apply_ease(kind: EaseKind, t_raw: f64) -> f64 {
    let t = t_raw.clamp(0.0, 1.0);
    match kind {
        EaseKind::Linear => t,
        EaseKind::Step => {
            if t >= 1.0 {
                1.0
            } else {
                0.0
            }
        }
        EaseKind::Smoothstep => t * t * (3.0 - 2.0 * t),
        EaseKind::EaseInCubic => t * t * t,
        EaseKind::EaseOutCubic => 1.0 - (1.0 - t).powi(3),
        EaseKind::EaseInOutCubic => {
            if t < 0.5 {
                4.0 * t * t * t
            } else {
                1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
            }
        }
        EaseKind::SpringDamped => {
            if t <= 0.0 {
                0.0
            } else if t >= 1.0 {
                1.0
            } else {
                // Underdamped critically tuned overshoot settling to 1.0.
                let decay = (-6.0 * t).exp();
                1.0 - decay * (10.0 * t).cos()
            }
        }
    }
}

pub fn lerp_f64(a: f64, b: f64, u: f64) -> f64 {
    a + (b - a) * u
}

pub fn lerp_vec3(a: [f64; 3], b: [f64; 3], u: f64) -> [f64; 3] {
    [
        lerp_f64(a[0], b[0], u),
        lerp_f64(a[1], b[1], u),
        lerp_f64(a[2], b[2], u),
    ]
}
