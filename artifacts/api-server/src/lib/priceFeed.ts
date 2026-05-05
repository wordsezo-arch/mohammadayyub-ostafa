/**
 * Live price feed — four independent sources, fully resilient.
 *
 * ┌─ Binance WebSocket (free, no key, ~1 s latency)
 * │   Symbols: BTCUSD, ETHUSD via miniTicker stream
 * │
 * ├─ Stooq CSV (free, no key, ~5 s poll)
 * │   Symbols: XAUUSD, XAGUSD — gold/silver SPOT price
 * │   → matches TradingView TVC:GOLD / TVC:SILVER within $1–2
 * │
 * ├─ Yahoo Finance v8/chart (free, no key, ~5 s poll)
 * │   Symbol: US30 via YM=F (Dow Jones mini futures)
 * │
 * └─ ExchangeRate API / open.er-api.com (free, no key, ~30 s poll)
 *     Symbols: EURUSD, GBPUSD, USDJPY
 *
 * Every successful price update also mutates BASE[symbol] so the
 * tick-loop in index.ts always broadcasts the freshest real price.
 *
 * All polls are fire-and-forget (void) — failures log a warning and
 * leave the last known price intact.
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp } from "./prices";
import { logger } from "./logger";

// ── Helpers ───────────────────────────────────────────────────────────────────

// Registered by index.ts — called immediately after every price update so the
// WS server can push to clients without waiting for the next tick-loop interval.
let _onPriceChange: (() => void) | null = null;
export function onPriceUpdated(cb: () => void): void { _onPriceChange = cb; }

function applyPrice(sym: string, price: number) {
  if (!price || price <= 0 || !isFinite(price)) return;
  const dp     = priceDp(price);
  BASE[sym]    = price;
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = liveBid[sym]; // no spread — single mid-price
  _onPriceChange?.();           // push-on-change: notify immediately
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

// ── Source 1: Stooq CSV — XAUUSD / XAGUSD (gold/silver SPOT) ─────────────────
// URL: https://stooq.com/q/l/?s=xauusd&f=sd2t2ohlcv&h&e=csv
// Response (CSV): Symbol,Date,Time,Open,High,Low,Close,Volume
//                 XAUUSD,2026-05-05,03:22:44,4524.245,4540.065,4513.715,4539.735,
//
// The Close column (index 6) is the spot price and tracks TradingView TVC:GOLD
// within $1–2, far closer than futures (GC=F) which trade $5–8 above spot.

const STOOQ_TARGETS: Array<[string, string]> = [
  ["XAUUSD", "https://stooq.com/q/l/?s=xauusd&f=sd2t2ohlcv&h&e=csv"],
  ["XAGUSD", "https://stooq.com/q/l/?s=xagusd&f=sd2t2ohlcv&h&e=csv"],
];

async function pollGoldSilver(): Promise<void> {
  await Promise.all(
    STOOQ_TARGETS.map(async ([sym, url]) => {
      const res = await safeFetch(url);
      if (!res) return;
      try {
        const text = await res.text();
        // Skip header line; data line: Symbol,Date,Time,Open,High,Low,Close,Volume
        const lines = text.trim().split("\n");
        const data  = lines[1]?.split(",");
        if (!data || data.length < 7) return;
        const price = parseFloat(data[6]);   // Close column
        if (price > 0) {
          applyPrice(sym, price);
          logger.debug({ sym, price }, "Stooq spot update");
        }
      } catch { /* ignore */ }
    }),
  );
}

// ── Source 2: Yahoo Finance v8/chart — US30 (YM=F mini Dow futures) ──────────

type YfChart = {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number };
    }>;
  };
};

async function pollUS30(): Promise<void> {
  const res = await safeFetch(
    "https://query1.finance.yahoo.com/v8/finance/chart/YM%3DF?interval=1m&range=1d&includePrePost=false",
  );
  if (!res) return;
  try {
    const data  = await res.json() as YfChart;
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (price) {
      applyPrice("US30", price);
      logger.debug({ price }, "US30 Yahoo v8 update");
    }
  } catch { /* ignore */ }
}

// ── Source 2: Yahoo Finance v8/chart — EURUSD / GBPUSD / USDJPY ──────────────
// Uses the same endpoint as US30 (YM=F) but with forex tickers:
//   EURUSD=X, GBPUSD=X, USDJPY=X
// Yahoo Finance tracks the OANDA/interbank spot rate — exactly what
// TradingView's OANDA:EURUSD / OANDA:GBPUSD / OANDA:USDJPY symbols show.
// Polled every 5 s (same cadence as US30) so button prices stay tight to chart.

const FOREX_TICKERS: Array<[string, string]> = [
  ["EURUSD", "EURUSD%3DX"],
  ["GBPUSD", "GBPUSD%3DX"],
  ["USDJPY", "USDJPY%3DX"],
];

async function pollForex(): Promise<void> {
  await Promise.all(
    FOREX_TICKERS.map(async ([sym, ticker]) => {
      const res = await safeFetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1m&range=1d&includePrePost=false`,
      );
      if (!res) return;
      try {
        const data  = await res.json() as YfChart;
        const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (price) {
          applyPrice(sym, price);
          logger.debug({ sym, price }, "Yahoo Finance forex update");
        }
      } catch { /* ignore */ }
    }),
  );
}

// ── Source 3: Binance WebSocket — BTCUSD / ETHUSD ───────────────────────────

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
  // Fire all REST polls immediately on boot, then on staggered intervals:
  //   Stooq CSV     : every 5 s  — XAUUSD / XAGUSD spot price (matches TVC:GOLD)
  //   Yahoo Finance : every 5 s  — US30 via YM=F mini Dow futures
  //   Forex         : every 30 s — ExchangeRate API (hourly source)
  void pollGoldSilver();
  void pollUS30();
  void pollForex();

  setInterval(() => void pollGoldSilver(), 5_000);
  setInterval(() => void pollUS30(),       5_000);
  setInterval(() => void pollForex(),      5_000);  // Yahoo Finance EURUSD=X / GBPUSD=X / USDJPY=X

  // Real-time BTC / ETH via Binance WebSocket (~1 s latency)
  connectBinance();

  logger.info("Live price feed started (Stooq 5 s [Gold/Silver SPOT] + Yahoo 5 s [US30 + Forex] + Binance WS [BTC/ETH])");
}
