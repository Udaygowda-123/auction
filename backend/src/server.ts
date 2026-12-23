import { createServer } from "node:http";
import mongoose from "mongoose";
import { assertServerConfig, env } from "./config/env";
import { connectDatabase } from "./config/database";
import { closeRedis } from "./config/redis";
import { startOutboxPublisher } from "./jobs/outbox-publisher";
import { closeQueue } from "./jobs/queue";
import { setAuctioneerIo } from "./modules/ai/auctioneer.service";
import { startAuctionLifecycle } from "./modules/auctions/auction-lifecycle";
import { app } from "./app";
import { createAuctionSocket } from "./sockets/auction-socket";

async function main() {
  assertServerConfig();
  await connectDatabase();
  const server = createServer(app);
  const socket = await createAuctionSocket(server);
  setAuctioneerIo(socket.io);
  const stopPublisher = startOutboxPublisher(socket.io);
  const stopLifecycle = startAuctionLifecycle();
  server.listen(env.port, "0.0.0.0", () => console.log(`Auction API (${env.instanceId}) listening on ${env.port}`));

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      stopPublisher();
      stopLifecycle();
      server.close();
      void socket.close().then(closeQueue).then(closeRedis).then(() => mongoose.disconnect()).finally(() => process.exit(0));
    });
  }
}

main().catch((error: unknown) => {
  console.error("Backend startup failed", error);
  process.exit(1);
});
