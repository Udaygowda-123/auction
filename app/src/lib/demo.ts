/** Demo accounts created by the seed script (development only). */
export const DEMO_PASSWORD = "demo1234";
export const DEMO_ACCOUNTS = [
  { email: "bidder@auction.local", name: "Alex (Bidder)", role: "bidder", note: "Card saved · ready to bid" },
  { email: "bidder2@auction.local", name: "Priya (Bidder)", role: "bidder", note: "Use in a 2nd window to compete" },
  { email: "bidder3@auction.local", name: "Sam (Bidder)", role: "bidder", note: "Card that DECLINES · tests fallback" },
  { email: "seller@auction.local", name: "Maya (Seller)", role: "seller", note: "Owns the seeded auctions" },
  { email: "admin@auction.local", name: "Admin", role: "admin", note: "Fraud alerts, users, bids" },
] as const;
