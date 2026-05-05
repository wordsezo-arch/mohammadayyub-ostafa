/**
 * TradingView Advanced Chart embed.
 *
 * Uses the free TradingView widget (tv.js).  Position lines (entry, SL, TP)
 * are drawn via the widget's chart API once it is fully ready.
 *
 * Reliability notes
 * -----------------
 * The widget constructor (`new TradingView.widget(...)`) returns before its
 * methods are bound — `onChartReady` is attached asynchronously via a
 * postMessage round-trip with the embedded iframe.  We therefore poll in two
 * phases:
 *
 *   Phase 1 – wait for `onChartReady` to appear on `w` (up to ~5 s, 100 ms
 *             intervals).  As soon as it's a function, register the callback
 *             and stop polling.
 *
 *   Phase 2 – if `onChartReady` never appears, fall back to probing
 *             `activeChart().createShape` (up to an additional ~15 s).
 *
 * The `cancelled` flag prevents any timer from touching state after the
 * effect is cleaned up (symbol change / unmount).
 */
import { useEffect, useRef } from "react";

// ── Public types ──────────────────────────────────────────────────────────────

export interface PositionLine {
  price:      number;
  color:      string;
  label:      string;
  lineStyle?: 0 | 1 | 2;
  lineWidth?: number;
}

// ── Symbol mapping ────────────────────────────────────────────────────────────

/**
 * TV symbol → TradingView symbol mapping.
 *
 * Each symbol is pinned to the EXACT same data source our backend uses so
 * the chart price and the BUY/SELL button price are always in sync:
 *
 *   BTCUSD / ETHUSD  →  BINANCE:BTCUSDT / BINANCE:ETHUSDT
 *                        (backend: Binance WebSocket miniTicker)
 *
 *   EURUSD / GBPUSD  →  OANDA:EURUSD / OANDA:GBPUSD
 *                        (backend: Yahoo Finance EURUSD=X / GBPUSD=X, ~5 s)
 *
 *   US30             →  CBOT:YM1!
 *                        (backend: Yahoo Finance YM=F — same Dow mini-futures contract)
 *
 *   XAUUSD  →  BINANCE:PAXGUSDT
 *               PAXG (Pax Gold) = 1 troy oz of physical gold on Binance.
 *               Backend uses the same Binance PAXG miniTicker WebSocket.
 *               Chart and buttons read from the IDENTICAL data stream → gap = 0.
 *               (TVC:GOLD was tried but is interbank spot; PAXG on Binance is
 *               a crypto token that trades at a small premium → $0.50+ gap.)
 *
 *   XAGUSD  →  TVC:SILVER  (backend: Stooq — no Binance silver token exists)
 *
 *   USDJPY           →  OANDA:USDJPY
 *                        (backend: Yahoo Finance USDJPY=X, ~5 s)
 */
const TV_SYMBOLS: Record<string, string> = {
  XAUUSD: "OANDA:XAUUSD",       // OANDA spot gold — matches backend Stooq XAU/USD
  BTCUSD: "BINANCE:BTCUSDT",
  EURUSD: "OANDA:EURUSD",
  GBPUSD: "OANDA:GBPUSD",
  ETHUSD: "BINANCE:ETHUSDT",
  US30:   "CBOT:YM1!",
  USDJPY: "OANDA:USDJPY",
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

// ── Chart API helpers ─────────────────────────────────────────────────────────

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
          shape:            "horizontal_line",
          lock:             true,
          disableSelection: true,
          overrides: {
            linecolor: line.color,
            linewidth:  line.lineWidth ?? 2,
            linestyle:  line.lineStyle ?? 0,
            showLabel:  true,
            text:       line.label,
            textcolor:  line.color,
            fontsize:   11,
            bold:       false,
          },
        },
      );
      if (id) ids.push(id as string);
    } catch { /* createShape not ready or line invalid — skip */ }
  }
  return ids;
}

// ── Component ─────────────────────────────────────────────────────────────────

let _uid = 0;

interface TradingViewChartProps {
  symbol:         string;
  interval?:      string;
  positionLines?: PositionLine[];
}

