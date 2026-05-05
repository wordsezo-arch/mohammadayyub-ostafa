import { Router } from "express";
import { db, transactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { adminMiddleware } from "../middlewares/adminMiddleware";
import { priceOffsets, setOffset, SYMBOLS_CONFIG } from "../lib/prices";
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
// Returns the current in-memory offset for every known symbol.
// Resets to 0 on server restart — re-enter in Admin if needed.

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
  reapplyOffset(symbol);   // immediately push new price via WebSocket (no 10 s delay)
  req.log.info({ symbol, offset }, "Admin: price offset updated");
  res.json({ symbol, offset });
});

export default router;
