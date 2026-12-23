import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/auth.middleware";
import { geminiConfigured } from "./gemini.client";
import { draftListing } from "./listing.service";
import { CATEGORIES } from "./sold-items";
import { env } from "../../config/env";

export const aiRouter = Router();

const imageSchema = z.string().max(3_000_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Images must be JPEG, PNG or WebP data URLs");
const requestSchema = z.object({
  notes: z.string().trim().max(2_000).default(""),
  images: z.array(imageSchema).max(4).default([]),
}).refine((value) => value.images.length > 0 || value.notes.length >= 10, "Add at least one photo or ten characters of notes");

aiRouter.get("/status", (_request, response) => {
  response.json({ geminiConfigured: geminiConfigured(), model: geminiConfigured() ? env.gemini.model : null, categories: CATEGORIES });
});

aiRouter.post("/listing-draft", requireAuth, requireRole("seller"), async (request, response, next) => {
  try {
    const input = requestSchema.parse(request.body);
    const images = input.images.map((url) => {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(url)!;
      return { mimeType: match[1]!, data: match[2]! };
    });
    const result = await draftListing({ notes: input.notes, images });
    response.json({
      ...result,
      reviewRequired: true,
      label: result.source === "gemini"
        ? `AI draft by Gemini (${env.gemini.model}). Review and edit every field before publishing.`
        : `Demo draft: Gemini unavailable (${result.fallbackReason}). Photos were not analysed. Review and edit every field before publishing.`,
    });
  } catch (error) { next(error); }
});
