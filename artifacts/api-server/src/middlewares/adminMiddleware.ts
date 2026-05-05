import { type Request, type Response, type NextFunction } from "express";

// Admins can be identified by user ID (legacy Replit Auth) or by email
// (custom email/password auth). Set either ADMIN_USER_ID or ADMIN_EMAIL (or both).
const ADMIN_USER_ID = process.env.ADMIN_USER_ID;
const ADMIN_EMAIL   = process.env.ADMIN_EMAIL;

export function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  if (!ADMIN_USER_ID && !ADMIN_EMAIL) {
    res.status(403).json({
      error: "Admin access not configured. Set ADMIN_USER_ID or ADMIN_EMAIL env var.",
    });
    return;
  }

  const isAdminById    = ADMIN_USER_ID && req.user.id    === ADMIN_USER_ID;
  const isAdminByEmail = ADMIN_EMAIL   && req.user.email === ADMIN_EMAIL;

  if (!isAdminById && !isAdminByEmail) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  next();
}
