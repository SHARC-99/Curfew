import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export default function ModalSheet({ open, onClose, title, subtitle, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="animate-pop w-full max-w-[460px] max-h-[88dvh] overflow-y-auto bg-[var(--surface)] border border-[var(--border)] rounded-t-[28px] sm:rounded-[28px] p-5 pb-7 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mb-4 sm:hidden" />
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            {title && (
              <h2 className="font-serif-display text-2xl font-bold leading-tight text-[var(--ink)]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-[var(--muted)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-[var(--surface-soft)] flex items-center justify-center text-[var(--ink)] hover:opacity-80 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
