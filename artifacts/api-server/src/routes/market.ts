import { Router } from "express";
import { GetSymbolPriceParams, GetCandlesParams, GetCandlesQueryParams } from "@workspace/api-zod";

const router = Router();

const WATCHLIST = [
  { symbol: "XAUUSD", name: "Gold / USD",      base: 3320.50  },
  { symbol: "BTCUSD", name: "Bitcoin / USD",   base: 62450.00 },
  { symbol: "EURUSD", name: "Euro / USD",      base: 1.0852   },
  { symbol: "GBPUSD", name: "Pound / USD",     base: 1.2734   },
  { symbol: "ETHUSD", name: "Ethereum / USD",  base: 3200.00  },
  { symbol: "US30",   name: "Dow Jones",       base: 39500.00 },
  { symbol: "USDJPY", name: "USD / Yen",       base: 154.22   },
  { symbol: "XAGUSD", name: "Silver / USD",    base: 32.85    },
];

function simulatePrice(base: number, volatility = 0.0005) {
  const change = base * volatility * (Math.random() - 0.5) * 2;
  return +(base + change).toFixed(base > 100 ? 2 : 5);
}

function generateCandles(symbol: string, timeframe: string, limit: number) {
  const now = Date.now();
  const tfMs: Record<string, number> = {
    M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000,
    H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
  };
  const interval  = tfMs[timeframe] ?? tfMs.H1;
  const item      = WATCHLIST.find(w => w.symbol === symbol);
  const basePrice = item?.base ?? 1.0;

  const candles = [];
  let price = basePrice;
  for (let i = limit; i >= 0; i--) {
    const time   = new Date(now - i * interval).toISOString();
    const open   = price;
    const change = price * 0.003 * (Math.random() - 0.48);
    const close  = +(open + change).toFixed(price > 100 ? 2 : 5);
    const high   = +(Math.max(open, close) + Math.abs(change) * Math.random()).toFixed(price > 100 ? 2 : 5);
    const low    = +(Math.min(open, close) - Math.abs(change) * Math.random()).toFixed(price > 100 ? 2 : 5);
    const volume = Math.floor(Math.random() * 5000 + 500);
    candles.push({ time, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

router.get("/market/price/:symbol", (req, res) => {
  const params = GetSymbolPriceParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid symbol" }); return; }

  const sym  = params.data.symbol.toUpperCase();
  const item = WATCHLIST.find(w => w.symbol === sym);
  const base = item?.base ?? 1.0;
  const bid  = simulatePrice(base);
  const ask  = +(bid + base * 0.00015).toFixed(bid > 100 ? 2 : 5);
  const change    = +(bid - base).toFixed(bid > 100 ? 2 : 5);
  const changePct = +(change / base * 100).toFixed(3);

  res.json({
    symbol: sym, bid, ask,
    spread: +(ask - bid).toFixed(bid > 100 ? 2 : 5),
    change, changePct,
    high: +(bid * 1.008).toFixed(bid > 100 ? 2 : 5),
    low:  +(bid * 0.991).toFixed(bid > 100 ? 2 : 5),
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
  const items = WATCHLIST.map(item => {
    const bid       = simulatePrice(item.base);
    const ask       = +(bid + item.base * 0.00015).toFixed(bid > 100 ? 2 : 5);
    const changePct = +(((Math.random() - 0.4) * 0.8)).toFixed(3);
    return {
      symbol: item.symbol,
      name:   item.name,
      bid,
      ask,
      changePct,
      trending: changePct > 0.05 ? "up" : changePct < -0.05 ? "down" : "flat",
    };
  });
  res.json(items);
});

export default router;
