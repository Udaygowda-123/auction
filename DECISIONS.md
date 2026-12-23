# Key technical decisions

## Stack choices
- **MongoDB (replica set)**: flexible documents for auctions/events, and multi-document **transactions**, which let one bid atomically update the auction, write bid rows, store the private maximum, write the outbox event and log the request. Considered Postgres (stronger constraints, but no real need for joins here) and Redis-only state (fast but not durable). A one-node replica set is enough for transactions locally.
- **Redis**: (1) Socket.IO adapter so rooms span both instances, (2) per-auction lock, (3) rate limits and cooldowns (AI budget, auctioneer), (4) BullMQ queue. Redis is never the source of truth.
- **Two backend instances behind Nginx**: required to prove bids are correct when requests land on different processes. WebSocket-only transport avoids sticky sessions.

## Bid consistency (the core problem)
Per bid: (1) look up `(bidder, idempotencyKey)`: a retry returns the stored outcome; (2) take a **Redis lock per auction** so one bid is evaluated at a time while other auctions proceed in parallel; (3) in a **MongoDB transaction** read the auction, run the pure bid engine, and write with a conditional update `{_id, version, status: live, endTime > now}` that increments `version`. The version is a fence: even if a lock expires mid-request, a stale writer cannot commit. Every request, accepted or rejected, is persisted in `BidRequest` under a unique `(bidder, key)` index, so "no lost bids" is checkable: sent == persisted.
- *Alternatives*: optimistic concurrency only (correct, but under 200 simultaneous bidders most attempts retry and waste work); a single-writer queue per auction (clean, but needs sharding logic and a failover story); lock only (unsafe if a lock expires). Lock **plus** version fence gives throughput and safety.
- Bids on a single auction are serialised on purpose: auction order *is* the product. The load test shows 720 requests with zero errors.
- The server stamps `now` inside the transaction; clients never supply time, price or status.

## Pure bid engine
All proxy-bidding, increment, reserve and anti-sniping logic is a side-effect-free function (`bid-engine.ts`) tested with unit and 300 randomised sequences (price never decreases, price ≤ leader's maximum, leader holds the highest maximum, private maximums never appear in public records). Rules: leader = highest maximum, ties to the earlier maximum (stored as `priority = auction version at set time`, kept when the amount is not raised); price = runner-up maximum + one increment, capped at the leader's maximum; if the leader's maximum covers the reserve the price rises to the reserve. A manual bid is a firm public bid at exactly that amount and also raises the bidder's maximum.

## Anti-sniping and closure
A public price change within the last 30 s extends the end by 30 s, at most `maximumExtensions` times; the check uses the same atomic update, so concurrent bids cannot double-extend. Closure is a transaction conditioned on `version`, `status` and `endTime <= now` under the same lock, so a bid and a closure cannot both win and two instances cannot both close: exactly one `auction.closed` event exists (checked by the load test). A Redis lease elects one lifecycle ticker, but correctness never depends on it.

## Real-time delivery: transactional outbox
Events are written in the same transaction as the state change, then published by whichever instance claims them (`findOneAndUpdate` with a lease) through the Redis adapter. An accepted bid can never lack its event. Delivery is at-least-once; clients de-duplicate by `seq` and re-fetch the snapshot on every reconnect.

## Countdown
Client offset = server time − midpoint of request round trip (best of 4 samples, re-synced every 30 s). A dev switch shifts the device clock ±2 minutes; the clock test shows 240 s spread naively vs 42 ms synced.

## AI
- **Gemini isolated in one client** with timeouts, one retry, a shared per-minute budget (Redis), Zod validation and a labelled fallback. No key → clearly labelled demo output, never presented as Gemini.
- **Listing**: the model drafts text and *chooses similar sold-item ids from the seeded dataset*; the price arithmetic (median, condition factor, 60 % start / 85 % reserve) is deterministic code, so the model cannot invent a price.
- **Auctioneer never invents events**: the model sees only verified facts from a committed event (price, label of the leader, kind). Its single line must pass `validateCommentary`: every number must be the verified price (or seconds added), every bidder label must be the verified one, claims such as "sold", "going once", "reserve met", "extended" are allowed only for the matching event kind. Otherwise a deterministic template is used. Bid commentary is dropped if a newer bid superseded it. Cooldowns limit it to 1 line / 3 s and 1 model call / 8 s per auction.
- *Alternative*: letting the model write freely and post-filtering: rejected; validate-then-template is stricter.

## Fraud detection
Rules produce weighted signals (seller-linked signup IP 45, seller concentration 25, never wins for that seller 15, minimum-increment price pushing 20, early exit 10, ≥10 bids/min 40–60, linked bidders 30, alternation 20, last-second 15); an alert needs a **score ≥ 50**, so one benign oddity (shared household IP, a bidding war, a loyal customer) never triggers it. Each alert stores category, score, signals with evidence and a plain-English explanation; a human reviews it. *Alternative*: an ML anomaly model; rejected because explainability and a lack of labelled data matter more here. Weakness: weights were set by hand and evaluated on the same synthetic generator that was written alongside the rules.

## Payments and automation
Provider abstraction: Stripe test mode (SetupIntent → saved PaymentMethod → off-session PaymentIntent with idempotency key) or a labelled simulator using Stripe's test card numbers. `Payment` has a unique `(auction, bidder)` index, so retried jobs cannot double-charge. Fallback offers go to the next-highest eligible bidder by highest accepted bid (skipping suspended users and bids below the reserve), with a delayed expiry job. BullMQ was chosen over n8n because every step must be transactional with MongoDB; emails are separate jobs so an SMTP failure never repeats a charge.

## Privacy
All auction output goes through one serializer. Public output has no reserve value, leader identity or maximums; bidders appear as hashed labels (`Bidder 3F14F3`). A bidder can see only their own maximum; seller and admin also see the reserve; only admins see identities (bid investigation). Mongoose projections exclude `reservePrice`, `highestBidderId`, `maximumAmount` by default.

## Trade-offs and limits
Per-auction serialisation caps throughput of one hot auction (fine for the target of hundreds of bidders; sharding by auction scales out). Single-node MongoDB, no TLS, demo auth. Auction listing is polled and socket-refreshed rather than paginated by cursor. Stripe live behaviour was not exercised here.
