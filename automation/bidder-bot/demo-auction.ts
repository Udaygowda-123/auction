import { arg, call, createDemoAuction, login, num } from "../lib/client";
/** npm run demo:auction -- --duration=120   Creates a live demo auction as the demo seller and prints its link. */
async function main() {
  const seller = await login("seller@auction.local");
  const a = await createDemoAuction(seller.token, { durationSeconds: num("duration", 120), startingPrice: num("start", 500), reservePrice: arg("reserve") ? num("reserve", 0) : undefined });
  console.log(`Auction created (ends ${a.endTime}).\nOpen: ${process.env.API_BASE ?? "http://localhost:8080"}/auctions/${a.id}\nid: ${a.id}`);
  void call;
}
main().catch((e) => { console.error(e); process.exit(1); });
