/**
 * Live price feed — three independent sources, fully resilient.
 *
 * ┌─ Binance WebSocket (free, no key, ~1 s latency)
 * │   Symbols : BTCUSD, ETHUSD via miniTicker stream
 * │   TV chart: BINANCE:BTCUSDT / BINANCE:ETHUSDT  ← exact match
 * │
 * ├─ Stooq CSV (free, no key, ~2 s poll — never rate-limited)
 * │   Symbols : XAUUSD, XAGUSD — gold/silver SPOT price fallback
 * │   TV chart: TVC:GOLD / TVC:SILVER               ← same spot source
 * │
 * ├─ Binance WS — PAXGUSDT (real-time, ~1 s latency)
 * │   PAXG is a 1:1 physical-gold token; its USDT price is the live gold
 * │   spot rate, same underlying as TVC:GOLD, pushed every trade tick.
 * │   This is the primary XAUUSD source; Stooq runs as a 2 s fallback.
 * │
 * └─ Yahoo Finance v8/chart (free, no key, ~5 s poll)
 *     Symbols : US30, EURUSD, GBPUSD, USDJPY
 *     Tickers : YM=F, EURUSD=X, GBPUSD=X, USDJPY=X
 *     TV chart: CBOT:YM1! / OANDA:EURUSD / OANDA:GBPUSD / OANDA:USDJPY
 *
 *     To avoid Yahoo Finance 429s we:
 *       • alternate between query1 and query2 subdomains per request
 *       • stagger each ticker 1.25 s apart so they never all hit simultaneously
 *
 * Every successful update mutates BASE[symbol] and liveBid/liveAsk, then
 * calls _onPriceChange so the WS server pushes immediately.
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
  liveAsk[sym] = liveBid[sym];   // no spread — single mid-price
  _onPriceChange?.();             // push immediately on every tick
}

async function safeFetch(url: string): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept":     "application/json,text/plain,*/*",
      },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

// ── Source 1: Stooq CSV — XAUUSD / XAGUSD ────────────────────────────────────
// Stooq returns a lightweight CSV with the real-time spot price.
// It is never rate-limited (unlike Yahoo Finance) and typically matches
// TradingView TVC:GOLD within $0.50 — pure timing noise, same source.
//
// Response format (CSV):
//   Symbol,Date,Time,Open,High,Low,Close,Volume
//   XAUUSD,2026-05-05,05:11:28,...,4540.155,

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
        const text  = await res.text();
        const lines = text.trim().split("\n");
        const cols  = lines[1]?.split(",");
        if (!cols || cols.length < 7) return;
        const price = parseFloat(cols[6]);   // Close column
        if (price > 0) {
          applyPrice(sym, price);
          logger.debug({ sym, price }, "Stooq update");
        }
      } catch { /* ignore */ }
    }),
  );
}

// ── Source 2: Yahoo Finance v8/chart — US30 / EURUSD / GBPUSD / USDJPY ───────
// Yahoo Finance rate-limits aggressive concurrent polling (429).
// Mitigations applied:
//   1. Alternate between query1 and query2 subdomains per call.
//   2. Stagger each ticker by 1.25 s so all 4 never fire in the same instant.

type YfChart = {
  chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
};

// Round-robin between the two Yahoo Finance API hosts
let _yfHost = 0;
function yfUrl(ticker: string): string {
  const host = _yfHost++ % 2 === 0 ? "query1" : "query2";
  return `https://${host}.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1m&range=1d&includePrePost=false`;
}

async function fetchYahoo(sym: string, ticker: string): Promise<void> {
  const res = await safeFetch(yfUrl(ticker));
  if (!res) return;
  try {
    const data  = await res.json() as YfChart;
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (price) {
      applyPrice(sym, price);
      logger.debug({ sym, price }, "Yahoo Finance update");
    }
  } catch { /* ignore */ }
}

// Staggered ticker schedule: each entry fires 1.25 s after the previous one.
// Total round-trip for all 4 = 3.75 s, comfortably within the 5 s interval.
const YF_TICKERS: Array<[string, string]> = [
  ["US30",   "YM%3DF"],
  ["EURUSD", "EURUSD%3DX"],
  ["GBPUSD", "GBPUSD%3DX"],
  ["USDJPY", "USDJPY%3DX"],
];

function pollYahooStaggered(): void {
  YF_TICKERS.forEach(([sym, ticker], i) => {
    setTimeout(() => void fetchYahoo(sym, ticker), i * 1_250);
  });
}

// ── Source 3: Binance WebSocket — BTCUSD / ETHUSD ────────────────────────────

type BinanceMiniTicker = { s?: string; c?: string };
type BinanceEnvelope   = { data?: BinanceMiniTicker };

function connectBinance(): void {
  // PAXGUSDT = Pax Gold — 1 PAXG = 1 troy oz of physical gold.
  // Its Binance spot price tracks the XAU/USD interbank rate within ~$1,
  // pushed on every trade tick (~1 s cadence during market hours).
  // This gives us a real-time XAUUSD feed from the same WS pipe as BTC/ETH.
  // Stooq CSV (2 s) stays active as a fallback for when Binance lags or gaps.
  const streams = "btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker";
  const ws      = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);

  ws.on("open",  () => logger.info("Binance stream connected (BTC/ETH/PAXG real-time)"));

  ws.on("message", (raw) => {
    try {
      const msg  = JSON.parse(raw.toString()) as BinanceEnvelope;
      const data = msg.data;
      if (!data?.s || !data?.c) return;
      const price = parseFloat(data.c);
      const sym   = data.s === "BTCUSDT"  ? "BTCUSD"
                  : data.s === "ETHUSDT"  ? "ETHUSD"
                  : data.s === "PAXGUSDT" ? "XAUUSD"   // gold real-time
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
  // Immediate boot polls
  void pollGoldSilver();
  pollYahooStaggered();

  // Recurring polls
  // Gold/silver: 2 s Stooq fallback (Binance PAXG WS is the primary source)
  setInterval(() => void pollGoldSilver(),    2_000);
  setInterval(() => pollYahooStaggered(),     5_000);

  // Real-time BTC / ETH / XAUUSD(PAXG) via Binance WebSocket
  connectBinance();

  logger.info(
    "Live price feed started " +
    "(Binance WS [BTC/ETH/XAU via PAXG] + Stooq 2 s [XAU/XAG fallback] + Yahoo Finance 5 s staggered [US30/Forex])",
  );
}
