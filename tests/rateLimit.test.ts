import type { Request, Response } from "express";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { requireEnv } from "../src/lib/env.js";
import { connectRedis, redis } from "../src/lib/redis.js";
import { loginRateLimit } from "../src/middleware/rateLimit.js";

const redisDatabase = new URL(requireEnv("REDIS_URL")).pathname;
const maxAttempts = Number(requireEnv("MAX_ATTEMPTS"));

if (redisDatabase !== "/1") {
  throw new Error("Refusing to flush Redis outside test database 1");
}

if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
  throw new Error("MAX_ATTEMPTS must be a positive integer in tests");
}

describe("login rate limit", () => {
  beforeEach(async () => {
    if (!redis.isOpen) {
      await connectRedis();
    }
    await redis.flushDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (redis.isOpen) {
      await redis.close();
    }
  });

  it("allows the configured wrong logins, then returns 429 with Retry-After", async () => {
    const responses = [];
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      responses.push(
        await request(app)
          .post("/auth/login")
          .send({ email: "unknown@example.com", password: "correct horse" }),
      );
    }

    expect(responses.every((response) => response.status === 401)).toBe(true);

    const blocked = await request(app)
      .post("/auth/login")
      .send({ email: "unknown@example.com", password: "correct horse" });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

    const registration = await request(app)
      .post("/auth/register")
      .send({ email: "rate-limit-register@example.com", password: "correct horse" });
    expect(registration.status).toBe(201);
  });

  it("allows a successful login within the limit", async () => {
    const credentials = {
      email: "rate-limit-login@example.com",
      password: "correct horse",
    };
    const registration = await request(app).post("/auth/register").send(credentials);
    expect(registration.status).toBe(201);

    const login = await request(app).post("/auth/login").send(credentials);

    expect(login.status).toBe(200);
    expect(login.body.token).toEqual(expect.any(String));
  });

  it("allows login to continue when Redis is disconnected", async () => {
    const credentials = {
      email: "redis-down-login@example.com",
      password: "correct horse",
    };
    const registration = await request(app).post("/auth/register").send(credentials);
    expect(registration.status).toBe(201);

    await redis.close();
    vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const login = await request(app).post("/auth/login").send(credentials);
      expect(login.status).toBe(200);
      expect(login.body.token).toEqual(expect.any(String));
    } finally {
      await connectRedis();
    }
  });

  it("does not call next after sending the rate-limit response", async () => {
    const ip = "192.0.2.10";
    await redis.set(`ratelimit:login:${ip}`, String(maxAttempts), { EX: 60 });

    const req = { ip } as Request;
    const res = {
      set: vi.fn().mockReturnThis(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    const next = vi.fn();

    await loginRateLimit(req, res, next);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.set).toHaveBeenCalledWith("Retry-After", expect.any(String));
    expect(next).not.toHaveBeenCalled();
  });
});
