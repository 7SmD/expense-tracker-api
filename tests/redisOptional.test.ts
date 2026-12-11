import { afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";

const { originalRedisUrl } = vi.hoisted(() => {
  const originalRedisUrl = process.env["REDIS_URL"];
  delete process.env["REDIS_URL"];
  return { originalRedisUrl };
});

import { app } from "../src/app.js";
import { connectRedis, redis } from "../src/lib/redis.js";

afterAll(() => {
  if (originalRedisUrl === undefined) {
    delete process.env["REDIS_URL"];
  } else {
    process.env["REDIS_URL"] = originalRedisUrl;
  }
});

describe("API without Redis", () => {
  it("starts, allows login, and serves categories from the database", async () => {
    expect(redis).toBeNull();
    expect(await connectRedis()).toBe(false);
    expect((await request(app).get("/health")).status).toBe(200);

    const credentials = {
      email: "redis-optional@example.com",
      password: "correct horse",
    };
    expect(
      (await request(app).post("/auth/register").send(credentials)).status,
    ).toBe(201);

    const login = await request(app).post("/auth/login").send(credentials);
    expect(login.status).toBe(200);

    const authorization = `Bearer ${login.body.token as string}`;
    const category = await request(app)
      .post("/categories")
      .set("Authorization", authorization)
      .send({ name: "Database-only category" });
    expect(category.status).toBe(201);

    const categories = await request(app)
      .get("/categories")
      .set("Authorization", authorization);
    expect(categories.status).toBe(200);
    expect(categories.body.map(({ name }: { name: string }) => name)).toEqual([
      "Database-only category",
    ]);
  });
});
