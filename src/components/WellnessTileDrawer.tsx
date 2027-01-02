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
  ROME_TIMEZONE,
  diffDateKeys,
  filterWellnessLogByWindow,
  formatWaitingShortDate,
  getActiveAutopilotItems,
  getAutopilotTitle,
  getCompletedDisplayTitle,
  getConfigValue,
  getProjectNextAction,
  getProjectOutcome,
  getProjectTitle,
  getRomeDateKey,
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
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  waiting: PartitionedWaitingItems;
  rawEnergyPct: number;
  nowMs: number;
  coreGateUnlocked?: boolean;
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

  const todayKey = getRomeDateKey(nowMs);
  const itemKey = getRomeDateKey(ms);
  const diffDays = itemKey && todayKey ? diffDateKeys(todayKey, itemKey) : 0;
  const date = new Date(ms);

  if (hasExplicitTime) {
    const diffMs = Math.max(0, nowMs - ms);
    if (diffDays === 0) {
      if (diffMs < 60_000) return t('completed.timeJustNow');
      if (diffMs < 3_600_000) {
        return t('completed.timeMinsAgo', { n: Math.max(1, Math.floor(diffMs / 60_000)) });
      }
      return t('completed.timeHoursAgo', { n: Math.max(1, Math.floor(diffMs / 3_600_000)) });
    }
    if (diffDays === 1) return t('completed.timeYesterday');
  }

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
  snapshot,
  completedHistory,
  waiting,
  rawEnergyPct,
  nowMs,
  coreGateUnlocked = true,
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
  const [confirmSimplifyCode, setConfirmSimplifyCode] = useState<string | null>(null);
  const prevTileRef = useRef<WellnessTileKey | null>(null);

  useEffect(() => {
    if (tile && tile !== prevTileRef.current) {
      setConfirmSimplifyCode(null);
    }
    if (!tile) {
      setConfirmSimplifyCode(null);
    }
    prevTileRef.current = tile;
  }, [tile]);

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

  const todayLogs = useMemo(
    () => filterWellnessLogByWindow(snapshot.wellnessLog, 'today', nowMs),
    [snapshot.wellnessLog, nowMs],
  );

  const todayCompletedByTile = useMemo(
    () => ({
      prioritizing: completedHistory.windowToday.filter(isCompletedPrioritizingWin),
      leaks: completedHistory.windowToday.filter(isCompletedLeakWin),
    }),
    [completedHistory.windowToday],
  );

  const todayLogEntriesByTile = useMemo(
    () => ({
      simplified: todayLogs.filter(isWellnessSimplificationEntry),
      fulfillment: todayLogs.filter(isWellnessFulfillmentEntry),
    }),
    [todayLogs],
  );

  if (!tile) return null;

  const isCompletedTile = tile === 'prioritizing' || tile === 'leaks';
  const selectedCompletedItems = isCompletedTile ? todayCompletedByTile[tile] : [];
  const selectedLogEntries = isCompletedTile ? [] : todayLogEntriesByTile[tile];

  const fulfillmentWindowPts =
    tile === 'fulfillment'
      ? selectedLogEntries.reduce((sum, entry) => sum + entry.impact_points, 0)
      : 0;

  const windowLabel = t('completed.windowToday');

  const simplifiedSnapshotCount =
    simplifiedProjects.length + parkedProjects.length + autopilotProjects.length;

  const theme =
    tile === 'prioritizing'
      ? {
          icon: <Layers className="w-4 h-4" />,
          iconBox: 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300',
          pill: 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300',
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
            iconBox: 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300',
            pill: 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300',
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
              iconBox: 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300',
              pill: 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300',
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
              iconBox: 'bg-indigosoft-bg dark:bg-indigo-950/45 border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300',
              pill: 'bg-indigosoft-bg dark:bg-indigo-950/45 border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300',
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
        className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">{title}</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted dark:text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3 h-3 text-ink-soft dark:text-slate-500 shrink-0" aria-hidden="true" />
                <span>{formatTimeFromMs(item.completedAtMs, item.hasExplicitTime, lang, nowMs, t)}</span>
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
              {item.weekLabel && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {item.weekLabel}
                </span>
              )}
            </div>
          </div>
          {item.impactPoints && item.impactPoints > 0 && (
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${
                tagStyle?.className ?? 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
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
                    tagStyle?.className ?? 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
                  }`}
                >
                  {tagLabel}
                </span>
              </div>
            )}
            {item.notes && (
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug break-words">{item.notes}</p>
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
        className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">{title}</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted dark:text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3 h-3 text-ink-soft dark:text-slate-500 shrink-0" aria-hidden="true" />
                <span>{formatLogDate(entry.date, lang, nowMs, t)}</span>
              </span>
              {entry.week_label && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {entry.week_label}
                </span>
              )}
            </div>
          </div>
          {entry.impact_points > 0 && (
            <span
              className={`shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${
                tagStyle?.className ?? 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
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
                tagStyle?.className ?? 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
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
      className="fixed inset-0 z-50 bg-ink/40 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full max-w-lg bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Drawer Header */}
        <div className="px-4 pt-4 pb-3 border-b border-hairline dark:border-slate-800 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <div
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${theme.iconBox}`}
              >
                {theme.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-base font-extrabold text-ink dark:text-slate-100 leading-tight">{theme.title}</h2>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 ${theme.pill}`}
                  >
                    {theme.metric}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug mt-0.5 break-words">
                  {theme.subtitle}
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

        {/* Scrollable Breakdown Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* PRIORITIZING */}
          {tile === 'prioritizing' && (
            <>
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    {t('gatekeeper.activeSection')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                    {activeProjects.length}/{projectCap}
                  </span>
                </div>

                {activeProjects.length === 0 ? (
                  <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-5 text-center space-y-2.5">
                    <div className="text-sm font-extrabold text-ink dark:text-slate-100">
                      {t('wellnessBreakdown.prioritizingEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                      {t('wellnessBreakdown.prioritizingEmptyBody')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGatekeeper();
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-accent dark:bg-teal-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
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
                          className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-sage-border/70 dark:border-emerald-800/60 p-3.5 space-y-2.5"
                        >
                          <div className="space-y-0.5">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-sage-text dark:text-emerald-300">
                              {proj.domain} · {proj.code}
                            </div>
                            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug">
                              {getProjectTitle(proj, lang)}
                            </h3>
                            {(() => {
                              const outcome = getProjectOutcome(proj, lang);
                              return outcome ? (
                                <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug">{outcome}</p>
                              ) : null;
                            })()}
                          </div>

                          <div className="rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 px-2.5 py-2 text-xs">
                            <div className="text-[10px] font-bold uppercase text-ink-soft dark:text-slate-400">
                              {t('gatekeeper.nextStepLabel')}
                            </div>
                            <div className="font-semibold text-ink dark:text-slate-100 mt-0.5 leading-snug">
                              {linkedTask
                                ? getTaskTitle(linkedTask, lang)
                                : getProjectNextAction(proj, lang) || t('gatekeeper.noNextStep')}
                            </div>
                          </div>

                          {confirmSimplifyCode === proj.code ? (
                            <div className="rounded-xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 p-2.5 space-y-2">
                              <p className="text-[11px] font-bold text-tealsoft-text dark:text-teal-300 leading-snug">
                                {t('gatekeeper.simplifyConfirmPrompt')}
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmSimplifyCode(null)}
                                  className="min-h-[40px] rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink-muted dark:text-slate-300"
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
                                  className="min-h-[40px] rounded-xl bg-accent dark:bg-teal-600 text-white text-xs font-bold flex items-center justify-center gap-1"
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
                                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                                >
                                  <Zap className="w-3.5 h-3.5 shrink-0" />
                                  <span>{t('wellness.plugMins', { mins: linkedTask.time_mins })}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setConfirmSimplifyCode(proj.code)}
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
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
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    {t('wellnessBreakdown.windowActivityTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                    {selectedCompletedItems.length}
                  </span>
                </div>
                {selectedCompletedItems.length > 0 ? (
                  <div className="space-y-2">
                    {selectedCompletedItems.map(renderCompletedCard)}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted dark:text-slate-400 bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 rounded-2xl px-3.5 py-3">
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
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    {t('wellnessBreakdown.openLeaksTitle')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold tabular-nums">
                    {t('wellnessBreakdown.leaksBurnPill', {
                      count: highLeakTasks.length,
                      burn: totalWeeklyBurn,
                    })}
                  </span>
                </div>

                {highLeakTasks.length === 0 ? (
                  <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-5 text-center space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 mx-auto flex items-center justify-center">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="text-sm font-extrabold text-ink dark:text-slate-100">
                      {t('wellnessBreakdown.leaksEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                      {t('wellness.drainEmpty')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {highLeakTasks.map((task) => (
                      <article
                        key={task.id}
                        className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-amberwarm-border/70 dark:border-amber-800/60 p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
                              {getTaskTitle(task, lang)}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-ink-muted dark:text-slate-400 tabular-nums">
                              <span>
                                @{task.energy} ·{' '}
                                {t('wellness.drainMeta', {
                                  burn: task.burn_rate_eur_wk,
                                  days: task.days_open,
                                  mins: task.time_mins,
                                })}
                              </span>
                              {task.context && (
                                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px]">
                                  {task.context}
                                </span>
                              )}
                              {task.project_code &&
                                task.project_code.trim().toUpperCase() !== 'NONE' && (
                                  <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px]">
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
                            className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Zap className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('wellness.plugMins', { mins: task.time_mins })}</span>
                          </button>
                        </div>
                        {(() => {
                          const silentDecay = getTaskSilentDecay(task, lang);
                          return silentDecay ? (
                            <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug">{silentDecay}</p>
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
                      <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400 truncate">
                        {t('wellnessBreakdown.followUpLoopsTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenWaitingTab('FOLLOW_UP');
                        }}
                        className="shrink-0 min-h-[36px] px-2.5 rounded-xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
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
                                ? 'bg-sage-bg/40 dark:bg-emerald-950/30 border-sage-border dark:border-emerald-800/60'
                                : 'bg-amberwarm-bg/35 dark:bg-amber-950/30 border-amberwarm-border/80 dark:border-amber-800/60'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isReplied ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                                    <MailCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{t('search.statusReplied')}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold">
                                    <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{t('waiting.dueNowBadge')}</span>
                                  </span>
                                )}
                                {entry.item.recipient && (
                                  <span className="text-[11px] font-semibold text-ink-muted dark:text-slate-400 truncate max-w-full">
                                    {entry.item.recipient}
                                  </span>
                                )}
                              </div>
                              <h3 className="text-xs font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
                                {getWaitingDisplaySubject(entry.item, lang)}
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenWaitingTab('FOLLOW_UP');
                              }}
                              className="shrink-0 min-h-[44px] px-2.5 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-accent dark:text-teal-400 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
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
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    {t('wellnessBreakdown.leaksRefundedTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                    {selectedCompletedItems.length}
                  </span>
                </div>
                {selectedCompletedItems.length > 0 ? (
                  <div className="space-y-2">
                    {selectedCompletedItems.map(renderCompletedCard)}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted dark:text-slate-400 bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 rounded-2xl px-3.5 py-3">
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
                  <div className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 px-3 py-2 flex items-start gap-2">
                    <span className="shrink-0 mt-0.5 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold uppercase tracking-wide">
                      {t('wellnessBreakdown.currentSnapshotBadge')}
                    </span>
                    <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug">
                      {t('wellnessBreakdown.snapshotHint', { window: windowLabel })}
                    </p>
                  </div>

                  {simplifiedProjects.length > 0 && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400 truncate">
                            {t('gatekeeper.simplifiedSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[9px] font-bold uppercase text-ink-soft dark:text-slate-400">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums shrink-0">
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
                              className="rounded-2xl bg-tealsoft-bg/50 dark:bg-teal-950/35 border border-tealsoft-border dark:border-teal-800/60 p-3.5 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10px] font-bold uppercase text-tealsoft-text dark:text-teal-300">
                                  {proj.domain} · {proj.code}
                                </div>
                                <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug">
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {(() => {
                                  const sub =
                                    getProjectNextAction(proj, lang) ||
                                    proj.scratchpad_notes ||
                                    getProjectOutcome(proj, lang);
                                  return sub ? (
                                    <p className="text-xs text-tealsoft-text/90 dark:text-teal-200/80 leading-snug">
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
                                  className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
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
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400 truncate">
                            {t('gatekeeper.parkedSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[9px] font-bold uppercase text-ink-soft dark:text-slate-400">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 text-[10px] font-bold tabular-nums shrink-0">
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
                              className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10px] font-bold uppercase text-ink-soft dark:text-slate-400">
                                  {proj.domain} · {proj.code}
                                </div>
                                <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug">
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {outcome && (
                                  <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug">{outcome}</p>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={!coreGateUnlocked}
                                onClick={() => {
                                  if (!coreGateUnlocked) return;
                                  if (atCap) {
                                    onClose();
                                    onOpenGatekeeper();
                                  } else {
                                    onActivateProject(proj.code);
                                    onToast(t('gatekeeper.swappedToast'));
                                  }
                                }}
                                className={`shrink-0 min-h-[44px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap ${
                                  coreGateUnlocked
                                    ? 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-accent dark:text-teal-400'
                                    : 'bg-canvas dark:bg-slate-800/50 border-hairline dark:border-slate-800 text-ink-soft dark:text-slate-500 opacity-60 cursor-not-allowed'
                                }`}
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
                          <Repeat className="w-3.5 h-3.5 text-sage-text dark:text-emerald-400 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400 truncate">
                            {t('wellnessBreakdown.runningOnAutopilotSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[9px] font-bold uppercase text-ink-soft dark:text-slate-400">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums shrink-0">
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
                              className="rounded-2xl bg-sage-bg/50 dark:bg-emerald-950/35 border border-sage-border dark:border-emerald-800/60 p-3.5 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-[10px] font-bold uppercase text-sage-text dark:text-emerald-300">
                                  {proj.domain} · {proj.code}
                                </div>
                                <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug">
                                  {getProjectTitle(proj, lang)}
                                </h3>
                                {sub && (
                                  <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug">{sub}</p>
                                )}
                              </div>
                              <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                                {t('wellnessBreakdown.autopilotProjectBadge')}
                              </span>
                            </article>
                          );
                        })}

                        {activeAutopilotItems.map((ap) => (
                          <article
                            key={`ap-item-${ap.id}`}
                            className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3 flex items-start justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-[10px] font-bold uppercase text-ink-soft dark:text-slate-400">
                                {[ap.category, ap.frequency].filter(Boolean).join(' · ') ||
                                  t('wellnessBreakdown.autopilotRoutineBadge')}
                              </div>
                              <h3 className="text-xs font-extrabold text-ink dark:text-slate-100 leading-snug">
                                {getAutopilotDisplayTitle(ap, lang)}
                              </h3>
                            </div>
                            <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 text-[10px] font-bold tabular-nums">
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
                          <CalendarClock className="w-3.5 h-3.5 text-tealsoft-text dark:text-teal-300 shrink-0" aria-hidden="true" />
                          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400 truncate">
                            {t('wellnessBreakdown.waitingByDateSection')}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[9px] font-bold uppercase text-ink-soft dark:text-slate-400">
                            {t('wellnessBreakdown.currentSnapshotBadge')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenWaitingTab('WAITING_DATE');
                          }}
                          className="shrink-0 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums inline-flex items-center gap-1"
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
                                  ? 'bg-amberwarm-bg/35 dark:bg-amber-950/30 border-amberwarm-border/80 dark:border-amber-800/60'
                                  : 'bg-tealsoft-bg/35 dark:bg-teal-950/30 border-tealsoft-border/80 dark:border-teal-800/60'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <h3 className="text-xs font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
                                  {getWaitingDisplaySubject(entry.item, lang)}
                                </h3>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-bold tabular-nums ${
                                      isReady
                                        ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                                        : 'bg-surface dark:bg-slate-900 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
                                    }`}
                                  >
                                    <CalendarClock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{badgeText}</span>
                                  </span>
                                  {entry.item.context && (
                                    <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold text-ink-muted dark:text-slate-300">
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
                                  className="shrink-0 min-h-[44px] px-2.5 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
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

                  <div className="border-t border-hairline dark:border-slate-800 pt-1" />
                </div>
              )}

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                    {t('wellnessBreakdown.simplificationsTitle', { window: windowLabel })}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums">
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
                  <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-5 text-center space-y-2">
                    <div className="text-sm font-extrabold text-ink dark:text-slate-100">
                      {t('wellnessBreakdown.simplifiedEmptyTitle')}
                    </div>
                    <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                      {t('wellnessBreakdown.simplifiedEmptyBody')}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted dark:text-slate-400 bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 rounded-2xl px-3.5 py-3">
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
                  className="min-h-[44px] px-3 rounded-2xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Coffee className="w-4 h-4 shrink-0" />
                  <span>{t('wellness.restBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={onLogFun}
                  className="min-h-[44px] px-3 rounded-2xl bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{t('focus.funLogBtn')}</span>
                </button>
              </div>

              {selectedLogEntries.length === 0 ? (
                <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2.5 my-1">
                  <div className="w-12 h-12 rounded-2xl bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 mx-auto flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-extrabold text-ink dark:text-slate-100">
                    {t('wellnessBreakdown.fulfillmentEmptyTitle')}
                  </div>
                  <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                    {t('wellnessBreakdown.fulfillmentEmptyToday')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFocus();
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-surface dark:bg-slate-900 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <span>{t('wellnessBreakdown.openFocusBtn')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                      {t('wellnessBreakdown.fulfillmentLogTitle', { window: windowLabel })}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-[10px] font-bold tabular-nums">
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
