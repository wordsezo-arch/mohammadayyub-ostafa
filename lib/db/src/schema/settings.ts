import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Persistent key/value store for admin-configurable platform settings.
 * Keys follow the pattern:
 *   "commission"          → global per-trade commission (USD)
 *   "spread:XAUUSD"       → per-symbol spread
 *   "offset:XAUUSD"       → per-symbol price offset
 */
export const adminSettingsTable = pgTable("admin_settings", {
  key:       text("key").primaryKey(),
  value:     text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});
