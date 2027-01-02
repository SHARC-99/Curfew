import React from 'react';
import { Moon, Sun, Dices } from 'lucide-react';

export default function Header({ alias, curfew, onOpenSettings }) {
  const isOpen = curfew?.isOpen;

  return (
    <header className="sticky top-0 z-20 bg-[var(--bg)]/90 backdrop-blur-md px-4 pt-3.5 pb-2.5">
      <div className="flex items-center justify-between gap-2">
        {/* Original Curfew wordmark + glowing moon lamp */}
        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-[12px] flex items-center justify-center transition-colors ${
              isOpen
                ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            {isOpen ? <Moon className="w-4 h-4 fill-current" /> : <Sun className="w-4 h-4" />}
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-serif-display text-[24px] font-bold tracking-tight text-[var(--ink)] leading-none">
              curfew
            </span>
            <span
              className={`w-2 h-2 rounded-full inline-block ${
                isOpen ? 'bg-[var(--mint)] animate-pulse' : 'bg-[var(--amber)]'
              }`}
              title={isOpen ? 'Curfew Chat Open (7 PM – 4 AM)' : 'Chat Sleeps until 7 PM'}
            />
          </div>
        </div>

        {/* Nightly Funky Alias Pill (opens Settings & Dice Reroll) */}
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-2 pl-2.5 pr-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-xs hover:border-[var(--accent)] transition-colors cursor-pointer"
        >
          <span className="w-6 h-6 rounded-full tint-indigo flex items-center justify-center text-xs">
            <Dices className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-bold text-[var(--ink)] max-w-[130px] truncate">
            {alias?.alias || 'night.owl'}
          </span>
        </button>
      </div>
    </header>
  );
}
