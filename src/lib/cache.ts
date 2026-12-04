import { redis } from "./redis.js";

export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<T> {
  try {
    const hit = await redis.get(key);
    if (hit !== null) {
      return JSON.parse(hit) as T;
    }
  } catch (error) {
    console.error("Cache read failed:", error);
  }

  const value = await load();

  try {
    await redis.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch (error) {
    console.error("Cache write failed:", error);
  }
  return value;
}

export async function invalidate(key: string): Promise<void> {
  try {
    await redis.del(key);
  } catch (error) {
    console.error("Cache invalidation failed:", error);
  }
}