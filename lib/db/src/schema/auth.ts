import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

// (IMPORTANT) This table is mandatory for session management, don't drop it.
export const sessionsTable = pgTable(
  "sessions",
  {
    sid:    varchar("sid").primaryKey(),
    sess:   jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// Users table — supports custom email/password auth.
// passwordHash is the scrypt hash of the user's password.
// resetPasswordToken / resetTokenExpiry are used for the one-time forgot-password flow.
export const usersTable = pgTable(
  "users",
  {
    id:                 varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    email:              varchar("email"),
    passwordHash:       varchar("password_hash"),
    resetPasswordToken: varchar("reset_password_token"),
    resetTokenExpiry:   timestamp("reset_token_expiry", { withTimezone: true }),
    firstName:          varchar("first_name"),
    lastName:           varchar("last_name"),
    profileImageUrl:    varchar("profile_image_url"),
    createdAt:          timestamp("created_at",  { withTimezone: true }).notNull().defaultNow(),
    updatedAt:          timestamp("updated_at",  { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
  ],
);

export type UpsertUser = typeof usersTable.$inferInsert;
export type User       = typeof usersTable.$inferSelect;
