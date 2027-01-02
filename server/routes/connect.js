import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { query, queryOne } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimitWrites } from '../middleware/rateLimit.js';

const router = express.Router();

// List active (non-expired) campus events
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const now = new Date().toISOString();
    const category = req.query.category;

    const events = category && category !== 'all'
      ? await query(
          `SELECT * FROM connect_events WHERE ends_at > $1 AND category = $2 ORDER BY starts_at ASC`,
          [now, category]
        )
      : await query(
          `SELECT * FROM connect_events WHERE ends_at > $1 ORDER BY starts_at ASC`,
          [now]
        );

    const rsvps = await query('SELECT event_id, user_id FROM event_rsvps');
    const updates = await query('SELECT * FROM event_updates ORDER BY created_at DESC');

    const rsvpCountMap = new Map();
    const myGoingSet = new Set();
    for (const r of rsvps) {
      rsvpCountMap.set(r.event_id, (rsvpCountMap.get(r.event_id) || 0) + 1);
      if (r.user_id === req.user.id) myGoingSet.add(r.event_id);
    }

    const updatesMap = new Map();
    for (const u of updates) {
      if (!updatesMap.has(u.event_id)) updatesMap.set(u.event_id, []);
      updatesMap.get(u.event_id).push({
        id: u.id,
        message: u.message,
        createdAt: u.created_at,
      });
    }

    const formatted = events.map((e) => {
      const isHost = e.host_id === req.user.id;
      const isGoing = myGoingSet.has(e.id);
      const count = rsvpCountMap.get(e.id) || 0;
      return {
        id: e.id,
        hostLabel: e.host_label,
        title: e.title,
        description: e.description,
        category: e.category,
        venue: e.venue,
        startsAt: e.starts_at,
        endsAt: e.ends_at,
        maxSpots: e.max_spots ? Number(e.max_spots) : null,
        externalLink: e.external_link,
        contactInfo: e.contact_info,
        rsvpCount: count,
        isHost,
        isGoing,
        // Host-only updates panel unlocks once user clicks "I'm In" (or is host)
        updatesCount: (updatesMap.get(e.id) || []).length,
        updates: isGoing || isHost ? updatesMap.get(e.id) || [] : [],
      };
    });

    res.json({ events: formatted });
  } catch (err) {
    next(err);
  }
});

const createEventSchema = z.object({
  hostLabel: z.string().trim().min(2).max(50),
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().max(260).optional().default(''),
  category: z.enum(['sports', 'club', 'study', 'gaming', 'hangout']).default('hangout'),
  venue: z.string().trim().min(2).max(70),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
  maxSpots: z.number().int().min(2).max(500).nullable().optional().default(null),
  externalLink: z.string().trim().max(240).optional().default(''),
  contactInfo: z.string().trim().max(80).optional().default(''),
});

