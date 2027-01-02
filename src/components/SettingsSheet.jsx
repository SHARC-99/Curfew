import React, { useState } from 'react';
import { Dices, Shield, ShieldAlert, LogOut, Trash2, Clock, Sparkles, Download } from 'lucide-react';
import ModalSheet from './ModalSheet.jsx';
import { api } from '../lib/api.js';
import { clearLocalContact } from '../lib/localContact.js';

export default function SettingsSheet({
  open,
  onClose,
  user,
  alias,
  onAliasUpdated,
  theme,
  onChangeTheme,
  curfew,
  isDev,
  onCurfewUpdated,
  onOpenAdmin,
  canInstallPwa,
  onInstallPwa,
  onLoggedOut,
  showToast,
}) {
  const [rolling, setRolling] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function handleReroll() {
    setRolling(true);
    try {
      const res = await api('/auth/reroll-alias', { method: 'POST' });
      onAliasUpdated(res.alias);
      showToast(`New tonight's alias: ${res.alias.alias}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRolling(false);
    }
  }

  async function handleDevToggle(mode) {
    try {
      const res = await api('/auth/dev-curfew-override', {
        method: 'POST',
        body: { mode },
      });
      onCurfewUpdated(res.curfew);
      showToast(
        mode === 'open'
          ? 'Dev Clock: Curfew Chat forced OPEN'
          : mode === 'closed'
            ? 'Dev Clock: Curfew Chat forced CLOSED'
            : 'Dev Clock: Back to real IST (7 PM–4 AM)',
        'info'
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleLogout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    onLoggedOut();
  }

  async function handleDeleteAccount() {
    try {
      await api('/auth/account', { method: 'DELETE' });
      clearLocalContact();
      showToast('Account & temporary records deleted.', 'info');
      onLoggedOut();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  return (
    <ModalSheet open={open} onClose={onClose} title="Night Pass & Settings">
      <div className="space-y-5">
        {/* Funky Nightly Alias Card */}
        <div className="rounded-[22px] bg-[var(--surface-soft)] p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl tint-indigo flex items-center justify-center text-xl shrink-0">
              🦊
            </div>
            <div className="min-w-0">
              <p className="font-bold text-base text-[var(--ink)] truncate">
                {alias?.alias || 'midnight.owl'}
              </p>
              <p className="text-xs text-[var(--muted)]">
                Fresh name every night · {alias?.rerollsLeft ?? 0} reroll(s) left
              </p>
            </div>
          </div>
          <button
            onClick={handleReroll}
            disabled={rolling || (alias?.rerollsLeft ?? 0) <= 0}
            className="btn-ink px-3.5 py-2 text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Dices className={`w-3.5 h-3.5 ${rolling ? 'animate-spin' : ''}`} />
            <span>Reroll</span>
          </button>
        </div>

        {/* Appearance Segmented Toggle */}
        <div>
          <p className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider mb-2">
            Appearance
          </p>
          <div className="grid grid-cols-3 bg-[var(--surface-soft)] p-1 rounded-full">
            {['light', 'dark', 'system'].map((opt) => (
              <button
                key={opt}
                onClick={() => onChangeTheme(opt)}
                className={`py-2 text-xs font-bold rounded-full capitalize transition-all cursor-pointer ${
                  theme === opt
                    ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {/* Dev-only Curfew Clock Preview Switcher */}
        {isDev && (
          <div className="rounded-2xl border border-dashed border-[var(--accent)]/50 bg-[var(--accent-soft)]/50 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)] mb-2">
              <Clock className="w-3.5 h-3.5" />
              <span>Dev Preview: Curfew Gate (Real window: 7 PM – 4 AM)</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'auto', label: 'Real IST' },
                { id: 'open', label: 'Force Open' },
                { id: 'closed', label: 'Force Closed' },
              ].map((m) => {
                const active =
                  (m.id === 'auto' && !curfew?.devOverride) || curfew?.devOverride === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => handleDevToggle(m.id === 'auto' ? null : m.id)}
                    className={`py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--surface)] text-[var(--ink)]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Admin Moderation Entry (visible ONLY to configured ADMIN_EMAILS) */}
        {user?.role === 'admin' && (
          <button
            onClick={() => {
              onClose?.();
              onOpenAdmin?.();
            }}
            className="w-full rounded-2xl bg-[var(--rose-soft)] border border-[var(--rose)]/30 px-4 py-3.5 flex items-center justify-between text-xs font-extrabold text-[var(--rose)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Open Campus Moderation Console
            </span>
            <span>→</span>
          </button>
        )}

        {/* PWA Home Screen Install Button */}
        {canInstallPwa && (
          <button
            onClick={onInstallPwa}
            className="w-full rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-4 py-3.5 flex items-center justify-between text-xs font-extrabold text-[var(--accent)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Download className="w-4 h-4" />
              Install Curfew App on Phone
            </span>
            <span>Install</span>
          </button>
        )}

        {/* Privacy & Trust Info */}
        <div className="rounded-2xl border border-[var(--border)] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
            <Shield className="w-4 h-4 text-[var(--mint)]" />
            <span>How Curfew Protects You</span>
          </div>
          <ul className="text-xs text-[var(--muted)] space-y-1.5 leading-relaxed list-disc pl-4">
            <li>Room messages live only in volatile memory and wipe at <strong>4:00 AM</strong>.</li>
            <li>No email, real name, or phone number is saved on your account profile.</li>
            <li>Cab &amp; Food phone numbers unlock only after mutual accept and auto-wipe after expiry.</li>
            <li>Anonymous handles are system-generated to prevent impersonation.</li>
          </ul>
        </div>

        {/* Account Actions */}
        <div className="rounded-2xl border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden">
          <button
            onClick={handleLogout}
            className="w-full px-4 py-3.5 text-left text-sm font-semibold text-[var(--ink)] flex items-center justify-between hover:bg-[var(--surface-soft)] cursor-pointer"
          >
            <span>Sign out</span>
            <LogOut className="w-4 h-4 text-[var(--muted)]" />
          </button>

          {!confirmDelete ? (
            <button
              onClick={() => setConfirmDelete(true)}
              className="w-full px-4 py-3.5 text-left text-sm font-semibold text-[var(--rose)] flex items-center justify-between hover:bg-[var(--rose-soft)]/50 cursor-pointer"
            >
              <span>Delete account</span>
              <Trash2 className="w-4 h-4" />
            </button>
          ) : (
            <div className="p-3.5 bg-[var(--rose-soft)]/50 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--rose)]">Delete permanently?</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface)] text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteAccount}
                  className="px-3 py-1.5 rounded-full bg-[var(--rose)] text-white text-xs font-bold cursor-pointer"
                >
                  Yes, Delete
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-[11px] text-[var(--muted)] flex items-center justify-center gap-1">
          <Sparkles className="w-3 h-3" /> Curfew v1.0 · Campus Nights
        </p>
      </div>
    </ModalSheet>
  );
}
