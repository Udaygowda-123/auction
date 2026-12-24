# BidLive — AI-powered live auction house

Real-time auctions with automatic (proxy) bidding, anti-sniping, reserve prices, an AI listing assistant, a live AI auctioneer, fraud detection, Stripe-style payments with next-bidder fallback, and post-auction automation. Everything runs locally on free tools.

## Quick start

```sh
cp .env.example .env        # optional: add GEMINI_API_KEY (free tier) and Stripe TEST keys
docker compose up --build   # first build takes a few minutes
```

| What | URL |
|---|---|
| **App** (everything goes through Nginx) | http://localhost:8080 |
| Emails (Mailpit) | http://localhost:8025 |
| Demo guide with step-by-step scripts | http://localhost:8080/guide |

Services: Nginx → **2 backend instances** (`backend1`, `backend2`) → MongoDB (single-node replica set, needed for transactions) + Redis; a **worker** (BullMQ) for automation; the Next.js app; Mailpit. The `seed` service loads demo data automatically.

**Demo accounts** (password `demo1234`, or use the one-click buttons on `/login`):

| Account | Role | Notes |
|---|---|---|
| bidder@auction.local | bidder | Alex: card saved |
| bidder2@auction.local | bidder | Priya: card saved |
| bidder3@auction.local | bidder | Sam: card that **declines** (tests the fallback) |
| seller@auction.local | seller | clean workspace for creating listings |
| demo-seller@auction.local | seller | owns the seeded marketplace examples |
| admin@auction.local | admin | fraud alerts, users, bids |

Without keys the app still works: AI features use clearly labelled demo fallbacks (never presented as Gemini) and payments use a labelled simulator with Stripe's published test card numbers.

**Demo auctions run out.** Seeded lots last 2 minutes up to 1 day. They belong to `demo-seller@auction.local`, keeping `seller@auction.local` clear for your own listings. Before a demo run `npm run demo:reset`: it deletes the old lots (and their bids, payments, alerts), keeps users and saved cards, and creates fresh live and upcoming auctions. (`npm run seed:reset` wipes everything, users included.)

## Screenshots

| | |
|---|---|
| ![Landing](docs/screenshots/01-landing.png) | ![Auction room](docs/screenshots/03-room.png) |
| ![Create listing with AI](docs/screenshots/07-new-listing.png) | ![Admin fraud alerts](docs/screenshots/08-admin.png) |

## Configuration (`.env`)

