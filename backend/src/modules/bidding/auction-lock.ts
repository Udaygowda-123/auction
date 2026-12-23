import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import { getRedis } from "../../config/redis";

const RELEASE_SCRIPT = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

export class LockTimeoutError extends Error {
  constructor() { super("Auction is busy; please retry"); }
}

/**
 * Per-auction mutex shared by every backend instance (Redis SET NX PX + token-checked release).
 * It serialises work on ONE auction so bids are evaluated against a consistent state, while
 * different auctions proceed in parallel. It is an efficiency measure, not the safety net:
 * MongoDB writes are still fenced by the auction `version`, so an expired lock can never
 * cause a double-applied or out-of-order bid.
 */
export async function withAuctionLock<T>(auctionId: string, task: () => Promise<T>, options: { ttlMs?: number; waitMs?: number; redis?: Redis } = {}): Promise<T> {
  const redis = options.redis ?? getRedis();
  const key = `lock:auction:${auctionId}`;
  const token = randomUUID();
  const ttlMs = options.ttlMs ?? 5_000;
  const deadline = Date.now() + (options.waitMs ?? 15_000);
  let delay = 2;
  while (true) {
    const acquired = await redis.set(key, token, "PX", ttlMs, "NX");
    if (acquired === "OK") break;
    if (Date.now() > deadline) throw new LockTimeoutError();
    await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * delay));
    delay = Math.min(delay * 2, 25);
  }
  try {
    return await task();
  } finally {
    await redis.eval(RELEASE_SCRIPT, 1, key, token).catch((error) => console.error("Lock release failed", error));
  }
}
