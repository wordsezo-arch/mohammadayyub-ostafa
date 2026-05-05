import { Router } from "express";
import { db, tradesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { computeBalance, LEVERAGE, STOP_OUT_LEVEL } from "../lib/balance";
import { contractSizeFor, liveBid } from "../lib/prices";

const router = Router();

const ACCOUNT_NUMBER = "8472931";

router.get("/wallet", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  try {
    const openTrades = await db
      .select()
      .from(tradesTable)
      .where(and(eq(tradesTable.status, "open"), eq(tradesTable.userId, req.user.id)));

    let floatingPnl = 0;
    let margin      = 0;
    for (const t of openTrades) {
      const lots      = parseFloat(t.lots as string);
      const openPrice = parseFloat(t.openPrice as string);
      const cs        = contractSizeFor(t.symbol);
      const curPrice  = liveBid[t.symbol] ?? openPrice;
      const priceDiff = t.type === "buy" ? curPrice - openPrice : openPrice - curPrice;
      floatingPnl    += priceDiff * lots * cs;
      // Margin = (Lots × ContractSize × OpenPrice) / Leverage
      margin         += (lots * cs * openPrice) / LEVERAGE;
    }

    const { balance } = await computeBalance(req.user.id);

    const equity      = +(balance + floatingPnl).toFixed(2);
    const freeMargin  = +(equity - margin).toFixed(2);
    const marginLevel = margin > 0 ? +((equity / margin) * 100).toFixed(2) : 0;

    res.json({
      balance,
      equity,
      margin:        +margin.toFixed(2),
      freeMargin,
      marginLevel,
      floatingPnl:   +floatingPnl.toFixed(2),
      currency:      "USD",
      accountNumber: ACCOUNT_NUMBER,
      leverage:      `1:${LEVERAGE}`,
      stopOutLevel:  STOP_OUT_LEVEL,
    });
  } catch (err) {
    req.log.error({ err }, "Error fetching wallet");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
