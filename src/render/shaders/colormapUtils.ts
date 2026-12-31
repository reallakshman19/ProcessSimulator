export interface ScalarColormapStop {
  t: number;
  hex: string;
}

export interface ScalarColormapDef {
  id?: string;
  label: string;
  unit?: string;
  minDefault?: number;
  maxDefault?: number;
  stops: ScalarColormapStop[];
}

export const BUILTIN_COLORMAPS: Record<string, ScalarColormapDef> = {
  thermal: {
    id: "thermal",
    label: "Thermal (Blue → Red)",
    unit: "°C",
    minDefault: 10,
    maxDefault: 120,
    stops: [
      { t: 0.0, hex: "#1d4ed8" },
      { t: 0.28, hex: "#06b6d4" },
      { t: 0.55, hex: "#10b981" },
      { t: 0.78, hex: "#f59e0b" },
      { t: 1.0, hex: "#ef4444" },
    ],
  },
  viridis: {
    id: "viridis",
    label: "Viridis (Perceptual)",
    minDefault: 0,
    maxDefault: 1,
    stops: [
      { t: 0.0, hex: "#440154" },
      { t: 0.25, hex: "#3b528b" },
      { t: 0.5, hex: "#21918c" },
      { t: 0.75, hex: "#5ec962" },
      { t: 1.0, hex: "#fde725" },
    ],
  },
  pressure: {
    id: "pressure",
    label: "Pressure (Sky → Magenta)",
    unit: "bar",
    minDefault: 0,
    maxDefault: 20,
    stops: [
      { t: 0.0, hex: "#0ea5e9" },
      { t: 0.45, hex: "#6366f1" },
      { t: 0.75, hex: "#ec4899" },
      { t: 1.0, hex: "#ef4444" },
    ],
  },
  turbidity: {
    id: "turbidity",
    label: "Water Clarity / Turbidity",
    unit: "NTU",
    minDefault: 0,
    maxDefault: 50,
    stops: [
      { t: 0.0, hex: "#0284c7" },
      { t: 0.35, hex: "#14b8a6" },
      { t: 0.7, hex: "#a16207" },
      { t: 1.0, hex: "#78350f" },
    ],
  },
  coolwarm: {
    id: "coolwarm",
    label: "Cool ↔ Warm Diverging",
    minDefault: -1,
    maxDefault: 1,
    stops: [
      { t: 0.0, hex: "#2563eb" },
      { t: 0.5, hex: "#e2e8f0" },
      { t: 1.0, hex: "#dc2626" },
    ],
  },
  airflow: {
    id: "airflow",
    label: "Airflow / Smoke Density",
    minDefault: 0,
    maxDefault: 1,
    stops: [
      { t: 0.0, hex: "#0f172a" },
      { t: 0.5, hex: "#64748b" },
      { t: 1.0, hex: "#f8fafc" },
    ],
  },
};

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = typeof hex === "string" ? hex.trim().replace(/^#/, "") : "";
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  return [0.5, 0.5, 0.5];
}

export function resolveColormapDef(
  nameOrDef?: string | ScalarColormapDef,
  customMaps?: Record<string, ScalarColormapDef>,
): ScalarColormapDef {
  if (nameOrDef && typeof nameOrDef === "object" && Array.isArray(nameOrDef.stops) && nameOrDef.stops.length > 0) {
    return nameOrDef;
  }
  if (typeof nameOrDef === "string") {
    if (customMaps?.[nameOrDef]) return customMaps[nameOrDef];
    if (BUILTIN_COLORMAPS[nameOrDef]) return BUILTIN_COLORMAPS[nameOrDef];
  }
  return BUILTIN_COLORMAPS.thermal;
}

export function sampleColormapStops(stops: ScalarColormapStop[], tRaw: number): [number, number, number] {
  if (!stops.length) return [0.5, 0.5, 0.5];
  const sorted = stops.length > 1 ? [...stops].sort((a, b) => a.t - b.t) : stops;
  const t = Number.isFinite(tRaw) ? Math.max(0, Math.min(1, tRaw)) : 0;
  if (t <= sorted[0].t || sorted.length === 1) return hexToRgb01(sorted[0].hex);
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return hexToRgb01(last.hex);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = Math.max(b.t - a.t, 1e-6);
      const u = (t - a.t) / span;
      const ca = hexToRgb01(a.hex), cb = hexToRgb01(b.hex);
      return [
        ca[0] + (cb[0] - ca[0]) * u,
        ca[1] + (cb[1] - ca[1]) * u,
        ca[2] + (cb[2] - ca[2]) * u,
      ];
    }
  }
  return hexToRgb01(last.hex);
}

export function sampleScalarFieldRgb(
  value: number,
  min: number,
  max: number,
  colormapNameOrDef?: string | ScalarColormapDef,
  customMaps?: Record<string, ScalarColormapDef>,
): [number, number, number] {
  const def = resolveColormapDef(colormapNameOrDef, customMaps);
  const lo = Number.isFinite(min) ? min : (def.minDefault ?? 0);
  const hi = Number.isFinite(max) ? max : (def.maxDefault ?? 1);
  const norm = Math.max(0, Math.min(1, (value - lo) / Math.max(hi - lo, 1e-6)));
  return sampleColormapStops(def.stops, norm);
}
