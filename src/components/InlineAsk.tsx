"use client";

import { ReactNode, useCallback, useState } from "react";
import { tr } from "@/lib/i18n";

type Opts = { input?: boolean; inputType?: "text" | "date"; defaultValue?: string; okLabel?: string; danger?: boolean };
type Pending = { key: string; message: string; opts: Opts; value: string; resolve: (v: string | null) => void };

/**
 * 取代瀏覽器的 prompt／confirm：確認與輸入直接在原列（或原區塊）下方展開，不跳出視窗。
 * ask(key, 訊息, 選項) 回傳 Promise：按確定得到輸入的文字（確認類回傳 "ok"），取消得到 null。
 * panel(key) 放在要出現的位置；askRow(key, colSpan) 是表格用的整列版本。
 */
export function useInlineAsk() {
  const [p, setP] = useState<Pending | null>(null);

  const ask = useCallback(
    (key: string, message: string, opts: Opts = {}) =>
      new Promise<string | null>((resolve) => {
        setP((old) => {
          old?.resolve(null);
          return { key, message, opts, value: opts.defaultValue ?? "", resolve };
        });
      }),
    []
  );

  const finish = (v: string | null) => {
    if (!p) return;
    p.resolve(v);
    setP(null);
  };

  const panel = (key: string): ReactNode =>
    p && p.key === key ? (
      <div className="ask-panel" role="group" onClick={(e) => e.stopPropagation()}>
        <div className="ask-msg">{p.message}</div>
        <div className="ask-row">
          {p.opts.input && (
            <input
              autoFocus
              type={p.opts.inputType ?? "text"}
              value={p.value}
              onChange={(e) => setP({ ...p, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") finish(p.value);
                if (e.key === "Escape") finish(null);
              }}
            />
          )}
          <button className={p.opts.danger ? "danger" : "primary"} autoFocus={!p.opts.input} onClick={() => finish(p.opts.input ? p.value : "ok")}>
            {p.opts.okLabel ?? tr("確定", "OK")}
          </button>
          <button onClick={() => finish(null)}>{tr("取消", "Cancel")}</button>
        </div>
      </div>
    ) : null;

  const askRow = (key: string, colSpan: number): ReactNode =>
    p && p.key === key ? (
      <tr className="expand">
        <td colSpan={colSpan}>{panel(key)}</td>
      </tr>
    ) : null;

  const has = (key: string) => !!p && p.key === key;
  return { ask, panel, askRow, has };
}
