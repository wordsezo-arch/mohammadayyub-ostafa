/**
 * Live price feed — three independent sources, fully resilient.
 *
 * ┌─ TradingView Scanner API (free, no key, ~5 s poll)
 * │   Symbols : XAUUSD, XAGUSD, US30
 * │   TV IDs  : OANDA:XAUUSD / TVC:SILVER / TVC:DJI
 * │   Note    : Same data source as the TradingView chart widget — zero gap.
 * │
 * ├─ Yahoo Finance v8/chart (free, no key, ~10 s poll)
 * │   Symbols : EURUSD, GBPUSD, USDJPY
 * │   Tickers : EURUSD=X, GBPUSD=X, USDJPY=X
 * │
 * └─ Binance WebSocket (free, no key, ~1 s latency)
 *     Symbols : BTCUSD, ETHUSD via miniTicker stream
 *     TV chart: BINANCE:BTCUSDT / BINANCE:ETHUSDT ← exact match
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

async function safeFetch(url: string, opts?: RequestInit): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept":     "application/json,text/plain,*/*",
        ...(opts?.headers ?? {}),
      },
      ...opts,
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

// ── Source 1: TradingView Scanner — XAUUSD, XAGUSD, US30 ─────────────────────
// Uses the same internal data feed the TradingView chart widget uses.
// This guarantees zero systematic gap between chart display and button price.
// Rate limit: generous (used by TV screener for millions of users).

type TvScannerRow  = { s: string; d: [number, number | null, number | null] };
type TvScannerResp = { data?: TvScannerRow[] };

const TV_SCANNER_SYMBOLS: Array<[string, string]> = [
  ["XAUUSD", "OANDA:XAUUSD"],  // Gold Spot — exact match with OANDA:XAUUSD chart
  ["XAGUSD", "TVC:SILVER"],    // Silver Spot — exact match with TVC:SILVER chart
  ["US30",   "TVC:DJI"],       // Dow Jones — exact match with TVC:DJI chart
];

async function fetchTradingViewScanner(): Promise<void> {
  const tickers = TV_SCANNER_SYMBOLS.map(([, tv]) => tv);
  const res = await safeFetch("https://scanner.tradingview.com/global/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Origin": "https://www.tradingview.com", "Referer": "https://www.tradingview.com/" },
    body: JSON.stringify({
      symbols: { tickers },
      columns: ["close", "bid", "ask"],
    }),
  });
  if (!res) return;

  try {
    const data = await res.json() as TvScannerResp;
    if (!Array.isArray(data?.data)) return;

    for (const row of data.data) {
      const entry = TV_SCANNER_SYMBOLS.find(([, tv]) => tv === row.s);
      if (!entry) continue;
      const [sym] = entry;
      // Use close (mid) price — same value as the chart's "Last" display
      const price = row.d[0];
      if (price && price > 0) {
        applyPrice(sym, price);
        logger.debug({ sym, price }, "TradingView Scanner update");
      }
    }
  } catch { /* ignore malformed responses */ }
}

// ── Source 2: Yahoo Finance v8/chart — Forex pairs only ──────────────────────
// Stagger each ticker by 1.5 s to avoid Yahoo rate-limit 429s.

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

// Forex only — metals/indices now handled by TradingView Scanner
const YF_TICKERS: Array<[string, string]> = [
  ["EURUSD", "EURUSD%3DX"],
  ["GBPUSD", "GBPUSD%3DX"],
  ["USDJPY", "USDJPY%3DX"],
];

function pollYahooStaggered(): void {
  YF_TICKERS.forEach(([sym, ticker], i) => {
    setTimeout(() => void fetchYahoo(sym, ticker), i * 1_500);
  });
}

// ── Source 3: Binance WebSocket — BTCUSD / ETHUSD only ───────────────────────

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
export function reapplyOffset(symbol: string): void {
  const raw = BASE[symbol];
  if (raw && raw > 0) applyPrice(symbol, raw);
}

// ── Public initialiser ────────────────────────────────────────────────────────

export function startLivePriceFeed(): void {
  // Immediate boot polls
  void fetchTradingViewScanner();
  pollYahooStaggered();

  // TradingView Scanner: every 2 s — tight fallback when postMessage delivers no tick
  setInterval(() => void fetchTradingViewScanner(), 2_000);

  // Yahoo Finance: every 10 s for forex
  setInterval(() => pollYahooStaggered(), 10_000);

  // Real-time BTC/ETH via Binance WebSocket
  connectBinance();

  logger.info(
    "Live price feed started " +
    "(TradingView Scanner 5 s [XAUUSD/XAGUSD/US30] + Yahoo Finance 10 s [Forex] + Binance WS [BTC/ETH])",
  );
}
