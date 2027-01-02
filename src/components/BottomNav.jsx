import React from 'react';
import { MessageCircle, Car, Sparkles, UtensilsCrossed, Plus } from 'lucide-react';

const TABS = [
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'cab', label: 'Cab', icon: Car },
  { id: 'connect', label: 'Connect', icon: Sparkles },
  { id: 'food', label: 'Food', icon: UtensilsCrossed },
];

export default function BottomNav({
  activeTab,
  onChangeTab,
  onPrimaryAction,
  showFab = true,
  badges = {},
}) {
  const fabLabels = {
    chat: 'New Room',
    cab: 'Post Cab',
    connect: 'Post Event',
    food: 'My Stall',
  };

  return (
    <>
      {showFab && (
        <div className="fixed bottom-[86px] left-1/2 -translate-x-1/2 w-full max-w-[460px] px-4 pointer-events-none z-20 flex justify-end">
          <button
            onClick={onPrimaryAction}
            className="pointer-events-auto btn-ink flex items-center gap-1.5 pl-3.5 pr-4 py-3 shadow-lg text-xs cursor-pointer"
            title={fabLabels[activeTab]}
          >
            <Plus className="w-4 h-4 stroke-[2.7]" />
            <span>{fabLabels[activeTab]}</span>
          </button>
        </div>
      )}

      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] z-30 px-3 pb-3 pt-1 pointer-events-none">
        <div className="pointer-events-auto bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] rounded-[24px] p-1.5 shadow-lg grid grid-cols-4 gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            const badgeCount = badges[t.id] || 0;
            return (
              <button
                key={t.id}
                onClick={() => onChangeTab(t.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2 rounded-[18px] transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className={`w-[19px] h-[19px] ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                <span className="text-[11px] font-bold leading-none">{t.label}</span>
                {badgeCount > 0 && (
                  <span className="absolute top-1.5 right-3.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--rose)] text-white text-[10px] font-extrabold flex items-center justify-center leading-none shadow-xs">
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
