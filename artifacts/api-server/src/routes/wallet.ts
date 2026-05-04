import { Router } from "express";
import { db } from "@workspace/db";
import { tradesTable, transactionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

const INITIAL_BALANCE = 10000.00;
const LEVERAGE = "1:500";
const ACCOUNT_NUMBER = "8472931";

function contractSize(symbol: string): number {
  if (symbol === "BTCUSD") return 1;
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 100;
  return 100000; // forex
}

router.get("/wallet", async (req, res) => {
  try {
    const openTrades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "open"));

    const closedTrades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "closed"));

    // Commission is charged upfront on every trade (open or closed)
    let totalCommissions = 0;
    let floatingPnl = 0;
    let margin = 0;

    for (const t of openTrades) {
      const lots = parseFloat(t.lots as string);
      const openPrice = parseFloat(t.openPrice as string);
      const cs = contractSize(t.symbol);
      // Simulate current price with small random walk around open price
      const currentPrice = +(openPrice + openPrice * 0.001 * (Math.random() - 0.5)).toFixed(5);
      const priceDiff = t.type === "buy" ? currentPrice - openPrice : openPrice - currentPrice;
      floatingPnl += priceDiff * lots * cs;
      margin += (lots * cs * openPrice) / 500;
      totalCommissions += parseFloat(t.commission as string ?? "0");
    }

    let realizedPnl = 0;
    for (const t of closedTrades) {
      totalCommissions += parseFloat(t.commission as string ?? "0");
      if (t.closePrice && t.openPrice) {
        const lots = parseFloat(t.lots as string);
        const cs = contractSize(t.symbol);
        const priceDiff = t.type === "buy"
          ? parseFloat(t.closePrice as string) - parseFloat(t.openPrice as string)
          : parseFloat(t.openPrice as string) - parseFloat(t.closePrice as string);
        realizedPnl += priceDiff * lots * cs;
      }
    }

    // Include completed deposits and withdrawals in balance
    const txRows = await db.select().from(transactionsTable);
    let depositCredit = 0;
    let withdrawalDebit = 0;
    for (const tx of txRows) {
      if (tx.status === "completed") {
        const amt = parseFloat(tx.amount as string);
        if (tx.type === "deposit") depositCredit += amt;
        else if (tx.type === "withdrawal") withdrawalDebit += amt;
      }
    }

    // Balance = starting capital + realized gains/losses - all commissions paid + deposits - withdrawals
    const balance = +(INITIAL_BALANCE + realizedPnl - totalCommissions + depositCredit - withdrawalDebit).toFixed(2);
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
