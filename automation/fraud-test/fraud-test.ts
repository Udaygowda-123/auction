import { call, line, login, num } from "../lib/client";
/** npm run fraud-test [-- --seed=42 --auctions=40]  Runs the server-side simulation and prints caught vs false alarms. */
async function main() {
  const admin = await login("admin@auction.local");
  console.log("Generating simulated auctions with planted fraudsters and running the production fraud scanner…");
  const r = await call("/dev/fraud-simulation", { token: admin.token, body: { seed: num("seed", 42), auctions: num("auctions", 40) } });
  if (r.status !== 200) { console.error("Failed:", r.body); process.exit(1); }
  const s = r.body.report;
  line("="); console.log(`FRAUD DETECTION TEST  (seed ${s.seed}, ${s.auctions} auctions, ${s.bids} bids, ${s.normalBidders} honest bidders)`); line("=");
  console.log(`Planted suspicious users : ${s.plantedSuspiciousUsers}`);
  console.log(`Caught (true positives)  : ${s.truePositives}`);
  console.log(`Missed (false negatives) : ${s.falseNegatives}`);
  console.log(`False alarms (false pos.): ${s.falsePositives}`);
  console.log(`Precision ${(s.precision * 100).toFixed(1)}%   Recall ${(s.recall * 100).toFixed(1)}%   F1 ${(s.f1 * 100).toFixed(1)}%   Alerts raised: ${s.alertsRaised}\n`);
  console.log("Planted users:"); for (const p of s.plantedBreakdown) console.log(`  ${p.caught ? "CAUGHT" : "MISSED"}  ${p.name}${p.caught ? `  risk ${p.maxRisk}  [${p.categories.join(", ")}]` : ""}`);
  console.log("\nFalse alarms (honest bidders flagged):"); if (!s.falseAlarms.length) console.log("  none"); for (const f of s.falseAlarms) console.log(`  ${f.name}  risk ${f.maxRisk}  signals: ${f.reasons.join(", ")}`);
  line(); console.log(s.note);
}
main().catch((e) => { console.error(e); process.exit(1); });
