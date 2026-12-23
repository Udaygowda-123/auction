import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { createAuction } from "../auctions/auction.routes";
import { serializeAuction } from "../auctions/auction.serializer";
import { issueToken, requireAuth, requireRole, type AuthRequest } from "../auth/auth.middleware";
import { runFraudSimulation } from "../fraud/fraud-simulation";
import { providerMode, SIMULATED_CARDS } from "../payments/payment.provider";
import { savePaymentMethod } from "../payments/payments.routes";
import { User } from "../users/user.model";

/** Development and test tooling. Disabled unless ENABLE_DEV_TOOLS=true. */
export const devRouter = Router();
devRouter.use((_request, response, next) => {
  if (!env.enableDevTools) { response.status(404).json({ error: "Dev tools are disabled" }); return; }
  next();
});

const DEMO_LOTS = [
  { title: "Vintage Omega Seamaster, 1960s", category: "Watches", startingPrice: 900, reserve: 1_400, image: "https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=1200&q=80", description: "Automatic movement, recently serviced. Light wear on the case consistent with age. Original crown." },
  { title: "Leica M6 rangefinder with 35mm lens", category: "Cameras", startingPrice: 2_500, reserve: 3_200, image: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80", description: "Classic 35mm film rangefinder in black. Meter works, clean viewfinder, smooth shutter at all speeds." },
  { title: "Fender Stratocaster, sunburst", category: "Musical Instruments", startingPrice: 700, reserve: 1_000, image: "https://images.unsplash.com/photo-1564186763535-ebb21ef5277f?auto=format&fit=crop&w=1200&q=80", description: "Three-tone sunburst, maple neck. Plays well with low action. Minor buckle rash on the back." },
];

/** Seller: create a short auction instantly for testing (default 2 minutes). */
devRouter.post("/demo-auction", requireAuth, requireRole("seller"), async (request: AuthRequest, response, next) => {
  try {
    const input = z.object({ durationSeconds: z.number().int().min(30).max(3600).default(120), withReserve: z.boolean().default(true), startingPrice: z.number().int().min(1).optional(), reservePrice: z.number().int().min(1).nullable().optional(), title: z.string().optional() }).parse(request.body ?? {});
    const lot = DEMO_LOTS[Math.floor(Math.random() * DEMO_LOTS.length)]!;
    const startingPrice = input.startingPrice ?? lot.startingPrice;
    const auction = await createAuction(request.auth!.userId, {
      title: input.title ?? `${lot.title} (demo)`, description: lot.description, category: lot.category, condition: "good", images: [lot.image],
      startingPrice, reservePrice: input.reservePrice !== undefined ? input.reservePrice : input.withReserve ? Math.max(startingPrice, lot.reserve) : null,
      durationSeconds: input.durationSeconds, aiGenerated: false,
    });
    response.status(201).json({ auction: serializeAuction(auction.toObject(), { privileged: true }) });
  } catch (error) { next(error); }
});

/** Admin: create (or reuse) N bot bidder accounts with a saved test card; returns their tokens. */
devRouter.post("/bot-users", requireAuth, requireRole("admin"), async (request, response, next) => {
  try {
    const { count, prefix, declineEvery } = z.object({ count: z.number().int().min(1).max(1000), prefix: z.string().regex(/^[a-z0-9-]+$/).default("bot"), declineEvery: z.number().int().min(0).default(0) }).parse(request.body);
    const passwordHash = await bcrypt.hash("bot-password-not-used", 4);
    const succeeds = Object.keys(SIMULATED_CARDS)[0]!;
    const emails = Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}@bots.local`);
    const existing = await User.find({ email: { $in: emails } }).lean();
    const known = new Set(existing.map((u) => u.email));
    const missing = emails.filter((email) => !known.has(email));
    if (missing.length) {
      await User.insertMany(missing.map((email) => ({
        name: email.split("@")[0], email, passwordHash, role: "bidder", isBot: true, signupIp: `10.99.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        ...(providerMode === "simulated" ? { paymentMethod: { provider: "simulated", reference: succeeds, brand: "visa", last4: succeeds.slice(-4) } } : {}),
      })), { ordered: false });
    }
    const users = await User.find({ email: { $in: emails } }).lean();
    if (providerMode === "stripe") {
      for (const user of users) if (!user.paymentMethod) await savePaymentMethod(user._id.toString(), { stripeTestToken: "succeeds" });
    }
    response.json({ bots: users.map((u, i) => ({ id: u._id.toString(), email: u.email, token: issueToken(u._id.toString(), "bidder"), declines: declineEvery > 0 && (i + 1) % declineEvery === 0 })) });
  } catch (error) { next(error); }
});

/** Admin: run the fraud simulation and return the measured report. */
devRouter.post("/fraud-simulation", requireAuth, requireRole("admin"), async (request, response, next) => {
  try {
    const { seed, auctions } = z.object({ seed: z.number().int().default(42), auctions: z.number().int().min(5).max(200).default(40) }).parse(request.body ?? {});
    response.json({ report: await runFraudSimulation({ seed, auctions }) });
  } catch (error) { next(error); }
});
