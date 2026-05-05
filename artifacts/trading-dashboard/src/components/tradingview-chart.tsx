/**
 * TradingView Advanced Chart embed.
 *
 * Uses the free TradingView widget (tv.js) — full drawing toolbar, all
 * indicators, all timeframes, no licence required.
 *
 * Supports programmatic horizontal lines for open-position entry/SL/TP,
 * drawn via the widget's chart API after onChartReady fires.
 */
import { useEffect, useRef } from "react";

// ── Public types ──────────────────────────────────────────────────────────────

export interface PositionLine {
  price:      number;
  color:      string;   // hex, e.g. "#22c55e"
  label:      string;   // text shown on the line
  lineStyle?: 0 | 1 | 2; // 0 = solid, 1 = dotted, 2 = dashed
  lineWidth?: number;
}

// ── Symbol mapping ────────────────────────────────────────────────────────────

const TV_SYMBOLS: Record<string, string> = {
  XAUUSD: "TVC:GOLD",
  BTCUSD: "COINBASE:BTCUSD",
  EURUSD: "FX:EURUSD",
  GBPUSD: "FX:GBPUSD",
  ETHUSD: "COINBASE:ETHUSD",
  US30:   "FOREXCOM:US30",
  USDJPY: "FX:USDJPY",
  XAGUSD: "TVC:SILVER",
};

// ── Script loader (singleton) ─────────────────────────────────────────────────

type ScriptStatus = "idle" | "loading" | "loaded" | "error";
let scriptStatus: ScriptStatus = "idle";
const pendingCallbacks: Array<() => void> = [];

