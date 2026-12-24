import "dotenv/config";

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

/** Central, typed configuration. Every tunable lives here so it can be documented in one place. */
export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: num("PORT", 4000),
  instanceId: process.env.INSTANCE_ID ?? "local",
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:8080",
  mongoUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/auction-house?replicaSet=rs0&directConnection=true",
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",

  auction: {
    defaultDurationSeconds: num("AUCTION_DEFAULT_DURATION_SECONDS", 120),
    extensionWindowSeconds: num("AUCTION_EXTENSION_WINDOW_SECONDS", 30),
    extensionSeconds: num("AUCTION_EXTENSION_SECONDS", 30),
    maxExtensions: num("AUCTION_MAX_EXTENSIONS", 5),
  },

  requirePaymentMethod: bool("REQUIRE_PAYMENT_METHOD", true),
  enableDevTools: bool("ENABLE_DEV_TOOLS", true),

  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? "",
    model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
    /** Global cap across both instances so the free tier is not exhausted. */
    requestsPerMinute: num("GEMINI_REQUESTS_PER_MINUTE", 10),
  },

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY ?? "",
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY ?? "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  },

  smtp: {
    host: process.env.SMTP_HOST ?? "127.0.0.1",
    port: num("SMTP_PORT", 1025),
    secure: bool("SMTP_SECURE", false),
    username: process.env.SMTP_USERNAME ?? "",
    password: process.env.SMTP_PASSWORD ?? "",
    from: process.env.MAIL_FROM ?? "Auction House <no-reply@auction.local>",
  },

  settlement: {
    offerTtlSeconds: num("SECOND_CHANCE_OFFER_TTL_SECONDS", 300),
    platformFeePercent: num("PLATFORM_FEE_PERCENT", 10),
  },
};

export function assertServerConfig() {
  if (env.jwtSecret.length < 32) throw new Error("JWT_SECRET must be set to at least 32 characters");
}
