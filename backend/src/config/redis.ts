import Redis from "ioredis";
import { env } from "./env";

let shared: Redis | undefined;

/** Shared Redis connection for locks, rate limits and cooldowns (not used for pub/sub). */
export function getRedis(): Redis {
  if (!shared) shared = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
  return shared;
}

export function createRedisConnection(): Redis {
  return new Redis(env.redisUrl, { maxRetriesPerRequest: null });
}

export async function closeRedis() {
  if (shared) { await shared.quit().catch(() => undefined); shared = undefined; }
}
