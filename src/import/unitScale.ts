import type { LengthUnit } from "../contracts/ir";

/** Exact SI metric conversion factors to meters (NIST SP 811 exact definitions). */
export const UNIT_TO_METERS: Record<LengthUnit, number> = {
  m: 1.0,
  cm: 0.01,
  mm: 0.001,
  in: 0.0254,
  ft: 0.3048,
};

export function unitScaleFactor(fromUnit: LengthUnit, toUnit: LengthUnit): number {
  return UNIT_TO_METERS[fromUnit] / UNIT_TO_METERS[toUnit];
}

/** AutoCAD DXF $INSUNITS code table (subset of documented AC1015+ codes). */
export const DXF_INSUNITS_MAP: Record<number, LengthUnit | null> = {
  0: null, // Unitless -> MUST fail closed unless user overrides explicitly
  1: "in",
  2: "ft",
  4: "mm",
  5: "cm",
  6: "m",
};
