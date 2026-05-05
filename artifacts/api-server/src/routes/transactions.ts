import { Router } from "express";
import { db, transactionsTable } from "@workspace/db";
import { desc, eq, and } from "drizzle-orm";
import { computeBalance, TX_FEE } from "../lib/balance";

const router = Router();

const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
const MIN_AMOUNT = 10;

function formatTx(tx: typeof transactionsTable.$inferSelect) {
  return {
    id: tx.id,
    userId: tx.userId ?? null,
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

// GET /api/transactions — authenticated user's own transaction history
router.get("/transactions", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  try {
    const rows = await db
      .select()
      .from(transactionsTable)
      .where(eq(transactionsTable.userId, req.user.id))
      .orderBy(desc(transactionsTable.createdAt));
    res.json(rows.map(formatTx));
  } catch (err) {
    req.log.error({ err }, "Error fetching transactions");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/transactions/deposit
router.post("/transactions/deposit", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const { method, amount: rawAmount, address, cardLast4, note, screenshotUrl: rawScreenshot } = req.body as Record<string, unknown>;
  const amount = parseFloat(String(rawAmount ?? ""));

  if (!method || typeof method !== "string") {
    res.status(400).json({ error: "Payment method is required." }); return;
  }
  if (isNaN(amount) || amount < MIN_AMOUNT) {
    res.status(400).json({ error: `Minimum deposit is $${MIN_AMOUNT}.` }); return;
  }

  const screenshotUrl: string | null = (() => {
    if (!rawScreenshot || typeof rawScreenshot !== "string") return null;
    // Accept any data: URL — covers HEIC/HEIF (may arrive as data:image/heic,
    // data:application/octet-stream, or even data:;base64 on some iOS versions)
    // as well as standard JPG / PNG / WEBP.
    if (!rawScreenshot.startsWith("data:")) return null;
    if (Buffer.byteLength(rawScreenshot, "utf8") > MAX_SCREENSHOT_BYTES) return null;
    return rawScreenshot;
  })();

  try {
    const [tx] = await db.insert(transactionsTable).values({
      userId: req.user.id,
      type: "deposit",
      method: method as "crypto_trc20" | "card_visa" | "card_mastercard",
      amount: amount.toString(),
      fee: TX_FEE.toFixed(2),
      currency: method === "crypto_trc20" ? "USDT" : "USD",
      status: "pending",
      address: typeof address === "string" ? address : null,
      cardLast4: typeof cardLast4 === "string" ? cardLast4 : null,
      note: typeof note === "string" ? note : null,
      screenshotUrl,
    }).returning();

    req.log.info({ txId: tx.id, method, amount, fee: TX_FEE, userId: req.user.id }, "Deposit created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating deposit");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/transactions/withdraw
router.post("/transactions/withdraw", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const { method, amount: rawAmount, address, cardLast4, note } = req.body as Record<string, unknown>;
  const amount = parseFloat(String(rawAmount ?? ""));

  if (!method || typeof method !== "string") {
    res.status(400).json({ error: "Payment method is required." }); return;
  }
  if (isNaN(amount) || amount < MIN_AMOUNT) {
    res.status(400).json({ error: `Minimum withdrawal is $${MIN_AMOUNT}.` }); return;
  }
  if (method === "crypto_trc20" && (!address || typeof address !== "string" || !address.trim())) {
    res.status(400).json({ error: "TRC20 wallet address is required." }); return;
  }

  const totalDeduction = amount + TX_FEE;

  try {
    const { balance } = await computeBalance(req.user.id);
    if (balance < totalDeduction) {
      res.status(400).json({
        error: `Insufficient balance. You need $${totalDeduction.toFixed(2)} (amount + $${TX_FEE.toFixed(2)} fee) but your available balance is $${balance.toFixed(2)}.`,
      });
      return;
    }

    const [tx] = await db.insert(transactionsTable).values({
      userId: req.user.id,
      type: "withdrawal",
      method: method as "crypto_trc20" | "card_visa" | "card_mastercard",
      amount: amount.toString(),
      fee: TX_FEE.toFixed(2),
      currency: method === "crypto_trc20" ? "USDT" : "USD",
      status: "pending",
      address: typeof address === "string" ? address.trim() : null,
      cardLast4: typeof cardLast4 === "string" ? cardLast4 : null,
      note: typeof note === "string" ? note : `USDT TRC20 withdrawal — funds locked pending admin processing`,
    }).returning();

    req.log.info({ txId: tx.id, method, amount, fee: TX_FEE, totalDeduction, userId: req.user.id }, "Withdrawal created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating withdrawal");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
