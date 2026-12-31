import { useMemo, useState } from "react";
import type { SceneIr } from "../../contracts/ir";
import { CellEditor } from "./CellEditors";
import { getAtPath, type TableColumnDef, type TableRowItem } from "./tableSchema";

interface Props {
  columns: TableColumnDef[];
  rows: TableRowItem[];
  scene: SceneIr;
  selectedRowId?: string | null;
  onSelectRow?: (row: TableRowItem) => void;
  onCellCommit: (row: TableRowItem, col: TableColumnDef, nextVal: unknown) => void;
  onDeleteRow?: (row: TableRowItem) => void;
  extraActionLabel?: string;
  onExtraAction?: (row: TableRowItem) => void;
}

export function DynamicTableGrid({
  columns,
  rows,
  scene,
  selectedRowId,
  onSelectRow,
  onCellCommit,
  onDeleteRow,
  extraActionLabel,
  onExtraAction,
}: Props) {
  const [sortColKey, setSortColKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(1);

  const sortedRows = useMemo(() => {
    if (!sortColKey) return rows;
    const col = columns.find((c) => c.key === sortColKey);
    if (!col) return rows;
    return [...rows].sort((a, b) => {
      const va = getAtPath(a.raw, col.path);
      const vb = getAtPath(b.raw, col.path);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * sortDir;
      return String(va ?? "").localeCompare(String(vb ?? "")) * sortDir;
    });
  }, [rows, columns, sortColKey, sortDir]);

  const toggleSort = (key: string) => {
    if (sortColKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortColKey(key);
      setSortDir(1);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center text-[11px] text-slate-500">
        No matching rows in this view. Click &ldquo;+ Add Row&rdquo; or clear the search filter.
      </div>
    );
  }

  return (
    <div className="overflow-auto max-h-[36vh] border-t border-slate-800 bg-slate-950/95">
      <table className="w-max min-w-full border-collapse text-left text-[11px]">
        <thead className="sticky top-0 z-10 bg-slate-900 text-[10px] uppercase tracking-wide text-slate-400">
          <tr>
            {columns.map((c, ci) => (
              <th
                key={c.key}
                style={{ width: c.widthPx ? `${c.widthPx}px` : undefined, minWidth: c.widthPx ? `${c.widthPx}px` : "100px" }}
                onClick={() => toggleSort(c.key)}
                className={`cursor-pointer select-none border-b border-r border-slate-800 px-2 py-1.5 hover:text-sky-300 ${ci === 0 ? "sticky left-0 z-20 bg-slate-900" : ""}`}
                title="Click to sort"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate">{c.label}</span>
                  {sortColKey === c.key && <span className="text-sky-400">{sortDir === 1 ? "▲" : "▼"}</span>}
                </div>
              </th>
            ))}
            {(onDeleteRow || onExtraAction) && (
              <th className="border-b border-slate-800 px-2 py-1.5 text-center w-24">Actions</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/70">
          {sortedRows.map((row) => {
            const isSel = selectedRowId === row.id;
            return (
              <tr
                key={row.rowKey}
                data-testid={`table-row-${row.id}`}
                onClick={() => onSelectRow?.(row)}
                className={isSel ? "bg-sky-950/40" : "hover:bg-slate-900/60"}
              >
                {columns.map((col, ci) => (
                  <td
                    key={`${row.rowKey}_${col.key}`}
                    className={`border-r border-slate-800/70 px-1.5 py-1 align-middle ${ci === 0 ? "sticky left-0 z-10 bg-slate-950/95" : ""}`}
                  >
                    <CellEditor
                      col={col}
                      value={getAtPath(row.raw, col.path)}
                      scene={scene}
                      testId={`cell-${row.id}-${col.key}`}
                      onCommit={(nextVal) => onCellCommit(row, col, nextVal)}
                    />
                  </td>
                ))}
                {(onDeleteRow || onExtraAction) && (
                  <td className="px-1.5 py-1 text-center whitespace-nowrap space-x-1">
                    {onExtraAction && extraActionLabel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onExtraAction(row);
                        }}
                        className="rounded bg-amber-900/70 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-800"
                      >
                        {extraActionLabel}
                      </button>
                    )}
                    {onDeleteRow && (
                      <button
                        type="button"
                        data-testid={`delete-row-${row.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteRow(row);
                        }}
                        className="rounded bg-red-950/80 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-900"
                        title="Delete row"
                      >
                        Del
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
