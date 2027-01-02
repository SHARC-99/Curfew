import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isDev: (process.env.NODE_ENV || 'development') !== 'production',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  allowedEmailDomain: (process.env.ALLOWED_EMAIL_DOMAIN || '@muj.manipal.edu').toLowerCase().trim(),
  authHmacSecret: process.env.AUTH_HMAC_SECRET || 'dev-hmac-secret-replace-me',
  jwtSecret: process.env.JWT_SECRET || 'dev-jwt-secret-replace-me',
  curfewOpenHour: Number(process.env.CURFEW_OPEN_HOUR ?? 19),
  curfewCloseHour: Number(process.env.CURFEW_CLOSE_HOUR ?? 4),
  timezone: process.env.TIMEZONE || 'Asia/Kolkata',
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl: process.env.REDIS_URL || '',
  brevoApiKey: process.env.BREVO_API_KEY || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || 'Curfew <noreply@curfew.local>',
  adminEmails: (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
};

// Dev-only mode override so you can preview both the Closed Moon Dial & Open Chat anytime
let devCurfewOverride = null; // null | 'open' | 'closed'

export function setDevCurfewOverride(mode) {
  if (!config.isDev) return null;
  if (mode === 'open' || mode === 'closed' || mode === null) {
    devCurfewOverride = mode;
  }
  return devCurfewOverride;
}

export function getDevCurfewOverride() {
  return config.isDev ? devCurfewOverride : null;
}

// Extract IST (or configured timezone) calendar parts cleanly without external date libs
function getZonedParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

// Build exact UTC Date for a target hour:00:00 in Asia/Kolkata (+05:30) or configured TZ
function zonedHourToUtcDate(year, month, day, hour) {
  // Compute timezone offset dynamically by comparing UTC timestamp against zoned parts
  const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, 0, 0));
  const p = getZonedParts(approxUtc);
  const zonedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offsetMs = zonedAsUtc - approxUtc.getTime();
  return new Date(Date.UTC(year, month - 1, day, hour, 0, 0) - offsetMs);
}

export function getCurfewStatus(now = new Date()) {
  const p = getZonedParts(now);
  const openH = config.curfewOpenHour;
  const closeH = config.curfewCloseHour;

  // Overnight window (e.g. 19:00 -> 04:00)
  const naturallyOpen = openH > closeH
    ? p.hour >= openH || p.hour < closeH
    : p.hour >= openH && p.hour < closeH;

  let isOpen = naturallyOpen;
  if (config.isDev && devCurfewOverride === 'open') isOpen = true;
  if (config.isDev && devCurfewOverride === 'closed') isOpen = false;

  // Compute real next 4:00 AM (close) and next 7:00 PM (open)
  let nextCloseDate;
  if (p.hour < closeH) {
    nextCloseDate = zonedHourToUtcDate(p.year, p.month, p.day, closeH);
  } else {
    nextCloseDate = zonedHourToUtcDate(p.year, p.month, p.day + 1, closeH);
  }

  let nextOpenDate;
  if (p.hour < openH) {
    nextOpenDate = zonedHourToUtcDate(p.year, p.month, p.day, openH);
  } else {
    nextOpenDate = zonedHourToUtcDate(p.year, p.month, p.day + 1, openH);
  }

  // Session key = date of the evening that started this curfew night
  let sessionDate = new Date(Date.UTC(p.year, p.month - 1, p.day));
  if (p.hour < closeH) {
    sessionDate = new Date(Date.UTC(p.year, p.month - 1, p.day - 1));
  }
  const sessionKey = sessionDate.toISOString().slice(0, 10);

  const targetDate = isOpen ? nextCloseDate : nextOpenDate;
  const msUntilChange = Math.max(0, targetDate.getTime() - now.getTime());
  const isLastCall = isOpen && msUntilChange <= 30 * 60 * 1000;

  return {
    isOpen,
    naturallyOpen,
    devOverride: getDevCurfewOverride(),
    openHour: openH,
    closeHour: closeH,
    timezone: config.timezone,
    sessionKey,
    nextCloseAt: nextCloseDate.toISOString(),
    nextOpenAt: nextOpenDate.toISOString(),
    nextChangeAt: targetDate.toISOString(),
    msUntilChange,
    isLastCall,
    serverTime: now.toISOString(),
  };
}
