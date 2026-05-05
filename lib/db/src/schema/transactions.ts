import { pgTable, serial, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const transactionsTable = pgTable("transactions", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),                  // null = legacy row (pre-multi-user)
  type: text("type").notNull(),             // "deposit" | "withdrawal"
  method: text("method").notNull(),         // "crypto_trc20" | "card_visa" | "card_mastercard" | "admin_adjustment"
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("USD"),
  status: text("status").notNull().default("pending"), // "pending" | "completed" | "failed" | "cancelled"
  address: text("address"),
  cardLast4: text("card_last4"),
  fee: numeric("fee", { precision: 14, scale: 2 }).notNull().default("1.00"),
  note: text("note"),
  txid: text("txid"),
  txidVerified: text("txid_verified").default("pending"), // "pending" | "verified" | "failed" | "skipped"
  screenshotUrl: text("screenshot_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertTransactionSchema = createInsertSchema(transactionsTable).omit({ id: true });
export type InsertTransaction = z.infer<typeof insertTransactionSchema>;
export type Transaction = typeof transactionsTable.$inferSelect;
