type Entry = { count: number; resetAt: number };
const entries = new Map<string, Entry>();
const SWEEP_INTERVAL_MS = 60_000;

function sweepExpiredEntries(): void {
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (entry.resetAt <= now) {
      entries.delete(key);
    }
  }
}

const sweepTimer = setInterval(sweepExpiredEntries, SWEEP_INTERVAL_MS);
sweepTimer.unref();

export function hit(
  key: string,
  windowSeconds: number,
): { count: number; retryAfter: number } {
  if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) {
    throw new RangeError("windowSeconds must be a positive number");
  }

  const now = Date.now();
  let entry = entries.get(key);
  if (entry && entry.resetAt <= now) {
    entries.delete(key);
    entry = undefined;
  }

  if (!entry) {
    entry = { count: 0, resetAt: now + windowSeconds * 1000 };
    entries.set(key, entry);
  }

  entry.count += 1;
  return {
    count: entry.count,
    retryAfter: Math.ceil((entry.resetAt - now) / 1000),
  };
}
