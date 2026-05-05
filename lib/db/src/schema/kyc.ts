import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const kycTable = pgTable("kyc", {
  id:           serial("id").primaryKey(),
  userId:       text("user_id").notNull().unique(),
  status:       text("status").notNull().default("unverified"), // unverified|pending|approved|rejected
  docType:      text("doc_type"),    // passport|national_id|drivers_license
  frontUrl:     text("front_url"),   // base64 data URL
  backUrl:      text("back_url"),    // base64 data URL (not required for passport)
  selfieUrl:    text("selfie_url"),  // base64 data URL
  adminNote:    text("admin_note"),
  submittedAt:  timestamp("submitted_at"),
  reviewedAt:   timestamp("reviewed_at"),
  createdAt:    timestamp("created_at").notNull().defaultNow(),
  updatedAt:    timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

export type Kyc = typeof kycTable.$inferSelect;
