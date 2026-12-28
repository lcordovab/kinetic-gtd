import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Coffee,
  Flame,
  Layers,
  Minimize2,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  CompletedWindow,
  KineticSnapshot,
  Lang,
  ProjectItem,
  TaskItem,
  WellnessLogItem,
  WellnessTileKey,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  filterWellnessLogByWindow,
  getConfigValue,
  getTaskTitle,
  isHighLeakTask,
  isWellnessEnergyEntry,
  isWellnessFulfillmentEntry,
  isWellnessSimplificationEntry,
  parseCompletedTimestamp,
  sortHighLeakTasks,
} from '../lib/sheetsApi';

interface WellnessTileDrawerProps {
  tile: WellnessTileKey | null;
  initialWindow?: CompletedWindow;
  resetSeq?: number;
  snapshot: KineticSnapshot;
  rawEnergyPct: number;
  nowMs: number;
  onClose: () => void;
  onPlugDrain: (task: TaskItem) => void;
  onSimplifyProject: (project: ProjectItem, taskId: string) => void;
  onActivateProject: (projectCode: string) => void;
  onLogRest: () => void;
  onLogFun: () => void;
  onOpenGatekeeper: () => void;
  onOpenFocus: () => void;
  onToast: (msg: string) => void;
}

const DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

function formatLogDate(
  dateStr: string,
  lang: Lang,
  nowMs: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const { ms, hasExplicitTime } = parseCompletedTimestamp(dateStr);
  if (!ms || ms <= 0) return t('completed.timeUnknown');

  const nowDate = new Date(nowMs);
  const startOfTodayMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  ).getTime();
  const startOfYesterdayMs = startOfTodayMs - 86_400_000;
  const date = new Date(ms);

  if (hasExplicitTime) {
    const diffMs = Math.max(0, nowMs - ms);
    if (ms >= startOfTodayMs) {
      if (diffMs < 60_000) return t('completed.timeJustNow');
      if (diffMs < 3_600_000) {
        return t('completed.timeMinsAgo', { n: Math.max(1, Math.floor(diffMs / 60_000)) });
      }
      return t('completed.timeHoursAgo', { n: Math.max(1, Math.floor(diffMs / 3_600_000)) });
    }
    if (ms >= startOfYesterdayMs) return t('completed.timeYesterday');
  }

  if (ms >= startOfTodayMs) return t('completed.timeToday');
  if (ms >= startOfYesterdayMs) return t('completed.timeYesterday');

  const itemDayMs = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfTodayMs - itemDayMs) / 86_400_000);
  if (diffDays > 1 && diffDays < 7) {
    return t('completed.timeDaysAgo', { n: diffDays });
  }
  const sameYear = date.getFullYear() === nowDate.getFullYear();
  try {
    return new Intl.DateTimeFormat(DATE_LOCALE_MAP[lang], {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: '2-digit' }),
    }).format(date);
  } catch {
    return date.toISOString().split('T')[0];
  }
}

function getQualBadgeStyle(tag: string): { labelKey?: string; className: string } {
  const s = tag.toLowerCase();
  if (s.includes('energy')) {
    return {
      labelKey: 'tags.energyRefunded',
      className: 'bg-sage-bg border-sage-border text-sage-text',
    };
  }
  if (s.includes('leverage') || s.includes('strategic')) {
    return {
      labelKey: 'tags.strategicLeverage',
      className: 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text',
    };
  }
  if (s.includes('fulfill')) {
    return {
      labelKey: 'tags.fulfillmentLived',
      className: 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text',
    };
  }
  if (s.includes('peace')) {
    return {
      labelKey: 'tags.peaceProtected',
      className: 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text',
    };
  }
  return {
    className: 'bg-surface border-hairline text-ink-muted',
  };
}

function resolveLogNote(
  entry: WellnessLogItem,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (/^sys_[1-4]$/.test(entry.task_id)) {
    return t(`wellness.demoNotes.${entry.task_id}`);
  }
  return entry.notes?.trim() || entry.qual_tag?.trim() || entry.action_type;
}

