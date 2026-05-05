/**
 * Shared balance computation used by the wallet route AND the withdrawal route.
 * Keeps the formula consistent in one place.
 *
 * Rules:
 *   - Deposits:    credit (amount − fee) when status = "completed"
 *   - Withdrawals: debit  (amount + fee) when status = "pending" OR "completed"
 *                  (pending locks funds immediately; cancelled/failed are ignored)
 */
import { db, tradesTable, transactionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export const INITIAL_BALANCE = 10_000.00;
export const TX_FEE = 1.00; // fixed $1 processing fee per transaction

/**
 * Contract size — must stay in sync with prices.ts contractSizeFor().
 * XAUUSD/XAGUSD: 10 oz/lot → 0.10 lot = $1 P&L per $1 move
 */
export function contractSize(symbol: string): number {
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 10;
  if (symbol === "US30")                          return 1;
  return 100_000; // forex
}

export interface BalanceComponents {
  balance: number;
  realizedPnl: number;
  totalCommissions: number;
  depositCredit: number;
  withdrawalDebit: number;
}

export async function computeBalance(): Promise<BalanceComponents> {
  const [openTrades, closedTrades, txRows] = await Promise.all([
    db.select().from(tradesTable).where(eq(tradesTable.status, "open")),
    db.select().from(tradesTable).where(eq(tradesTable.status, "closed")),
    db.select().from(transactionsTable),
  ]);

  let totalCommissions = 0;
  for (const t of openTrades) {
    totalCommissions += parseFloat((t.commission as string) ?? "0");
  }

  let realizedPnl = 0;
  for (const t of closedTrades) {
    totalCommissions += parseFloat((t.commission as string) ?? "0");
    if (t.closePrice && t.openPrice) {
      const lots = parseFloat(t.lots as string);
      const cs = contractSize(t.symbol);
      const priceDiff =
        t.type === "buy"
          ? parseFloat(t.closePrice as string) - parseFloat(t.openPrice as string)
          : parseFloat(t.openPrice as string) - parseFloat(t.closePrice as string);
      realizedPnl += priceDiff * lots * cs;
    }
  }

  let depositCredit = 0;
  let withdrawalDebit = 0;
  for (const tx of txRows) {
    const amt = parseFloat(tx.amount as string);
    const fee = parseFloat((tx.fee as string) ?? "1.00");
    if (tx.type === "deposit" && tx.status === "completed") {
      depositCredit += amt - fee; // net after fee
    } else if (
      tx.type === "withdrawal" &&
      (tx.status === "pending" || tx.status === "completed")
    ) {
      withdrawalDebit += amt + fee; // gross deduction (amount + fee locked immediately)
    }
  }

  const balance = +(
    INITIAL_BALANCE +
    realizedPnl -
    totalCommissions +
    depositCredit -
    withdrawalDebit
  ).toFixed(2);

  return { balance, realizedPnl, totalCommissions, depositCredit, withdrawalDebit };
}
