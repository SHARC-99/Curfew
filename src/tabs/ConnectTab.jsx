import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Users,
  ExternalLink,
  Megaphone,
  Send,
  Trash2,
  Check,
  Hand,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { formatDayAndTime, formatShortTime, toLocalDateTimeInput } from '../lib/time.js';
import ModalSheet from '../components/ModalSheet.jsx';
import { EVENT_CATEGORIES, CAMPUS_VENUES } from '../../shared/campusConfig.js';

const catMap = Object.fromEntries(EVENT_CATEGORIES.map((c) => [c.id, c]));

export default function ConnectTab({ createOpen, onCloseCreate, showToast }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [catFilter, setCatFilter] = useState('all');
  const [updateInputs, setUpdateInputs] = useState({});

  // Create Event Form
  const defaultStart = new Date(Date.now() + 60 * 60 * 1000);
  const defaultEnd = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const [title, setTitle] = useState('');
  const [hostLabel, setHostLabel] = useState('');
  const [category, setCategory] = useState('sports');
  const [venue, setVenue] = useState(CAMPUS_VENUES[0]);
  const [customVenue, setCustomVenue] = useState('');
  const [startsAt, setStartsAt] = useState(toLocalDateTimeInput(defaultStart));
  const [endsAt, setEndsAt] = useState(toLocalDateTimeInput(defaultEnd));
  const [maxSpots, setMaxSpots] = useState('');
  const [description, setDescription] = useState('');
  const [externalLink, setExternalLink] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [creating, setCreating] = useState(false);

  async function fetchEvents() {
    try {
      const res = await api(`/connect?category=${encodeURIComponent(catFilter)}`);
      setEvents(res.events || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchEvents();
    const socket = getSocket();
    const onUpdated = () => fetchEvents();
    socket.on('connect:updated', onUpdated);
    return () => socket.off('connect:updated', onUpdated);
  }, [catFilter]);

  async function handleCreateEvent(e) {
    e.preventDefault();
    setCreating(true);
    try {
      await api('/connect', {
        method: 'POST',
        body: {
          title,
          hostLabel,
          category,
          venue: venue === 'Other' ? customVenue : venue,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          maxSpots: maxSpots ? Number(maxSpots) : null,
          description,
          externalLink,
          contactInfo,
        },
      });
      onCloseCreate?.();
      setTitle('');
      setDescription('');
      setExternalLink('');
      setContactInfo('');
      setMaxSpots('');
      await fetchEvents();
      showToast('Campus event announced!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleRsvp(eventId) {
    try {
      const res = await api(`/connect/${eventId}/rsvp`, { method: 'POST' });
      await fetchEvents();
      showToast(
        res.isGoing
          ? "You're in! Host updates panel unlocked."
          : 'Removed from event.',
        res.isGoing ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handlePostUpdate(e, eventId) {
    e.preventDefault();
    const message = (updateInputs[eventId] || '').trim();
    if (!message) return;
    try {
      await api(`/connect/${eventId}/updates`, {
        method: 'POST',
        body: { message },
      });
      setUpdateInputs((prev) => ({ ...prev, [eventId]: '' }));
      await fetchEvents();
      showToast('Update posted to everyone going!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDelete(eventId) {
    try {
      await api(`/connect/${eventId}`, { method: 'DELETE' });
      await fetchEvents();
      showToast('Event deleted.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  return (
    <div className="px-4 pt-2 pb-32 space-y-4">
      <div>
        <h1 className="font-serif-display text-[26px] font-bold text-[var(--ink)] leading-none">
          Connect
        </h1>
        <p className="text-xs text-[var(--muted)] mt-1">
          Campus events, pickup games &amp; club meetups · Auto-expires when done
        </p>
      </div>

      {/* Category Filter Strip */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          onClick={() => setCatFilter('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
            catFilter === 'all'
              ? 'bg-[var(--ink)] text-[var(--bg)]'
              : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
          }`}
        >
          ✨ All
        </button>
        {EVENT_CATEGORIES.map((c) => (
          <button
            key={c.id}
            onClick={() => setCatFilter(c.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
              catFilter === c.id
                ? 'bg-[var(--ink)] text-[var(--bg)]'
                : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
            }`}
          >
            {c.emoji} {c.label}
          </button>
        ))}
      </div>

      {/* Calendar-Stub Event Cards */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="curfew-card h-36 animate-pulse" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="curfew-card p-7 text-center space-y-2">
          <div className="text-3xl">⚽</div>
          <h3 className="font-serif-display text-xl font-bold text-[var(--ink)]">
            Nothing announced yet
          </h3>
          <p className="text-xs text-[var(--muted)] max-w-[260px] mx-auto">
            Need players for football or hosting a club jam in the auditorium? Tap <strong>+ Post Event</strong>!
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {events.map((ev) => {
            const meta = catMap[ev.category] || { emoji: '✨', label: 'Event', tint: 'indigo' };
            const isFull = ev.maxSpots && ev.rsvpCount >= ev.maxSpots && !ev.isGoing;

            return (
              <div key={ev.id} className="curfew-card p-4 space-y-3">
                <div className="flex items-start gap-3">
                  {/* Playful Calendar Stub Tile */}
                  <div
                    className={`w-14 rounded-2xl tint-${meta.tint} py-2 px-1.5 text-center shrink-0`}
                  >
                    <div className="text-lg leading-none">{meta.emoji}</div>
                    <div className="text-[10px] font-extrabold mt-1 leading-tight">
                      {formatShortTime(ev.startsAt)}
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-[15px] text-[var(--ink)] leading-snug">
                        {ev.title}
                      </h3>
                      {ev.isHost && (
                        <button
                          onClick={() => handleDelete(ev.id)}
                          className="text-[var(--muted)] hover:text-[var(--rose)] p-1 cursor-pointer"
                          title="Delete event"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-[var(--muted)] mt-0.5">
                      by <strong className="text-[var(--ink)]">{ev.hostLabel}</strong> ·{' '}
                      {formatDayAndTime(ev.startsAt)}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-semibold text-[var(--muted)]">
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-soft)] text-[var(--ink)]">
                        <MapPin className="w-3 h-3 text-[var(--accent)]" /> {ev.venue}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {ev.maxSpots ? `${ev.rsvpCount}/${ev.maxSpots} spots` : `${ev.rsvpCount} in`}
                      </span>
                    </div>
                  </div>
                </div>

                {ev.description && (
                  <p className="text-xs text-[var(--muted)] leading-relaxed">{ev.description}</p>
                )}

                {/* Optional External Link / Contact + "I'm In" CTA */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2 min-w-0">
                    {ev.externalLink && (
                      <a
                        href={ev.externalLink.startsWith('http') ? ev.externalLink : `https://${ev.externalLink}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-full bg-[var(--surface-soft)] text-[11px] font-bold text-[var(--accent)] flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Link
                      </a>
                    )}
                    {ev.contactInfo && (
                      <span className="text-[11px] font-semibold text-[var(--muted)] truncate">
                        📞 {ev.contactInfo}
                      </span>
                    )}
                  </div>

                  {!ev.isHost ? (
                    <button
                      onClick={() => handleToggleRsvp(ev.id)}
                      disabled={isFull}
                      className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                        ev.isGoing
                          ? 'bg-[var(--mint-soft)] text-[var(--mint)]'
                          : 'btn-ink'
                      }`}
                    >
                      {ev.isGoing ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> I&apos;m In
                        </>
                      ) : (
                        <>
                          <Hand className="w-3.5 h-3.5" /> {isFull ? 'Full' : "I'm In"}
                        </>
                      )}
                    </button>
                  ) : (
                    <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
                      You&apos;re Host
                    </span>
                  )}
                </div>

                {/* HOST-ONLY UPDATES PANEL (Unlocked once user clicks "I'm In" or is Host!) */}
                {(ev.isGoing || ev.isHost) && (
                  <div className="rounded-2xl bg-[var(--surface-soft)] p-3.5 space-y-2.5 animate-pop">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--accent)] uppercase tracking-wider">
                      <Megaphone className="w-3.5 h-3.5" />
                      <span>Host Updates (Venue &amp; Timing)</span>
                    </div>

                    {ev.updates.length === 0 ? (
                      <p className="text-xs text-[var(--muted)]">
                        {ev.isHost
                          ? 'Post an update below if venue or timing changes—everyone who tapped "I\'m In" sees it here.'
                          : 'No venue or timing changes from the host yet.'}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {ev.updates.map((u) => (
                          <div
                            key={u.id}
                            className="rounded-xl bg-[var(--surface)] px-3 py-2 text-xs flex items-start justify-between gap-2"
                          >
                            <span className="text-[var(--ink)] font-medium">{u.message}</span>
                            <span className="text-[10px] text-[var(--muted)] shrink-0">
                              {formatShortTime(u.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Only the Host sees the broadcast box */}
                    {ev.isHost && (
                      <form
                        onSubmit={(e) => handlePostUpdate(e, ev.id)}
                        className="flex items-center gap-2 pt-1"
                      >
                        <input
                          type="text"
                          maxLength={200}
                          value={updateInputs[ev.id] || ''}
                          onChange={(e) =>
                            setUpdateInputs((prev) => ({ ...prev, [ev.id]: e.target.value }))
                          }
                          placeholder="e.g. Moved to Court 3, starting in 10m!"
                          className="curfew-input py-2 text-xs bg-[var(--surface)]"
                        />
                        <button
                          type="submit"
                          className="btn-accent w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Post Event Sheet */}
      <ModalSheet
        open={createOpen}
        onClose={onCloseCreate}
        title="Announce an Event"
        subtitle="Auto-clears once the event ends"
      >
        <form onSubmit={handleCreateEvent} className="space-y-3.5">
          <input
            type="text"
            required
            minLength={3}
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 5v5 Football Match or Robotics Club Jam"
            className="curfew-input"
          />
          <input
            type="text"
            required
            minLength={2}
            maxLength={50}
            value={hostLabel}
            onChange={(e) => setHostLabel(e.target.value)}
            placeholder="Hosted by (e.g. Coding Club or Arjun · B4)"
            className="curfew-input text-xs"
          />

          <div className="flex flex-wrap gap-1.5">
            {EVENT_CATEGORIES.map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => setCategory(c.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  category === c.id
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                }`}
              >
                {c.emoji} {c.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className="curfew-input text-xs"
            >
              {CAMPUS_VENUES.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
              <option value="Other">Custom venue...</option>
            </select>
            <input
              type="number"
              min={2}
              max={500}
              value={maxSpots}
              onChange={(e) => setMaxSpots(e.target.value)}
              placeholder="Max spots (optional)"
              className="curfew-input text-xs"
            />
          </div>

          {venue === 'Other' && (
            <input
              type="text"
              required
              value={customVenue}
              onChange={(e) => setCustomVenue(e.target.value)}
              placeholder="Enter venue name"
              className="curfew-input text-xs"
            />
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-[var(--muted)] mb-1">Starts</label>
              <input
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="curfew-input text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--muted)] mb-1">Ends</label>
              <input
                type="datetime-local"
                required
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="curfew-input text-xs"
              />
            </div>
          </div>

          <textarea
            rows={2}
            maxLength={260}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Quick details (optional)"
            className="curfew-input text-xs resize-none"
          />

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={externalLink}
              onChange={(e) => setExternalLink(e.target.value)}
              placeholder="Form / Insta link (optional)"
              className="curfew-input text-xs"
            />
            <input
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              placeholder="Contact info (optional)"
              className="curfew-input text-xs"
            />
          </div>

          <button type="submit" disabled={creating} className="btn-ink w-full py-3.5 text-sm cursor-pointer">
            {creating ? 'Posting...' : 'Publish Event'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
