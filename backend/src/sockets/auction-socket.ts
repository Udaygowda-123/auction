import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { Server } from "socket.io";
import { env } from "../config/env";
import { createRedisConnection } from "../config/redis";

/**
 * Socket.IO with the Redis adapter: a room event emitted on either backend instance reaches
 * clients connected to both. Clients only listen; all bids go through the HTTP API.
 */
export async function createAuctionSocket(server: HttpServer) {
  const pubClient = createRedisConnection();
  const subClient = pubClient.duplicate();
  const io = new Server(server, { cors: { origin: env.frontendUrl.split(",") }, transports: ["websocket", "polling"] });
  io.adapter(createAdapter(pubClient, subClient));

  io.on("connection", (socket) => {
    socket.on("auction:join", (auctionId: unknown) => {
      if (typeof auctionId === "string" && /^[a-f\d]{24}$/i.test(auctionId)) void socket.join(`auction:${auctionId}`);
    });
    socket.on("auction:leave", (auctionId: unknown) => {
      if (typeof auctionId === "string") void socket.leave(`auction:${auctionId}`);
    });
    socket.on("marketplace:join", () => { void socket.join("marketplace"); });
    // NTP-style time sync over the socket (the HTTP /api/time endpoint does the same).
    socket.on("time:ping", (_payload: unknown, ack?: (reply: { serverTime: string; instance: string }) => void) => {
      if (typeof ack === "function") ack({ serverTime: new Date().toISOString(), instance: env.instanceId });
    });
  });

  return {
    io,
    close: async () => {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await Promise.all([pubClient.quit().catch(() => undefined), subClient.quit().catch(() => undefined)]);
    },
  };
}
