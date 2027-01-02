import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { query, queryOne } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimitWrites } from '../middleware/rateLimit.js';
import { CAB_LOCATIONS } from '../../shared/campusConfig.js';

const router = express.Router();

const locationMap = new Map(CAB_LOCATIONS.map((l) => [l.id, l.label]));

// Helper: sanitize a cab card + its requests so phone numbers are ONLY visible to mutually accepted riders!
function formatCabForUser(card, requests, currentUserId) {
  const isOwner = card.creator_id === currentUserId;
  const myRequest = requests.find((r) => r.requester_id === currentUserId) || null;
  const isAcceptedRider = myRequest?.status === 'accepted';
  const canSeeContacts = isOwner || isAcceptedRider;

  const confirmedRiders = canSeeContacts
    ? [
        {
          role: 'host',
          name: card.creator_name,
          block: card.creator_block,
          phone: card.creator_phone,
        },
        ...requests
          .filter((r) => r.status === 'accepted')
          .map((r) => ({
            role: 'rider',
            id: r.id,
            name: r.requester_name,
            block: r.requester_block,
            phone: r.requester_phone,
            seats: Number(r.seats_requested),
          })),
      ]
    : [];

  // Pending requests shown to owner WITHOUT phone numbers until owner accepts
  const pendingRequests = isOwner
    ? requests
        .filter((r) => r.status === 'pending')
        .map((r) => ({
          id: r.id,
          name: r.requester_name,
          block: r.requester_block,
          seatsRequested: Number(r.seats_requested),
          note: r.note,
          createdAt: r.created_at,
        }))
    : [];

  return {
    id: card.id,
    creatorName: card.creator_name,
    creatorBlock: card.creator_block,
    direction: card.direction,
    locationId: card.location_id,
    locationLabel: card.location_label,
    landmark: card.landmark,
    departureTime: card.departure_time,
    bufferMinutes: Number(card.buffer_minutes),
    seatsNeeded: Number(card.seats_needed),
    seatsJoined: Number(card.seats_joined),
    seatsLeft: Math.max(0, Number(card.seats_needed) - Number(card.seats_joined)),
    genderPref: card.gender_pref,
    note: card.note,
    status: card.status,
    createdAt: card.created_at,
    isOwner,
    myRequest: myRequest
      ? {
          id: myRequest.id,
          status: myRequest.status,
          seatsRequested: Number(myRequest.seats_requested),
        }
      : null,
    pendingRequests,
    confirmedRiders,
  };
}

// List active cabs (upcoming or departed within last 90 mins)
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const cutoff = new Date(Date.now() - 90 * 60 * 1000).toISOString();
    const cards = await query(
      `SELECT * FROM cab_cards
       WHERE status IN ('open', 'full') AND departure_time > $1
       ORDER BY departure_time ASC`,
      [cutoff]
    );

    const cardIds = cards.map((c) => c.id);
    let allReqs = [];
    if (cardIds.length > 0) {
      allReqs = await query(
        `SELECT * FROM cab_requests WHERE status IN ('pending', 'accepted', 'rejected') ORDER BY created_at ASC`
      );
    }

    const reqsByCab = new Map();
    for (const r of allReqs) {
      if (!reqsByCab.has(r.cab_id)) reqsByCab.set(r.cab_id, []);
      reqsByCab.get(r.cab_id).push(r);
    }

    const formatted = cards.map((c) => formatCabForUser(c, reqsByCab.get(c.id) || [], req.user.id));
    res.json({ cabs: formatted });
  } catch (err) {
    next(err);
  }
});

// Smart time-buffer match preview BEFORE creating a duplicate cab ticket
const matchSchema = z.object({
  direction: z.enum(['from_campus', 'to_campus']),
  locationId: z.string().min(1),
  departureTime: z.string().min(8),
  bufferMinutes: z.number().int().min(10).max(240).default(30),
  genderPref: z.enum(['any', 'female_only', 'male_only']).default('any'),
});

