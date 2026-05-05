import { Router } from "express";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq, desc, and } from "drizzle-orm";
import { OpenTradeBody, CloseTradeParams, GetTradeHistoryQueryParams } from "@workspace/api-zod";
import { executionPrice, contractSizeFor, liveBid, priceDp, commissionPerTrade } from "../lib/prices";
import { computeBalance, LEVERAGE } from "../lib/balance";

const router = Router();

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Validate SL/TP direction against the current market price.
 * Returns a human-readable error string, or null if values are valid.
 *
 * Rules:
 *   BUY  → SL must be BELOW current price, TP must be ABOVE current price
 *   SELL → SL must be ABOVE current price, TP must be BELOW current price
 */
function validateSLTP(
  type: "buy" | "sell",
  curPrice: number,
  stopLoss?: number | null,
  takeProfit?: number | null,
): string | null {
  const dp  = priceDp(curPrice);
  const fmt = curPrice.toFixed(dp);

  if (stopLoss != null) {
    if (type === "buy"  && stopLoss >= curPrice)
      return `Invalid SL/TP: Stop Loss must be below current market price (${fmt}).`;
    if (type === "sell" && stopLoss <= curPrice)
      return `Invalid SL/TP: Stop Loss must be above current market price (${fmt}).`;
  }
  if (takeProfit != null) {
    if (type === "buy"  && takeProfit <= curPrice)
      return `Invalid SL/TP: Take Profit must be above current market price (${fmt}).`;
    if (type === "sell" && takeProfit >= curPrice)
      return `Invalid SL/TP: Take Profit must be below current market price (${fmt}).`;
  }
  return null;
}

function formatTrade(trade: typeof tradesTable.$inferSelect) {
  const lots        = parseFloat(trade.lots as string);
  const openPrice   = parseFloat(trade.openPrice as string);
  const closePrice  = trade.closePrice ? parseFloat(trade.closePrice as string) : null;
  const cs          = contractSizeFor(trade.symbol);
  const dp          = priceDp(openPrice);

  const currentPrice = trade.status === "open"
    ? (liveBid[trade.symbol] ?? openPrice)
    : null;

  let pnl = 0;
  if (trade.status === "open" && currentPrice != null) {
    const diff = trade.type === "buy"
      ? currentPrice - openPrice
      : openPrice    - currentPrice;
    pnl = +(diff * lots * cs).toFixed(2);
  } else if (closePrice != null) {
    const diff = trade.type === "buy"
      ? closePrice - openPrice
      : openPrice  - closePrice;
    pnl = +(diff * lots * cs).toFixed(2);
  }

  return {
    id:          trade.id,
    userId:      trade.userId ?? null,
    symbol:      trade.symbol,
    type:        trade.type,
    lots,
    openPrice,
    closePrice,
    currentPrice,
    stopLoss:    trade.stopLoss    ? parseFloat(trade.stopLoss    as string) : null,
    takeProfit:  trade.takeProfit  ? parseFloat(trade.takeProfit  as string) : null,
    pnl,
    swap:        parseFloat((trade.swap       as string) ?? "0"),
    commission:  parseFloat((trade.commission as string) ?? "0"),
    status:      trade.status,
    openedAt:    trade.openedAt.toISOString(),
    closedAt:    trade.closedAt ? trade.closedAt.toISOString() : null,
    dp,
  };
}

// ── Routes ────────────────────────────────────────────────────────────────────

