/**
 * Live price feed — four independent sources, fully resilient.
 *
 * ┌─ Binance WebSocket (free, no key, ~1 s latency)
 * │   Symbols: BTCUSD, ETHUSD via miniTicker stream
 * │
 * ├─ GoldPrice.org REST (free, no key, ~30 s poll)
 * │   Symbols: XAUUSD (gold oz), XAGUSD (silver oz)
 * │
 * ├─ ExchangeRate API / open.er-api.com (free, no key, ~30 s poll)
 * │   Symbols: EURUSD, GBPUSD, USDJPY
 * │
 * └─ Yahoo Finance v8/chart (free, no key, ~30 s poll)
 *     Symbol: US30 via YM=F (Dow Jones mini futures)
 *
 * Every successful price update also mutates BASE[symbol] so the
 * random-walk tick loop in index.ts always mean-reverts toward the
 * current real price, never the stale boot value.
 *
 * All polls are fire-and-forget (void) — failures log a warning and
 * leave the last known price intact.
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp } from "./prices";
import { logger } from "./logger";

// ── Helpers ───────────────────────────────────────────────────────────────────

function applyPrice(sym: string, price: number) {
  if (!price || price <= 0 || !isFinite(price)) return;
  const dp     = priceDp(price);
  const spread = (BASE[sym] ?? price) * 0.00015;
  BASE[sym]    = price;
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = +(price + spread).toFixed(dp);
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

// ── Source 1: GoldPrice.org — XAUUSD / XAGUSD ────────────────────────────────
// Response format: ["<timestamp>,<price_usd_per_oz>,…", "GoldPrice.org"]

async function pollGoldSilver(): Promise<void> {
  const targets: Array<[string, string]> = [
    ["XAUUSD", "https://data-asg.goldprice.org/GetData/USD-XAU/1"],
    ["XAGUSD", "https://data-asg.goldprice.org/GetData/USD-XAG/1"],
  ];

  await Promise.all(
    targets.map(async ([sym, url]) => {
      const res = await safeFetch(url);
      if (!res) return;
      try {
        const data = await res.json() as string[];
        if (!Array.isArray(data) || typeof data[0] !== "string") return;
        const price = parseFloat(data[0].split(",")[1]);
        applyPrice(sym, price);
        logger.debug({ sym, price }, "GoldPrice.org update");
      } catch { /* ignore */ }
    }),
  );
}

// ── Source 2: ExchangeRate API — EURUSD / GBPUSD / USDJPY ────────────────────
// https://open.er-api.com/v6/latest/USD
// Returns { rates: { EUR: 0.856, GBP: 0.739, JPY: 157.24 } }
// USD is base, so EURUSD = 1/rates.EUR, GBPUSD = 1/rates.GBP, USDJPY = rates.JPY

type ErApiResponse = { rates?: Record<string, number> };

async function pollForex(): Promise<void> {
  const res = await safeFetch("https://open.er-api.com/v6/latest/USD");
  if (!res) return;
  try {
    const data  = await res.json() as ErApiResponse;
    const rates = data?.rates;
    if (!rates) return;

    const derived: Record<string, number | undefined> = {
      EURUSD: rates["EUR"] ? 1 / rates["EUR"] : undefined,
      GBPUSD: rates["GBP"] ? 1 / rates["GBP"] : undefined,
      USDJPY: rates["JPY"],
    };

    for (const [sym, price] of Object.entries(derived)) {
      if (price != null) {
        applyPrice(sym, price);
        logger.debug({ sym, price }, "ExchangeRate API update");
      }
    }
  } catch { /* ignore */ }
}

// ── Source 3: Yahoo Finance v8/chart — US30 (YM=F mini Dow futures) ──────────
// The v8/chart endpoint typically works without auth headers.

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

// ── Source 4: Binance WebSocket — BTCUSD / ETHUSD ───────────────────────────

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
  //   Gold/Silver : every 5 s  → tight match with TradingView spot price
  //   US30        : every 10 s → Yahoo Finance v8 chart endpoint
  //   Forex       : every 30 s → open.er-api.com updates hourly, more is wasted
  void pollGoldSilver();
  void pollForex();
  void pollUS30();

  setInterval(() => void pollGoldSilver(), 5_000);
  setInterval(() => void pollUS30(),       10_000);
  setInterval(() => void pollForex(),      30_000);

  // Real-time BTC / ETH via Binance WebSocket (~1 s latency)
  connectBinance();

  logger.info("Live price feed started (GoldPrice.org 5 s + ExchangeRate 30 s + Yahoo v8 10 s + Binance WS)");
}
