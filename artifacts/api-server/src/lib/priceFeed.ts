/**
 * Live price feed — three independent sources, fully resilient.
 *
 * ┌─ Yahoo Finance v8/chart (free, no key, ~10 s poll)
 * │   Symbols : XAUUSD, XAGUSD, US30, EURUSD, GBPUSD, USDJPY
 * │   Tickers : GC=F, SI=F, YM=F, EURUSD=X, GBPUSD=X, USDJPY=X
 * │   TV chart: OANDA:XAUUSD / TVC:SILVER / CBOT:YM1! / OANDA:FX
 * │   Note    : GC=F (gold futures) tracks spot XAU/USD within <$2 basis.
 * │   Offset  : priceOffsets["XAUUSD"] lets admin correct any residual gap.
 * │
 * └─ Binance WebSocket (free, no key, ~1 s latency)
 *     Symbols : BTCUSD, ETHUSD via miniTicker stream
 *     TV chart: BINANCE:BTCUSDT / BINANCE:ETHUSDT ← exact match
 *
 * NOTE: PAXG (Pax Gold) has been removed — its Binance spot price diverges
 * from OANDA:XAUUSD by $4–$10 due to crypto liquidity premium.
 * Stooq was removed — it enforces a daily-hits limit that 2 s polling hits
 * within the first hour of the server running.
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp, priceOffsets } from "./prices";
import { logger } from "./logger";

// ── Helpers ───────────────────────────────────────────────────────────────────

let _onPriceChange: (() => void) | null = null;
export function onPriceUpdated(cb: () => void): void { _onPriceChange = cb; }

function applyPrice(sym: string, rawPrice: number) {
  if (!rawPrice || rawPrice <= 0 || !isFinite(rawPrice)) return;
  const offset = priceOffsets[sym] ?? 0;
  const price  = rawPrice + offset;
  const dp     = priceDp(rawPrice);
  BASE[sym]    = rawPrice;           // raw price — no offset baked in
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = liveBid[sym];       // no spread — single mid-price
  _onPriceChange?.();                // push immediately on every tick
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

// ── Source 1: Yahoo Finance v8/chart — all non-crypto symbols ─────────────────
// Yahoo Finance rate-limits aggressive concurrent polling (429).
// Mitigations applied:
//   1. Alternate between query1 and query2 subdomains per call.
//   2. Stagger each ticker by 1.5 s so all 6 never fire in the same instant.
//   3. Poll every 10 s (6 symbols × 1.5 s stagger = one round per 10 s, ~8,640/day).

type YfChart = {
  chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
};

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

// All Yahoo Finance tickers — gold/silver first since they're most latency-sensitive
const YF_TICKERS: Array<[string, string]> = [
  ["XAUUSD", "GC%3DF"],        // Gold Futures — tracks XAU/USD spot within <$2
  ["XAGUSD", "SI%3DF"],        // Silver Futures — tracks XAG/USD spot
  ["US30",   "YM%3DF"],        // Dow Jones Futures
  ["EURUSD", "EURUSD%3DX"],
  ["GBPUSD", "GBPUSD%3DX"],
  ["USDJPY", "USDJPY%3DX"],
];

function pollYahooStaggered(): void {
  YF_TICKERS.forEach(([sym, ticker], i) => {
    setTimeout(() => void fetchYahoo(sym, ticker), i * 1_500);
  });
}

// ── Source 2: Binance WebSocket — BTCUSD / ETHUSD only ───────────────────────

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

// ── Immediate offset reapply — called by admin route on offset change ─────────
// Re-runs applyPrice() using the current raw BASE price so liveBid and the
// WebSocket broadcast reflect the new offset without waiting for the next poll.
export function reapplyOffset(symbol: string): void {
  const raw = BASE[symbol];
  if (raw && raw > 0) applyPrice(symbol, raw);
}

// ── Public initialiser ────────────────────────────────────────────────────────

export function startLivePriceFeed(): void {
  // Immediate boot poll
  pollYahooStaggered();

  // Recurring polls — 10 s keeps daily request count well within Yahoo's limits
  setInterval(() => pollYahooStaggered(), 10_000);

  // Real-time BTC/ETH via Binance WebSocket
  connectBinance();

  logger.info(
    "Live price feed started " +
    "(Yahoo Finance 10 s [XAUUSD/XAGUSD/US30/Forex] + Binance WS [BTC/ETH])",
  );
}