export function TradingViewChart({
  symbol,
  interval      = "15",
  positionLines = [],
}: TradingViewChartProps) {

  const wrapperRef     = useRef<HTMLDivElement>(null);
  const widgetRef      = useRef<TvWidget>(null);
  const chartReadyRef  = useRef(false);
  const lineEntityIds  = useRef<string[]>([]);
  const latestLinesRef = useRef<PositionLine[]>(positionLines);
  const prevLinesKey   = useRef<string>("");

  // ── Effect 1: create / recreate the widget on symbol or interval change ──────
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const wrapper = wrapperRef.current!;
    if (!wrapper) return;

    // Reset everything so Effect 2 treats the new chart as a fresh start
    chartReadyRef.current = false;
    lineEntityIds.current = [];
    prevLinesKey.current  = "";          // ← force Effect 2 to redraw after chart loads
    widgetRef.current     = null;
    wrapper.innerHTML     = "";

    const id  = `tv_${++_uid}`;
    const div = document.createElement("div");
    div.id          = id;
    div.style.width  = "100%";
    div.style.height = "100%";
    wrapper.appendChild(div);

    const tvSymbol = TV_SYMBOLS[symbol] ?? `OANDA:${symbol}`;
    let cancelled  = false;

    // ── Phase-1 poll: wait for `onChartReady` to be bound on the widget ──────
    // The widget constructor returns before its methods are attached (async
    // postMessage handshake), so we poll until `onChartReady` is a function.
    function phase1(w: TvWidget, attempt = 0) {
      if (cancelled || !wrapper.contains(div)) return;

      if (typeof w?.onChartReady === "function") {
        // Register the official callback — most reliable path
        try {
          w.onChartReady(() => {
            if (cancelled || !wrapper.contains(div)) return;
            markReady(w);
          });
          return; // callback registered; stop polling
        } catch {
          // onChartReady threw — fall through to phase 2 immediately
        }
      }

      if (attempt < 50) {
        // Poll every 100 ms for up to 5 s, then hand off to phase 2
        setTimeout(() => phase1(w, attempt + 1), 100);
      } else {
        // onChartReady never appeared — try activeChart() fallback
        phase2(w);
      }
    }

    // ── Phase-2 poll: probe activeChart().createShape directly ───────────────
    function phase2(w: TvWidget, attempt = 0) {
      if (cancelled || !wrapper.contains(div)) return;
      try {
        const chart = w?.activeChart?.();
        if (chart && typeof chart.createShape === "function") {
          markReady(w);
          return;
        }
      } catch { /* not ready yet */ }
      if (attempt < 30) setTimeout(() => phase2(w, attempt + 1), 500);
    }

    // ── markReady: set state and draw current position lines ─────────────────
    function markReady(w: TvWidget) {
      if (cancelled || !wrapper.contains(div)) return;
      chartReadyRef.current = true;
      widgetRef.current     = w;
      // Draw whatever trades are current for this symbol at this moment
      lineEntityIds.current = drawShapes(w, latestLinesRef.current);
      prevLinesKey.current  = JSON.stringify(latestLinesRef.current);
    }

    whenTvReady(() => {
      if (cancelled || !wrapper.contains(div)) return;

      // @ts-expect-error TradingView injected at runtime via tv.js
      const w: TvWidget = new window.TradingView.widget({
        container_id:        id,
        autosize:            true,
        symbol:              tvSymbol,
        interval:            interval,
        timezone:            "Etc/UTC",
        theme:               "dark",
        style:               "1",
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

      // Start polling immediately — phase1 will check onChartReady every 100 ms
      phase1(w);
    });

    return () => {
      cancelled             = true;
      chartReadyRef.current = false;
      lineEntityIds.current = [];
      widgetRef.current     = null;
      wrapper.innerHTML     = "";
    };
  // positionLines intentionally omitted — handled by Effect 2
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval]);

  // ── Effect 2: redraw lines when open-trade set changes ───────────────────────
  useEffect(() => {
    // Always keep the ref in sync so markReady() draws the freshest data
    latestLinesRef.current = positionLines;

    const key = JSON.stringify(positionLines);
    if (key === prevLinesKey.current) return;   // nothing changed — skip
    prevLinesKey.current = key;

    if (!chartReadyRef.current) return;         // chart loading — markReady() will draw

    const w = widgetRef.current;
    clearShapes(w, lineEntityIds.current);
    lineEntityIds.current = drawShapes(w, positionLines);
  }, [positionLines]);

  return <div ref={wrapperRef} className="w-full h-full" />;
}
