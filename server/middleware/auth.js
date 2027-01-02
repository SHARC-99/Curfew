import { query, queryOne } from '../db/index.js';
import { verifySessionToken } from '../utils/crypto.js';
import { getCurfewStatus } from '../config.js';

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.curfew_session;
    if (!token) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const payload = verifySessionToken(token);
    if (!payload?.uid) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    const user = await queryOne(
      'SELECT id, role, is_globally_banned, created_at FROM users WHERE id = $1',
      [payload.uid]
    );
    if (!user) {
      return res.status(401).json({ error: 'Account not found. Please sign in again.' });
    }
    if (Number(user.is_globally_banned) === 1) {
      return res.status(403).json({ error: 'Your account has been suspended for violating campus guidelines.' });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  next();
}

export function requireCurfewOpen(req, res, next) {
  const status = getCurfewStatus();
  if (!status.isOpen) {
    return res.status(423).json({
      error: 'CURFEW_CLOSED',
      message: 'Curfew chat is sleeping right now. Doors open at 7:00 PM!',
      curfew: status,
    });
  }
  req.curfew = status;
  next();
}

// Checks whether a user has an active temporary or permanent ban in a room/community.
// Auto-cleans expired temporary bans on lookup.
export async function getActiveBan(communityId, userId) {
  const ban = await queryOne(
    `SELECT id, ban_type, reason, expires_at, created_at
     FROM community_bans
     WHERE community_id = $1 AND user_id = $2`,
    [communityId, userId]
  );
  if (!ban) return null;

  if (ban.ban_type === 'temporary' && ban.expires_at) {
    if (new Date(ban.expires_at).getTime() <= Date.now()) {
      await query('DELETE FROM community_bans WHERE id = $1', [ban.id]);
      return null;
    }
  }
  return ban;
}

export function formatBanMessage(ban) {
  if (ban.ban_type === 'permanent') {
    return 'You are permanently banned from this community.';
  }
  const until = ban.expires_at
    ? new Date(ban.expires_at).toLocaleTimeString('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      })
    : '4:00 AM';
  return `You are temporarily banned from this community until ${until}.`;
}
