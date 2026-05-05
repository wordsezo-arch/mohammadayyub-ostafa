import { Router } from "express";
import { GetSymbolPriceParams, GetCandlesParams, GetCandlesQueryParams } from "@workspace/api-zod";
import { SYMBOLS_CONFIG, BASE, liveBid, liveAsk, priceDp } from "../lib/prices";

const router = Router();

// Ordered watchlist — mirrors the client's WATCHLIST constant
const WATCHLIST_ORDER = ["XAUUSD", "BTCUSD", "EURUSD", "GBPUSD", "ETHUSD", "US30"];

function generateCandles(symbol: string, timeframe: string, limit: number) {
  const now      = Date.now();
  const tfMs: Record<string, number> = {
    M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000,
    H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
  };
  const interval  = tfMs[timeframe] ?? tfMs.H1;
  // Seed from the live price so candles end at the current simulated price
  const basePrice = liveBid[symbol] ?? BASE[symbol] ?? 1.0;
  const dp        = priceDp(basePrice);

  const candles = [];
  let price = basePrice;
  for (let i = limit; i >= 0; i--) {
    const time   = new Date(now - i * interval).toISOString();
    const open   = price;
    const change = price * 0.003 * (Math.random() - 0.48);
    const close  = +(open + change).toFixed(dp);
    const high   = +(Math.max(open, close) + Math.abs(change) * Math.random()).toFixed(dp);
    const low    = +(Math.min(open, close) - Math.abs(change) * Math.random()).toFixed(dp);
    const volume = Math.floor(Math.random() * 5000 + 500);
    candles.push({ time, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

router.get("/market/price/:symbol", (req, res) => {
  const params = GetSymbolPriceParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid symbol" }); return; }

  const sym     = params.data.symbol.toUpperCase();
  const bid     = liveBid[sym] ?? BASE[sym] ?? 1.0;
  const ask     = liveAsk[sym] ?? bid;
  const base    = BASE[sym]    ?? bid;
  const dp      = priceDp(bid);
  const change    = +(bid - base).toFixed(dp);
  const changePct = +(change / base * 100).toFixed(3);

  res.json({
    symbol: sym, bid, ask,
    spread:    +(ask - bid).toFixed(dp),
    change,    changePct,
    high:      +(bid * 1.008).toFixed(dp),
    low:       +(bid * 0.991).toFixed(dp),
    timestamp: new Date().toISOString(),
  });
});

router.get("/market/candles/:symbol", (req, res) => {
  const params = GetCandlesParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid symbol" }); return; }

  const query     = GetCandlesQueryParams.safeParse(req.query);
  const timeframe = query.success ? query.data.timeframe : "H1";
  const limit     = query.success ? query.data.limit : 100;

  res.json(generateCandles(params.data.symbol.toUpperCase(), timeframe, limit));
});

router.get("/market/watchlist", (_req, res) => {
  // Return symbols in watchlist order; fall back to all symbols if needed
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
      bid,
      ask,
      spread:   +(ask - bid).toFixed(dp),
      change,
      changePct,
      trending: changePct > 0.05 ? "up" : changePct < -0.05 ? "down" : "flat",
    };
  });
  res.json(items);
});

export default router;
