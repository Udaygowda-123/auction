import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDatabase } from "../config/database";
import { env } from "../config/env";
import { Auction } from "../modules/auctions/auction.model";
import { AuctionEvent } from "../modules/auctions/auction-event.model";
import { Bid, BidRequest } from "../modules/bidding/bid.model";
import { MaximumBid } from "../modules/bidding/maximum-bid.model";
import { FraudAlert } from "../modules/fraud/fraud-alert.model";
import { Payment, SecondChanceOffer, SettlementLog } from "../modules/payments/payment.model";
import { SIMULATED_CARDS, providerMode } from "../modules/payments/payment.provider";
import { savePaymentMethod } from "../modules/payments/payments.routes";
import { User } from "../modules/users/user.model";
import { AuctioneerMessage } from "../modules/ai/auctioneer.service";
import { Watchlist } from "../modules/auctions/watchlist.model";

const PASSWORD = "demo1234";
const [GOOD_CARD, , DECLINE_CARD] = [Object.keys(SIMULATED_CARDS)[0]!, Object.keys(SIMULATED_CARDS)[1]!, Object.keys(SIMULATED_CARDS)[2]!];

const ACCOUNTS = [
  { name: "Alex Rivera", email: "bidder@auction.local", role: "bidder", card: GOOD_CARD },
  { name: "Priya Shah", email: "bidder2@auction.local", role: "bidder", card: GOOD_CARD },
  { name: "Sam Carter", email: "bidder3@auction.local", role: "bidder", card: DECLINE_CARD },
  { name: "Maya Chen", email: "seller@auction.local", role: "seller", card: null },
  { name: "BidLive Demo Seller", email: "demo-seller@auction.local", role: "seller", card: null },
  { name: "Admin", email: "admin@auction.local", role: "admin", card: null },
] as const;

const LOTS = [
  { title: "Vintage Omega Seamaster, 1960s", category: "Watches", condition: "good - light wear on case", startingPrice: 900, reservePrice: 1_400, image: "photo-1523170335258-f5ed11844a49", description: "Automatic movement, recently serviced. Light wear on the case consistent with age. Original crown and a refreshed leather strap." },
  { title: "Leica M6 rangefinder with 35mm lens", category: "Cameras", condition: "excellent", startingPrice: 2_500, reservePrice: 3_200, image: "photo-1516035069371-29a1b244cc32", description: "Classic 35mm film rangefinder in black. Meter works, clean viewfinder, smooth shutter at every speed. A camera for people who like to slow down." },
  { title: "Fender Stratocaster, three-tone sunburst", category: "Musical Instruments", condition: "good - buckle rash on back", startingPrice: 700, reservePrice: null, image: "photo-1564186763535-ebb21ef5277f", description: "Maple neck, low action, great tone. No reserve: this guitar sells to the highest bidder." },
  { title: "Mid-century teak sideboard", category: "Furniture", condition: "good", startingPrice: 600, reservePrice: 1_000, image: "photo-1555041469-a586c61ea9bc", description: "Danish-style sideboard with sliding doors and three drawers. Solid teak, oiled. Small mark on the left side." },
  { title: "Studio pottery vase, signed", category: "Art", condition: "excellent", startingPrice: 120, reservePrice: null, image: "photo-1578749556568-bc2c40e68b61", description: "Hand-thrown stoneware vase with a reactive glaze. Signed on the base. 28cm tall." },
  { title: "Sony WH-1000XM5 headphones", category: "Electronics", condition: "excellent", startingPrice: 90, reservePrice: 150, image: "photo-1505740420928-5e560c06d30e", description: "Noise-cancelling wireless headphones in black. Includes case and cable. Battery life as new." },
  { title: "Polaroid SX-70 folding camera", category: "Cameras", condition: "fair - untested film door", startingPrice: 80, reservePrice: null, image: "photo-1526170375885-4d8ecf77b99f", description: "Iconic folding instant camera. Sold as a collectable; shutter fires, film not tested." },
  { title: "Antique brass telescope on tripod", category: "Other", condition: "good", startingPrice: 150, reservePrice: 250, image: "photo-1446776811953-b23d57bd21aa", description: "Brass refractor with leather grip and wooden tripod. Optics are clear. Decorative or usable." },
];
const img = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

