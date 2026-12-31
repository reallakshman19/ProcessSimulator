use crate::easing::{apply_ease, lerp_f64, lerp_vec3};
use crate::ir::{KeyframeValue, TrackSpec};
pub fn eval_scalar_track(track: &TrackSpec, t: f64) -> Option<f64> {
    let kfs = &track.keyframes;
    if kfs.is_empty() {
        return None;
    }
    let first = match kfs[0].v {
        KeyframeValue::Scalar(v) => v,
        _ => return None,
    };
    if t <= kfs[0].t || kfs.len() == 1 {
        return Some(first);
    }
    let last_idx = kfs.len() - 1;
    if t >= kfs[last_idx].t {
        return match kfs[last_idx].v {
            KeyframeValue::Scalar(v) => Some(v),
            _ => None,
        };
    }
    let (mut lo, mut hi) = (0usize, last_idx);
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if kfs[mid].t <= t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let a = match kfs[lo].v {
        KeyframeValue::Scalar(v) => v,
        _ => return None,
    };
    let b = match kfs[hi].v {
        KeyframeValue::Scalar(v) => v,
        _ => return None,
    };
    Some(lerp_f64(
        a,
        b,
        apply_ease(
            kfs[hi].ease,
            (t - kfs[lo].t) / (kfs[hi].t - kfs[lo].t).max(1e-9),
        ),
    ))
}
pub fn eval_vec3_track(track: &TrackSpec, t: f64) -> Option<[f64; 3]> {
    let kfs = &track.keyframes;
    if kfs.is_empty() {
        return None;
    }
    let first = match kfs[0].v {
        KeyframeValue::Vec3(v) => v,
        _ => return None,
    };
    if t <= kfs[0].t || kfs.len() == 1 {
        return Some(first);
    }
    let last_idx = kfs.len() - 1;
    if t >= kfs[last_idx].t {
        return match kfs[last_idx].v {
            KeyframeValue::Vec3(v) => Some(v),
            _ => None,
        };
    }
    let (mut lo, mut hi) = (0usize, last_idx);
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if kfs[mid].t <= t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let a = match kfs[lo].v {
        KeyframeValue::Vec3(v) => v,
        _ => return None,
    };
    let b = match kfs[hi].v {
        KeyframeValue::Vec3(v) => v,
        _ => return None,
    };
    Some(lerp_vec3(
        a,
        b,
        apply_ease(
            kfs[hi].ease,
            (t - kfs[lo].t) / (kfs[hi].t - kfs[lo].t).max(1e-9),
        ),
    ))
}
fn cr(p0: f64, p1: f64, p2: f64, p3: f64, u: f64) -> f64 {
    let u2 = u * u;
    let u3 = u2 * u;
    0.5 * ((2.0 * p1)
        + (-p0 + p2) * u
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * u3)
}
pub fn eval_vec3_catmull_rom_track(track: &TrackSpec, t: f64) -> Option<[f64; 3]> {
    let kfs = &track.keyframes;
    if kfs.len() < 3 {
        return eval_vec3_track(track, t);
    }
    let first = match kfs[0].v {
        KeyframeValue::Vec3(v) => v,
        _ => return None,
    };
    if t <= kfs[0].t {
        return Some(first);
    }
    let last_idx = kfs.len() - 1;
    if t >= kfs[last_idx].t {
        return match kfs[last_idx].v {
            KeyframeValue::Vec3(v) => Some(v),
            _ => None,
        };
    }
    let (mut lo, mut hi) = (0usize, last_idx);
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if kfs[mid].t <= t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let gv = |idx: usize| match kfs[idx].v {
        KeyframeValue::Vec3(v) => Some(v),
        _ => None,
    };
    let (p0, p1, p2, p3) = (
        gv(lo.saturating_sub(1))?,
        gv(lo)?,
        gv(hi)?,
        gv((hi + 1).min(last_idx))?,
    );
    let u = apply_ease(
        kfs[hi].ease,
        (t - kfs[lo].t) / (kfs[hi].t - kfs[lo].t).max(1e-9),
    );
    Some([
        cr(p0[0], p1[0], p2[0], p3[0], u),
        cr(p0[1], p1[1], p2[1], p3[1], u),
        cr(p0[2], p1[2], p2[2], p3[2], u),
    ])
}
