import { env } from "../../config/env";
import { bidderLabel } from "../users/user.model";
import { minimumBid, reserveMet } from "./auction.rules";

type AuctionLike = Record<string, any>;

/**
 * The ONLY way auctions leave the API. Confidential fields (reserve value, leader identity,
 * winner identity, private maxima) are never included for the public; the seller and admins
 * additionally see the reserve value.
 */
export function serializeAuction(auction: AuctionLike, options: { viewerId?: string; privileged?: boolean } = {}) {
  const leaderId = auction.highestBidderId?.toString() ?? null;
  const hasLeader = leaderId !== null;
  const hasReserve = auction.reservePrice != null;
  return {
    id: auction._id.toString(),
    sellerId: auction.sellerId?.toString(),
    title: auction.title,
    description: auction.description,
    category: auction.category,
    condition: auction.condition ?? "",
    images: auction.images ?? [],
    startingPrice: auction.startingPrice,
    currentPrice: auction.currentPrice,
    minimumNextBid: minimumBid(auction.currentPrice, hasLeader),
    status: auction.status,
    resultStatus: auction.resultStatus,
    finalPrice: auction.finalPrice ?? null,
    settlementStatus: auction.settlementStatus,
    startTime: auction.startTime,
    endTime: auction.endTime,
    extensionCount: auction.extensionCount,
    maximumExtensions: auction.maximumExtensions,
    extensionWindowSeconds: env.auction.extensionWindowSeconds,
    extensionSeconds: env.auction.extensionSeconds,
    bidCount: auction.bidCount ?? 0,
    seq: auction.version,
    hasReserve,
    reserveMet: reserveMet(auction.currentPrice, auction.reservePrice, hasLeader),
    leaderLabel: leaderId ? bidderLabel(leaderId) : null,
    isLeading: !!options.viewerId && leaderId === options.viewerId,
    isWinner: !!options.viewerId && auction.winnerId?.toString() === options.viewerId,
    aiGenerated: !!auction.aiGenerated,
    cancelReason: auction.cancelReason ?? null,
    createdAt: auction.createdAt,
    serverTime: new Date(),
    ...(options.privileged ? { reservePrice: auction.reservePrice ?? null } : {}),
  };
}
