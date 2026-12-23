import { Schema, model } from "mongoose";

const fraudAlertSchema = new Schema({
  auctionId: { type: Schema.Types.ObjectId, ref: "Auction", required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  category: { type: String, enum: ["shill_bidding", "rapid_bidding", "collusion", "last_second_pattern"], required: true },
  riskScore: { type: Number, min: 0, max: 100, required: true },
  /** The individual rule hits (code, weight, detail, evidence numbers). */
  signals: { type: Schema.Types.Mixed, required: true },
  explanation: { type: String, required: true, maxlength: 2_000 },
  detectedAt: { type: Date, required: true },
  reviewStatus: { type: String, enum: ["pending", "dismissed", "confirmed"], default: "pending", index: true },
  reviewNote: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  isSimulation: { type: Boolean, default: false, index: true },
}, { timestamps: true });

fraudAlertSchema.index({ auctionId: 1, userId: 1 }, { unique: true });
export const FraudAlert = model("FraudAlert", fraudAlertSchema);
