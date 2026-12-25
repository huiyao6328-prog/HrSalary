"use client";

import { ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { getLang } from "@/lib/i18n";

/**
 * 列表表格的共用功能：點欄位名稱排序（升冪 → 降冪 → 還原）、拖曳欄位右緣調整欄寬、
 * 雙擊欄位右緣還原欄寬。用法：
 *
 *   const grid = useGrid();
 *   const sorted = grid.sortRows(rows, { code: (r) => r.code, name: (r) => nameOf(r) });
 *   <GridTable grid={grid}>
 *     <thead><tr><GridTh grid={grid} id="code">代碼</GridTh> …</tr></thead>
 *     <tbody>{sorted.map(…)}</tbody>
 *   </GridTable>
 */

type Dir = "asc" | "desc";
export type Getter<T> = (row: T) => unknown;

export type Grid = {
  sort: { id: string; dir: Dir } | null;
  toggle: (id: string) => void;
  widths: Record<string, number>;
  frozen: boolean;
  tableRef: React.RefObject<HTMLTableElement | null>;
  startResize: (id: string, e: React.PointerEvent) => void;
  resetWidths: () => void;
  sortRows: <T>(rows: T[], getters: Record<string, Getter<T>>) => T[];
};

const MIN_WIDTH = 48;

export function useGrid(): Grid {
  const [sort, setSort] = useState<{ id: string; dir: Dir } | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [frozen, setFrozen] = useState(false);
  const tableRef = useRef<HTMLTableElement | null>(null);

  const toggle = useCallback((id: string) => {
    setSort((s) => (!s || s.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : null));
  }, []);

  const resetWidths = useCallback(() => {
    setWidths({});
    setFrozen(false);
  }, []);

  const startResize = useCallback(
    (id: string, e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const table = tableRef.current;
      if (!table) return;
      // 第一次拖曳時，把目前每一欄的實際寬度記下來，再改成固定欄寬
      let base = widths;
      if (!frozen) {
        base = {};
        table.querySelectorAll<HTMLElement>("thead th[data-col-id]").forEach((th) => {
          base[th.dataset.colId!] = Math.round(th.getBoundingClientRect().width);
        });
        setWidths(base);
        setFrozen(true);
      }
      const startX = e.clientX;
      const startW = base[id] ?? MIN_WIDTH;
      const target = e.currentTarget as HTMLElement;
      target.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const w = Math.max(MIN_WIDTH, Math.round(startW + ev.clientX - startX));
        setWidths((cur) => ({ ...cur, [id]: w }));
      };
      const up = () => {
        target.removeEventListener("pointermove", move);
        target.removeEventListener("pointerup", up);
        target.removeEventListener("pointercancel", up);
      };
      target.addEventListener("pointermove", move);
      target.addEventListener("pointerup", up);
      target.addEventListener("pointercancel", up);
    },
    [widths, frozen]
  );

  const sortRows = useCallback(
    <T,>(rows: T[], getters: Record<string, Getter<T>>): T[] => {
      if (!sort || !getters[sort.id]) return rows;
      const get = getters[sort.id];
      const collator = new Intl.Collator(getLang() === "en" ? "en" : "zh-Hant-TW", { numeric: true, sensitivity: "base" });
      const empty = (v: unknown) => v === null || v === undefined || v === "" || v === "—";
      const sign = sort.dir === "asc" ? 1 : -1;
      return rows
        .map((r, i) => ({ r, i, v: get(r) }))
        .sort((a, b) => {
          // 空值一律排最後，不受升降冪影響
          if (empty(a.v) || empty(b.v)) return empty(a.v) && empty(b.v) ? a.i - b.i : empty(a.v) ? 1 : -1;
          let c: number;
          if (typeof a.v === "number" && typeof b.v === "number") c = a.v - b.v;
          else if (typeof a.v === "boolean" && typeof b.v === "boolean") c = Number(a.v) - Number(b.v);
          else c = collator.compare(String(a.v), String(b.v));
          return c * sign || a.i - b.i;
        })
        .map((x) => x.r);
    },
    // 語言切換時要重排（中文、英文的排序規則不同）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sort, getLang()]
  );

  return useMemo(
    () => ({ sort, toggle, widths, frozen, tableRef, startResize, resetWidths, sortRows }),
    [sort, toggle, widths, frozen, startResize, resetWidths, sortRows]
  );
}

export function GridTable({ grid, children, className }: { grid: Grid; children: ReactNode; className?: string }) {
  const total = grid.frozen ? Object.values(grid.widths).reduce((a, b) => a + b, 0) : undefined;
  return (
    <div className="grid-scroll">
      <table
        ref={grid.tableRef}
        className={`${grid.frozen ? "frozen" : ""} ${className ?? ""}`.trim()}
        style={grid.frozen ? { width: total } : undefined}
      >
        {children}
      </table>
    </div>
  );
}

/** 欄位 id 看起來是代碼／狀態／日期／數字時，欄寬用最小（剛好放得下內容） */
const MIN_COL = /^(__status|__version|__from|__to|__key|__actions|code|no|state|status|version|from|to|time|total|kind|type|role|count|operators|helpers|hours|kw|kwh|cost|area|req|cur|joined|by|action|sort_?order|level.*|.*_no|.*_code|.*_date|.*_on|.*_at|.*_count|.*_qty|.*_order)$/i;

export function GridTh({
  grid,
  id,
  children,
  sortable = true,
  resizable = true,
  size,
}: {
  grid: Grid;
  id: string;
  children?: ReactNode;
  sortable?: boolean;
  resizable?: boolean;
  /** "min" = 最小欄寬（代碼、狀態、數字、日期）；"auto" = 分剩下的空間。沒給就依欄位 id 判斷 */
  size?: "min" | "auto";
}) {
  const dir = grid.sort?.id === id ? grid.sort.dir : null;
  const width = grid.widths[id];
  return (
    <th
      data-col-id={id}
      style={width ? { width } : undefined}
      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
      className={`grid-th${(size ?? (MIN_COL.test(id) ? "min" : "auto")) === "min" ? " col-min" : ""}`}
    >
      {sortable && children ? (
        <button type="button" className="th-sort" onClick={() => grid.toggle(id)}>
          <span>{children}</span>
          <span className={`sort-ind ${dir ? "on" : ""}`} aria-hidden>
            {dir === "asc" ? "▲" : dir === "desc" ? "▼" : "↕"}
          </span>
        </button>
      ) : (
        children
      )}
      {resizable && (
        <span
          className="col-resizer"
          role="separator"
          aria-orientation="vertical"
          onPointerDown={(e) => grid.startResize(id, e)}
          onDoubleClick={grid.resetWidths}
        />
      )}
    </th>
  );
}
