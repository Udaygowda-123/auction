import { API, call, line, ok } from "../lib/client";

/**
 * Simulates clients whose device clocks are wrong (-2 min, correct, +2 min), each running the SAME
 * NTP-style offset estimation as the browser, and checks they all compute the same remaining time.
 */
async function estimate(skewMs: number) {
  const samples: Array<{ offset: number; rtt: number }> = [];
  for (let i = 0; i < 5; i += 1) {
    const sent = Date.now() + skewMs;
    const res = await fetch(`${API}/time`); const { serverTime } = (await res.json()) as { serverTime: string };
    const received = Date.now() + skewMs;
    samples.push({ offset: new Date(serverTime).getTime() - (sent + received) / 2, rtt: received - sent });
  }
  return samples.sort((a, b) => a.rtt - b.rtt)[0]!.offset;
}
async function main() {
  const live = await call("/auctions?status=live&limit=1");
  const auction = live.body.auctions?.[0];
  if (!auction) { console.error("No live auction; run: npm run demo:auction"); process.exit(2); }
  const end = new Date(auction.endTime).getTime();
  line("="); console.log(`CLOCK TEST on "${auction.title}"`); line("=");
  const clients = [{ name: "device clock -2 min", skew: -120_000 }, { name: "device clock correct", skew: 0 }, { name: "device clock +2 min", skew: 120_000 }];
  const rows = [];
  for (const c of clients) {
    const offset = await estimate(c.skew);
    const t = Date.now();
    rows.push({ ...c, naive: end - (t + c.skew), synced: end - (t + c.skew + offset), offset });
  }
  for (const r of rows) console.log(`${r.name.padEnd(22)} naive remaining ${(r.naive / 1000).toFixed(1).padStart(8)}s   synced remaining ${(r.synced / 1000).toFixed(2).padStart(8)}s   (offset ${(r.offset / 1000).toFixed(1)}s)`);
  const spread = Math.max(...rows.map((r) => r.synced)) - Math.min(...rows.map((r) => r.synced));
  const naiveSpread = Math.max(...rows.map((r) => r.naive)) - Math.min(...rows.map((r) => r.naive));
  line();
  console.log(`Naive spread between clients : ${(naiveSpread / 1000).toFixed(1)}s`);
  console.log(`Synced spread between clients: ${spread.toFixed(0)}ms`);
  const pass = spread < 500; console.log(`${ok(pass)}  synced countdowns agree within 500ms despite ±2 minute clock errors`);
  process.exit(pass ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