function whenTvReady(cb: () => void) {
  if (scriptStatus === "loaded") { cb(); return; }
  pendingCallbacks.push(cb);
  if (scriptStatus !== "idle") return;
  scriptStatus = "loading";
  const s = document.createElement("script");
  s.src     = "https://s3.tradingview.com/tv.js";
  s.async   = true;
  s.onload  = () => { scriptStatus = "loaded"; pendingCallbacks.splice(0).forEach(fn => fn()); };
  s.onerror = () => { scriptStatus = "error";  pendingCallbacks.splice(0); };
  document.head.appendChild(s);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TvWidget = any;

function safeChart(w: TvWidget) {
  try { return w?.activeChart?.() ?? null; } catch { return null; }
}

function clearShapes(widget: TvWidget, ids: string[]): void {
  if (!widget || ids.length === 0) return;
  const chart = safeChart(widget);
  if (!chart) return;
  for (const id of ids) {
    try { chart.removeEntity(id); } catch { /* shape may already be gone */ }
  }
}

function drawShapes(widget: TvWidget, lines: PositionLine[]): string[] {
  if (!widget || lines.length === 0) return [];
  const chart = safeChart(widget);
  if (!chart) return [];
  const nowSec = Math.floor(Date.now() / 1000);
  const ids: string[] = [];
  for (const line of lines) {
    try {
      const id = chart.createShape(
        { time: nowSec, price: line.price },
        {
          shape:              "horizontal_line",
          lock:               true,
          disableSelection:   true,
          overrides: {
            linecolor:   line.color,
            linewidth:   line.lineWidth ?? 2,
            linestyle:   line.lineStyle ?? 0,
            showLabel:   true,
            text:        line.label,
            textcolor:   line.color,
            fontsize:    11,
            bold:        false,
          },
        },
      );
      if (id) ids.push(id as string);
    } catch { /* createShape failed for this line */ }
  }
  return ids;
}

// ── Component ────────────────────────────────────────────────────────────────

let _uid = 0;

interface TradingViewChartProps {
  symbol:         string;
  interval?:      string;
  positionLines?: PositionLine[];
}

export function TradingViewChart({
  symbol,
  interval       = "15",
  positionLines  = [],
}: TradingViewChartProps) {

  const wrapperRef       = useRef<HTMLDivElement>(null);
  // Refs that outlive individual effects
  const widgetRef        = useRef<TvWidget>(null);
  const chartReadyRef    = useRef(false);
  const lineEntityIds    = useRef<string[]>([]);
  const latestLinesRef   = useRef<PositionLine[]>(positionLines);
  const prevLinesKey     = useRef<string>("");

  // ── Effect 1: initialise/re-initialise widget when symbol or interval changes
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    // Tear down previous widget state
    chartReadyRef.current   = false;
    lineEntityIds.current   = [];
    widgetRef.current       = null;
    wrapper.innerHTML       = "";

    const id  = `tv_${++_uid}`;
    const div = document.createElement("div");
    div.id          = id;
    div.style.width  = "100%";
    div.style.height = "100%";
    wrapper.appendChild(div);

    const tvSymbol = TV_SYMBOLS[symbol] ?? `OANDA:${symbol}`;

    // Track whether this particular effect instance has been cleaned up
    let cancelled = false;

    /** Attempt to mark the chart ready and draw initial position lines.
     *  Polls activeChart() every 500 ms (up to 20 s) because the free tv.js
     *  widget may not expose onChartReady on all versions / environments. */
    function waitForChart(w: TvWidget, attempt = 0) {
      if (cancelled || !wrapper.contains(div)) return;
      try {
        const chart = w?.activeChart?.();
        if (chart) {
          chartReadyRef.current = true;
          lineEntityIds.current = drawShapes(w, latestLinesRef.current);
          prevLinesKey.current  = JSON.stringify(latestLinesRef.current);
          return; // success — stop polling
        }
      } catch { /* chart not ready yet */ }
      if (attempt < 40) setTimeout(() => waitForChart(w, attempt + 1), 500);
    }

    whenTvReady(() => {
      if (cancelled || !wrapper.contains(div)) return; // unmounted / symbol changed

      // @ts-expect-error TradingView injected at runtime
      const w: TvWidget = new window.TradingView.widget({
        container_id:        id,
        autosize:            true,
        symbol:              tvSymbol,
        interval:            interval,
        timezone:            "Etc/UTC",
        theme:               "dark",
        style:               "1",   // candlesticks
        locale:              "en",
        toolbar_bg:          "#0a0b0e",
        enable_publishing:   false,
        allow_symbol_change: false,
        hide_side_toolbar:   false,
        hide_top_toolbar:    false,
        withdateranges:      true,
        save_image:          false,
        show_popup_button:   false,
        studies: [
          "RSI@tv-basicstudies",
          "MASimple@tv-basicstudies",
        ],
      });

      widgetRef.current = w;

      // Prefer onChartReady callback; fall back to polling if unavailable
      try {
        if (typeof w?.onChartReady === "function") {
          w.onChartReady(() => {
            if (cancelled || !wrapper.contains(div)) return;
            chartReadyRef.current = true;
            lineEntityIds.current = drawShapes(w, latestLinesRef.current);
            prevLinesKey.current  = JSON.stringify(latestLinesRef.current);
          });
        } else {
          // Polling fallback — starts after 1 s to let the iframe load first
          setTimeout(() => waitForChart(w), 1000);
        }
      } catch {
        setTimeout(() => waitForChart(w), 1000);
      }
    });

    return () => {
      cancelled = true;
      chartReadyRef.current = false;
      lineEntityIds.current = [];
      widgetRef.current     = null;
      wrapper.innerHTML     = "";
    };
  // Only re-run when symbol/interval change — positionLines are handled below
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval]);

  // ── Effect 2: redraw position lines when the set of open trades changes
  useEffect(() => {
    latestLinesRef.current = positionLines;

    // Avoid unnecessary redraws (trades poll every 2 s but data rarely changes)
    const key = JSON.stringify(positionLines);
    if (key === prevLinesKey.current) return;
    prevLinesKey.current = key;

    if (!chartReadyRef.current) return; // chart not ready yet — will draw in onChartReady

    const w = widgetRef.current;
    clearShapes(w, lineEntityIds.current);
    lineEntityIds.current = drawShapes(w, positionLines);
  }, [positionLines]);

  return <div ref={wrapperRef} className="w-full h-full" />;
}
