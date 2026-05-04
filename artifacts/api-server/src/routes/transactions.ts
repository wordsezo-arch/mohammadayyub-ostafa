import { Router } from "express";
import { db } from "@workspace/db";
import { transactionsTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import { CreateDepositBody, CreateWithdrawalBody } from "@workspace/api-zod";

const router = Router();

function formatTx(tx: typeof transactionsTable.$inferSelect) {
  return {
    id: tx.id,
    type: tx.type,
    method: tx.method,
    amount: parseFloat(tx.amount as string),
    currency: tx.currency,
    status: tx.status,
    address: tx.address ?? null,
    cardLast4: tx.cardLast4 ?? null,
    note: tx.note ?? null,
    createdAt: tx.createdAt.toISOString(),
    updatedAt: tx.updatedAt.toISOString(),
  };
}

router.get("/transactions", async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(transactionsTable)
      .orderBy(desc(transactionsTable.createdAt));
    res.json(rows.map(formatTx));
  } catch (err) {
    req.log.error({ err }, "Error fetching transactions");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/transactions/deposit", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const body = CreateDepositBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Invalid request body" }); return; }

  const { method, amount, address, cardLast4, note } = body.data;

  if (amount <= 0) { res.status(400).json({ error: "Amount must be positive" }); return; }

  try {
    const [tx] = await db.insert(transactionsTable).values({
      type: "deposit",
      method,
      amount: amount.toString(),
      currency: method === "crypto_trc20" ? "USDT" : "USD",
      status: "pending",
      address: address ?? null,
      cardLast4: cardLast4 ?? null,
      note: note ?? null,
    }).returning();

    req.log.info({ txId: tx.id, method, amount }, "Deposit created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating deposit");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/transactions/withdraw", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const body = CreateWithdrawalBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Invalid request body" }); return; }

  const { method, amount, address, cardLast4, note } = body.data;

  if (amount <= 0) { res.status(400).json({ error: "Amount must be positive" }); return; }
  if (method === "crypto_trc20" && !address) {
    res.status(400).json({ error: "TRC20 address is required for crypto withdrawals" });
    return;
  }

  try {
    const [tx] = await db.insert(transactionsTable).values({
      type: "withdrawal",
      method,
      amount: amount.toString(),
      currency: method === "crypto_trc20" ? "USDT" : "USD",
      status: "pending",
      address: address ?? null,
      cardLast4: cardLast4 ?? null,
      note: note ?? null,
    }).returning();

    req.log.info({ txId: tx.id, method, amount }, "Withdrawal created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating withdrawal");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
