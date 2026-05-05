/**
 * Canonical live-price store — single mid-price, no spread.
 *
 * liveAsk is kept for structural compatibility but is always set equal to
 * liveBid. Every consumer (WebSocket broadcast, trade execution, P&L
 * calculation) reads the same single number.
 */

export const SYMBOLS_CONFIG = [
  { symbol: "XAUUSD", name: "Gold / USD",      base: 4527.60  },
  { symbol: "BTCUSD", name: "Bitcoin / USD",   base: 79900.00 },
  { symbol: "EURUSD", name: "Euro / USD",      base: 1.16930  },
  { symbol: "GBPUSD", name: "Pound / USD",     base: 1.35280  },
  { symbol: "ETHUSD", name: "Ethereum / USD",  base: 2349.00  },
  { symbol: "US30",   name: "Dow Jones",       base: 49099.00 },
  { symbol: "USDJPY", name: "USD / Yen",       base: 157.24   },
  { symbol: "XAGUSD", name: "Silver / USD",    base: 73.20    },
] as const;

export type SymbolKey = (typeof SYMBOLS_CONFIG)[number]["symbol"];

/** Static base prices (mean-reversion target, updated by priceFeed.ts) */
export const BASE: Record<string, number> = {};

/** Live mid-price — the ONE price used everywhere */
export const liveBid: Record<string, number> = {};

/** Always identical to liveBid — kept for structural compatibility */
export const liveAsk: Record<string, number> = {};

// Seed from base prices so routes have a value before the first API poll
for (const s of SYMBOLS_CONFIG) {
  const dp = s.base > 100 ? 2 : 5;
  BASE[s.symbol]    = s.base;
  liveBid[s.symbol] = +s.base.toFixed(dp);
  liveAsk[s.symbol] = liveBid[s.symbol]; // no spread
}

/**
 * Return the execution price for a new trade.
 * Buy and Sell both execute at the same mid-price — no spread.
 */
export function executionPrice(symbol: string, _type: "buy" | "sell"): number {
  return liveBid[symbol] ?? BASE[symbol] ?? 1.0;
}

/** Return the decimal precision for a given price */
export function priceDp(price: number): number {
  return price > 100 ? 2 : 5;
}

/**
 * Contract size (units per 1 standard lot) for P&L calculation.
 *
 * XAUUSD / XAGUSD: 10 oz per lot → 0.10 lot = $1 P&L per $1 price move
 * BTC / ETH:       1 coin per lot (fractional lots apply directly)
 * US30:            1 index unit per lot
 * Forex pairs:     100,000 units per lot (standard forex lot)
 */
export function contractSizeFor(symbol: string): number {
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 10;
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;
  if (symbol === "US30")                          return 1;
  return 100_000; // forex pairs
}
