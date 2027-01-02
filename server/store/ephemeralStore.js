import Redis from 'ioredis';
import { config, getCurfewStatus } from '../config.js';
import { generateFunkyAlias } from '../utils/crypto.js';
import { MAX_NIGHTLY_REROLLS } from '../../shared/campusConfig.js';

// Ephemeral Store: uses Redis (Upstash) when REDIS_URL is set, else in-memory TTL store.
// Chat messages, nightly aliases, and OTPs live ONLY here — NEVER written to PostgreSQL.

let redis = null;
const memKV = new Map(); // key -> { value, expiresAt }
const memLists = new Map(); // key -> { items: [], expiresAt }

function isExpired(entry) {
  return !entry || (entry.expiresAt && Date.now() >= entry.expiresAt);
}

export async function initEphemeralStore() {
  if (config.redisUrl) {
    redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 3,
      tls: config.redisUrl.startsWith('rediss://') ? {} : undefined,
    });
    await redis.ping();
    console.log('[Store] Connected to Redis for ephemeral chat & OTPs');
  } else {
    console.log('[Store] Using in-memory TTL store (set REDIS_URL for Upstash Redis)');
  }
}

export function getStoreMode() {
  return redis ? 'redis' : 'memory';
}

function getSecondsUntilCurfewEnd() {
  const status = getCurfewStatus();
  const ms = Math.max(60_000, new Date(status.nextCloseAt).getTime() - Date.now());
  return Math.ceil(ms / 1000);
}

// --- Generic KV with TTL ---
export async function setKV(key, value, ttlSeconds) {
  const serialized = JSON.stringify(value);
  if (redis) {
    await redis.set(key, serialized, 'EX', ttlSeconds);
    return;
  }
  memKV.set(key, { value: serialized, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function getKV(key) {
  if (redis) {
    const raw = await redis.get(key);
    return raw ? JSON.parse(raw) : null;
  }
  const entry = memKV.get(key);
  if (isExpired(entry)) {
    memKV.delete(key);
    return null;
  }
  return JSON.parse(entry.value);
}

export async function deleteKV(key) {
  if (redis) {
    await redis.del(key);
    return;
  }
  memKV.delete(key);
}

// --- OTP Storage (10 min TTL) ---
export async function saveOtp(emailHash, code) {
  await setKV(`otp:${emailHash}`, { code, attempts: 0 }, 600);
}

export async function verifyAndConsumeOtp(emailHash, code) {
  const data = await getKV(`otp:${emailHash}`);
  if (!data) return { ok: false, reason: 'OTP expired or not requested.' };
  if (data.attempts >= 5) {
    await deleteKV(`otp:${emailHash}`);
    return { ok: false, reason: 'Too many wrong attempts. Request a new code.' };
  }
  if (String(data.code) !== String(code).trim()) {
    await setKV(`otp:${emailHash}`, { ...data, attempts: data.attempts + 1 }, 600);
    return { ok: false, reason: 'Incorrect verification code.' };
  }
  await deleteKV(`otp:${emailHash}`);
  return { ok: true };
}

// --- Nightly Funky Alias Storage (Auto-wipes at 4:00 AM) ---
export async function getOrCreateNightlyAlias(userId) {
  const { sessionKey } = getCurfewStatus();
  const key = `curfew:${sessionKey}:alias:${userId}`;
  const existing = await getKV(key);
  if (existing) return existing;

  const ttl = getSecondsUntilCurfewEnd();
  const payload = {
    alias: generateFunkyAlias(),
    rerollsLeft: MAX_NIGHTLY_REROLLS,
    sessionKey,
  };
  await setKV(key, payload, ttl);
  return payload;
}

export async function rerollNightlyAlias(userId) {
  const current = await getOrCreateNightlyAlias(userId);
  if (current.rerollsLeft <= 0) {
    return { ok: false, error: 'No rerolls left for tonight! Fresh alias unlocks tomorrow at 7 PM.', data: current };
  }
  const { sessionKey } = getCurfewStatus();
  const key = `curfew:${sessionKey}:alias:${userId}`;
  const ttl = getSecondsUntilCurfewEnd();
  let nextAlias = generateFunkyAlias();
  if (nextAlias === current.alias) nextAlias = generateFunkyAlias();

  const updated = {
    alias: nextAlias,
    rerollsLeft: current.rerollsLeft - 1,
    sessionKey,
  };
  await setKV(key, updated, ttl);
  return { ok: true, data: updated };
}

// --- Ephemeral Room Messages (Auto-wipes at 4:00 AM, NEVER touches Postgres) ---
const MAX_ROOM_MESSAGES = 200;

export async function appendRoomMessage(roomId, msg) {
  const { sessionKey } = getCurfewStatus();
  const key = `curfew:${sessionKey}:room:${roomId}:msgs`;
  const ttl = getSecondsUntilCurfewEnd();
  const serialized = JSON.stringify(msg);

  if (redis) {
    const pipeline = redis.pipeline();
    pipeline.rpush(key, serialized);
    pipeline.ltrim(key, -MAX_ROOM_MESSAGES, -1);
    pipeline.expire(key, ttl);
    await pipeline.exec();
    return;
  }

  let bucket = memLists.get(key);
  if (isExpired(bucket)) {
    bucket = { items: [], expiresAt: Date.now() + ttl * 1000 };
    memLists.set(key, bucket);
  }
  bucket.items.push(serialized);
  if (bucket.items.length > MAX_ROOM_MESSAGES) {
    bucket.items = bucket.items.slice(-MAX_ROOM_MESSAGES);
  }
  bucket.expiresAt = Date.now() + ttl * 1000;
}

export async function getRoomMessages(roomId) {
  const { sessionKey } = getCurfewStatus();
  const key = `curfew:${sessionKey}:room:${roomId}:msgs`;

  if (redis) {
    const items = await redis.lrange(key, 0, -1);
    return items.map((s) => JSON.parse(s));
  }

  const bucket = memLists.get(key);
  if (isExpired(bucket)) {
    memLists.delete(key);
    return [];
  }
  return bucket.items.map((s) => JSON.parse(s));
}

// Hard 4:00 AM wipe — clears ALL curfew messages & nightly aliases
export async function wipeAllCurfewChats() {
  if (redis) {
    let cursor = '0';
    let removed = 0;
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'curfew:*', 'COUNT', 200);
      cursor = nextCursor;
      if (keys.length > 0) {
        await redis.del(...keys);
        removed += keys.length;
      }
    } while (cursor !== '0');
    console.log(`[Curfew Wipe] Purged ${removed} ephemeral Redis keys`);
    return removed;
  }

  let removed = 0;
  for (const key of [...memKV.keys()]) {
    if (key.startsWith('curfew:')) {
      memKV.delete(key);
      removed++;
    }
  }
  for (const key of [...memLists.keys()]) {
    if (key.startsWith('curfew:')) {
      memLists.delete(key);
      removed++;
    }
  }
  console.log(`[Curfew Wipe] Purged ${removed} ephemeral in-memory keys`);
  return removed;
}
