"use client";

import { ReactNode, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

const MIN = 0.3;
const MAX = 2;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, Math.round(z * 100) / 100));

/** 圖表用的捲動區：右上角放大鏡，可放大、縮小、符合寬度（用 CSS zoom，版面與捲軸會跟著變）。 */
export function ZoomBox({ children, className = "hc-scroll" }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  const [open, setOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  function fit() {
    const s = scroller.current;
    const c = inner.current;
    if (!s || !c) return;
    c.style.zoom = "1";
    const need = c.scrollWidth;
    const avail = s.clientWidth - 40;
    setZoom(need > 0 ? clamp(Math.min(1, avail / need)) : 1);
  }

  return (
    <div className="zoom-wrap">
      <div className="zoom-ctl">
        {open && (
          <div className="zoom-panel" role="group" aria-label={t("縮放", "Zoom")}>
            <button onClick={() => setZoom(clamp(zoom - 0.1))} disabled={zoom <= MIN} aria-label={t("縮小", "Zoom out")}>−</button>
            <span className="zoom-pct" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(clamp(zoom + 0.1))} disabled={zoom >= MAX} aria-label={t("放大", "Zoom in")}>＋</button>
            <button onClick={() => setZoom(1)}>100%</button>
            <button onClick={fit}>{t("符合寬度", "Fit width")}</button>
          </div>
        )}
        <button className={`zoom-btn ${open ? "on" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t("縮放", "Zoom")} title={t("放大／縮小", "Zoom in / out")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5 21 21" />
            <path d="M8 10.5h5M10.5 8v5" />
          </svg>
        </button>
      </div>
      <div className={className} ref={scroller}>
        <div ref={inner} style={{ zoom }}>
          {children}
        </div>
      </div>
    </div>
  );
}