router.post('/', requireAuth, rateLimitWrites(15, 60), async (req, res, next) => {
  try {
    const parsed = createEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid event details' });
    }
    const d = parsed.data;
    const start = new Date(d.startsAt);
    const end = new Date(d.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return res.status(400).json({ error: 'End time must be after start time.' });
    }
    if (end.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'Event end time must be in the future.' });
    }

    const id = randomUUID();
    const now = new Date().toISOString();

    await query(
      `INSERT INTO connect_events (
        id, host_id, host_label, title, description, category, venue,
        starts_at, ends_at, max_spots, external_link, contact_info, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        id,
        req.user.id,
        d.hostLabel,
        d.title,
        d.description,
        d.category,
        d.venue,
        start.toISOString(),
        end.toISOString(),
        d.maxSpots,
        d.externalLink,
        d.contactInfo,
        now,
      ]
    );

    // Host automatically counts as going
    await query(
      `INSERT INTO event_rsvps (event_id, user_id, created_at) VALUES ($1, $2, $3)`,
      [id, req.user.id, now]
    );

    req.app.get('io')?.to('campus:live').emit('connect:updated', { eventId: id });
    res.status(201).json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

// Toggle "I'm In" RSVP -> unlocks the Host-only Updates panel
router.post('/:id/rsvp', requireAuth, async (req, res, next) => {
  try {
    const ev = await queryOne('SELECT * FROM connect_events WHERE id = $1', [req.params.id]);
    if (!ev) return res.status(404).json({ error: 'Event not found.' });

    const existing = await queryOne(
      'SELECT 1 FROM event_rsvps WHERE event_id = $1 AND user_id = $2',
      [ev.id, req.user.id]
    );

    if (existing) {
      if (ev.host_id === req.user.id) {
        return res.status(400).json({ error: 'Hosts stay checked in to their own event.' });
      }
      await query('DELETE FROM event_rsvps WHERE event_id = $1 AND user_id = $2', [ev.id, req.user.id]);
      req.app.get('io')?.to('campus:live').emit('connect:updated', { eventId: ev.id });
      return res.json({ isGoing: false });
    }

    if (ev.max_spots) {
      const countRow = await queryOne(
        'SELECT COUNT(*) AS cnt FROM event_rsvps WHERE event_id = $1',
        [ev.id]
      );
      if (Number(countRow?.cnt || 0) >= Number(ev.max_spots)) {
        return res.status(409).json({ error: 'All spots for this event are taken!' });
      }
    }

    await query(
      'INSERT INTO event_rsvps (event_id, user_id, created_at) VALUES ($1, $2, $3)',
      [ev.id, req.user.id, new Date().toISOString()]
    );

    const updates = await query(
      'SELECT id, message, created_at FROM event_updates WHERE event_id = $1 ORDER BY created_at DESC',
      [ev.id]
    );

    req.app.get('io')?.to('campus:live').emit('connect:updated', { eventId: ev.id });
    res.json({
      isGoing: true,
      updates: updates.map((u) => ({ id: u.id, message: u.message, createdAt: u.created_at })),
    });
  } catch (err) {
    next(err);
  }
});

// Host-only update broadcast (venue / timing changes)
const updateSchema = z.object({
  message: z.string().trim().min(2, 'Enter a short update').max(220),
});

router.post('/:id/updates', requireAuth, async (req, res, next) => {
  try {
    const ev = await queryOne('SELECT * FROM connect_events WHERE id = $1', [req.params.id]);
    if (!ev) return res.status(404).json({ error: 'Event not found.' });
    if (ev.host_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the event host can post updates.' });
    }

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    await query(
      'INSERT INTO event_updates (id, event_id, message, created_at) VALUES ($1, $2, $3, $4)',
      [id, ev.id, parsed.data.message, now]
    );

    const io = req.app.get('io');
    io?.to('campus:live').emit('connect:updated', { eventId: ev.id });
    // Notify all RSVP'd attendees of the host's live venue/timing update
    const attendees = await query('SELECT user_id FROM event_rsvps WHERE event_id = $1', [ev.id]);
    for (const a of attendees) {
      if (a.user_id !== req.user.id) {
        io?.to(`user:${a.user_id}`).emit('connect:notify', {
          eventId: ev.id,
          message: `Update on "${ev.title}": ${parsed.data.message}`,
        });
      }
    }

    res.status(201).json({ update: { id, message: parsed.data.message, createdAt: now } });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const ev = await queryOne('SELECT * FROM connect_events WHERE id = $1', [req.params.id]);
    if (!ev) return res.status(404).json({ error: 'Event not found.' });
    if (ev.host_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the host can delete this event.' });
    }
    await query('DELETE FROM event_rsvps WHERE event_id = $1', [ev.id]);
    await query('DELETE FROM event_updates WHERE event_id = $1', [ev.id]);
    await query('DELETE FROM connect_events WHERE id = $1', [ev.id]);
    req.app.get('io')?.to('campus:live').emit('connect:updated', { eventId: ev.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
