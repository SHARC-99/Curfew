import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { FUNKY_ADJECTIVES, FUNKY_NOUNS } from '../../shared/campusConfig.js';

// Zero-PII: irreversible HMAC-SHA256 hash of normalized college email
export function hashCollegeEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  return crypto
    .createHmac('sha256', config.authHmacSecret)
    .update(normalized)
    .digest('hex');
}

export function isAllowedCollegeEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const basicEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!basicEmailRegex.test(normalized)) return false;
  return normalized.endsWith(config.allowedEmailDomain);
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateRoomCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateFunkyAlias(wideSuffix = false) {
  const adj = FUNKY_ADJECTIVES[crypto.randomInt(0, FUNKY_ADJECTIVES.length)];
  const noun = FUNKY_NOUNS[crypto.randomInt(0, FUNKY_NOUNS.length)];
  const num = wideSuffix ? crypto.randomInt(100, 9999) : crypto.randomInt(10, 99);
  return `${adj}.${noun}${num}`;
}

export function signSessionToken(userId) {
  return jwt.sign({ uid: userId }, config.jwtSecret, { expiresIn: '60d' });
}

export function verifySessionToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

export function setSessionCookie(res, token) {
  res.cookie('curfew_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: !config.isDev,
    maxAge: 60 * 24 * 60 * 60 * 1000, // 60 days
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie('curfew_session', { path: '/' });
}
