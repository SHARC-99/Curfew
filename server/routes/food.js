import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { query, queryOne } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimitWrites } from '../middleware/rateLimit.js';

const router = express.Router();

// List active food stalls (filterable by ?block=Block+B) + seller's own stall & buyer's active orders
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const blockFilter = String(req.query.block || 'all').trim();
    const nowIso = new Date().toISOString();

    const stalls = await query(
      `SELECT * FROM food_stalls
       WHERE (is_open = 1 AND auto_close_at > $1) OR seller_id = $2
       ORDER BY is_open DESC, created_at DESC`,
      [nowIso, req.user.id]
    );

    const items = await query('SELECT * FROM food_items');
    const orders = await query(
      `SELECT * FROM food_orders ORDER BY created_at DESC`
    );

    const itemsByStall = new Map();
    for (const it of items) {
      if (!itemsByStall.has(it.stall_id)) itemsByStall.set(it.stall_id, []);
      itemsByStall.get(it.stall_id).push({
        id: it.id,
        name: it.name,
        price: Number(it.price),
        inStock: Number(it.in_stock) === 1,
      });
    }

    const ordersByStall = new Map();
    for (const o of orders) {
      if (!ordersByStall.has(o.stall_id)) ordersByStall.set(o.stall_id, []);
      ordersByStall.get(o.stall_id).push(o);
    }

    const formattedStalls = [];
    for (const s of stalls) {
      const deliveryBlocks = JSON.parse(s.delivery_blocks_json || '[]');
      const isSeller = s.seller_id === req.user.id;
      const isOpenNow = Number(s.is_open) === 1 && s.auto_close_at > nowIso;

      if (!isSeller && blockFilter !== 'all' && !deliveryBlocks.includes(blockFilter)) {
        continue;
      }

      const stallOrders = ordersByStall.get(s.id) || [];

      // Seller sees incoming pending/accepted orders — buyer_phone ONLY unlocked on 'accepted'
      const sellerOrders = isSeller
        ? stallOrders
            .filter((o) => ['pending', 'accepted'].includes(o.status))
            .map((o) => ({
              id: o.id,
              buyerName: o.buyer_name,
              buyerBlock: o.buyer_block,
              buyerPhone: o.status === 'accepted' ? o.buyer_phone : null,
              items: JSON.parse(o.items_json || '[]'),
              totalPrice: Number(o.total_price),
              note: o.note,
              status: o.status,
              createdAt: o.created_at,
            }))
        : [];

      // Buyer sees their own orders — seller_phone ONLY unlocked on 'accepted'
      const myOrders = stallOrders
        .filter((o) => o.buyer_id === req.user.id && ['pending', 'accepted', 'rejected'].includes(o.status))
        .map((o) => ({
          id: o.id,
          items: JSON.parse(o.items_json || '[]'),
          totalPrice: Number(o.total_price),
          status: o.status,
          sellerPhone: o.status === 'accepted' ? s.seller_phone : null,
          sellerName: s.seller_name,
          createdAt: o.created_at,
        }));

      formattedStalls.push({
        id: s.id,
        stallName: s.stall_name,
        sellerName: s.seller_name,
        deliveryBlocks,
        note: s.note,
        isOpen: isOpenNow,
        autoCloseAt: s.auto_close_at,
        isSeller,
        items: itemsByStall.get(s.id) || [],
        sellerOrders,
        myOrders,
      });
    }

    res.json({ stalls: formattedStalls });
  } catch (err) {
    next(err);
  }
});

const createStallSchema = z.object({
  stallName: z.string().trim().min(2).max(60),
  sellerName: z.string().trim().min(2).max(50),
  sellerPhone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit phone number'),
  deliveryBlocks: z.array(z.string().trim().min(1)).min(1, 'Pick at least one delivery block'),
  openMinutes: z.number().int().min(30).max(480).default(180),
  note: z.string().trim().max(140).optional().default(''),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(50),
        price: z.number().int().min(1).max(5000),
      })
    )
    .min(1, 'Add at least one snack item')
    .max(20),
});

