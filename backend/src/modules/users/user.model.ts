import { createHash } from "node:crypto";
import { Schema, model, type InferSchemaType } from "mongoose";

const paymentMethodSchema = new Schema({
  provider: { type: String, enum: ["stripe", "simulated"], required: true },
  /** Stripe PaymentMethod id (pm_...) or the simulated test card number. Never a real card number. */
  reference: { type: String, required: true },
  brand: { type: String, default: "card" },
  last4: { type: String, required: true },
  savedAt: { type: Date, default: () => new Date() },
}, { _id: false });

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["seller", "bidder", "admin"], required: true },
  accountStatus: { type: String, enum: ["active", "suspended"], default: "active", index: true },
  flaggedSuspicious: { type: Boolean, default: false },
  /** IP seen at registration. Used only as an explainable fraud signal (shared seller/bidder origin). */
  signupIp: { type: String, default: null, select: false },
  stripeCustomerId: { type: String, default: null, select: false },
  paymentMethod: { type: paymentMethodSchema, default: null },
  isBot: { type: Boolean, default: false, index: true },
  isSimulation: { type: Boolean, default: false, index: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

export type UserDocument = InferSchemaType<typeof userSchema>;
export const User = model("User", userSchema);

/** Stable pseudonymous label shown publicly instead of a bidder's identity. */
export function bidderLabel(userId: string | { toString(): string }): string {
  return `Bidder ${createHash("sha256").update(`label:${userId.toString()}`).digest("hex").slice(0, 6).toUpperCase()}`;
}
