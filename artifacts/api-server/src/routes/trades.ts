import { Router } from "express";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { OpenTradeBody, CloseTradeParams, GetTradeHistoryQueryParams } from "@workspace/api-zod";

const router = Router();

const BASE_PRICES: Record<string, number> = {
  XAUUSD: 3320.50,
  EURUSD: 1.0852,
  GBPUSD: 1.2734,
  USDJPY: 154.22,
  BTCUSD: 62450.00,
  XAGUSD: 32.85,
};

function getCurrentPrice(symbol: string): number {
  const base = BASE_PRICES[symbol] ?? 1.0;
  return +(base + base * 0.001 * (Math.random() - 0.5)).toFixed(5);
}

function formatTrade(trade: typeof tradesTable.$inferSelect) {
  const currentPrice = trade.status === "open" ? getCurrentPrice(trade.symbol) : null;
  const lots = parseFloat(trade.lots as string);
  const openPrice = parseFloat(trade.openPrice as string);
  const closePrice = trade.closePrice ? parseFloat(trade.closePrice as string) : null;
  const contractSize = trade.symbol === "XAUUSD" ? 100 : trade.symbol === "BTCUSD" ? 1 : 100000;

  let pnl = 0;
  if (trade.status === "open" && currentPrice) {
    const diff = trade.type === "buy" ? currentPrice - openPrice : openPrice - currentPrice;
    pnl = +(diff * lots * contractSize).toFixed(2);
  } else if (closePrice) {
    const diff = trade.type === "buy" ? closePrice - openPrice : openPrice - closePrice;
    pnl = +(diff * lots * contractSize).toFixed(2);
  }

  return {
    id: trade.id,
    symbol: trade.symbol,
    type: trade.type,
    lots,
    openPrice,
    closePrice,
    currentPrice,
    stopLoss: trade.stopLoss ? parseFloat(trade.stopLoss as string) : null,
    takeProfit: trade.takeProfit ? parseFloat(trade.takeProfit as string) : null,
    pnl,
    swap: parseFloat(trade.swap as string ?? "0"),
    commission: parseFloat(trade.commission as string ?? "0"),
    status: trade.status,
    openedAt: trade.openedAt.toISOString(),
    closedAt: trade.closedAt ? trade.closedAt.toISOString() : null,
  };
}

router.get("/trades", async (req, res) => {
  try {
    const trades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "open"))
      .orderBy(desc(tradesTable.openedAt));
    res.json(trades.map(formatTrade));
  } catch (err) {
    req.log.error({ err }, "Error fetching trades");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/trades", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  const body = OpenTradeBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Invalid request body" }); return; }

  try {
    const { symbol, type, lots, stopLoss, takeProfit } = body.data;
    const currentPrice = getCurrentPrice(symbol);
    const openPrice = type === "buy" ? currentPrice : currentPrice;
    const commission = 1.00; // Fixed $1 commission per trade

    const [trade] = await db.insert(tradesTable).values({
      symbol,
      type,
      lots: lots.toString(),
      openPrice: openPrice.toString(),
      stopLoss: stopLoss?.toString() ?? null,
      takeProfit: takeProfit?.toString() ?? null,
      commission: commission.toString(),
      swap: "0",
      status: "open",
    }).returning();

    res.status(201).json(formatTrade(trade));
  } catch (err) {
    req.log.error({ err }, "Error opening trade");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/trades/:id/close", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  const params = CloseTradeParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid trade id" }); return; }

  try {
    const [existing] = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.id, params.data.id));

    if (!existing) { res.status(404).json({ error: "Trade not found" }); return; }
    if (existing.status !== "open") { res.status(400).json({ error: "Trade already closed" }); return; }

    const closePrice = getCurrentPrice(existing.symbol);
    const [updated] = await db
      .update(tradesTable)
      .set({
        status: "closed",
        closePrice: closePrice.toString(),
        closedAt: new Date(),
      })
      .where(eq(tradesTable.id, params.data.id))
      .returning();

    res.json(formatTrade(updated));
  } catch (err) {
    req.log.error({ err }, "Error closing trade");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/trades/history", async (req, res) => {
  const query = GetTradeHistoryQueryParams.safeParse(req.query);
  const limit = query.success ? query.data.limit : 20;

  try {
    const trades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "closed"))
      .orderBy(desc(tradesTable.closedAt))
      .limit(limit);
    res.json(trades.map(formatTrade));
  } catch (err) {
    req.log.error({ err }, "Error fetching trade history");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/trades/summary", async (req, res) => {
  try {
    const closed = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "closed"));

    const formatted = closed.map(formatTrade);
    const totalTrades = formatted.length;
    const winning = formatted.filter(t => t.pnl > 0);
    const losing = formatted.filter(t => t.pnl < 0);
    const totalPnl = +formatted.reduce((s, t) => s + t.pnl, 0).toFixed(2);
    const pnls = formatted.map(t => t.pnl);

    res.json({
      totalTrades,
      winningTrades: winning.length,
      losingTrades: losing.length,
      winRate: totalTrades > 0 ? +((winning.length / totalTrades) * 100).toFixed(1) : 0,
      totalPnl,
      bestTrade: pnls.length > 0 ? +Math.max(...pnls).toFixed(2) : 0,
      worstTrade: pnls.length > 0 ? +Math.min(...pnls).toFixed(2) : 0,
      averagePnl: totalTrades > 0 ? +(totalPnl / totalTrades).toFixed(2) : 0,
    });
  } catch (err) {
    req.log.error({ err }, "Error fetching trade summary");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
