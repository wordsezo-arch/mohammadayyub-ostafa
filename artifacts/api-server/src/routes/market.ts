import { Router } from "express";
import { GetSymbolPriceParams, GetCandlesParams, GetCandlesQueryParams } from "@workspace/api-zod";
import { SYMBOLS_CONFIG, BASE, liveBid, liveAsk, priceDp, commissionPerTrade } from "../lib/prices";
import { logger } from "../lib/logger";

const router = Router();

const WATCHLIST_ORDER = ["XAUUSD", "BTCUSD", "EURUSD", "GBPUSD", "ETHUSD", "US30"];

// ── Candle record type ────────────────────────────────────────────────────────

interface CandleRecord {
  time: string; open: number; high: number; low: number; close: number; volume: number;
}

// ── 60-second in-memory cache ─────────────────────────────────────────────────
// Prevents hammering external APIs on rapid page navigations or refreshes.

interface CacheEntry { candles: CandleRecord[]; ts: number; }
const candleCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;

// ── External ticker mappings ──────────────────────────────────────────────────

const BINANCE_TICKERS: Record<string, string> = {
  BTCUSD: "BTCUSDT",
  ETHUSD: "ETHUSDT",
};

const YF_TICKERS: Record<string, string> = {
  XAUUSD: "XAUUSD%3DX",
  XAGUSD: "XAGUSD%3DX",
  US30:   "YM%3DF",
  EURUSD: "EURUSD%3DX",
  GBPUSD: "GBPUSD%3DX",
  USDJPY: "USDJPY%3DX",
};

// Timeframe → Yahoo Finance interval + range
const TF_TO_YF: Record<string, { interval: string; range: string }> = {
  M1:  { interval: "1m",  range: "1d"  },
  M5:  { interval: "5m",  range: "5d"  },
  M15: { interval: "15m", range: "5d"  },
  M30: { interval: "30m", range: "5d"  },
  H1:  { interval: "60m", range: "1mo" },
  H4:  { interval: "60m", range: "1mo" },  // YF has no 4 h; client aggregates if needed
  D1:  { interval: "1d",  range: "1y"  },
};

// Timeframe → Binance kline interval
const TF_TO_BINANCE: Record<string, string> = {
  M1: "1m", M5: "5m", M15: "15m", M30: "30m",
  H1: "1h", H4: "4h", D1: "1d",
};

// ── Network helper ────────────────────────────────────────────────────────────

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
  } catch { return null; }
}

// ── Binance klines ────────────────────────────────────────────────────────────

type BinanceKline = [number, string, string, string, string, string, ...unknown[]];

async function fetchBinanceCandles(sym: string, timeframe: string): Promise<CandleRecord[]> {
  const interval = TF_TO_BINANCE[timeframe] ?? "15m";
  const res = await safeFetch(
    `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${interval}&limit=300`,
  );
  if (!res) return [];
  try {
    const data = await res.json() as BinanceKline[];
    return data.map(k => ({
      time:   new Date(k[0]).toISOString(),
      open:   parseFloat(k[1]),
      high:   parseFloat(k[2]),
      low:    parseFloat(k[3]),
      close:  parseFloat(k[4]),
      volume: parseFloat(k[5]),
    }));
  } catch { return []; }
}

// ── Yahoo Finance v8/chart ────────────────────────────────────────────────────

type YfChart = {
  chart?: { result?: Array<{
    timestamp?: number[];
    indicators?: { quote?: Array<{
      open?:   (number | null)[];
      high?:   (number | null)[];
      low?:    (number | null)[];
      close?:  (number | null)[];
      volume?: (number | null)[];
    }>; };
  }>; };
};

