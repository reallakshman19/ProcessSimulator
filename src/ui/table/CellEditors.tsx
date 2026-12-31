import { useEffect, useRef, useState } from "react";
import { CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type SceneIr, type Vec3 } from "../../contracts/ir";
import type { TableColumnDef } from "./tableSchema";

interface CellEditorProps {
  col: TableColumnDef;
  value: unknown;
  scene: SceneIr;
  testId?: string;
  onCommit: (val: unknown) => void;
}

function TextOrNumberCell({
  col,
  value,
  testId,
  onCommit,
}: {
  col: TableColumnDef;
  value: unknown;
  testId?: string;
  onCommit: (val: unknown) => void;
}) {
  const isNum = col.type === "number" || col.type === "integer";
  const fmt = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  const [draft, setDraft] = useState(() => fmt(value));
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setDraft(fmt(value));
  }, [value]);

  const tryCommit = () => {
    if (isNum) {
      if (draft.trim() === "") {
        if (col.nullable) {
          if (value !== undefined) onCommit(undefined);
        } else {
          setDraft(fmt(value));
        }
        return;
      }
      const parsed = Number(draft);
      if (!Number.isFinite(parsed)) {
        setDraft(fmt(value));
        return;
      }
      const clamped = col.min !== undefined && parsed < col.min ? col.min : col.max !== undefined && parsed > col.max ? col.max : parsed;
      const finalNum = col.type === "integer" ? Math.round(clamped) : clamped;
      if (finalNum !== value) onCommit(finalNum);
      return;
    }
    const nextStr = draft;
    if (nextStr === "" && col.nullable) {
      if (value !== undefined) onCommit(undefined);
      return;
    }
    if (nextStr !== fmt(value)) onCommit(nextStr);
  };

  return (
    <input
      data-testid={testId}
      type={isNum ? "number" : "text"}
      step={col.step ?? (col.type === "integer" ? 1 : "any")}
      min={col.min}
      max={col.max}
      value={draft}
      placeholder={col.nullable ? "—" : ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (skipBlurRef.current) {
          skipBlurRef.current = false;
          return;
        }
        tryCommit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          skipBlurRef.current = true;
          tryCommit();
          (e.target as HTMLInputElement).blur();
        } else if (e.key === "Escape") {
          skipBlurRef.current = true;
          setDraft(fmt(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="w-full rounded border border-slate-700/80 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-100 focus:border-sky-400 focus:outline-none"
    />
  );
}

function TupleNumCell({
  dims,
  value,
  nullable,
  testId,
  onCommit,
}: {
  dims: 2 | 3;
  value: unknown;
  nullable?: boolean;
  testId?: string;
  onCommit: (val: unknown) => void;
}) {
  const arr = Array.isArray(value) ? value.map((v) => Number(v) || 0) : new Array(dims).fill(0);
  const [drafts, setDrafts] = useState<string[]>(() => (Array.isArray(value) ? arr.slice(0, dims).map(String) : new Array(dims).fill("")));
  const skipBlurRef = useRef(false);

  useEffect(() => {
    const src = Array.isArray(value) ? value : null;
    setDrafts(src ? src.slice(0, dims).map((n) => String(n)) : new Array(dims).fill(""));
  }, [value, dims]);

  const commitIdx = (idx: number, rawStr: string) => {
    const curArr = Array.isArray(value) ? value : null;
    if (!rawStr.trim() && nullable && drafts.every((s) => !s.trim())) {
      if (curArr !== null) onCommit(undefined);
      return;
    }
    const base = curArr ? [...curArr].map((v) => Number(v) || 0) : new Array(dims).fill(0);
    const num = Number(rawStr);
    if (!Number.isFinite(num)) {
      setDrafts(curArr ? curArr.slice(0, dims).map(String) : new Array(dims).fill(""));
      return;
    }
    if (curArr !== null && base[idx] === num) return;
    base[idx] = num;
    onCommit(base.slice(0, dims) as Vec3);
  };

  const axes = dims === 3 ? ["x", "y", "z"] : ["u", "v"];
  return (
    <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${dims}, minmax(0, 1fr))` }}>
      {axes.map((ax, i) => (
        <input
          key={ax}
          data-testid={testId ? `${testId}-${ax}` : undefined}
          type="number"
          step="any"
          title={ax.toUpperCase()}
          value={drafts[i] ?? ""}
          placeholder={nullable ? ax : "0"}
          onChange={(e) => {
            const cp = [...drafts];
            cp[i] = e.target.value;
            setDrafts(cp);
          }}
          onBlur={(e) => {
            if (skipBlurRef.current) {
              skipBlurRef.current = false;
              return;
            }
            commitIdx(i, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              skipBlurRef.current = true;
              commitIdx(i, drafts[i] ?? "0");
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Escape") {
              skipBlurRef.current = true;
              const src = Array.isArray(value) ? value : null;
              setDrafts(src ? src.slice(0, dims).map(String) : new Array(dims).fill(""));
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="w-full rounded border border-slate-700/80 bg-slate-950/80 px-1 py-0.5 font-mono text-[10px] text-slate-100 focus:border-sky-400 focus:outline-none"
        />
      ))}
    </div>
  );
}

function TagChipsCell({ value, onCommit }: { value: unknown; onCommit: (val: unknown) => void }) {
  const tags = Array.isArray(value) ? (value as string[]) : [];
  const [adding, setAdding] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tg, i) => (
        <span key={`${tg}_${i}`} className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-200 border border-slate-700">
          <span>{tg}</span>
          <button
            type="button"
            onClick={() => onCommit(tags.filter((_, idx) => idx !== i))}
            className="text-slate-400 hover:text-red-300"
            title={`Remove ${tg}`}
          >
            ✕
          </button>
        </span>
      ))}
      <input
        type="text"
        value={adding}
        placeholder="+tag"
        onChange={(e) => setAdding(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && adding.trim()) {
            const next = Array.from(new Set([...tags, adding.trim()]));
            onCommit(next);
            setAdding("");
          }
        }}
        className="w-16 rounded border border-slate-800 bg-slate-950 px-1 py-0.5 font-mono text-[9.5px] text-slate-200"
      />
    </div>
  );
}

function JsonObjectCell({ value, isArr, onCommit }: { value: unknown; isArr: boolean; onCommit: (val: unknown) => void }) {
  const fmt = (v: unknown) => (v === undefined ? (isArr ? "[]" : "{}") : JSON.stringify(v));
  const [draft, setDraft] = useState(() => fmt(value));
  const [bad, setBad] = useState(false);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setDraft(fmt(value));
    setBad(false);
  }, [value]);

  const tryCommit = () => {
    if (draft === fmt(value)) {
      setBad(false);
      return;
    }
    try {
      const parsed = JSON.parse(draft || (isArr ? "[]" : "{}"));
      if (isArr !== Array.isArray(parsed)) {
        setBad(true);
        return;
      }
      setBad(false);
      onCommit(parsed);
    } catch {
      setBad(true);
    }
  };

  return (
    <input
      type="text"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        setBad(false);
      }}
      onBlur={() => {
        if (skipBlurRef.current) {
          skipBlurRef.current = false;
          return;
        }
        tryCommit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          skipBlurRef.current = true;
          tryCommit();
          (e.target as HTMLInputElement).blur();
        } else if (e.key === "Escape") {
          skipBlurRef.current = true;
          setDraft(fmt(value));
          setBad(false);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-full rounded border px-1.5 py-0.5 font-mono text-[9.5px] bg-slate-950/90 ${bad ? "border-red-500 text-red-200" : "border-slate-700/80 text-slate-200"}`}
    />
  );
}

