import React, { useEffect, useState } from 'react';
import { Moon, ShieldCheck, ArrowRight, Sparkles, MailCheck, RotateCw } from 'lucide-react';
import { api } from '../lib/api.js';

export default function AuthScreen({ authConfig, onAuthenticated, showToast }) {
  const [step, setStep] = useState('email'); // email | otp
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);

  const domain = authConfig?.allowedEmailDomain || '@muj.manipal.edu';

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleRequestOtp(e) {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await api('/auth/request-otp', {
        method: 'POST',
        body: { email },
      });
      setDevOtp(res.devOtp || null);
      setCooldown(res.cooldownSeconds || 60);
      setStep('otp');
      showToast('6-digit code sent! Check your campus inbox.', 'success');
    } catch (err) {
      if (err.data?.retryAfter) setCooldown(err.data.retryAfter);
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api('/auth/verify-otp', {
        method: 'POST',
        body: { email, otp },
      });
      onAuthenticated(res);
      showToast(`Welcome! Tonight you're ${res.alias?.alias}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col justify-between px-5 py-8 max-w-[460px] mx-auto">
      {/* Top playful badge */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-[14px] bg-[var(--amber-soft)] text-[var(--amber)] flex items-center justify-center">
            <Moon className="w-5 h-5 fill-current" />
          </div>
          <span className="font-serif-display text-2xl font-bold text-[var(--ink)]">curfew</span>
        </div>
        <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          Campus Only
        </span>
      </div>

      {/* Main Card */}
      <div className="my-auto py-6">
        {/* Playful visual emblem */}
        <div className="flex justify-center mb-6">
          <div className="relative w-28 h-28 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-[var(--accent-soft)] animate-pulse" />
            <div className="absolute inset-3 rounded-full bg-[var(--amber-soft)]" />
            <div className="relative w-16 h-16 rounded-[22px] bg-[var(--ink)] text-[var(--amber)] flex items-center justify-center shadow-lg animate-float">
              <Moon className="w-8 h-8 fill-current" />
            </div>
            <span className="absolute -right-1 top-3 text-xl">✨</span>
            <span className="absolute -left-2 bottom-4 text-lg">🚕</span>
            <span className="absolute right-0 bottom-2 text-lg">🍜</span>
          </div>
        </div>

        <h1 className="font-serif-display text-[32px] font-bold text-center leading-[1.12] text-[var(--ink)] mb-2.5">
          Late nights, minus the chaos.
        </h1>
        <p className="text-sm text-[var(--muted)] text-center mb-7 leading-relaxed px-2">
          7 PM–4 AM anonymous campus chat that vanishes clean, plus cab pooling, events &amp; night snacks.
        </p>

        <div className="curfew-card p-5">
          {step === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Verify your college email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={`you${domain}`}
                  className="curfew-input"
                  autoComplete="email"
                />
                <p className="text-[11px] text-[var(--muted)] mt-1.5">
                  Must end with <span className="font-bold text-[var(--ink)]">{domain}</span>
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-ink w-full py-3.5 text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{loading ? 'Sending code...' : 'Send 6-digit code'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                <MailCheck className="w-4 h-4" />
                <span>Code sent to {email}</span>
              </div>

              {devOtp && (
                <div className="rounded-2xl bg-[var(--amber-soft)] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink)]">
                    Dev Mode OTP: <strong className="tracking-widest text-sm">{devOtp}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtp(devOtp)}
                    className="px-2.5 py-1 rounded-full bg-[var(--ink)] text-[var(--bg)] font-bold text-[11px] cursor-pointer"
                  >
                    Autofill
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Enter 6-digit code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="curfew-input text-center text-xl font-extrabold tracking-[0.45em]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || otp.length !== 6}
                className="btn-accent w-full py-3.5 text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{loading ? 'Verifying...' : 'Enter Curfew'}</span>
              </button>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                  }}
                  className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] py-1 cursor-pointer"
                >
                  Change email
                </button>
                <button
                  type="button"
                  disabled={cooldown > 0 || loading}
                  onClick={handleRequestOtp}
                  className="text-xs font-bold text-[var(--accent)] disabled:text-[var(--muted)] flex items-center gap-1 py-1 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Zero-PII Privacy Promise */}
      <div className="rounded-2xl bg-[var(--surface-soft)] px-4 py-3 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[var(--mint)] shrink-0 mt-0.5" />
        <p className="text-[11px] text-[var(--muted)] leading-relaxed">
          <strong className="text-[var(--ink)]">Zero-info promise:</strong> We never save your email, real name, or phone number on your profile. Your email is hashed irreversibly only to keep outsiders out and enforce room bans.
        </p>
      </div>
    </div>
  );
}
