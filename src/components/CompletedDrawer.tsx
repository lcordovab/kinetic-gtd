import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CompletedHistoryItem,
  CompletedWindow,
  GroupedCompletedHistory,
  Lang,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  ROME_TIMEZONE,
  diffDateKeys,
  getCompletedDisplayTitle,
  getRomeDateKey,
} from '../lib/sheetsApi';

interface CompletedDrawerProps {
  open: boolean;
  initialWindow?: CompletedWindow;
  resetSeq?: number;
  history: GroupedCompletedHistory;
  nowMs: number;
  onClose: () => void;
  onReopen: (item: CompletedHistoryItem) => void;
}

const DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

function getQualBadgeStyle(tag: string): { labelKey?: string; className: string } {
  const s = tag.toLowerCase();
  if (s.includes('energy')) {
    return {
      labelKey: 'tags.energyRefunded',
      className: 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300',
    };
  }
  if (s.includes('leverage') || s.includes('strategic')) {
    return {
      labelKey: 'tags.strategicLeverage',
      className: 'bg-indigosoft-bg dark:bg-indigo-950/45 border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300',
    };
  }
  if (s.includes('fulfill')) {
    return {
      labelKey: 'tags.fulfillmentLived',
      className: 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300',
    };
  }
  if (s.includes('peace')) {
    return {
      labelKey: 'tags.peaceProtected',
      className: 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300',
    };
  }
  return {
    className: 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300',
  };
}

function formatCompletedTimestamp(
  item: CompletedHistoryItem,
  lang: Lang,
  nowMs: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const ms = item.completedAtMs;
  if (!ms || ms <= 0) return t('completed.timeUnknown');

  const todayKey = getRomeDateKey(nowMs);
  const itemKey = item.dateKey || getRomeDateKey(ms);
  const diffDays = itemKey && todayKey ? diffDateKeys(todayKey, itemKey) : 0;
  const date = new Date(ms);

  if (item.hasExplicitTime) {
    const diffMs = Math.max(0, nowMs - ms);
    if (diffDays === 0) {
      if (diffMs < 60_000) return t('completed.timeJustNow');
      if (diffMs < 3_600_000) {
        return t('completed.timeMinsAgo', { n: Math.max(1, Math.floor(diffMs / 60_000)) });
      }
      return t('completed.timeHoursAgo', { n: Math.max(1, Math.floor(diffMs / 3_600_000)) });
    }
    if (diffDays === 1) {
      try {
        const timeStr = new Intl.DateTimeFormat(DATE_LOCALE_MAP[lang], {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: ROME_TIMEZONE,
        }).format(date);
        return `${t('completed.timeYesterday')} · ${timeStr}`;
      } catch {
        return t('completed.timeYesterday');
      }
    }
    const sameYear = itemKey.slice(0, 4) === todayKey.slice(0, 4);
    try {
      return new Intl.DateTimeFormat(DATE_LOCALE_MAP[lang], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: ROME_TIMEZONE,
        ...(sameYear ? {} : { year: '2-digit' }),
      }).format(date);
    } catch {
      return itemKey || date.toISOString().split('T')[0];
    }
  }

  // Date-only entries
  if (diffDays === 0) return t('completed.timeToday');
  if (diffDays === 1) return t('completed.timeYesterday');
  if (diffDays > 1 && diffDays < 7) {
    return t('completed.timeDaysAgo', { n: diffDays });
  }
  const sameYear = itemKey.slice(0, 4) === todayKey.slice(0, 4);
  try {
    return new Intl.DateTimeFormat(DATE_LOCALE_MAP[lang], {
      month: 'short',
      day: 'numeric',
      timeZone: ROME_TIMEZONE,
      ...(sameYear ? {} : { year: '2-digit' }),
    }).format(date);
  } catch {
    return itemKey || date.toISOString().split('T')[0];
  }
}

