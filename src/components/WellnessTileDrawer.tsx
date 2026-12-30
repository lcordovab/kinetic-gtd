import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Clock,
  Coffee,
  Flame,
  Layers,
  MailCheck,
  Minimize2,
  Repeat,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  AutopilotItem,
  CompletedHistoryItem,
  CompletedWindow,
  GroupedCompletedHistory,
  KineticSnapshot,
  Lang,
  PartitionedWaitingItems,
  ProjectItem,
  TaskItem,
  WaitingType,
  WellnessLogItem,
  WellnessTileKey,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  filterWellnessLogByWindow,
  formatWaitingShortDate,
  getActiveAutopilotItems,
  getAutopilotTitle,
  getCompletedDisplayTitle,
  getConfigValue,
  getProjectNextAction,
  getProjectOutcome,
  getProjectTitle,
  getTaskSilentDecay,
  getTaskTitle,
  getWaitingDisplaySubject,
  isAutopilotProjectStatus,
  isCompletedLeakWin,
  isCompletedPrioritizingWin,
  isHighLeakTask,
  isWellnessFulfillmentEntry,
  isWellnessSimplificationEntry,
  parseAutopilotCounter,
  parseCompletedTimestamp,
  sortHighLeakTasks,
} from '../lib/sheetsApi';

interface WellnessTileDrawerProps {
  tile: WellnessTileKey | null;
  initialWindow?: CompletedWindow;
  resetSeq?: number;
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  waiting: PartitionedWaitingItems;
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
  onOpenWaitingTab: (tab: WaitingType) => void;
  onToast: (msg: string) => void;
}

const DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