router.post('/match', requireAuth, async (req, res, next) => {
  try {
    const parsed = matchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid match query.' });
    }
    const { direction, locationId, departureTime, bufferMinutes, genderPref } = parsed.data;
    const targetMs = new Date(departureTime).getTime();
    if (Number.isNaN(targetMs)) {
      return res.status(400).json({ error: 'Invalid departure time.' });
    }

    const openCards = await query(
      `SELECT * FROM cab_cards
       WHERE status = 'open' AND direction = $1 AND location_id = $2
       ORDER BY departure_time ASC`,
      [direction, locationId]
    );

    const matches = [];
    for (const c of openCards) {
      if (Number(c.seats_joined) >= Number(c.seats_needed)) continue;
      if (genderPref !== 'any' && c.gender_pref !== 'any' && c.gender_pref !== genderPref) continue;

      const cardMs = new Date(c.departure_time).getTime();
      const allowedDiffMs = Math.max(bufferMinutes, Number(c.buffer_minutes)) * 60 * 1000;
      if (Math.abs(cardMs - targetMs) <= allowedDiffMs) {
        const reqs = await query('SELECT * FROM cab_requests WHERE cab_id = $1', [c.id]);
        matches.push(formatCabForUser(c, reqs, req.user.id));
      }
    }

    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

const createCabSchema = z.object({
  creatorName: z.string().trim().min(2).max(50),
  creatorBlock: z.string().trim().min(2).max(40),
  creatorPhone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit phone number'),
  direction: z.enum(['from_campus', 'to_campus']),
  locationId: z.string().min(1),
  landmark: z.string().trim().max(80).optional().default(''),
  departureTime: z.string().min(8),
  bufferMinutes: z.number().int().min(10).max(240).default(30),
  seatsNeeded: z.number().int().min(1).max(6),
  genderPref: z.enum(['any', 'female_only', 'male_only']).default('any'),
  note: z.string().trim().max(160).optional().default(''),
});

router.post('/', requireAuth, rateLimitWrites(20, 60), async (req, res, next) => {
  try {
    const parsed = createCabSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid cab details' });
    }
    const d = parsed.data;
    const depDate = new Date(d.departureTime);
    if (Number.isNaN(depDate.getTime()) || depDate.getTime() < Date.now() - 10 * 60 * 1000) {
      return res.status(400).json({ error: 'Departure time must be in the future.' });
    }

    const locationLabel = locationMap.get(d.locationId) || d.locationId;
    const id = randomUUID();
    const now = new Date().toISOString();

    await query(
      `INSERT INTO cab_cards (
        id, creator_id, creator_name, creator_block, creator_phone,
        direction, location_id, location_label, landmark,
        departure_time, buffer_minutes, seats_needed, seats_joined,
        gender_pref, note, status, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,$13,$14,'open',$15)`,
      [
        id,
        req.user.id,
        d.creatorName,
        d.creatorBlock,
        d.creatorPhone,
        d.direction,
        d.locationId,
        locationLabel,
        d.landmark,
        depDate.toISOString(),
        d.bufferMinutes,
        d.seatsNeeded,
        d.genderPref,
        d.note,
        now,
      ]
    );

    const created = await queryOne('SELECT * FROM cab_cards WHERE id = $1', [id]);
    req.app.get('io')?.to('campus:live').emit('cab:updated', { cabId: id });
    res.status(201).json({ cab: formatCabForUser(created, [], req.user.id) });
  } catch (err) {
    next(err);
  }
});

// Request a seat (phone is held privately until owner accepts!)
const requestSeatSchema = z.object({
  requesterName: z.string().trim().min(2).max(50),
  requesterBlock: z.string().trim().min(2).max(40),
  requesterPhone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit phone number'),
  seatsRequested: z.number().int().min(1).max(4).default(1),
  note: z.string().trim().max(120).optional().default(''),
});

router.post('/:id/request', requireAuth, rateLimitWrites(20, 60), async (req, res, next) => {
  try {
    const cab = await queryOne('SELECT * FROM cab_cards WHERE id = $1', [req.params.id]);
    if (!cab || cab.status !== 'open') {
      return res.status(404).json({ error: 'This cab is no longer open for requests.' });
    }
    if (cab.creator_id === req.user.id) {
      return res.status(400).json({ error: 'This is your own cab ticket.' });
    }

    const parsed = requestSeatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
    }
    const d = parsed.data;

    const seatsLeft = Number(cab.seats_needed) - Number(cab.seats_joined);
    if (d.seatsRequested > seatsLeft) {
      return res.status(409).json({ error: `Only ${seatsLeft} seat(s) left in this cab.` });
    }

    const existing = await queryOne(
      'SELECT * FROM cab_requests WHERE cab_id = $1 AND requester_id = $2',
      [cab.id, req.user.id]
    );
    if (existing && existing.status !== 'cancelled' && existing.status !== 'rejected') {
      return res.status(409).json({ error: 'You already requested a seat on this cab.' });
    }

    if (existing) {
      await query('DELETE FROM cab_requests WHERE id = $1', [existing.id]);
    }

    await query(
      `INSERT INTO cab_requests (id, cab_id, requester_id, requester_name, requester_block, requester_phone, seats_requested, note, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9)`,
      [
        randomUUID(),
        cab.id,
        req.user.id,
        d.requesterName,
        d.requesterBlock,
        d.requesterPhone,
        d.seatsRequested,
        d.note,
        new Date().toISOString(),
      ]
    );

    const reqs = await query('SELECT * FROM cab_requests WHERE cab_id = $1', [cab.id]);
    const io = req.app.get('io');
    io?.to('campus:live').emit('cab:updated', { cabId: cab.id });
    io?.to(`user:${cab.creator_id}`).emit('cab:notify', {
      type: 'request',
      cabId: cab.id,
      message: `${d.requesterName} (${d.requesterBlock}) requested ${d.seatsRequested} cab seat(s)!`,
    });
    res.status(201).json({ cab: formatCabForUser(cab, reqs, req.user.id) });
  } catch (err) {
    next(err);
  }
});

