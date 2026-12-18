"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { dbErrorMessage } from "@/lib/errors";
import { localName } from "@/lib/i18n";

export type Row = Record<string, any>;
export type Order = { column: string; ascending?: boolean }[];

/** 讀取本公司某張表的全部資料（RLS 已限制只能看到自己公司）。 */
export function useRows(table: string, tenantId: string, order: Order = [], select = "*") {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const orderKey = JSON.stringify(order);

  const reload = useCallback(async () => {
    let q = supabase.from(table).select(select).eq("tenant_id", tenantId);
    for (const o of JSON.parse(orderKey) as Order) q = q.order(o.column, { ascending: o.ascending ?? true });
    const { data, error } = await q;
    setLoading(false);
    if (error) setError(dbErrorMessage(error));
    else {
      setError("");
      setRows((data ?? []) as unknown as Row[]);
    }
  }, [table, tenantId, orderKey, select]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { rows, loading, error, reload };
}

export type Option = { value: string; label: string; inactive?: boolean };

export function toOptions(rows: Row[], label: (r: Row) => string, isActive: (r: Row) => boolean = (r) => r.is_active !== false): Option[] {
  return rows.map((r) => ({ value: r.id, label: label(r), inactive: !isActive(r) }));
}

/** 「代碼 名稱」，名稱依目前語言 */
export const codeName = (r: Row) => `${r.code} ${localName(r)}`;

export function today(): string {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
