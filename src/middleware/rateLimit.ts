import type { NextFunction, Request, Response } from "express";
import { hit } from "../lib/memoryCounter.js";
import { redis, redisReady } from "../lib/redis.js";

const WINDOW_SECONDS = 900;
const MAX_ATTEMPTS = Number(process.env["MAX_ATTEMPTS"] ?? "10");
const INCREMENT_WITH_EXPIRY_AND_TTL = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return { count, redis.call("TTL", KEYS[1]) }
`;

if (!Number.isSafeInteger(MAX_ATTEMPTS) || MAX_ATTEMPTS < 1) {
  throw new Error("MAX_ATTEMPTS must be a positive integer");
}

async function countAttempt(
  key: string,
): Promise<{ count: number; retryAfter: number }> {
  if (redis && redisReady()) {
    try {
      const result = await redis.eval(INCREMENT_WITH_EXPIRY_AND_TTL, {
        keys: [key],
        arguments: [String(WINDOW_SECONDS)],
      });
      if (!Array.isArray(result) || result.length !== 2) {
        throw new Error("Unexpected Redis rate-limit response");
      }
      const count = Number(result[0]);
      const retryAfter = Number(result[1]);
      if (!Number.isSafeInteger(count) || !Number.isSafeInteger(retryAfter)) {
        throw new Error("Invalid Redis rate-limit response");
      }
      return { count, retryAfter };
    } catch (error) {
      console.error("Redis limiter failed, using memory:", error);
    }
  }
  return hit(key, WINDOW_SECONDS);
}

export async function loginRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const key = `ratelimit:login:${req.ip}`;
  const { count, retryAfter } = await countAttempt(key);
  if (count > MAX_ATTEMPTS) {
    res.set("Retry-After", String(Math.max(retryAfter, 1)));
    res.status(429).json({ error: "Too many attempts, try again later" });
    return;
  }
  next();
}
