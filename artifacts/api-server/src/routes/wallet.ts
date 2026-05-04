import { Router } from "express";
import { db, tradesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { computeBalance, contractSize, INITIAL_BALANCE } from "../lib/balance";

const router = Router();

const LEVERAGE = "1:500";
const ACCOUNT_NUMBER = "8472931";

router.get("/wallet", async (req, res) => {
  try {
    const openTrades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "open"));

    // Floating P&L and margin from open positions (uses live simulated price)
    let floatingPnl = 0;
    let margin = 0;
    for (const t of openTrades) {
      const lots = parseFloat(t.lots as string);
      const openPrice = parseFloat(t.openPrice as string);
      const cs = contractSize(t.symbol);
      const currentPrice = +(openPrice + openPrice * 0.001 * (Math.random() - 0.5)).toFixed(5);
      const priceDiff = t.type === "buy" ? currentPrice - openPrice : openPrice - currentPrice;
      floatingPnl += priceDiff * lots * cs;
      margin += (lots * cs * openPrice) / 500;
    }

    // Core balance — uses shared formula (fees, pending withdrawals, etc.)
    const { balance } = await computeBalance();

    const equity = +(balance + floatingPnl).toFixed(2);
    const freeMargin = +(equity - margin).toFixed(2);
    const marginLevel = margin > 0 ? +((equity / margin) * 100).toFixed(2) : 0;

    res.json({
      balance,
      equity,
      margin: +margin.toFixed(2),
      freeMargin,
      marginLevel,
      floatingPnl: +floatingPnl.toFixed(2),
      currency: "USD",
      accountNumber: ACCOUNT_NUMBER,
      leverage: LEVERAGE,
    });
  } catch (err) {
    req.log.error({ err }, "Error fetching wallet");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
