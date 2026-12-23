import { Types } from "mongoose";
import { Auction } from "../auctions/auction.model";
import { bidIncrement, minimumBid, reserveMet } from "../auctions/auction.rules";
import { AuctioneerMessage } from "../ai/auctioneer.service";
import { Bid } from "../bidding/bid.model";
import { applyBid, type EngineState } from "../bidding/bid-engine";
import { User } from "../users/user.model";
import { FraudAlert } from "./fraud-alert.model";
import { scanAuctionForFraud } from "./fraud.service";

/**
 * Generates historical auctions with planted fraudulent bidders, plays every bid through the real
 * bid engine (so increments, proxy bidding and anti-sniping are realistic), stores them as
 * simulation data, runs the production fraud scanner on each auction, and compares detections
 * with the planted ground truth. Normal bidders deliberately include hard negatives: shared
 * household IPs, bidding wars, snipers, and a loyal customer who mostly buys from one seller.
 */

type Kind = "normal" | "shill" | "rapid" | "pair";
type Strategy = "proxy" | "manual" | "sniper" | "shill" | "rapid" | "pair";

interface Actor { id: string; name: string; kind: Kind; ip: string; sellerIndex?: number }

export interface FraudSimulationReport {
  seed: number;
  auctions: number;
  bids: number;
  normalBidders: number;
  plantedSuspiciousUsers: number;
  detectedUsers: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1: number;
  alertsRaised: number;
  plantedBreakdown: Array<{ name: string; kind: Kind; caught: boolean; alerts: number; maxRisk: number; categories: string[] }>;
  falseAlarms: Array<{ name: string; alerts: number; maxRisk: number; reasons: string[] }>;
  note: string;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export async function clearSimulationData() {
  const auctionIds = (await Auction.find({ isSimulation: true }).select("_id").lean()).map((a) => a._id);
  await Promise.all([
    Bid.deleteMany({ auctionId: { $in: auctionIds } }),
    FraudAlert.deleteMany({ auctionId: { $in: auctionIds } }),
    AuctioneerMessage.deleteMany({ auctionId: { $in: auctionIds } }),
  ]);
  await Auction.deleteMany({ isSimulation: true });
  await User.deleteMany({ isSimulation: true });
}

export async function runFraudSimulation(options: { seed?: number; auctions?: number } = {}): Promise<FraudSimulationReport> {
  const seed = options.seed ?? 42;
  const auctionCount = options.auctions ?? 40;
  const random = mulberry32(seed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]!;

  await clearSimulationData();

  // ---- Actors -------------------------------------------------------------------------------
  const actors: Actor[] = [];
  const sellers: Actor[] = Array.from({ length: 5 }, (_, i) => ({ id: "", name: `Sim Seller ${i + 1}`, kind: "normal", ip: `10.10.${i}.1` }));
  const normals: Actor[] = Array.from({ length: 40 }, (_, i) => ({
    id: "", name: `Sim Bidder ${i + 1}`, kind: "normal",
    // Hard negatives: two households share an IP.
    ip: i < 2 ? "172.20.0.10" : i < 4 ? "172.20.0.11" : `172.20.${1 + Math.floor(i / 50)}.${i}`,
  }));
  const shills: Actor[] = [
    { id: "", name: "Planted Shill A (shares seller IP)", kind: "shill", ip: "10.10.0.1", sellerIndex: 0 },
    { id: "", name: "Planted Shill B (shares seller IP)", kind: "shill", ip: "10.10.1.1", sellerIndex: 1 },
    { id: "", name: "Planted Shill C (behaviour only)", kind: "shill", ip: "198.51.100.23", sellerIndex: 2 },
    { id: "", name: "Planted Shill D (behaviour only)", kind: "shill", ip: "198.51.100.77", sellerIndex: 3 },
  ];
  const rapid: Actor[] = [
    { id: "", name: "Planted Rapid Bot 1", kind: "rapid", ip: "203.0.113.5" },
    { id: "", name: "Planted Rapid Bot 2", kind: "rapid", ip: "203.0.113.9" },
  ];
  const pair: Actor[] = [
    { id: "", name: "Planted Colluder 1", kind: "pair", ip: "192.168.50.7" },
    { id: "", name: "Planted Colluder 2", kind: "pair", ip: "192.168.50.7" },
  ];
  actors.push(...sellers, ...normals, ...shills, ...rapid, ...pair);
  const docs = await User.insertMany(actors.map((actor, i) => ({
    name: actor.name,
    email: `sim-${i}-${seed}@simulation.local`,
    passwordHash: "!simulation-account-cannot-log-in",
    role: sellers.includes(actor) ? "seller" : "bidder",
    signupIp: actor.ip,
    isSimulation: true,
  })));
  docs.forEach((doc, i) => { actors[i]!.id = doc._id.toString(); });
  const planted = new Set([...shills, ...rapid, ...pair].map((a) => a.id));
  // A loyal (honest) customer who mostly buys from seller 5.
  const loyal = normals[4]!;

  // ---- Auctions -----------------------------------------------------------------------------
  const rapidAuctions = new Map<number, Actor>([[5, rapid[0]!], [17, rapid[0]!], [22, rapid[1]!], [31, rapid[1]!]]);
  const pairAuctions = new Set([8, 13, 26, 33]);
  const durationS = 300;
  const baseTime = Date.now() - (auctionCount + 2) * 3_600_000;
  let totalBids = 0;
  const auctionIds: string[] = [];

  for (let index = 0; index < auctionCount; index += 1) {
    const sellerIndex = index % sellers.length;
    const value = Math.round(Math.exp(between(Math.log(800), Math.log(20_000))));
    const startingPrice = Math.max(100, Math.round((value * 0.4) / 50) * 50);
    const reservePrice = random() < 0.5 ? Math.round((value * 0.8) / 50) * 50 : null;
    const startTime = new Date(baseTime + index * 3_600_000);
    const auctionId = new Types.ObjectId();

    // Participants and their strategies.
    const roster: Array<{ actor: Actor; strategy: Strategy; cap: number; activeFrom: number; activeUntil: number; nextAt: number | null }> = [];
    const pool = normals.filter((n) => n !== loyal);
    const count = 3 + Math.floor(random() * 4);
    const chosen = new Set<Actor>();
    while (chosen.size < count) chosen.add(pick(pool));
    if (sellerIndex === 4 && random() < 0.85) chosen.add(loyal);
    else if (random() < 0.08) chosen.add(loyal);
    for (const actor of chosen) {
      const roll = random();
      const strategy: Strategy = roll < 0.4 ? "proxy" : roll < 0.85 ? "manual" : "sniper";
      roster.push({ actor, strategy, cap: Math.round(value * between(0.55, 1.25)), activeFrom: between(5, 200), activeUntil: Infinity, nextAt: null });
    }
    const shill = shills.find((s) => s.sellerIndex === sellerIndex);
    if (shill && random() < 0.85) roster.push({ actor: shill, strategy: "shill", cap: Math.round(value * between(0.75, 0.95)), activeFrom: between(15, 90), activeUntil: durationS * 0.8, nextAt: null });
    const bot = rapidAuctions.get(index);
    if (bot) {
      // The rapid bot nibbles against an honest bidder's high maximum.
      roster.push({ actor: pick(pool.filter((n) => !chosen.has(n))), strategy: "proxy", cap: Math.round(value * 1.3), activeFrom: 15, activeUntil: Infinity, nextAt: null });
      const from = between(60, 140);
      roster.push({ actor: bot, strategy: "rapid", cap: Math.round(value * 1.15), activeFrom: from, activeUntil: from + 60, nextAt: null });
    }
    if (pairAuctions.has(index)) {
      const from = between(50, 100);
      for (const member of pair) roster.push({ actor: member, strategy: "pair", cap: Math.round(value * 1.05), activeFrom: from, activeUntil: durationS * 0.9, nextAt: null });
    }

    let state: EngineState = {
      status: "live", startTime, endTime: new Date(startTime.getTime() + durationS * 1_000),
      startingPrice, currentPrice: startingPrice, leaderId: null, reservePrice,
      extensionCount: 0, maximumExtensions: 5, version: 0, maxima: [],
    };
    const bidRows: Array<Record<string, unknown>> = [];
    const proxyPlaced = new Set<string>();
    const sniped = new Set<string>();

    for (let t = 1; t * 1_000 < state.endTime.getTime() - startTime.getTime(); t += 1) {
      const now = new Date(startTime.getTime() + t * 1_000);
      const remaining = (state.endTime.getTime() - now.getTime()) / 1_000;
      for (const entry of [...roster].sort(() => random() - 0.5)) {
        const id = entry.actor.id;
        const leading = state.leaderId === id;
        const next = minimumBid(state.currentPrice, state.leaderId !== null);
        if (t < entry.activeFrom || t > entry.activeUntil || leading || next > entry.cap) { entry.nextAt = null; continue; }
        let amount: number | null = null;
        let kind: "manual" | "max" = "manual";
        if (entry.strategy === "proxy") {
          if (!proxyPlaced.has(id)) { amount = entry.cap; kind = "max"; proxyPlaced.add(id); }
        } else if (entry.strategy === "sniper") {
          if (!sniped.has(id) && remaining <= 8 && remaining >= 2) { amount = Math.min(entry.cap, next + 2 * bidIncrement(next)); sniped.add(id); }
        } else {
          const delay = entry.strategy === "rapid" ? between(1, 3) : entry.strategy === "pair" ? between(3, 8) : entry.strategy === "shill" ? between(4, 15) : between(8, 45);
          if (entry.nextAt === null) { entry.nextAt = t + delay; continue; }
          if (t < entry.nextAt) continue;
          entry.nextAt = null;
          const steps = entry.strategy === "manual" ? pick([0, 0, 1, 2]) : 0;
          amount = Math.min(entry.cap, next + steps * bidIncrement(next));
        }
        if (amount === null) continue;
        const result = applyBid(state, { bidderId: id, amount, kind }, now, { extensionWindowSeconds: 30, extensionSeconds: 30 });
        if (!result.ok) continue;
        const seq = state.version + 1;
        result.records.forEach((record, i) => bidRows.push({
          auctionId, bidderId: record.bidderId, amount: record.amount, bidType: record.bidType, seq,
          idempotencyKey: `sim-${index}-${seq}-${i}`, isSimulation: true, createdAt: new Date(now.getTime() + i),
        }));
        state = {
          ...state, currentPrice: result.currentPrice, leaderId: result.leaderId, endTime: result.endTime,
          extensionCount: result.extensionCount, version: seq,
          maxima: [...state.maxima.filter((m) => m.bidderId !== id), result.maximum],
        };
      }
    }

    const sold = state.leaderId !== null && reserveMet(state.currentPrice, reservePrice, true);
    await Auction.collection.insertOne({
      _id: auctionId, sellerId: new Types.ObjectId(sellers[sellerIndex]!.id), title: `Simulated lot #${index + 1}`,
      description: "Synthetic auction generated by the fraud simulation.", category: "Simulation", condition: "", images: [],
      startingPrice, currentPrice: state.currentPrice, reservePrice, status: "ended", startTime, endTime: state.endTime,
      extensionCount: state.extensionCount, maximumExtensions: 5, highestBidderId: state.leaderId ? new Types.ObjectId(state.leaderId) : null,
      bidCount: bidRows.length, version: state.version, resultStatus: sold ? "sold" : "unsold",
      winnerId: sold ? new Types.ObjectId(state.leaderId!) : null, finalPrice: sold ? state.currentPrice : null,
      closedAt: state.endTime, settlementStatus: "not_applicable", isSimulation: true, createdAt: startTime, updatedAt: state.endTime,
    });
    if (bidRows.length) await Bid.collection.insertMany(bidRows.map((row) => ({
      ...row, bidderId: new Types.ObjectId(row.bidderId as string), status: "accepted", requestId: null, cancelledReason: null,
    })));
    totalBids += bidRows.length;
    auctionIds.push(auctionId.toString());
  }

  // ---- Detect with the production scanner ---------------------------------------------------
  for (const id of auctionIds) await scanAuctionForFraud(id);
  const alerts = await FraudAlert.find({ auctionId: { $in: auctionIds } }).lean();
  const byUser = new Map<string, typeof alerts>();
  for (const alert of alerts) byUser.set(alert.userId.toString(), [...(byUser.get(alert.userId.toString()) ?? []), alert]);

  const nameOf = new Map(actors.map((a) => [a.id, a]));
  const detected = new Set(byUser.keys());
  const truePositives = [...planted].filter((id) => detected.has(id)).length;
  const falsePositives = [...detected].filter((id) => !planted.has(id)).length;
  const falseNegatives = planted.size - truePositives;
  const precision = detected.size ? truePositives / detected.size : 0;
  const recall = planted.size ? truePositives / planted.size : 0;
  const round = (n: number) => Math.round(n * 1_000) / 1_000;

  return {
    seed,
    auctions: auctionIds.length,
    bids: totalBids,
    normalBidders: normals.length,
    plantedSuspiciousUsers: planted.size,
    detectedUsers: detected.size,
    truePositives,
    falsePositives,
    falseNegatives,
    precision: round(precision),
    recall: round(recall),
    f1: round(precision + recall ? (2 * precision * recall) / (precision + recall) : 0),
    alertsRaised: alerts.length,
    plantedBreakdown: [...planted].map((id) => {
      const mine = byUser.get(id) ?? [];
      return { name: nameOf.get(id)!.name, kind: nameOf.get(id)!.kind, caught: mine.length > 0, alerts: mine.length, maxRisk: Math.max(0, ...mine.map((a) => a.riskScore)), categories: [...new Set(mine.map((a) => a.category))] };
    }),
    falseAlarms: [...detected].filter((id) => !planted.has(id)).map((id) => {
      const mine = byUser.get(id)!;
      const reasons = new Set<string>();
      for (const alert of mine) for (const signal of alert.signals as Array<{ code: string }>) reasons.add(signal.code);
      return { name: nameOf.get(id)?.name ?? id, alerts: mine.length, maxRisk: Math.max(...mine.map((a) => a.riskScore)), reasons: [...reasons] };
    }),
    note: "Synthetic data generated by this simulation with a fixed seed. These figures measure the rules on these scenarios only, not real-world fraud performance.",
  };
}