export function CellEditor({ col, value, scene, testId, onCommit }: CellEditorProps) {
  if (col.readonly || col.type === "readonly") {
    return <span className="block truncate font-mono text-[10px] text-slate-400" title={String(value ?? "")}>{String(value ?? "—")}</span>;
  }

  if (col.type === "boolean") {
    return (
      <label className="flex items-center justify-center cursor-pointer">
        <input
          data-testid={testId}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onCommit(e.target.checked)}
          className="accent-sky-400"
        />
      </label>
    );
  }

  if (col.type === "color") {
    const hex = typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#94a3b8";
    return (
      <div className="flex items-center gap-1">
        <input data-testid={testId} type="color" value={hex} onChange={(e) => onCommit(e.target.value)} className="h-5 w-7 cursor-pointer rounded border border-slate-700 bg-slate-950 p-0" />
        <span className="font-mono text-[9.5px] text-slate-300">{typeof value === "string" ? value : "—"}</span>
      </div>
    );
  }

  if (col.type === "clip_mask") {
    const mask = typeof value === "number" ? value : CLIP_MASK_ALL;
    const toggleBit = (bit: number) => {
      const next = (mask & bit) !== 0 ? mask & ~bit : mask | bit;
      onCommit(next);
    };
    return (
      <div className="flex items-center gap-0.5 font-mono text-[9px]">
        {[
          [CLIP_MASK_SHELL_WALLS, "Shl"],
          [CLIP_MASK_STRUCTURE, "Str"],
          [CLIP_MASK_MEP, "MEP"],
        ].map(([bit, lbl]) => {
          const on = (mask & (bit as number)) !== 0;
          return (
            <button
              key={lbl}
              type="button"
              onClick={() => toggleBit(bit as number)}
              className={`rounded px-1 py-0.5 border ${on ? "bg-cyan-900/70 border-cyan-500 text-cyan-100" : "bg-slate-900 border-slate-700 text-slate-500"}`}
            >
              {lbl}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onCommit(CLIP_MASK_ALL)}
          className={`rounded px-1 py-0.5 border ${mask === CLIP_MASK_ALL ? "bg-sky-900/70 border-sky-500 text-sky-100" : "bg-slate-900 border-slate-700 text-slate-400"}`}
        >
          All
        </button>
      </div>
    );
  }

  if (col.type === "tag_chips") {
    return <TagChipsCell value={value} onCommit={onCommit} />;
  }

  if (col.type === "kv_num" || col.type === "kv_str") {
    return <JsonObjectCell value={value} isArr={false} onCommit={onCommit} />;
  }

  if (col.type === "table_points" || col.type === "vec3_points") {
    return <JsonObjectCell value={value} isArr={true} onCommit={onCommit} />;
  }

  if (col.type === "vec3") {
    return <TupleNumCell dims={3} value={value} nullable={col.nullable} testId={testId} onCommit={onCommit} />;
  }
  if (col.type === "vec2") {
    return <TupleNumCell dims={2} value={value} nullable={col.nullable} testId={testId} onCommit={onCommit} />;
  }
  if (col.type === "dynamic_scalar_or_vec3") {
    return Array.isArray(value)
      ? <TupleNumCell dims={3} value={value} nullable={col.nullable} testId={testId} onCommit={onCommit} />
      : <TextOrNumberCell col={{ ...col, type: "number" }} value={value} testId={testId} onCommit={onCommit} />;
  }

  if (col.type === "enum" || col.type === "node_ref" || col.type === "param_ref" || col.type === "material_ref" || col.type === "compartment_ref") {
    let opts = col.options ?? [];
    if (col.type === "node_ref") opts = scene.nodes.map((n) => ({ value: n.id, label: `${n.id} (${n.name})` }));
    else if (col.type === "param_ref") opts = scene.params.map((p) => ({ value: p.id, label: `${p.id} (${p.unit})` }));
    else if (col.type === "material_ref") opts = scene.materials.map((m) => ({ value: m.id, label: `${m.id} (${m.preset})` }));
    else if (col.type === "compartment_ref") opts = (scene.sim_network?.compartments ?? []).map((c) => ({ value: c.id, label: c.label ? `${c.id} (${c.label})` : c.id }));

    const strVal = typeof value === "string" ? value : "";
    const hasCur = !strVal || opts.some((o) => o.value === strVal);
    return (
      <select
        data-testid={testId}
        value={strVal}
        onChange={(e) => onCommit(e.target.value === "" ? (col.nullable ? undefined : "") : e.target.value)}
        className="w-full rounded border border-slate-700/80 bg-slate-950/90 px-1 py-0.5 font-mono text-[10px] text-slate-100 focus:border-sky-400 focus:outline-none"
      >
        {col.nullable && <option value="">— none —</option>}
        {!hasCur && <option value={strVal}>{strVal}</option>}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    );
  }

  return <TextOrNumberCell col={col} value={value} testId={testId} onCommit={onCommit} />;
}
