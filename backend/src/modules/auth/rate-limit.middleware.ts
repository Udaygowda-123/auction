import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { getRedis } from "../../config/redis";

const WINDOW_SECONDS = 15 * 60;
const LOGIN_LIMIT = 10;
const REGISTER_LIMIT = 5;

const incrementWindowScript = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end
return { count, redis.call("TTL", KEYS[1]) }
`;

/** Shared fixed-window auth throttling so attempts are counted across backend replicas. */
function authRateLimit(action: "login" | "register", limit: number) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const ip = request.header("x-real-ip") ?? request.socket.remoteAddress ?? "unknown";
    const email = typeof request.body?.email === "string" ? request.body.email.trim().toLowerCase() : "invalid-email";
    const identity = action === "login" ? `${ip}:${email}` : ip;
    const digest = createHash("sha256").update(identity).digest("hex");

    try {
      const result = await getRedis().eval(incrementWindowScript, 1, `auth:${action}:${digest}`, WINDOW_SECONDS) as [number, number];
      const [count, ttl] = result;
      response.setHeader("RateLimit-Limit", String(limit));
      response.setHeader("RateLimit-Remaining", String(Math.max(0, limit - count)));
      if (count > limit) {
        response.setHeader("Retry-After", String(Math.max(1, ttl)));
        response.status(429).json({ error: "Too many attempts. Please wait and try again." });
        return;
      }
      next();
    } catch {
      // Auth requests should not silently lose abuse protection during a Redis outage.
      response.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again shortly." });
    }
  };
}

export const limitLoginAttempts = authRateLimit("login", LOGIN_LIMIT);
export const limitRegistrationAttempts = authRateLimit("register", REGISTER_LIMIT);