function formatTimeFromMs(
  ms: number,
  hasExplicitTime: boolean,
  lang: Lang,
  nowMs: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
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

function formatLogDate(
  dateStr: string,
  lang: Lang,
  nowMs: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const { ms, hasExplicitTime } = parseCompletedTimestamp(dateStr);
  return formatTimeFromMs(ms, hasExplicitTime, lang, nowMs, t);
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
  autopilotItems: AutopilotItem[],
  lang: Lang,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (/^sys_[1-4]$/.test(entry.task_id)) {
    return t(`wellness.demoNotes.${entry.task_id}`);
  }
  const matchedAp = autopilotItems.find((a) => a.id === entry.task_id);
  if (matchedAp) {
    return getAutopilotTitle(matchedAp, lang);
  }
  return entry.notes?.trim() || entry.qual_tag?.trim() || entry.action_type;
}

function getAutopilotDisplayTitle(item: AutopilotItem, lang: Lang): string {
  return getAutopilotTitle(item, lang);
}

function formatAutopilotStatusPill(item: AutopilotItem): string {
  const targetNum = parseAutopilotCounter(item.target_value);
  const statusNum = parseAutopilotCounter(item.status_value);
  if (item.proof_badge && (targetNum === null || targetNum <= 1)) {
    return item.proof_badge;
  }
  if (targetNum !== null && targetNum > 0 && statusNum !== null) {
    return `${Math.min(targetNum, statusNum)}/${targetNum}`;
  }
  return item.autopilot_status || item.status_value || item.target_value || 'ON';
}

export const WellnessTileDrawer: React.FC<WellnessTileDrawerProps> = ({
  tile,
  initialWindow = 'today',
  resetSeq = 0,
  snapshot,
  completedHistory,
  waiting,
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
  onOpenWaitingTab,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [selectedWindow, setSelectedWindow] = useState<CompletedWindow>(initialWindow);
  const [confirmSimplifyCode, setConfirmSimplifyCode] = useState<string | null>(null);
  const prevTileRef = useRef<WellnessTileKey | null>(null);
  const prevResetSeqRef = useRef<number>(resetSeq);

  useEffect(() => {
    if (tile && tile !== prevTileRef.current) {
      setSelectedWindow(initialWindow);
      setConfirmSimplifyCode(null);
    }
    if (!tile) {
      setConfirmSimplifyCode(null);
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
  const autopilotProjects = useMemo(
    () => snapshot.projects.filter((p) => isAutopilotProjectStatus(p.status)),
    [snapshot.projects],
  );
  const activeAutopilotItems = useMemo(
    () => getActiveAutopilotItems(snapshot.autopilot),
    [snapshot.autopilot],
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

  const windowLogs = useMemo(
    () => ({
      today: filterWellnessLogByWindow(snapshot.wellnessLog, 'today', nowMs),
      '7d': filterWellnessLogByWindow(snapshot.wellnessLog, '7d', nowMs),
      '30d': filterWellnessLogByWindow(snapshot.wellnessLog, '30d', nowMs),
    }),
    [snapshot.wellnessLog, nowMs],
  );

  const windowCompletedByTile = useMemo(
    () => ({
      prioritizing: {
        today: completedHistory.windowToday.filter(isCompletedPrioritizingWin),
        '7d': completedHistory.window7d.filter(isCompletedPrioritizingWin),
        '30d': completedHistory.window30d.filter(isCompletedPrioritizingWin),
      },
      leaks: {
        today: completedHistory.windowToday.filter(isCompletedLeakWin),
        '7d': completedHistory.window7d.filter(isCompletedLeakWin),
        '30d': completedHistory.window30d.filter(isCompletedLeakWin),
      },
    }),
    [completedHistory],
  );

  const windowLogEntriesByTile = useMemo(
    () => ({
      simplified: {
        today: windowLogs.today.filter(isWellnessSimplificationEntry),
        '7d': windowLogs['7d'].filter(isWellnessSimplificationEntry),
        '30d': windowLogs['30d'].filter(isWellnessSimplificationEntry),
      },
      fulfillment: {
        today: windowLogs.today.filter(isWellnessFulfillmentEntry),
        '7d': windowLogs['7d'].filter(isWellnessFulfillmentEntry),
        '30d': windowLogs['30d'].filter(isWellnessFulfillmentEntry),
      },
    }),
    [windowLogs],
  );

  if (!tile) return null;

  const isCompletedTile = tile === 'prioritizing' || tile === 'leaks';
  const selectedCompletedItems = isCompletedTile
    ? windowCompletedByTile[tile][selectedWindow]
    : [];
  const selectedLogEntries = isCompletedTile
    ? []
    : windowLogEntriesByTile[tile][selectedWindow];

  const getWindowCount = (win: CompletedWindow): number =>
    isCompletedTile
      ? windowCompletedByTile[tile][win].length
      : windowLogEntriesByTile[tile][win].length;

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

  const simplifiedSnapshotCount =
    simplifiedProjects.length + parkedProjects.length + autopilotProjects.length;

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
            metric: String(simplifiedSnapshotCount),
            subtitle:
              autopilotProjects.length > 0
                ? t('wellnessBreakdown.simplifiedSubWithAutopilot', {
                    count: simplifiedProjects.length,
                    parked: parkedProjects.length,
                    autopilot: autopilotProjects.length,
                    wins: selectedLogEntries.length,
                    window: windowLabel,
                  })
                : t('wellnessBreakdown.simplifiedSub', {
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
    { id: 'today', label: t('completed.windowToday'), count: getWindowCount('today') },
    { id: '7d', label: t('completed.window7d'), count: getWindowCount('7d') },
    { id: '30d', label: t('completed.window30d'), count: getWindowCount('30d') },
  ];

  const findLinkedTask = (proj: ProjectItem): TaskItem | undefined => {
    const byActiveId = proj.active_task_id
      ? snapshot.tasks.find((tk) => tk.id === proj.active_task_id)
      : undefined;
    if (byActiveId) return byActiveId;
    return snapshot.tasks.find((tk) => tk.project_code === proj.code && tk.status === 'ACTIVE');
  };

  const renderCompletedCard = (item: CompletedHistoryItem) => {
    const title =
      item.isDemoNote && item.taskId
        ? t(`wellness.demoNotes.${item.taskId}`)
        : getCompletedDisplayTitle(item, lang);
    const tagStyle = item.qualTag ? getQualBadgeStyle(item.qualTag) : null;
    const tagLabel = tagStyle?.labelKey ? t(tagStyle.labelKey) : item.qualTag;

    return (
      <article
        key={item.key}
        className="rounded-2xl bg-canvas border border-hairline p-3.5 space-y-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-extrabold text-ink leading-snug break-words">{title}</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3 h-3 text-ink-soft shrink-0" aria-hidden="true" />
                <span>{formatTimeFromMs(item.completedAtMs, item.hasExplicitTime, lang, nowMs, t)}</span>
              </span>
              {item.context && (
                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold">
                  {item.context}
                </span>
              )}
              {item.projectCode && (
                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold">
                  {item.projectCode}
                </span>
              )}
              {item.weekLabel && (
                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold">
                  {item.weekLabel}
                </span>
              )}
            </div>
          </div>
          {item.impactPoints && item.impactPoints > 0 && (
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${
                tagStyle?.className ?? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
              }`}
            >
              {t('completed.pointsDelta', { pts: item.impactPoints })}
            </span>
          )}
        </div>
        {(tagLabel || item.notes) && (
          <div className="space-y-1.5">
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
            {item.notes && (
              <p className="text-xs text-ink-muted leading-snug break-words">{item.notes}</p>
            )}
          </div>
        )}
      </article>
    );
  };

  const renderLogCard = (entry: WellnessLogItem, idx: number) => {
    const title = resolveLogNote(entry, snapshot.autopilot, lang, t);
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
                              {getProjectTitle(proj, lang)}
                            </h3>
                            {(() => {
                              const outcome = getProjectOutcome(proj, lang);
                              return outcome ? (
                                <p className="text-xs text-ink-muted leading-snug">{outcome}</p>
                              ) : null;
                            })()}
                          </div>

                          <div className="rounded-xl bg-surface border border-hairline px-2.5 py-2 text-xs">
                            <div className="text-[10px] font-bold uppercase text-ink-soft">
                              {t('gatekeeper.nextStepLabel')}
                            </div>
                            <div className="font-semibold text-ink mt-0.5 leading-snug">
                              {linkedTask
                                ? getTaskTitle(linkedTask, lang)
                                : getProjectNextAction(proj, lang) || t('gatekeeper.noNextStep')}
                            </div>
                          </div>

                          {confirmSimplifyCode === proj.code ? (
                            <div className="rounded-xl bg-tealsoft-bg border border-tealsoft-border p-2.5 space-y-2">
                              <p className="text-[11px] font-bold text-tealsoft-text leading-snug">
                                {t('gatekeeper.simplifyConfirmPrompt')}
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmSimplifyCode(null)}
                                  className="min-h-[40px] rounded-xl bg-surface border border-hairline text-xs font-semibold text-ink-muted"
                                >
                                  {t('common.cancel')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSimplifyProject(
                                      proj,
                                      linkedTask?.id ?? proj.active_task_id ?? 'NONE',
                                    );
                                    setConfirmSimplifyCode(null);
                                    onToast(t('gatekeeper.simplifyDone'));
                                  }}
                                  className="min-h-[40px] rounded-xl bg-accent text-white text-xs font-bold flex items-center justify-center gap-1"
                                >
                                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{t('gatekeeper.simplifyConfirmBtn')}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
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
                                onClick={() => setConfirmSimplifyCode(proj.code)}
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                                <span>{t('gatekeeper.simplifyBtn')}</span>
                              </button>
                            </div>
                          )}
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
                    {selectedCompletedItems.length}
                  </span>
                </div>
                {selectedCompletedItems.length > 0 ? (
                  <div className="space-y-2">
                    {selectedCompletedItems.map(renderCompletedCard)}
                  </div>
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
                        {(() => {
                          const silentDecay = getTaskSilentDecay(task, lang);
                          return silentDecay ? (
                            <p className="text-xs text-ink-muted leading-snug">{silentDecay}</p>
                          ) : null;
                        })()}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {(() => {
                const actionableFollowUps = [
                  ...waiting.followUps.replied,
                  ...waiting.followUps.dueNow,
                ];
                if (actionableFollowUps.length === 0) return null;
                return (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted truncate">
                        {t('wellnessBreakdown.followUpLoopsTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenWaitingTab('FOLLOW_UP');
                        }}
                        className="shrink-0 min-h-[36px] px-2.5 rounded-xl bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{t('wellnessBreakdown.openFollowUpTabBtn', { count: actionableFollowUps.length })}</span>
                        <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="space-y-2">
                      {actionableFollowUps.map((entry) => {
                        const isReplied = entry.item.status === 'REPLIED';
                        return (
                          <article
                            key={`fu-leak-${entry.item.source}-${entry.item.id}`}
                            className={`rounded-2xl border p-3 flex items-start justify-between gap-2.5 ${
                              isReplied
                                ? 'bg-sage-bg/40 border-sage-border'
                                : 'bg-amberwarm-bg/35 border-amberwarm-border/80'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isReplied ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold">
                                    <MailCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{t('search.statusReplied')}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-bold">
                                    <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{t('waiting.dueNowBadge')}</span>
                                  </span>
                                )}
                                {entry.item.recipient && (
                                  <span className="text-[11px] font-semibold text-ink-muted truncate max-w-full">
                                    {entry.item.recipient}
                                  </span>
                                )}
                              </div>
                              <h3 className="text-xs font-extrabold text-ink leading-snug break-words">
                                {getWaitingDisplaySubject(entry.item, lang)}
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenWaitingTab('FOLLOW_UP');
                              }}
                              className="shrink-0 min-h-[44px] px-2.5 rounded-xl bg-surface border border-hairline hover:border-accent/40 text-accent text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <span>{t('wellnessBreakdown.actBtn')}</span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })()}

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                    {t('wellnessBreakdown.leaksRefundedTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums">
                    {selectedCompletedItems.length}
                  </span>
                </div>
                {selectedCompletedItems.length > 0 ? (
                  <div className="space-y-2">
                    {selectedCompletedItems.map(renderCompletedCard)}
                  </div>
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
              {(simplifiedProjects.length > 0 ||
                parkedProjects.length > 0 ||
                autopilotProjects.length > 0 ||
                activeAutopilotItems.length > 0 ||
                waiting.waitingByDate.all.length > 0) && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-canvas border border-hairline px-3 py-2 flex items-start gap-2">
                    <span className="shrink-0 mt-0.5 px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold uppercase tracking-wide">
                      {t('wellnessBreakdown.currentSnapshotBadge')}
                    </span>
                    <p className="text-[11px] text-ink-muted leading-snug">
                      {t('wellnessBreakdown.snapshotHint', { window: windowLabel })}
                    </p>
                  </div>

                  {simplifiedProjects.length > 0 && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted truncate">
                            {t('gatekeeper.simplifiedSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas border border-hairline text-[9px] font-bold uppercase text-ink-soft">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums shrink-0">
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
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {(() => {
                                  const sub =
                                    getProjectNextAction(proj, lang) ||
                                    proj.scratchpad_notes ||
                                    getProjectOutcome(proj, lang);
                                  return sub ? (
                                    <p className="text-xs text-tealsoft-text/90 leading-snug">
                                      {sub}
                                    </p>
                                  ) : null;
                                })()}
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
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted truncate">
                            {t('gatekeeper.parkedSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas border border-hairline text-[9px] font-bold uppercase text-ink-soft">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-ink-muted text-[10px] font-bold tabular-nums shrink-0">
                          {parkedProjects.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {parkedProjects.map((proj) => {
                          const atCap = activeProjects.length >= projectCap;
                          const outcome = getProjectOutcome(proj, lang) || proj.scratchpad_notes;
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
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {outcome && (
                                  <p className="text-xs text-ink-muted leading-snug">{outcome}</p>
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

                  {(autopilotProjects.length > 0 || activeAutopilotItems.length > 0) && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Repeat className="w-3.5 h-3.5 text-sage-text shrink-0" aria-hidden="true" />
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted truncate">
                            {t('wellnessBreakdown.runningOnAutopilotSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas border border-hairline text-[9px] font-bold uppercase text-ink-soft">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums shrink-0">
                          {autopilotProjects.length + activeAutopilotItems.length}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {autopilotProjects.map((proj) => {
                          const sub =
                            getProjectNextAction(proj, lang) ||
                            proj.scratchpad_notes ||
                            getProjectOutcome(proj, lang);
                          return (
                            <article
                              key={`ap-prj-${proj.code}`}
                              className="rounded-2xl bg-sage-bg/50 border border-sage-border p-3.5 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10px] font-bold uppercase text-sage-text">
                                  {proj.domain} · {proj.code}
                                </div>
                                <h3 className="text-sm font-extrabold text-ink leading-snug">
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {sub && (
                                  <p className="text-xs text-ink-muted leading-snug">{sub}</p>
                                )}
                              </div>
                              <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface border border-sage-border text-sage-text text-[10px] font-bold">
                                {t('wellnessBreakdown.autopilotProjectBadge')}
                              </span>
                            </article>
                          );
                        })}

                        {activeAutopilotItems.map((ap) => (
                          <article
                            key={`ap-item-${ap.id}`}
                            className="rounded-2xl bg-canvas border border-hairline p-3 flex items-start justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-[10px] font-bold uppercase text-ink-soft">
                                {[ap.category, ap.frequency].filter(Boolean).join(' · ') ||
                                  t('wellnessBreakdown.autopilotRoutineBadge')}
                              </div>
                              <h3 className="text-xs font-extrabold text-ink leading-snug">
                                {getAutopilotDisplayTitle(ap, lang)}
                              </h3>
                            </div>
                            <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface border border-hairline text-ink-muted text-[10px] font-bold tabular-nums">
                              {formatAutopilotStatusPill(ap)}
                            </span>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {waiting.waitingByDate.all.length > 0 && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <CalendarClock className="w-3.5 h-3.5 text-tealsoft-text shrink-0" aria-hidden="true" />
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted truncate">
                            {t('wellnessBreakdown.waitingByDateSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas border border-hairline text-[9px] font-bold uppercase text-ink-soft">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenWaitingTab('WAITING_DATE');
                          }}
                          className="shrink-0 px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums inline-flex items-center gap-1"
                        >
                          <span>{waiting.waitingByDate.all.length}</span>
                          <ArrowRight className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="space-y-2">
                        {waiting.waitingByDate.all.map((entry) => {
                          const dt = entry.dateTiming;
                          const isReady = Boolean(dt?.isDateReached);
                          const dateText = dt?.waitUntilDate
                            ? formatWaitingShortDate(dt.waitUntilDate, lang, nowMs)
                            : '';
                          const badgeText = !dt?.waitUntilDate
                            ? t('waiting.noDateBadge')
                            : isReady
                              ? t('waiting.readyNowBadge')
                              : dt.daysUntilDate !== null
                                ? t('wellness.waitingDateNextChip', {
                                    date: dateText,
                                    days: dt.daysUntilDate,
                                  })
                                : dateText;

                          return (
                            <article
                              key={`wbd-snap-${entry.item.source}-${entry.item.id}`}
                              className={`rounded-2xl border p-3 flex items-start justify-between gap-2.5 ${
                                isReady
                                  ? 'bg-amberwarm-bg/35 border-amberwarm-border/80'
                                  : 'bg-tealsoft-bg/35 border-tealsoft-border/80'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <h3 className="text-xs font-extrabold text-ink leading-snug break-words">
                                  {getWaitingDisplaySubject(entry.item, lang)}
                                </h3>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-bold tabular-nums ${
                                      isReady
                                        ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
                                        : 'bg-surface border-tealsoft-border text-tealsoft-text'
                                    }`}
                                  >
                                    <CalendarClock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{badgeText}</span>
                                  </span>
                                  {entry.item.context && (
                                    <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold text-ink-muted">
                                      {entry.item.context}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {isReady && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenWaitingTab('WAITING_DATE');
                                  }}
                                  className="shrink-0 min-h-[44px] px-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>{t('wellnessBreakdown.actBtn')}</span>
                                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                </button>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  <div className="border-t border-hairline pt-1" />
                </div>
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
                ) : simplifiedProjects.length === 0 &&
                  parkedProjects.length === 0 &&
                  autopilotProjects.length === 0 &&
                  activeAutopilotItems.length === 0 &&
                  waiting.waitingByDate.all.length === 0 ? (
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
