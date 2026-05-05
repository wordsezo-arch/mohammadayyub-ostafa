/**
 * TradingView Advanced Chart embed.
 *
 * Price sync strategy (zero-gap):
 * ─────────────────────────────────────────────────────────────────────────────
 * The free TradingView widget (tv.js) communicates with its iframe via
 * window.postMessage. Every price tick the iframe receives from TradingView's
 * own WebSocket is forwarded to the parent page in the TradingView wire
 * protocol format (~m~N~m~{JSON}) and occasionally as plain JSON objects.
 *
 * We install a window "message" listener that parses BOTH formats and fires
 * the `onPriceTick` callback with (ourSymbol, rawPrice) the instant the
 * widget renders the new price — same moment the chart updates, zero gap.
 *
 * If the widget changes its internal message format, the server WebSocket
 * path (trading-context.tsx) continues to provide prices as a fallback.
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

// ── Symbol mappings ───────────────────────────────────────────────────────────

// CapitalCom data feeds show a single mid price — no separate bid/ask boxes.
// This prevents the confusing "two prices on the axis" that OANDA data caused.
// Binance and TVC already use single-price feeds.
const TV_SYMBOLS: Record<string, string> = {
  XAUUSD: "CAPITALCOM:XAUUSD",
  BTCUSD: "BINANCE:BTCUSDT",
  EURUSD: "CAPITALCOM:EURUSD",
  GBPUSD: "CAPITALCOM:GBPUSD",
  ETHUSD: "BINANCE:ETHUSDT",
  US30:   "CAPITALCOM:US30",
  USDJPY: "CAPITALCOM:USDJPY",
  XAGUSD: "CAPITALCOM:XAGUSD",
};

/** Reverse map: TradingView symbol → our internal symbol */
const TV_SYMBOLS_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(TV_SYMBOLS).map(([k, v]) => [v, k]),
);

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

// ── TradingView wire-protocol parser ──────────────────────────────────────────
// The widget iframe forwards packets in the format: ~m~{len}~m~{json}

function parseTvWirePackets(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const header = text.substring(i).match(/^~m~(\d+)~m~/);
    if (!header) break;
    const skip = header[0].length;
    const len  = parseInt(header[1], 10);
    out.push(text.substring(i + skip, i + skip + len));
    i += skip + len;
  }
  return out;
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
  /** Called with (ourSymbol, rawPrice) on every real-time tick intercepted
   *  from the widget's postMessage stream. Fires at the same time the chart
   *  visually updates — use this price for the Buy/Sell buttons for zero gap. */
  onPriceTick?:   (symbol: string, price: number) => void;
}

export function TradingViewChart({
  symbol,
  interval      = "15",
  positionLines = [],
  onPriceTick,
}: TradingViewChartProps) {

  const wrapperRef     = useRef<HTMLDivElement>(null);
  const widgetRef      = useRef<TvWidget>(null);
  const chartReadyRef  = useRef(false);
  const lineEntityIds  = useRef<string[]>([]);
  const latestLinesRef = useRef<PositionLine[]>(positionLines);
  const prevLinesKey   = useRef<string>("");
  const onTickRef      = useRef(onPriceTick);
  onTickRef.current    = onPriceTick;   // always latest without re-running effects

  // ── Effect: postMessage listener — intercepts TradingView widget price ticks ─
  // The TradingView widget iframe forwards its internal WebSocket packets to the
  // parent page via postMessage. We parse the TradingView wire protocol
  // (~m~N~m~JSON) and several JSON envelope formats to extract `lp` (last price).
  useEffect(() => {
    const handleMessage = (evt: MessageEvent) => {
      try {
        const raw = evt.data;

        // ── Path A: wire protocol string ~m~N~m~{JSON} ────────────────────────
        if (typeof raw === "string" && raw.includes("~m~")) {
          for (const packet of parseTvWirePackets(raw)) {
            if (!packet.startsWith("{")) continue;
            try {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const msg = JSON.parse(packet) as any;
              // qsd = Quote Set Data (live tick)
              if (msg.m === "qsd" && Array.isArray(msg.p) && msg.p.length >= 2) {
                const info  = msg.p[1];
                // Prefer `bid` (exact price the chart renders) over `lp` (last/mid).
                // For single-price feeds (CapitalCom, Binance, TVC) `bid` is absent → falls back to `lp`.
                const lp    = info?.v?.bid ?? info?.v?.lp;
                const tvSym = info?.n as string | undefined;
                if (typeof lp === "number" && lp > 0 && tvSym) {
                  const ourSym = TV_SYMBOLS_REVERSE[tvSym];
                  if (ourSym) onTickRef.current?.(ourSym, lp);
                }
              }
            } catch { /* skip malformed packet */ }
          }
          return;
        }

        // ── Path B: plain JSON object ─────────────────────────────────────────
        if (raw && typeof raw === "object") {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const msg = raw as any;

          // {name:"quoteUpdate", data:{n:"OANDA:XAUUSD", lp:4535.27}} or
          // {name:"quoteUpdate", data:{n:"...", v:{lp:4535.27}}}
          if (msg.name === "quoteUpdate" || msg.name === "quote_update") {
            const data  = msg.data ?? msg;
            const lp    = data?.bid ?? data?.lp ?? data?.v?.bid ?? data?.v?.lp ?? data?.price;
            const tvSym = data?.n  ?? data?.symbol;
            if (typeof lp === "number" && lp > 0 && tvSym) {
              const ourSym = TV_SYMBOLS_REVERSE[tvSym as string];
              if (ourSym) onTickRef.current?.(ourSym, lp);
            }
          }

          // {m:"qsd", p:[session, {n:"...", v:{lp:...}}]}
          if (msg.m === "qsd" && Array.isArray(msg.p) && msg.p.length >= 2) {
            const info  = msg.p[1];
            const lp    = info?.v?.bid ?? info?.v?.lp;
            const tvSym = info?.n as string | undefined;
            if (typeof lp === "number" && lp > 0 && tvSym) {
              const ourSym = TV_SYMBOLS_REVERSE[tvSym];
              if (ourSym) onTickRef.current?.(ourSym, lp);
            }
          }
        }

        // ── Path C: JSON-encoded string ───────────────────────────────────────
        if (typeof raw === "string" && raw.startsWith("{")) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const msg = JSON.parse(raw) as any;
            const lp  = msg?.bid ?? msg?.lp ?? msg?.price ?? msg?.data?.bid ?? msg?.data?.lp ?? msg?.v?.bid ?? msg?.v?.lp;
            const tvSym = msg?.n ?? msg?.symbol ?? msg?.data?.n ?? msg?.data?.symbol;
            if (typeof lp === "number" && lp > 0 && tvSym) {
              const ourSym = TV_SYMBOLS_REVERSE[tvSym as string];
              if (ourSym) onTickRef.current?.(ourSym, lp);
            }
          } catch { /* ignore */ }
        }
      } catch { /* ignore any top-level parse failure */ }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);   // runs once per mount — onTickRef always holds latest callback

  // ── Effect 1: create / recreate the widget on symbol or interval change ──────
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const wrapper = wrapperRef.current!;
    if (!wrapper) return;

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

    // ── markReady ─────────────────────────────────────────────────────────────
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
        disabled_features: [
          "show_bid_ask_labels",     // hides the blue ask / red bid price boxes on right axis
          "show_last_bid_ask",       // hides bid/ask last-price markers
          "show_spread_operator",    // hides spread display
        ],
        enabled_features: [],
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
