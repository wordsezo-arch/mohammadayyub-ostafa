import { Router } from "express";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq, sum, and } from "drizzle-orm";

const router = Router();

const INITIAL_BALANCE = 10000.00;
const LEVERAGE = "1:500";
const ACCOUNT_NUMBER = "8472931";

router.get("/wallet", async (req, res) => {
  try {
    const openTrades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "open"));

    const BASE_XAUUSD = 3320.50;

    let floatingPnl = 0;
    let margin = 0;

    for (const trade of openTrades) {
      const lots = parseFloat(trade.lots as string);
      const openPrice = parseFloat(trade.openPrice as string);
      const contractSize = trade.symbol === "XAUUSD" ? 100 : 100000;
      const currentPrice = BASE_XAUUSD + (Math.random() - 0.5) * 2;
      const priceDiff = trade.type === "buy"
        ? currentPrice - openPrice
        : openPrice - currentPrice;
      floatingPnl += priceDiff * lots * contractSize;
      margin += (lots * contractSize * openPrice) / 500;
    }

    const closedResult = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "closed"));

    let realizedPnl = 0;
    for (const t of closedResult) {
      realizedPnl += parseFloat(t.swap as string ?? "0") + parseFloat(t.commission as string ?? "0");
      if (t.closePrice && t.openPrice) {
        const lots = parseFloat(t.lots as string);
        const contractSize = t.symbol === "XAUUSD" ? 100 : 100000;
        const priceDiff = t.type === "buy"
          ? parseFloat(t.closePrice as string) - parseFloat(t.openPrice as string)
          : parseFloat(t.openPrice as string) - parseFloat(t.closePrice as string);
        realizedPnl += priceDiff * lots * contractSize;
      }
    }

    const balance = +(INITIAL_BALANCE + realizedPnl).toFixed(2);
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
