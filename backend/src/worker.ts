import { Worker } from "bullmq";
import mongoose from "mongoose";
import { connectDatabase } from "./config/database";
import { createRedisConnection } from "./config/redis";
import { enqueue, QUEUE_NAME } from "./jobs/queue";
import { Auction } from "./modules/auctions/auction.model";
import { scanAuctionForFraud } from "./modules/fraud/fraud.service";
import { sendMail } from "./modules/notifications/mailer";
import { expireOffer, handleAuctionClosed, offerToNextBidder, settleAuction } from "./modules/payments/settlement.service";

/**
 * Post-auction automation worker (BullMQ on Redis): winner notification, charging, next-bidder
 * fallback, offer expiry, invoices, payout summaries and relist suggestions. Jobs are retried with
 * backoff, and each handler is idempotent.
 */
async function main() {
  await connectDatabase();
  const worker = new Worker(QUEUE_NAME, async (job) => {
    switch (job.name) {
      case "auction-closed": return handleAuctionClosed(job.data.auctionId);
      case "settle-auction": return settleAuction(job.data);
      case "offer-next": return offerToNextBidder(job.data.auctionId);
      case "expire-offer": return expireOffer(job.data.offerId);
      case "send-email": return sendMail(job.data);
      case "fraud-scan": return scanAuctionForFraud(job.data.auctionId);
      default: throw new Error(`Unknown job ${job.name}`);
    }
  }, { connection: createRedisConnection(), concurrency: 5 });
  worker.on("failed", (job, error) => console.error(`Job ${job?.name} (${job?.id}) failed: ${error.message}`));
  worker.on("completed", (job) => console.log(`Job ${job.name} done (${job.id})`));

  // Recovery sweep: if an API instance crashed between closing an auction and enqueueing its job,
  // pick it up here. The deterministic jobId makes this safe to repeat.
  const sweep = setInterval(async () => {
    try {
      const stale = await Auction.find({ status: "ended", isSimulation: false, settlementStatus: "pending", closedAt: { $lte: new Date(Date.now() - 15_000) } }).select("_id").limit(20).lean();
      for (const auction of stale) await enqueue("auction-closed", { auctionId: auction._id.toString() }, { jobId: `auction-closed-${auction._id}` });
    } catch (error) { console.error("Recovery sweep failed", error); }
  }, 15_000);

  console.log("Automation worker started");
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => { clearInterval(sweep); void worker.close().then(() => mongoose.disconnect()).finally(() => process.exit(0)); });
  }
}

main().catch((error: unknown) => { console.error("Worker startup failed", error); process.exit(1); });
