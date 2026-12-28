import React, { useState } from 'react';
import { X, RefreshCw, Lock, Smartphone, ShieldAlert, History, ChevronRight } from 'lucide-react';
import type { Lang, LocalPrefs, SyncState, VaultCredentials } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { maskEndpoint } from '../lib/vault';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  creds: VaultCredentials | null;
  syncState: SyncState;
  prefs: LocalPrefs;
  completedCount: number;
  onOpenCompleted: () => void;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
  onSyncNow: () => void;
  onLockClear: () => void;
}

const LANGS: Lang[] = ['EN', 'IT', 'ES', 'PT'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  creds,
  syncState,
  prefs,
  completedCount,
  onOpenCompleted,
  onUpdatePrefs,
  onSyncNow,
  onLockClear,
}) => {
  const { lang, setLang, t } = useI18n();
  const [confirmLock, setConfirmLock] = useState(false);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
      <div className="w-full max-w-md bg-surface border border-hairline rounded-3xl p-5 shadow-xl space-y-4 max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-ink">{t('settings.title')}</h2>
          <button
            type="button"
            onClick={() => {
              setConfirmLock(false);
              onClose();
            }}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted hover:bg-canvas"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Connection */}
        <div className="rounded-2xl bg-canvas border border-hairline p-3.5 space-y-2.5">
          <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
            {t('settings.connection')}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">{t('settings.endpointLabel')}</span>
            <span className="font-mono text-[11px] text-ink truncate max-w-[190px]">
              {creds ? maskEndpoint(creds.appsScriptUrl) : t('sync.demo')}
            </span>
          </div>
          {creds && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncState === 'syncing'}
              className="w-full min-h-[44px] rounded-xl bg-accent text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
              {t('settings.syncNow')}
            </button>
          )}
        </div>

        {/* Language */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
            {t('settings.language')}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`min-h-[44px] rounded-xl text-xs font-bold border transition-colors ${
                  lang === l
                    ? 'bg-accent text-white border-accent'
                    : 'bg-canvas border-hairline text-ink-muted'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Morning Routine Mode */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
            {t('settings.morningRoutine')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ morningMode: 'RECOVERY' })}
              className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                prefs.morningMode === 'RECOVERY'
                  ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
                  : 'bg-canvas border-hairline text-ink-muted'
              }`}
            >
              {t('settings.morningRecovery')}
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ morningMode: 'ACTIVE_GYM' })}
              className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                prefs.morningMode === 'ACTIVE_GYM'
                  ? 'bg-sage-bg border-sage-border text-sage-text'
                  : 'bg-canvas border-hairline text-ink-muted'
              }`}
            >
              {t('settings.morningActive')}
            </button>
          </div>
        </div>

        {/* Completed History */}
        <button
          type="button"
          onClick={onOpenCompleted}
          className="w-full min-h-[52px] rounded-2xl bg-canvas border border-hairline hover:border-sage-border hover:bg-sage-bg/40 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sage-bg border border-sage-border text-sage-text flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-ink truncate">
                {t('settings.completedHistory')}
              </div>
              <div className="text-[11px] text-ink-muted truncate">
                {t('settings.completedHistorySub')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[11px] font-bold tabular-nums">
              {completedCount}
            </span>
            <ChevronRight className="w-4 h-4 text-ink-soft" />
          </div>
        </button>

        {/* Install Tip */}
        <div className="flex items-start gap-2 rounded-2xl bg-tealsoft-bg/60 border border-tealsoft-border p-3 text-xs text-tealsoft-text">
          <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('settings.installTip')}</span>
        </div>

        {/* Device Security */}
        <div className="pt-2 border-t border-hairline space-y-2">
          <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
            {t('settings.deviceSecurity')}
          </div>
          {!confirmLock ? (
            <button
              type="button"
              onClick={() => setConfirmLock(true)}
              className="w-full min-h-[46px] rounded-2xl bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-xs font-bold flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              {t('settings.lockClear')}
            </button>
          ) : (
            <div className="rounded-2xl bg-amberwarm-bg border border-amberwarm-border p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amberwarm-text">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{t('vault.lockConfirmTitle')}</span>
              </div>
              <p className="text-xs text-amberwarm-text/90 leading-snug">
                {t('vault.lockConfirmBody')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLock(false)}
                  className="min-h-[44px] rounded-xl bg-surface border border-hairline text-xs font-semibold text-ink"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLock(false);
                    onClose();
                    onLockClear();
                  }}
                  className="min-h-[44px] rounded-xl bg-amberwarm-text text-white text-xs font-bold"
                >
                  {t('vault.lockConfirmBtn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
