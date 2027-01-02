import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { query, queryOne } from '../db/index.js';
import { getCurfewStatus } from '../config.js';
import { getRoomMessages } from '../store/ephemeralStore.js';
import { generateRoomCode } from '../utils/crypto.js';
import {
  requireAuth,
  requireCurfewOpen,
  getActiveBan,
  formatBanMessage,
} from '../middleware/auth.js';
import { rateLimitWrites } from '../middleware/rateLimit.js';
import { ROOM_CAPACITIES } from '../../shared/campusConfig.js';

const router = express.Router();

router.get('/status', requireAuth, (req, res) => {
  const io = req.app.get('io');
  const presence = req.app.get('roomPresence');
  let totalOnline = 0;
  let buzzingRooms = 0;
  if (presence) {
    for (const set of presence.values()) {
      if (set.size > 0) {
        buzzingRooms++;
        totalOnline += set.size;
      }
    }
  }
  res.json({
    curfew: getCurfewStatus(),
    totalOnline,
    buzzingRooms,
    socketConnected: Boolean(io),
  });
});

// List Joined rooms & Public Communities
router.get('/rooms', requireAuth, async (req, res, next) => {
  try {
    const uid = req.user.id;
    const presence = req.app.get('roomPresence') || new Map();

    const allRooms = await query(
      `SELECT c.*,
              (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id) AS member_count,
              EXISTS(SELECT 1 FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = $1) AS is_member
       FROM communities c
       WHERE c.visibility = 'public'
          OR c.creator_id = $1
          OR EXISTS(SELECT 1 FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = $1)
       ORDER BY c.created_at DESC`,
      [uid]
    );

    const bans = await query(
      `SELECT community_id, ban_type, expires_at, reason
       FROM community_bans WHERE user_id = $1`,
      [uid]
    );
    const activeBanMap = new Map();
    const now = Date.now();
    for (const b of bans) {
      if (b.ban_type === 'temporary' && b.expires_at && new Date(b.expires_at).getTime() <= now) {
        continue;
      }
      activeBanMap.set(b.community_id, b);
    }

    const enriched = allRooms.map((r) => {
      const ban = activeBanMap.get(r.id) || null;
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        code: r.code_6_digit,
        visibility: r.visibility,
        topic: r.topic,
        emoji: r.emoji,
        tint: r.tint,
        maxMembers: Number(r.max_members),
        memberCount: Number(r.member_count || 0),
        onlineCount: presence.get(r.id)?.size || 0,
        isHost: r.creator_id === uid,
        isMember: Boolean(Number(r.is_member)) || r.creator_id === uid,
        ban: ban ? { type: ban.ban_type, expiresAt: ban.expires_at, message: formatBanMessage(ban) } : null,
      };
    });

    const joined = enriched.filter((r) => r.isMember && !r.ban);
    const communities = enriched.filter((r) => r.visibility === 'public');

    res.json({
      curfew: getCurfewStatus(),
      joined,
      communities,
    });
  } catch (err) {
    next(err);
  }
});

const createRoomSchema = z.object({
  name: z.string().trim().min(3, 'Room name needs at least 3 characters').max(60),
  description: z.string().trim().max(160).optional().default(''),
  visibility: z.enum(['public', 'private']).default('public'),
  topic: z.string().trim().max(30).default('chilling'),
  emoji: z.string().trim().min(1).max(8).default('🌙'),
  tint: z.string().trim().max(20).default('indigo'),
  maxMembers: z.number().int().min(5).max(500).default(50),
});

