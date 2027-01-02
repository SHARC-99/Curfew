import React, { useEffect, useState } from 'react';
import {
  Clock,
  Plus,
  Minus,
  Phone,
  MessageSquare,
  Check,
  X,
  Power,
  ShoppingBag,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { formatShortTime, buildWhatsAppLink } from '../lib/time.js';
import { loadLocalContact, saveLocalContact } from '../lib/localContact.js';
import ModalSheet from '../components/ModalSheet.jsx';
import { CAMPUS_BLOCKS } from '../../shared/campusConfig.js';

export default function FoodTab({ createOpen, onCloseCreate, showToast }) {
  const [stalls, setStalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [blockFilter, setBlockFilter] = useState('all');

  // Cart per stall: { stallId, items: { [itemId]: qty } }
  const [cart, setCart] = useState({ stallId: null, items: {} });
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const saved = loadLocalContact();
  const [buyerName, setBuyerName] = useState(saved.name);
  const [buyerBlock, setBuyerBlock] = useState(saved.block);
  const [buyerPhone, setBuyerPhone] = useState(saved.phone);
  const [buyerNote, setBuyerNote] = useState('');
  const [ordering, setOrdering] = useState(false);

  // Create / Update Seller Stall Form (NO room number!)
  const [stallName, setStallName] = useState('');
  const [sellerName, setSellerName] = useState(saved.name);
  const [sellerPhone, setSellerPhone] = useState(saved.phone);
  const [deliveryBlocks, setDeliveryBlocks] = useState(['B1', 'B2']);
  const [openMinutes, setOpenMinutes] = useState(180);
  const [stallNote, setStallNote] = useState('');
  const [menuDraft, setMenuDraft] = useState([
    { name: 'Masala Maggi', price: '30' },
    { name: 'Lays / Kurkure', price: '25' },
  ]);
  const [savingStall, setSavingStall] = useState(false);

  async function fetchStalls() {
    try {
      const res = await api(`/food?block=${encodeURIComponent(blockFilter)}`);
      setStalls(res.stalls || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchStalls();
    const socket = getSocket();
    const onUpdated = () => fetchStalls();
    socket.on('food:updated', onUpdated);
    return () => socket.off('food:updated', onUpdated);
  }, [blockFilter]);

  function updateQty(stallId, itemId, delta) {
    setCart((prev) => {
      const base = prev.stallId === stallId ? { ...prev.items } : {};
      const nextQty = Math.max(0, (base[itemId] || 0) + delta);
      if (nextQty === 0) delete base[itemId];
      else base[itemId] = nextQty;
      const hasAny = Object.keys(base).length > 0;
      return { stallId: hasAny ? stallId : null, items: base };
    });
  }

  function toggleDeliveryBlock(block) {
    setDeliveryBlocks((prev) =>
      prev.includes(block) ? prev.filter((b) => b !== block) : [...prev, block]
    );
  }

  async function handleSaveStall(e) {
    e.preventDefault();
    const cleanedItems = menuDraft
      .map((it) => ({ name: it.name.trim(), price: Number(it.price) }))
      .filter((it) => it.name && it.price > 0);

    if (cleanedItems.length === 0) {
      showToast('Add at least one snack with a valid price.', 'error');
      return;
    }
    if (deliveryBlocks.length === 0) {
      showToast('Select at least one block you can deliver to.', 'error');
      return;
    }

    setSavingStall(true);
    try {
      saveLocalContact({ name: sellerName, block: deliveryBlocks[0], phone: sellerPhone });
      await api('/food/stalls', {
        method: 'POST',
        body: {
          stallName,
          sellerName,
          sellerPhone,
          deliveryBlocks,
          openMinutes: Number(openMinutes),
          note: stallNote,
          items: cleanedItems,
        },
      });
      onCloseCreate?.();
      await fetchStalls();
      showToast('Your night snack stall is LIVE!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingStall(false);
    }
  }

  async function handleToggleOpen(stall) {
    try {
      await api(`/food/stalls/${stall.id}/toggle`, {
        method: 'PATCH',
        body: { isOpen: !stall.isOpen, openMinutes: 180 },
      });
      await fetchStalls();
      showToast(stall.isOpen ? 'Stall closed for now.' : 'Stall reopened for 3 hours!', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleToggleStock(stallId, item) {
    try {
      await api(`/food/stalls/${stallId}/items/${item.id}`, {
        method: 'PATCH',
        body: { inStock: !item.inStock },
      });
      await fetchStalls();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handlePlaceOrder(e) {
    e.preventDefault();
    if (!cart.stallId) return;
    setOrdering(true);
    try {
      saveLocalContact({ name: buyerName, block: buyerBlock, phone: buyerPhone });
      const items = Object.entries(cart.items).map(([itemId, qty]) => ({ itemId, qty }));
      await api(`/food/stalls/${cart.stallId}/orders`, {
        method: 'POST',
        body: {
          buyerName,
          buyerBlock,
          buyerPhone,
          items,
          note: buyerNote,
        },
      });
      setCart({ stallId: null, items: {} });
      setCheckoutOpen(false);
      setBuyerNote('');
      await fetchStalls();
      showToast('Order requested! Phone unlocks once seller accepts.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setOrdering(false);
    }
  }

  async function handleOrderAction(orderId, action) {
    try {
      await api(`/food/orders/${orderId}/respond`, {
        method: 'POST',
        body: { action },
      });
      await fetchStalls();
      showToast(
        action === 'accept'
          ? 'Order accepted! Buyer phone unlocked for quick call.'
          : action === 'complete'
            ? 'Order marked done & buyer phone wiped.'
            : 'Order declined.',
        action === 'accept' ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteStall(stallId) {
    try {
      await api(`/food/stalls/${stallId}`, { method: 'DELETE' });
      await fetchStalls();
      showToast('Stall removed & temporary contacts wiped.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // Compute cart summary for floating checkout bar
  const activeCartStall = stalls.find((s) => s.id === cart.stallId);
  let cartCount = 0;
  let cartTotal = 0;
  if (activeCartStall) {
    for (const [itemId, qty] of Object.entries(cart.items)) {
      const it = activeCartStall.items.find((i) => i.id === itemId);
      if (it) {
        cartCount += qty;
        cartTotal += it.price * qty;
      }
    }
  }

  return (
    <div className="px-4 pt-2 pb-36 space-y-4">
      <div>
        <h1 className="font-serif-display text-[26px] font-bold text-[var(--ink)] leading-none">
          Night Snacks
        </h1>
        <p className="text-xs text-[var(--muted)] mt-1">
          Filter stalls delivering to your block · Settle via UPI / Cash
        </p>
      </div>

      {/* Horizontal Hostel Block Filter Bar */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          onClick={() => setBlockFilter('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
            blockFilter === 'all'
              ? 'bg-[var(--ink)] text-[var(--bg)]'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
          }`}
        >
          🏠 All Blocks
        </button>
        {CAMPUS_BLOCKS.map((b) => (
          <button
            key={b}
            onClick={() => setBlockFilter(b)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
              blockFilter === b
                ? 'bg-[var(--ink)] text-[var(--bg)]'
                : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
            }`}
          >
            {b}
          </button>
        ))}
      </div>

      {/* Night Stall Cards */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="curfew-card h-44 animate-pulse" />
          ))}
        </div>
      ) : stalls.length === 0 ? (
        <div className="curfew-card p-7 text-center space-y-2">
          <div className="text-3xl">🍜</div>
          <h3 className="font-serif-display text-xl font-bold text-[var(--ink)]">
            {blockFilter === 'all'
              ? 'No stalls open right now'
              : `No stalls delivering to ${blockFilter}`}
          </h3>
          <p className="text-xs text-[var(--muted)] max-w-[260px] mx-auto">
            Got extra Maggi, chips, or cold drinks? Tap <strong>+ My Stall</strong> to list your menu with zero room-number exposure.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {stalls.map((stall) => (
            <div key={stall.id} className="curfew-card p-4 space-y-3">
              {/* Stall Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl tint-amber flex items-center justify-center text-xl shrink-0">
                    🍜
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-[15px] text-[var(--ink)] truncate">
                      {stall.stallName}
                    </h3>
                    <p className="text-[11px] text-[var(--muted)]">
                      by {stall.sellerName} {stall.isSeller && '· (Your Stall)'}
                    </p>
                  </div>
                </div>

                {stall.isOpen ? (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--mint-soft)] text-[var(--mint)] text-[10px] font-extrabold flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" /> till {formatShortTime(stall.autoCloseAt)}
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-[var(--surface-soft)] text-[var(--muted)] text-[10px] font-extrabold shrink-0">
                    Closed
                  </span>
                )}
              </div>

              {/* Delivery Block Chips */}
              <div className="flex flex-wrap gap-1.5">
                <span className="text-[10px] font-bold text-[var(--muted)] py-0.5">Delivers to:</span>
                {stall.deliveryBlocks.map((blk) => (
                  <span
                    key={blk}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      blk === blockFilter
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                    }`}
                  >
                    {blk}
                  </span>
                ))}
              </div>

              {stall.note && (
                <p className="text-xs text-[var(--muted)]">{stall.note}</p>
              )}

              {/* Menu Items List */}
              <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                {stall.items.map((item) => {
                  const qty = cart.stallId === stall.id ? cart.items[item.id] || 0 : 0;
                  return (
                    <div
                      key={item.id}
                      className={`py-2.5 flex items-center justify-between gap-2 ${
                        !item.inStock ? 'opacity-50' : ''
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-[var(--ink)]">{item.name}</p>
                        <p className="text-xs font-extrabold text-[var(--accent)]">₹{item.price}</p>
                      </div>

                      {stall.isSeller ? (
                        <button
                          onClick={() => handleToggleStock(stall.id, item)}
                          className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                            item.inStock
                              ? 'bg-[var(--mint-soft)] text-[var(--mint)]'
                              : 'bg-[var(--rose-soft)] text-[var(--rose)]'
                          }`}
                        >
                          {item.inStock ? 'In Stock' : 'Sold Out'}
                        </button>
                      ) : !item.inStock ? (
                        <span className="text-[11px] font-bold text-[var(--muted)]">Sold out</span>
                      ) : qty === 0 ? (
                        <button
                          onClick={() => updateQty(stall.id, item.id, 1)}
                          className="px-3.5 py-1.5 rounded-full bg-[var(--surface-soft)] text-xs font-extrabold text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--bg)] transition-colors cursor-pointer"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 bg-[var(--ink)] text-[var(--bg)] rounded-full px-2 py-1">
                          <button
                            onClick={() => updateQty(stall.id, item.id, -1)}
                            className="w-5 h-5 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-extrabold min-w-[14px] text-center">
                            {qty}
                          </span>
                          <button
                            onClick={() => updateQty(stall.id, item.id, 1)}
                            className="w-5 h-5 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Buyer's Own Orders on this Stall */}
              {stall.myOrders.length > 0 && (
                <div className="space-y-2">
                  {stall.myOrders.map((o) => (
                    <div
                      key={o.id}
                      className={`rounded-2xl p-3 space-y-2 ${
                        o.status === 'accepted'
                          ? 'bg-[var(--mint-soft)]/60 border border-[var(--mint)]/30'
                          : 'bg-[var(--surface-soft)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[var(--ink)]">
                          Your order · ₹{o.totalPrice}
                        </span>
                        <span
                          className={`font-extrabold text-[11px] ${
                            o.status === 'accepted'
                              ? 'text-[var(--mint)]'
                              : o.status === 'rejected'
                                ? 'text-[var(--rose)]'
                                : 'text-[var(--amber)]'
                          }`}
                        >
                          {o.status === 'accepted'
                            ? '✓ Accepted!'
                            : o.status === 'rejected'
                              ? 'Declined'
                              : '⏳ Waiting for seller'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--muted)]">
                        {o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      </p>
                      {o.status === 'accepted' && o.sellerPhone && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <a
                            href={`tel:${o.sellerPhone}`}
                            className="px-3 py-1.5 rounded-full bg-[var(--surface)] text-xs font-bold text-[var(--ink)] flex items-center gap-1"
                          >
                            <Phone className="w-3.5 h-3.5" /> Call {o.sellerName}
                          </a>
                          <a
                            href={buildWhatsAppLink(
                              o.sellerPhone,
                              `Hey ${o.sellerName}! Following up on my Curfew snack order (₹${o.totalPrice}).`
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-full bg-[var(--mint)] text-white text-xs font-bold flex items-center gap-1"
                          >
                            <MessageSquare className="w-3.5 h-3.5" /> WhatsApp
                          </a>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Seller Controls & Incoming Orders */}
              {stall.isSeller && (
                <div className="space-y-2.5 pt-1">
                  {stall.sellerOrders.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-[var(--amber)] uppercase tracking-wider">
                        Incoming Orders ({stall.sellerOrders.length})
                      </p>
                      {stall.sellerOrders.map((o) => (
                        <div
                          key={o.id}
                          className="rounded-2xl bg-[var(--surface-soft)] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-[var(--ink)]">
                                {o.buyerName} · {o.buyerBlock} — ₹{o.totalPrice}
                              </p>
                              <p className="text-[11px] text-[var(--muted)]">
                                {o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                              </p>
                              {o.note && (
                                <p className="text-[11px] italic text-[var(--muted)] mt-0.5">
                                  &ldquo;{o.note}&rdquo;
                                </p>
                              )}
                            </div>

                            {o.status === 'pending' && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() => handleOrderAction(o.id, 'accept')}
                                  className="w-8 h-8 rounded-full bg-[var(--mint)] text-white flex items-center justify-center cursor-pointer"
                                  title="Accept & unlock buyer phone"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleOrderAction(o.id, 'reject')}
                                  className="w-8 h-8 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] flex items-center justify-center cursor-pointer"
                                  title="Decline"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>

                          {o.status === 'accepted' && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]">
                              <div className="flex items-center gap-1.5">
                                {o.buyerPhone && (
                                  <>
                                    <a
                                      href={`tel:${o.buyerPhone}`}
                                      className="px-2.5 py-1 rounded-full bg-[var(--surface)] text-xs font-bold text-[var(--ink)] flex items-center gap-1"
                                    >
                                      <Phone className="w-3 h-3" /> Call Buyer
                                    </a>
                                    <a
                                      href={buildWhatsAppLink(
                                        o.buyerPhone,
                                        `Hey ${o.buyerName}, your snacks (₹${o.totalPrice}) are ready for ${o.buyerBlock}!`
                                      )}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-2.5 py-1 rounded-full bg-[var(--mint)] text-white text-xs font-bold flex items-center gap-1"
                                    >
                                      <MessageSquare className="w-3 h-3" /> WA
                                    </a>
                                  </>
                                )}
                              </div>
                              <button
                                onClick={() => handleOrderAction(o.id, 'complete')}
                                className="px-3 py-1 rounded-full bg-[var(--ink)] text-[var(--bg)] text-[11px] font-bold cursor-pointer"
                              >
                                Mark Done
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      onClick={() => handleToggleOpen(stall)}
                      className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                        stall.isOpen
                          ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                          : 'bg-[var(--mint)] text-white'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {stall.isOpen ? 'Close Stall' : 'Open for 3 hrs'}
                    </button>
                    <button
                      onClick={() => handleDeleteStall(stall.id)}
                      className="text-xs font-bold text-[var(--rose)] flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Stall
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Floating Cart Request Bar (when buyer selects snacks) */}
      {cartCount > 0 && activeCartStall && (
        <div className="fixed bottom-[148px] left-1/2 -translate-x-1/2 w-[92%] max-w-[428px] z-25">
          <button
            onClick={() => setCheckoutOpen(true)}
            className="animate-pop w-full btn-accent py-3.5 px-5 shadow-xl flex items-center justify-between text-sm cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" />
              {cartCount} item{cartCount > 1 ? 's' : ''} · ₹{cartTotal}
            </span>
            <span className="font-extrabold">Request Order →</span>
          </button>
        </div>
      )}

      {/* Buyer Order Confirm Modal */}
      <ModalSheet
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title="Send Snack Request"
        subtitle="Your phone unlocks only if the seller accepts"
      >
        <form onSubmit={handlePlaceOrder} className="space-y-3.5">
          <div className="rounded-2xl bg-[var(--surface-soft)] p-3 text-xs space-y-1">
            {activeCartStall &&
              Object.entries(cart.items).map(([itemId, qty]) => {
                const it = activeCartStall.items.find((i) => i.id === itemId);
                if (!it) return null;
                return (
                  <div key={itemId} className="flex justify-between font-semibold">
                    <span>{qty}× {it.name}</span>
                    <span>₹{it.price * qty}</span>
                  </div>
                );
              })}
            <div className="border-t border-[var(--border)] pt-1.5 mt-1.5 flex justify-between font-extrabold text-[var(--ink)]">
              <span>Total (Pay UPI/Cash on delivery)</span>
              <span>₹{cartTotal}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Your name"
              className="curfew-input text-xs"
            />
            <select
              value={buyerBlock}
              onChange={(e) => setBuyerBlock(e.target.value)}
              className="curfew-input text-xs"
            >
              {(activeCartStall?.deliveryBlocks || CAMPUS_BLOCKS).map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          <input
            type="tel"
            required
            value={buyerPhone}
            onChange={(e) => setBuyerPhone(e.target.value)}
            placeholder="10-digit phone (revealed on accept)"
            className="curfew-input text-xs"
          />

          <input
            type="text"
            value={buyerNote}
            onChange={(e) => setBuyerNote(e.target.value)}
            placeholder="Optional note (e.g. Meet near B2 gate)"
            className="curfew-input text-xs"
          />

          <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--mint)] shrink-0" />
            <span>Phone auto-wipes once order completes. Never saved to profile.</span>
          </div>

          <button type="submit" disabled={ordering} className="btn-accent w-full py-3.5 text-sm cursor-pointer">
            {ordering ? 'Sending...' : `Send Request · ₹${cartTotal}`}
          </button>
        </form>
      </ModalSheet>

      {/* Open / Update Seller Night-Stall Sheet */}
      <ModalSheet
        open={createOpen}
        onClose={onCloseCreate}
        title="Open Your Night Stall"
        subtitle="One menu card · Your room number is never shown"
      >
        <form onSubmit={handleSaveStall} className="space-y-4">
          <input
            type="text"
            required
            value={stallName}
            onChange={(e) => setStallName(e.target.value)}
            placeholder="Stall name (e.g. Midnight Maggi & Munchies)"
            className="curfew-input"
          />

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="Your name"
              className="curfew-input text-xs"
            />
            <select
              value={openMinutes}
              onChange={(e) => setOpenMinutes(Number(e.target.value))}
              className="curfew-input text-xs"
            >
              <option value={60}>Open for 1 hr</option>
              <option value={120}>Open for 2 hrs</option>
              <option value={180}>Open for 3 hrs</option>
              <option value={300}>Open for 5 hrs</option>
            </select>
          </div>

          <input
            type="tel"
            required
            value={sellerPhone}
            onChange={(e) => setSellerPhone(e.target.value)}
            placeholder="10-digit phone (only shown to orders you accept)"
            className="curfew-input text-xs"
          />

          {/* Selectable Delivery Blocks */}
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Blocks you can deliver to
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CAMPUS_BLOCKS.map((blk) => {
                const selected = deliveryBlocks.includes(blk);
                return (
                  <button
                    type="button"
                    key={blk}
                    onClick={() => toggleDeliveryBlock(blk)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      selected
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                    }`}
                  >
                    {selected ? '✓ ' : ''}{blk}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Menu Items Builder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[var(--ink)]">Menu items &amp; prices</label>
              <button
                type="button"
                onClick={() => setMenuDraft((prev) => [...prev, { name: '', price: '' }])}
                className="text-xs font-bold text-[var(--accent)] cursor-pointer"
              >
                + Add item
              </button>
            </div>
            {menuDraft.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={row.name}
                  onChange={(e) =>
                    setMenuDraft((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                    )
                  }
                  placeholder="Snack name"
                  className="curfew-input text-xs flex-1"
                />
                <input
                  type="number"
                  required
                  min={1}
                  max={5000}
                  value={row.price}
                  onChange={(e) =>
                    setMenuDraft((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, price: e.target.value } : r))
                    )
                  }
                  placeholder="₹"
                  className="curfew-input text-xs w-20"
                />
                {menuDraft.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMenuDraft((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[var(--muted)] hover:text-[var(--rose)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <input
            type="text"
            value={stallNote}
            onChange={(e) => setStallNote(e.target.value)}
            placeholder="Optional note (e.g. Free delivery above ₹50)"
            className="curfew-input text-xs"
          />

          <button type="submit" disabled={savingStall} className="btn-ink w-full py-3.5 text-sm cursor-pointer">
            {savingStall ? 'Opening stall...' : 'Go Live Now'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
