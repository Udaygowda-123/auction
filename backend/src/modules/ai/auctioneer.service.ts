import { Schema, model } from "mongoose";
import type { Server } from "socket.io";
import { z } from "zod";
import { getRedis } from "../../config/redis";
import { Auction } from "../auctions/auction.model";
import { Bid } from "../bidding/bid.model";
import { AI_ELIGIBLE, templateCommentary, validateCommentary, type CommentaryFacts, type CommentaryKind } from "./commentary";
import { generateJson } from "./gemini.client";

const auctioneerMessageSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true, index: true },
  kind: { type: String, required: true },
  text: { type: String, required: true },
  source: { type: String, enum: ["gemini", "template"], required: true },
  /** Auction version the announcement describes. */
  seq: { type: Number, required: true },
  rejectedAiText: { type: String, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });
export const AuctioneerMessage = model("AuctioneerMessage", auctioneerMessageSchema);

let io: Server | undefined;
export function setAuctioneerIo(server: Server) { io = server; }

const lineSchema = z.object({ line: z.string().min(1).max(300) });
const lineResponseSchema = { type: "OBJECT", properties: { line: { type: "STRING" } }, required: ["line"] };

const ALWAYS_ANNOUNCE: ReadonlySet<CommentaryKind> = new Set(["opened", "sold", "unsold", "cancelled", "extended", "reserve_met", "going_once", "going_twice"]);
const BID_KINDS: ReadonlySet<CommentaryKind> = new Set(["new_bid", "heating_up", "reserve_met", "extended", "going_once", "going_twice"]);

async function phraseWithAi(facts: CommentaryFacts): Promise<{ text: string; rejected?: string } | null> {
  const result = await generateJson({
    prompt: [
      "You are the live auctioneer for an online auction. Write ONE short, energetic announcement (max 120 characters).",
      "Use ONLY the verified facts below. Do not invent bids, bidders, prices, timings or outcomes.",
      "If you mention a price, use exactly the verified price formatted like $1,234. Do not mention any other number.",
      `Event kind: ${facts.kind}. Meaning: ${KIND_MEANING[facts.kind]}`,
      `Verified facts: ${JSON.stringify({ item: facts.title, price: facts.price, leader: facts.leaderLabel ?? undefined })}`,
    ].join("\n"),
    schema: lineSchema,
    responseSchema: lineResponseSchema,
    timeoutMs: 8_000,
    maxOutputTokens: 1_024,
    temperature: 0.8,
  });
  if (!result.ok) { console.warn("Auctioneer AI unavailable, using template", { reason: result.reason, detail: result.detail }); return null; }
  const check = validateCommentary(result.data.line, facts);
  if (!check.valid) {
    console.warn("Auctioneer AI line rejected by validator", { reason: check.reason });
    return { text: "", rejected: result.data.line };
  }
  return { text: result.data.line.trim() };
}

const KIND_MEANING: Record<CommentaryKind, string> = {
  opened: "the auction just opened for bidding at the starting price",
  new_bid: "a new highest bid was accepted at the verified price",
  heating_up: "several bids arrived in quick succession; the price is now the verified price",
  reserve_met: "the verified price has reached the seller's reserve, so the lot will sell",
  extended: "a late bid extended the clock",
  going_once: "going once", going_twice: "going twice",
  sold: "the auction closed and the lot sold at the verified price to the verified leader",
  unsold: "the auction closed without meeting the reserve or without bids; the lot is unsold",
  cancelled: "the auction was cancelled",
};

/**
 * Announce a verified auction event in its room. The auction engine has already committed the
 * event; this only phrases it. Gemini output must pass `validateCommentary`, and bid announcements
 * are dropped if a newer bid has superseded them while the model was thinking.
 */
export async function announce(auctionId: string, seq: number, facts: CommentaryFacts): Promise<void> {
  const redis = getRedis();
  if (!ALWAYS_ANNOUNCE.has(facts.kind)) {
    // Rate limit ordinary bid commentary to one line per auction every 3 seconds.
    const allowed = await redis.set(`auctioneer:cooldown:${auctionId}`, String(seq), "PX", 3_000, "NX");
    if (allowed !== "OK") return;
  }

  let text = templateCommentary(facts);
  let source: "gemini" | "template" = "template";
  let rejectedAiText: string | null = null;
  // At most one model call per auction every 8 seconds, on top of the global budget.
  if (AI_ELIGIBLE.has(facts.kind) && (await redis.set(`auctioneer:ai:${auctionId}`, "1", "PX", 8_000, "NX")) === "OK") {
    const ai = await phraseWithAi(facts);
    if (ai?.text) { text = ai.text; source = "gemini"; }
    if (ai?.rejected) rejectedAiText = ai.rejected;
  }

  if (BID_KINDS.has(facts.kind)) {
    const current = await Auction.findById(auctionId).select("version status").lean();
    if (!current || current.version !== seq || current.status !== "live") return; // superseded: never announce a stale price
  }

  const message = await AuctioneerMessage.create({ auctionId, kind: facts.kind, text, source, seq, rejectedAiText });
  io?.to(`auction:${auctionId}`).emit("auctioneer", {
    id: message.id, kind: facts.kind, text, source, seq, createdAt: message.createdAt,
  });
}

/** Choose the right commentary for a committed bid event. */
export async function commentaryKindForBid(auctionId: string, payload: { extended?: boolean; reserveJustMet?: boolean }): Promise<CommentaryKind> {
  if (payload.extended) return "extended";
  if (payload.reserveJustMet) return "reserve_met";
  const recent = await Bid.countDocuments({ auctionId, status: "accepted", createdAt: { $gte: new Date(Date.now() - 20_000) } });
  return recent >= 4 ? "heating_up" : "new_bid";
}
