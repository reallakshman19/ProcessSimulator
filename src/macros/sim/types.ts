import type { AnnotationSpec, AudioCueSpec, ColliderSpec, EmitterSpec, ParamSpec, RuleSpec } from "../../contracts/ir";
import type { ImportDiagnostic } from "../../import/types";
import type { ExprNum } from "../geom/types";
export interface SimMacroInputSpec { type: "number" | "integer"; label?: string; unit: string; min?: number; max?: number; default: number; }
export interface SimMacroControlSpec { id: string; label: string; unit: string; value: ExprNum; min: ExprNum; max: ExprNum; step?: number; control: "slider" | "toggle"; }
export interface SimMacroStateSpec { id: string; label: string; unit: string; value: ExprNum; min: ExprNum; max: ExprNum; }
export interface SimSocketBindingSpec { kind: "emitter_at_socket" | "collider_from_part" | "drive_node" | "instrument_at_socket" | "audio_cue"; socket?: string; part?: string; config?: Record<string, unknown>; }
export type SimRuleTemplate = Omit<RuleSpec, "amplitude" | "frequency_hz"> & {
  amplitude?: ExprNum;
  frequency_hz?: ExprNum;
};
export interface MacroSimDef { schema_version: "macro-sim-v1"; macro_id: string; title: string; description?: string; required_sockets: string[]; inputs_schema?: Record<string, SimMacroInputSpec>; controls: SimMacroControlSpec[]; states: SimMacroStateSpec[]; rules: SimRuleTemplate[]; socket_bindings?: SimSocketBindingSpec[]; }
export interface MacroSimInstance { id: string; macro_id: string; inputs?: Record<string, number>; socket_map: Record<string, string>; part_map?: Record<string, string>; }
export interface NodeBindingPatch { nodeId: string; bindings: Record<string, unknown>; }
export interface CompiledSimOutput { ok: true; params: ParamSpec[]; rules: RuleSpec[]; emitters: EmitterSpec[]; colliders: ColliderSpec[]; annotations: AnnotationSpec[]; audio_cues: AudioCueSpec[]; nodeBindingPatches: NodeBindingPatch[]; diagnostics: ImportDiagnostic[]; }
export type CompiledSimResult = CompiledSimOutput | { ok: false; diagnostics: ImportDiagnostic[] };
