import { getKV, setKV } from '../store/ephemeralStore.js';

// Lightweight Redis/Memory-backed fixed-window rate limiter (zero extra deps).
// Protects Brevo 300/day OTP quota and prevents campus spam flooding.

export async function consumeRateLimit(key, maxHits, windowSeconds) {
  const now = Date.now();
  const current = await getKV(key);

  if (!current || current.resetAt <= now) {
    const resetAt = now + windowSeconds * 1000;
    await setKV(key, { count: 1, resetAt }, windowSeconds);
    return { allowed: true, remaining: maxHits - 1, retryAfterSec: 0 };
  }

  if (current.count >= maxHits) {
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  const ttlLeft = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
  await setKV(key, { count: current.count + 1, resetAt: current.resetAt }, ttlLeft);
  return { allowed: true, remaining: maxHits - (current.count + 1), retryAfterSec: 0 };
}

// Express middleware for general write endpoints (30 writes / min per authenticated user)
export function rateLimitWrites(maxHits = 30, windowSeconds = 60) {
  return async (req, res, next) => {
    try {
      const id = req.user?.id || req.ip || 'anon';
      const check = await consumeRateLimit(`rl:write:${id}`, maxHits, windowSeconds);
      if (!check.allowed) {
        return res.status(429).json({
          error: `Easy there! Too many actions—try again in ${check.retryAfterSec}s.`,
          retryAfter: check.retryAfterSec,
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