async function main() {
  await connectDatabase();
  const reset = process.argv.includes("--reset");
  if (reset) {
    await Promise.all([Bid, BidRequest, MaximumBid, AuctionEvent, FraudAlert, Payment, SecondChanceOffer, SettlementLog, AuctioneerMessage, Watchlist, Auction, User].map((m) => (m as mongoose.Model<any>).deleteMany({})));
    console.log("Database cleared.");
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  for (const account of ACCOUNTS) {
    const paymentMethod = account.card && providerMode === "simulated" ? { provider: "simulated", reference: account.card, brand: "visa", last4: account.card.slice(-4) } : undefined;
    await User.updateOne({ email: account.email }, { $setOnInsert: { name: account.name, email: account.email, role: account.role, passwordHash, signupIp: "127.0.0.1", ...(paymentMethod ? { paymentMethod } : {}) } }, { upsert: true });
  }
  if (providerMode === "stripe") {
    // Real Stripe TEST cards: Alex and Priya get a card that charges fine; Sam gets Stripe's always-declining test card.
    for (const account of ACCOUNTS) {
      if (!account.card) continue;
      const user = await User.findOne({ email: account.email });
      if (user && user.paymentMethod?.provider !== "stripe") {
        await savePaymentMethod(user.id, { stripeTestToken: account.card === DECLINE_CARD ? "declines" : "succeeds" });
        console.log(`Attached Stripe test card to ${account.email}`);
      }
    }
  }
  const seller = await User.findOne({ email: "seller@auction.local" });
  const demoSeller = await User.findOne({ email: "demo-seller@auction.local" });
  if (!demoSeller) throw new Error("demo seller missing");

  if (process.argv.includes("--refresh") && !reset) {
    // Lighter than --reset: keep users and saved cards, drop only the demo lots (and their bids,
    // events, payments...) so fresh live auctions are created below. Load-test/bot lots go too.
    const ids = (await Auction.find({ isSimulation: false }).select("_id").lean()).map((a) => a._id);
    const byAuction = { auctionId: { $in: ids } };
    await Promise.all([Bid, BidRequest, MaximumBid, AuctionEvent, FraudAlert, Payment, SecondChanceOffer, SettlementLog, AuctioneerMessage, Watchlist].map((m) => (m as mongoose.Model<any>).deleteMany(byAuction)));
    await Auction.deleteMany({ _id: { $in: ids } });
    console.log(`Removed ${ids.length} old lots; creating fresh ones.`);
  }
  // Older demo seeds belonged to the seller's personal account. Move only the
  // known sample lots so existing seller-created auctions stay untouched.
  if (seller) {
    await Auction.updateMany(
      { sellerId: seller._id, title: { $in: LOTS.map((lot) => lot.title) }, isSimulation: false },
      { $set: { sellerId: demoSeller._id } },
    );
  }
  const hasLots = await Auction.exists({ sellerId: demoSeller._id, isSimulation: false });
  if (!hasLots) {
    const now = Date.now();
    const durations = [env.auction.defaultDurationSeconds, 15 * 60, 60 * 60, 4 * 3600, 24 * 3600];
    for (const [index, lot] of LOTS.entries()) {
      const upcoming = index >= 5;
      const startTime = new Date(now + (upcoming ? (index - 4) * 3600_000 : 0));
      const duration = upcoming ? 3600 : durations[index % durations.length]!;
      await Auction.create({
        sellerId: demoSeller._id, title: lot.title, description: lot.description, category: lot.category, condition: lot.condition, images: [img(lot.image)],
        startingPrice: lot.startingPrice, currentPrice: lot.startingPrice, reservePrice: lot.reservePrice, status: upcoming ? "scheduled" : "live",
        startTime, endTime: new Date(startTime.getTime() + duration * 1000), maximumExtensions: env.auction.maxExtensions,
      });
    }
    console.log(`Seeded ${LOTS.length} auctions (${LOTS.length - 3} live, 3 upcoming).`);
  }
  console.log(`Seed complete. Payment mode: ${providerMode}. Demo password: ${PASSWORD}`);
  await mongoose.disconnect();
}

main().catch((error) => { console.error("Seed failed", error); process.exit(1); });
