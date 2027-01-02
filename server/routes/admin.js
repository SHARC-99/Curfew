import express from 'express';
import { query, queryOne } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth, requireAdmin);

// Overview stats + moderation reports queue + active communities
router.get('/overview', async (req, res, next) => {
  try {
    const nowIso = new Date().toISOString();

    const [
      usersCount,
      roomsCount,
      openCabsCount,
      activeEventsCount,
      openStallsCount,
      reports,
      rooms,
    ] = await Promise.all([
      queryOne('SELECT COUNT(*) AS cnt FROM users'),
      queryOne('SELECT COUNT(*) AS cnt FROM communities'),
      queryOne(`SELECT COUNT(*) AS cnt FROM cab_cards WHERE status IN ('open', 'full')`),
      queryOne('SELECT COUNT(*) AS cnt FROM connect_events WHERE ends_at > $1', [nowIso]),
      queryOne('SELECT COUNT(*) AS cnt FROM food_stalls WHERE is_open = 1 AND auto_close_at > $1', [nowIso]),
      query(
        `SELECT r.*,
                c.name AS room_name,
                u.is_globally_banned AS reported_user_banned
         FROM reports r
         LEFT JOIN communities c ON c.id = r.target_id
         LEFT JOIN users u ON u.id = r.reported_user_id
         ORDER BY r.created_at DESC
         LIMIT 50`
      ),
      query(
        `SELECT c.id, c.name, c.visibility, c.code_6_digit, c.emoji, c.created_at,
                (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id) AS member_count
         FROM communities c
         ORDER BY c.created_at DESC
         LIMIT 50`
      ),
    ]);

    res.json({
      stats: {
        users: Number(usersCount?.cnt || 0),
        rooms: Number(roomsCount?.cnt || 0),
        openCabs: Number(openCabsCount?.cnt || 0),
        activeEvents: Number(activeEventsCount?.cnt || 0),
        openStalls: Number(openStallsCount?.cnt || 0),
        reports: reports.length,
      },
      reports: reports.map((r) => ({
        id: r.id,
        targetType: r.target_type,
        targetId: r.target_id,
        roomName: r.room_name || 'Deleted room',
        reportedUserId: r.reported_user_id,
        reportedUserBanned: Number(r.reported_user_banned || 0) === 1,
        snapshotText: r.snapshot_text,
        reason: r.reason,
        createdAt: r.created_at,
      })),
      rooms: rooms.map((rm) => ({
        id: rm.id,
        name: rm.name,
        visibility: rm.visibility,
        code: rm.code_6_digit,
        emoji: rm.emoji,
        memberCount: Number(rm.member_count || 0),
        createdAt: rm.created_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Globally suspend or unsuspend a repeat abuser (Zero-PII: keyed by user_id / email_hash)
router.post('/users/:userId/ban', async (req, res, next) => {
  try {
    const targetId = req.params.userId;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot globally ban yourself.' });
    }
    const ban = req.body?.banned !== false;
    await query('UPDATE users SET is_globally_banned = $1 WHERE id = $2', [ban ? 1 : 0, targetId]);

    if (ban) {
      const disconnectUserGlobally = req.app.get('disconnectUserGlobally');
      disconnectUserGlobally?.(targetId);
    }

    res.json({ ok: true, banned: ban });
  } catch (err) {
    next(err);
  }
});

// Dismiss / resolve a handled report
router.delete('/reports/:id', async (req, res, next) => {
  try {
    await query('DELETE FROM reports WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Force-delete a toxic community/room
router.delete('/rooms/:id', async (req, res, next) => {
  try {
    const roomId = req.params.id;
    await query('DELETE FROM community_members WHERE community_id = $1', [roomId]);
    await query('DELETE FROM community_bans WHERE community_id = $1', [roomId]);
    await query('DELETE FROM communities WHERE id = $1', [roomId]);

    const io = req.app.get('io');
    io?.to(`room:${roomId}`).emit('room:deleted', { roomId });
    io?.to('campus:live').emit('chat:rooms-updated');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
