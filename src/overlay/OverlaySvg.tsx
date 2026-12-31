import { useEffect, useRef, useState } from "react";
import { useStudioStore } from "../state/store";

export function OverlaySvg() {
  const scene = useStudioStore((s) => s.scene),
    frame = useStudioStore((s) => s.frame),
    showLabels = useStudioStore((s) => s.showLabels),
    showCaptions = useStudioStore((s) => s.showCaptions),
    anchors = useStudioStore((s) => s.projectedAnchors);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dims, setDims] = useState({ w: 960, h: 540 });

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setDims({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    sync();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(sync);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  if (!scene) return null;
  const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
  const simTime = frame?.sim_time_s ?? 0;
  const shotTitle = frame?.active_shot_title ?? null,
    shotCaption = frame?.active_shot_caption ?? null;
  const barW = Math.min(520, Math.max(260, dims.w - 40)),
    barY = Math.max(16, dims.h - 78);

  return (
    <svg ref={svgRef} className="pointer-events-none absolute inset-0 h-full w-full select-none" aria-hidden="true">
      {showLabels && scene.annotations.map((ann) => {
        const p = anchors[ann.id];
        if (!p || !p.visible) return null;
        if (ann.show_when_param && (params[ann.show_when_param] ?? 0) < (ann.show_threshold ?? 0.5)) return null;
        const lx = p.x + (ann.offset_px?.[0] ?? 0),
          ly = p.y + (ann.offset_px?.[1] ?? -28);

        if (ann.kind === "pid_link") {
          const end = anchors[`${ann.id}__end`];
          if (!end || !end.visible) return null;
          const col = ann.color ?? "#94a3b8";
          if (ann.route === "orthogonal") {
            const mx = Math.abs(end.x - p.x) >= Math.abs(end.y - p.y) ? (p.x + end.x) * 0.5 : end.x;
            const my = Math.abs(end.x - p.x) >= Math.abs(end.y - p.y) ? (p.y + end.y) * 0.5 : p.y;
            const pathD = Math.abs(end.x - p.x) >= Math.abs(end.y - p.y)
              ? `M ${p.x} ${p.y} L ${mx} ${p.y} L ${mx} ${end.y} L ${end.x} ${end.y}`
              : `M ${p.x} ${p.y} L ${end.x} ${p.y} L ${end.x} ${end.y}`;
            const bx = Math.abs(end.x - p.x) >= Math.abs(end.y - p.y) ? mx : end.x;
            const by = Math.abs(end.x - p.x) >= Math.abs(end.y - p.y) ? (p.y + end.y) * 0.5 : p.y;
            return (
              <g key={ann.id}>
                <path d={pathD} fill="none" stroke={col} strokeWidth={1.6} strokeDasharray="5,4" />
                <circle cx={p.x} cy={p.y} r={3} fill={col} />
                <circle cx={end.x} cy={end.y} r={3} fill={col} />
                <circle cx={bx} cy={by} r={14} fill="#0f172a" stroke="#e2e8f0" strokeWidth={1.4} />
                <text x={bx} y={by + 4} textAnchor="middle" fill="#f8fafc" fontSize={10} fontWeight={700}>{ann.text}</text>
              </g>
            );
          }
          const mx = (p.x + end.x) * 0.5, my = (p.y + end.y) * 0.5;
          return (
            <g key={ann.id}>
              <line x1={p.x} y1={p.y} x2={end.x} y2={end.y} stroke={col} strokeWidth={1.5} strokeDasharray="5,4" />
              <circle cx={mx} cy={my} r={14} fill="#0f172a" stroke="#e2e8f0" strokeWidth={1.4} />
              <text x={mx} y={my + 4} textAnchor="middle" fill="#f8fafc" fontSize={10} fontWeight={700}>{ann.text}</text>
            </g>
          );
        }

        if (ann.kind === "flow_arrow") {
          const end = anchors[`${ann.id}__end`];
          const x1 = p.x, y1 = p.y;
          const x2 = end && end.visible ? end.x : p.x + (ann.offset_px?.[0] ?? 54);
          const y2 = end && end.visible ? end.y : p.y + (ann.offset_px?.[1] ?? 0);
          const dx = x2 - x1, dy = y2 - y1, len = Math.max(Math.hypot(dx, dy), 1);
          const ux = dx / len, uy = dy / len;
          const tipLen = 10, tipW = 5;
          const bx = x2 - ux * tipLen, by = y2 - uy * tipLen;
          const p1x = bx - uy * tipW, p1y = by + ux * tipW;
          const p2x = bx + uy * tipW, p2y = by - ux * tipW;
          const mx = (x1 + x2) * 0.5, my = (y1 + y2) * 0.5;
          const col = ann.color ?? "#38bdf8";
          return (
            <g key={ann.id} data-testid={`flow-arrow-${ann.id}`}>
              <line x1={x1} y1={y1} x2={bx} y2={by} stroke={col} strokeWidth={2.5} strokeDasharray="6,4" strokeDashoffset={-(simTime * 28) % 20} strokeLinecap="round" />
              <polygon points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`} fill={col} />
              {ann.text && (
                <>
                  <rect x={mx - Math.max(36, ann.text.length * 3.8)} y={my - 20} width={Math.max(72, ann.text.length * 7.6)} height={16} rx={4} fill="#0f172a" fillOpacity={0.82} stroke={col} strokeOpacity={0.65} strokeWidth={0.9} />
                  <text x={mx} y={my - 9} textAnchor="middle" fill="#f8fafc" fontSize={9.5} fontWeight={700}>{ann.text}</text>
                </>
              )}
            </g>
          );
        }

        if (ann.kind === "badge") {
          const c = ann.color ?? "#dc2626";
          const pulseOp = ann.pulse ? 0.62 + 0.38 * Math.abs(Math.sin(simTime * 6.0)) : 0.92;
          const w = Math.max(120, ((ann.text ?? "").length * 7.2) + 22);
          return (
            <g key={ann.id}>
              <line x1={p.x} y1={p.y} x2={lx} y2={ly} stroke={c} strokeWidth={1.4} />
              {ann.pulse && <rect x={lx - w * 0.5 - 3} y={ly - 15} width={w + 6} height={30} rx={7} fill="none" stroke={c} strokeOpacity={pulseOp * 0.65} strokeWidth={1.5} />}
              <rect x={lx - w * 0.5} y={ly - 12} width={w} height={24} rx={5} fill={c} fillOpacity={pulseOp} />
              <text x={lx} y={ly + 4} textAnchor="middle" fill="#ffffff" fontSize={10.5} fontWeight={700}>{ann.text}</text>
            </g>
          );
        }

        if (ann.kind === "gauge" && ann.param_id) {
          const v = params[ann.param_id] ?? 0,
            min = ann.min ?? 0,
            max = ann.max ?? 100,
            warn = ann.warn_at ?? max * 0.8,
            frac = Math.max(0, Math.min(1, (v - min) / Math.max(max - min, 1e-6))),
            ang = (-135 + frac * 270) * (Math.PI / 180),
            hot = v >= warn;
          return (
            <g key={ann.id}>
              <line x1={p.x} y1={p.y} x2={lx} y2={ly} stroke="#64748b" strokeWidth={1.2} />
              <circle cx={lx} cy={ly} r={26} fill="#0f172a" stroke={hot ? "#ef4444" : "#cbd5e1"} strokeWidth={2.2} />
              <line x1={lx} y1={ly} x2={lx + Math.sin(ang) * 19} y2={ly - Math.cos(ang) * 19} stroke={hot ? "#ef4444" : "#38bdf8"} strokeWidth={2.4} strokeLinecap="round" />
              <circle cx={lx} cy={ly} r={3} fill="#f8fafc" />
              <text x={lx} y={ly + 16} textAnchor="middle" fill="#f8fafc" fontSize={9.5} fontWeight={700}>{v.toFixed(1)} {ann.unit ?? ""}</text>
              <text x={lx} y={ly - 32} textAnchor="middle" fill="#cbd5e1" fontSize={9.5} fontWeight={600}>{ann.text}</text>
            </g>
          );
        }

        if (ann.box_style === "card") {
          const tw = Math.max((ann.text ?? "").length * 6.8, (ann.subtext ?? "").length * 5.6);
          const cw = Math.max(88, Math.min(230, tw + 18));
          const ch = ann.subtext ? 32 : 20;
          const col = ann.color ?? "#38bdf8";
          return (
            <g key={ann.id}>
              <line x1={p.x} y1={p.y} x2={lx} y2={ly} stroke="#94a3b8" strokeWidth={1.2} />
              <circle cx={p.x} cy={p.y} r={3} fill={col} />
              <rect x={lx - cw * 0.5} y={ly - ch * 0.5 - 3} width={cw} height={ch} rx={4} fill="#0f172a" fillOpacity={0.86} stroke={col} strokeOpacity={0.55} strokeWidth={1} />
              <text x={lx} y={ann.subtext ? ly - 2 : ly + 2} textAnchor="middle" fill="#f8fafc" fontSize={10.5} fontWeight={700}>{ann.text}</text>
              {ann.subtext && <text x={lx} y={ly + 10} textAnchor="middle" fill="#cbd5e1" fontSize={8.8}>{ann.subtext}</text>}
            </g>
          );
        }

        return (
          <g key={ann.id}>
            <line x1={p.x} y1={p.y} x2={lx} y2={ly} stroke="#94a3b8" strokeWidth={1.2} />
            <circle cx={p.x} cy={p.y} r={2.8} fill="#38bdf8" />
            <text x={lx} y={ly - 4} textAnchor="middle" fill="#f8fafc" fontSize={11} fontWeight={700}>{ann.text}</text>
            {ann.subtext && <text x={lx} y={ly + 9} textAnchor="middle" fill="#94a3b8" fontSize={9.5}>{ann.subtext}</text>}
          </g>
        );
      })}
      {showCaptions && shotTitle && (
        <g data-testid="storyboard-lower-third">
          <rect x={20} y={barY} width={barW} height={58} rx={8} fill="#0f172a" fillOpacity={0.88} stroke="#38bdf8" strokeWidth={1.4} />
          <rect x={20} y={barY} width={5} height={58} rx={2} fill="#38bdf8" />
          <text x={36} y={barY + 23} fill="#f8fafc" fontSize={13} fontWeight={700}>{shotTitle}</text>
          {shotCaption && <text x={36} y={barY + 43} fill="#cbd5e1" fontSize={10.5}>{shotCaption.slice(0, 88)}</text>}
        </g>
      )}
    </svg>
  );
}
