/**
 * TradingView Advanced Chart embed.
 *
 * Uses the free TradingView widget (tv.js) which ships the full Advanced
 * Charting Library:  all drawing tools, all indicators, all timeframes.
 * No API key or licence required for embeds.
 */
import { useEffect, useRef } from "react";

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
  s.src   = "https://s3.tradingview.com/tv.js";
  s.async = true;
  s.onload = () => {
    scriptStatus = "loaded";
    pendingCallbacks.splice(0).forEach(fn => fn());
  };
  s.onerror = () => {
    scriptStatus = "error";
    pendingCallbacks.splice(0);
  };
  document.head.appendChild(s);
}

// ── Component ────────────────────────────────────────────────────────────────
interface TradingViewChartProps {
  symbol:   string;
  /** TradingView interval string – defaults to 15 (M15) */
  interval?: string;
}

let _uid = 0;

export function TradingViewChart({ symbol, interval = "15" }: TradingViewChartProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    // Each symbol change gets a fresh inner div with a unique id
    const id  = `tv_${++_uid}`;
    const div = document.createElement("div");
    div.id    = id;
    div.style.width  = "100%";
    div.style.height = "100%";
    wrapper.innerHTML = "";
    wrapper.appendChild(div);

    const tvSymbol = TV_SYMBOLS[symbol] ?? `OANDA:${symbol}`;

    whenTvReady(() => {
      // Guard: component may have unmounted or symbol changed while script was loading
      if (!wrapper.contains(div)) return;

      // @ts-expect-error TradingView is injected via script tag at runtime
      new window.TradingView.widget({
        container_id:       id,
        autosize:           true,
        symbol:             tvSymbol,
        interval:           interval,
        timezone:           "Etc/UTC",
        theme:              "dark",
        style:              "1",       // candles
        locale:             "en",
        toolbar_bg:         "#0a0b0e",
        enable_publishing:  false,
        allow_symbol_change: false,    // we control symbol from the watchlist
        hide_side_toolbar:  false,     // keep drawing toolbar
        hide_top_toolbar:   false,     // keep timeframe / indicator toolbar
        withdateranges:     true,
        save_image:         false,
        show_popup_button:  false,
        // Pre-load common indicators
        studies: [
          "RSI@tv-basicstudies",
          "MASimple@tv-basicstudies",
        ],
      });
    });

    return () => {
      wrapper.innerHTML = "";
    };
  // Re-run whenever symbol or interval changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval]);

  return <div ref={wrapperRef} className="w-full h-full" />;
}
