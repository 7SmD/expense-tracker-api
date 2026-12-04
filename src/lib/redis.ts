import "dotenv/config";
import { createClient } from "redis";
import { requireEnv } from "./env.js";

export const redis = createClient({ url: requireEnv("REDIS_URL") });

redis.on("error", (error) => {
  console.error("Redis error:", error);
});

export async function connectRedis(): Promise<void> {
  if (!redis.isOpen) {
    await redis.connect();
  }
}
