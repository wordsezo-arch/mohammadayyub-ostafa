import { Router } from "express";
import { db, tradesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { computeBalance } from "../lib/balance";
import { contractSizeFor, liveBid } from "../lib/prices";

const router = Router();

const LEVERAGE = "1:500";
const ACCOUNT_NUMBER = "8472931";

router.get("/wallet", async (req, res) => {
  try {
    const openTrades = await db
      .select()
      .from(tradesTable)
      .where(eq(tradesTable.status, "open"));

    // Floating P&L from open positions — uses the SAME live price and contract
    // size as the WebSocket broadcast and the positions table on the frontend.
    let floatingPnl = 0;
    let margin = 0;
    for (const t of openTrades) {
      const lots       = parseFloat(t.lots as string);
      const openPrice  = parseFloat(t.openPrice as string);
      const cs         = contractSizeFor(t.symbol);           // shared formula
      const curPrice   = liveBid[t.symbol] ?? openPrice;      // live mid-price
      const priceDiff  = t.type === "buy"
        ? curPrice - openPrice
        : openPrice - curPrice;
      floatingPnl += priceDiff * lots * cs;
      margin      += (lots * cs * openPrice) / 500;
    }

    const { balance } = await computeBalance();

    const equity      = +(balance + floatingPnl).toFixed(2);
    const freeMargin  = +(equity - margin).toFixed(2);
    const marginLevel = margin > 0 ? +((equity / margin) * 100).toFixed(2) : 0;

    res.json({
      balance,
      equity,
      margin:       +margin.toFixed(2),
      freeMargin,
      marginLevel,
      floatingPnl:  +floatingPnl.toFixed(2),
      currency:     "USD",
      accountNumber: ACCOUNT_NUMBER,
      leverage:     LEVERAGE,
    });
  } catch (err) {
    req.log.error({ err }, "Error fetching wallet");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
