/**
 * Canonical live-price store — single mid-price, spread applied at execution.
 *
 * priceOffsets:  admin nudge per symbol to close any residual chart gap.
 * priceSpread:   per-symbol spread (full spread in price units, e.g. 0.30 for XAUUSD).
 *                Buy price  = mid + spread/2
 *                Sell price = mid - spread/2
 * commissionPerTrade: fixed USD fee deducted from balance on every trade open.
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

/** Live mid-price — the ONE price used everywhere (offset already applied) */
export const liveBid: Record<string, number> = {};

/** Always identical to liveBid — kept for structural compatibility */
export const liveAsk: Record<string, number> = {};

/**
 * Admin-configurable per-symbol price offset (in the same units as the price).
 * Positive = nudge displayed price up; negative = nudge down.
 * Applied inside applyPrice() in priceFeed.ts so every consumer gets it.
 */
export const priceOffsets: Record<string, number> = {};

/**
 * Per-symbol spread (full spread in price units).
 * Buy execution  = liveBid + spread/2
 * Sell execution = liveBid - spread/2
 * Broadcast via WebSocket so the client can show split buy/sell prices.
 */
export const priceSpread: Record<string, number> = {};

/**
 * Global fixed commission (USD) deducted from user balance on every trade open.
 * Stored on the tradesTable.commission field so balance.ts picks it up automatically.
 */
export let commissionPerTrade = 0;

/** Set (or clear when offset = 0) a per-symbol price offset. */
export function setOffset(symbol: string, offset: number): void {
  if (offset === 0) {
    delete priceOffsets[symbol];
  } else {
    priceOffsets[symbol] = offset;
  }
}

/** Set (or clear when spread = 0) a per-symbol spread. */
export function setSpread(symbol: string, spread: number): void {
  if (spread <= 0) {
    delete priceSpread[symbol];
  } else {
    priceSpread[symbol] = spread;
  }
}

/** Set the global per-trade commission (USD). */
export function setCommission(amount: number): void {
  commissionPerTrade = Math.max(0, +amount);
}

// Seed from base prices so routes have a value before the first API poll
for (const s of SYMBOLS_CONFIG) {
  const dp = s.base > 100 ? 2 : 5;
  BASE[s.symbol]    = s.base;
  liveBid[s.symbol] = +s.base.toFixed(dp);
  liveAsk[s.symbol] = liveBid[s.symbol];
}

/**
 * Return the execution price for a new trade.
 * Buy  executes at mid + spread/2 (trader pays the ask).
 * Sell executes at mid - spread/2 (trader receives the bid).
 */
export function executionPrice(symbol: string, type: "buy" | "sell"): number {
  const mid  = liveBid[symbol] ?? BASE[symbol] ?? 1.0;
  const half = (priceSpread[symbol] ?? 0) / 2;
  const dp   = priceDp(mid);
  return type === "buy"
    ? +(mid + half).toFixed(dp)
    : +(mid - half).toFixed(dp);
}

/** Return the decimal precision for a given price */
export function priceDp(price: number): number {
  return price > 100 ? 2 : 5;
}

/**
 * Contract size (units per 1 standard lot) for P&L calculation.
 *
 * XAUUSD: 100 oz per lot (industry standard) → 0.10 lot = $10 P&L per $1 price move
 * XAGUSD: 100 oz per lot
 * BTC / ETH:       1 coin per lot (fractional lots apply directly)
 * US30:            1 index unit per lot
 * Forex pairs:     100,000 units per lot (standard forex lot)
 */
export function contractSizeFor(symbol: string): number {
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 100;
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;
  if (symbol === "US30")                          return 1;
  return 100_000; // forex pairs
}
