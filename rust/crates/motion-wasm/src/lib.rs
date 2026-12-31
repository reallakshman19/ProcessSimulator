use motion_core::MotionEngine;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct WasmMotionEngine {
    inner: MotionEngine,
}

#[wasm_bindgen]
impl WasmMotionEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(scene_json: &str) -> Result<WasmMotionEngine, JsValue> {
        let inner = MotionEngine::from_json(scene_json).map_err(|e| JsValue::from_str(&e))?;
        Ok(Self { inner })
    }
    pub fn step_json(&mut self, dt_s: f64) -> String {
        serde_json::to_string(&self.inner.step(dt_s)).unwrap_or_else(|_| {
            r#"{"schema_version":"engine-frame-v1","status":"HALTED_INVALID"}"#.to_string()
        })
    }
    pub fn seek(&mut self, time_s: f64) {
        self.inner.seek(time_s);
    }
    pub fn reset(&mut self) {
        self.inner.reset();
    }
    pub fn set_param_override(&mut self, id: &str, value: f64) {
        self.inner.set_param_override(id, value);
    }
    pub fn clear_param_override(&mut self, id: &str) {
        self.inner.clear_param_override(id);
    }
    pub fn set_explode_override(&mut self, value: f64) {
        if value.is_nan() {
            self.inner.set_explode_override(None);
        } else {
            self.inner.set_explode_override(Some(value));
        }
    }
    pub fn copy_particle_slab(&self) -> Vec<f32> {
        self.inner.particle_slab().to_vec()
    }
    pub fn copy_node_slab(&self) -> Vec<f32> {
        self.inner.node_slab().to_vec()
    }
    pub fn node_slot_ids_json(&self) -> String {
        serde_json::to_string(&self.inner.node_slot_ids()).unwrap_or_else(|_| "[]".to_string())
    }
}
