import type { NextFunction, Request, Response } from "express";
import { redis } from "../lib/redis.js";

const WINDOW_SECONDS = 900;
const MAX_ATTEMPTS = Number(process.env["MAX_ATTEMPTS"] ?? "10");
const INCREMENT_WITH_EXPIRY = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

if (!Number.isSafeInteger(MAX_ATTEMPTS) || MAX_ATTEMPTS < 1) {
  throw new Error("MAX_ATTEMPTS must be a positive integer");
}

export async function loginRateLimit(req: Request, res: Response, next: NextFunction) {
  const key = `ratelimit:login:${req.ip}`;
  try {
    const count = Number(
      await redis.eval(INCREMENT_WITH_EXPIRY, {
        keys: [key],
        arguments: [String(WINDOW_SECONDS)],
      }),
    );
    if (count > MAX_ATTEMPTS) {
      const ttl = await redis.ttl(key);
      res.set("Retry-After", String(ttl));
      res.status(429).json({ error: "Too many attempts, try again later" });
      return;
    }
  } catch (error) {
    console.error("Rate limit check failed:", error);
  }
  next();
}