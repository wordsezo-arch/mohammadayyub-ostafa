/**
 * Persistent admin settings — commission, spread, and price offsets.
 * On server start call loadSettings() to seed in-memory stores from DB.
 * Call saveSetting(key, value) after every admin mutation to persist it.
 */

import { db, adminSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { setCommission, setOffset, setSpread, SYMBOLS_CONFIG } from "./prices";
import { reapplyOffset } from "./priceFeed";
import { logger } from "./logger";

export async function saveSetting(key: string, value: number): Promise<void> {
  await db
    .insert(adminSettingsTable)
    .values({ key, value: String(value) })
    .onConflictDoUpdate({ target: adminSettingsTable.key, set: { value: String(value) } });
}

export async function loadSettings(): Promise<void> {
  try {
    const rows = await db.select().from(adminSettingsTable);
    for (const row of rows) {
      const num = parseFloat(row.value);
      if (isNaN(num)) continue;

      if (row.key === "commission") {
        setCommission(num);
        logger.info({ commission: num }, "Settings: loaded commission");
        continue;
      }
      if (row.key.startsWith("spread:")) {
        const symbol = row.key.slice(7);
        if (SYMBOLS_CONFIG.some(s => s.symbol === symbol)) {
          setSpread(symbol, num);
          logger.info({ symbol, spread: num }, "Settings: loaded spread");
        }
        continue;
      }
      if (row.key.startsWith("offset:")) {
        const symbol = row.key.slice(7);
        if (SYMBOLS_CONFIG.some(s => s.symbol === symbol)) {
          setOffset(symbol, num);
          reapplyOffset(symbol);
          logger.info({ symbol, offset: num }, "Settings: loaded price offset");
        }
        continue;
      }
    }
    logger.info({ count: rows.length }, "Settings: all platform settings loaded from DB");
  } catch (err) {
    logger.error({ err }, "Settings: failed to load from DB — using defaults");
  }
}
