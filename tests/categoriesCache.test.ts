import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { requireEnv } from "../src/lib/env.js";
import { connectRedis, redis } from "../src/lib/redis.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  replaceCategory,
} from "../src/services/categoryService.js";

const testRedis = redis;
if (!testRedis) {
  throw new Error("REDIS_URL is required for category cache tests");
}

const cacheKey = "categories:all";
const redisDatabase = new URL(requireEnv("REDIS_URL")).pathname;

if (redisDatabase !== "/1") {
  throw new Error("Refusing to flush Redis outside test database 1");
}

describe("categories cache", () => {
  beforeEach(async () => {
    if (!testRedis.isOpen) {
      await connectRedis();
    }
    await testRedis.flushDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (testRedis.isOpen) {
      await testRedis.close();
    }
  });

  it("serves the second list read from Redis", async () => {
    const findMany = vi.spyOn(prisma.category, "findMany");

    await listCategories();
    expect(await testRedis.get(cacheKey)).not.toBeNull();

    await listCategories();
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("returns a renamed category immediately", async () => {
    const category = await prisma.category.create({
      data: { name: "Before rename" },
    });
    await listCategories();

    await replaceCategory(category.id, { name: "After rename" });

    expect((await listCategories()).map(({ name }) => name)).toEqual([
      "After rename",
    ]);
  });

  it("returns a created category immediately", async () => {
    await listCategories();

    await createCategory({ name: "New category" });

    expect((await listCategories()).map(({ name }) => name)).toEqual([
      "New category",
    ]);
  });

  it("omits a deleted category immediately", async () => {
    const category = await prisma.category.create({
      data: { name: "To delete" },
    });
    await listCategories();

    expect(await deleteCategory(category.id)).toBe(true);

    expect(await listCategories()).toEqual([]);
  });

  it("falls back to the database when Redis is disconnected", async () => {
    await prisma.category.create({
      data: { name: "Database fallback" },
    });
    await testRedis.close();
    vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      expect((await listCategories()).map(({ name }) => name)).toEqual([
        "Database fallback",
      ]);
    } finally {
      await connectRedis();
    }
  });
});
