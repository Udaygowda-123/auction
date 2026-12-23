import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";

export type UserRole = "seller" | "bidder" | "admin";
export interface AuthRequest extends Request {
  auth?: { userId: string; role: UserRole };
}

export function issueToken(userId: string, role: UserRole): string {
  return jwt.sign({ role }, env.jwtSecret, { subject: userId, expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"] });
}

export function verifyToken(token: string): { userId: string; role: UserRole } | null {
  try {
    const claims = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload & { role?: UserRole };
    if (typeof claims.sub !== "string" || !claims.role || !["seller", "bidder", "admin"].includes(claims.role)) return null;
    return { userId: claims.sub, role: claims.role };
  } catch {
    return null;
  }
}

function bearer(request: Request): string | undefined {
  return request.header("authorization")?.replace(/^Bearer\s+/i, "") || undefined;
}

export function requireAuth(request: AuthRequest, response: Response, next: NextFunction): void {
  const token = bearer(request);
  if (!token) { response.status(401).json({ error: "Authentication required" }); return; }
  const auth = verifyToken(token);
  if (!auth) { response.status(401).json({ error: "Invalid or expired session, please log in again" }); return; }
  request.auth = auth;
  next();
}

/** Attach the user when a valid token is present, but allow anonymous access. */
export function optionalAuth(request: AuthRequest, _response: Response, next: NextFunction): void {
  const token = bearer(request);
  const auth = token ? verifyToken(token) : null;
  if (auth) request.auth = auth;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (request: AuthRequest, response: Response, next: NextFunction): void => {
    if (!request.auth || !roles.includes(request.auth.role)) { response.status(403).json({ error: "You do not have permission for this action" }); return; }
    next();
  };
}

export function clientIp(request: Request): string {
  const forwarded = request.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.header("x-real-ip") || request.socket.remoteAddress || "unknown";
}
