import React from 'react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';

export default function Toast({ toast }) {
  if (!toast) return null;
  const Icon =
    toast.type === 'error' ? AlertCircle : toast.type === 'info' ? Info : CheckCircle2;
  const color =
    toast.type === 'error'
      ? 'bg-[var(--rose)] text-white'
      : toast.type === 'info'
        ? 'bg-[var(--accent)] text-white'
        : 'bg-[var(--ink)] text-[var(--bg)]';

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-[420px] pointer-events-none">
      <div
        className={`animate-pop flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg text-sm font-semibold ${color}`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="leading-snug">{toast.message}</span>
      </div>
    </div>
  );
}
