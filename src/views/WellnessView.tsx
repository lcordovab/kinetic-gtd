import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Coffee,
  Flame,
  History,
  Hourglass,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  CompletedWindow,
  DailyFairMeterMetrics,
  DailyFairMeterPoint,
  GroupedCompletedHistory,
  KineticSnapshot,
  PartitionedWaitingItems,
  TaskItem,
  WaitingType,
  WellnessTileKey,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  computeDailyFairMeterBarHeight,
  computeDailyFairMeterScale,
  filterWellnessLogByWindow,
  formatDailyMeterDateLabel,
  formatWaitingShortDate,
  getConfigValue,
  getTaskTitle,
  isAutopilotProjectStatus,
  isHighLeakTask,
  isRomeHolidayToday,
  isWellnessCompletionEntry,
  isWellnessFulfillmentEntry,
  sortHighLeakTasks,
} from '../lib/sheetsApi';

interface WellnessViewProps {
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  waiting: PartitionedWaitingItems;
  rawEnergyPct: number;
  liveFairMeter: DailyFairMeterMetrics;
  dailyFairMeterSeries: DailyFairMeterPoint[];
  nowMs: number;
  completedCount: number;
  isDark?: boolean;
  onOpenCompleted: (window: CompletedWindow) => void;
  onOpenTile: (tile: WellnessTileKey) => void;
  onOpenWaitingTab: (tab: WaitingType) => void;
  onLogRest: () => void;
  onPlugDrain: (task: TaskItem) => void;
}

const CHART_HEIGHT = 152;
const CHART_TOP = 24;
const CHART_BOTTOM = 114;
const CHART_PLOT_H = CHART_BOTTOM - CHART_TOP;
const CHART_Y_AXIS_W = 28;
const CHART_RIGHT_PAD = 8;
const SCROLL_THRESHOLD_DAYS = 10;
const SCROLL_SLOT_W = 44;

