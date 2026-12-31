import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Coffee,
  Flame,
  History,
  Hourglass,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  CompletedWindow,
  DailyFairMeterMetrics,
  DailyFairMeterPoint,
  FairMeterWeights,
  GroupedCompletedHistory,
  KineticSnapshot,
  PartitionedWaitingItems,
  TaskItem,
  WaitingType,
  WellnessTileKey,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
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
  weights: FairMeterWeights;
  liveFairMeter: DailyFairMeterMetrics;
  dailyFairMeterSeries: DailyFairMeterPoint[];
  nowMs: number;
  completedCount: number;
  onOpenCompleted: (window: CompletedWindow) => void;
  onOpenTile: (tile: WellnessTileKey) => void;
  onOpenWaitingTab: (tab: WaitingType) => void;
  onUpdateWeights: (w: FairMeterWeights) => void;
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
const SCROLL_SLOT_W = 40;

export const WellnessView: React.FC<WellnessViewProps> = ({
  snapshot,
  completedHistory: _completedHistory,
  waiting,
  rawEnergyPct,
  weights,
  liveFairMeter,
  dailyFairMeterSeries,
  nowMs,
  completedCount,
  onOpenCompleted,
  onOpenTile,
  onOpenWaitingTab,
  onUpdateWeights,
  onLogRest,
  onPlugDrain,
}) => {
  const { lang, t } = useI18n();
  const [editingWeights, setEditingWeights] = useState(false);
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
        score: liveFairMeter.score,
        weightedPoints: liveFairMeter.weightedPoints,
        source: 'live',
        isToday: true,
        eventCount: liveFairMeter.eventCount,
      },
    ];
  }, [dailyFairMeterSeries, liveFairMeter]);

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
        if (pt.score === null) return null;
        const cx = CHART_Y_AXIS_W + idx * slotW + slotW / 2;
        const y = CHART_BOTTOM - (pt.score / 100) * CHART_PLOT_H;
        return `${cx},${y}`;
      })
      .filter((p): p is string => p !== null);
  }, [series, slotW]);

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

  const weightRows: { key: keyof FairMeterWeights; labelKey: string; color: string }[] = [
    { key: 'energyRefunded', labelKey: 'tags.energyRefunded', color: 'accent-emerald-600' },
    { key: 'strategicLeverage', labelKey: 'tags.strategicLeverage', color: 'accent-indigo-600' },
    { key: 'peaceProtected', labelKey: 'tags.peaceProtected', color: 'accent-teal-600' },
    { key: 'fulfillmentLived', labelKey: 'tags.fulfillmentLived', color: 'accent-amber-600' },
  ];

  const todayLabel = t('completed.windowToday');

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('wellness.title')}</h1>
          <p className="text-xs text-ink-muted">{t('wellness.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenCompleted('today')}
          aria-label={t('completed.openDrawerAria', { count: completedCount })}
          className="shrink-0 min-h-[44px] px-3 rounded-2xl bg-surface border border-hairline hover:border-sage-border hover:bg-sage-bg/50 text-ink text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
        >
          <History className="w-4 h-4 text-sage-text shrink-0" />
          <span>{t('completed.triggerLabel')}</span>
          <span className="px-1.5 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums">
            {completedCount}
          </span>
        </button>
      </div>

      {/* Coach Note Banner */}
      <section className="rounded-3xl bg-tealsoft-bg border border-tealsoft-border p-4 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-tealsoft-text">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{t('wellness.coachLabel')}</span>
        </div>
        <p className="text-sm font-medium text-tealsoft-text leading-relaxed">{coachMessage}</p>
      </section>

      {/* Fair Meter + Zero-Penalty Rest */}
      <section className="rounded-3xl bg-surface border border-hairline p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
              {t('wellness.fairMeterTitle')}
            </div>
            <div className="flex items-baseline gap-2">
              <div className="text-2xl font-extrabold text-ink tabular-nums">
                {t('wellness.fairMeterPercent', { pct: liveFairMeter.score })}
              </div>
              <span className="text-xs font-bold text-ink-muted tabular-nums">
                {t('wellness.fairMeterPoints', { pts: liveFairMeter.weightedPoints })}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setEditingWeights((v) => !v)}
              className="min-h-[44px] px-3 rounded-xl bg-canvas border border-hairline text-xs font-bold text-ink-muted flex items-center gap-1"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t('wellness.fairMeterEdit')}
            </button>
            <button
              type="button"
              onClick={onLogRest}
              className="min-h-[44px] px-3 rounded-xl bg-sage-bg border border-sage-border text-sage-text text-xs font-bold flex items-center gap-1"
            >
              <Coffee className="w-3.5 h-3.5" />
              {t('wellness.restBtn')}
            </button>
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-canvas border border-hairline overflow-hidden">
          <div
            className="h-full rounded-full bg-accent transition-all duration-300"
            style={{ width: `${Math.max(0, Math.min(100, liveFairMeter.score))}%` }}
          />
        </div>

        <p className="text-[11px] text-ink-soft flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-sage-text shrink-0" />
          <span>{t('wellness.fairMeterZeroPenalty')}</span>
        </p>

        {editingWeights && (
          <div className="pt-2 border-t border-hairline space-y-2.5">
            {weightRows.map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">{t(row.labelKey)}</span>
                  <span className="font-bold text-ink-muted tabular-nums">{weights[row.key]}x</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={weights[row.key]}
                  onChange={(e) =>
                    onUpdateWeights({ ...weights, [row.key]: Number(e.target.value) })
                  }
                  className={`w-full h-2 rounded-lg cursor-pointer ${row.color}`}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2x2 Pastel Status Matrix */}
      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onOpenTile('prioritizing')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixPrioritizing') })}
          className="text-left rounded-3xl bg-sage-bg border border-sage-border p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-sage-text">
            <span className="truncate">{t('wellness.matrixPrioritizing')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-sage-text tabular-nums">
            {activeProjects.length}/{projectCap}
          </div>
          <div className="text-[11px] text-sage-text/85 leading-snug">
            {t('wellness.matrixPrioritizingSub', { active: activeProjects.length, cap: projectCap })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTile('simplified')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixSimplified') })}
          className="text-left rounded-3xl bg-tealsoft-bg border border-tealsoft-border p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-tealsoft-text">
            <span className="truncate">{t('wellness.matrixSimplified')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-tealsoft-text tabular-nums">
            {simplifiedProjects.length + parkedProjects.length + autopilotProjects.length}
          </div>
          <div className="text-[11px] text-tealsoft-text/85 leading-snug">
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
          className="text-left rounded-3xl bg-amberwarm-bg border border-amberwarm-border p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-amberwarm-text">
            <span className="truncate">{t('wellness.matrixLeaks')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-amberwarm-text tabular-nums">
            {highLeakTasks.length}
          </div>
          <div className="text-[11px] text-amberwarm-text/85 leading-snug">
            {t('wellness.matrixLeaksSub', { count: highLeakTasks.length, burn: totalWeeklyBurn })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenTile('fulfillment')}
          aria-label={t('wellness.openTileAria', { title: t('wellness.matrixFulfillment') })}
          className="text-left rounded-3xl bg-indigosoft-bg border border-indigosoft-border p-3.5 space-y-1 transition-all hover:shadow-sm active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wide text-indigosoft-text">
            <span className="truncate">{t('wellness.matrixFulfillment')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </div>
          <div className="text-2xl font-extrabold text-indigosoft-text tabular-nums">
            {fulfillmentPts}
          </div>
          <div className="text-[11px] text-indigosoft-text/85 leading-snug">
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
                  ? 'bg-amberwarm-bg/55 border-amberwarm-border hover:bg-amberwarm-bg/80'
                  : 'bg-sage-bg/55 border-sage-border hover:bg-sage-bg/80'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Hourglass
                  className={`w-4 h-4 shrink-0 ${
                    dueFollowUps.length > 0 ? 'text-amberwarm-text' : 'text-sage-text'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-ink truncate">
                      {t('wellness.followUpStripTitle')}
                    </span>
                    {repliedFollowUps.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums whitespace-nowrap">
                        {t('waiting.repliedShortBadge', { count: repliedFollowUps.length })}
                      </span>
                    )}
                    {dueFollowUps.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-bold tabular-nums whitespace-nowrap">
                        {t('waiting.dueBadge', { count: dueFollowUps.length })}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted leading-snug truncate">
                    {t('wellness.followUpStripSub', { count: actionableFollowUpCount })}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-soft shrink-0" aria-hidden="true" />
            </button>
          )}

          {allWaitingByDate.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenWaitingTab('WAITING_DATE')}
              className={`w-full min-h-[44px] rounded-2xl border px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                waitingDateReady.length > 0
                  ? 'bg-amberwarm-bg/40 border-amberwarm-border/80 hover:bg-amberwarm-bg/60'
                  : 'bg-tealsoft-bg/50 border-tealsoft-border hover:bg-tealsoft-bg/80'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <CalendarClock
                  className={`w-4 h-4 shrink-0 ${
                    waitingDateReady.length > 0 ? 'text-amberwarm-text' : 'text-tealsoft-text'
                  }`}
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-xs font-bold text-ink truncate">
                    {t('wellness.waitingDatePillTitle', { count: allWaitingByDate.length })}
                  </span>
                  {waitingDateReady.length > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold tabular-nums whitespace-nowrap">
                      {t('waiting.readyShortBadge', { count: waitingDateReady.length })}
                    </span>
                  ) : (
                    nextUpcomingEntry?.dateTiming?.waitUntilDate && (
                      <span className="px-1.5 py-0.5 rounded-full bg-surface border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums whitespace-nowrap">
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
              <ChevronRight className="w-4 h-4 text-ink-soft shrink-0" aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      {/* Active Energy Drain Card */}
      <section className="rounded-3xl bg-surface border border-amberwarm-border shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amberwarm-text">
            <Flame className="w-4 h-4 shrink-0" />
            <span>{t('wellness.drainTitle')}</span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-[10px] font-bold text-amberwarm-text">
            {t('wellness.drainBadge')}
          </span>
        </div>

        {topDrains.length > 0 ? (
          <div className="space-y-2">
            {topDrains.map((drain) => (
              <div
                key={drain.id}
                className="rounded-2xl bg-canvas border border-hairline p-3 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-extrabold text-ink leading-snug">
                    {getTaskTitle(drain, lang)}
                  </div>
                  <div className="text-[11px] font-semibold text-ink-muted tabular-nums">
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
                  className="shrink-0 min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {t('wellness.plugMins', { mins: drain.time_mins })}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-ink-muted">{t('wellness.drainEmpty')}</p>
        )}
      </section>

      {/* Daily Fair Meter History Chart (0-100%, Europe/Rome 00:00 solar day) */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-ink">{t('wellness.dailyMeterTitle')}</h2>
            <p className="text-[11px] text-ink-muted leading-snug">
              {t('wellness.dailyMeterSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-extrabold tabular-nums">
              {t('wellness.dailyMeterTodayBadge', { pct: liveFairMeter.score })}
            </span>
            <TrendingUp className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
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
            {/* 0-100% dashed reference gridlines */}
            {[100, 50, 0].map((tick) => {
              const y = CHART_BOTTOM - (tick / 100) * CHART_PLOT_H;
              return (
                <g key={tick}>
                  <line
                    x1={CHART_Y_AXIS_W}
                    y1={y}
                    x2={svgWidth - CHART_RIGHT_PAD}
                    y2={y}
                    stroke="#E8E5DF"
                    strokeWidth="1"
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={CHART_Y_AXIS_W - 4}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-ink-soft text-[8.5px] font-semibold tabular-nums"
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Connecting dashed trajectory across scored days */}
            {scoredLinePoints.length >= 2 && (
              <polyline
                fill="none"
                stroke="#1D6B62"
                strokeWidth="2"
                strokeDasharray="4 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
                points={scoredLinePoints.join(' ')}
              />
            )}

            {/* Chronological daily bars / rest-day dots */}
            {series.map((pt, idx) => {
              const cx = CHART_Y_AXIS_W + idx * slotW + slotW / 2;
              const x = cx - barW / 2;
              const isSelected = selectedDayKey === pt.dateKey;
              const dateLabel = formatDailyMeterDateLabel(pt.dateKey, lang, pt.isToday, todayLabel);
              const scoreLabel = pt.score !== null ? `${pt.score}%` : '—';
              const barH =
                pt.score !== null && pt.score > 0
                  ? Math.max(8, (pt.score / 100) * CHART_PLOT_H)
                  : 4;
              const barY = CHART_BOTTOM - barH;
              const fill = pt.isToday
                ? '#1D6B62'
                : pt.source === 'snapshot'
                  ? '#8EC8C5'
                  : '#BCE0E0';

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
                      fill="#E6F4F4"
                      opacity={0.75}
                    />
                  )}

                  {pt.source === 'rest' || pt.score === null ? (
                    <>
                      <circle
                        cx={cx}
                        cy={CHART_BOTTOM - 5}
                        r={4.5}
                        fill="#FFFFFF"
                        stroke="#C5CEC8"
                        strokeWidth="1.5"
                      />
                      <text
                        x={cx}
                        y={CHART_BOTTOM - 14}
                        textAnchor="middle"
                        className="fill-ink-soft text-[8.5px] font-semibold"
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
                            ? 'fill-accent text-[9.5px] font-extrabold tabular-nums'
                            : 'fill-ink text-[8.5px] font-bold tabular-nums'
                        }
                      >
                        {scoreLabel}
                      </text>
                    </>
                  )}

                  <text
                    x={cx}
                    y={131}
                    textAnchor="middle"
                    className={
                      pt.isToday
                        ? `${series.length >= 8 && !isScrollableChart ? 'text-[7.5px]' : 'text-[9px]'} fill-accent font-extrabold`
                        : `${series.length >= 8 && !isScrollableChart ? 'text-[7.5px]' : 'text-[8.5px]'} fill-ink-muted font-semibold`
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
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-canvas border border-hairline text-[11px]">
            <div className="font-bold text-ink tabular-nums">
              {formatDailyMeterDateLabel(selectedPoint.dateKey, lang, selectedPoint.isToday, todayLabel)}
              {' · '}
              {selectedPoint.score !== null ? `${selectedPoint.score}%` : t('wellness.dailyMeterSourceRest')}
            </div>
            <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-[10px] font-semibold text-ink-muted">
              {formatSourceLabel(selectedPoint.source)}
            </span>
          </div>
        ) : (
          (onlyTodayEmpty || hasRestDays) && (
            <p className="text-[11px] text-ink-soft leading-snug">
              {onlyTodayEmpty ? t('wellness.dailyMeterEmpty') : t('wellness.dailyMeterRestLegend')}
            </p>
          )
        )}
      </section>
    </div>
  );
};
