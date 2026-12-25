# Technical decisions

The hardest part of this project was keeping bids correct while two API instances handled requests at the same time. I chose the rest of the design around that problem and around being able to run the whole demo on one laptop.

## Data and service layout

I use MongoDB as the source of truth. A bid changes several records: the auction, bid history, a bidder's private maximum, the request outcome, and an event for other clients. MongoDB transactions let those changes commit together. A one-node replica set is enough for the local demo, though it is not highly available. I considered Postgres, which would offer stronger relational constraints, but this app does not need much joining. Redis alone would be fast but would not be a good durable record of auction results.

Both Express API instances use Redis for a few shared tasks: Socket.IO event delivery, short-lived locks, rate limits, and BullMQ jobs. Redis helps coordinate the servers, but MongoDB remains authoritative. Nginx routes API and WebSocket traffic to either instance. The browser uses WebSockets for Socket.IO, so the load balancer does not need sticky sessions.

## Bid ordering and retries

For each bid, the API first checks the `(bidder, idempotencyKey)` pair. If it has already handled that request, it returns the saved result. A unique MongoDB index protects this even when identical retries arrive at both instances at once.

The API then takes a Redis lock for that auction. This serializes bids on the same auction while allowing bids on different auctions to proceed independently. Inside a MongoDB transaction, the bid engine evaluates the request and the API updates the auction using its current version. That version check is a second guard: if a Redis lock expires while work is in progress, a stale update cannot overwrite a newer one. The transaction saves accepted and rejected outcomes, so the load test can compare requests sent with outcomes persisted.

I considered using optimistic concurrency without a lock. That is safe, but a burst of bids on one auction would cause many retries. A single-writer queue per auction was another option, but it adds routing and failover work. A lock by itself is not enough because it can expire. The lock plus the MongoDB version check was a simpler fit for this demo.

The bid rules live in a side-effect-free function in `bid-engine.ts`. The leader is the bidder with the highest maximum; if maximums tie, the earlier one keeps the lead. The public price follows the runner-up maximum plus one increment, bounded by the leader's maximum. If that maximum reaches the reserve, the price can rise to the reserve. Manual bids are firm public bids. Keeping these rules in one function made them easier to test, including with 300 randomized sequences.

Those tests also check the useful invariants: the public price does not go backwards, it does not pass the leader's maximum, and a private maximum is not exposed in public auction data. The client can ask to bid a certain amount, but the API decides whether that bid is valid and sets the resulting price and auction state using server time.

## Auction ending and live updates

A price-changing bid in the final 30 seconds adds 30 seconds, up to the auction's configured extension limit. The extension is part of the same conditional database update as the bid, so two simultaneous bids cannot both extend from the same old state.

Closing an auction uses the same lock and a version check. The close transaction records the result and one `auction.closed` event. A Redis lease elects one lifecycle ticker to do periodic work, but correctness does not depend on that ticker being the only process that notices an auction ending.

The event is written to a transactional outbox in MongoDB along with the auction change. An instance claims the outbox record and publishes it through the Socket.IO Redis adapter. That way a committed bid has a corresponding event to publish, even if the API process fails between the database commit and the publish. Delivery can happen more than once, so clients track event sequence numbers and reload the auction snapshot after reconnecting.

## Countdown

The browser estimates the server clock using the server time and the midpoint of each request's round trip. It takes the best of four samples and re-syncs every 30 seconds. The developer control shifts only the browser's simulated clock. In the clock test, the naive countdowns differed by 240 seconds across clocks shifted by two minutes; the synced countdowns differed by 42 milliseconds.

## AI features

Gemini calls go through one client with a timeout, one retry, a Redis-backed request budget, and schema validation. If Gemini is unavailable or no key is configured, the app shows a demo fallback and labels it as such.

For listing drafts, Gemini writes the text and selects comparable items from the seeded sold-item dataset. The app calculates the price from those records in code; the model does not choose the final price. The current starting-price and reserve-price factors are 60% and 85% of the calculated estimate.

The auctioneer receives facts from committed auction events, not unverified client input. Its line is checked against the event's price, bidder label, and type. If the line makes a claim that does not fit the event, the app uses a deterministic template instead. It also drops a response if a newer bid arrived while Gemini was generating it. This is stricter than letting the model write freely and trying to clean up the result afterwards.

## Fraud checks

Fraud alerts use weighted, explainable signals such as seller-linked accounts, repeated price pushing, coordinated bidding, and unusually rapid bids. An alert needs a score of at least 50, and each alert records its evidence and a plain-English explanation for an admin to review. I considered an anomaly-detection model, but there is no labelled real-world dataset here, and admins need to understand why an account was flagged.

The weights were tuned and measured against the same synthetic generator. The reported result is useful for checking the demo rules, but it is optimistic and should not be treated as real-world fraud performance.

## Payments and background work

Payments use either Stripe test mode or a labelled simulator. Settlement jobs use a stable idempotency key, and MongoDB has a unique `(auction, bidder)` payment index to prevent a retry from charging twice. If a winner's payment fails, the service offers the item to the next eligible bidder, skipping suspended bidders and bids below the reserve. A delayed BullMQ job expires offers.

I chose BullMQ over n8n because settlement and fallback are closely tied to the auction's MongoDB state, and the worker needs code-level retries and idempotency. Redis was already part of the stack. Email delivery is queued separately, so an SMTP outage does not cause a payment to be charged again.

## Privacy and limits

Auction responses go through one serializer. Public responses omit the reserve, bidder identities, and private maximums. Bidders can see their own maximum; sellers and admins can see the reserve; only admins can see identities during an investigation.

The per-auction lock means one very busy auction is processed in order and has a throughput limit. That is intentional for this demo's target of hundreds of simultaneous bidders; if one auction needed more throughput, auctions could be partitioned across workers. The local setup also uses one MongoDB replica-set member, demo-grade authentication, and no TLS. The Stripe test charge was exercised end to end, but I did not test the browser card form, webhook delivery, or accepting a Stripe-backed second-chance offer.