export const WellnessView: React.FC<WellnessViewProps> = ({
  snapshot,
  completedHistory: _completedHistory,
  waiting,
  rawEnergyPct,
  liveFairMeter,
  dailyFairMeterSeries,
  nowMs,
  completedCount,
  isDark = false,
  onOpenCompleted,
  onOpenTile,
  onOpenWaitingTab,
  onLogRest,
  onPlugDrain,
}) => {
  const { lang, t } = useI18n();
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const chartScrollRef = useRef<HTMLDivElement | null>(null);

  const projectCap = Number(getConfigValue(snapshot.configRadar, 'project_cap', '3')) || 3;
  const holidayCsv = getConfigValue(snapshot.configRadar, 'holiday_dates', '12-24,12-25,12-26,01-01');
  const holidayActive = isRomeHolidayToday(holidayCsv, nowMs) || snapshot.radar.holidays.length > 0;

  const activeProjects = snapshot.projects.filter((p) => p.status === 'ACTIVE');
  const simplifiedProjects = snapshot.projects.filter((p) => p.status === 'SIMPLIFIED');
  const parkedProjects = snapshot.projects.filter((p) => p.status === 'PARKED');
  const autopilotProjects = snapshot.projects.filter((p) => isAutopilotProjectStatus(p.status));

  const activeTasks = snapshot.tasks.filter((tk) => tk.status === 'ACTIVE');
  const highLeakTasks = activeTasks.filter((tk) => isHighLeakTask(tk));
  const totalWeeklyBurn = highLeakTasks.reduce((sum, tk) => sum + tk.burn_rate_eur_wk, 0);

  const repliedFollowUps = waiting.followUps.replied;
  const dueFollowUps = waiting.followUps.dueNow;
  const actionableFollowUpCount = repliedFollowUps.length + dueFollowUps.length;
  const waitingDateReady = waiting.waitingByDate.readyNow;
  const waitingDateUpcoming = waiting.waitingByDate.upcoming;
  const allWaitingByDate = waiting.waitingByDate.all;
  const nextUpcomingEntry = waitingDateUpcoming[0];

  const topDrains = useMemo(
    () => sortHighLeakTasks(highLeakTasks, holidayActive || rawEnergyPct <= 35).slice(0, 3),
    [highLeakTasks, holidayActive, rawEnergyPct],
  );

  const todayNonCompletionLogs = useMemo(
    () =>
      filterWellnessLogByWindow(snapshot.wellnessLog, 'today', nowMs).filter(
        (entry) => !isWellnessCompletionEntry(entry),
      ),
    [snapshot.wellnessLog, nowMs],
  );

  const fulfillmentPts = useMemo(() => {
    return todayNonCompletionLogs
      .filter((w) => isWellnessFulfillmentEntry(w))
      .reduce((sum, w) => sum + w.impact_points, 0);
  }, [todayNonCompletionLogs]);

  const series = useMemo<DailyFairMeterPoint[]>(() => {
    if (dailyFairMeterSeries.length > 0) return dailyFairMeterSeries;
    return [
      {
        dateKey: liveFairMeter.dateKey,
        points: liveFairMeter.points,
        source: 'live',
        isToday: true,
        eventCount: liveFairMeter.eventCount,
      },
    ];
  }, [dailyFairMeterSeries, liveFairMeter]);

  const chartScale = useMemo(() => computeDailyFairMeterScale(series), [series]);

  const isScrollableChart = series.length > SCROLL_THRESHOLD_DAYS;
  const chartPlotW = isScrollableChart
    ? series.length * SCROLL_SLOT_W
    : 304 - CHART_Y_AXIS_W - CHART_RIGHT_PAD;
  const svgWidth = CHART_Y_AXIS_W + chartPlotW + CHART_RIGHT_PAD;
  const slotW = chartPlotW / Math.max(series.length, 1);
  const barW = Math.max(14, Math.min(34, slotW * 0.58));

  const hasRestDays = series.some((pt) => pt.source === 'rest');
  const onlyTodayEmpty = series.length === 1 && series[0].isToday && series[0].eventCount === 0;

  useEffect(() => {
    if (!isScrollableChart) return;
    const el = chartScrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [isScrollableChart, series.length]);

  useEffect(() => {
    if (selectedDayKey && !series.some((pt) => pt.dateKey === selectedDayKey)) {
      setSelectedDayKey(null);
    }
  }, [series, selectedDayKey]);

  const selectedPoint = selectedDayKey
    ? series.find((pt) => pt.dateKey === selectedDayKey) ?? null
    : null;

  const scoredLinePoints = useMemo(() => {
    return series
      .map((pt, idx) => {
        if (pt.points === null) return null;
        const cx = CHART_Y_AXIS_W + idx * slotW + slotW / 2;
        const y = CHART_BOTTOM - (pt.points / chartScale.maxPoints) * CHART_PLOT_H;
        return `${cx},${y}`;
      })
      .filter((p): p is string => p !== null);
  }, [series, slotW, chartScale.maxPoints]);

  const formatSourceLabel = (source: DailyFairMeterPoint['source']): string => {
    if (source === 'live') return t('wellness.dailyMeterSourceLive');
    if (source === 'snapshot') return t('wellness.dailyMeterSourceSaved');
    if (source === 'reconstructed') return t('wellness.dailyMeterSourceReconstructed');
    return t('wellness.dailyMeterSourceRest');
  };

  const coachMessage = holidayActive
    ? t('wellness.coachHoliday')
    : rawEnergyPct <= 35
      ? t('wellness.coachLow')
      : rawEnergyPct <= 70
        ? t('wellness.coachMid')
        : t('wellness.coachHigh');

  const todayLabel = t('completed.windowToday');

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-ink dark:text-slate-100 tracking-tight">
            {t('wellness.title')}
          </h1>
          <p className="text-xs text-ink-muted dark:text-slate-400">{t('wellness.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenCompleted('today')}
          aria-label={t('completed.openDrawerAria', { count: completedCount })}
          className="shrink-0 min-h-[44px] px-3 rounded-2xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 hover:border-sage-border dark:hover:border-emerald-700 hover:bg-sage-bg/50 dark:hover:bg-emerald-950/40 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
        >
          <History className="w-4 h-4 text-sage-text dark:text-emerald-400 shrink-0" />
          <span>{t('completed.triggerLabel')}</span>
          <span className="px-1.5 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/60 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums">
            {completedCount}
          </span>
        </button>
      </div>

      {/* Coach Note Banner */}
      <section className="rounded-3xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 p-4 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-tealsoft-text dark:text-teal-300">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{t('wellness.coachLabel')}</span>
        </div>
        <p className="text-sm font-medium text-tealsoft-text dark:text-teal-100 leading-relaxed">
          {coachMessage}
        </p>
      </section>

      {/* Fair Meter + Zero-Penalty Rest */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-ink-muted dark:text-slate-400 uppercase tracking-wide">
              {t('wellness.fairMeterTitle')}
            </div>
            <div className="text-2xl font-extrabold text-ink dark:text-slate-100 tabular-nums">
              {t('wellness.fairMeterPoints', { pts: liveFairMeter.points })}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onLogRest}
              className="min-h-[44px] px-3 rounded-xl bg-sage-bg dark:bg-emerald-950/55 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-xs font-bold flex items-center gap-1"
            >
              <Coffee className="w-3.5 h-3.5" />
              {t('wellness.restBtn')}
            </button>
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 overflow-hidden">
          <div
            className="h-full rounded-full bg-accent dark:bg-teal-500 transition-all duration-300"
            style={{
              width: `${Math.max(0, Math.min(100, (liveFairMeter.points / chartScale.maxPoints) * 100))}%`,
            }}
          />
        </div>

        <p className="text-[11px] text-ink-soft dark:text-slate-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-sage-text dark:text-emerald-400 shrink-0" />
          <span>{t('wellness.fairMeterZeroPenalty')}</span>
        </p>
      </section>

      {/* 2x2 Pastel / Muted Jewel Status Matrix */}
      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onOpenTile('prioritizing')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixPrioritizing') })}
          className="text-left rounded-3xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-teal-500"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-sage-text dark:text-emerald-300">
            <span className="truncate">{t('wellness.matrixPrioritizing')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-sage-text dark:text-emerald-200 tabular-nums">
            {activeProjects.length}/{projectCap}
          </div>
          <div className="text-[11px] text-sage-text/85 dark:text-emerald-300/80 leading-snug">
            {t('wellness.matrixPrioritizingSub', { active: activeProjects.length, cap: projectCap })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTile('simplified')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixSimplified') })}
          className="text-left rounded-3xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-teal-500"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-tealsoft-text dark:text-teal-300">
            <span className="truncate">{t('wellness.matrixSimplified')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-tealsoft-text dark:text-teal-200 tabular-nums">
            {simplifiedProjects.length + parkedProjects.length + autopilotProjects.length}
          </div>
          <div className="text-[11px] text-tealsoft-text/85 dark:text-teal-300/80 leading-snug">
            {autopilotProjects.length > 0
              ? t('wellness.matrixSimplifiedSubWithAutopilot', {
                  count: simplifiedProjects.length,
                  parked: parkedProjects.length,
                  autopilot: autopilotProjects.length,
                })
              : t('wellness.matrixSimplifiedSub', {
                  count: simplifiedProjects.length,
                  parked: parkedProjects.length,
                })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTile('leaks')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixLeaks') })}
          className="text-left rounded-3xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-teal-500"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-amberwarm-text dark:text-amber-300">
            <span className="truncate">{t('wellness.matrixLeaks')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-amberwarm-text dark:text-amber-200 tabular-nums">
            {highLeakTasks.length}
          </div>
          <div className="text-[11px] text-amberwarm-text/85 dark:text-amber-300/80 leading-snug">
            {t('wellness.matrixLeaksSub', { count: highLeakTasks.length, burn: totalWeeklyBurn })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTile('fulfillment')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixFulfillment') })}
          className="text-left rounded-3xl bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:focus-visible:ring-teal-500"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-indigosoft-text dark:text-indigo-300">
            <span className="truncate">{t('wellness.matrixFulfillment')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-indigosoft-text dark:text-indigo-200 tabular-nums">
            {fulfillmentPts}
          </div>
          <div className="text-[11px] text-indigosoft-text/85 dark:text-indigo-300/80 leading-snug">
            {t('wellness.matrixFulfillmentSub', { pts: fulfillmentPts })}
          </div>
        </button>
      </section>

      {/* Follow-Up (72h) & Waiting by Date Status Strip */}
      {(actionableFollowUpCount > 0 || allWaitingByDate.length > 0) && (
        <section className="space-y-2">
          {actionableFollowUpCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenWaitingTab('FOLLOW_UP')}
              className={`w-full min-h-[48px] rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                dueFollowUps.length > 0
                  ? 'bg-amberwarm-bg/55 border-amberwarm-border hover:bg-amberwarm-bg/80 dark:bg-amber-950/40 dark:border-amber-800/60 dark:hover:bg-amber-950/60'
                  : 'bg-sage-bg/55 border-sage-border hover:bg-sage-bg/80 dark:bg-emerald-950/40 dark:border-emerald-800/60 dark:hover:bg-emerald-950/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Hourglass
                  className={`w-4 h-4 shrink-0 ${
                    dueFollowUps.length > 0
                      ? 'text-amberwarm-text dark:text-amber-300'
                      : 'text-sage-text dark:text-emerald-300'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-ink dark:text-slate-100 truncate">
                      {t('wellness.followUpStripTitle')}
                    </span>
                    {repliedFollowUps.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/60 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums whitespace-nowrap">
                        {t('waiting.repliedShortBadge', { count: repliedFollowUps.length })}
                      </span>
                    )}
                    {dueFollowUps.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold tabular-nums whitespace-nowrap">
                        {t('waiting.dueBadge', { count: dueFollowUps.length })}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug truncate">
                    {t('wellness.followUpStripSub', { count: actionableFollowUpCount })}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-soft dark:text-slate-500 shrink-0" aria-hidden="true" />
            </button>
          )}

          {allWaitingByDate.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenWaitingTab('WAITING_DATE')}
              className={`w-full min-h-[44px] rounded-2xl border px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                waitingDateReady.length > 0
                  ? 'bg-amberwarm-bg/40 border-amberwarm-border/80 hover:bg-amberwarm-bg/60 dark:bg-amber-950/35 dark:border-amber-800/60 dark:hover:bg-amber-950/55'
                  : 'bg-tealsoft-bg/50 border-tealsoft-border hover:bg-tealsoft-bg/80 dark:bg-teal-950/40 dark:border-teal-800/60 dark:hover:bg-teal-950/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <CalendarClock
                  className={`w-4 h-4 shrink-0 ${
                    waitingDateReady.length > 0
                      ? 'text-amberwarm-text dark:text-amber-300'
                      : 'text-tealsoft-text dark:text-teal-300'
                  }`}
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-xs font-bold text-ink dark:text-slate-100 truncate">
                    {t('wellness.waitingDatePillTitle', { count: allWaitingByDate.length })}
                  </span>
                  {waitingDateReady.length > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-extrabold tabular-nums whitespace-nowrap">
                      {t('waiting.readyShortBadge', { count: waitingDateReady.length })}
                    </span>
                  ) : (
                    nextUpcomingEntry?.dateTiming?.waitUntilDate && (
                      <span className="px-1.5 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums whitespace-nowrap">
                        {nextUpcomingEntry.dateTiming.daysUntilDate !== null
                          ? t('wellness.waitingDateNextChip', {
                              date: formatWaitingShortDate(
                                nextUpcomingEntry.dateTiming.waitUntilDate,
                                lang,
                                nowMs,
                              ),
                              days: nextUpcomingEntry.dateTiming.daysUntilDate,
                            })
                          : formatWaitingShortDate(
                              nextUpcomingEntry.dateTiming.waitUntilDate,
                              lang,
                              nowMs,
                            )}
                      </span>
                    )
                  )}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-soft dark:text-slate-500 shrink-0" aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      {/* Active Energy Drain Card */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-amberwarm-border dark:border-amber-800/60 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amberwarm-text dark:text-amber-300">
            <Flame className="w-4 h-4 shrink-0" />
            <span>{t('wellness.drainTitle')}</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-[10px] font-bold text-amberwarm-text dark:text-amber-300">
            {t('wellness.drainBadge')}
          </span>
        </div>

        {topDrains.length > 0 ? (
          <div className="space-y-2">
            {topDrains.map((drain) => (
              <div
                key={drain.id}
                className="rounded-2xl bg-canvas dark:bg-slate-800/65 border border-hairline dark:border-slate-700 p-3 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-extrabold text-ink dark:text-slate-100 leading-snug">
                    {getTaskTitle(drain, lang)}
                  </div>
                  <div className="text-[11px] font-semibold text-ink-muted dark:text-slate-400 tabular-nums">
                    @{drain.energy} ·{' '}
                    {t('wellness.drainMeta', {
                      burn: drain.burn_rate_eur_wk,
                      days: drain.days_open,
                      mins: drain.time_mins,
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPlugDrain(drain)}
                  className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {t('wellness.plugMins', { mins: drain.time_mins })}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-ink-muted dark:text-slate-400">{t('wellness.drainEmpty')}</p>
        )}
      </section>

      {/* Daily Fair Meter History Chart (points-only, Europe/Rome 00:00 solar day) */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-ink dark:text-slate-100">
              {t('wellness.dailyMeterTitle')}
            </h2>
            <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug">
              {t('wellness.dailyMeterSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-extrabold tabular-nums">
              {t('wellness.dailyMeterTodayBadge', { pts: liveFairMeter.points })}
            </span>
            <TrendingUp className="w-4 h-4 text-accent dark:text-teal-400 shrink-0" aria-hidden="true" />
          </div>
        </div>

        <div
          ref={chartScrollRef}
          className={isScrollableChart ? 'w-full overflow-x-auto no-scrollbar pb-1' : 'w-full overflow-hidden'}
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${CHART_HEIGHT}`}
            className={isScrollableChart ? 'h-[152px] block' : 'w-full h-[152px] block'}
            style={isScrollableChart ? { width: `${svgWidth}px`, minWidth: `${svgWidth}px` } : undefined}
            role="img"
            aria-label={t('wellness.dailyMeterTitle')}
          >
            {/* Dynamic peak-scaled points reference gridlines */}
            {chartScale.ticks.map((tick) => {
              const y = CHART_BOTTOM - (tick / chartScale.maxPoints) * CHART_PLOT_H;
              return (
                <g key={tick}>
                  <line
                    x1={CHART_Y_AXIS_W}
                    y1={y}
                    x2={svgWidth - CHART_RIGHT_PAD}
                    y2={y}
                    stroke={isDark ? '#1E293B' : '#E8E5DF'}
                    strokeWidth="1"
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={CHART_Y_AXIS_W - 4}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-ink-soft dark:fill-slate-400 text-[8.5px] font-semibold tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Connecting dashed trajectory across scored days */}
            {scoredLinePoints.length >= 2 && (
              <polyline
                fill="none"
                stroke={isDark ? '#2DD4BF' : '#1D6B62'}
                strokeWidth="2"
                strokeDasharray="4 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={isDark ? '0.65' : '0.7'}
                points={scoredLinePoints.join(' ')}
              />
            )}

            {/* Chronological daily bars / rest-day dots */}
            {series.map((pt, idx) => {
              const cx = CHART_Y_AXIS_W + idx * slotW + slotW / 2;
              const x = cx - barW / 2;
              const isSelected = selectedDayKey === pt.dateKey;
              const dateLabel = formatDailyMeterDateLabel(pt.dateKey, lang, pt.isToday, todayLabel);
              const pointsLabel =
                pt.points !== null ? t('wellness.fairMeterPoints', { pts: pt.points }) : '—';
              const barH = computeDailyFairMeterBarHeight(pt.points, chartScale.maxPoints, CHART_PLOT_H);
              const barY = CHART_BOTTOM - barH;
              const fill = pt.isToday
                ? isDark ? '#14B8A6' : '#1D6B62'
                : pt.source === 'snapshot'
                  ? isDark ? '#2D6A6A' : '#8EC8C5'
                  : isDark ? '#1E4E50' : '#BCE0E0';
              const compactLabel = series.length >= 8 && !isScrollableChart;

              return (
                <g
                  key={pt.dateKey}
                  className="cursor-pointer"
                  onClick={() =>
                    setSelectedDayKey((prev) => (prev === pt.dateKey ? null : pt.dateKey))
                  }
                >
                  {/* Transparent hit target */}
                  <rect
                    x={CHART_Y_AXIS_W + idx * slotW}
                    y={CHART_TOP - 16}
                    width={slotW}
                    height={CHART_HEIGHT - (CHART_TOP - 16)}
                    fill="transparent"
                  />

                  {isSelected && (
                    <rect
                      x={cx - slotW * 0.44}
                      y={CHART_TOP - 14}
                      width={slotW * 0.88}
                      height={CHART_HEIGHT - (CHART_TOP - 18)}
                      rx={8}
                      fill={isDark ? '#134E4A' : '#E6F4F4'}
                      opacity={isDark ? 0.45 : 0.75}
                    />
                  )}

                  {pt.source === 'rest' || pt.points === null ? (
                    <>
                      <circle
                        cx={cx}
                        cy={CHART_BOTTOM - 5}
                        r={4.5}
                        fill={isDark ? '#0F172A' : '#FFFFFF'}
                        stroke={isDark ? '#475569' : '#C5CEC8'}
                        strokeWidth="1.5"
                      />
                      <text
                        x={cx}
                        y={CHART_BOTTOM - 14}
                        textAnchor="middle"
                        className="fill-ink-soft dark:fill-slate-400 text-[8.5px] font-semibold"
                      >
                        —
                      </text>
                    </>
                  ) : (
                    <>
                      <rect
                        x={x}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx={Math.min(7, barW / 2)}
                        fill={fill}
                      />
                      <text
                        x={cx}
                        y={Math.max(12, barY - 5)}
                        textAnchor="middle"
                        className={
                          pt.isToday
                            ? `${compactLabel ? 'text-[7.5px]' : 'text-[8.5px]'} fill-accent dark:fill-teal-300 font-extrabold tabular-nums`
                            : `${compactLabel ? 'text-[7px]' : 'text-[8px]'} fill-ink dark:fill-slate-200 font-bold tabular-nums`
                        }
                      >
                        {pointsLabel}
                      </text>
                    </>
                  )}

                  <text
                    x={cx}
                    y={131}
                    textAnchor="middle"
                    className={
                      pt.isToday
                        ? `${compactLabel ? 'text-[7.5px]' : 'text-[9px]'} fill-accent dark:fill-teal-300 font-extrabold`
                        : `${compactLabel ? 'text-[7.5px]' : 'text-[8.5px]'} fill-ink-muted dark:fill-slate-400 font-semibold`
                    }
                  >
                    {dateLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {selectedPoint ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 text-[11px]">
            <div className="font-bold text-ink dark:text-slate-100 tabular-nums">
              {formatDailyMeterDateLabel(selectedPoint.dateKey, lang, selectedPoint.isToday, todayLabel)}
              {' · '}
              {selectedPoint.points !== null
                ? t('wellness.fairMeterPoints', { pts: selectedPoint.points })
                : t('wellness.dailyMeterSourceRest')}
            </div>
            <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
              {formatSourceLabel(selectedPoint.source)}
            </span>
          </div>
        ) : (
          (onlyTodayEmpty || hasRestDays) && (
            <p className="text-[11px] text-ink-soft dark:text-slate-400 leading-snug">
              {onlyTodayEmpty ? t('wellness.dailyMeterEmpty') : t('wellness.dailyMeterRestLegend')}
            </p>
          )
        )}
      </section>
    </div>
  );
};
