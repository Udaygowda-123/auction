# Post-auction automation workflow

Implemented as a BullMQ worker (`backend/src/worker.ts`, handlers in `backend/src/modules/payments/settlement.service.ts`) rather than n8n: it needs transactional guarantees with the database, which a visual workflow tool would only call back into.

```
auction closes (API instance, exactly once) ──► job auction-closed (jobId = auction id)
   ├─ SOLD  ─► email winner + seller "sold"  ─► job settle-auction
   │             ├─ charge OK  ─► mark paid ─► email invoice (buyer) + payout summary (seller, fee deducted)
   │             └─ charge FAILED ─► email buyer ─► offer to next-highest eligible bidder
   │                                    ├─ accepted ─► settle-auction (second_chance) ─► same success/failure path
   │                                    ├─ declined / expired (delayed job) ─► next bidder
   │                                    └─ nobody left ─► settlement failed ─► relist suggestion to seller
   └─ UNSOLD ─► relist suggestion email (data-driven new starting price)
```
Guarantees: deterministic job ids (no duplicate runs), unique (auction, bidder) payment row + provider idempotency key (no double charge), retries with exponential backoff, a recovery sweep for auctions closed but never enqueued. Watch emails at http://localhost:8025.
