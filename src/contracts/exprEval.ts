type Tok = { k: "num"; v: number } | { k: "id"; v: string } | { k: "+" | "-" | "*" | "/" | "^" | "(" | ")" | "," | "?" | ":" | "<" | "<=" | ">" | ">=" | "==" | "!=" };
function tokenize(src: string): Tok[] {
  if (src.length > 4096) throw new Error("Expression length limit");
  const out: Tok[] = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && i + 1 < n && /[0-9]/.test(src[i + 1]))) {
      const s = i; while (i < n && /[0-9.]/.test(src[i])) i++;
      if (i < n && (src[i] === "e" || src[i] === "E")) { i++; if (i < n && (src[i] === "+" || src[i] === "-")) i++; while (i < n && /[0-9]/.test(src[i])) i++; }
      const num = Number(src.slice(s, i)); if (!Number.isFinite(num)) throw new Error(`Invalid number '${src.slice(s, i)}'`);
      out.push({ k: "num", v: num }); continue;
    }
    if (/[A-Za-z_$]/.test(c)) { const s = i; while (i < n && /[A-Za-z0-9_.$]/.test(src[i])) i++; out.push({ k: "id", v: src.slice(s, i) }); continue; }
    const two = src.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "==" || two === "!=") { out.push({ k: two }); i += 2; continue; }
    if (c === "+" || c === "-" || c === "*" || c === "/" || c === "^" || c === "(" || c === ")" || c === "," || c === "?" || c === ":" || c === "<" || c === ">") { out.push({ k: c }); i++; continue; }
    throw new Error(`Unexpected char '${c}'`);
  }
  if (out.length > 128) throw new Error("Expression token limit");
  let depth = 0;
  for (const token of out) {
    if (token.k === "(" && ++depth > 24) throw new Error("Expression depth limit");
    if (token.k === ")") depth--;
  }
  return out;
}
const FN_ARITIES: Record<string, number> = {
  abs: 1, sqrt: 1, sin: 1, cos: 1, tan: 1, exp: 1, log: 1, floor: 1, ceil: 1, round: 1,
  min: 2, max: 2, pow: 2, atan2: 2, clamp: 3,
};
function evalFn(name: string, a: number[]): number {
  let v: number;
  switch (name) {
    case "abs": if (a.length !== 1) throw new Error("abs(1)"); v = Math.abs(a[0]); break;
    case "sqrt": if (a.length !== 1) throw new Error("sqrt(1)"); v = Math.sqrt(Math.max(0, a[0])); break;
    case "sin": if (a.length !== 1) throw new Error("sin(1)"); v = Math.sin(a[0]); break;
    case "cos": if (a.length !== 1) throw new Error("cos(1)"); v = Math.cos(a[0]); break;
    case "tan": if (a.length !== 1) throw new Error("tan(1)"); v = Math.tan(a[0]); break;
    case "exp": if (a.length !== 1) throw new Error("exp(1)"); v = Math.exp(a[0]); break;
    case "log": if (a.length !== 1) throw new Error("log(1)"); v = Math.log(Math.max(1e-12, a[0])); break;
    case "floor": if (a.length !== 1) throw new Error("floor(1)"); v = Math.floor(a[0]); break;
    case "ceil": if (a.length !== 1) throw new Error("ceil(1)"); v = Math.ceil(a[0]); break;
    case "round": if (a.length !== 1) throw new Error("round(1)"); v = Math.round(a[0]); break;
    case "min": if (a.length !== 2) throw new Error("min(2)"); v = Math.min(a[0], a[1]); break;
    case "max": if (a.length !== 2) throw new Error("max(2)"); v = Math.max(a[0], a[1]); break;
    case "pow": if (a.length !== 2) throw new Error("pow(2)"); v = Math.pow(a[0], a[1]); break;
    case "atan2": if (a.length !== 2) throw new Error("atan2(2)"); v = Math.atan2(a[0], a[1]); break;
    case "clamp":
      if (a.length !== 3) throw new Error("clamp(3)");
      if (!Number.isFinite(a[1]) || !Number.isFinite(a[2]) || a[1] > a[2]) throw new Error("Invalid clamp bounds");
      v = Math.max(a[1], Math.min(a[2], a[0])); break;
    default: throw new Error(`Unknown function '${name}'`);
  }
  return Number.isFinite(v) ? v : 0;
}
function parseExpr(src: string, vars: Record<string, number>, dryRun: boolean): number {
  const toks = tokenize(src); if (!toks.length) throw new Error("Empty expression");
  let pos = 0; const peek = () => toks[pos], bump = () => toks[pos++];
  const pTern = (): number => { const c = pCmp(); if (peek()?.k === "?") { bump(); const a = pTern(); if (bump()?.k !== ":") throw new Error("Expected ':'"); const b = pTern(); return dryRun ? 1 : (c !== 0 ? a : b); } return c; };
  const pCmp = (): number => { let l = pAdd(); while (peek() && ["<", "<=", ">", ">=", "==", "!="].includes(peek()!.k)) { const k = bump()!.k, r = pAdd(); l = dryRun ? 1 : ((k === "<" ? l < r : k === "<=" ? l <= r : k === ">" ? l > r : k === ">=" ? l >= r : k === "==" ? Math.abs(l - r) < 1e-12 : Math.abs(l - r) >= 1e-12) ? 1 : 0); } return l; };
  const pAdd = (): number => { let l = pMul(); while (peek()?.k === "+" || peek()?.k === "-") { const op = bump()!.k, r = pMul(); if (!dryRun) l = op === "+" ? l + r : l - r; } return l; };
  const pMul = (): number => { let l = pUn(); while (peek()?.k === "*" || peek()?.k === "/") { const op = bump()!.k, r = pUn(); if (!dryRun) l = op === "*" ? l * r : (Math.abs(r) < 1e-12 ? 0 : l / r); } return l; };
  const pUn = (): number => { if (peek()?.k === "+") { bump(); return pUn(); } if (peek()?.k === "-") { bump(); const v = pUn(); return dryRun ? 1 : -v; } return pPow(); };
  const pPow = (): number => { const b = pPrim(); if (peek()?.k === "^") { bump(); const e = pUn(); if (dryRun) return 1; const res = Math.pow(b, e); return Number.isFinite(res) ? res : 0; } return b; };
  const pPrim = (): number => {
    const t = bump(); if (!t) throw new Error("EOF");
    if (t.k === "num") return t.v;
    if (t.k === "(") { const v = pTern(); if (bump()?.k !== ")") throw new Error("Expected ')'"); return v; }
    if (t.k === "id") {
      if (peek()?.k === "(") {
        bump(); const args: number[] = [];
        if (peek()?.k !== ")") { while (true) { args.push(pTern()); if (peek()?.k === ",") bump(); else break; } }
        if (bump()?.k !== ")") throw new Error("Expected ')'");
        if (dryRun) { const exp = FN_ARITIES[t.v]; if (exp === undefined) throw new Error(`Unknown function '${t.v}'`); if (args.length !== exp) throw new Error(`${t.v}(${exp})`); return 1; }
        return evalFn(t.v, args);
      }
      if (dryRun) return 1;
      return t.v === "PI" ? Math.PI : t.v === "TAU" ? Math.PI * 2 : (vars[t.v] ?? 0);
    }
    throw new Error(`Unexpected '${t.k}'`);
  };
  const val = pTern(); if (pos !== toks.length) throw new Error("Trailing tokens"); if (!dryRun && !Number.isFinite(val)) throw new Error("Non-finite"); return val;
}
export function evalMathExpr(src: string, vars: Record<string, number>): number { return parseExpr(src, vars, false); }
export function validateMathExpr(src: string): { ok: true } | { ok: false; error: string } {
  try {
    parseExpr(src, {}, true);
    // Check constant bounds now. Dynamic bounds are checked by evalFn at runtime.
    if (src.includes("clamp")) {
      const dynamic = tokenize(src).some((t, i, tokens) =>
        t.k === "id" && tokens[i + 1]?.k !== "(" && t.v !== "PI" && t.v !== "TAU");
      if (!dynamic) evalMathExpr(src, {});
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
export function extractExprIdentifiers(src: string): string[] {
  try { const toks = tokenize(src), out = new Set<string>(); for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (t.k === "id" && toks[i + 1]?.k !== "(" && !["PI", "TAU", "sim_time_s", "dt", "sun_factor", "sun_elevation_deg", "sun_azimuth_deg"].includes(t.v)) out.add(t.v); } return Array.from(out); } catch { return []; }
}
export const evalNumOrExpr = (v: number | string | undefined, vars: Record<string, number>, fb = 0): number => typeof v === "number" ? (Number.isFinite(v) ? v : fb) : typeof v === "string" ? evalMathExpr(v, vars) : fb;
export function evalTable1D(points: [number, number][], x: number): number {
  if (!points.length) return 0; if (x <= points[0][0] || points.length === 1) return points[0][1];
  const last = points.length - 1; if (x >= points[last][0]) return points[last][1];
  let lo = 0, hi = last; while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (points[mid][0] <= x) lo = mid; else hi = mid; }
  return points[lo][1] + (points[hi][1] - points[lo][1]) * ((x - points[lo][0]) / Math.max(points[hi][0] - points[lo][0], 1e-12));
}
