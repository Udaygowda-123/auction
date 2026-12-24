import express, { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { env } from "../../config/env";
import { enqueue } from "../../jobs/queue";
import { Auction } from "../auctions/auction.model";
import { requireAuth, requireRole, type AuthRequest } from "../auth/auth.middleware";
import { User } from "../users/user.model";
import { Payment, SecondChanceOffer, SettlementLog } from "./payment.model";
import { SIMULATED_CARDS, STRIPE_TEST_TOKENS, ensureStripeCustomer, providerMode, stripe } from "./payment.provider";

export const paymentsRouter = Router();

paymentsRouter.get("/config", (_request, response) => {
  response.json({
    mode: providerMode,
    publishableKey: providerMode === "stripe" ? env.stripe.publishableKey : null,
    requirePaymentMethod: env.requirePaymentMethod,
    testCards: Object.entries(SIMULATED_CARDS).map(([number, card]) => ({ number, ...card })),
    offerTtlSeconds: env.settlement.offerTtlSeconds,
  });
});

/** Stripe: create a SetupIntent so the browser can save a card for later off-session charges. */
paymentsRouter.post("/setup-intent", requireAuth, requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    if (providerMode !== "stripe") { response.status(409).json({ error: "Stripe is not configured; use a simulated test card" }); return; }
    const user = await User.findById(request.auth!.userId).select("+stripeCustomerId");
    if (!user) { response.status(404).json({ error: "User not found" }); return; }
    const customerId = await ensureStripeCustomer(user);
    if (!user.stripeCustomerId) { user.stripeCustomerId = customerId; await user.save(); }
    const intent = await stripe().setupIntents.create({ customer: customerId, usage: "off_session", payment_method_types: ["card"] });
    response.json({ clientSecret: intent.client_secret });
  } catch (error) { next(error); }
});

const saveSchema = z.union([
  z.object({ setupIntentId: z.string().startsWith("seti_") }),
  z.object({ testCard: z.string().regex(/^\d{16}$/) }),
  z.object({ stripeTestToken: z.enum(["succeeds", "declines"]) }),
]);

export async function savePaymentMethod(userId: string, input: z.infer<typeof saveSchema>) {
  const user = await User.findById(userId).select("+stripeCustomerId");
  if (!user) throw Object.assign(new Error("User not found"), { status: 404 });
  if ("testCard" in input) {
    if (providerMode === "stripe") throw Object.assign(new Error("Stripe is configured; save a card through Stripe Elements"), { status: 409 });
    const card = SIMULATED_CARDS[input.testCard];
    if (!card) throw Object.assign(new Error("Only the listed Stripe test card numbers are accepted by the simulator"), { status: 422 });
    user.paymentMethod = { provider: "simulated", reference: input.testCard, brand: card.brand, last4: input.testCard.slice(-4), savedAt: new Date() };
  } else {
    if (providerMode !== "stripe") throw Object.assign(new Error("Stripe is not configured"), { status: 409 });
    const customerId = await ensureStripeCustomer(user);
    user.stripeCustomerId = customerId;
    let paymentMethodId: string;
    if ("setupIntentId" in input) {
      const intent = await stripe().setupIntents.retrieve(input.setupIntentId);
      if (intent.customer !== customerId || intent.status !== "succeeded" || typeof intent.payment_method !== "string") {
        throw Object.assign(new Error("Card setup has not completed"), { status: 422 });
      }
      paymentMethodId = intent.payment_method;
    } else {
      // Server-side test token for bots and seeds (Stripe test mode only).
      const attached = await stripe().paymentMethods.attach(STRIPE_TEST_TOKENS[input.stripeTestToken], { customer: customerId });
      paymentMethodId = attached.id;
    }
    const method = await stripe().paymentMethods.retrieve(paymentMethodId);
    user.paymentMethod = { provider: "stripe", reference: paymentMethodId, brand: method.card?.brand ?? "card", last4: method.card?.last4 ?? "0000", savedAt: new Date() };
  }
  await user.save();
  return user.paymentMethod;
}

paymentsRouter.post("/payment-method", requireAuth, requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    const paymentMethod = await savePaymentMethod(request.auth!.userId, saveSchema.parse(request.body));
    response.json({ paymentMethod });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status) { response.status(status).json({ error: (error as Error).message }); return; }
    next(error);
  }
});

paymentsRouter.delete("/payment-method", requireAuth, requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    await User.updateOne({ _id: request.auth!.userId }, { $set: { paymentMethod: null } });
    response.json({ paymentMethod: null });
  } catch (error) { next(error); }
});

// ---- Second-chance offers --------------------------------------------------------------------

paymentsRouter.get("/offers", requireAuth, requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    const offers = await SecondChanceOffer.find({ bidderId: request.auth!.userId }).sort({ createdAt: -1 }).populate("auctionId", "title images").lean();
    response.json({ offers: offers.map((offer) => ({
      id: offer._id.toString(), amount: offer.amount, status: offer.status, expiresAt: offer.expiresAt,
      auction: offer.auctionId ? { id: (offer.auctionId as any)._id.toString(), title: (offer.auctionId as any).title, image: (offer.auctionId as any).images?.[0] ?? null } : null,
    })) });
  } catch (error) { next(error); }
});

