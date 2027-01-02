import React, { useState } from 'react';
import {
  ChevronRight,
  History,
  Lock,
  Monitor,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import type {
  FairMeterWeights,
  Lang,
  LocalPrefs,
  SyncState,
  ThemeMode,
  VaultCredentials,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { maskEndpoint } from '../lib/vault';
import { getRomeDateKey } from '../lib/sheetsApi';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  creds: VaultCredentials | null;
  syncState: SyncState;
  prefs: LocalPrefs;
  nowMs: number;
  completedCount: number;
  onOpenCompleted: () => void;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
  onSyncNow: () => void;
  onLockClear: () => void;
}

const LANGS: Lang[] = ['EN', 'IT', 'ES', 'PT'];
const THEME_OPTIONS: {
  id: ThemeMode;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'system', labelKey: 'settings.themeSystem', icon: Monitor },
  { id: 'light', labelKey: 'settings.themeLight', icon: Sun },
  { id: 'dark', labelKey: 'settings.themeDark', icon: Moon },
];

const WEIGHT_ROWS: { key: keyof FairMeterWeights; labelKey: string; color: string }[] = [
  { key: 'energyRefunded', labelKey: 'tags.energyRefunded', color: 'accent-emerald-600 dark:accent-emerald-400' },
  { key: 'strategicLeverage', labelKey: 'tags.strategicLeverage', color: 'accent-indigo-600 dark:accent-indigo-400' },
  { key: 'peaceProtected', labelKey: 'tags.peaceProtected', color: 'accent-teal-600 dark:accent-teal-400' },
  { key: 'fulfillmentLived', labelKey: 'tags.fulfillmentLived', color: 'accent-amber-600 dark:accent-amber-400' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  creds,
  syncState,
  prefs,
  nowMs,
  completedCount,
  onOpenCompleted,
  onUpdatePrefs,
  onSyncNow,
  onLockClear,
}) => {
  const { lang, setLang, t } = useI18n();
  const [confirmLock, setConfirmLock] = useState(false);

  if (!open) return null;

  const todayKey = getRomeDateKey(nowMs);
  const coreGatePausedToday = Boolean(todayKey && prefs.coreGateOverrideDate === todayKey);

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
      <div className="w-full max-w-md bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-3xl p-5 shadow-xl space-y-4 max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-ink dark:text-slate-100">
            {t('settings.title')}
          </h2>
          <button
            type="button"
            onClick={() => {
              setConfirmLock(false);
              onClose();
            }}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted dark:text-slate-400 hover:bg-canvas dark:hover:bg-slate-800 hover:text-ink dark:hover:text-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Connection */}
        <div className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 p-3.5 space-y-2.5">
          <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
            {t('settings.connection')}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted dark:text-slate-400">{t('settings.endpointLabel')}</span>
            <span className="font-mono text-[11px] text-ink dark:text-slate-200 truncate max-w-[190px]">
              {creds ? maskEndpoint(creds.appsScriptUrl) : t('sync.demo')}
            </span>
          </div>
          {creds && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncState === 'syncing'}
              className="w-full min-h-[44px] rounded-xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
              {t('settings.syncNow')}
            </button>
          )}
        </div>

        {/* Appearance (System | Light | Dark) */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
            {t('settings.appearance')}
          </div>
          <div
            role="radiogroup"
            aria-label={t('settings.appearance')}
            className="grid grid-cols-3 gap-1 bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-2xl p-1"
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = prefs.themeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onUpdatePrefs({ themeMode: opt.id })}
                  className={`min-h-[42px] px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-accent dark:bg-teal-600 text-white shadow-sm'
                      : 'text-ink-muted dark:text-slate-300 hover:text-ink dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(opt.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Language */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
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
                    ? 'bg-accent dark:bg-teal-600 text-white border-accent dark:border-teal-500'
                    : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Morning Routine Mode */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
            {t('settings.morningRoutine')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ morningMode: 'RECOVERY' })}
              className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                prefs.morningMode === 'RECOVERY'
                  ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text dark:bg-teal-950/60 dark:border-teal-700 dark:text-teal-300'
                  : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
              }`}
            >
              {t('settings.morningRecovery')}
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ morningMode: 'ACTIVE_GYM' })}
              className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold border transition-colors ${
                prefs.morningMode === 'ACTIVE_GYM'
                  ? 'bg-sage-bg border-sage-border text-sage-text dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300'
                  : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
              }`}
            >
              {t('settings.morningActive')}
            </button>
          </div>
        </div>

        {/* Fair Meter Weights */}
        <div className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 p-3.5 space-y-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{t('settings.fairMeterWeights')}</span>
            </div>
            <p className="text-[11px] text-ink-soft dark:text-slate-400 leading-snug">
              {t('settings.fairMeterWeightsSub')}
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            {WEIGHT_ROWS.map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink dark:text-slate-200">{t(row.labelKey)}</span>
                  <span className="font-bold text-ink-muted dark:text-slate-400 tabular-nums">
                    {prefs.fairMeterWeights[row.key]}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={prefs.fairMeterWeights[row.key]}
                  onChange={(e) =>
                    onUpdatePrefs({
                      fairMeterWeights: {
                        ...prefs.fairMeterWeights,
                        [row.key]: Number(e.target.value),
                      },
                    })
                  }
                  className={`w-full h-2 rounded-lg cursor-pointer ${row.color}`}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Core Gate Emergency Override */}
        <div className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 p-3.5 space-y-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
              {coreGatePausedToday ? (
                <Lock className="w-3.5 h-3.5 text-amberwarm-text dark:text-amber-300 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-sage-text dark:text-emerald-400 shrink-0" />
              )}
              <span>{t('settings.coreGateTitle')}</span>
            </div>
            <p className="text-[11px] text-ink-soft dark:text-slate-400 leading-snug">
              {t('settings.coreGateSub')}
            </p>
          </div>
          <button
            type="button"
            aria-pressed={coreGatePausedToday}
            onClick={() =>
              onUpdatePrefs({
                coreGateOverrideDate: coreGatePausedToday ? undefined : todayKey,
              })
            }
            className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
              coreGatePausedToday
                ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text dark:bg-amber-950/50 dark:border-amber-800/60 dark:text-amber-300'
                : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink dark:text-slate-100 hover:border-accent/40 dark:hover:border-teal-600'
            }`}
          >
            <span>{t('settings.coreGatePauseToggle')}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                coreGatePausedToday
                  ? 'bg-surface dark:bg-slate-900 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                  : 'bg-sage-bg dark:bg-emerald-950/50 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300'
              }`}
            >
              {coreGatePausedToday
                ? t('settings.coreGatePausedState')
                : t('settings.coreGateActiveState')}
            </span>
          </button>
        </div>

        {/* Completed History */}
        <button
          type="button"
          onClick={onOpenCompleted}
          className="w-full min-h-[52px] rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 hover:border-sage-border dark:hover:border-emerald-700 hover:bg-sage-bg/40 dark:hover:bg-emerald-950/30 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sage-bg dark:bg-emerald-950/50 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-ink dark:text-slate-100 truncate">
                {t('settings.completedHistory')}
              </div>
              <div className="text-[11px] text-ink-muted dark:text-slate-400 truncate">
                {t('settings.completedHistorySub')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/50 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[11px] font-bold tabular-nums">
              {completedCount}
            </span>
            <ChevronRight className="w-4 h-4 text-ink-soft dark:text-slate-500" />
          </div>
        </button>

        {/* Install Tip */}
        <div className="flex items-start gap-2 rounded-2xl bg-tealsoft-bg/60 dark:bg-teal-950/40 border border-tealsoft-border dark:border-teal-800/50 p-3 text-xs text-tealsoft-text dark:text-teal-200">
          <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('settings.installTip')}</span>
        </div>

        {/* Device Security */}
        <div className="pt-2 border-t border-hairline dark:border-slate-800 space-y-2">
          <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
            {t('settings.deviceSecurity')}
          </div>
          {!confirmLock ? (
            <button
              type="button"
              onClick={() => setConfirmLock(true)}
              className="w-full min-h-[46px] rounded-2xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              {t('settings.lockClear')}
            </button>
          ) : (
            <div className="rounded-2xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amberwarm-text dark:text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{t('vault.lockConfirmTitle')}</span>
              </div>
              <p className="text-xs text-amberwarm-text/90 dark:text-amber-200/85 leading-snug">
                {t('vault.lockConfirmBody')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLock(false)}
                  className="min-h-[44px] rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink dark:text-slate-100"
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
                  className="min-h-[44px] rounded-xl bg-amberwarm-text dark:bg-amber-600 text-white text-xs font-bold"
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
