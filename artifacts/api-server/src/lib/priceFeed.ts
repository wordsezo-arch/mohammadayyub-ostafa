/**
 * Live price feed — two independent sources, fully resilient.
 *
 * ┌─ Binance WebSocket (free, no key, ~1 s latency)
 * │   Symbols: BTCUSD, ETHUSD via miniTicker stream
 * │   TradingView: BINANCE:BTCUSDT / BINANCE:ETHUSDT  ← exact match
 * │
 * └─ Yahoo Finance v8/chart (free, no key, ~5 s poll)
 *     Symbols: XAUUSD, XAGUSD, US30, EURUSD, GBPUSD, USDJPY
 *     Tickers: XAUUSD=X, XAGUSD=X, YM=F, EURUSD=X, GBPUSD=X, USDJPY=X
 *     TradingView: TVC:GOLD / TVC:SILVER / CBOT:YM1! / OANDA:EURUSD…
 *     Yahoo Finance regularMarketPrice is the same interbank/spot rate
 *     those TradingView symbols display → button and chart prices match.
 *
 * Every successful price update mutates BASE[symbol] and liveBid/liveAsk so
 * the WebSocket broadcast in index.ts always pushes the freshest real price.
 *
 * All polls are fire-and-forget (void) — failures log a warning and leave
 * the last known price intact.
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp } from "./prices";
import { logger } from "./logger";

// ── Helpers ───────────────────────────────────────────────────────────────────

let _onPriceChange: (() => void) | null = null;
export function onPriceUpdated(cb: () => void): void { _onPriceChange = cb; }

function applyPrice(sym: string, price: number) {
  if (!price || price <= 0 || !isFinite(price)) return;
  const dp     = priceDp(price);
  BASE[sym]    = price;
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = liveBid[sym]; // no spread — single mid-price
  _onPriceChange?.();           // push-on-change: notify WS server immediately
}

async function safeFetch(url: string, opts?: RequestInit): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      ...opts,
      signal: AbortSignal.timeout(8_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept":     "application/json",
        ...(opts?.headers ?? {}),
      },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

// ── Source 1: Yahoo Finance v8/chart — all non-crypto symbols ────────────────
//
// Yahoo Finance `regularMarketPrice` is the real-time interbank/spot rate for
// FX pairs and the last-trade price for futures — the exact same underlying
// data that TradingView's OANDA:*, TVC:GOLD/SILVER, and CBOT:YM1! display.
// Polling every 5 s keeps button prices within a tick of the chart.
//
// Ticker map:
//   XAUUSD  → XAUUSD=X  (XAU/USD spot — matches TVC:GOLD)
//   XAGUSD  → XAGUSD=X  (XAG/USD spot — matches TVC:SILVER)
//   US30    → YM=F       (Dow mini futures — matches CBOT:YM1!)
//   EURUSD  → EURUSD=X  (EUR/USD spot — matches OANDA:EURUSD)
//   GBPUSD  → GBPUSD=X  (GBP/USD spot — matches OANDA:GBPUSD)
//   USDJPY  → USDJPY=X  (USD/JPY spot — matches OANDA:USDJPY)

type YfChart = {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number };
    }>;
  };
};

const YF_TICKERS: Array<[string, string]> = [
  ["XAUUSD", "XAUUSD%3DX"],   // gold spot
  ["XAGUSD", "XAGUSD%3DX"],   // silver spot
  ["US30",   "YM%3DF"],        // Dow mini futures
  ["EURUSD", "EURUSD%3DX"],   // EUR/USD spot
  ["GBPUSD", "GBPUSD%3DX"],   // GBP/USD spot
  ["USDJPY", "USDJPY%3DX"],   // USD/JPY spot
];

async function pollYahoo(): Promise<void> {
  await Promise.all(
    YF_TICKERS.map(async ([sym, ticker]) => {
      const res = await safeFetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1m&range=1d&includePrePost=false`,
      );
      if (!res) return;
      try {
        const data  = await res.json() as YfChart;
        const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (price) {
          applyPrice(sym, price);
          logger.debug({ sym, price }, "Yahoo Finance update");
        }
      } catch { /* ignore */ }
    }),
  );
}

// ── Source 2: Binance WebSocket — BTCUSD / ETHUSD ────────────────────────────

type BinanceMiniTicker = { s?: string; c?: string };
type BinanceEnvelope   = { data?: BinanceMiniTicker };

function connectBinance(): void {
  const streams = "btcusdt@miniTicker/ethusdt@miniTicker";
  const ws      = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);

  ws.on("open",  () => logger.info("Binance stream connected (BTC/ETH real-time)"));

  ws.on("message", (raw) => {
    try {
      const msg  = JSON.parse(raw.toString()) as BinanceEnvelope;
      const data = msg.data;
      if (!data?.s || !data?.c) return;

      const price = parseFloat(data.c);
      const sym   = data.s === "BTCUSDT" ? "BTCUSD"
                  : data.s === "ETHUSDT" ? "ETHUSD"
                  : null;
      if (sym) applyPrice(sym, price);
    } catch { /* ignore malformed frames */ }
  });

  ws.on("close", () => {
    logger.warn("Binance stream closed — reconnecting in 5 s");
    setTimeout(connectBinance, 5_000);
  });

  ws.on("error", (err) => logger.warn({ err }, "Binance stream error"));
}

// ── Public initialiser ────────────────────────────────────────────────────────

export function startLivePriceFeed(): void {
  // Fire immediately on boot, then poll every 5 s
  void pollYahoo();
  setInterval(() => void pollYahoo(), 5_000);

  // Real-time BTC / ETH via Binance WebSocket (~1 s latency)
  connectBinance();

  logger.info("Live price feed started (Yahoo Finance 5 s [Gold/Silver/US30/Forex] + Binance WS [BTC/ETH])");
}
