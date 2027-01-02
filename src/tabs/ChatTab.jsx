import React, { useEffect, useRef, useState } from 'react';
import {
  Moon,
  Lock,
  Globe,
  Users,
  Send,
  ArrowLeft,
  Copy,
  ShieldAlert,
  Ban,
  Clock,
  Flag,
  Trash2,
  LogOut,
  Crown,
  Ticket,
  Car,
  Sparkles,
  UtensilsCrossed,
  UserCheck,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getSocket } from '../lib/socket.js';
import { formatCountdown, formatShortTime } from '../lib/time.js';
import ModalSheet from '../components/ModalSheet.jsx';
import {
  CHAT_TOPICS,
  ROOM_CAPACITIES,
  ROOM_EMOJIS,
  ROOM_TINTS,
} from '../../shared/campusConfig.js';

export default function ChatTab({
  user,
  alias,
  curfew,
  onCurfewUpdated,
  onNavigateTab,
  createOpen,
  onCloseCreate,
  onActiveRoomChange,
  showToast,
}) {
  const [subTab, setSubTab] = useState('joined'); // joined | communities
  const [joinedRooms, setJoinedRooms] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

  // Active open chat room state
  const [activeRoom, setActiveRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [onlineCount, setOnlineCount] = useState(1);
  const [msgInput, setMsgInput] = useState('');
  const [sending, setSending] = useState(false);
  const [hostBans, setHostBans] = useState([]);
  const [roomInfoOpen, setRoomInfoOpen] = useState(false);

  // Action sheet for tapping a message (Host Temp/Perm Ban + Report)
  const [selectedMsg, setSelectedMsg] = useState(null);
  const [banReason, setBanReason] = useState('');
  const [reportReason, setReportReason] = useState('');

  // Create room form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newVisibility, setNewVisibility] = useState('public');
  const [newTopic, setNewTopic] = useState('chilling');
  const [newEmoji, setNewEmoji] = useState('🌙');
  const [newTint, setNewTint] = useState('indigo');
  const [newCap, setNewCap] = useState(50);
  const [creating, setCreating] = useState(false);

  const messagesEndRef = useRef(null);

  // Live 1s countdown tick
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    onActiveRoomChange?.(Boolean(activeRoom));
  }, [activeRoom, onActiveRoomChange]);

  async function fetchRooms() {
    try {
      const res = await api('/chat/rooms');
      setJoinedRooms(res.joined || []);
      setCommunities(res.communities || []);
      if (res.curfew) onCurfewUpdated?.(res.curfew);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchRooms();
    const socket = getSocket();
    const onRoomsUpdated = () => fetchRooms();
    socket.on('chat:rooms-updated', onRoomsUpdated);
    return () => socket.off('chat:rooms-updated', onRoomsUpdated);
  }, [curfew?.isOpen]);

  // Socket.io real-time room lifecycle
  useEffect(() => {
    if (!activeRoom || !curfew?.isOpen) return;

    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const roomId = activeRoom.id;

    const handleMessage = (msg) => {
      if (msg.roomId === roomId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
    };

    const handlePresence = (data) => {
      if (data.roomId === roomId) setOnlineCount(data.onlineCount);
    };

    const handleBanned = (data) => {
      if (data.roomId === roomId) {
        showToast(data.message || 'You were banned from this room.', 'error');
        setActiveRoom(null);
        fetchRooms();
      }
    };

    const handleDeleted = (data) => {
      if (data.roomId === roomId) {
        showToast('Host deleted this room.', 'info');
        setActiveRoom(null);
        fetchRooms();
      }
    };

    const handleWiped = (data) => {
      showToast(data.message || '4:00 AM wipe complete! See you at 7 PM.', 'info');
      setMessages([]);
      setActiveRoom(null);
      if (data.curfew) onCurfewUpdated?.(data.curfew);
    };

    const handleWarning = (data) => {
      showToast(data.message, 'info');
    };

    socket.on('room:message', handleMessage);
    socket.on('room:presence', handlePresence);
    socket.on('room:banned', handleBanned);
    socket.on('room:deleted', handleDeleted);
    socket.on('curfew:wiped', handleWiped);
    socket.on('curfew:warning', handleWarning);

    socket.emit('room:join', { roomId }, (ack) => {
      if (!ack?.ok) {
        showToast(ack?.error || 'Could not enter room', 'error');
        setActiveRoom(null);
        return;
      }
      setMessages(ack.messages || []);
      setOnlineCount(ack.onlineCount || 1);
    });

    // Also fetch host ban list if host
    if (activeRoom.isHost) {
      api(`/chat/rooms/${roomId}/messages`)
        .then((res) => setHostBans(res.bans || []))
        .catch(() => {});
    }

    return () => {
      socket.emit('room:leave', { roomId });
      socket.off('room:message', handleMessage);
      socket.off('room:presence', handlePresence);
      socket.off('room:banned', handleBanned);
      socket.off('room:deleted', handleDeleted);
      socket.off('curfew:wiped', handleWiped);
      socket.off('curfew:warning', handleWarning);
    };
  }, [activeRoom?.id, curfew?.isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function handleJoinByCode(e) {
    e.preventDefault();
    const cleaned = codeInput.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      showToast('Enter a 6-digit room code.', 'error');
      return;
    }
    setJoiningCode(true);
    try {
      const res = await api('/chat/rooms/join-code', {
        method: 'POST',
        body: { code: cleaned },
      });
      setCodeInput('');
      await fetchRooms();
      setActiveRoom(res.room);
      showToast(`Joined ${res.room.name}!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setJoiningCode(false);
    }
  }

  async function handleOpenCommunity(room) {
    if (room.ban) {
      showToast(room.ban.message, 'error');
      return;
    }
    if (!room.isMember) {
      try {
        await api(`/chat/rooms/${room.id}/join`, { method: 'POST' });
        await fetchRooms();
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }
    }
    setActiveRoom({ ...room, isMember: true });
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api('/chat/rooms', {
        method: 'POST',
        body: {
          name: newName,
          description: newDesc,
          visibility: newVisibility,
          topic: newTopic,
          emoji: newEmoji,
          tint: newTint,
          maxMembers: newCap,
        },
      });
      onCloseCreate?.();
      setNewName('');
      setNewDesc('');
      await fetchRooms();
      setActiveRoom(res.room);
      showToast(`Room created! Code: ${res.room.code}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  function handleSendMessage(e) {
    e.preventDefault();
    const text = msgInput.trim();
    if (!text || !activeRoom || sending) return;
    setSending(true);
    const socket = getSocket();
    socket.emit('room:message', { roomId: activeRoom.id, text }, (ack) => {
      setSending(false);
      if (!ack?.ok) {
        showToast(ack?.error || 'Could not send message', 'error');
        return;
      }
      setMsgInput('');
    });
  }

  async function handleHostBan(banType, duration = 'tonight') {
    if (!selectedMsg || !activeRoom) return;
    try {
      const res = await api(`/chat/rooms/${activeRoom.id}/ban`, {
        method: 'POST',
        body: {
          targetUserId: selectedMsg.senderId,
          targetAlias: selectedMsg.alias,
          banType,
          duration,
          reason: banReason,
        },
      });
      setHostBans((prev) => [res.ban, ...prev.filter((b) => b.user_id !== res.ban.user_id)]);
      setSelectedMsg(null);
      setBanReason('');
      showToast(
        banType === 'permanent'
          ? `${selectedMsg.alias} permanently banned from this room.`
          : `${selectedMsg.alias} temporarily banned (${duration === '24h' ? '24h' : 'until 4 AM'}).`,
        'info'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleUnban(targetUserId) {
    if (!activeRoom) return;
    try {
      await api(`/chat/rooms/${activeRoom.id}/ban/${targetUserId}`, { method: 'DELETE' });
      setHostBans((prev) => prev.filter((b) => b.user_id !== targetUserId));
      showToast('Member unbanned.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleReportMessage() {
    if (!selectedMsg || !activeRoom) return;
    try {
      await api('/chat/report', {
        method: 'POST',
        body: {
          roomId: activeRoom.id,
          reportedUserId: selectedMsg.senderId,
          snapshotText: `${selectedMsg.alias}: ${selectedMsg.text}`,
          reason: reportReason || 'Inappropriate behavior',
        },
      });
      setSelectedMsg(null);
      setReportReason('');
      showToast('Message reported for safety review.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleLeaveRoom() {
    if (!activeRoom) return;
    await api(`/chat/rooms/${activeRoom.id}/leave`, { method: 'POST' }).catch(() => {});
    setRoomInfoOpen(false);
    setActiveRoom(null);
    fetchRooms();
    showToast('Left room.', 'info');
  }

  async function handleDeleteRoom() {
    if (!activeRoom) return;
    try {
      await api(`/chat/rooms/${activeRoom.id}`, { method: 'DELETE' });
      setRoomInfoOpen(false);
      setActiveRoom(null);
      fetchRooms();
      showToast('Room deleted.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // Countdown math synced to server nextChangeAt
  const targetMs = curfew?.nextChangeAt ? new Date(curfew.nextChangeAt).getTime() : Date.now();
  const msRemaining = Math.max(0, targetMs - nowTick);
  const cd = formatCountdown(msRemaining);
  const isLastCall = curfew?.isOpen && msRemaining <= 30 * 60 * 1000;

  // =========================================================================
  // 1. DAYTIME CLOSED SCREEN (4:00 AM – 7:00 PM) — Original Sleeping Moon Dial
  // =========================================================================
  if (!curfew?.isOpen) {
    // 15 hours daytime window (4 AM -> 7 PM) progress arc
    const totalClosedMs = 15 * 60 * 60 * 1000;
    const progress = Math.min(1, Math.max(0.06, 1 - msRemaining / totalClosedMs));
    const dashTotal = 220;
    const dashOffset = dashTotal * (1 - progress);

    return (
      <div className="px-4 pt-3 pb-28 space-y-5 animate-pop">
        <div className="curfew-card p-6 text-center relative overflow-hidden">
          {/* Playful Time-Arc Dial (Original Curfew Motif — Not a Location Radar) */}
          <div className="relative w-52 h-36 mx-auto mb-2 flex items-end justify-center">
            <svg viewBox="0 0 200 125" className="w-full h-full">
              <path
                d="M 24 105 A 76 76 0 0 1 176 105"
                fill="none"
                stroke="var(--surface-soft)"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <path
                d="M 24 105 A 76 76 0 0 1 176 105"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={dashTotal}
                strokeDashoffset={dashOffset}
                className="transition-all duration-700"
              />
              <text x="14" y="121" fontSize="9" fill="var(--muted)" fontWeight="700">4 AM</text>
              <text x="160" y="121" fontSize="9" fill="var(--accent)" fontWeight="700">7 PM</text>
            </svg>
            <div className="absolute bottom-4 w-16 h-16 rounded-[22px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shadow-sm animate-float">
              <Moon className="w-8 h-8 fill-current" />
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-soft)] text-[11px] font-bold text-[var(--muted)] mb-2">
            <Clock className="w-3 h-3" /> Chatting closed · Opens 7:00 PM – 4:00 AM
          </span>

          <h1 className="font-serif-display text-[28px] font-bold text-[var(--ink)] leading-tight">
            Chats are asleep right now.
          </h1>
          <p className="text-xs text-[var(--muted)] mt-1.5 max-w-[280px] mx-auto leading-relaxed">
            Last night&apos;s messages vanished cleanly at 4 AM. Survive lectures—doors unlock again at 7 PM!
          </p>

          {/* Tactile Countdown Tiles */}
          <div className="grid grid-cols-3 gap-2.5 max-w-[250px] mx-auto mt-5">
            {[
              { val: cd.hrs, lbl: 'Hours' },
              { val: cd.mins, lbl: 'Mins' },
              { val: cd.secs, lbl: 'Secs' },
            ].map((b) => (
              <div
                key={b.lbl}
                className="rounded-2xl bg-[var(--surface-soft)] py-3 px-2"
              >
                <div className="text-2xl font-extrabold text-[var(--ink)] tabular-nums leading-none">
                  {b.val}
                </div>
                <div className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider mt-1">
                  {b.lbl}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Helpful Daytime Shortcuts to the 24/7 Tabs */}
        <div>
          <p className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider px-1 mb-2.5">
            Open 24/7 on Campus
          </p>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'cab', label: 'Cab Pool', icon: Car, tint: 'tint-sky' },
              { id: 'connect', label: 'Events', icon: Sparkles, tint: 'tint-amber' },
              { id: 'food', label: 'Snacks', icon: UtensilsCrossed, tint: 'tint-mint' },
            ].map((q) => {
              const Icon = q.icon;
              return (
                <button
                  key={q.id}
                  onClick={() => onNavigateTab(q.id)}
                  className="curfew-card p-3.5 flex flex-col items-center gap-2 hover:border-[var(--accent)] transition-colors cursor-pointer"
                >
                  <span className={`w-10 h-10 rounded-2xl flex items-center justify-center ${q.tint}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-bold text-[var(--ink)]">{q.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. LIVE EPHEMERAL CHAT ROOM VIEW
  // =========================================================================
  if (activeRoom) {
    return (
      <div className="fixed inset-0 z-40 bg-[var(--bg)] flex justify-center">
        <div className="w-full max-w-[460px] flex flex-col h-dvh bg-[var(--bg)]">
          {/* Room Header */}
          <div className="px-3.5 py-3 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setActiveRoom(null)}
                className="w-9 h-9 rounded-full bg-[var(--surface-soft)] flex items-center justify-center text-[var(--ink)] shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className={`w-9 h-9 rounded-xl tint-${activeRoom.tint || 'indigo'} flex items-center justify-center text-lg shrink-0`}>
                {activeRoom.emoji}
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-sm text-[var(--ink)] truncate flex items-center gap-1">
                  {activeRoom.name}
                  {activeRoom.isHost && <Crown className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />}
                </h2>
                <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
                  <span className="flex items-center gap-1 font-semibold text-[var(--mint)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--mint)]" />
                    {onlineCount} live
                  </span>
                  <span>·</span>
                  <span className={isLastCall ? 'text-[var(--amber)] font-bold' : ''}>
                    Wipes in {cd.short}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(activeRoom.code);
                  showToast(`Room code ${activeRoom.code} copied!`, 'success');
                }}
                className="px-2.5 py-1.5 rounded-full bg-[var(--surface-soft)] text-[11px] font-extrabold text-[var(--ink)] flex items-center gap-1 cursor-pointer"
                title="Copy 6-digit code"
              >
                <span>{activeRoom.code}</span>
                <Copy className="w-3 h-3 text-[var(--muted)]" />
              </button>
              <button
                onClick={() => setRoomInfoOpen(true)}
                className="w-8 h-8 rounded-full bg-[var(--surface-soft)] flex items-center justify-center text-[var(--ink)] cursor-pointer"
                title="Room Info & Bans"
              >
                <ShieldAlert className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Ephemeral Banner */}
          <div
            className={`px-4 py-2 text-[11px] font-semibold flex items-center justify-between ${
              isLastCall
                ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                : 'bg-[var(--surface-soft)] text-[var(--muted)]'
            }`}
          >
            <span>
              {isLastCall
                ? `⏳ Last call! Messages self-destruct in ${cd.short}`
                : `🌙 Chatting as ${alias?.alias || 'anonymous'} · Messages wipe at 4 AM`}
            </span>
          </div>

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-2.5">
            {messages.length === 0 ? (
              <div className="text-center py-12 px-6">
                <div className="text-3xl mb-2">{activeRoom.emoji}</div>
                <p className="font-serif-display text-lg font-bold text-[var(--ink)]">
                  Fresh room, zero history.
                </p>
                <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
                  Say hi! Every message sent here lives only in volatile memory and disappears completely at 4:00 AM.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const isMine = m.senderId === user?.id;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1.5 mb-0.5 px-1">
                      <span className="text-[11px] font-bold text-[var(--muted)]">
                        {isMine ? `${m.alias} (you)` : m.alias}
                      </span>
                      {m.isHost && (
                        <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
                          Host
                        </span>
                      )}
                      <span className="text-[10px] text-[var(--muted)] opacity-75">
                        {formatShortTime(m.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isMine}
                      onClick={() => !isMine && setSelectedMsg(m)}
                      className={`max-w-[82%] text-left px-3.5 py-2.5 rounded-[20px] text-sm leading-snug break-words transition-opacity ${
                        isMine
                          ? 'bg-[var(--ink)] text-[var(--bg)] rounded-br-md'
                          : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)] rounded-bl-md hover:border-[var(--accent)] cursor-pointer'
                      }`}
                    >
                      {m.text}
                    </button>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSendMessage}
            className="p-3 bg-[var(--surface)] border-t border-[var(--border)] flex items-center gap-2"
          >
            <input
              type="text"
              maxLength={500}
              value={msgInput}
              onChange={(e) => setMsgInput(e.target.value)}
              placeholder={`Message as ${alias?.alias || 'anonymous'}...`}
              className="curfew-input py-2.5 rounded-full"
            />
            <button
              type="submit"
              disabled={!msgInput.trim() || sending}
              className="btn-accent w-11 h-11 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* Message Moderation Sheet (Host Temp/Perm Ban + Member Report) */}
          <ModalSheet
            open={Boolean(selectedMsg)}
            onClose={() => setSelectedMsg(null)}
            title={selectedMsg?.alias || 'Member'}
            subtitle="Choose a moderation or safety action"
          >
            {selectedMsg && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[var(--surface-soft)] p-3 text-xs text-[var(--ink)] italic">
                  &ldquo;{selectedMsg.text}&rdquo;
                </div>

                {activeRoom.isHost && (
                  <div className="rounded-2xl border border-[var(--border)] p-4 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--rose)]">
                      <Ban className="w-4 h-4" />
                      <span>Host Ban Controls (blocks re-entry even via 6-digit code)</span>
                    </div>
                    <input
                      type="text"
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder="Optional short reason (e.g. spamming)"
                      className="curfew-input text-xs py-2.5"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handleHostBan('temporary', 'tonight')}
                        className="py-2.5 px-3 rounded-2xl bg-[var(--amber-soft)] text-[var(--amber)] font-bold text-xs cursor-pointer"
                      >
                        ⏳ Temp Ban (Tonight)
                      </button>
                      <button
                        onClick={() => handleHostBan('temporary', '24h')}
                        className="py-2.5 px-3 rounded-2xl bg-[var(--amber-soft)] text-[var(--amber)] font-bold text-xs cursor-pointer"
                      >
                        🕒 Temp Ban (24h)
                      </button>
                    </div>
                    <button
                      onClick={() => handleHostBan('permanent')}
                      className="w-full py-2.5 px-3 rounded-2xl bg-[var(--rose)] text-white font-bold text-xs cursor-pointer"
                    >
                      🚫 Permanent Ban from Community
                    </button>
                  </div>
                )}

                <div className="rounded-2xl border border-[var(--border)] p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
                    <Flag className="w-4 h-4 text-[var(--muted)]" />
                    <span>Report Message Snapshot</span>
                  </div>
                  <input
                    type="text"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="Why are you reporting this? (harassment, spam...)"
                    className="curfew-input text-xs py-2.5"
                  />
                  <button
                    onClick={handleReportMessage}
                    className="w-full py-2.5 rounded-full bg-[var(--surface-soft)] text-xs font-bold text-[var(--ink)] cursor-pointer"
                  >
                    Submit Report
                  </button>
                </div>
              </div>
            )}
          </ModalSheet>

          {/* Room Info & Host Ban Manager Sheet */}
          <ModalSheet
            open={roomInfoOpen}
            onClose={() => setRoomInfoOpen(false)}
            title={activeRoom.name}
            subtitle={`Invite code: ${activeRoom.code} · ${activeRoom.visibility === 'public' ? 'Public Community' : 'Private Room'}`}
          >
            <div className="space-y-4">
              {activeRoom.description && (
                <p className="text-xs text-[var(--muted)] leading-relaxed">
                  {activeRoom.description}
                </p>
              )}

              {activeRoom.isHost && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">
                    Banned Users ({hostBans.length})
                  </p>
                  {hostBans.length === 0 ? (
                    <p className="text-xs text-[var(--muted)] bg-[var(--surface-soft)] rounded-2xl p-3">
                      Nobody is banned in this room. Tap any message to temp-ban or perm-ban a member.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {hostBans.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-2xl bg-[var(--surface-soft)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-bold text-[var(--ink)]">
                              {b.alias_at_ban || 'Anonymous'}
                            </p>
                            <p className="text-[11px] text-[var(--muted)]">
                              {b.ban_type === 'permanent' ? 'Permanent ban' : 'Temp ban'}
                              {b.reason ? ` · ${b.reason}` : ''}
                            </p>
                          </div>
                          <button
                            onClick={() => handleUnban(b.user_id)}
                            className="px-3 py-1.5 rounded-full bg-[var(--surface)] text-xs font-bold text-[var(--mint)] flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Unban
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                {!activeRoom.isHost ? (
                  <button
                    onClick={handleLeaveRoom}
                    className="w-full py-3 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" /> Leave Room
                  </button>
                ) : (
                  <button
                    onClick={handleDeleteRoom}
                    className="w-full py-3 rounded-full bg-[var(--rose)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Room Permanently
                  </button>
                )}
              </div>
            </div>
          </ModalSheet>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. CHAT HOME (JOINED + COMMUNITIES) DURING 7:00 PM – 4:00 AM
  // =========================================================================
  const listToShow = subTab === 'joined' ? joinedRooms : communities;

  return (
    <div className="px-4 pt-2 pb-32 space-y-4">
      {/* Live Nightly Curfew Status Pill */}
      <div
        className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold ${
          isLastCall
            ? 'bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/40'
            : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)]'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[var(--mint)] animate-pulse" />
          <span>{communities.length} campus rooms awake</span>
        </div>
        <span className="font-bold text-[11px] opacity-85">
          {isLastCall ? `⏳ Last call · ${cd.short}` : `Wipes 4 AM · ${cd.short}`}
        </span>
      </div>

      {/* Heading + Joined / Communities Segmented Switcher */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-serif-display text-[26px] font-bold text-[var(--ink)] leading-none">
          {subTab === 'joined' ? 'Your Rooms' : 'Communities'}
        </h1>
        <div className="bg-[var(--surface-soft)] p-1 rounded-full flex items-center">
          {[
            { id: 'joined', label: 'Joined' },
            { id: 'communities', label: 'Communities' },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => setSubTab(s.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                subTab === s.id
                  ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                  : 'text-[var(--muted)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6-Digit Invite Code Ticket Card (Always accessible in Joined tab) */}
      {subTab === 'joined' && (
        <form onSubmit={handleJoinByCode} className="curfew-card p-3.5 flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl tint-indigo flex items-center justify-center shrink-0">
            <Ticket className="w-5 h-5" />
          </div>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, ''))}
            placeholder="Enter 6-digit code"
            className="flex-1 bg-transparent text-sm font-extrabold tracking-[0.22em] text-[var(--ink)] placeholder:tracking-normal placeholder:font-medium placeholder:text-[var(--muted)] outline-none min-w-0"
          />
          <button
            type="submit"
            disabled={codeInput.length !== 6 || joiningCode}
            className="btn-accent px-4 py-2 text-xs shrink-0 cursor-pointer"
          >
            {joiningCode ? '...' : 'Join'}
          </button>
        </form>
      )}

      {/* Room Cards List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="curfew-card h-24 animate-pulse" />
          ))}
        </div>
      ) : listToShow.length === 0 ? (
        <div className="curfew-card p-7 text-center space-y-2.5">
          <div className="text-3xl">🌙</div>
          <h3 className="font-serif-display text-xl font-bold text-[var(--ink)]">
            {subTab === 'joined' ? 'No rooms joined yet' : 'No public communities yet'}
          </h3>
          <p className="text-xs text-[var(--muted)] max-w-[260px] mx-auto leading-relaxed">
            {subTab === 'joined'
              ? 'Punch in a friend’s 6-digit code above, explore campus Communities, or start your own room.'
              : 'Be the first to open a tonight’s campus chat room!'}
          </p>
          {subTab === 'joined' && (
            <button
              onClick={() => setSubTab('communities')}
              className="btn-ink px-5 py-2.5 text-xs mt-2 cursor-pointer"
            >
              Browse Communities
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {listToShow.map((room) => (
            <button
              key={room.id}
              onClick={() => handleOpenCommunity(room)}
              className={`w-full text-left curfew-card p-4 transition-all hover:border-[var(--accent)] cursor-pointer ${
                room.ban ? 'opacity-65 border-[var(--rose)]/40' : ''
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-12 h-12 rounded-[16px] tint-${room.tint || 'indigo'} flex items-center justify-center text-2xl shrink-0`}
                >
                  {room.emoji}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-[15px] text-[var(--ink)] truncate flex items-center gap-1.5">
                      {room.name}
                      {room.isHost && <Crown className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />}
                    </h3>
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[var(--surface-soft)] text-[var(--muted)] shrink-0 flex items-center gap-1">
                      {room.visibility === 'private' ? (
                        <>
                          <Lock className="w-2.5 h-2.5" /> {room.code}
                        </>
                      ) : (
                        <>
                          <Globe className="w-2.5 h-2.5" /> Public
                        </>
                      )}
                    </span>
                  </div>

                  {room.description && (
                    <p className="text-xs text-[var(--muted)] line-clamp-1 mt-0.5">
                      {room.description}
                    </p>
                  )}

                  <div className="flex items-center justify-between mt-2.5 text-[11px] font-semibold">
                    <div className="flex items-center gap-2.5 text-[var(--muted)]">
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {room.memberCount}/{room.maxMembers}
                      </span>
                      {room.onlineCount > 0 && (
                        <span className="text-[var(--mint)] flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--mint)]" />
                          {room.onlineCount} chatting
                        </span>
                      )}
                    </div>
                    {room.ban ? (
                      <span className="text-[var(--rose)] font-bold">Banned</span>
                    ) : room.isMember ? (
                      <span className="text-[var(--accent)] font-bold">Enter →</span>
                    ) : (
                      <span className="text-[var(--ink)] font-bold">Join →</span>
                    )}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create Room Bottom Sheet (with Live Preview!) */}
      <ModalSheet
        open={createOpen}
        onClose={onCloseCreate}
        title="Start a Curfew room"
        subtitle="Room stays reusable · Messages vanish at 4:00 AM"
      >
        <form onSubmit={handleCreateRoom} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Room name
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={60}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. B4 2 AM Chai Club"
              className="curfew-input"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Short vibe / description (optional)
            </label>
            <input
              type="text"
              maxLength={140}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="What's this room about?"
              className="curfew-input"
            />
          </div>

          {/* Public vs Private Toggle */}
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Who can find it?
            </label>
            <div className="grid grid-cols-2 bg-[var(--surface-soft)] p-1 rounded-full">
              {[
                { id: 'public', label: '🌍 Public Community' },
                { id: 'private', label: '🔒 Private (6-Digit Code)' },
              ].map((v) => (
                <button
                  type="button"
                  key={v.id}
                  onClick={() => setNewVisibility(v.id)}
                  className={`py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    newVisibility === v.id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          {/* Topic Chips */}
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">Topic</label>
            <div className="flex flex-wrap gap-1.5">
              {CHAT_TOPICS.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    setNewTopic(t.id);
                    setNewEmoji(t.emoji);
                    setNewTint(t.tint);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    newTopic === t.id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'bg-[var(--surface-soft)] text-[var(--ink)]'
                  }`}
                >
                  {t.emoji} {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Max Capacity Segmented Selector */}
          <div>
            <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Member limit
            </label>
            <div className="grid grid-cols-5 bg-[var(--surface-soft)] p-1 rounded-2xl">
              {ROOM_CAPACITIES.map((cap) => (
                <button
                  type="button"
                  key={cap}
                  onClick={() => setNewCap(cap)}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    newCap === cap ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {cap}
                </button>
              ))}
            </div>
          </div>

          {/* Sticker Emoji + Color Picker */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[var(--ink)]">Sticker &amp; tint</label>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {ROOM_EMOJIS.map((em) => (
                <button
                  type="button"
                  key={em}
                  onClick={() => setNewEmoji(em)}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 cursor-pointer ${
                    newEmoji === em
                      ? 'ring-2 ring-[var(--accent)] bg-[var(--surface-soft)]'
                      : 'bg-[var(--surface-soft)]/60'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {ROOM_TINTS.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => setNewTint(t.id)}
                  className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold tint-${t.id} cursor-pointer ${
                    newTint === t.id ? 'ring-2 ring-[var(--ink)]' : 'opacity-75'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Room Card Preview */}
          <div>
            <label className="block text-xs font-bold text-[var(--muted)] mb-1.5">
              Live Preview
            </label>
            <div className="curfew-card p-3.5 flex items-center gap-3">
              <div className={`w-11 h-11 rounded-2xl tint-${newTint} flex items-center justify-center text-xl`}>
                {newEmoji}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-[var(--ink)] truncate">
                  {newName.trim() || 'Your room name'}
                </p>
                <p className="text-[11px] text-[var(--muted)]">
                  1/{newCap} people · {newVisibility === 'public' ? 'Public' : '6-digit code'} · Wipes at 4 AM
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating || newName.trim().length < 3}
            className="btn-ink w-full py-3.5 text-sm cursor-pointer"
          >
            {creating ? 'Creating room...' : 'Create Room'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