// 1 Seller = 1 Active Night-Stall Card (NO room number stored or exposed)
router.post('/stalls', requireAuth, rateLimitWrites(15, 60), async (req, res, next) => {
  try {
    const parsed = createStallSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stall details' });
    }
    const d = parsed.data;

    // Replace any old stall owned by this seller so each seller has 1 clean card
    const existing = await queryOne('SELECT id FROM food_stalls WHERE seller_id = $1', [req.user.id]);
    if (existing) {
      await query('DELETE FROM food_items WHERE stall_id = $1', [existing.id]);
      await query(`UPDATE food_orders SET buyer_phone = NULL, status = 'completed' WHERE stall_id = $1`, [existing.id]);
      await query('DELETE FROM food_stalls WHERE id = $1', [existing.id]);
    }

    const stallId = randomUUID();
    const now = new Date();
    const autoCloseAt = new Date(now.getTime() + d.openMinutes * 60 * 1000).toISOString();

    await query(
      `INSERT INTO food_stalls (id, seller_id, stall_name, seller_name, seller_phone, delivery_blocks_json, note, is_open, auto_close_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9)`,
      [
        stallId,
        req.user.id,
        d.stallName,
        d.sellerName,
        d.sellerPhone,
        JSON.stringify(d.deliveryBlocks),
        d.note,
        autoCloseAt,
        now.toISOString(),
      ]
    );

    for (const item of d.items) {
      await query(
        `INSERT INTO food_items (id, stall_id, name, price, in_stock) VALUES ($1,$2,$3,$4,1)`,
        [randomUUID(), stallId, item.name, item.price]
      );
    }

    req.app.get('io')?.to('campus:live').emit('food:updated', { stallId });
    res.status(201).json({ ok: true, id: stallId });
  } catch (err) {
    next(err);
  }
});

// Seller Open / Close toggle (with optional extend minutes)
router.patch('/stalls/:id/toggle', requireAuth, async (req, res, next) => {
  try {
    const stall = await queryOne('SELECT * FROM food_stalls WHERE id = $1', [req.params.id]);
    if (!stall) return res.status(404).json({ error: 'Stall not found.' });
    if (stall.seller_id !== req.user.id) {
      return res.status(403).json({ error: 'Not your stall.' });
    }

    const nextOpen = req.body?.isOpen ? 1 : 0;
    const extendMinutes = Number(req.body?.openMinutes || 180);

    if (nextOpen === 1) {
      const autoCloseAt = new Date(Date.now() + Math.min(480, Math.max(30, extendMinutes)) * 60 * 1000).toISOString();
      await query(
        'UPDATE food_stalls SET is_open = 1, auto_close_at = $1 WHERE id = $2',
        [autoCloseAt, stall.id]
      );
    } else {
      await query('UPDATE food_stalls SET is_open = 0 WHERE id = $1', [stall.id]);
      // Auto-wipe completed/pending buyer phones when stall shuts down
      await query(
        `UPDATE food_orders SET buyer_phone = NULL, status = 'rejected' WHERE stall_id = $1 AND status = 'pending'`,
        [stall.id]
      );
    }

    req.app.get('io')?.to('campus:live').emit('food:updated', { stallId: stall.id });
    res.json({ ok: true, isOpen: nextOpen === 1 });
  } catch (err) {
    next(err);
  }
});

