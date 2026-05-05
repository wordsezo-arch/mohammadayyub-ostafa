/**
 * Per-user balance computation.
 *
 * Rules:
 *   - Deposits:    credit (amount − fee) when status = "completed"
 *   - Withdrawals: debit  (amount + fee) when status = "pending" OR "completed"
 *   - Admin adj.:  type="deposit"/status="completed"/fee=0  → direct credit
 *                  type="withdrawal"/status="completed"/fee=0 → direct debit
 *
 * When userId is provided, only rows with that userId are counted.
 * Legacy rows (userId = null) are excluded from per-user calculations.
 */
import { db, tradesTable, transactionsTable } from "@workspace/db";
import { eq, and, isNull } from "drizzle-orm";
import { contractSizeFor, liveBid } from "./prices";

export const INITIAL_BALANCE = 0.00;
export const TX_FEE         = 1.00;
export const LEVERAGE       = 500;   // 1:500  ← change this to adjust platform-wide leverage
export const STOP_OUT_LEVEL = 50;    // close all positions when margin level ≤ 50 %

export function contractSize(symbol: string): number {
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 100;
  if (symbol === "US30")                          return 1;
  return 100_000;
}

export interface BalanceComponents {
  balance:          number;
  realizedPnl:      number;
  totalCommissions: number;
  depositCredit:    number;
  withdrawalDebit:  number;
}

export interface WalletComponents extends BalanceComponents {
  equity:        number;
  floatingPnl:   number;
  usedMargin:    number;
  freeMargin:    number;
  marginLevel:   number;
  hasOpenTrades: boolean;
}

/**
 * Compute balance for a specific user (or all legacy null-userId rows when
 * userId is omitted — kept for any admin aggregation paths that need it).
 */
export async function computeBalance(userId?: string): Promise<BalanceComponents> {
  const userFilter = userId
    ? eq(tradesTable.userId, userId)
    : isNull(tradesTable.userId);

  const txUserFilter = userId
    ? eq(transactionsTable.userId, userId)
    : isNull(transactionsTable.userId);

  const [openTrades, closedTrades, txRows] = await Promise.all([
    db.select().from(tradesTable).where(and(eq(tradesTable.status, "open"),   userFilter)),
    db.select().from(tradesTable).where(and(eq(tradesTable.status, "closed"), userFilter)),
    db.select().from(transactionsTable).where(txUserFilter),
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
      const cs   = contractSize(t.symbol);
      const diff = t.type === "buy"
        ? parseFloat(t.closePrice as string) - parseFloat(t.openPrice as string)
        : parseFloat(t.openPrice as string)  - parseFloat(t.closePrice as string);
      realizedPnl += diff * lots * cs;
    }
  }

  let depositCredit  = 0;
  let withdrawalDebit = 0;
  for (const tx of txRows) {
    const amt = parseFloat(tx.amount as string);
    const fee = parseFloat((tx.fee as string) ?? "1.00");
    if (tx.type === "deposit" && tx.status === "completed") {
      depositCredit += amt - fee;
    } else if (tx.type === "withdrawal" && (tx.status === "pending" || tx.status === "completed")) {
      withdrawalDebit += amt + fee;
    }
  }

  const balance = +(
    INITIAL_BALANCE + realizedPnl - totalCommissions + depositCredit - withdrawalDebit
  ).toFixed(2);

  return { balance, realizedPnl, totalCommissions, depositCredit, withdrawalDebit };
}

/**
 * Full wallet snapshot for a specific authenticated user.
 * Returns balance + live floating equity / margin / freeMargin.
 * Used by the wallet route and the withdrawal route (free-margin check).
 */
export async function computeWallet(userId: string): Promise<WalletComponents> {
  const [base, openTrades] = await Promise.all([
    computeBalance(userId),
    db.select().from(tradesTable).where(
      and(eq(tradesTable.status, "open"), eq(tradesTable.userId, userId))
    ),
  ]);

  let floatingPnl = 0;
  let usedMargin  = 0;
  for (const t of openTrades) {
    const lots      = parseFloat(t.lots as string);
    const openPrice = parseFloat(t.openPrice as string);
    const cs        = contractSizeFor(t.symbol);
    const cur       = liveBid[t.symbol] ?? openPrice;
    floatingPnl    += (t.type === "buy" ? cur - openPrice : openPrice - cur) * lots * cs;
    usedMargin     += (lots * cs * openPrice) / LEVERAGE;
  }

  const equity      = +(base.balance + floatingPnl).toFixed(2);
  const freeMargin  = +(equity - usedMargin).toFixed(2);
  const marginLevel = usedMargin > 0 ? +((equity / usedMargin) * 100).toFixed(2) : 0;

  return {
    ...base,
    equity,
    floatingPnl:   +floatingPnl.toFixed(2),
    usedMargin:    +usedMargin.toFixed(2),
    freeMargin,
    marginLevel,
    hasOpenTrades: openTrades.length > 0,
  };
}
