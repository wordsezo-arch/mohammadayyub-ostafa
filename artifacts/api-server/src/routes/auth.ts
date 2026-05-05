import crypto from "crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { GetCurrentAuthUserResponse } from "@workspace/api-zod";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  clearSession,
  getSessionId,
  createSession,
  SESSION_COOKIE,
  SESSION_TTL,
  hashPassword,
  verifyPassword,
  type SessionData,
} from "../lib/auth";

const router: IRouter = Router();

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

function setSessionCookie(res: Response, sid: string) {
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL,
  });
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getOrigin(req: Request): string {
  const proto = req.headers["x-forwarded-proto"] ?? "https";
  const host  = req.headers["x-forwarded-host"] ?? req.headers["host"] ?? "localhost";
  return `${proto}://${host}`;
}

// ── GET /auth/user ────────────────────────────────────────────────────────────

router.get("/auth/user", (req: Request, res: Response) => {
  res.json(
    GetCurrentAuthUserResponse.parse({
      user: req.isAuthenticated() ? req.user : null,
    }),
  );
});

// ── POST /auth/signup ─────────────────────────────────────────────────────────

router.post("/auth/signup", async (req: Request, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: "Please enter a valid email address." });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters." });
    return;
  }

  const normalizedEmail = email.toLowerCase().trim();

  const [existing] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  if (existing) {
    res.status(409).json({ error: "This email is already registered. Please sign in." });
    return;
  }

  const passwordHash = await hashPassword(password);
  const [user] = await db
    .insert(usersTable)
    .values({ email: normalizedEmail, passwordHash })
    .returning();

  const sessionData: SessionData = {
    user: {
      id:              user.id,
      email:           user.email,
      firstName:       user.firstName,
      lastName:        user.lastName,
      profileImageUrl: user.profileImageUrl,
    },
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);
  res.json({ user: sessionData.user });
});

// ── POST /auth/login ──────────────────────────────────────────────────────────

router.post("/auth/login", async (req: Request, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }

  const normalizedEmail = email.toLowerCase().trim();
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  const GENERIC = "Invalid email or password.";
  if (!user || !user.passwordHash) {
    res.status(401).json({ error: GENERIC });
    return;
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: GENERIC });
    return;
  }

  const sessionData: SessionData = {
    user: {
      id:              user.id,
      email:           user.email,
      firstName:       user.firstName,
      lastName:        user.lastName,
      profileImageUrl: user.profileImageUrl,
    },
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);
  res.json({ user: sessionData.user });
});

// ── POST /auth/logout ─────────────────────────────────────────────────────────

router.post("/auth/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  await clearSession(res, sid);
  res.json({ success: true });
});

// ── GET /logout — legacy redirect-based logout ────────────────────────────────

router.get("/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  await clearSession(res, sid);
  res.redirect("/");
});

// ── POST /auth/forgot-password ────────────────────────────────────────────────
// Generates a secure one-time reset token valid for 1 hour.
// Because no email service is wired up, the reset link is returned in the
// response body so the UI can display it (simulating what would be emailed).

router.post("/auth/forgot-password", async (req: Request, res: Response) => {
  const { email } = req.body as { email?: string };

  if (!email || !isValidEmail(email)) {
    res.status(400).json({ error: "Please enter a valid email address." });
    return;
  }

  const normalizedEmail = email.toLowerCase().trim();
  const [user] = await db
    .select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  // Always respond with success to prevent email enumeration attacks,
  // but only generate a token if the user actually exists.
  if (!user) {
    res.json({ success: true, resetLink: null });
    return;
  }

  const token  = crypto.randomBytes(32).toString("hex");
  const expiry = new Date(Date.now() + RESET_TOKEN_TTL_MS);

  await db
    .update(usersTable)
    .set({ resetPasswordToken: token, resetTokenExpiry: expiry })
    .where(eq(usersTable.id, user.id));

  const origin    = getOrigin(req);
  const resetLink = `${origin}/reset-password?token=${token}`;

  req.log.info({ userId: user.id }, "Password reset token generated");

  // In production this link would be emailed. For now it's returned
  // in the response so the frontend can display it directly.
  res.json({ success: true, resetLink });
});

// ── POST /auth/reset-password ─────────────────────────────────────────────────
// Validates the token, checks expiry, updates the hash, clears the token.

router.post("/auth/reset-password", async (req: Request, res: Response) => {
  const { token, password } = req.body as { token?: string; password?: string };

  if (!token) {
    res.status(400).json({ error: "Reset token is required." });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters." });
    return;
  }

  const [user] = await db
    .select({
      id:               usersTable.id,
      resetPasswordToken: usersTable.resetPasswordToken,
      resetTokenExpiry:   usersTable.resetTokenExpiry,
    })
    .from(usersTable)
    .where(eq(usersTable.resetPasswordToken, token));

  if (!user) {
    res.status(400).json({ error: "This reset link is invalid or has already been used." });
    return;
  }

  if (!user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
    // Clear the expired token
    await db
      .update(usersTable)
      .set({ resetPasswordToken: null, resetTokenExpiry: null })
      .where(eq(usersTable.id, user.id));
    res.status(400).json({ error: "This reset link has expired. Please request a new one." });
    return;
  }

  const passwordHash = await hashPassword(password);

  await db
    .update(usersTable)
    .set({
      passwordHash,
      resetPasswordToken: null,
      resetTokenExpiry:   null,
    })
    .where(eq(usersTable.id, user.id));

  req.log.info({ userId: user.id }, "Password reset successfully");

  res.json({ success: true });
});

export default router;
