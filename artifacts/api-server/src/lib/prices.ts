/**
 * Canonical live-price store.
 *
 * The WebSocket tick loop (index.ts) writes to `liveBid` / `liveAsk` every
 * second.  The trade-execution route (routes/trades.ts) reads from them so
 * the open/close price shown in the table is always the exact same number the
 * user saw on screen — no separate random simulation.
 *
 * Node.js is single-threaded, so writing from the tick interval and reading
 * in an async route handler is race-free.
 */

export const SYMBOLS_CONFIG = [
  { symbol: "XAUUSD", name: "Gold / USD",      base: 3320.50  },
  { symbol: "BTCUSD", name: "Bitcoin / USD",   base: 62450.00 },
  { symbol: "EURUSD", name: "Euro / USD",      base: 1.0852   },
  { symbol: "GBPUSD", name: "Pound / USD",     base: 1.2734   },
  { symbol: "ETHUSD", name: "Ethereum / USD",  base: 3200.00  },
  { symbol: "US30",   name: "Dow Jones",       base: 39500.00 },
  { symbol: "USDJPY", name: "USD / Yen",       base: 154.22   },
  { symbol: "XAGUSD", name: "Silver / USD",    base: 32.85    },
] as const;

export type SymbolKey = (typeof SYMBOLS_CONFIG)[number]["symbol"];

/** Static base prices (mean-reversion target) */
export const BASE: Record<string, number> = {};

/** Live bid price — written by tick loop, read by trade route */
export const liveBid: Record<string, number> = {};

/** Live ask price — written by tick loop, read by trade route */
export const liveAsk: Record<string, number> = {};

// Seed from base prices so routes have a value even before the first tick
for (const s of SYMBOLS_CONFIG) {
  const dp = s.base > 100 ? 2 : 5;
  BASE[s.symbol]    = s.base;
  liveBid[s.symbol] = s.base;
  liveAsk[s.symbol] = +(s.base + s.base * 0.00015).toFixed(dp);
}

/**
 * Return the execution price for a new trade.
 * BUY fills at ask (worst for buyer), SELL fills at bid (worst for seller).
 */
export function executionPrice(symbol: string, type: "buy" | "sell"): number {
  return type === "buy"
    ? (liveAsk[symbol] ?? BASE[symbol] ?? 1.0)
    : (liveBid[symbol] ?? BASE[symbol] ?? 1.0);
}

/** Return the decimal precision for a given price */
export function priceDp(price: number): number {
  return price > 100 ? 2 : 5;
}

/** Contract size (units per 1 lot) for P&L calculation */
export function contractSizeFor(symbol: string): number {
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 100;
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;
  if (symbol === "US30")                          return 1;
  return 100_000; // forex pairs
}
