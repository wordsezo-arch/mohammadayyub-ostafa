import { pgTable, serial, text, numeric, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const tradesTable = pgTable("trades", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),                  // null = legacy row (pre-multi-user)
  symbol: text("symbol").notNull(),
  type: text("type").notNull(),             // "buy" | "sell"
  lots: numeric("lots", { precision: 10, scale: 2 }).notNull(),
  openPrice: numeric("open_price", { precision: 18, scale: 5 }).notNull(),
  closePrice: numeric("close_price", { precision: 18, scale: 5 }),
  stopLoss: numeric("stop_loss", { precision: 18, scale: 5 }),
  takeProfit: numeric("take_profit", { precision: 18, scale: 5 }),
  swap: numeric("swap", { precision: 10, scale: 2 }).notNull().default("0"),
  commission: numeric("commission", { precision: 10, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("open"),   // "open" | "closed"
  openedAt: timestamp("opened_at").notNull().defaultNow(),
  closedAt: timestamp("closed_at"),
});

export const insertTradeSchema = createInsertSchema(tradesTable).omit({ id: true });
export type InsertTrade = z.infer<typeof insertTradeSchema>;
export type Trade = typeof tradesTable.$inferSelect;
