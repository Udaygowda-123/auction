import { z } from "zod";
import { suggestPrice, type PriceSuggestion } from "./comparables";
import { generateJson, type GeminiPart } from "./gemini.client";
import { CATEGORIES, SOLD_ITEMS } from "./sold-items";

export const listingDraftSchema = z.object({
  title: z.string().trim().min(4).max(120),
  description: z.string().trim().min(20).max(2_000),
  category: z.enum(CATEGORIES),
  condition: z.string().trim().min(3).max(200),
  detectedAttributes: z.array(z.string().trim().min(1).max(80)).max(10),
  similarItemIds: z.array(z.string().max(10)).max(5).default([]),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
});
export type ListingDraft = z.infer<typeof listingDraftSchema>;

const responseSchema = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    description: { type: "STRING" },
    category: { type: "STRING", enum: [...CATEGORIES] },
    condition: { type: "STRING" },
    detectedAttributes: { type: "ARRAY", items: { type: "STRING" } },
    similarItemIds: { type: "ARRAY", items: { type: "STRING" } },
    confidence: { type: "STRING", enum: ["low", "medium", "high"] },
  },
  required: ["title", "description", "category", "condition", "detectedAttributes", "similarItemIds", "confidence"],
};

export function buildListingPrompt(notes: string): string {
  const catalog = SOLD_ITEMS.map((item) => `${item.id} | ${item.category} | ${item.title} | ${item.condition}`).join("\n");
  return [
    "You are a listing assistant for an online auction house. Analyse the attached item photos and the seller's notes.",
    "Rules:",
    "- Describe only what is visible or stated by the seller. Never invent a brand, maker, age, provenance or authenticity claim.",
    "- If something is uncertain, say it needs seller confirmation (e.g. 'appears to be', 'seller to confirm').",
    "- title: concise and specific, max 80 characters.",
    "- description: 2 short paragraphs for bidders, factual, with what to verify.",
    `- category: exactly one of ${CATEGORIES.join(", ")}.`,
    "- condition: one of new / excellent / good / fair, followed by visible evidence (e.g. 'good - light scratches on case').",
    "- detectedAttributes: up to 8 short observable attributes (material, colour, model markings, accessories).",
    "- similarItemIds: up to 5 ids from the SOLD ITEMS list below that are most similar to this item (same category if possible). Use only ids from the list.",
    "- confidence: how confident you are in the identification.",
    "",
    "SOLD ITEMS (id | category | title | condition):",
    catalog,
    "",
    `Seller notes: ${notes || "(none provided)"}`,
  ].join("\n");
}

/** Offline fallback when Gemini is not configured or unavailable. Clearly labelled as a demo draft. */
function demoDraft(notes: string): ListingDraft {
  const text = notes.toLowerCase();
  const guess = CATEGORIES.find((category) => SOLD_ITEMS.some((item) => item.category === category && item.keywords.some((k) => text.includes(k)))) ?? "Other";
  const firstSentence = notes.split(/[.!?\n]/)[0]?.trim() ?? "";
  return {
    title: firstSentence.length >= 4 ? firstSentence.slice(0, 80) : "Untitled item (edit me)",
    description: `${notes.trim() || "Describe the item here."}\n\nDemo draft generated without AI image analysis. Please add maker, model, dimensions, materials and an honest condition report before publishing.`,
    category: guess,
    condition: "good - not verified, please inspect and update",
    detectedAttributes: notes ? ["From seller notes (not verified)"] : [],
    similarItemIds: [],
    confidence: "low",
  };
}

export async function draftListing(input: { notes: string; images: Array<{ mimeType: string; data: string }> }): Promise<{
  draft: ListingDraft;
  pricing: PriceSuggestion;
  source: "gemini" | "demo";
  fallbackReason?: string;
}> {
  const parts: GeminiPart[] = input.images.map((image) => ({ inlineData: image }));
  const result = await generateJson({ prompt: buildListingPrompt(input.notes), schema: listingDraftSchema, responseSchema, images: parts, timeoutMs: 25_000, maxOutputTokens: 1_500 });
  const draft = result.ok ? result.data : demoDraft(input.notes);
  const pricing = suggestPrice({
    category: draft.category,
    title: draft.title,
    attributes: draft.detectedAttributes,
    condition: draft.condition,
    aiSelectedIds: result.ok ? draft.similarItemIds : undefined,
  });
  return { draft, pricing, source: result.ok ? "gemini" : "demo", fallbackReason: result.ok ? undefined : result.reason };
}
