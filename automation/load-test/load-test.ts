import { call, createBots, createDemoAuction, increment, line, login, num, ok, arg, sleep } from "../lib/client";

/**
 * Load test: N bidders hit ONE auction through Nginx (so both backend instances share the load), then the
 * script audits what was PERSISTED and verifies it against what was SENT. Exits non-zero on any failure.
 *   npm run loadtest -- --bidders=200 --duration=45
 * Each bidder submits one bid at the same moment (a thundering herd) plus a duplicate retry with the same
 * idempotency key, then a few staggered rounds. The auction is closed by the server's clock.
 */
type Result = { bot: number; key: string; amount: number; kind: "manual" | "max"; status: number; servedBy: string | null; accepted: boolean; leading: boolean; dupOf?: string };

async function main() {
  const bidders = num("bidders", 200), duration = num("duration", 45), rounds = num("rounds", 3);
  const reserve = num("reserve", 3000), start = 500;
  line("="); console.log(`LOAD TEST  ${bidders} bidders · ${rounds} rounds · auction ${duration}s · reserve $${reserve}`); line("=");
  const admin = await login("admin@auction.local"); const seller = await login("seller@auction.local");
  console.log("Creating bidder accounts with saved test cards…");
  const bots = await createBots(admin.token, bidders, `load${Date.now() % 100000}`);
  const auction = await createDemoAuction(seller.token, { durationSeconds: duration, startingPrice: start, reservePrice: reserve, title: `Load test lot ${new Date().toISOString().slice(11, 19)}` });
  console.log(`Auction ${auction.id} live. Ends ${auction.endTime}\n`);

  const results: Result[] = [];
  const submit = async (botIndex: number, amount: number, kind: "manual" | "max", key: string, dupOf?: string) => {
    const r = await call(`/auctions/${auction.id}/${kind === "max" ? "max-bid" : "bids"}`, { token: bots[botIndex]!.token, body: { amount }, headers: { "idempotency-key": key } });
    results.push({ bot: botIndex, key, amount, kind, status: r.status, servedBy: r.servedBy, accepted: r.body?.bid?.accepted === true, leading: r.body?.bid?.leading === true, dupOf });
    return r;
  };

  // Wave 1: everyone bids at the same instant (escalating amounts so many are valid), some duplicated.
  const t0 = Date.now();
  for (let round = 0; round < rounds && Date.now() - t0 < (duration - 10) * 1000; round += 1) {
    const view = await call(`/auctions/${auction.id}`);
    const floor = view.body.auction.minimumNextBid as number;
    await Promise.all(bots.flatMap((bot, i) => {
      const kind: "manual" | "max" = i % 4 === 0 ? "max" : "manual";
      const amount = floor + (i % 25) * increment(floor) + (kind === "max" ? 10 * increment(floor) : 0);
      const key = `lt-${bot.id}-${round}`;
      const jobs = [submit(i, amount, kind, key)];
      if (i % 5 === 0) jobs.push(submit(i, amount, kind, key, key)); // retry with the SAME key => must not be a second bid
      return jobs;
    }));
    console.log(`Round ${round + 1}: sent ${results.length} requests so far`);
    await sleep(1500);
  }

  console.log("\nWaiting for the server to close the auction…");
  for (let i = 0; i < 90; i += 1) {
    const view = await call(`/auctions/${auction.id}`);
    if (view.body.auction.status === "ended") break;
    await sleep(1500);
  }
  await sleep(1500);
  const audit = await call(`/admin/auctions/${auction.id}/audit`, { token: admin.token });
  const A = audit.body;
  const failures: string[] = [];
  const check = (name: string, pass: boolean, detail: string) => { console.log(`  ${ok(pass)}  ${name}: ${detail}`); if (!pass) failures.push(`${name}: ${detail}`); };

  const originals = results.filter((r) => !r.dupOf);
  const dups = results.filter((r) => r.dupOf);
  const sent = results.length;
  const httpAccepted = originals.filter((r) => r.accepted).length;
  const httpRejected = originals.filter((r) => !r.accepted && r.status >= 400 && r.status < 500).length;
  const serverErrors = results.filter((r) => r.status >= 500 || r.status === 0).length;
  const persistedAcceptedReqs = A.requests.filter((q: any) => q.outcome === "accepted").length;
  const persistedRejectedReqs = A.requests.filter((q: any) => q.outcome === "rejected").length;
  const manualBids = A.bids.filter((b: any) => b.bidType === "manual" && b.status === "accepted");
  const acceptedBids = A.bids.filter((b: any) => b.status === "accepted");
  const byInstance = results.reduce<Record<string, number>>((m, r) => { const k = r.servedBy ?? "none"; m[k] = (m[k] ?? 0) + 1; return m; }, {});

  line(); console.log("RESULTS"); line();
  console.log(`  Requests sent:            ${sent} (${originals.length} unique + ${dups.length} duplicate retries)`);
  console.log(`  Served by instance:       ${JSON.stringify(byInstance)}`);
  console.log(`  HTTP accepted / rejected: ${httpAccepted} / ${httpRejected}   (5xx or network errors: ${serverErrors})`);
  console.log(`  Persisted requests:       ${persistedAcceptedReqs} accepted / ${persistedRejectedReqs} rejected`);
  console.log(`  Persisted public bids:    ${acceptedBids.length} (${manualBids.length} manual, ${acceptedBids.length - manualBids.length} automatic)`);
  console.log(`  Final price: $${A.auction.currentPrice}   Winner id: ${A.auction.winnerId ?? "none"}   Status: ${A.auction.status}/${A.auction.resultStatus}\n`);

  check("No server errors", serverErrors === 0, `${serverErrors} requests got 5xx/network errors`);
  check("Both instances served traffic", Object.keys(byInstance).filter((k) => k.startsWith("backend")).length >= 2, JSON.stringify(byInstance));
  check("Every unique request has a persisted outcome (none lost)", persistedAcceptedReqs + persistedRejectedReqs === originals.length, `persisted ${persistedAcceptedReqs + persistedRejectedReqs} vs sent ${originals.length}`);
  check("HTTP accepted == persisted accepted", httpAccepted === persistedAcceptedReqs, `${httpAccepted} vs ${persistedAcceptedReqs}`);
  const dupBad = dups.filter((d) => { const o = originals.find((x) => x.key === d.dupOf); return !o || o.accepted !== d.accepted; });
  check("Duplicate retries returned the original outcome and added no bids", dupBad.length === 0, `${dups.length} duplicates, ${dupBad.length} inconsistent`);
  const requestKeys = new Set(A.requests.map((q: any) => `${q.bidderId}:${q.idempotencyKey}`));
  check("No duplicate requests stored", requestKeys.size === A.requests.length, `${requestKeys.size} unique of ${A.requests.length}`);
  const seqOk = acceptedBids.every((b: any, i: number) => i === 0 || b.seq >= acceptedBids[i - 1].seq);
  check("Bids have a total server-decided order", seqOk, "sequence numbers are non-decreasing");
  const prices = acceptedBids.map((b: any) => b.amount);
  check("Price never decreased", prices.every((p: number, i: number) => i === 0 || p >= prices[i - 1]), `${prices.length} bids`);
  const topBid = Math.max(0, ...acceptedBids.map((b: any) => b.amount));
  check("Final price equals the highest persisted bid", A.auction.currentPrice === topBid, `price ${A.auction.currentPrice} vs max bid ${topBid}`);
  check("Auction closed exactly once", A.events.closed === 1 && A.auction.status === "ended", `${A.events.closed} close event(s)`);
  const reserveMet = A.auction.currentPrice >= reserve;
  if (reserveMet) {
    check("Exactly one winner (reserve met)", !!A.auction.winnerId && A.auction.resultStatus === "sold", `winner ${A.auction.winnerId}`);
    const lastBid = acceptedBids.at(-1);
    check("Winner is the bidder of the last accepted bid", lastBid?.bidderId === A.auction.winnerId, `last bidder ${lastBid?.bidderId}`);
    check("Winner pays the highest bid", A.auction.finalPrice === topBid, `final ${A.auction.finalPrice} vs ${topBid}`);
  } else check("No winner when reserve not met", !A.auction.winnerId && A.auction.resultStatus === "unsold", `price ${A.auction.currentPrice} < reserve ${reserve}`);
  check("Extensions respected the cap", A.auction.extensionCount <= A.auction.maximumExtensions, `${A.auction.extensionCount}/${A.auction.maximumExtensions}`);

  line();
  if (failures.length) { console.log(`LOAD TEST FAILED (${failures.length} check(s)):`); failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
  console.log("LOAD TEST PASSED: every check verified against persisted data."); void arg;
}
main().catch((e) => { console.error("Load test crashed:", e); process.exit(1); });
