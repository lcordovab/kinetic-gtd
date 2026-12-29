import React from 'react';
import { RefreshCw, Search, Settings, WifiOff, CheckCircle2, Sparkles } from 'lucide-react';
import type { Lang, SyncState } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface HeaderProps {
  syncState: SyncState;
  queuedCount: number;
  onRefresh: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

const LANGS: Lang[] = ['EN', 'IT', 'ES', 'PT'];

export const Header: React.FC<HeaderProps> = ({
  syncState,
  queuedCount,
  onRefresh,
  onOpenSearch,
  onOpenSettings,
}) => {
  const { lang, setLang, t } = useI18n();

  const statusMeta = {
    synced: {
      cls: 'bg-sage-bg text-sage-text border-sage-border',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      label: t('sync.synced'),
    },
    syncing: {
      cls: 'bg-tealsoft-bg text-tealsoft-text border-tealsoft-border',
      icon: <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />,
      label: t('sync.syncing'),
    },
    offline: {
      cls: 'bg-amberwarm-bg text-amberwarm-text border-amberwarm-border',
      icon: <WifiOff className="w-3.5 h-3.5 shrink-0" />,
      label: t('sync.offline'),
    },
    demo: {
      cls: 'bg-indigosoft-bg text-indigosoft-text border-indigosoft-border',
      icon: <Sparkles className="w-3.5 h-3.5 shrink-0" />,
      label: t('sync.demo'),
    },
  }[syncState];

  return (
    <header className="w-full bg-surface/95 backdrop-blur border-b border-hairline px-2 py-2 sm:px-2.5">
      <div className="max-w-lg mx-auto flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent text-white flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M3 12h4l3-6 4 12 3-6h4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-ink leading-tight truncate">
              {t('app.name')}
            </div>
            <button
              type="button"
              onClick={onRefresh}
              title={t('sync.refreshTitle')}
              className={`mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold max-w-full ${statusMeta.cls}`}
            >
              {statusMeta.icon}
              <span className="truncate">{statusMeta.label}</span>
              {queuedCount > 0 && (
                <span className="shrink-0 opacity-80">· {queuedCount}</span>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <div className="flex items-center bg-canvas border border-hairline rounded-xl p-0.5">
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`min-w-[24px] sm:min-w-[27px] h-[34px] px-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                  lang === l ? 'bg-accent text-white shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={t('search.openAria')}
            title={t('search.shortcutTitle')}
            className="min-w-[36px] sm:min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-canvas transition-colors"
          >
            <Search className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={t('settings.title')}
            className="min-w-[36px] sm:min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-canvas transition-colors"
          >
            <Settings className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};
