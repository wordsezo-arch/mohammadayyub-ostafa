/**
 * TradingView Advanced Chart embed.
 *
 * Uses the free TradingView widget (tv.js).  Position lines (entry, SL, TP)
 * are drawn via the widget's chart API once it is fully ready.
 *
 * ## Single-source-of-truth price bridge
 *
 * The widget runs in a sandboxed iframe but communicates with the parent via
 * `window.postMessage`.  Among the messages it posts are real-time quote
 * stream packets ("qsd") containing the same last-price (`lp`) it renders on
 * the chart.  We intercept those here and forward them to the terminal via the
 * `onPriceUpdate(price, symbol)` callback so the Buy/Sell buttons read from
 * the *identical* data stream as the chart — zero gap by construction.
 *
 * Known TV postMessage formats we handle:
 *
 *   { m: "qsd", p: [sessionId, { n: "OANDA:XAUUSD", s: "ok", v: { lp: number } }] }
 *   { m: "du",  p: [sessionId, { lp: number }] }
 *   { name: "quoteUpdate", data: { lp: number } }
 *
 * Reliability notes (widget lifecycle)
 * ------------------------------------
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
 * Internal symbol → TradingView symbol.
 * Must match the TradingView scanner symbols used by the backend feed
 * (priceFeed.ts) so chart and buttons read from the same data source.
 */
const TV_SYMBOLS: Record<string, string> = {
  XAUUSD: "OANDA:XAUUSD",
  BTCUSD: "BINANCE:BTCUSDT",
  EURUSD: "OANDA:EURUSD",
  GBPUSD: "OANDA:GBPUSD",
  ETHUSD: "BINANCE:ETHUSDT",
  US30:   "TVC:DJI",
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

// ── TV postMessage price extractor ────────────────────────────────────────────

/**
 * The TradingView widget iframe posts several message formats to the parent.
 * We look for any of them that carry a last-price (`lp`) value.
 * Returns the price as a number, or null if this message has no price.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractTvLastPrice(raw: unknown): number | null {
  if (raw == null || typeof raw !== "object") return null;
  const msg = raw as Record<string, unknown>;

  // Format A: { m: "qsd", p: [sessionId, { n: "SYMBOL", s: "ok", v: { lp: number } }] }
  // Format B: { m: "du",  p: [sessionId, { lp: number }] }
  if ((msg.m === "qsd" || msg.m === "du") && Array.isArray(msg.p) && msg.p.length >= 2) {
    const payload = msg.p[1] as Record<string, unknown>;
    // qsd wraps the quote data under .v
    const v = (payload.v ?? payload) as Record<string, unknown>;
    if (typeof v.lp === "number" && v.lp > 0) return v.lp;
  }

  // Format C: { name: "quoteUpdate", data: { lp: number } }
  if (msg.name === "quoteUpdate") {
    const d = msg.data as Record<string, unknown> | undefined;
    if (d && typeof d.lp === "number" && d.lp > 0) return d.lp;
  }

  return null;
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
  symbol:          string;
  interval?:       string;
  positionLines?:  PositionLine[];
  /** Called with (price, symbol) every time the TV widget emits a real-time quote tick. */
  onPriceUpdate?:  (price: number, symbol: string) => void;
}

export function TradingViewChart({
  symbol,
  interval      = "15",
  positionLines = [],
  onPriceUpdate,
}: TradingViewChartProps) {

  const wrapperRef       = useRef<HTMLDivElement>(null);
  const widgetRef        = useRef<TvWidget>(null);
  const chartReadyRef    = useRef(false);
  const lineEntityIds    = useRef<string[]>([]);
  const latestLinesRef   = useRef<PositionLine[]>(positionLines);
  const prevLinesKey     = useRef<string>("");
  const onPriceUpdateRef = useRef(onPriceUpdate);
  const symbolRef        = useRef(symbol);

  // Keep callback refs in sync so the message listener never captures a stale closure
  useEffect(() => { onPriceUpdateRef.current = onPriceUpdate; }, [onPriceUpdate]);
  useEffect(() => { symbolRef.current = symbol; },              [symbol]);

  // ── Global postMessage listener ───────────────────────────────────────────
  // Installed once; reads the active symbol and callback via refs so it never
  // needs to be torn down and re-added on symbol/callback changes.
  useEffect(() => {
    const handler = (evt: MessageEvent) => {
      const cb = onPriceUpdateRef.current;
      if (!cb) return;

      // Only accept messages from TradingView domains
      if (!evt.origin.includes("tradingview.com")) return;

      let data: unknown = evt.data;

      // TV sometimes sends raw strings — try to parse JSON
      if (typeof data === "string") {
        // Old socket.io framing: "~m~N~m~{...}"
        const m = data.match(/~m~\d+~m~(\{.+\})/);
        if (m) {
          try { data = JSON.parse(m[1]); } catch { return; }
        } else {
          try { data = JSON.parse(data); } catch { return; }
        }
      }

      const price = extractTvLastPrice(data);
      if (price !== null) {
        cb(price, symbolRef.current);
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  // intentionally empty deps — listener is installed once, uses refs internally
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Effect 1: create / recreate the widget on symbol or interval change ──────
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const wrapper = wrapperRef.current!;
    if (!wrapper) return;

    // Reset everything so Effect 2 treats the new chart as a fresh start
    chartReadyRef.current = false;
    lineEntityIds.current = [];
    prevLinesKey.current  = "";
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
    function phase1(w: TvWidget, attempt = 0) {
      if (cancelled || !wrapper.contains(div)) return;

      if (typeof w?.onChartReady === "function") {
        try {
          w.onChartReady(() => {
            if (cancelled || !wrapper.contains(div)) return;
            markReady(w);
          });
          return;
        } catch {
          // fall through to phase 2
        }
      }

      if (attempt < 50) {
        setTimeout(() => phase1(w, attempt + 1), 100);
      } else {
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
    latestLinesRef.current = positionLines;

    const key = JSON.stringify(positionLines);
    if (key === prevLinesKey.current) return;
    prevLinesKey.current = key;

    if (!chartReadyRef.current) return;

    const w = widgetRef.current;
    clearShapes(w, lineEntityIds.current);
    lineEntityIds.current = drawShapes(w, positionLines);
  }, [positionLines]);

  return <div ref={wrapperRef} className="w-full h-full" />;
}
