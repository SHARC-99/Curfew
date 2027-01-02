import { randomUUID } from 'node:crypto';
import { queryOne } from '../db/index.js';
import { getCurfewStatus } from '../config.js';
import { verifySessionToken } from '../utils/crypto.js';
import { getActiveBan, formatBanMessage } from '../middleware/auth.js';
import {
  appendRoomMessage,
  getOrCreateNightlyAlias,
  getRoomMessages,
} from '../store/ephemeralStore.js';

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function attachChatSocket(io, app) {
  const roomPresence = new Map(); // roomId -> Set<userId>
  const userSockets = new Map(); // userId -> Set<Socket>
  const rateBuckets = new Map(); // userId -> number[] timestamps

  app.set('roomPresence', roomPresence);

  function addPresence(roomId, userId) {
    if (!roomPresence.has(roomId)) roomPresence.set(roomId, new Set());
    roomPresence.get(roomId).add(userId);
    io.to(`room:${roomId}`).emit('room:presence', {
      roomId,
      onlineCount: roomPresence.get(roomId).size,
    });
  }

  function removePresence(roomId, userId) {
    const set = roomPresence.get(roomId);
    if (!set) return;
    // Only remove if user has no other socket still in this room
    const sockets = userSockets.get(userId);
    const stillInRoom =
      sockets && [...sockets].some((s) => s.data.joinedRooms?.has(roomId));
    if (!stillInRoom) {
      set.delete(userId);
      if (set.size === 0) roomPresence.delete(roomId);
      io.to(`room:${roomId}`).emit('room:presence', {
        roomId,
        onlineCount: set.size,
      });
    }
  }

  // Immediate live eviction when a host applies Temporary or Permanent Ban
  function evictUserFromRoom(roomId, targetUserId, banMessage) {
    const sockets = userSockets.get(targetUserId);
    if (sockets) {
      for (const s of sockets) {
        if (s.data.joinedRooms?.has(roomId)) {
          s.leave(`room:${roomId}`);
          s.data.joinedRooms.delete(roomId);
          s.emit('room:banned', { roomId, message: banMessage });
        }
      }
    }
    const set = roomPresence.get(roomId);
    if (set) {
      set.delete(targetUserId);
      io.to(`room:${roomId}`).emit('room:presence', {
        roomId,
        onlineCount: set.size,
      });
    }
  }

  app.set('evictUserFromRoom', evictUserFromRoom);

  function disconnectUserGlobally(targetUserId) {
    const sockets = userSockets.get(targetUserId);
    if (!sockets) return;
    for (const s of [...sockets]) {
      s.emit('account:banned', {
        message: 'Your account has been suspended for violating campus guidelines.',
      });
      s.disconnect(true);
    }
  }

  app.set('disconnectUserGlobally', disconnectUserGlobally);

  // Socket Auth Middleware (reads HTTP-only curfew_session cookie)
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie || '');
      const token = cookies.curfew_session;
      if (!token) return next(new Error('Not authenticated'));

      const payload = verifySessionToken(token);
      if (!payload?.uid) return next(new Error('Invalid session'));

      const user = await queryOne(
        'SELECT id, role, is_globally_banned FROM users WHERE id = $1',
        [payload.uid]
      );
      if (!user || Number(user.is_globally_banned) === 1) {
        return next(new Error('Account unavailable'));
      }

      socket.data.userId = user.id;
      socket.data.joinedRooms = new Set();
      next();
    } catch {
      next(new Error('Auth failed'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(socket);

    // Join personal notification channel & campus-wide live feed channel
    socket.join(`user:${userId}`);
    socket.join('campus:live');

    socket.on('room:join', async ({ roomId }, ack) => {
      try {
        const status = getCurfewStatus();
        if (!status.isOpen) {
          return ack?.({ ok: false, error: 'CURFEW_CLOSED', curfew: status });
        }

        const room = await queryOne('SELECT * FROM communities WHERE id = $1', [roomId]);
        if (!room) return ack?.({ ok: false, error: 'Room not found.' });

        const ban = await getActiveBan(roomId, userId);
        if (ban) {
          return ack?.({ ok: false, banned: true, error: formatBanMessage(ban) });
        }

        const isHost = room.creator_id === userId;
        const member = await queryOne(
          'SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2',
          [roomId, userId]
        );
        if (!isHost && !member) {
          return ack?.({ ok: false, error: 'Join this room first.' });
        }

        socket.join(`room:${roomId}`);
        socket.data.joinedRooms.add(roomId);
        addPresence(roomId, userId);

        const [aliasInfo, messages] = await Promise.all([
          getOrCreateNightlyAlias(userId),
          getRoomMessages(roomId),
        ]);

        ack?.({
          ok: true,
          alias: aliasInfo,
          messages,
          onlineCount: roomPresence.get(roomId)?.size || 1,
        });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Could not join room' });
      }
    });

    socket.on('room:leave', ({ roomId }) => {
      socket.leave(`room:${roomId}`);
      socket.data.joinedRooms.delete(roomId);
      removePresence(roomId, userId);
    });

    socket.on('room:message', async ({ roomId, text }, ack) => {
      try {
        const status = getCurfewStatus();
        if (!status.isOpen) {
          return ack?.({ ok: false, error: 'Curfew chat is closed until 7:00 PM.' });
        }

        const cleaned = String(text || '').trim();
        if (!cleaned || cleaned.length > 500) {
          return ack?.({ ok: false, error: 'Message must be 1–500 characters.' });
        }

        // Light anti-spam rate limit: max 6 msgs / 5s
        const now = Date.now();
        const recent = (rateBuckets.get(userId) || []).filter((ts) => now - ts < 5000);
        if (recent.length >= 6) {
          return ack?.({ ok: false, error: 'Slow down a tiny bit! 🐢' });
        }
        recent.push(now);
        rateBuckets.set(userId, recent);

        const ban = await getActiveBan(roomId, userId);
        if (ban) {
          evictUserFromRoom(roomId, userId, formatBanMessage(ban));
          return ack?.({ ok: false, banned: true, error: formatBanMessage(ban) });
        }

        const room = await queryOne('SELECT creator_id FROM communities WHERE id = $1', [roomId]);
        if (!room) return ack?.({ ok: false, error: 'Room not found.' });

        const aliasInfo = await getOrCreateNightlyAlias(userId);
        const msg = {
          id: randomUUID(),
          roomId,
          senderId: userId, // Opaque UUID (zero PII) so host can Temp/Perm ban or users can report
          alias: aliasInfo.alias,
          text: cleaned,
          isHost: room.creator_id === userId,
          createdAt: new Date().toISOString(),
        };

        // Stored ONLY in Redis / in-memory TTL store (vanishes at 4:00 AM)
        await appendRoomMessage(roomId, msg);
        io.to(`room:${roomId}`).emit('room:message', msg);
        ack?.({ ok: true, message: msg });
      } catch (err) {
        ack?.({ ok: false, error: err.message || 'Failed to send message' });
      }
    });

    socket.on('disconnect', () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) userSockets.delete(userId);
      }
      for (const roomId of socket.data.joinedRooms || []) {
        removePresence(roomId, userId);
      }
    });
  });
}
