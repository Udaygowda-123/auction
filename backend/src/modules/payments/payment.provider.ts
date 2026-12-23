import Stripe from "stripe";
import { env } from "../../config/env";

/**
 * Payment provider. With STRIPE_SECRET_KEY (a free test-mode key) it uses Stripe:
 * SetupIntent to save a card for off-session use, then an off-session PaymentIntent to charge.
 * Without a key it uses a clearly labelled simulator driven by Stripe's published test card
 * numbers, so the full flow (including declines and fallback) is still testable offline.
 */

export type ProviderMode = "stripe" | "simulated";
export const providerMode: ProviderMode = env.stripe.secretKey.startsWith("sk_test_") ? "stripe" : "simulated";
if (env.stripe.secretKey && providerMode !== "stripe") console.warn("STRIPE_SECRET_KEY is not a test-mode key (sk_test_...); using the payment simulator.");

let client: Stripe | undefined;
export function stripe(): Stripe {
  if (!client) client = new Stripe(env.stripe.secretKey);
  return client;
}

/** Stripe test cards supported by the simulator (no real card data is ever accepted). */
export const SIMULATED_CARDS: Record<string, { brand: string; outcome: "succeeds" | "declines"; label: string }> = {
  "4242424242424242": { brand: "visa", outcome: "succeeds", label: "Visa - payment succeeds" },
  "5555555555554444": { brand: "mastercard", outcome: "succeeds", label: "Mastercard - payment succeeds" },
  "4000000000000341": { brand: "visa", outcome: "declines", label: "Visa - saves, but charges are declined" },
  "4000000000009995": { brand: "visa", outcome: "declines", label: "Visa - insufficient funds" },
};

/** Stripe test PaymentMethod tokens used by bots and seeds in Stripe mode. */
export const STRIPE_TEST_TOKENS = { succeeds: "pm_card_visa", declines: "pm_card_chargeCustomerFail" } as const;

export interface ChargeResult { status: "succeeded" | "failed"; reference: string | null; failureReason?: string }

export async function ensureStripeCustomer(user: { _id: { toString(): string }; email: string; name: string; stripeCustomerId?: string | null }): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe().customers.create({ email: user.email, name: user.name, metadata: { userId: user._id.toString() } });
  return customer.id;
}

export async function charge(input: {
  provider: "stripe" | "simulated";
  reference: string;
  customerId?: string | null;
  amount: number;
  idempotencyKey: string;
  description: string;
  metadata: Record<string, string>;
}): Promise<ChargeResult> {
  if (input.provider === "simulated") {
    const card = SIMULATED_CARDS[input.reference];
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (!card) return { status: "failed", reference: null, failureReason: "Unknown simulated card" };
    return card.outcome === "succeeds"
      ? { status: "succeeded", reference: `sim_pi_${input.idempotencyKey}` }
      : { status: "failed", reference: `sim_pi_${input.idempotencyKey}`, failureReason: "Your card was declined (simulated)" };
  }
  if (!input.customerId) return { status: "failed", reference: null, failureReason: "No Stripe customer on file" };
  try {
    const intent = await stripe().paymentIntents.create({
      amount: Math.round(input.amount * 100),
      currency: "usd",
      customer: input.customerId,
      payment_method: input.reference,
      off_session: true,
      confirm: true,
      description: input.description,
      metadata: input.metadata,
    }, { idempotencyKey: input.idempotencyKey });
    if (intent.status === "succeeded") return { status: "succeeded", reference: intent.id };
    return { status: "failed", reference: intent.id, failureReason: `Payment ${intent.status}` };
  } catch (error) {
    const stripeError = error as { message?: string; raw?: { payment_intent?: { id?: string } } };
    return { status: "failed", reference: stripeError.raw?.payment_intent?.id ?? null, failureReason: stripeError.message ?? "Card charge failed" };
  }
}