paymentsRouter.post("/offers/:offerId/:action", requireAuth, requireRole("bidder"), async (request: AuthRequest, response, next) => {
  try {
    const { offerId, action } = request.params;
    if (!Types.ObjectId.isValid(String(offerId)) || !["accept", "decline"].includes(String(action))) { response.status(404).json({ error: "Offer not found" }); return; }
    const accepted = action === "accept";
    const offer = await SecondChanceOffer.findOneAndUpdate(
      { _id: offerId, bidderId: request.auth!.userId, status: "pending", expiresAt: { $gt: new Date() } },
      { $set: { status: accepted ? "accepted" : "declined", respondedAt: new Date() } },
      { new: true },
    );
    if (!offer) { response.status(409).json({ error: "This offer is no longer available" }); return; }
    await SettlementLog.create({ auctionId: offer.auctionId, step: accepted ? "offer_accepted" : "offer_declined", detail: `Bidder ranked #${offer.rank} ${accepted ? "accepted" : "declined"} the offer.` });
    if (accepted) {
      await enqueue("settle-auction", { auctionId: offer.auctionId.toString(), bidderId: request.auth!.userId, amount: offer.amount, kind: "second_chance" }, { jobId: `settle-${offer.auctionId}-${request.auth!.userId}` });
    } else {
      await enqueue("offer-next", { auctionId: offer.auctionId.toString() }, { jobId: `offer-next-${offer.id}` });
    }
    response.json({ offer: { id: offer.id, status: offer.status } });
  } catch (error) { next(error); }
});

/** Settlement timeline for the seller, the admin, or a bidder involved in it. */
paymentsRouter.get("/auctions/:auctionId/settlement", requireAuth, async (request: AuthRequest, response, next) => {
  try {
    const { auctionId } = request.params;
    if (!Types.ObjectId.isValid(String(auctionId))) { response.status(404).json({ error: "Auction not found" }); return; }
    const auction = await Auction.findById(auctionId).select("sellerId settlementStatus").lean();
    if (!auction) { response.status(404).json({ error: "Auction not found" }); return; }
    const userId = request.auth!.userId;
    const involved = request.auth!.role === "admin" || auction.sellerId.toString() === userId
      || !!(await Payment.exists({ auctionId, bidderId: userId })) || !!(await SecondChanceOffer.exists({ auctionId, bidderId: userId }));
    if (!involved) { response.status(403).json({ error: "Not available" }); return; }
    const [logs, payments, myPayment] = await Promise.all([
      SettlementLog.find({ auctionId }).sort({ createdAt: 1 }).lean(),
      request.auth!.role === "seller" || request.auth!.role === "admin"
        ? Payment.find({ auctionId }).sort({ createdAt: 1 }).lean()
        : Promise.resolve([]),
      request.auth!.role === "bidder"
        ? Payment.findOne({ auctionId, bidderId: userId }).select("kind amount status provider failureReason createdAt").lean()
        : Promise.resolve(null),
    ]);
    response.json({
      settlementStatus: auction.settlementStatus,
      timeline: logs.map((log) => ({ step: log.step, detail: log.detail, at: log.createdAt })),
      payments: payments.map((p) => ({ kind: p.kind, amount: p.amount, status: p.status, provider: p.provider, failureReason: p.failureReason, at: p.createdAt })),
      myPayment: myPayment ? { kind: myPayment.kind, amount: myPayment.amount, status: myPayment.status, provider: myPayment.provider, failureReason: myPayment.failureReason } : null,
    });
  } catch (error) { next(error); }
});

/** Stripe webhook (optional; set STRIPE_WEBHOOK_SECRET and run `stripe listen`). Reconciles payment status. */
export const stripeWebhookHandler = [express.raw({ type: "application/json" }), async (request: express.Request, response: express.Response) => {
  if (providerMode !== "stripe" || !env.stripe.webhookSecret) { response.status(404).json({ error: "Webhook not configured" }); return; }
  let event;
  try {
    event = stripe().webhooks.constructEvent(request.body as Buffer, request.header("stripe-signature") ?? "", env.stripe.webhookSecret);
  } catch {
    response.status(400).json({ error: "Invalid signature" }); return;
  }
  if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
    const intent = event.data.object as { id: string; last_payment_error?: { message?: string } };
    const status = event.type === "payment_intent.succeeded" ? "succeeded" : "failed";
    const payment = await Payment.findOneAndUpdate({ providerReference: intent.id }, { $set: { status, ...(status === "failed" ? { failureReason: intent.last_payment_error?.message ?? "failed" } : {}) } }, { new: true });
    if (payment) await SettlementLog.create({ auctionId: payment.auctionId, step: "webhook", detail: `Stripe confirmed ${event.type} for ${intent.id}.` });
  }
  response.json({ received: true });
}] as const;
