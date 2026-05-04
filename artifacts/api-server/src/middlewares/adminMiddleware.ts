import { type Request, type Response, type NextFunction } from "express";

const ADMIN_USER_ID = process.env.ADMIN_USER_ID;

export function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  if (!ADMIN_USER_ID) {
    res.status(403).json({ error: "Admin access not configured. Set the ADMIN_USER_ID environment variable." });
    return;
  }
  if (req.user.id !== ADMIN_USER_ID) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
}
