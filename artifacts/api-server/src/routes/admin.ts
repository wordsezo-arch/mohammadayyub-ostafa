import { Router } from "express";
import { db, transactionsTable, tradesTable, usersTable, kycTable } from "@workspace/db";
import { eq, desc, and, or, ilike, inArray } from "drizzle-orm";
import { adminMiddleware } from "../middlewares/adminMiddleware";
import {
  priceOffsets, setOffset,
  priceSpread,  setSpread,
  commissionPerTrade, setCommission,
  SYMBOLS_CONFIG,
  contractSizeFor, liveBid, priceDp,
} from "../lib/prices";
import { reapplyOffset } from "../lib/priceFeed";
import { computeBalance, INITIAL_BALANCE } from "../lib/balance";
import { saveSetting } from "../lib/settings";

const router = Router();

// ── Formatters ────────────────────────────────────────────────────────────────

function formatTx(tx: typeof transactionsTable.$inferSelect) {
  return {
    id:           tx.id,
    userId:       tx.userId       ?? null,
    type:         tx.type,
    method:       tx.method,
    amount:       parseFloat(tx.amount as string),
    fee:          parseFloat((tx.fee as string) ?? "1.00"),
    currency:     tx.currency,
    status:       tx.status,
    address:      tx.address      ?? null,
    cardLast4:    tx.cardLast4    ?? null,
    note:         tx.note         ?? null,
    txid:         tx.txid         ?? null,
    txidVerified: tx.txidVerified ?? null,
    screenshotUrl: tx.screenshotUrl ?? null,
    createdAt:    tx.createdAt.toISOString(),
    updatedAt:    tx.updatedAt.toISOString(),
  };
}

function formatTrade(trade: typeof tradesTable.$inferSelect) {
  const lots      = parseFloat(trade.lots as string);
  const openPrice = parseFloat(trade.openPrice as string);
  const closePrice= trade.closePrice ? parseFloat(trade.closePrice as string) : null;
  const cs        = contractSizeFor(trade.symbol);
  const dp        = priceDp(openPrice);
  const curPrice  = trade.status === "open" ? (liveBid[trade.symbol] ?? openPrice) : null;

  let pnl = 0;
  if (trade.status === "open" && curPrice != null) {
    pnl = +((trade.type === "buy" ? curPrice - openPrice : openPrice - curPrice) * lots * cs).toFixed(2);
  } else if (closePrice != null) {
    pnl = +((trade.type === "buy" ? closePrice - openPrice : openPrice - closePrice) * lots * cs).toFixed(2);
  }

  return {
    id:          trade.id,
    userId:      trade.userId ?? null,
    symbol:      trade.symbol,
    type:        trade.type,
    lots,
    openPrice,
    closePrice,
    currentPrice: curPrice,
    stopLoss:    trade.stopLoss    ? parseFloat(trade.stopLoss    as string) : null,
    takeProfit:  trade.takeProfit  ? parseFloat(trade.takeProfit  as string) : null,
    pnl,
    commission:  parseFloat((trade.commission as string) ?? "0"),
    status:      trade.status,
    openedAt:    trade.openedAt.toISOString(),
    closedAt:    trade.closedAt ? trade.closedAt.toISOString() : null,
    dp,
  };
}

// ── Admin check ───────────────────────────────────────────────────────────────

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

// ── Transactions management ───────────────────────────────────────────────────

