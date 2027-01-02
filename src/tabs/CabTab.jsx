import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Phone,
  MessageSquare,
  Check,
  X,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import {
  formatDayAndTime,
  toLocalDateTimeInput,
  buildWhatsAppLink,
} from '../lib/time.js';
import { loadLocalContact, saveLocalContact } from '../lib/localContact.js';
import ModalSheet from '../components/ModalSheet.jsx';
import { CAB_LOCATIONS, CAMPUS_BLOCKS } from '../../shared/campusConfig.js';

const locEmoji = Object.fromEntries(CAB_LOCATIONS.map((l) => [l.id, l.emoji]));

export default function CabTab({ createOpen, onCloseCreate, showToast }) {
  const [cabs, setCabs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dirFilter, setDirFilter] = useState('all'); // all | from_campus | to_campus

  // Post Cab Form State
  const saved = loadLocalContact();
  const defaultDep = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const [direction, setDirection] = useState('from_campus');
  const [locationId, setLocationId] = useState('railway');
  const [landmark, setLandmark] = useState('');
  const [departureTime, setDepartureTime] = useState(toLocalDateTimeInput(defaultDep));
  const [bufferMinutes, setBufferMinutes] = useState(30);
  const [seatsNeeded, setSeatsNeeded] = useState(2);
  const [genderPref, setGenderPref] = useState('any');
  const [creatorName, setCreatorName] = useState(saved.name);
  const [creatorBlock, setCreatorBlock] = useState(saved.block);
  const [creatorPhone, setCreatorPhone] = useState(saved.phone);
  const [note, setNote] = useState('');
  const [matches, setMatches] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // Request Seat Sheet State
  const [requestTarget, setRequestTarget] = useState(null);
  const [reqName, setReqName] = useState(saved.name);
  const [reqBlock, setReqBlock] = useState(saved.block);
  const [reqPhone, setReqPhone] = useState(saved.phone);
  const [reqSeats, setReqSeats] = useState(1);
  const [reqNote, setReqNote] = useState('');
  const [requesting, setRequesting] = useState(false);

  async function fetchCabs() {
    try {
      const res = await api('/cab');
      setCabs(res.cabs || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCabs();
    const socket = getSocket();
    const onUpdated = () => fetchCabs();
    socket.on('cab:updated', onUpdated);
    return () => socket.off('cab:updated', onUpdated);
  }, []);

  // Smart live time-buffer matcher whenever user edits route/time inside Create sheet
  useEffect(() => {
    if (!createOpen || !departureTime) return;
    const timer = setTimeout(async () => {
      try {
        const res = await api('/cab/match', {
          method: 'POST',
          body: {
            direction,
            locationId,
            departureTime: new Date(departureTime).toISOString(),
            bufferMinutes,
            genderPref,
          },
        });
        setMatches(res.matches || []);
      } catch {
        setMatches([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [createOpen, direction, locationId, departureTime, bufferMinutes, genderPref]);

  async function handleCreateCab(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      saveLocalContact({ name: creatorName, block: creatorBlock, phone: creatorPhone });
      await api('/cab', {
        method: 'POST',
        body: {
          creatorName,
          creatorBlock,
          creatorPhone,
          direction,
          locationId,
          landmark,
          departureTime: new Date(departureTime).toISOString(),
          bufferMinutes: Number(bufferMinutes),
          seatsNeeded: Number(seatsNeeded),
          genderPref,
          note,
        },
      });
      onCloseCreate?.();
      setLandmark('');
      setNote('');
      await fetchCabs();
      showToast('Cab boarding pass posted!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestSeat(e) {
    e.preventDefault();
    if (!requestTarget) return;
    setRequesting(true);
    try {
      saveLocalContact({ name: reqName, block: reqBlock, phone: reqPhone });
      await api(`/cab/${requestTarget.id}/request`, {
        method: 'POST',
        body: {
          requesterName: reqName,
          requesterBlock: reqBlock,
          requesterPhone: reqPhone,
          seatsRequested: Number(reqSeats),
          note: reqNote,
        },
      });
      setRequestTarget(null);
      setReqNote('');
      await fetchCabs();
      showToast('Seat requested! Phone stays private until accepted.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRequesting(false);
    }
  }

  async function handleRespond(cabId, reqId, action) {
    try {
      await api(`/cab/${cabId}/requests/${reqId}/respond`, {
        method: 'POST',
        body: { action },
      });
      await fetchCabs();
      showToast(
        action === 'accept'
          ? 'Rider accepted! Confirmed phone numbers unlocked.'
          : 'Request declined.',
        action === 'accept' ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleCloseCab(cabId) {
    try {
      await api(`/cab/${cabId}/close`, { method: 'POST' });
      await fetchCabs();
      showToast('Cab closed & temporary contacts wiped.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const visibleCabs = cabs.filter((c) => dirFilter === 'all' || c.direction === dirFilter);

  return (
    <div className="px-4 pt-2 pb-32 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-serif-display text-[26px] font-bold text-[var(--ink)] leading-none">
            Cab Pool
          </h1>
          <p className="text-xs text-[var(--muted)] mt-1">
            Split fares · Phone unlocks only on mutual accept
          </p>
        </div>
      </div>

      {/* Direction Segmented Filter */}
      <div className="grid grid-cols-3 bg-[var(--surface-soft)] p-1 rounded-full">
        {[
          { id: 'all', label: 'All Rides' },
          { id: 'from_campus', label: 'From Campus' },
          { id: 'to_campus', label: 'To Campus' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setDirFilter(f.id)}
            className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
              dirFilter === f.id
                ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                : 'text-[var(--muted)]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Cab Boarding-Pass Cards */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="curfew-card h-40 animate-pulse" />
          ))}
        </div>
      ) : visibleCabs.length === 0 ? (
        <div className="curfew-card p-7 text-center space-y-2">
          <div className="text-3xl">🚕</div>
          <h3 className="font-serif-display text-xl font-bold text-[var(--ink)]">
            No active cab rides yet
          </h3>
          <p className="text-xs text-[var(--muted)] max-w-[260px] mx-auto">
            Heading to the airport or station? Tap <strong>+ Post Cab</strong> and we&apos;ll auto-match anyone traveling near your time.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleCabs.map((c) => {
            const fromLabel = c.direction === 'from_campus' ? 'Campus' : c.locationLabel;
            const toLabel = c.direction === 'from_campus' ? c.locationLabel : 'Campus';
            const isFull = c.status === 'full' || c.seatsLeft === 0;

            return (
              <div key={c.id} className="curfew-card p-4 space-y-3">
                {/* Boarding Pass Route Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-10 h-10 rounded-2xl tint-sky flex items-center justify-center text-lg shrink-0">
                      {locEmoji[c.locationId] || '🚕'}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-extrabold text-[15px] text-[var(--ink)]">
                        <span className="truncate">{fromLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{toLabel}</span>
                      </div>
                      <p className="text-[11px] text-[var(--muted)]">
                        by {c.creatorName} ({c.creatorBlock})
                        {c.landmark ? ` · ${c.landmark}` : ''}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full shrink-0 ${
                      isFull
                        ? 'bg-[var(--surface-soft)] text-[var(--muted)]'
                        : 'bg-[var(--mint-soft)] text-[var(--mint)]'
                    }`}
                  >
                    {isFull ? 'Full' : `${c.seatsLeft} left`}
                  </span>
                </div>

                {/* Dashed Ticket Divider */}
                <div className="border-t border-dashed border-[var(--border)]" />

                {/* Time, Buffer, Gender & Visual Seat Dots */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
                    <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{formatDayAndTime(c.departureTime)}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--surface-soft)] text-[var(--muted)]">
                      ±{c.bufferMinutes}m
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {c.genderPref !== 'any' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full tint-rose">
                        {c.genderPref === 'female_only' ? 'Female only' : 'Male only'}
                      </span>
                    )}
                    <div className="flex items-center gap-1" title={`${c.seatsJoined}/${c.seatsNeeded} joined`}>
                      {Array.from({ length: c.seatsNeeded }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`w-2.5 h-2.5 rounded-full ${
                            idx < c.seatsJoined
                              ? 'bg-[var(--accent)]'
                              : 'border-2 border-[var(--border)] bg-transparent'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {c.note && (
                  <p className="text-xs text-[var(--muted)] bg-[var(--surface-soft)]/70 rounded-xl px-3 py-2">
                    {c.note}
                  </p>
                )}

                {/* Pending Requests (Owner View — NO phone numbers yet!) */}
                {c.isOwner && c.pendingRequests.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <p className="text-[11px] font-bold text-[var(--amber)] uppercase tracking-wider">
                      Pending Requests ({c.pendingRequests.length})
                    </p>
                    {c.pendingRequests.map((pr) => (
                      <div
                        key={pr.id}
                        className="rounded-2xl bg-[var(--surface-soft)] p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--ink)]">
                            {pr.name} · {pr.block} ({pr.seatsRequested} seat{pr.seatsRequested > 1 ? 's' : ''})
                          </p>
                          {pr.note && <p className="text-[11px] text-[var(--muted)]">{pr.note}</p>}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleRespond(c.id, pr.id, 'accept')}
                            className="w-8 h-8 rounded-full bg-[var(--mint)] text-white flex items-center justify-center cursor-pointer"
                            title="Accept & unlock phone"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleRespond(c.id, pr.id, 'reject')}
                            className="w-8 h-8 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] flex items-center justify-center cursor-pointer"
                            title="Decline"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Confirmed Riders Drawer (Unlocked ONLY for Owner + Mutually Accepted Riders!) */}
                {c.confirmedRiders.length > 0 && (c.isOwner ? c.confirmedRiders.length > 1 : true) && (
                  <div className="rounded-2xl bg-[var(--mint-soft)]/60 border border-[var(--mint)]/30 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--mint)]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Confirmed Riders · Contacts Unlocked</span>
                    </div>
                    {c.confirmedRiders.map((rider, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-bold text-[var(--ink)]">{rider.name}</span>
                          <span className="text-[var(--muted)]"> · {rider.block}</span>
                          {rider.role === 'host' && (
                            <span className="ml-1.5 text-[10px] font-bold text-[var(--accent)]">
                              Host
                            </span>
                          )}
                        </div>
                        {rider.phone && (
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`tel:${rider.phone}`}
                              className="px-2.5 py-1 rounded-full bg-[var(--surface)] text-[var(--ink)] font-bold text-[11px] flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3" /> Call
                            </a>
                            <a
                              href={buildWhatsAppLink(
                                rider.phone,
                                `Hey ${rider.name}! Connecting from Curfew for the ${fromLabel} to ${toLabel} cab.`
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-full bg-[var(--mint)] text-white font-bold text-[11px] flex items-center gap-1"
                            >
                              <MessageSquare className="w-3 h-3" /> WA
                            </a>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Bottom Action Area */}
                <div className="flex items-center justify-between pt-1">
                  {c.isOwner ? (
                    <button
                      onClick={() => handleCloseCab(c.id)}
                      className="text-xs font-bold text-[var(--rose)] flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Close ride &amp; wipe phones
                    </button>
                  ) : c.myRequest?.status === 'pending' ? (
                    <span className="text-xs font-bold text-[var(--amber)]">
                      ⏳ Request sent · Waiting for host to accept
                    </span>
                  ) : c.myRequest?.status === 'accepted' ? (
                    <span className="text-xs font-bold text-[var(--mint)]">
                      ✓ Seat confirmed! Coordinate above
                    </span>
                  ) : c.myRequest?.status === 'rejected' ? (
                    <span className="text-xs font-semibold text-[var(--muted)]">
                      Request declined by host
                    </span>
                  ) : !isFull ? (
                    <button
                      onClick={() => {
                        setRequestTarget(c);
                        setReqSeats(1);
                      }}
                      className="btn-ink w-full py-2.5 text-xs cursor-pointer"
                    >
                      Request Seat
                    </button>
                  ) : (
                    <span className="text-xs font-semibold text-[var(--muted)]">Cab is full</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Post Cab Sheet (with Live Time-Buffer Match Preview!) */}
      <ModalSheet
        open={createOpen}
        onClose={onCloseCreate}
        title="Post a Cab Pool"
        subtitle="We check existing rides near your time first"
      >
        <form onSubmit={handleCreateCab} className="space-y-4">
          <div className="grid grid-cols-2 bg-[var(--surface-soft)] p-1 rounded-full">
            {[
              { id: 'from_campus', label: 'Campus ➔ Out' },
              { id: 'to_campus', label: 'Out ➔ Campus' },
            ].map((d) => (
              <button
                type="button"
                key={d.id}
                onClick={() => setDirection(d.id)}
                className={`py-2 rounded-full text-xs font-bold cursor-pointer ${
                  direction === d.id ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--muted)]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          {/* Standardized Campus Location Chips */}
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">Destination</label>
            <div className="flex flex-wrap gap-1.5">
              {CAB_LOCATIONS.map((loc) => (
                <button
                  type="button"
                  key={loc.id}
                  onClick={() => setLocationId(loc.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    locationId === loc.id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                  }`}
                >
                  {loc.emoji} {loc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Departure time
              </label>
              <input
                type="datetime-local"
                required
                value={departureTime}
                onChange={(e) => setDepartureTime(e.target.value)}
                className="curfew-input text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Time buffer
              </label>
              <select
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(Number(e.target.value))}
                className="curfew-input text-xs"
              >
                <option value={15}>± 15 mins</option>
                <option value={30}>± 30 mins</option>
                <option value={60}>± 1 hour</option>
                <option value={120}>± 2 hours</option>
              </select>
            </div>
          </div>

          {/* LIVE MATCHING CAB CARDS FOUND! */}
          {matches.length > 0 && (
            <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 p-3.5 space-y-2 animate-pop">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--accent)]">
                <Sparkles className="w-4 h-4" />
                <span>{matches.length} matching ride(s) near your time!</span>
              </div>
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-[var(--surface)] p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="text-xs">
                    <p className="font-bold text-[var(--ink)]">
                      {formatDayAndTime(m.departureTime)} · {m.seatsLeft} seat(s) left
                    </p>
                    <p className="text-[11px] text-[var(--muted)]">
                      by {m.creatorName} ({m.creatorBlock})
                    </p>
                  </div>
                  {!m.isOwner && !m.myRequest && (
                    <button
                      type="button"
                      onClick={() => {
                        onCloseCreate?.();
                        setRequestTarget(m);
                      }}
                      className="btn-accent px-3 py-1.5 text-[11px] shrink-0 cursor-pointer"
                    >
                      Join instead
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                People needed
              </label>
              <select
                value={seatsNeeded}
                onChange={(e) => setSeatsNeeded(Number(e.target.value))}
                className="curfew-input text-xs"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n} more {n === 1 ? 'person' : 'people'}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--ink)] mb-1">
                Preference
              </label>
              <select
                value={genderPref}
                onChange={(e) => setGenderPref(e.target.value)}
                className="curfew-input text-xs"
              >
                <option value="any">Anyone</option>
                <option value="female_only">Female only</option>
                <option value="male_only">Male only</option>
              </select>
            </div>
          </div>

          <input
            type="text"
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
            placeholder="Optional terminal / landmark (e.g. Terminal 2)"
            className="curfew-input text-xs"
          />

          <div className="border-t border-[var(--border)] pt-3 space-y-2.5">
            <p className="text-[11px] text-[var(--muted)] font-semibold">
              Temporary ticket contact (never saved to your profile, auto-wipes after trip):
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder="Your first name"
                className="curfew-input text-xs"
              />
              <select
                value={creatorBlock}
                onChange={(e) => setCreatorBlock(e.target.value)}
                className="curfew-input text-xs"
              >
                {CAMPUS_BLOCKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <input
              type="tel"
              required
              value={creatorPhone}
              onChange={(e) => setCreatorPhone(e.target.value)}
              placeholder="10-digit phone (revealed only after you accept a rider)"
              className="curfew-input text-xs"
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-ink w-full py-3.5 text-sm cursor-pointer">
            {submitting ? 'Posting...' : 'Post New Cab Ticket'}
          </button>
        </form>
      </ModalSheet>

      {/* Request Seat Modal */}
      <ModalSheet
        open={Boolean(requestTarget)}
        onClose={() => setRequestTarget(null)}
        title="Request a Seat"
        subtitle="Your phone number stays hidden until the owner accepts you"
      >
        {requestTarget && (
          <form onSubmit={handleRequestSeat} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={reqName}
                onChange={(e) => setReqName(e.target.value)}
                placeholder="Your name"
                className="curfew-input text-xs"
              />
              <select
                value={reqBlock}
                onChange={(e) => setReqBlock(e.target.value)}
                className="curfew-input text-xs"
              >
                {CAMPUS_BLOCKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <input
              type="tel"
              required
              value={reqPhone}
              onChange={(e) => setReqPhone(e.target.value)}
              placeholder="10-digit phone number"
              className="curfew-input text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={reqSeats}
                onChange={(e) => setReqSeats(Number(e.target.value))}
                className="curfew-input text-xs"
              >
                {Array.from({ length: requestTarget.seatsLeft || 1 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n} seat{n > 1 ? 's' : ''}</option>
                ))}
              </select>
              <input
                type="text"
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="Note (e.g. 1 suitcase)"
                className="curfew-input text-xs"
              />
            </div>
            <button type="submit" disabled={requesting} className="btn-accent w-full py-3.5 text-sm cursor-pointer">
              {requesting ? 'Sending...' : 'Send Seat Request'}
            </button>
          </form>
        )}
      </ModalSheet>
    </div>
  );
}