router.get("/trades", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  try {
    const trades = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.status, "open"), eq(tradesTable.userId, req.user.id)))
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
    const openPrice  = executionPrice(symbol, type);
    const commission = commissionPerTrade;

    // ── Minimum lot size guard ────────────────────────────────────────────────
    if (lots < 0.10) {
      res.status(400).json({ error: "Minimum lot size is 0.10 to cover trading commissions." });
      return;
    }

    // ── SL/TP direction validation ────────────────────────────────────────────
    // Use the current mid-price (liveBid) as the reference — this is the same
    // price the client displays and what the execution engine monitors.
    const curBid      = liveBid[symbol] ?? openPrice;
    const sltpError   = validateSLTP(type, curBid, stopLoss ?? null, takeProfit ?? null);
    if (sltpError) { res.status(400).json({ error: sltpError }); return; }

    // ── Margin & funds guard ──────────────────────────────────────────────────
    // Required margin = (Lots × ContractSize × OpenPrice) / Leverage
    // Free margin     = Equity − UsedMargin (existing open trades)
    // Check: freeMargin ≥ newMargin + commission
    const newMargin = (lots * contractSizeFor(symbol) * openPrice) / LEVERAGE;

    const { balance } = await computeBalance(req.user.id);

    // Compute equity & used margin from existing open positions
    const existingOpen = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.status, "open"), eq(tradesTable.userId, req.user.id)));

    let existingFloating = 0;
    let usedMargin       = 0;
    for (const t of existingOpen) {
      const tLots  = parseFloat(t.lots      as string);
      const tOpen  = parseFloat(t.openPrice as string);
      const tCs    = contractSizeFor(t.symbol);
      const tCur   = liveBid[t.symbol] ?? tOpen;
      const diff   = t.type === "buy" ? tCur - tOpen : tOpen - tCur;
      existingFloating += diff * tLots * tCs;
      usedMargin       += (tLots * tCs * tOpen) / LEVERAGE;
    }

    const equity     = balance + existingFloating;
    const freeMargin = equity - usedMargin;
    const totalCost  = commission + newMargin;

    if (freeMargin < totalCost) {
      req.log.warn(
        { userId: req.user.id, freeMargin: +freeMargin.toFixed(2), newMargin: +newMargin.toFixed(2), commission, totalCost: +totalCost.toFixed(2) },
        "Trade blocked: insufficient margin",
      );
      res.status(400).json({
        error: `Insufficient funds. Required: $${totalCost.toFixed(2)} (margin $${newMargin.toFixed(2)} + commission $${commission.toFixed(2)}), free margin: $${freeMargin.toFixed(2)}.`,
      });
      return;
    }

    const [trade] = await db.insert(tradesTable).values({
      userId:     req.user.id,
      symbol,
      type,
      lots:       lots.toFixed(2),
      openPrice:  openPrice.toString(),
      stopLoss:   stopLoss?.toString()   ?? null,
      takeProfit: takeProfit?.toString() ?? null,
      commission: commission.toFixed(2),
      swap:       "0",
      status:     "open",
    }).returning();

    req.log.info({ symbol, type, lots, openPrice, commission, userId: req.user.id }, "Trade opened");
    res.status(201).json(formatTrade(trade));
  } catch (err) {
    req.log.error({ err }, "Error opening trade");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /api/trades/:id/sltp — modify Stop Loss / Take Profit ──────────────
router.patch("/trades/:id/sltp", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const id = parseInt(req.params.id ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid trade id" }); return; }

  const { stopLoss: rawSL, takeProfit: rawTP } = req.body as Record<string, unknown>;
  const stopLoss   = rawSL   != null && rawSL   !== "" ? parseFloat(String(rawSL))   : null;
  const takeProfit = rawTP   != null && rawTP   !== "" ? parseFloat(String(rawTP))   : null;

  if (stopLoss   != null && isNaN(stopLoss))   { res.status(400).json({ error: "Invalid stopLoss value" });   return; }
  if (takeProfit != null && isNaN(takeProfit)) { res.status(400).json({ error: "Invalid takeProfit value" }); return; }

  try {
    const [trade] = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.id, id), eq(tradesTable.userId, req.user.id)));

    if (!trade)                  { res.status(404).json({ error: "Trade not found" });           return; }
    if (trade.status !== "open") { res.status(400).json({ error: "Cannot modify a closed trade" }); return; }

    const curPrice  = liveBid[trade.symbol] ?? parseFloat(trade.openPrice as string);
    const sltpErr   = validateSLTP(trade.type as "buy" | "sell", curPrice, stopLoss, takeProfit);
    if (sltpErr) { res.status(400).json({ error: sltpErr }); return; }

    const [updated] = await db
      .update(tradesTable)
      .set({
        stopLoss:   stopLoss   != null ? stopLoss.toString()   : null,
        takeProfit: takeProfit != null ? takeProfit.toString() : null,
      })
      .where(eq(tradesTable.id, id))
      .returning();

    req.log.info({ tradeId: id, stopLoss, takeProfit, userId: req.user.id }, "SL/TP modified");
    res.json(formatTrade(updated));
  } catch (err) {
    req.log.error({ err }, "Error modifying SL/TP");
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
      .where(and(eq(tradesTable.id, params.data.id), eq(tradesTable.userId, req.user.id)));

    if (!existing)                   { res.status(404).json({ error: "Trade not found" });      return; }
    if (existing.status !== "open")  { res.status(400).json({ error: "Trade already closed" }); return; }

    const closePrice = liveBid[existing.symbol] ?? parseFloat(existing.openPrice as string);
    const dp         = priceDp(closePrice);

    const [updated] = await db
      .update(tradesTable)
      .set({ status: "closed", closePrice: closePrice.toFixed(dp), closedAt: new Date() })
      .where(eq(tradesTable.id, params.data.id))
      .returning();

    res.json(formatTrade(updated));
  } catch (err) {
    req.log.error({ err }, "Error closing trade");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/trades/history", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  const query = GetTradeHistoryQueryParams.safeParse(req.query);
  const limit  = query.success ? query.data.limit : 20;

  try {
    const trades = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.status, "closed"), eq(tradesTable.userId, req.user.id)))
      .orderBy(desc(tradesTable.closedAt))
      .limit(limit);
    res.json(trades.map(formatTrade));
  } catch (err) {
    req.log.error({ err }, "Error fetching trade history");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/trades/summary", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  try {
    const closed = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.status, "closed"), eq(tradesTable.userId, req.user.id)));

    const formatted   = closed.map(formatTrade);
    const totalTrades = formatted.length;
    const winning     = formatted.filter(t => t.pnl > 0);
    const losing      = formatted.filter(t => t.pnl < 0);
    const totalPnl    = +formatted.reduce((s, t) => s + t.pnl, 0).toFixed(2);
    const pnls        = formatted.map(t => t.pnl);

    res.json({
      totalTrades,
      winningTrades: winning.length,
      losingTrades:  losing.length,
      winRate:       totalTrades > 0 ? +((winning.length / totalTrades) * 100).toFixed(1) : 0,
      totalPnl,
      bestTrade:     pnls.length > 0 ? +Math.max(...pnls).toFixed(2) : 0,
      worstTrade:    pnls.length > 0 ? +Math.min(...pnls).toFixed(2) : 0,
      averagePnl:    totalTrades > 0 ? +(totalPnl / totalTrades).toFixed(2) : 0,
    });
  } catch (err) {
    req.log.error({ err }, "Error fetching trade summary");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
