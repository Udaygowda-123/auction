export type Role = "seller" | "bidder" | "admin";

export interface PaymentMethodSummary { provider: "stripe" | "simulated"; brand: string; last4: string; reference?: string; savedAt: string }

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  accountStatus: "active" | "suspended";
  bidderLabel: string;
  paymentMethod: PaymentMethodSummary | null;
  requirePaymentMethod: boolean;
  createdAt?: string;
}

export type AuctionStatus = "scheduled" | "live" | "ended" | "cancelled";

export interface Auction {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  category: string;
  condition: string;
  images: string[];
  startingPrice: number;
  currentPrice: number;
  minimumNextBid: number;
  status: AuctionStatus;
  resultStatus: "pending" | "sold" | "unsold" | "cancelled";
  finalPrice: number | null;
  settlementStatus: "not_applicable" | "pending" | "processing" | "offered" | "paid" | "failed";
  startTime: string;
  endTime: string;
  extensionCount: number;
  maximumExtensions: number;
  extensionWindowSeconds: number;
  extensionSeconds: number;
  bidCount: number;
  seq: number;
  hasReserve: boolean;
  reserveMet: boolean;
  leaderLabel: string | null;
  isLeading: boolean;
  isWinner: boolean;
  aiGenerated: boolean;
  cancelReason: string | null;
  serverTime: string;
  reservePrice?: number | null;
}

export interface Viewer { myMaximum: number | null; watched: boolean; bidderLabel: string; isSeller: boolean }

export interface PublicBid { id: string; amount: number; bidType: "manual" | "auto"; bidderLabel: string; seq?: number; createdAt: string }

export interface AuctioneerLine { id: string; kind: string; text: string; source: "gemini" | "template"; seq: number; createdAt: string }

export interface BidOutcome {
  accepted: boolean;
  code: string;
  message: string;
  currentPrice: number;
  minimumNextBid: number;
  endTime: string;
  leading: boolean;
  extended: boolean;
  reserveMet: boolean;
  servedBy: string;
  replayed: boolean;
}

export interface BidAcceptedEvent {
  seq: number;
  bids: PublicBid[];
  currentPrice: number;
  minimumNextBid: number;
  leaderLabel: string;
  endTime: string;
  extended: boolean;
  extensionCount: number;
  reserveMet: boolean;
  bidCount: number;
  serverTime: string;
}

export interface FraudSignal { code: string; weight: number; category: string; detail: string; evidence: Record<string, unknown> }
export interface FraudAlert {
  id: string;
  auction: { id: string; title: string; status: string } | null;
  user: { id: string; name: string; email: string; accountStatus: string; flaggedSuspicious: boolean } | null;
  category: string;
  riskScore: number;
  signals: FraudSignal[];
  explanation: string;
  detectedAt: string;
  reviewStatus: "pending" | "dismissed" | "confirmed";
  isSimulation: boolean;
}
