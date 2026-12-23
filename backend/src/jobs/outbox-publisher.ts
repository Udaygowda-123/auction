import type { Server } from "socket.io";
import { AuctionEvent } from "../modules/auctions/auction-event.model";
import { registerOutboxKick } from "../modules/auctions/auction.events";
import { announce, commentaryKindForBid } from "../modules/ai/auctioneer.service";

type Payload = Record<string, any>;

/**
 * Publishes committed outbox events to Socket.IO rooms. Both instances run this; each event is
 * claimed atomically (findOneAndUpdate with a lease) so exactly one instance emits it, and the
 * Redis adapter fans it out to clients connected to either instance. Delivery is at-least-once;
 * clients de-duplicate by `seq`/`eventId`.
 */
export function startOutboxPublisher(io: Server) {
  let active = true;
  let draining = false;
  let again = false;

  async function drain() {
    if (!active) return;
    if (draining) { again = true; return; }
    draining = true;
    try {
      do {
        again = false;
        while (active) {
          const now = new Date();
          const event = await AuctionEvent.findOneAndUpdate(
            { dispatchedAt: null, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
            { $set: { lockedUntil: new Date(now.getTime() + 15_000) } },
            { new: true, sort: { createdAt: 1 } },
          ).lean();
          if (!event) break;
          const auctionId = event.auctionId.toString();
          io.to(`auction:${auctionId}`).emit(event.type, event.payload);
          io.to("marketplace").emit("marketplace:update", { auctionId, type: event.type, payload: event.payload });
          await AuctionEvent.updateOne({ _id: event._id }, { $set: { dispatchedAt: new Date() }, $unset: { lockedUntil: 1 } });
          void commentate(auctionId, event.type, event.seq, event.payload as Payload).catch((error) => console.error("Auctioneer failed", error));
        }
      } while (again && active);
    } catch (error) {
      console.error("Outbox publishing failed", error);
    } finally {
      draining = false;
    }
  }

  registerOutboxKick(() => { void drain(); });
  const timer = setInterval(() => { void drain(); }, 500);
  timer.unref();
  void drain();
  return () => { active = false; clearInterval(timer); };
}

async function commentate(auctionId: string, type: string, seq: number, payload: Payload) {
  const title = String(payload.title ?? "this lot");
  if (type === "bid.accepted") {
    const kind = await commentaryKindForBid(auctionId, payload);
    await announce(auctionId, seq, {
      kind, title, price: payload.currentPrice, leaderLabel: payload.leaderLabel,
      reserveMet: payload.reserveMet, secondsAdded: payload.extended ? payload.extensionSeconds : undefined,
    });
  } else if (type === "auction.started") {
    await announce(auctionId, seq, { kind: "opened", title, price: payload.currentPrice });
  } else if (type === "auction.closed") {
    if (payload.resultStatus === "cancelled") return announce(auctionId, seq, { kind: "cancelled", title });
    await announce(auctionId, seq, {
      kind: payload.resultStatus === "sold" ? "sold" : "unsold", title,
      price: payload.bidCount > 0 ? payload.currentPrice : undefined,
      leaderLabel: payload.resultStatus === "sold" ? payload.winnerLabel : null,
      reserveMet: payload.reserveMet,
    });
  }
}