// Toggle per-item In Stock / Sold Out
router.patch('/stalls/:id/items/:itemId', requireAuth, async (req, res, next) => {
  try {
    const stall = await queryOne('SELECT * FROM food_stalls WHERE id = $1', [req.params.id]);
    if (!stall || stall.seller_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized.' });
    }
    const inStock = req.body?.inStock ? 1 : 0;
    await query('UPDATE food_items SET in_stock = $1 WHERE id = $2 AND stall_id = $3', [
      inStock,
      req.params.itemId,
      stall.id,
    ]);
    req.app.get('io')?.to('campus:live').emit('food:updated', { stallId: stall.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Buyer requests an order -> phone number held privately until seller accepts!
const orderSchema = z.object({
  buyerName: z.string().trim().min(2).max(50),
  buyerBlock: z.string().trim().min(2).max(40),
  buyerPhone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit phone number'),
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qty: z.number().int().min(1).max(20),
      })
    )
    .min(1, 'Pick at least one item'),
  note: z.string().trim().max(120).optional().default(''),
});

router.post('/stalls/:id/orders', requireAuth, rateLimitWrites(20, 60), async (req, res, next) => {
  try {
    const stall = await queryOne('SELECT * FROM food_stalls WHERE id = $1', [req.params.id]);
    const nowIso = new Date().toISOString();
    if (!stall || Number(stall.is_open) !== 1 || stall.auto_close_at <= nowIso) {
      return res.status(409).json({ error: 'This stall is currently closed.' });
    }
    if (stall.seller_id === req.user.id) {
      return res.status(400).json({ error: 'You cannot order from your own stall.' });
    }

    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid order' });
    }
    const d = parsed.data;

    const stallItems = await query('SELECT * FROM food_items WHERE stall_id = $1', [stall.id]);
    const itemMap = new Map(stallItems.map((i) => [i.id, i]));

    const resolvedItems = [];
    let totalPrice = 0;
    for (const reqItem of d.items) {
      const dbItem = itemMap.get(reqItem.itemId);
      if (!dbItem || Number(dbItem.in_stock) !== 1) {
        return res.status(409).json({ error: 'One of the selected snacks just went out of stock.' });
      }
      resolvedItems.push({
        itemId: dbItem.id,
        name: dbItem.name,
        price: Number(dbItem.price),
        qty: reqItem.qty,
      });
      totalPrice += Number(dbItem.price) * reqItem.qty;
    }

    await query(
      `INSERT INTO food_orders (id, stall_id, buyer_id, buyer_name, buyer_block, buyer_phone, items_json, total_price, note, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10)`,
      [
        randomUUID(),
        stall.id,
        req.user.id,
        d.buyerName,
        d.buyerBlock,
        d.buyerPhone,
        JSON.stringify(resolvedItems),
        totalPrice,
        d.note,
        nowIso,
      ]
    );

    const io = req.app.get('io');
    io?.to('campus:live').emit('food:updated', { stallId: stall.id });
    io?.to(`user:${stall.seller_id}`).emit('food:notify', {
      type: 'order',
      stallId: stall.id,
      message: `New ₹${totalPrice} snack order from ${d.buyerName} (${d.buyerBlock})!`,
    });
    res.status(201).json({ ok: true, totalPrice });
  } catch (err) {
    next(err);
  }
});

// Seller responds to order: accept (unlocks phones both ways), complete/reject (auto-wipes buyer phone!)
router.post('/orders/:orderId/respond', requireAuth, async (req, res, next) => {
  try {
    const action = req.body?.action;
    if (!['accept', 'complete', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action.' });
    }

    const order = await queryOne('SELECT * FROM food_orders WHERE id = $1', [req.params.orderId]);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const stall = await queryOne('SELECT * FROM food_stalls WHERE id = $1', [order.stall_id]);
    if (!stall || stall.seller_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the stall owner can manage this order.' });
    }

    if (action === 'accept') {
      await query(`UPDATE food_orders SET status = 'accepted' WHERE id = $1`, [order.id]);
    } else if (action === 'complete') {
      await query(`UPDATE food_orders SET status = 'completed', buyer_phone = NULL WHERE id = $1`, [order.id]);
    } else {
      await query(`UPDATE food_orders SET status = 'rejected', buyer_phone = NULL WHERE id = $1`, [order.id]);
    }

    const io = req.app.get('io');
    io?.to('campus:live').emit('food:updated', { stallId: stall.id });
    io?.to(`user:${order.buyer_id}`).emit('food:notify', {
      type: action,
      stallId: stall.id,
      message:
        action === 'accept'
          ? `${stall.stall_name} accepted your ₹${order.total_price} order! Phone unlocked.`
          : action === 'complete'
            ? `Order from ${stall.stall_name} marked done. Enjoy your snacks!`
            : `${stall.stall_name} declined your snack order.`,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/stalls/:id', requireAuth, async (req, res, next) => {
  try {
    const stall = await queryOne('SELECT * FROM food_stalls WHERE id = $1', [req.params.id]);
    if (!stall || stall.seller_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized.' });
    }
    await query('DELETE FROM food_items WHERE stall_id = $1', [stall.id]);
    await query(`UPDATE food_orders SET buyer_phone = NULL, status = 'completed' WHERE stall_id = $1`, [stall.id]);
    await query('DELETE FROM food_stalls WHERE id = $1', [stall.id]);
    req.app.get('io')?.to('campus:live').emit('food:updated', { stallId: stall.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
