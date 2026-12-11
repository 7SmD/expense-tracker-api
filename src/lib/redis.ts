import "dotenv/config";
import { createClient } from "redis";

const url = process.env["REDIS_URL"];
export const redis = url
  ? createClient({ url, disableOfflineQueue: true })
  : null;

redis?.on("error", (error) => {
  console.error("Redis error:", error);
});

redis?.on("ready", () => {
  console.log("Redis: ready");
});

export function redisReady(): boolean {
  return redis !== null && redis.isReady;
}

export async function connectRedis(): Promise<boolean> {
  if (!redis) {
    return false;
  }
  if (!redis.isOpen) {
    await redis.connect();
  }
  return true;
}
