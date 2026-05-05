/**
 * SL/TP Execution Engine
 *
 * Hooks into the live price feed (onPriceUpdated) and fires on every tick.
 * For every open trade with a Stop Loss or Take Profit level it checks
 * whether the current mid-price has crossed the threshold and, if so,
 * closes the trade immediately at the current market price.
 *
 * Trigger rules (mid-price / liveBid used throughout):
 *   BUY  position → SL fires when bid ≤ stopLoss
 *   BUY  position → TP fires when bid ≥ takeProfit
 *   SELL position → SL fires when bid ≥ stopLoss
 *   SELL position → TP fires when bid ≤ takeProfit
 */

import { db, tradesTable } from "@workspace/db";
import { and, eq, isNotNull, or } from "drizzle-orm";
import { logger } from "./logger";
import { liveBid, priceDp } from "./prices";
import { onPriceUpdated } from "./priceFeed";

/** Prevent overlapping async runs */
let _busy = false;

async function runSLTPCheck(): Promise<void> {
  if (_busy) return;
  _busy = true;
  try {
    // Only fetch open trades that have at least one SL or TP set
    const candidates = await db
      .select()
      .from(tradesTable)
      .where(
        and(
          eq(tradesTable.status, "open"),
          or(isNotNull(tradesTable.stopLoss), isNotNull(tradesTable.takeProfit)),
        ),
      );

    if (candidates.length === 0) return;

    for (const t of candidates) {
      const bid = liveBid[t.symbol];
      if (bid == null) continue;

      const sl = t.stopLoss   ? parseFloat(t.stopLoss   as string) : null;
      const tp = t.takeProfit ? parseFloat(t.takeProfit as string) : null;

      let trigger: "Stop Loss" | "Take Profit" | null = null;

      if (t.type === "buy") {
        if (sl != null && bid <= sl) trigger = "Stop Loss";
        else if (tp != null && bid >= tp) trigger = "Take Profit";
      } else {
        // sell
        if (sl != null && bid >= sl) trigger = "Stop Loss";
        else if (tp != null && bid <= tp) trigger = "Take Profit";
      }

      if (!trigger) continue;

      const dp = priceDp(bid);
      const updated = await db
        .update(tradesTable)
        .set({ status: "closed", closePrice: bid.toFixed(dp), closedAt: new Date() })
        .where(and(eq(tradesTable.id, t.id), eq(tradesTable.status, "open")))
        .returning();

      if (updated.length > 0) {
        logger.info(
          {
            tradeId:    t.id,
            userId:     t.userId,
            symbol:     t.symbol,
            type:       t.type,
            trigger,
            closePrice: bid.toFixed(dp),
          },
          `Trade #${t.id} auto-closed by ${trigger}`,
        );
      }
    }
  } catch (err) {
    logger.error({ err }, "SL/TP engine error");
  } finally {
    _busy = false;
  }
}

export function startSLTPEngine(): void {
  onPriceUpdated(() => { void runSLTPCheck(); });
  logger.info("SL/TP execution engine started");
}