// Owner accepts or rejects a pending cab request -> Mutual Accept unlocks phone numbers
router.post('/:id/requests/:reqId/respond', requireAuth, async (req, res, next) => {
  try {
    const action = req.body?.action;
    if (action !== 'accept' && action !== 'reject') {
      return res.status(400).json({ error: 'Action must be accept or reject.' });
    }

    const cab = await queryOne('SELECT * FROM cab_cards WHERE id = $1', [req.params.id]);
    if (!cab) return res.status(404).json({ error: 'Cab not found.' });
    if (cab.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the cab owner can accept or decline riders.' });
    }

    const requestRow = await queryOne(
      'SELECT * FROM cab_requests WHERE id = $1 AND cab_id = $2',
      [req.params.reqId, cab.id]
    );
    if (!requestRow || requestRow.status !== 'pending') {
      return res.status(404).json({ error: 'Pending request not found.' });
    }

    if (action === 'reject') {
      await query(
        `UPDATE cab_requests SET status = 'rejected', requester_phone = NULL WHERE id = $1`,
        [requestRow.id]
      );
    } else {
      const nextFilled = Number(cab.seats_joined) + Number(requestRow.seats_requested);
      if (nextFilled > Number(cab.seats_needed)) {
        return res.status(409).json({ error: 'Not enough seats remaining for this request.' });
      }
      const nextStatus = nextFilled >= Number(cab.seats_needed) ? 'full' : 'open';
      await query(`UPDATE cab_requests SET status = 'accepted' WHERE id = $1`, [requestRow.id]);
      await query(
        `UPDATE cab_cards SET seats_joined = $1, status = $2 WHERE id = $3`,
        [nextFilled, nextStatus, cab.id]
      );
    }

    const updatedCab = await queryOne('SELECT * FROM cab_cards WHERE id = $1', [cab.id]);
    const reqs = await query('SELECT * FROM cab_requests WHERE cab_id = $1', [cab.id]);
    const io = req.app.get('io');
    io?.to('campus:live').emit('cab:updated', { cabId: cab.id });
    io?.to(`user:${requestRow.requester_id}`).emit('cab:notify', {
      type: action,
      cabId: cab.id,
      message:
        action === 'accept'
          ? `Your cab seat to ${cab.location_label} was accepted! Contacts unlocked.`
          : `Your cab request to ${cab.location_label} was declined.`,
    });
    res.json({ cab: formatCabForUser(updatedCab, reqs, req.user.id) });
  } catch (err) {
    next(err);
  }
});

// Close cab card & wipe all temporary phone numbers immediately
router.post('/:id/close', requireAuth, async (req, res, next) => {
  try {
    const cab = await queryOne('SELECT * FROM cab_cards WHERE id = $1', [req.params.id]);
    if (!cab) return res.status(404).json({ error: 'Cab not found.' });
    if (cab.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the cab owner can close this ticket.' });
    }
    await query(`UPDATE cab_cards SET status = 'closed', creator_phone = NULL WHERE id = $1`, [cab.id]);
    await query(`UPDATE cab_requests SET requester_phone = NULL WHERE cab_id = $1`, [cab.id]);
    req.app.get('io')?.to('campus:live').emit('cab:updated', { cabId: cab.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