`AUCTION_DEFAULT_DURATION_SECONDS` (default **120**: a full auction in 2 minutes), `AUCTION_EXTENSION_WINDOW_SECONDS` (30), `AUCTION_EXTENSION_SECONDS` (30), `AUCTION_MAX_EXTENSIONS` (5), `GEMINI_API_KEY`, `GEMINI_MODEL`, `STRIPE_SECRET_KEY` (`sk_test_…`), `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `SECOND_CHANCE_OFFER_TTL_SECONDS`, `PLATFORM_FEE_PERCENT`, `ENABLE_DEV_TOOLS`. See `.env.example`. Bid increments live in one file: `backend/src/modules/auctions/auction.rules.ts`.

## Test commands

```sh
npm test                                         # 55 unit tests (bid engine, rules, commentary validator, fraud rules, pricing)
npm run demo:auction -- --duration=120           # create a live demo auction and print its link
npm run bots -- --auction=<id> --count=20 --duration=90 --lastSecond   # bidder bots
npm run loadtest -- --bidders=200 --duration=60 --reserve=1500          # 200 bidders, self-verifying
npm run clock-test                               # ±2 min device clocks still show the same countdown
npm run fraud-test                               # planted shill bidders: caught vs false alarms
```
Bots accept `--count --duration --minDelay --maxDelay --maxBidders (share using max bids) --lastSecond --seed` and several auctions at once (`--auction=id1,id2`). In the UI, the **clock check** panel at the bottom of an auction room shifts that browser's clock by ±2 minutes.

## Measured results (this machine, 2 backends behind Nginx, Docker)

**Load test** (`npm run loadtest -- --bidders=200 --duration=60 --reserve=1500`), every check is computed from persisted database records, not from the script's own counters:

| | |
|---|---|
| Requests sent | 720 (600 unique + 120 duplicate retries with the same idempotency key) |
| Served by | backend1: 359, backend2: 361 |
| 5xx / network errors | 0 |
| Persisted outcomes for unique requests | 600 / 600 (22 accepted, 578 rejected as too low/outbid), none lost |
| Duplicate retries | 120 returned the original result, 0 extra bids |
| Public bids persisted | 22 |
| Auction closures | exactly 1 `auction.closed` event |
| Winner | exactly one, the bidder of the last accepted bid |
| Final price | $2,940 = highest persisted bid |

A second run with an unreachable reserve ($3,000) correctly ended **unsold with no winner**. Most requests are rejected by design: 200 people bid at the same instant against a price that rises with every accepted bid.

**Clock test**: clients with device clocks −2 min / correct / +2 min compute countdowns 240.0 s apart naively, but only **42 ms** apart after offset sync.

**Fraud detection** (`npm run fraud-test`, seed 42: 40 simulated auctions, 876 bids, 40 honest bidders including shared-household IPs, snipers and a loyal customer; 8 planted fraudsters):
caught **7 / 8**, **0 false alarms**, precision 100 %, recall 87.5 %. Missed: one rapid-fire bot (it never reached the 10-bids-in-60-seconds threshold in its auctions). This measures the rules on synthetic data only, not real-world performance.

**Payment fallback** (manual run): Sam (declining card) won at $130 → charge failed → Alex (2nd highest, $120) received a second-chance offer → accepted → charged $120 → invoice and payout emails in Mailpit.

## Features and where to see them

- **Real-time bidding, many auctions at once**: Socket.IO rooms over the Redis adapter, so events reach clients on either instance.
- **Bid increments by price range**, **automatic maximum bidding** (two competing maxima, ties to the earlier maximum, own-bid prevention), **anti-sniping** (bid in the last 30 s adds 30 s, capped), **reserve price** (public sees only "met / not met").
- **Server-authoritative countdown**: NTP-style offset estimation, re-synced every 30 s.
- **AI listing assistant** (`/dashboard/seller/new`): photos → Gemini → title, description, category, condition, attributes → price suggested from a seeded dataset of 59 sold items (illustrative, labelled as not real market research). Seller must review before publishing.
- **AI auctioneer**: facts come only from committed auction events; Gemini lines pass a validator (price, bidder and claims must match) or a deterministic template is used.
- **Fraud detection**: weighted, explainable signals with an alert threshold; admin can dismiss, mark suspicious, suspend, investigate and cancel bids.
- **Payments**: save a card (Stripe SetupIntent, or simulated test cards), charge the winner off-session, fall back to the next-highest bidder, idempotent charges.
- **Automation** (BullMQ worker): winner email, invoice, seller payout summary, payment-failed email, second-chance offer, relist suggestion for unsold items.

## API overview

`POST /api/auth/register|login`, `GET /api/auth/me` · `GET /api/auctions`, `GET /api/auctions/:id`, `/bids`, `/commentary` · `POST /api/auctions` (seller), `PATCH /:id`, `POST /:id/cancel`, `POST /:id/relist` · `POST /api/auctions/:id/bids` and `/max-bid` (bidder, `Idempotency-Key` header) · `GET /api/me/bids|won|watchlist|selling` · `POST /api/ai/listing-draft` · `GET /api/payments/config`, `POST /payment-method`, `GET /offers`, `POST /offers/:id/accept|decline` · `GET/PATCH /api/admin/…` (fraud alerts, users, auctions, bid cancellation, audit) · `GET /api/time` · `/api/dev/…` (demo auctions, bots, fraud simulation; `ENABLE_DEV_TOOLS`).
Socket events: `bid.accepted`, `auction.started`, `auction.closed`, `auction.updated`, `auctioneer`.

## What remains before a public launch

The local demo is ready. Treat these as launch tasks, in this order:

1. **Keep payments in Stripe test mode while integrating.** Add `sk_test_…` and `pk_test_…` to `.env`, restart with `npm run up`, then save a card from the bidder dashboard and test a successful payment, a declined card, and accepting a second-chance offer. The app falls back to its labelled simulator when no test secret is configured.
2. **Verify Stripe webhooks locally.** Install the Stripe CLI, run `stripe listen --forward-to localhost:8080/api/payments/webhook`, put its printed `whsec_…` value in `.env` as `STRIPE_WEBHOOK_SECRET`, restart, and check that payment status events appear in the settlement timeline. Use only test-mode credentials.
3. **Configure a real mail provider for a hosted environment.** Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `MAIL_FROM` in `.env`; verify winner, seller, failure, and offer emails arrive. Mailpit is only the local inbox at http://localhost:8025.
4. **Add email verification and password recovery** before allowing public accounts. The current local registration flow signs users in immediately.
5. **Prepare production infrastructure:** managed MongoDB with backups and replica-set support, managed Redis, a secret manager, HTTPS/TLS, domain and CORS settings, monitoring, and a deployment pipeline. The current Compose setup is a local demo and has one Mongo node.
6. **Run end-to-end checks on the deployed staging app:** bidder card entry, Stripe webhook delivery, failed-payment fallback, seller settlement view, admin controls, reconnect behavior, and email delivery. Review fraud rules on independent data before relying on them for real accounts.

Login and registration now use a shared Redis throttle across backend instances. Login is limited per IP and normalized email; registration is limited per IP. If Redis is unavailable, these auth routes return 503 until it recovers.

## Known limitations

- Single MongoDB node (replica set of one): enough for transactions, not for high availability.
- No TLS or email verification; auth is still demo-grade. Login and registration have a shared Redis request throttle, but it is an abuse guard rather than a complete account security system.
- The simulator replaces Stripe when no test key is present. With Stripe **test** keys I ran the winner charge end to end (a real PaymentIntent succeeded; a declining test card triggered the next-bidder offer). I did **not** exercise the browser card form (Stripe Elements), the webhook, or accepting the Stripe-backed second-chance offer, so treat those as untested.
- Live Gemini was checked on one real watch photo (valid draft, comparables, price) and on real auctioneer lines (`unsold` lines came from Gemini and passed the validator). During rapid bidding most AI lines are intentionally dropped because a newer bid arrives before the model replies, so you will mostly see template lines in busy rooms. Gemini sometimes shortens an item title; the validator accepts model numbers from the title ("M6") but nothing else numeric.
- Fraud rules were tuned on and measured against the same synthetic generator, so the reported numbers are optimistic.
- n8n was not used; automation is a BullMQ worker (`automation/workflows/README.md`).