router.post('/rooms', requireAuth, requireCurfewOpen, rateLimitWrites(10, 60), async (req, res, next) => {
  try {
    const parsed = createRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room details' });
    }

    const d = parsed.data;
    const cap = ROOM_CAPACITIES.includes(d.maxMembers) ? d.maxMembers : Math.min(500, Math.max(5, d.maxMembers));

    // Generate unique 6-digit code
    let code = generateRoomCode();
    for (let i = 0; i < 6; i++) {
      const exists = await queryOne('SELECT id FROM communities WHERE code_6_digit = $1', [code]);
      if (!exists) break;
      code = generateRoomCode();
    }

    const id = randomUUID();
    const now = new Date().toISOString();

    await query(
      `INSERT INTO communities (id, name, description, code_6_digit, visibility, topic, emoji, tint, max_members, creator_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, d.name, d.description, code, d.visibility, d.topic, d.emoji, d.tint, cap, req.user.id, now]
    );

    await query(
      `INSERT INTO community_members (community_id, user_id, joined_at) VALUES ($1, $2, $3)`,
      [id, req.user.id, now]
    );

    if (d.visibility === 'public') {
      req.app.get('io')?.to('campus:live').emit('chat:rooms-updated');
    }

    res.status(201).json({
      room: {
        id,
        name: d.name,
        description: d.description,
        code,
        visibility: d.visibility,
        topic: d.topic,
        emoji: d.emoji,
        tint: d.tint,
        maxMembers: cap,
        memberCount: 1,
        onlineCount: 0,
        isHost: true,
        isMember: true,
        ban: null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Join ANY room (private or public) by 6-digit code — enforces temporary & permanent bans!
router.post('/rooms/join-code', requireAuth, requireCurfewOpen, async (req, res, next) => {
  try {
    const code = String(req.body?.code || '').replace(/\D/g, '');
    if (code.length !== 6) {
      return res.status(400).json({ error: 'Enter a valid 6-digit room code.' });
    }

    const room = await queryOne('SELECT * FROM communities WHERE code_6_digit = $1', [code]);
    if (!room) {
      return res.status(404).json({ error: 'No room found with that 6-digit code.' });
    }

    const ban = await getActiveBan(room.id, req.user.id);
    if (ban) {
      return res.status(403).json({
        error: formatBanMessage(ban),
        banned: true,
        banType: ban.ban_type,
        expiresAt: ban.expires_at,
      });
    }

    const already = await queryOne(
      'SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2',
      [room.id, req.user.id]
    );

    if (!already) {
      const countRow = await queryOne(
        'SELECT COUNT(*) AS cnt FROM community_members WHERE community_id = $1',
        [room.id]
      );
      if (Number(countRow?.cnt || 0) >= Number(room.max_members)) {
        return res.status(409).json({ error: 'This room has reached its member limit.' });
      }
      await query(
        'INSERT INTO community_members (community_id, user_id, joined_at) VALUES ($1, $2, $3)',
        [room.id, req.user.id, new Date().toISOString()]
      );
    }

    res.json({
      room: {
        id: room.id,
        name: room.name,
        description: room.description,
        code: room.code_6_digit,
        visibility: room.visibility,
        topic: room.topic,
        emoji: room.emoji,
        tint: room.tint,
        maxMembers: Number(room.max_members),
        isHost: room.creator_id === req.user.id,
        isMember: true,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Join a public community directly
router.post('/rooms/:id/join', requireAuth, requireCurfewOpen, async (req, res, next) => {
  try {
    const room = await queryOne('SELECT * FROM communities WHERE id = $1', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Community not found.' });
    if (room.visibility !== 'public' && room.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Private rooms require the 6-digit invite code.' });
    }

    const ban = await getActiveBan(room.id, req.user.id);
    if (ban) {
      return res.status(403).json({
        error: formatBanMessage(ban),
        banned: true,
        banType: ban.ban_type,
        expiresAt: ban.expires_at,
      });
    }

    const already = await queryOne(
      'SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2',
      [room.id, req.user.id]
    );
    if (!already) {
      const countRow = await queryOne(
        'SELECT COUNT(*) AS cnt FROM community_members WHERE community_id = $1',
        [room.id]
      );
      if (Number(countRow?.cnt || 0) >= Number(room.max_members)) {
        return res.status(409).json({ error: 'This community is full right now.' });
      }
      await query(
        'INSERT INTO community_members (community_id, user_id, joined_at) VALUES ($1, $2, $3)',
        [room.id, req.user.id, new Date().toISOString()]
      );
    }

    res.json({ ok: true, roomId: room.id });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:id/leave', requireAuth, async (req, res, next) => {
  try {
    await query(
      'DELETE FROM community_members WHERE community_id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/rooms/:id', requireAuth, async (req, res, next) => {
  try {
    const room = await queryOne('SELECT * FROM communities WHERE id = $1', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    if (room.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the room host can delete this room.' });
    }
    await query('DELETE FROM community_members WHERE community_id = $1', [room.id]);
    await query('DELETE FROM community_bans WHERE community_id = $1', [room.id]);
    await query('DELETE FROM communities WHERE id = $1', [room.id]);

    const io = req.app.get('io');
    if (io) io.to(`room:${room.id}`).emit('room:deleted', { roomId: room.id });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Get room messages (ephemeral) + host ban list
router.get('/rooms/:id/messages', requireAuth, requireCurfewOpen, async (req, res, next) => {
  try {
    const room = await queryOne('SELECT * FROM communities WHERE id = $1', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Room not found.' });

    const ban = await getActiveBan(room.id, req.user.id);
    if (ban) {
      return res.status(403).json({ error: formatBanMessage(ban), banned: true });
    }

    const isHost = room.creator_id === req.user.id;
    const isMember = await queryOne(
      'SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2',
      [room.id, req.user.id]
    );
    if (!isHost && !isMember) {
      return res.status(403).json({ error: 'Join this room first to view messages.' });
    }

    const messages = await getRoomMessages(room.id);
    let bans = [];
    if (isHost) {
      const rows = await query(
        `SELECT id, user_id, ban_type, alias_at_ban, reason, expires_at, created_at
         FROM community_bans WHERE community_id = $1 ORDER BY created_at DESC`,
        [room.id]
      );
      const now = Date.now();
      bans = rows.filter(
        (b) => !(b.ban_type === 'temporary' && b.expires_at && new Date(b.expires_at).getTime() <= now)
      );
    }

    res.json({
      room: {
        id: room.id,
        name: room.name,
        description: room.description,
        code: room.code_6_digit,
        visibility: room.visibility,
        emoji: room.emoji,
        tint: room.tint,
        maxMembers: Number(room.max_members),
        isHost,
      },
      messages,
      bans,
      curfew: getCurfewStatus(),
    });
  } catch (err) {
    next(err);
  }
});

// Host Ban: supports Temporary Ban (until 4 AM tonight OR 24h) AND Permanent Ban
const banSchema = z.object({
  targetUserId: z.string().min(1),
  targetAlias: z.string().max(60).optional().default('student'),
  banType: z.enum(['temporary', 'permanent']),
  duration: z.enum(['tonight', '24h']).optional().default('tonight'),
  reason: z.string().trim().max(140).optional().default(''),
});

router.post('/rooms/:id/ban', requireAuth, async (req, res, next) => {
  try {
    const room = await queryOne('SELECT * FROM communities WHERE id = $1', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    if (room.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the room host can ban members.' });
    }

    const parsed = banSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid ban request.' });
    }
    const { targetUserId, targetAlias, banType, duration, reason } = parsed.data;

    if (targetUserId === req.user.id) {
      return res.status(400).json({ error: 'You cannot ban yourself.' });
    }

    let expiresAt = null;
    if (banType === 'temporary') {
      if (duration === '24h') {
        expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      } else {
        // Rest of tonight's curfew session (until 4:00 AM IST)
        expiresAt = getCurfewStatus().nextCloseAt;
      }
    }

    // Upsert ban cleanly across SQLite & Postgres
    await query(
      'DELETE FROM community_bans WHERE community_id = $1 AND user_id = $2',
      [room.id, targetUserId]
    );
    const banId = randomUUID();
    const now = new Date().toISOString();
    await query(
      `INSERT INTO community_bans (id, community_id, user_id, banned_by, ban_type, alias_at_ban, reason, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [banId, room.id, targetUserId, req.user.id, banType, targetAlias, reason, expiresAt, now]
    );

    // Kick from membership
    await query(
      'DELETE FROM community_members WHERE community_id = $1 AND user_id = $2',
      [room.id, targetUserId]
    );

    // Immediately disconnect target user from this Socket.io room
    const evictUserFromRoom = req.app.get('evictUserFromRoom');
    if (evictUserFromRoom) {
      evictUserFromRoom(room.id, targetUserId, formatBanMessage({ ban_type: banType, expires_at: expiresAt }));
    }

    res.json({
      ok: true,
      ban: {
        id: banId,
        user_id: targetUserId,
        ban_type: banType,
        alias_at_ban: targetAlias,
        reason,
        expires_at: expiresAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Host Unban
router.delete('/rooms/:id/ban/:targetUserId', requireAuth, async (req, res, next) => {
  try {
    const room = await queryOne('SELECT * FROM communities WHERE id = $1', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    if (room.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the room host can unban members.' });
    }
    await query(
      'DELETE FROM community_bans WHERE community_id = $1 AND user_id = $2',
      [room.id, req.params.targetUserId]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Report a specific message snapshot (safety moderation without logging innocent chats)
const reportSchema = z.object({
  roomId: z.string().min(1),
  reportedUserId: z.string().optional().default(''),
  snapshotText: z.string().max(600).default(''),
  reason: z.string().trim().min(2).max(200),
});

router.post('/report', requireAuth, rateLimitWrites(10, 60), async (req, res, next) => {
  try {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please include a short reason for reporting.' });
    }
    const d = parsed.data;
    await query(
      `INSERT INTO reports (id, reporter_id, target_type, target_id, reported_user_id, snapshot_text, reason, created_at)
       VALUES ($1, $2, 'chat_message', $3, $4, $5, $6, $7)`,
      [randomUUID(), req.user.id, d.roomId, d.reportedUserId || null, d.snapshotText, d.reason, new Date().toISOString()]
    );
    res.status(201).json({ ok: true, message: 'Report submitted for campus safety review.' });
  } catch (err) {
    next(err);
  }
});

export default router;
