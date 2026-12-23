import { Types, type ClientSession } from "mongoose";
import { AuctionEvent, type AuctionEventType } from "./auction-event.model";

/** Write an outbox event inside the caller's transaction. */
export async function recordEvent(session: ClientSession, auctionId: Types.ObjectId | string, type: AuctionEventType, seq: number, payload: Record<string, unknown>) {
  const _id = new Types.ObjectId();
  await AuctionEvent.create([{ _id, auctionId, type, seq, payload: { ...payload, eventId: _id.toString(), seq, type } }], { session });
}

let kick: (() => void) | undefined;
/** The outbox publisher registers itself here so committed events go out immediately. */
export function registerOutboxKick(fn: () => void) { kick = fn; }
export function kickOutbox() { kick?.(); }
