/**
 * Stop-Out Engine
 *
 * Runs every 5 seconds.  For every user that has open trades:
 *   - Recomputes equity  = balance + floating P&L
 *   - Recomputes margin level = (equity / usedMargin) × 100
 *   - If equity ≤ 0  OR  marginLevel ≤ STOP_OUT_LEVEL (50 %):
 *       closes all open positions at the current market price.
 *
 * This prevents negative balances and mirrors the behaviour of
 * professional MT4/MT5 platforms.
 */
import { db, tradesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { logger } from "./logger";
import { liveBid, priceDp } from "./prices";
import { computeBalance, contractSize, LEVERAGE, STOP_OUT_LEVEL } from "./balance";

const INTERVAL_MS = 5_000;

async function runStopOut(): Promise<void> {
  const openTrades = await db
    .select()
    .from(tradesTable)
    .where(eq(tradesTable.status, "open"));

  if (openTrades.length === 0) return;

  // Group trades by userId
  const byUser = new Map<string, typeof openTrades>();
  for (const t of openTrades) {
    if (!t.userId) continue;
    const arr = byUser.get(t.userId) ?? [];
    arr.push(t);
    byUser.set(t.userId, arr);
  }

  for (const [userId, trades] of byUser) {
    try {
      const { balance } = await computeBalance(userId);

      let floatingPnl = 0;
      let usedMargin  = 0;

      for (const t of trades) {
        const lots      = parseFloat(t.lots      as string);
        const openPrice = parseFloat(t.openPrice as string);
        const cs        = contractSize(t.symbol);
        const curPrice  = liveBid[t.symbol] ?? openPrice;
        const diff      = t.type === "buy" ? curPrice - openPrice : openPrice - curPrice;
        floatingPnl += diff * lots * cs;
        usedMargin  += (lots * cs * openPrice) / LEVERAGE;
      }

      const equity      = balance + floatingPnl;
      const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : Infinity;
      const trigger     = equity <= 0 || (usedMargin > 0 && marginLevel <= STOP_OUT_LEVEL);

      if (!trigger) continue;

      logger.warn(
        { userId, equity: +equity.toFixed(2), usedMargin: +usedMargin.toFixed(2), marginLevel: isFinite(marginLevel) ? +marginLevel.toFixed(2) : null },
        "Stop-out triggered — closing all open positions",
      );

      for (const t of trades) {
        const closePrice = liveBid[t.symbol] ?? parseFloat(t.openPrice as string);
        const dp         = priceDp(closePrice);
        await db
          .update(tradesTable)
          .set({ status: "closed", closePrice: closePrice.toFixed(dp), closedAt: new Date() })
          .where(and(eq(tradesTable.id, t.id), eq(tradesTable.status, "open")));
      }

      logger.warn({ userId, closedCount: trades.length }, "Stop-out complete");
    } catch (err) {
      logger.error({ err, userId }, "Stop-out check failed for user");
    }
  }
}

export function startStopOutLoop(): void {
  setInterval(() => { void runStopOut(); }, INTERVAL_MS);
  logger.info({ intervalMs: INTERVAL_MS, stopOutLevel: STOP_OUT_LEVEL, leverage: LEVERAGE }, "Stop-out loop started");
}
