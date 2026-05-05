import { Router } from "express";
import { db, transactionsTable } from "@workspace/db";
import { desc, eq, and } from "drizzle-orm";
import { computeWallet, TX_FEE } from "../lib/balance";
import { verifyTRC20Txid } from "../lib/tronVerify";

const router = Router();

const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
const MIN_AMOUNT = 10;
const DEPOSIT_ADDRESS = "TDyFCozZakn6mzLwqHidQQmUv53HT77XVB";

function formatTx(tx: typeof transactionsTable.$inferSelect) {
  return {
    id:           tx.id,
    userId:       tx.userId ?? null,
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

// POST /api/transactions/verify-txid — check a TRON TXID against the blockchain
router.post("/transactions/verify-txid", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const { txid, amount: rawAmount } = req.body as Record<string, unknown>;
  if (!txid || typeof txid !== "string") {
    res.status(400).json({ error: "txid is required." }); return;
  }
  const amount = parseFloat(String(rawAmount ?? "0"));
  if (isNaN(amount) || amount <= 0) {
    res.status(400).json({ error: "Valid amount is required." }); return;
  }

  try {
    const result = await verifyTRC20Txid(txid.trim(), DEPOSIT_ADDRESS, amount);
    req.log.info({ txid, amount, verified: result.verified, userId: req.user.id }, "TXID verification request");
    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Error verifying TXID");
    res.status(500).json({ error: "Verification failed — please try again." });
  }
});

// POST /api/transactions/deposit
router.post("/transactions/deposit", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const {
    method,
    amount: rawAmount,
    address,
    cardLast4,
    note,
    txid: rawTxid,
    screenshotUrl: rawScreenshot,
  } = req.body as Record<string, unknown>;

  const amount = parseFloat(String(rawAmount ?? ""));
  const txid   = typeof rawTxid === "string" && rawTxid.trim() ? rawTxid.trim() : null;

  if (!method || typeof method !== "string") {
    res.status(400).json({ error: "Payment method is required." }); return;
  }
  if (isNaN(amount) || amount < MIN_AMOUNT) {
    res.status(400).json({ error: `Minimum deposit is $${MIN_AMOUNT}.` }); return;
  }
  // For TRC20 deposits, TXID is required
  if (method === "crypto_trc20" && !txid) {
    res.status(400).json({ error: "Transaction ID (TXID/Hash) is required for USDT TRC20 deposits." }); return;
  }
  // For Whish Money, reference number is required
  if (method === "whish_money" && !txid) {
    res.status(400).json({ error: "Whish Transfer Reference Number is required." }); return;
  }

  const screenshotUrl: string | null = (() => {
    if (!rawScreenshot || typeof rawScreenshot !== "string") return null;
    if (!rawScreenshot.startsWith("data:")) return null;
    if (Buffer.byteLength(rawScreenshot, "utf8") > MAX_SCREENSHOT_BYTES) return null;
    return rawScreenshot;
  })();

  // ── Auto-verify TXID against blockchain for TRC20 ───────────────────────
  let txidVerified: "pending" | "verified" | "failed" | "skipped" = "skipped";
  let autoStatus:   "pending" | "completed" = "pending";
  let verifyNote    = typeof note === "string" ? note : (method === "whish_money" ? "Whish Money deposit — pending admin approval" : "Manual USDT TRC20 deposit");

  // Whish Money: manual approval always, skip on-chain check
  if (method === "whish_money") {
    txidVerified = "skipped";
    autoStatus   = "pending";
    verifyNote   = `Whish Money deposit — Reference: ${txid ?? "N/A"} — pending admin approval`;
  }

  if (method === "crypto_trc20" && txid) {
    try {
      const vr = await verifyTRC20Txid(txid, DEPOSIT_ADDRESS, amount);
      if (vr.verified) {
        txidVerified = "verified";
        autoStatus   = "completed";
        verifyNote   = `Auto-verified: ${vr.message}`;
      } else {
        txidVerified = "failed";
        verifyNote   = `Verification failed: ${vr.message}`;
      }
      req.log.info({ txid, amount, verified: vr.verified, userId: req.user.id }, "Deposit TXID verification");
    } catch (err) {
      req.log.warn({ err, txid }, "TXID verification error during deposit — saving as pending");
      txidVerified = "pending";
    }
  }

  try {
    const [tx] = await db.insert(transactionsTable).values({
      userId:       req.user.id,
      type:         "deposit",
      method:       method as "crypto_trc20" | "card_visa" | "card_mastercard" | "whish_money",
      amount:       amount.toString(),
      fee:          TX_FEE.toFixed(2),
      currency:     method === "crypto_trc20" ? "USDT" : "USD",
      status:       autoStatus,
      address:      typeof address === "string" ? address : DEPOSIT_ADDRESS,
      cardLast4:    typeof cardLast4 === "string" ? cardLast4 : null,
      note:         verifyNote,
      txid,
      txidVerified,
      screenshotUrl,
    }).returning();

    req.log.info({ txId: tx.id, method, amount, fee: TX_FEE, txidVerified, autoStatus, userId: req.user.id }, "Deposit created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating deposit");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/transactions/withdraw
router.post("/transactions/withdraw", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const {
    method, amount: rawAmount, address, cardLast4, note,
    recipientPhone: rawPhone, recipientName: rawName,
  } = req.body as Record<string, unknown>;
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
  if (method === "whish_money") {
    if (!rawPhone || typeof rawPhone !== "string" || !rawPhone.trim()) {
      res.status(400).json({ error: "Recipient phone number is required." }); return;
    }
    if (!rawName || typeof rawName !== "string" || !rawName.trim()) {
      res.status(400).json({ error: "Recipient full name is required." }); return;
    }
  }

  const totalDeduction = amount + TX_FEE;

  try {
    const wallet = await computeWallet(req.user.id);

    // When open trades exist, use free margin (equity − used margin) as the cap.
    // This prevents over-withdrawal that would trigger a stop-out.
    const availableFunds = wallet.hasOpenTrades
      ? Math.min(wallet.balance, wallet.freeMargin)
      : wallet.balance;

    if (availableFunds < totalDeduction) {
      const errMsg = wallet.hasOpenTrades
        ? `Insufficient free margin. You need $${totalDeduction.toFixed(2)} (amount + $${TX_FEE.toFixed(2)} fee), but your free margin is $${wallet.freeMargin.toFixed(2)}. Close some open positions to free up margin first.`
        : `Insufficient balance. You need $${totalDeduction.toFixed(2)} (amount + $${TX_FEE.toFixed(2)} fee) but your available balance is $${wallet.balance.toFixed(2)}.`;
      res.status(400).json({ error: errMsg });
      return;
    }

    const recipientPhone = typeof rawPhone === "string" ? rawPhone.trim() : null;
    const recipientName  = typeof rawName  === "string" ? rawName.trim()  : null;

    const txAddress = method === "whish_money"
      ? recipientPhone
      : (typeof address === "string" ? address.trim() : null);

    const txNote = method === "whish_money"
      ? `Whish Money withdrawal — Recipient: ${recipientName}, Phone: ${recipientPhone}`
      : (typeof note === "string" ? note : `USDT TRC20 withdrawal — funds locked pending admin processing`);

    const [tx] = await db.insert(transactionsTable).values({
      userId:    req.user.id,
      type:      "withdrawal",
      method:    method as "crypto_trc20" | "card_visa" | "card_mastercard" | "whish_money",
      amount:    amount.toString(),
      fee:       TX_FEE.toFixed(2),
      currency:  "USD",
      status:    "pending",
      address:   txAddress,
      cardLast4: typeof cardLast4 === "string" ? cardLast4 : null,
      note:      txNote,
      txidVerified: "skipped",
    }).returning();

    req.log.info({ txId: tx.id, method, amount, fee: TX_FEE, totalDeduction, userId: req.user.id }, "Withdrawal created");
    res.status(201).json(formatTx(tx));
  } catch (err) {
    req.log.error({ err }, "Error creating withdrawal");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
