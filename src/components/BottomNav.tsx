import React from 'react';
import { HeartPulse, Zap, Shield, Compass, Wind, Lock } from 'lucide-react';
import { PRIMARY_TAB_ORDER, type TabId } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface BottomNavProps {
  activeTab: TabId;
  coreGateUnlocked?: boolean;
  onSelect: (tab: TabId) => void;
}

const TAB_META: Record<
  TabId,
  { icon: React.ComponentType<{ className?: string }>; labelKey: string }
> = {
  wellness: { icon: HeartPulse, labelKey: 'nav.wellness' },
  autopilot: { icon: Compass, labelKey: 'nav.autopilot' },
  gatekeeper: { icon: Shield, labelKey: 'nav.gatekeeper' },
  execute: { icon: Zap, labelKey: 'nav.execute' },
  focus: { icon: Wind, labelKey: 'nav.focus' },
};

const ITEMS = PRIMARY_TAB_ORDER.map((id) => ({ id, ...TAB_META[id] }));

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  coreGateUnlocked = true,
  onSelect,
}) => {
  const { t } = useI18n();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-30 bg-surface/95 dark:bg-slate-900/95 backdrop-blur border-t border-hairline dark:border-slate-800 nav-safe-pb">
      <div className="max-w-lg mx-auto grid grid-cols-5 px-1 pt-1">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const showCoreDot = !coreGateUnlocked && item.id === 'autopilot';
          const showGateLock = !coreGateUnlocked && item.id === 'gatekeeper';
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelect(item.id)}
              className={`min-w-0 px-0.5 min-h-[54px] flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${
                active
                  ? 'text-accent bg-tealsoft-bg/60 dark:text-teal-300 dark:bg-teal-950/60'
                  : 'text-ink-soft dark:text-slate-400 hover:text-ink dark:hover:text-slate-100'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className="w-5 h-5" />
                {showCoreDot && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amberwarm-text dark:bg-amber-400 ring-2 ring-surface dark:ring-slate-900"
                  />
                )}
                {showGateLock && (
                  <Lock
                    aria-hidden="true"
                    className="absolute -top-1 -right-2 w-3 h-3 text-amberwarm-text dark:text-amber-300 bg-surface dark:bg-slate-900 rounded-full p-0.5"
                  />
                )}
              </span>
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