async function fetchYFCandles(yfTicker: string, timeframe: string): Promise<CandleRecord[]> {
  const tf  = TF_TO_YF[timeframe] ?? TF_TO_YF.H1;
  const res = await safeFetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${yfTicker}?interval=${tf.interval}&range=${tf.range}&includePrePost=false`,
  );
  if (!res) return [];
  try {
    const data   = await res.json() as YfChart;
    const result = data?.chart?.result?.[0];
    const ts     = result?.timestamp;
    const q      = result?.indicators?.quote?.[0];
    if (!ts || !q) return [];
    const candles: CandleRecord[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({
        time:   new Date(ts[i] * 1000).toISOString(),
        open: o, high: h, low: l, close: c,
        volume: Math.floor((q.volume?.[i] ?? 0) as number),
      });
    }
    return candles;
  } catch { return []; }
}

// ── Synthetic fallback ────────────────────────────────────────────────────────
// Only used when all real sources fail (network outage, rate limits, etc.)

function generateFallback(symbol: string, timeframe: string, limit: number): CandleRecord[] {
  const now   = Date.now();
  const tfMs: Record<string, number> = {
    M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000,
    H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
  };
  const interval  = tfMs[timeframe] ?? tfMs.H1;
  const basePrice = liveBid[symbol] ?? BASE[symbol] ?? 1.0;
  const dp        = priceDp(basePrice);
  const candles: CandleRecord[] = [];
  let price = basePrice;
  for (let i = limit; i >= 0; i--) {
    const time   = new Date(now - i * interval).toISOString();
    const open   = price;
    const change = price * 0.003 * (Math.random() - 0.48);
    const close  = +(open + change).toFixed(dp);
    const high   = +(Math.max(open, close) + Math.abs(change) * Math.random()).toFixed(dp);
    const low    = +(Math.min(open, close) - Math.abs(change) * Math.random()).toFixed(dp);
    candles.push({ time, open, high, low, close, volume: Math.floor(Math.random() * 5000 + 500) });
    price = close;
  }
  return candles;
}

// ── Orchestrator ──────────────────────────────────────────────────────────────

async function getRealCandles(symbol: string, timeframe: string): Promise<CandleRecord[]> {
  const cacheKey = `${symbol}:${timeframe}`;
  const cached   = candleCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.candles;

  let candles: CandleRecord[] = [];

  const binanceSym = BINANCE_TICKERS[symbol];
  if (binanceSym) {
    candles = await fetchBinanceCandles(binanceSym, timeframe);
  }

  if (candles.length === 0) {
    const yfTicker = YF_TICKERS[symbol];
    if (yfTicker) {
      candles = await fetchYFCandles(yfTicker, timeframe);
    }
  }

  if (candles.length === 0) {
    logger.warn({ symbol, timeframe }, "All real candle sources failed — using synthetic fallback");
    candles = generateFallback(symbol, timeframe, 100);
  }

  candleCache.set(cacheKey, { candles, ts: Date.now() });
  logger.debug({ symbol, timeframe, count: candles.length }, "Candles served");
  return candles;
}

// ── Routes ────────────────────────────────────────────────────────────────────

router.get("/market/price/:symbol", (req, res) => {
  const params = GetSymbolPriceParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid symbol" }); return; }

  const sym       = params.data.symbol.toUpperCase();
  const bid       = liveBid[sym] ?? BASE[sym] ?? 1.0;
  const ask       = liveAsk[sym] ?? bid;
  const base      = BASE[sym]    ?? bid;
  const dp        = priceDp(bid);
  const change    = +(bid - base).toFixed(dp);
  const changePct = +(change / base * 100).toFixed(3);

  res.json({
    symbol: sym, bid, ask,
    spread: +(ask - bid).toFixed(dp),
    change, changePct,
    high:      +(bid * 1.008).toFixed(dp),
    low:       +(bid * 0.991).toFixed(dp),
    timestamp: new Date().toISOString(),
  });
});

router.get("/market/candles/:symbol", async (req, res) => {
  const params = GetCandlesParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid symbol" }); return; }

  const query     = GetCandlesQueryParams.safeParse(req.query);
  const timeframe = query.success ? query.data.timeframe : "M15";
  const sym       = params.data.symbol.toUpperCase();

  const candles = await getRealCandles(sym, timeframe);
  res.json(candles);
});

// Public (authenticated) commission endpoint — readable by all logged-in users.
// The admin-only PUT /admin/commission still controls the value.
router.get("/market/commission", (_req, res) => {
  res.json({ commissionPerTrade });
});

router.get("/market/watchlist", (_req, res) => {
  const symbols = WATCHLIST_ORDER.length
    ? WATCHLIST_ORDER
    : SYMBOLS_CONFIG.map(s => s.symbol);

  const items = symbols.map(sym => {
    const cfg       = SYMBOLS_CONFIG.find(s => s.symbol === sym);
    const bid       = liveBid[sym] ?? BASE[sym] ?? 1.0;
    const ask       = liveAsk[sym] ?? bid;
    const base      = BASE[sym]    ?? bid;
    const dp        = priceDp(bid);
    const change    = +(bid - base).toFixed(dp);
    const changePct = +(change / base * 100).toFixed(3);
    return {
      symbol:   sym,
      name:     cfg?.name ?? sym,
      bid, ask,
      spread:   +(ask - bid).toFixed(dp),
      change, changePct,
      trending: changePct > 0.05 ? "up" : changePct < -0.05 ? "down" : "flat",
    };
  });
  res.json(items);
});

export default router;
