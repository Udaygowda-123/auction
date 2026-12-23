import { Queue, type JobsOptions } from "bullmq";
import { createRedisConnection } from "../config/redis";

export const QUEUE_NAME = "auction-jobs";

export type JobName =
  | "auction-closed"      // winner notification + start settlement, or unsold relist suggestion
  | "settle-auction"      // charge the current candidate
  | "expire-offer"        // second-chance offer timed out
  | "offer-next"          // offer the item to the next-highest eligible bidder
  | "send-email"
  | "fraud-scan";

let queue: Queue | undefined;
export function getQueue(): Queue {
  if (!queue) queue = new Queue(QUEUE_NAME, { connection: createRedisConnection() });
  return queue;
}

/**
 * Enqueue with a deterministic jobId where given, so both API instances (and the recovery sweep)
 * can request the same job without it running twice.
 */
export async function enqueue(name: JobName, data: Record<string, unknown>, options: JobsOptions = {}) {
  await getQueue().add(name, data, {
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 24 * 3600, count: 5_000 },
    removeOnFail: { age: 7 * 24 * 3600 },
    ...options,
  });
}

export async function closeQueue() {
  if (queue) { await queue.close(); queue = undefined; }
}
