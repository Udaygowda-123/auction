import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { env } from "./config/env";
import { adminRouter } from "./modules/admin/admin.routes";
import { aiRouter } from "./modules/ai/ai.routes";
import { auctionRouter } from "./modules/auctions/auction.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { devRouter } from "./modules/dev/dev.routes";
import { paymentsRouter, stripeWebhookHandler } from "./modules/payments/payments.routes";
import { meRouter } from "./modules/users/me.routes";

export const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");
app.use(cors({ origin: env.frontendUrl.split(","), exposedHeaders: ["X-Served-By"] }));
app.use((_request, response, next) => { response.setHeader("X-Served-By", env.instanceId); next(); });

// Stripe needs the raw body for signature verification, so it is mounted before express.json().
app.post("/api/payments/webhook", ...stripeWebhookHandler);
app.use(express.json({ limit: "15mb" }));

app.get("/health", (_request, response) => { response.json({ status: "ok", instance: env.instanceId }); });
app.get("/api/health", (_request, response) => { response.json({ status: "ok", instance: env.instanceId }); });
/** Server clock for client offset estimation (countdowns never trust the device clock). */
app.get("/api/time", (_request, response) => { response.json({ serverTime: new Date().toISOString(), instance: env.instanceId }); });

app.use("/api/auth", authRouter);
app.use("/api/auctions", auctionRouter);
app.use("/api/me", meRouter);
app.use("/api/ai", aiRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/dev", devRouter);
app.use("/api", (_request, response) => { response.status(404).json({ error: "Not found" }); });

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ZodError) {
    response.status(400).json({ error: "Invalid request", details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) });
    return;
  }
  if (error?.type === "entity.too.large") { response.status(413).json({ error: "Upload is too large" }); return; }
  if (error && typeof error === "object" && "code" in error && error.code === 11000) { response.status(409).json({ error: "A record with these details already exists" }); return; }
  console.error("Request failed", error);
  response.status(500).json({ error: "Internal server error" });
};
app.use(errorHandler);