router.get("/admin/transactions", adminMiddleware, async (req, res) => {
  try {
    const rows = await db.select().from(transactionsTable).orderBy(desc(transactionsTable.createdAt));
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
    if (existing.status !== "pending") { res.status(400).json({ error: `Cannot approve a ${existing.status} transaction` }); return; }
    const [updated] = await db.update(transactionsTable).set({ status: "completed", updatedAt: new Date() }).where(eq(transactionsTable.id, id)).returning();
    req.log.info({ txId: id }, "Admin approved transaction");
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
    if (existing.status !== "pending") { res.status(400).json({ error: `Cannot reject a ${existing.status} transaction` }); return; }
    const [updated] = await db.update(transactionsTable).set({ status: "cancelled", updatedAt: new Date() }).where(eq(transactionsTable.id, id)).returning();
    req.log.info({ txId: id }, "Admin rejected transaction");
    res.json(formatTx(updated));
  } catch (err) {
    req.log.error({ err }, "Admin: error rejecting transaction");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── User Management ───────────────────────────────────────────────────────────

router.get("/admin/users", adminMiddleware, async (req, res) => {
  try {
    const searchQ = typeof req.query.search === "string" ? req.query.search.trim() : "";

    let users = await db.select().from(usersTable).orderBy(desc(usersTable.createdAt));

    // Client-side search filter (small user sets)
    if (searchQ) {
      const q = searchQ.toLowerCase();
      users = users.filter(u =>
        (u.email        ?? "").toLowerCase().includes(q) ||
        (u.firstName    ?? "").toLowerCase().includes(q) ||
        (u.lastName     ?? "").toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q),
      );
    }

    // Compute balance for each user in parallel
    const withBalance = await Promise.all(
      users.map(async (u) => {
        const { balance, realizedPnl, totalCommissions } = await computeBalance(u.id);
        // Count trades
        const userTrades = await db.select().from(tradesTable).where(eq(tradesTable.userId, u.id));
        const openCount  = userTrades.filter(t => t.status === "open").length;
        const totalCount = userTrades.length;

        return {
          id:            u.id,
          email:         u.email         ?? null,
          firstName:     u.firstName     ?? null,
          lastName:      u.lastName      ?? null,
          profileImageUrl: u.profileImageUrl ?? null,
          createdAt:     u.createdAt.toISOString(),
          balance,
          realizedPnl:   +realizedPnl.toFixed(2),
          totalCommissions: +totalCommissions.toFixed(2),
          openTrades:    openCount,
          totalTrades:   totalCount,
        };
      }),
    );

    res.json(withBalance);
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching users");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/admin/users/:id/trades", adminMiddleware, async (req, res) => {
  const userId = req.params.id as string;
  try {
    const trades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.userId, userId))
      .orderBy(desc(tradesTable.openedAt));
    res.json(trades.map(formatTrade));
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching user trades");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/admin/users/:id/transactions", adminMiddleware, async (req, res) => {
  const userId = req.params.id as string;
  try {
    const txs = await db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.userId, userId))
      .orderBy(desc(transactionsTable.createdAt));
    res.json(txs.map(formatTx));
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching user transactions");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /admin/users/:id/balance/adjust
// Creates an instant admin adjustment transaction (completed, fee=0).
// direction: "credit" → add funds;  "debit" → remove funds
router.post("/admin/users/:id/balance/adjust", adminMiddleware, async (req, res) => {
  const userId = req.params.id as string;
  const { direction, amount: rawAmount, note } = req.body as Record<string, unknown>;
  const amount = parseFloat(String(rawAmount ?? ""));

  if (direction !== "credit" && direction !== "debit") {
    res.status(400).json({ error: "direction must be 'credit' or 'debit'" }); return;
  }
  if (isNaN(amount) || amount <= 0) {
    res.status(400).json({ error: "amount must be a positive number" }); return;
  }

  // For debits, check the user has enough balance
  if (direction === "debit") {
    const { balance } = await computeBalance(userId);
    if (balance < amount) {
      res.status(400).json({ error: `Cannot debit $${amount.toFixed(2)} — user balance is only $${balance.toFixed(2)}` });
      return;
    }
  }

  try {
    const noteStr = typeof note === "string" && note.trim()
      ? `Admin ${direction}: ${note.trim()}`
      : `Admin ${direction}`;

    const [tx] = await db.insert(transactionsTable).values({
      userId,
      type:     direction === "credit" ? "deposit" : "withdrawal",
      method:   "admin_adjustment" as "crypto_trc20",  // cast to satisfy TS enum
      amount:   amount.toFixed(2),
      fee:      "0.00",   // admin adjustments have no fee — full amount credited/debited
      currency: "USD",
      status:   "completed",
      note:     noteStr,
    }).returning();

    req.log.info({ userId, direction, amount, txId: tx.id }, "Admin balance adjustment");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Admin: error adjusting balance");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /admin/users/:id/balance/set
// Sets the user's balance to an exact absolute amount by computing the
// difference and inserting a single completed admin_adjustment transaction.
router.post("/admin/users/:id/balance/set", adminMiddleware, async (req, res) => {
  const userId = req.params.id as string;
  const { targetAmount: rawTarget, note } = req.body as Record<string, unknown>;
  const targetAmount = parseFloat(String(rawTarget ?? ""));

  if (isNaN(targetAmount) || targetAmount < 0) {
    res.status(400).json({ error: "targetAmount must be a non-negative number" }); return;
  }

  const { balance: currentBalance } = await computeBalance(userId);
  const diff = +(targetAmount - currentBalance).toFixed(2);

  if (Math.abs(diff) < 0.01) {
    // Already at target — return a synthetic no-op response
    res.json({ message: "Balance already at target", balance: currentBalance }); return;
  }

  const isCredit = diff > 0;
  const noteStr  = typeof note === "string" && note.trim()
    ? `Admin set balance: ${note.trim()}`
    : `Admin set balance to $${targetAmount.toFixed(2)}`;

  try {
    const [tx] = await db.insert(transactionsTable).values({
      userId,
      type:     isCredit ? "deposit" : "withdrawal",
      method:   "admin_adjustment" as "crypto_trc20",
      amount:   Math.abs(diff).toFixed(2),
      fee:      "0.00",
      currency: "USD",
      status:   "completed",
      note:     noteStr,
    }).returning();

    req.log.info({ userId, targetAmount, currentBalance, diff, txId: tx.id }, "Admin set balance");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Admin: error setting balance");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Price Offset API ──────────────────────────────────────────────────────────

router.get("/admin/price-offsets", adminMiddleware, (_req, res) => {
  const result: Record<string, number> = {};
  for (const { symbol } of SYMBOLS_CONFIG) result[symbol] = priceOffsets[symbol] ?? 0;
  res.json(result);
});

router.put("/admin/price-offsets/:symbol", adminMiddleware, (req, res) => {
  const symbol = (req.params.symbol as string).toUpperCase();
  const known  = SYMBOLS_CONFIG.some(s => s.symbol === symbol);
  if (!known) { res.status(400).json({ error: "Unknown symbol" }); return; }
  const { offset } = req.body as { offset?: unknown };
  if (typeof offset !== "number" || !isFinite(offset)) { res.status(400).json({ error: "offset must be a finite number" }); return; }
  setOffset(symbol, offset);
  reapplyOffset(symbol);
  void saveSetting(`offset:${symbol}`, offset);
  req.log.info({ symbol, offset }, "Admin: price offset updated");
  res.json({ symbol, offset });
});

// ── Spread API ────────────────────────────────────────────────────────────────

router.get("/admin/price-spreads", adminMiddleware, (_req, res) => {
  const result: Record<string, number> = {};
  for (const { symbol } of SYMBOLS_CONFIG) result[symbol] = priceSpread[symbol] ?? 0;
  res.json(result);
});

router.put("/admin/price-spreads/:symbol", adminMiddleware, (req, res) => {
  const symbol = (req.params.symbol as string).toUpperCase();
  const known  = SYMBOLS_CONFIG.some(s => s.symbol === symbol);
  if (!known) { res.status(400).json({ error: "Unknown symbol" }); return; }
  const { spread } = req.body as { spread?: unknown };
  if (typeof spread !== "number" || !isFinite(spread) || spread < 0) { res.status(400).json({ error: "spread must be a non-negative finite number" }); return; }
  setSpread(symbol, spread);
  void saveSetting(`spread:${symbol}`, spread);
  req.log.info({ symbol, spread }, "Admin: price spread updated");
  res.json({ symbol, spread });
});

// ── Commission API ────────────────────────────────────────────────────────────

router.get("/admin/commission", adminMiddleware, (_req, res) => {
  res.json({ commissionPerTrade });
});

router.put("/admin/commission", adminMiddleware, (req, res) => {
  const { amount } = req.body as { amount?: unknown };
  if (typeof amount !== "number" || !isFinite(amount) || amount < 0) { res.status(400).json({ error: "amount must be a non-negative finite number" }); return; }
  setCommission(amount);
  void saveSetting("commission", commissionPerTrade);
  req.log.info({ commissionPerTrade }, "Admin: commission updated");
  res.json({ commissionPerTrade });
});

// ── Platform Profit API ───────────────────────────────────────────────────────

router.get("/admin/platform-profit", adminMiddleware, async (req, res) => {
  try {
    const allTrades = await db.select().from(tradesTable);
    let totalCommissions = 0, openCommissions = 0, closedCommissions = 0;
    for (const t of allTrades) {
      const c = parseFloat((t.commission as string) ?? "0");
      totalCommissions += c;
      if (t.status === "open")   openCommissions   += c;
      if (t.status === "closed") closedCommissions += c;
    }
    res.json({
      totalCommissions:  +totalCommissions.toFixed(2),
      openCommissions:   +openCommissions.toFixed(2),
      closedCommissions: +closedCommissions.toFixed(2),
      totalTrades:       allTrades.length,
      openTrades:        allTrades.filter(t => t.status === "open").length,
      closedTrades:      allTrades.filter(t => t.status === "closed").length,
    });
  } catch (err) {
    req.log.error({ err }, "Admin: error fetching platform profit");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── KYC Admin ─────────────────────────────────────────────────────────────────

router.get("/admin/kyc", adminMiddleware, async (req, res) => {
  try {
    const allKyc = await db.select().from(kycTable).orderBy(desc(kycTable.submittedAt));
    const userIds = allKyc.map(k => k.userId);
    const users   = userIds.length > 0
      ? await db.select({ id: usersTable.id, email: usersTable.email, firstName: usersTable.firstName, lastName: usersTable.lastName })
          .from(usersTable).where(inArray(usersTable.id, userIds))
      : [];
    const userMap = Object.fromEntries(users.map(u => [u.id, u]));
    res.json(allKyc.map(k => ({
      ...k,
      userEmail: userMap[k.userId]?.email   ?? k.userId,
      userName:  [userMap[k.userId]?.firstName, userMap[k.userId]?.lastName].filter(Boolean).join(" ") || null,
    })));
  } catch (err) {
    req.log.error({ err }, "Admin: error listing KYC");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/kyc/:id/approve", adminMiddleware, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  try {
    await db.update(kycTable).set({ status: "approved", adminNote: null, reviewedAt: new Date() }).where(eq(kycTable.id, id));
    req.log.info({ kycId: id }, "Admin: KYC approved");
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Admin: error approving KYC");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/kyc/:id/reject", adminMiddleware, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const { note } = req.body as { note?: string };
  try {
    await db.update(kycTable).set({
      status:     "rejected",
      adminNote:  typeof note === "string" && note.trim() ? note.trim() : null,
      reviewedAt: new Date(),
    }).where(eq(kycTable.id, id));
    req.log.info({ kycId: id }, "Admin: KYC rejected");
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Admin: error rejecting KYC");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
