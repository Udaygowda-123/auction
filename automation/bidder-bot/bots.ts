import { arg, call, createBots, flag, increment, line, login, mulberry32, num, sleep } from "../lib/client";

/**
 * Bidder bots. Examples:
 *   npm run bots -- --auction=<id> --count=20 --duration=90 --lastSecond
 *   npm run bots -- --auction=<id1>,<id2> --count=30 --maxBidders=0.4
 * Options: --count --duration (s) --minDelay/--maxDelay (ms between bids) --maxBidders (share using a maximum bid)
 *          --lastSecond (a few bots wait for the final seconds) --seed --prefix
 */
async function main() {
  const auctionIds = (arg("auction") ?? arg("auctionId") ?? "").split(",").filter(Boolean);
  if (!auctionIds.length) { console.error("Pass --auction=<id>[,<id>...]  (copy the id from the auction URL)"); process.exit(2); }
  const count = num("count", 10), duration = num("duration", 90), minDelay = num("minDelay", 800), maxDelay = num("maxDelay", 4000);
  const maxShare = num("maxBidders", 0.3), lastSecond = flag("lastSecond"), prefix = arg("prefix", "bot")!;
  const random = mulberry32(num("seed", Date.now() % 100000));

  const admin = await login("admin@auction.local");
  const bots = await createBots(admin.token, count, prefix);
  console.log(`Created/loaded ${bots.length} bots. Targeting ${auctionIds.length} auction(s) for ${duration}s${lastSecond ? " (with last-second snipers)" : ""}.`);
  const stats = { sent: 0, accepted: 0, rejected: 0, extended: 0 };
  const stopAt = Date.now() + duration * 1000;

  async function runBot(index: number, auctionId: string) {
    const bot = bots[index]!;
    const useMax = random() < maxShare;
    const sniper = lastSecond && index % 5 === 0;
    let key = 0;
    while (Date.now() < stopAt) {
      await sleep(minDelay + random() * (maxDelay - minDelay));
      const { body, status } = await call(`/auctions/${auctionId}`);
      const a = body.auction;
      if (status !== 200 || a.status !== "live") { if (a?.status === "ended") return; continue; }
      if (sniper) {
        const left = new Date(a.endTime).getTime() - Date.now();
        if (left > 6000) { await sleep(Math.min(left - 5500, 2000)); continue; }
      }
      if (a.isLeading) continue;
      const base = a.minimumNextBid;
      const kind = useMax ? "max-bid" : "bids";
      const amount = useMax ? base + Math.round((1 + random() * 8) * increment(base)) : base + Math.floor(random() * 3) * increment(base);
      const r = await call(`/auctions/${auctionId}/${kind}`, { token: bot.token, body: { amount }, headers: { "idempotency-key": `${bot.id}-${auctionId}-${Date.now()}-${key++}` } });
      stats.sent += 1;
      if (r.status === 201 || r.status === 200) { stats.accepted += 1; if (r.body.bid?.extended) stats.extended += 1; } else stats.rejected += 1;
    }
  }
  await Promise.all(bots.flatMap((_, i) => auctionIds.map((id) => runBot(i, id))));
  line(); console.log("Bot run finished:", stats); line();
}
main().catch((e) => { console.error(e); process.exit(1); });