export const WellnessTileDrawer: React.FC<WellnessTileDrawerProps> = ({
  tile,
  initialWindow = 'today',
  resetSeq = 0,
  snapshot,
  rawEnergyPct,
  nowMs,
  onClose,
  onPlugDrain,
  onSimplifyProject,
  onActivateProject,
  onLogRest,
  onLogFun,
  onOpenGatekeeper,
  onOpenFocus,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [selectedWindow, setSelectedWindow] = useState<CompletedWindow>(initialWindow);
  const prevTileRef = useRef<WellnessTileKey | null>(null);
  const prevResetSeqRef = useRef<number>(resetSeq);

  useEffect(() => {
    if (tile && tile !== prevTileRef.current) {
      setSelectedWindow(initialWindow);
    }
    prevTileRef.current = tile;
  }, [tile, initialWindow]);

  useEffect(() => {
    if (resetSeq !== prevResetSeqRef.current) {
      prevResetSeqRef.current = resetSeq;
      setSelectedWindow('today');
    }
  }, [resetSeq]);

  useEffect(() => {
    if (!tile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tile, onClose]);

  const projectCap = Number(getConfigValue(snapshot.configRadar, 'project_cap', '3')) || 3;

  const activeProjects = useMemo(
    () => snapshot.projects.filter((p) => p.status === 'ACTIVE'),
    [snapshot.projects],
  );
  const simplifiedProjects = useMemo(
    () => snapshot.projects.filter((p) => p.status === 'SIMPLIFIED'),
    [snapshot.projects],
  );
  const parkedProjects = useMemo(
    () => snapshot.projects.filter((p) => p.status === 'PARKED'),
    [snapshot.projects],
  );

  const highLeakTasks = useMemo(
    () =>
      sortHighLeakTasks(
        snapshot.tasks.filter((tk) => isHighLeakTask(tk)),
        rawEnergyPct <= 35,
      ),
    [snapshot.tasks, rawEnergyPct],
  );
  const totalWeeklyBurn = useMemo(
    () => highLeakTasks.reduce((sum, tk) => sum + tk.burn_rate_eur_wk, 0),
    [highLeakTasks],
  );

  const activeProjectCodes = useMemo(
    () => new Set(activeProjects.map((p) => p.code.trim().toLowerCase())),
    [activeProjects],
  );

  const taskById = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const tk of snapshot.tasks) {
      map.set(tk.id.trim().toLowerCase(), tk);
    }
    return map;
  }, [snapshot.tasks]);

  const windowLogs = useMemo(
    () => ({
      today: filterWellnessLogByWindow(snapshot.wellnessLog, 'today', nowMs),
      '7d': filterWellnessLogByWindow(snapshot.wellnessLog, '7d', nowMs),
      '30d': filterWellnessLogByWindow(snapshot.wellnessLog, '30d', nowMs),
    }),
    [snapshot.wellnessLog, nowMs],
  );

  const isPrioritizingLogEntry = (entry: WellnessLogItem): boolean => {
    const tag = entry.qual_tag.toLowerCase();
    if (tag.includes('leverage') || tag.includes('strategic')) return true;
    const linked = entry.task_id ? taskById.get(entry.task_id.trim().toLowerCase()) : undefined;
    if (linked?.project_code && activeProjectCodes.has(linked.project_code.trim().toLowerCase())) {
      return true;
    }
    return false;
  };

  const windowEntriesByTile = useMemo(() => {
    const pick = (win: CompletedWindow): WellnessLogItem[] => {
      const log = windowLogs[win];
      if (tile === 'fulfillment') return log.filter(isWellnessFulfillmentEntry);
      if (tile === 'simplified') return log.filter(isWellnessSimplificationEntry);
      if (tile === 'leaks') return log.filter(isWellnessEnergyEntry);
      return log.filter(isPrioritizingLogEntry);
    };
    return {
      today: pick('today'),
      '7d': pick('7d'),
      '30d': pick('30d'),
    };
  }, [windowLogs, tile, taskById, activeProjectCodes]);

  if (!tile) return null;

  const selectedLogEntries = windowEntriesByTile[selectedWindow];
  const fulfillmentWindowPts =
    tile === 'fulfillment'
      ? selectedLogEntries.reduce((sum, entry) => sum + entry.impact_points, 0)
      : 0;

  const windowLabel =
    selectedWindow === 'today'
      ? t('completed.windowToday')
      : selectedWindow === '7d'
        ? t('completed.window7d')
        : t('completed.window30d');

  const theme =
    tile === 'prioritizing'
      ? {
          icon: <Layers className="w-4 h-4" />,
          iconBox: 'bg-sage-bg border-sage-border text-sage-text',
          pill: 'bg-sage-bg border-sage-border text-sage-text',
          title: t('wellness.matrixPrioritizing'),
          metric: `${activeProjects.length}/${projectCap}`,
          subtitle: t('wellnessBreakdown.prioritizingSub', {
            active: activeProjects.length,
            cap: projectCap,
            window: windowLabel,
          }),
        }
      : tile === 'simplified'
        ? {
            icon: <Minimize2 className="w-4 h-4" />,
            iconBox: 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text',
            pill: 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text',
            title: t('wellness.matrixSimplified'),
            metric: String(simplifiedProjects.length + parkedProjects.length),
            subtitle: t('wellnessBreakdown.simplifiedSub', {
              count: simplifiedProjects.length,
              parked: parkedProjects.length,
              wins: selectedLogEntries.length,
              window: windowLabel,
            }),
          }
        : tile === 'leaks'
          ? {
              icon: <Flame className="w-4 h-4" />,
              iconBox: 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text',
              pill: 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text',
              title: t('wellness.matrixLeaks'),
              metric: String(highLeakTasks.length),
              subtitle: t('wellnessBreakdown.leaksSub', {
                count: highLeakTasks.length,
                burn: totalWeeklyBurn,
                window: windowLabel,
              }),
            }
          : {
              icon: <Sparkles className="w-4 h-4" />,
              iconBox: 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text',
              pill: 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text',
              title: t('wellness.matrixFulfillment'),
              metric: t('wellness.fairMeterPoints', { pts: fulfillmentWindowPts }),
              subtitle:
                selectedLogEntries.length === 0
                  ? t('wellnessBreakdown.fulfillmentSubEmpty', { window: windowLabel })
                  : t('wellnessBreakdown.fulfillmentSub', {
                      count: selectedLogEntries.length,
                      pts: fulfillmentWindowPts,
                      window: windowLabel,
                    }),
            };

  const windowTabs: { id: CompletedWindow; label: string; count: number }[] = [
    { id: 'today', label: t('completed.windowToday'), count: windowEntriesByTile.today.length },
    { id: '7d', label: t('completed.window7d'), count: windowEntriesByTile['7d'].length },
    { id: '30d', label: t('completed.window30d'), count: windowEntriesByTile['30d'].length },
  ];

  const findLinkedTask = (proj: ProjectItem): TaskItem | undefined => {
    const byActiveId = proj.active_task_id
      ? snapshot.tasks.find((tk) => tk.id === proj.active_task_id)
      : undefined;
    if (byActiveId) return byActiveId;
    return snapshot.tasks.find((tk) => tk.project_code === proj.code && tk.status === 'ACTIVE');
  };

  const renderLogCard = (entry: WellnessLogItem, idx: number) => {
    const title = resolveLogNote(entry, t);
    const tagStyle = entry.qual_tag ? getQualBadgeStyle(entry.qual_tag) : null;
    const tagLabel = tagStyle?.labelKey ? t(tagStyle.labelKey) : entry.qual_tag;

    return (
      <article
        key={`${entry.date}-${entry.task_id}-${idx}`}
        className="rounded-2xl bg-canvas border border-hairline p-3.5 space-y-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-extrabold text-ink leading-snug break-words">{title}</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3 h-3 text-ink-soft shrink-0" aria-hidden="true" />
                <span>{formatLogDate(entry.date, lang, nowMs, t)}</span>
              </span>
              {entry.week_label && (
                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold">
                  {entry.week_label}
                </span>
              )}
            </div>
          </div>
          {entry.impact_points > 0 && (
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${
                tagStyle?.className ?? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
              }`}
            >
              {t('completed.pointsDelta', { pts: entry.impact_points })}
            </span>
          )}
        </div>
        {tagLabel && (
          <div>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                tagStyle?.className ?? 'bg-surface border-hairline text-ink-muted'
              }`}
            >
              {tagLabel}
            </span>
          </div>
        )}
      </article>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={theme.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full max-w-lg bg-surface border border-hairline rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Drawer Header */}
        <div className="px-4 pt-4 pb-3 border-b border-hairline flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <div
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${theme.iconBox}`}
              >
                {theme.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-base font-extrabold text-ink leading-tight">{theme.title}</h2>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 ${theme.pill}`}
                  >
                    {theme.metric}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted leading-snug mt-0.5 break-words">
                  {theme.subtitle}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-canvas transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Window Switcher */}
        <div className="px-4 py-2.5 bg-canvas/60 border-b border-hairline shrink-0">
          <div className="grid grid-cols-3 gap-1.5 bg-surface border border-hairline rounded-2xl p-1">
            {windowTabs.map((tab) => {
              const isActive = selectedWindow === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedWindow(tab.id)}
                  className={`min-h-[40px] px-1.5 rounded-xl text-[11px] font-bold transition-colors flex items-center justify-center gap-1 ${
                    isActive
                      ? 'bg-accent text-white shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                      isActive ? 'bg-white/20 text-white' : 'bg-canvas text-ink-soft'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Breakdown Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* PRIORITIZING */}
          {tile === 'prioritizing' && (
            <>
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('gatekeeper.activeSection')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums">
                    {activeProjects.length}/{projectCap}
                  </span>
                </div>

                {activeProjects.length === 0 ? (
                  <div className="rounded-3xl bg-canvas border border-hairline p-5 text-center space-y-2.5">
                    <div className="text-sm font-extrabold text-ink">
                      {t('wellnessBreakdown.prioritizingEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      {t('wellnessBreakdown.prioritizingEmptyBody')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGatekeeper();
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-accent text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <span>{t('wellnessBreakdown.openGatekeeperBtn')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {activeProjects.map((proj) => {
                      const linkedTask = findLinkedTask(proj);
                      const hasActiveTask = Boolean(linkedTask && linkedTask.status === 'ACTIVE');
                      return (
                        <article
                          key={proj.code}
                          className="rounded-2xl bg-canvas border border-sage-border/70 p-3.5 space-y-2.5"
                        >
                          <div className="space-y-0.5">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-sage-text">
                              {proj.domain} · {proj.code}
                            </div>
                            <h3 className="text-sm font-extrabold text-ink leading-snug">
                              {proj.title}
                            </h3>
                            {proj.desired_outcome && (
                              <p className="text-xs text-ink-muted leading-snug">
                                {proj.desired_outcome}
                              </p>
                            )}
                          </div>

                          <div className="rounded-xl bg-surface border border-hairline px-2.5 py-2 text-xs">
                            <div className="text-[10px] font-bold uppercase text-ink-soft">
                              {t('gatekeeper.nextStepLabel')}
                            </div>
                            <div className="font-semibold text-ink mt-0.5 leading-snug">
                              {linkedTask ? getTaskTitle(linkedTask, lang) : t('gatekeeper.noNextStep')}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {hasActiveTask && linkedTask && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onPlugDrain(linkedTask);
                                }}
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                              >
                                <Zap className="w-3.5 h-3.5 shrink-0" />
                                <span>{t('wellness.plugMins', { mins: linkedTask.time_mins })}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onSimplifyProject(proj, linkedTask?.id ?? proj.active_task_id ?? 'NONE');
                                onToast(t('gatekeeper.simplifyDone'));
                              }}
                              className="flex-1 min-h-[44px] px-3 rounded-xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('gatekeeper.simplifyBtn')}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('wellnessBreakdown.windowActivityTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums">
                    {selectedLogEntries.length}
                  </span>
                </div>
                {selectedLogEntries.length > 0 ? (
                  <div className="space-y-2">{selectedLogEntries.map(renderLogCard)}</div>
                ) : (
                  <p className="text-xs text-ink-muted bg-canvas border border-hairline rounded-2xl px-3.5 py-3">
                    {t('wellnessBreakdown.prioritizingWindowEmpty', { window: windowLabel })}
                  </p>
                )}
              </section>
            </>
          )}

          {/* ENERGY LEAKS */}
          {tile === 'leaks' && (
            <>
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('wellnessBreakdown.openLeaksTitle')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-bold tabular-nums">
                    {t('wellnessBreakdown.leaksBurnPill', {
                      count: highLeakTasks.length,
                      burn: totalWeeklyBurn,
                    })}
                  </span>
                </div>

                {highLeakTasks.length === 0 ? (
                  <div className="rounded-3xl bg-canvas border border-hairline p-5 text-center space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-sage-bg border border-sage-border text-sage-text mx-auto flex items-center justify-center">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="text-sm font-extrabold text-ink">
                      {t('wellnessBreakdown.leaksEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      {t('wellness.drainEmpty')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {highLeakTasks.map((task) => (
                      <article
                        key={task.id}
                        className="rounded-2xl bg-canvas border border-amberwarm-border/70 p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            <h3 className="text-sm font-extrabold text-ink leading-snug break-words">
                              {getTaskTitle(task, lang)}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-ink-muted tabular-nums">
                              <span>
                                @{task.energy} ·{' '}
                                {t('wellness.drainMeta', {
                                  burn: task.burn_rate_eur_wk,
                                  days: task.days_open,
                                  mins: task.time_mins,
                                })}
                              </span>
                              {task.context && (
                                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-[10px]">
                                  {task.context}
                                </span>
                              )}
                              {task.project_code &&
                                task.project_code.trim().toUpperCase() !== 'NONE' && (
                                  <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-[10px]">
                                    {task.project_code}
                                  </span>
                                )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPlugDrain(task);
                            }}
                            className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Zap className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('wellness.plugMins', { mins: task.time_mins })}</span>
                          </button>
                        </div>
                        {task.silent_decay_en && (
                          <p className="text-xs text-ink-muted leading-snug">
                            {task.silent_decay_en}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('wellnessBreakdown.leaksRefundedTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums">
                    {selectedLogEntries.length}
                  </span>
                </div>
                {selectedLogEntries.length > 0 ? (
                  <div className="space-y-2">{selectedLogEntries.map(renderLogCard)}</div>
                ) : (
                  <p className="text-xs text-ink-muted bg-canvas border border-hairline rounded-2xl px-3.5 py-3">
                    {t('wellnessBreakdown.leaksWindowEmpty', { window: windowLabel })}
                  </p>
                )}
              </section>
            </>
          )}

          {/* SIMPLIFIED */}
          {tile === 'simplified' && (
            <>
              {simplifiedProjects.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                      {t('gatekeeper.simplifiedSection')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums">
                      {simplifiedProjects.length}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {simplifiedProjects.map((proj) => {
                      const linkedTask = findLinkedTask(proj);
                      const hasActiveTask = Boolean(linkedTask && linkedTask.status === 'ACTIVE');
                      return (
                        <article
                          key={proj.code}
                          className="rounded-2xl bg-tealsoft-bg/50 border border-tealsoft-border p-3.5 flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-[10px] font-bold uppercase text-tealsoft-text">
                              {proj.domain} · {proj.code}
                            </div>
                            <h3 className="text-sm font-extrabold text-ink leading-snug">
                              {proj.title}
                            </h3>
                            {(proj.scratchpad_notes || proj.desired_outcome) && (
                              <p className="text-xs text-tealsoft-text/90 leading-snug">
                                {proj.scratchpad_notes || proj.desired_outcome}
                              </p>
                            )}
                          </div>
                          {hasActiveTask && linkedTask && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onPlugDrain(linkedTask);
                              }}
                              className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                            >
                              <Zap className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('wellness.plugMins', { mins: linkedTask.time_mins })}</span>
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {parkedProjects.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                      {t('gatekeeper.parkedSection')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-ink-muted text-[10px] font-bold tabular-nums">
                      {parkedProjects.length}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {parkedProjects.map((proj) => {
                      const atCap = activeProjects.length >= projectCap;
                      return (
                        <article
                          key={proj.code}
                          className="rounded-2xl bg-canvas border border-hairline p-3.5 flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-[10px] font-bold uppercase text-ink-soft">
                              {proj.domain} · {proj.code}
                            </div>
                            <h3 className="text-sm font-extrabold text-ink leading-snug">
                              {proj.title}
                            </h3>
                            {(proj.desired_outcome || proj.scratchpad_notes) && (
                              <p className="text-xs text-ink-muted leading-snug">
                                {proj.desired_outcome || proj.scratchpad_notes}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (atCap) {
                                onClose();
                                onOpenGatekeeper();
                              } else {
                                onActivateProject(proj.code);
                                onToast(t('gatekeeper.swappedToast'));
                              }
                            }}
                            className="shrink-0 min-h-[44px] px-3 rounded-xl bg-surface border border-hairline hover:border-accent/40 text-accent text-xs font-bold whitespace-nowrap"
                          >
                            {atCap
                              ? t('wellnessBreakdown.swapInGatekeeper')
                              : t('gatekeeper.activateBtn')}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('wellnessBreakdown.simplificationsTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums">
                    {selectedLogEntries.length}
                  </span>
                </div>
                {selectedLogEntries.length > 0 ? (
                  <div className="space-y-2">{selectedLogEntries.map(renderLogCard)}</div>
                ) : simplifiedProjects.length === 0 && parkedProjects.length === 0 ? (
                  <div className="rounded-3xl bg-canvas border border-hairline p-5 text-center space-y-2">
                    <div className="text-sm font-extrabold text-ink">
                      {t('wellnessBreakdown.simplifiedEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted leading-relaxed">
                      {t('wellnessBreakdown.simplifiedEmptyBody')}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted bg-canvas border border-hairline rounded-2xl px-3.5 py-3">
                    {t('wellnessBreakdown.simplifiedWindowEmpty', { window: windowLabel })}
                  </p>
                )}
              </section>
            </>
          )}

          {/* JUST FOR FUN / FULFILLMENT */}
          {tile === 'fulfillment' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onLogRest}
                  className="min-h-[44px] px-3 rounded-2xl bg-sage-bg border border-sage-border text-sage-text text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Coffee className="w-4 h-4 shrink-0" />
                  <span>{t('wellness.restBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={onLogFun}
                  className="min-h-[44px] px-3 rounded-2xl bg-indigosoft-bg border border-indigosoft-border text-indigosoft-text text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{t('focus.funLogBtn')}</span>
                </button>
              </div>

              {selectedLogEntries.length === 0 ? (
                <div className="rounded-3xl bg-canvas border border-hairline p-6 text-center space-y-2.5 my-1">
                  <div className="w-12 h-12 rounded-2xl bg-indigosoft-bg border border-indigosoft-border text-indigosoft-text mx-auto flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-extrabold text-ink">
                    {t('wellnessBreakdown.fulfillmentEmptyTitle')}
                  </div>
                  <p className="text-xs text-ink-muted leading-relaxed max-w-xs mx-auto">
                    {selectedWindow === 'today'
                      ? t('wellnessBreakdown.fulfillmentEmptyToday')
                      : selectedWindow === '7d'
                        ? t('wellnessBreakdown.fulfillmentEmpty7d')
                        : t('wellnessBreakdown.fulfillmentEmpty30d')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFocus();
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-surface border border-indigosoft-border text-indigosoft-text text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <span>{t('wellnessBreakdown.openFocusBtn')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                      {t('wellnessBreakdown.fulfillmentLogTitle', { window: windowLabel })}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigosoft-bg border border-indigosoft-border text-indigosoft-text text-[10px] font-bold tabular-nums">
                      {t('wellness.fairMeterPoints', { pts: fulfillmentWindowPts })}
                    </span>
                  </div>
                  <div className="space-y-2">{selectedLogEntries.map(renderLogCard)}</div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
