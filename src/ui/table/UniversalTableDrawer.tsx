import { useMemo, useState } from "react";
import type { SimScenarioSpec, Vec3 } from "../../contracts/ir";
import { getAllPackGeomMacros, type MacroAssemblyV1 } from "../../macros";
import { useStudioStore } from "../../state/store";
import { CellEditor } from "./CellEditors";
import { DynamicTableGrid } from "./DynamicTableGrid";
import {
  buildAddRowOperation,
  buildDeleteRowOperation,
  buildOperationForCellEdit,
  buildSingletonEditOperation,
  getColumnsForEntity,
  getRowsForEntity,
  getSingletonSceneRows,
  NODE_KIND_VALUES,
  TABLE_ENTITY_META,
  type TableColumnDef,
  type TableRowItem,
  type TableSubTabId,
} from "./tableSchema";

interface Props {
  onApplyScenario?: (sc: SimScenarioSpec) => void;
}

export function UniversalTableDrawer({ onApplyScenario }: Props) {
  const st = useStudioStore();
  const { scene, showDynamicTable, tableEntityTab, tableFilterText, userMacroLibrary } = st;
  const [subTab, setSubTab] = useState<TableSubTabId>("default");
  const [nodeKindFilter, setNodeKindFilter] = useState<string>("all");
  const [errMsg, setErrMsg] = useState<string>("");
  const [shiftTarget, setShiftTarget] = useState<string>("");
  const [shiftDt, setShiftDt] = useState<string>("0");
  const [shiftDx, setShiftDx] = useState<string>("0");
  const [shiftDy, setShiftDy] = useState<string>("0");
  const [shiftDz, setShiftDz] = useState<string>("0");

  const hasMacro = Boolean(scene?.macro_assembly);
  const effectiveSubTab: TableSubTabId = useMemo(() => {
    if (tableEntityTab === "network") return subTab === "links" ? "links" : "compartments";
    if (tableEntityTab === "fx") return ["emitters", "colliders", "audio_cues", "storyboard"].includes(subTab) ? subTab : "emitters";
    if (tableEntityTab === "macro") return ["geom_instances", "socket_routes", "operations"].includes(subTab) ? subTab : "geom_instances";
    return "default";
  }, [tableEntityTab, subTab]);

  const geomMacros = useMemo(() => [...getAllPackGeomMacros(), ...userMacroLibrary.geom_macros], [userMacroLibrary.geom_macros]);

  const columns = useMemo(
    () => (scene ? getColumnsForEntity(tableEntityTab, scene, effectiveSubTab, nodeKindFilter, geomMacros) : []),
    [scene, tableEntityTab, effectiveSubTab, nodeKindFilter, geomMacros]
  );
  const allRows = useMemo(
    () => (scene ? getRowsForEntity(tableEntityTab, scene, effectiveSubTab, nodeKindFilter) : []),
    [scene, tableEntityTab, effectiveSubTab, nodeKindFilter]
  );
  const filteredRows = useMemo(() => {
    const q = tableFilterText.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((r) => JSON.stringify(r.raw).toLowerCase().includes(q));
  }, [allRows, tableFilterText]);

  const singletonRows = useMemo(() => (scene && tableEntityTab === "scene" ? getSingletonSceneRows(scene) : []), [scene, tableEntityTab]);
  const filteredSingleton = useMemo(() => {
    const q = tableFilterText.trim().toLowerCase();
    if (!q) return singletonRows;
    return singletonRows.filter((r) => r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q) || r.path.toLowerCase().includes(q));
  }, [singletonRows, tableFilterText]);

  if (!scene || !showDynamicTable) return null;

  const macroOpsCount = ((scene.macro_assembly as Partial<MacroAssemblyV1> | undefined)?.operations ?? []).length;

  const runOp = (res: { ok: boolean; error?: string }) => {
    setErrMsg(res.ok ? "" : (res.error ?? "Operation failed validation."));
  };

  const handleCellCommit = (row: TableRowItem, col: TableColumnDef, nextVal: unknown) => {
    const op = buildOperationForCellEdit(tableEntityTab, effectiveSubTab, row, col, nextVal);
    if (!op) return;
    runOp(st.executeMacroOperation(op));
  };

  const handleDeleteRow = (row: TableRowItem) => {
    if (tableEntityTab === "macro" && effectiveSubTab === "operations") {
      runOp(st.removeMacroOperationAt(Number(row.id)));
      return;
    }
    const op = buildDeleteRowOperation(tableEntityTab, effectiveSubTab, row);
    if (op) runOp(st.executeMacroOperation(op));
  };

  const handleAddRow = () => {
    const op = buildAddRowOperation(tableEntityTab, effectiveSubTab, scene);
    if (op) runOp(st.executeMacroOperation(op));
  };

  const handleBatchShiftTimeline = () => {
    const dt = parseFloat(shiftDt) || 0;
    const dx = parseFloat(shiftDx) || 0;
    const dy = parseFloat(shiftDy) || 0;
    const dz = parseFloat(shiftDz) || 0;
    if (!dt && !dx && !dy && !dz) return;
    const tgtPre = (shiftTarget.trim() || tableFilterText.trim()) || undefined;
    runOp(
      st.executeMacroOperation({
        op: "shift_keyframes",
        target_prefix: tgtPre,
        delta_t: dt || undefined,
        delta_v: dx || dy || dz ? ([dx, dy, dz] as Vec3) : undefined,
      })
    );
  };

  const handleBatchMoveNodes = () => {
    const dx = parseFloat(shiftDx) || 0;
    const dy = parseFloat(shiftDy) || 0;
    const dz = parseFloat(shiftDz) || 0;
    if (!dx && !dy && !dz) return;
    const ids = filteredRows.map((r) => r.id);
    if (!ids.length) return;
    runOp(st.executeMacroOperation({ op: "batch_shift_nodes", ids, delta_position: [dx, dy, dz] }));
  };

  const visibleTabs = TABLE_ENTITY_META.filter((t) => t.id !== "macro" || hasMacro);
  const canAddRow = tableEntityTab !== "scene" && tableEntityTab !== "macro";
  const canDeleteRow = tableEntityTab !== "scene" && (tableEntityTab !== "macro" || effectiveSubTab === "socket_routes" || effectiveSubTab === "operations");

  return (
    <section
      data-testid="universal-dynamic-table"
      className="border-t-2 border-sky-700/70 bg-slate-950 text-xs shadow-2xl"
    >
      {/* Top Bar: Entity Tabs + Macro Sync Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              data-testid={`table-tab-${t.id}`}
              type="button"
              onClick={() => {
                setErrMsg("");
                st.setTableEntityTab(t.id);
              }}
              className={`rounded px-2 py-1 text-[10.5px] font-semibold border transition-colors ${
                tableEntityTab === t.id
                  ? "border-sky-400 bg-sky-900/70 text-sky-100"
                  : "border-slate-700/70 bg-slate-800/60 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <span className="mr-1">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {hasMacro && (
            <span
              className="rounded border border-emerald-700/60 bg-emerald-950/50 px-2 py-0.5 font-mono text-[9.5px] text-emerald-300"
              title="Edits automatically sync into scene.macro_assembly so parametric updates keep your changes."
            >
              🧩 Macro-Synced (Ops: {macroOpsCount})
            </span>
          )}
          <button
            type="button"
            data-testid="close-dynamic-table-btn"
            onClick={() => st.setShowDynamicTable(false)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700"
          >
            ✕ Close
          </button>
        </div>
      </div>

      {/* Sub-Tabs & Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/60 px-3 py-1.5 text-[10.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {tableEntityTab === "network" && (
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5">
              {(["compartments", "links"] as const).map((s) => (
                <button
                  key={s}
                  data-testid={`table-subtab-${s}`}
                  type="button"
                  onClick={() => setSubTab(s)}
                  className={`rounded px-2 py-0.5 text-[10px] capitalize ${effectiveSubTab === s ? "bg-sky-700 text-white" : "text-slate-400"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {tableEntityTab === "fx" && (
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5">
              {(["emitters", "colliders", "audio_cues", "storyboard"] as const).map((s) => (
                <button
                  key={s}
                  data-testid={`table-subtab-${s}`}
                  type="button"
                  onClick={() => setSubTab(s)}
                  className={`rounded px-2 py-0.5 text-[10px] ${effectiveSubTab === s ? "bg-sky-700 text-white" : "text-slate-400"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {tableEntityTab === "macro" && (
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5">
              {(["geom_instances", "socket_routes", "operations"] as const).map((s) => (
                <button
                  key={s}
                  data-testid={`table-subtab-${s}`}
                  type="button"
                  onClick={() => setSubTab(s)}
                  className={`rounded px-2 py-0.5 text-[10px] ${effectiveSubTab === s ? "bg-emerald-700 text-white" : "text-slate-400"}`}
                >
                  {s === "geom_instances" ? "Macro Instances" : s === "socket_routes" ? "Socket Routes" : `Ops Log (${macroOpsCount})`}
                </button>
              ))}
            </div>
          )}
          {tableEntityTab === "nodes" && (
            <select
              data-testid="table-node-kind-filter"
              value={nodeKindFilter}
              onChange={(e) => setNodeKindFilter(e.target.value)}
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10px] text-slate-200"
            >
              <option value="all">All Node Kinds ({scene.nodes.length})</option>
              {NODE_KIND_VALUES.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          )}
          <input
            data-testid="table-search-input"
            type="text"
            value={tableFilterText}
            onChange={(e) => st.setTableFilterText(e.target.value)}
            placeholder="Filter rows by ID, label, tag, param..."
            className="w-56 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10.5px] text-slate-100"
          />
          {canAddRow && (
            <button
              type="button"
              data-testid="table-add-row-btn"
              onClick={handleAddRow}
              className="rounded bg-sky-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-sky-500"
            >
              + Add Row
            </button>
          )}
        </div>

        {/* Batch Transform Bar */}
        {(tableEntityTab === "timeline" || tableEntityTab === "nodes") && (
          <div className="flex flex-wrap items-center gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-1 font-mono text-[10px]">
            <span className="text-amber-300 font-semibold">{tableEntityTab === "timeline" ? "Batch Shift:" : "Move Filtered:"}</span>
            {tableEntityTab === "timeline" && (
              <>
                <input
                  data-testid="batch-shift-target-input"
                  type="text"
                  value={shiftTarget}
                  onChange={(e) => setShiftTarget(e.target.value)}
                  placeholder="prefix (blank=all)"
                  className="w-28 rounded border border-slate-700 bg-slate-900 px-1 py-0.5"
                />
                <span>Δt</span>
                <input data-testid="batch-shift-dt" type="number" step={0.1} value={shiftDt} onChange={(e) => setShiftDt(e.target.value)} className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5" />
              </>
            )}
            <span>ΔX</span>
            <input data-testid="batch-shift-dx" type="number" step={0.1} value={shiftDx} onChange={(e) => setShiftDx(e.target.value)} className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5" />
            <span>ΔY</span>
            <input data-testid="batch-shift-dy" type="number" step={0.1} value={shiftDy} onChange={(e) => setShiftDy(e.target.value)} className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5" />
            <span>ΔZ</span>
            <input data-testid="batch-shift-dz" type="number" step={0.1} value={shiftDz} onChange={(e) => setShiftDz(e.target.value)} className="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5" />
            <button
              type="button"
              data-testid={tableEntityTab === "timeline" ? "table-batch-shift-kf-btn" : "table-batch-move-nodes-btn"}
              onClick={tableEntityTab === "timeline" ? handleBatchShiftTimeline : handleBatchMoveNodes}
              className="rounded bg-amber-700 px-2 py-0.5 font-sans font-semibold text-white hover:bg-amber-600"
            >
              Apply Batch
            </button>
          </div>
        )}
      </div>

      {errMsg && (
        <div data-testid="table-error-banner" className="border-b border-red-700/70 bg-red-950/70 px-3 py-1 font-mono text-[10px] text-red-200">
          Validation rejected edit: {errMsg}
        </div>
      )}

      {/* Main Data Surface */}
      {tableEntityTab === "scene" ? (
        <div className="overflow-auto max-h-[36vh] bg-slate-950/95">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="border-b border-r border-slate-800 px-2.5 py-1.5 w-36">Group</th>
                <th className="border-b border-r border-slate-800 px-2.5 py-1.5 w-48">Property</th>
                <th className="border-b border-slate-800 px-2.5 py-1.5">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredSingleton.map((sr) => (
                <tr key={sr.id} className="hover:bg-slate-900/60">
                  <td className="border-r border-slate-800/70 px-2.5 py-1 text-[10px] text-slate-400">{sr.group}</td>
                  <td className="border-r border-slate-800/70 px-2.5 py-1 font-medium text-slate-200">{sr.label}</td>
                  <td className="px-2.5 py-1 max-w-md">
                    <CellEditor
                      col={{ key: sr.id, label: sr.label, path: sr.path, type: sr.type, options: sr.options, min: sr.min, max: sr.max, step: sr.step }}
                      value={sr.value}
                      scene={scene}
                      testId={`cell-scene-${sr.path}`}
                      onCommit={(nextVal) => runOp(st.executeMacroOperation(buildSingletonEditOperation(sr.path, nextVal)))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <DynamicTableGrid
          columns={columns}
          rows={filteredRows}
          scene={scene}
          selectedRowId={tableEntityTab === "nodes" ? st.selectedNodeId : tableEntityTab === "materials" ? st.selectedMaterialId : null}
          onSelectRow={(row) => {
            if (tableEntityTab === "nodes") st.setSelectedNodeId(row.id);
            else if (tableEntityTab === "materials") st.setSelectedMaterialId(row.id);
          }}
          onCellCommit={handleCellCommit}
          onDeleteRow={canDeleteRow ? handleDeleteRow : undefined}
          extraActionLabel={tableEntityTab === "scenarios" && onApplyScenario ? "Apply" : undefined}
          onExtraAction={
            tableEntityTab === "scenarios" && onApplyScenario
              ? (row) => {
                  const sc = scene.scenarios?.find((x) => x.id === row.id);
                  if (sc) onApplyScenario(sc);
                }
              : undefined
          }
        />
      )}
    </section>
  );
}
