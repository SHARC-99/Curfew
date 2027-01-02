import React, { useEffect, useState } from 'react';
import { ShieldAlert, Ban, CheckCircle2, Trash2, RefreshCw, Users, MessageCircle } from 'lucide-react';
import ModalSheet from './ModalSheet.jsx';
import { api } from '../lib/api.js';
import { formatDayAndTime } from '../lib/time.js';

export default function AdminSheet({ open, onClose, showToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState('reports'); // reports | rooms

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await api('/admin/overview');
      setData(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) loadOverview();
  }, [open]);

  async function handleGlobalBan(userId, currentlyBanned) {
    try {
      await api(`/admin/users/${userId}/ban`, {
        method: 'POST',
        body: { banned: !currentlyBanned },
      });
      showToast(
        currentlyBanned ? 'User unsuspended.' : 'User globally suspended & disconnected.',
        'info'
      );
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDismissReport(reportId) {
    try {
      await api(`/admin/reports/${reportId}`, { method: 'DELETE' });
      showToast('Report resolved.', 'success');
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteRoom(roomId) {
    try {
      await api(`/admin/rooms/${roomId}`, { method: 'DELETE' });
      showToast('Community removed.', 'info');
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Campus Moderation"
      subtitle="Zero-PII admin console · Suspend abusers or clear reports"
    >
      <div className="space-y-4">
        {/* Live Campus Stats */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Students', val: data?.stats?.users ?? '—' },
            { label: 'Rooms', val: data?.stats?.rooms ?? '—' },
            { label: 'Reports', val: data?.stats?.reports ?? '—', alert: (data?.stats?.reports || 0) > 0 },
          ].map((s) => (
            <div
              key={s.label}
              className={`rounded-2xl p-3 text-center ${
                s.alert ? 'bg-[var(--rose-soft)] text-[var(--rose)]' : 'bg-[var(--surface-soft)]'
              }`}
            >
              <div className="text-xl font-extrabold leading-none">{s.val}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider mt-1 opacity-80">
                {s.label}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 bg-[var(--surface-soft)] p-1 rounded-full flex-1">
            {[
              { id: 'reports', label: `Reports (${data?.reports?.length || 0})` },
              { id: 'rooms', label: `Rooms (${data?.rooms?.length || 0})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  tab === t.id ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--muted)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={loadOverview}
            className="w-9 h-9 rounded-full bg-[var(--surface-soft)] flex items-center justify-center text-[var(--ink)] cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {tab === 'reports' ? (
          <div className="space-y-2.5 max-h-[45dvh] overflow-y-auto pr-0.5">
            {!data?.reports?.length ? (
              <div className="rounded-2xl bg-[var(--surface-soft)] p-6 text-center text-xs text-[var(--muted)]">
                <CheckCircle2 className="w-6 h-6 text-[var(--mint)] mx-auto mb-1.5" />
                No open reports right now. Campus is peaceful!
              </div>
            ) : (
              data.reports.map((r) => (
                <div key={r.id} className="rounded-2xl border border-[var(--border)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[var(--rose)] flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" /> {r.roomName}
                    </span>
                    <span className="text-[var(--muted)]">{formatDayAndTime(r.createdAt)}</span>
                  </div>
                  {r.snapshotText && (
                    <p className="text-xs bg-[var(--surface-soft)] rounded-xl p-2.5 text-[var(--ink)] italic">
                      &ldquo;{r.snapshotText}&rdquo;
                    </p>
                  )}
                  <p className="text-xs text-[var(--muted)]">
                    <strong className="text-[var(--ink)]">Reason:</strong> {r.reason}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    {r.reportedUserId && (
                      <button
                        onClick={() => handleGlobalBan(r.reportedUserId, r.reportedUserBanned)}
                        className={`flex-1 py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          r.reportedUserBanned
                            ? 'bg-[var(--surface-soft)] text-[var(--ink)]'
                            : 'bg-[var(--rose)] text-white'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                        {r.reportedUserBanned ? 'Unban Globally' : 'Global Ban User'}
                      </button>
                    )}
                    <button
                      onClick={() => handleDismissReport(r.id)}
                      className="px-4 py-2 rounded-full bg-[var(--surface-soft)] text-xs font-bold text-[var(--ink)] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-2 max-h-[45dvh] overflow-y-auto pr-0.5">
            {(data?.rooms || []).map((rm) => (
              <div
                key={rm.id}
                className="rounded-2xl bg-[var(--surface-soft)] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="text-lg">{rm.emoji}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--ink)] truncate">{rm.name}</p>
                    <p className="text-[11px] text-[var(--muted)] flex items-center gap-1.5">
                      <span>{rm.visibility}</span> · <span>{rm.code}</span> ·{' '}
                      <Users className="w-3 h-3 inline" /> {rm.memberCount}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteRoom(rm.id)}
                  className="p-2 rounded-full bg-[var(--rose-soft)] text-[var(--rose)] cursor-pointer"
                  title="Remove room"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-[10px] text-[var(--muted)] flex items-center gap-1 justify-center">
          <MessageCircle className="w-3 h-3" /> Active Cabs: {data?.stats?.openCabs ?? 0} · Events:{' '}
          {data?.stats?.activeEvents ?? 0} · Food Stalls: {data?.stats?.openStalls ?? 0}
        </p>
      </div>
    </ModalSheet>
  );
}
