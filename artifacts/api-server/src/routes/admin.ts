import { Router } from "express";
import { db, transactionsTable, tradesTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { adminMiddleware } from "../middlewares/adminMiddleware";
import {
  priceOffsets, setOffset,
  priceSpread,  setSpread,
  commissionPerTrade, setCommission,
  SYMBOLS_CONFIG,
} from "../lib/prices";
import { reapplyOffset } from "../lib/priceFeed";

const router = Router();

function formatTx(tx: typeof transactionsTable.$inferSelect) {
  return {
    id: tx.id,
    type: tx.type,
    method: tx.method,
    amount: parseFloat(tx.amount as string),
    fee: parseFloat((tx.fee as string) ?? "1.00"),
    currency: tx.currency,
    status: tx.status,
    address: tx.address ?? null,
    cardLast4: tx.cardLast4 ?? null,
    note: tx.note ?? null,
    screenshotUrl: tx.screenshotUrl ?? null,
    createdAt: tx.createdAt.toISOString(),
    updatedAt: tx.updatedAt.toISOString(),
  };
}

// Returns whether the current user is admin + their user ID for setup guidance
router.get("/admin/check", (req, res) => {
  const adminUserId = process.env.ADMIN_USER_ID;
  if (!req.isAuthenticated()) {
    res.json({ isAdmin: false, userId: null, configured: !!adminUserId });
    return;
  }
  res.json({
    isAdmin: !!adminUserId && req.user.id === adminUserId,
    userId: req.user.id,
    configured: !!adminUserId,
  });
});

router.get("/admin/transactions", adminMiddleware, async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(transactionsTable)
      .orderBy(desc(transactionsTable.createdAt));
    res.json(rows.map(formatTx));
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching transactions");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/transactions/:id/approve", adminMiddleware, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid transaction ID" }); return; }

  try {
    const [existing] = await db.select().from(transactionsTable).where(eq(transactionsTable.id, id));
    if (!existing) { res.status(404).json({ error: "Transaction not found" }); return; }
    if (existing.status !== "pending") {
      res.status(400).json({ error: `Cannot approve a ${existing.status} transaction` });
      return;
    }

    const [updated] = await db
      .update(transactionsTable)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(transactionsTable.id, id))
      .returning();

    req.log.info({ txId: id, type: existing.type, amount: existing.amount, fee: existing.fee }, "Admin approved transaction");
    res.json(formatTx(updated));
  } catch (err) {
    req.log.error({ err }, "Admin: error approving transaction");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/transactions/:id/reject", adminMiddleware, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid transaction ID" }); return; }

  try {
    const [existing] = await db.select().from(transactionsTable).where(eq(transactionsTable.id, id));
    if (!existing) { res.status(404).json({ error: "Transaction not found" }); return; }
    if (existing.status !== "pending") {
      res.status(400).json({ error: `Cannot reject a ${existing.status} transaction` });
      return;
    }

    const [updated] = await db
      .update(transactionsTable)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(transactionsTable.id, id))
      .returning();

    req.log.info({ txId: id, type: existing.type, amount: existing.amount }, "Admin rejected transaction");
    res.json(formatTx(updated));
  } catch (err) {
    req.log.error({ err }, "Admin: error rejecting transaction");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Price Offset API ──────────────────────────────────────────────────────────

router.get("/admin/price-offsets", adminMiddleware, (_req, res) => {
  const result: Record<string, number> = {};
  for (const { symbol } of SYMBOLS_CONFIG) {
    result[symbol] = priceOffsets[symbol] ?? 0;
  }
  res.json(result);
});

router.put("/admin/price-offsets/:symbol", adminMiddleware, (req, res) => {
  const symbol = (req.params.symbol as string).toUpperCase();
  const known  = SYMBOLS_CONFIG.some(s => s.symbol === symbol);
  if (!known) { res.status(400).json({ error: "Unknown symbol" }); return; }

  const { offset } = req.body as { offset?: unknown };
  if (typeof offset !== "number" || !isFinite(offset)) {
    res.status(400).json({ error: "offset must be a finite number" });
    return;
  }

  setOffset(symbol, offset);
  reapplyOffset(symbol);
  req.log.info({ symbol, offset }, "Admin: price offset updated");
  res.json({ symbol, offset });
});

// ── Spread API ────────────────────────────────────────────────────────────────
// Per-symbol spread (full spread in price units).
// Buy  = mid + spread/2 ; Sell = mid - spread/2
// Resets to 0 on server restart.

router.get("/admin/price-spreads", adminMiddleware, (_req, res) => {
  const result: Record<string, number> = {};
  for (const { symbol } of SYMBOLS_CONFIG) {
    result[symbol] = priceSpread[symbol] ?? 0;
  }
  res.json(result);
});

router.put("/admin/price-spreads/:symbol", adminMiddleware, (req, res) => {
  const symbol = (req.params.symbol as string).toUpperCase();
  const known  = SYMBOLS_CONFIG.some(s => s.symbol === symbol);
  if (!known) { res.status(400).json({ error: "Unknown symbol" }); return; }

  const { spread } = req.body as { spread?: unknown };
  if (typeof spread !== "number" || !isFinite(spread) || spread < 0) {
    res.status(400).json({ error: "spread must be a non-negative finite number" });
    return;
  }

  setSpread(symbol, spread);
  req.log.info({ symbol, spread }, "Admin: price spread updated");
  res.json({ symbol, spread });
});

// ── Commission API ────────────────────────────────────────────────────────────
// Global fixed USD fee deducted from user balance on every trade open.

router.get("/admin/commission", adminMiddleware, (_req, res) => {
  res.json({ commissionPerTrade });
});

router.put("/admin/commission", adminMiddleware, (req, res) => {
  const { amount } = req.body as { amount?: unknown };
  if (typeof amount !== "number" || !isFinite(amount) || amount < 0) {
    res.status(400).json({ error: "amount must be a non-negative finite number" });
    return;
  }

  setCommission(amount);
  req.log.info({ commissionPerTrade }, "Admin: commission updated");
  res.json({ commissionPerTrade });
});

// ── Platform Profit API ───────────────────────────────────────────────────────
// Aggregates all commissions collected from trade opens (open + closed trades).

router.get("/admin/platform-profit", adminMiddleware, async (req, res) => {
  try {
    const allTrades = await db.select().from(tradesTable);

    let totalCommissions  = 0;
    let openCommissions   = 0;
    let closedCommissions = 0;

    for (const t of allTrades) {
      const c = parseFloat((t.commission as string) ?? "0");
      totalCommissions += c;
      if (t.status === "open")   openCommissions   += c;
      if (t.status === "closed") closedCommissions += c;
    }

    const openCount   = allTrades.filter(t => t.status === "open").length;
    const closedCount = allTrades.filter(t => t.status === "closed").length;

    res.json({
      totalCommissions:  +totalCommissions.toFixed(2),
      openCommissions:   +openCommissions.toFixed(2),
      closedCommissions: +closedCommissions.toFixed(2),
      totalTrades:       allTrades.length,
      openTrades:        openCount,
      closedTrades:      closedCount,
    });
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching platform profit");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
