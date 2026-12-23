# AI prompts and output validation

Gemini is called through `backend/src/modules/ai/gemini.client.ts` (JSON mode with a response schema, 1 retry, timeout, shared rate budget, Zod validation). The model is `GEMINI_MODEL` (default `gemini-2.5-flash`, free tier).

## Listing generation + image analysis (`listing.service.ts`)
Sent with 1–4 images (resized client-side to ≤1024 px):
> You are a listing assistant for an online auction house. Analyse the attached item photos and the seller's notes. Rules: Describe only what is visible or stated by the seller. Never invent a brand, maker, age, provenance or authenticity claim. If something is uncertain, say it needs seller confirmation. title: concise, max 80 characters. description: 2 short paragraphs for bidders, factual, with what to verify. category: exactly one of [Watches, Cameras, …]. condition: one of new/excellent/good/fair followed by visible evidence. detectedAttributes: up to 8 observable attributes. similarItemIds: up to 5 ids from the SOLD ITEMS list below most similar to this item. confidence: low/medium/high.  SOLD ITEMS (id | category | title | condition): …  Seller notes: …

Validation: Zod schema (lengths, category enum, ≤10 attributes). The seller must tick "I've reviewed the AI suggestions" before publishing; every field is editable.

## Price suggestion
Not a free-form prompt: the model only *selects comparable ids* above. Ids are validated against the dataset (≥2 valid, else keyword matching). Code computes median of condition-normalised sold prices → start = 60 %, reserve = 85 %, and builds the explanation, which states that the 59-item dataset is illustrative demo data, not market research.

## Auctioneer commentary (`auctioneer.service.ts`, `commentary.ts`)
> You are the live auctioneer for an online auction. Write ONE short, energetic announcement (max 120 characters). Use ONLY the verified facts below. Do not invent bids, bidders, prices, timings or outcomes. If you mention a price, use exactly the verified price formatted like $1,234. Do not mention any other number. Event kind: {kind}. Meaning: {meaning}. Verified facts: {item, price, leader}

Validation (`validateCommentary`, unit-tested): length; any number must equal the verified price (or seconds added); any `Bidder XXXXXX` must equal the verified leader; price must appear for bid events; event claims (sold, unsold, going once/twice, reserve, closed, extended, winner) are allowed only for the matching event kind. Failure → deterministic template. "Going once/twice" and the closing lines are always templated paths when Gemini is unavailable. Stale bid commentary is discarded.

## Fraud analysis
No LLM is used for detection: signals are rules with weights (see DECISIONS.md), so every alert is reproducible and explainable. A model could be added later to *summarise* an alert, but never to decide one.
