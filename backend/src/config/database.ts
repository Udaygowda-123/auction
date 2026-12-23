import mongoose from "mongoose";
import { env } from "./env";

export async function connectDatabase(uri = env.mongoUri): Promise<void> {
  // Retry for a while: in Docker the replica set may still be electing a primary.
  let lastError: unknown;
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
      return;
    } catch (error) {
      lastError = error;
      console.warn(`MongoDB not ready (attempt ${attempt}/30)`);
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
  throw lastError;
}
