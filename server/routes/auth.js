import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config, getCurfewStatus, setDevCurfewOverride } from '../config.js';
import { query, queryOne } from '../db/index.js';
import {
  saveOtp,
  verifyAndConsumeOtp,
  getOrCreateNightlyAlias,
  rerollNightlyAlias,
} from '../store/ephemeralStore.js';
import {
  hashCollegeEmail,
  isAllowedCollegeEmail,
  generateOtpCode,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
} from '../utils/crypto.js';
import { sendOtpEmail } from '../utils/mailer.js';
import { requireAuth } from '../middleware/auth.js';
import { consumeRateLimit } from '../middleware/rateLimit.js';

const router = express.Router();

function isConfiguredAdminHash(emailHash) {
  return config.adminEmails.some((e) => hashCollegeEmail(e) === emailHash);
}

router.get('/config', (req, res) => {
  res.json({
    allowedEmailDomain: config.allowedEmailDomain,
    isDev: config.isDev,
    curfew: getCurfewStatus(),
  });
});

const requestOtpSchema = z.object({
  email: z.string().trim().min(5).max(160),
});

router.post('/request-otp', async (req, res, next) => {
  try {
    const parsed = requestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a valid college email.' });
    }

    const email = parsed.data.email.toLowerCase();
    if (!isAllowedCollegeEmail(email)) {
      return res.status(400).json({
        error: `Only college emails ending with ${config.allowedEmailDomain} are allowed.`,
      });
    }

    // Never store raw email — hash immediately
    const emailHash = hashCollegeEmail(email);

    // Rate limit 1: 60s resend cooldown per email (protects Brevo 300/day free quota)
    const cooldown = await consumeRateLimit(`rl:otp:cd:${emailHash}`, 1, 60);
    if (!cooldown.allowed) {
      return res.status(429).json({
        error: `Please wait ${cooldown.retryAfterSec}s before requesting another code.`,
        retryAfter: cooldown.retryAfterSec,
      });
    }

    // Rate limit 2: Max 5 OTPs per hour per email
    const hourlyEmail = await consumeRateLimit(`rl:otp:hr:${emailHash}`, 5, 3600);
    if (!hourlyEmail.allowed) {
      return res.status(429).json({
        error: 'Too many code requests for this email. Try again in an hour.',
        retryAfter: hourlyEmail.retryAfterSec,
      });
    }

    // Rate limit 3: Per-IP cap tuned for shared campus Wi-Fi NAT (30 / 15 min)
    const ipCheck = await consumeRateLimit(`rl:otp:ip:${req.ip || 'unknown'}`, 30, 900);
    if (!ipCheck.allowed) {
      return res.status(429).json({
        error: 'Too many login attempts from this network. Please wait a minute.',
        retryAfter: ipCheck.retryAfterSec,
      });
    }

    const otp = generateOtpCode();
    await saveOtp(emailHash, otp);

    const { devCode } = await sendOtpEmail(email, otp);

    res.json({
      ok: true,
      cooldownSeconds: 60,
      message: `6-digit verification code sent to your campus inbox.`,
      ...(devCode ? { devOtp: devCode } : {}),
    });
  } catch (err) {
    next(err);
  }
});

const verifyOtpSchema = z.object({
  email: z.string().trim().min(5).max(160),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

router.post('/verify-otp', async (req, res, next) => {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
    }

    const email = parsed.data.email.toLowerCase();
    if (!isAllowedCollegeEmail(email)) {
      return res.status(400).json({
        error: `Only college emails ending with ${config.allowedEmailDomain} are allowed.`,
      });
    }

    const emailHash = hashCollegeEmail(email);
    const check = await verifyAndConsumeOtp(emailHash, parsed.data.otp);
    if (!check.ok) {
      return res.status(400).json({ error: check.reason });
    }

    let user = await queryOne(
      'SELECT id, role, is_globally_banned, created_at FROM users WHERE email_hash = $1',
      [emailHash]
    );

    const shouldBeAdmin = isConfiguredAdminHash(emailHash);

    if (!user) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const role = shouldBeAdmin ? 'admin' : 'student';
      await query(
        `INSERT INTO users (id, email_hash, role, is_globally_banned, created_at)
         VALUES ($1, $2, $3, 0, $4)`,
        [id, emailHash, role, now]
      );
      user = { id, role, is_globally_banned: 0, created_at: now };
    } else if (shouldBeAdmin && user.role !== 'admin') {
      await query(`UPDATE users SET role = 'admin' WHERE id = $1`, [user.id]);
      user.role = 'admin';
    }

    if (Number(user.is_globally_banned) === 1) {
      return res.status(403).json({ error: 'This campus account has been suspended.' });
    }

    const token = signSessionToken(user.id);
    setSessionCookie(res, token);

    const aliasInfo = await getOrCreateNightlyAlias(user.id);
    res.json({
      user: { id: user.id, role: user.role },
      alias: aliasInfo,
      curfew: getCurfewStatus(),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const aliasInfo = await getOrCreateNightlyAlias(req.user.id);
    res.json({
      user: { id: req.user.id, role: req.user.role },
      alias: aliasInfo,
      curfew: getCurfewStatus(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reroll-alias', requireAuth, async (req, res, next) => {
  try {
    const result = await rerollNightlyAlias(req.user.id);
    if (!result.ok) {
      return res.status(429).json({ error: result.error, alias: result.data });
    }
    res.json({ alias: result.data });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const uid = req.user.id;
    await query('DELETE FROM community_members WHERE user_id = $1', [uid]);
    await query('DELETE FROM event_rsvps WHERE user_id = $1', [uid]);
    await query('UPDATE cab_cards SET creator_phone = NULL, status = $1 WHERE creator_id = $2', ['closed', uid]);
    await query('UPDATE cab_requests SET requester_phone = NULL, status = $1 WHERE requester_id = $2', ['cancelled', uid]);
    await query('UPDATE food_stalls SET seller_phone = NULL, is_open = 0 WHERE seller_id = $1', [uid]);
    await query('UPDATE food_orders SET buyer_phone = NULL, status = $1 WHERE buyer_id = $2', ['cancelled', uid]);
    await query('DELETE FROM users WHERE id = $1', [uid]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Dev-only endpoint so you can toggle between Daytime Closed Screen & Active Chat anytime during testing
router.post('/dev-curfew-override', (req, res) => {
  if (!config.isDev) {
    return res.status(404).json({ error: 'Not available in production' });
  }
  const mode = req.body?.mode === 'open' ? 'open' : req.body?.mode === 'closed' ? 'closed' : null;
  setDevCurfewOverride(mode);
  const io = req.app.get('io');
  const status = getCurfewStatus();
  if (io) io.emit('curfew:status', status);
  res.json({ curfew: status });
});

export default router;
