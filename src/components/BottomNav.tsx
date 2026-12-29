import React from 'react';
import { HeartPulse, Zap, Shield, Repeat, Wind } from 'lucide-react';
import { PRIMARY_TAB_ORDER, type TabId } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface BottomNavProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
}

const TAB_META: Record<
  TabId,
  { icon: React.ComponentType<{ className?: string }>; labelKey: string }
> = {
  wellness: { icon: HeartPulse, labelKey: 'nav.wellness' },
  autopilot: { icon: Repeat, labelKey: 'nav.autopilot' },
  gatekeeper: { icon: Shield, labelKey: 'nav.gatekeeper' },
  execute: { icon: Zap, labelKey: 'nav.execute' },
  focus: { icon: Wind, labelKey: 'nav.focus' },
};

const ITEMS = PRIMARY_TAB_ORDER.map((id) => ({ id, ...TAB_META[id] }));

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, onSelect }) => {
  const { t } = useI18n();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur border-t border-hairline nav-safe-pb">
      <div className="max-w-lg mx-auto grid grid-cols-5 px-1 pt-1">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelect(item.id)}
              className={`min-w-0 px-0.5 min-h-[54px] flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${
                active ? 'text-accent bg-tealsoft-bg/60' : 'text-ink-soft hover:text-ink'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[9.5px] font-bold leading-none whitespace-nowrap">
                {t(item.labelKey)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