export const CompletedDrawer: React.FC<CompletedDrawerProps> = ({
  open,
  initialWindow = 'today',
  resetSeq = 0,
  history,
  nowMs,
  onClose,
  onReopen,
}) => {
  const { lang, t } = useI18n();
  const [selectedWindow, setSelectedWindow] = useState<CompletedWindow>(initialWindow);
  const prevOpenRef = useRef(false);
  const prevResetSeqRef = useRef(resetSeq);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setSelectedWindow(initialWindow);
    }
    prevOpenRef.current = open;
  }, [open, initialWindow]);

  useEffect(() => {
    if (resetSeq !== prevResetSeqRef.current) {
      prevResetSeqRef.current = resetSeq;
      setSelectedWindow('today');
    }
  }, [resetSeq]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedItems =
    selectedWindow === 'today'
      ? history.windowToday
      : selectedWindow === '7d'
        ? history.window7d
        : history.window30d;

  const groups: { key: string; label: string; items: CompletedHistoryItem[] }[] =
    selectedWindow === 'today'
      ? [{ key: 'today', label: t('completed.groupToday'), items: history.today }]
      : selectedWindow === '7d'
        ? [
            { key: 'today', label: t('completed.groupToday'), items: history.today },
            { key: '7d', label: t('completed.group7d'), items: history.earlier7d },
          ]
        : [
            { key: 'today', label: t('completed.groupToday'), items: history.today },
            { key: '7d', label: t('completed.group7d'), items: history.earlier7d },
            { key: '30d', label: t('completed.group30d'), items: history.earlier30d },
          ];

  const visibleGroups = groups.filter((g) => g.items.length > 0);

  const windowTabs: { id: CompletedWindow; label: string; count: number }[] = [
    { id: 'today', label: t('completed.windowToday'), count: history.windowToday.length },
    { id: '7d', label: t('completed.window7d'), count: history.window7d.length },
    { id: '30d', label: t('completed.window30d'), count: history.window30d.length },
  ];

  const emptyBody =
    selectedWindow === 'today'
      ? t('completed.emptyToday')
      : selectedWindow === '7d'
        ? t('completed.empty7d')
        : t('completed.empty30d');

  const renderCard = (item: CompletedHistoryItem) => {
    const title =
      item.isDemoNote && item.taskId
        ? t(`wellness.demoNotes.${item.taskId}`)
        : getCompletedDisplayTitle(item, lang);
    const hasDelta = Boolean(item.qualTag) || Boolean(item.impactPoints && item.impactPoints > 0);
    const tagStyle = item.qualTag ? getQualBadgeStyle(item.qualTag) : null;
    const tagLabel = tagStyle?.labelKey ? t(tagStyle.labelKey) : item.qualTag;
    const deltaText = [
      tagLabel,
      item.impactPoints && item.impactPoints > 0
        ? t('completed.pointsDelta', { pts: item.impactPoints })
        : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const actionLabel = item.canReopenTask ? t('completed.reopenBtn') : t('completed.undoBtn');
    const actionAria = item.canReopenTask
      ? t('completed.reopenAria', { title })
      : t('completed.undoAria', { title });

    return (
      <article
        key={item.key}
        className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words flex items-start gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-sage-text dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="min-w-0">{title}</span>
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted dark:text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3 h-3 text-ink-soft dark:text-slate-500 shrink-0" aria-hidden="true" />
                <span>{formatCompletedTimestamp(item, lang, nowMs, t)}</span>
              </span>
              {item.context && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {item.context}
                </span>
              )}
              {item.projectCode && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {item.projectCode}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onReopen(item)}
            aria-label={actionAria}
            className="shrink-0 min-h-[40px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 hover:text-accent dark:hover:text-teal-400 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{actionLabel}</span>
          </button>
        </div>

        {(hasDelta || item.notes) && (
          <div className="space-y-1.5 pl-5">
            {hasDelta && deltaText && (
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                  tagStyle?.className ?? 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
                }`}
              >
                {deltaText}
              </span>
            )}
            {item.notes && (
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed break-words">{item.notes}</p>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('completed.drawerTitle')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-ink/40 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full max-w-lg bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Drawer Header */}
        <div className="px-4 pt-4 pb-3 border-b border-hairline dark:border-slate-800 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <div className="w-8 h-8 rounded-xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                <History className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-base font-extrabold text-ink dark:text-slate-100 leading-tight">
                    {t('completed.drawerTitle')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[11px] font-bold tabular-nums shrink-0">
                    {selectedItems.length}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug mt-0.5 break-words">
                  {selectedItems.length === 0
                    ? t('completed.drawerSubtitleEmpty')
                    : selectedItems.length === 1
                      ? t('completed.drawerSubtitleSingle')
                      : t('completed.drawerSubtitle', { count: selectedItems.length })}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-slate-100 hover:bg-canvas dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Window Switcher */}
        <div className="px-4 py-2.5 bg-canvas/60 dark:bg-slate-950/50 border-b border-hairline dark:border-slate-800 shrink-0">
          <div className="grid grid-cols-3 gap-1.5 bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-2xl p-1">
            {windowTabs.map((tab) => {
              const isActive = selectedWindow === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedWindow(tab.id)}
                  className={`min-h-[40px] px-1.5 rounded-xl text-[11px] font-bold transition-colors flex items-center justify-center gap-1 ${
                    isActive
                      ? 'bg-accent dark:bg-teal-600 text-white shadow-sm'
                      : 'text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-slate-100'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                      isActive ? 'bg-white/20 text-white' : 'bg-canvas dark:bg-slate-800 text-ink-soft dark:text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grouped Completed Items */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {selectedItems.length === 0 ? (
            <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 mx-auto flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100">{t('completed.emptyTitle')}</div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                {emptyBody}
              </p>
            </div>
          ) : (
            visibleGroups.map((group) => (
              <section key={group.key} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-sage-text dark:text-emerald-400" />
                    <span>{group.label}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                    {group.items.length}
                  </span>
                </div>
                <div className="space-y-2.5">{group.items.map(renderCard)}</div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
