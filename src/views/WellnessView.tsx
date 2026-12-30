import React, { useMemo, useState } from 'react';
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
  dedupeWellnessLog,
  filterWellnessLogByWindow,
  formatWaitingShortDate,
  getConfigValue,
  getTaskTitle,
  isAutopilotProjectStatus,
  isHighLeakTask,
  isWellnessCompletionEntry,
  isWellnessFulfillmentEntry,
  sortHighLeakTasks,
} from '../lib/sheetsApi';

type Horizon = CompletedWindow;

interface WellnessViewProps {
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  waiting: PartitionedWaitingItems;
  rawEnergyPct: number;
  weights: FairMeterWeights;
  horizon: CompletedWindow;
  nowMs: number;
  completedCount: number;
  onChangeHorizon: (window: CompletedWindow) => void;
  onOpenCompleted: (window: CompletedWindow) => void;
  onOpenTile: (tile: WellnessTileKey) => void;
  onOpenWaitingTab: (tab: WaitingType) => void;
  onUpdateWeights: (w: FairMeterWeights) => void;
  onLogRest: () => void;
  onPlugDrain: (task: TaskItem) => void;
}

function getIsoWeekLabel(d: Date): string {
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function isHolidayToday(holidayDatesCsv: string): boolean {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const md = `${mm}-${dd}`;
  return holidayDatesCsv
    .split(',')
    .map((s) => s.trim())
    .includes(md);
}

export const WellnessView: React.FC<WellnessViewProps> = ({
  snapshot,
  completedHistory,
  waiting,
  rawEnergyPct,
  weights,
  horizon,
  nowMs,
  completedCount,
  onChangeHorizon,
  onOpenCompleted,
  onOpenTile,
  onOpenWaitingTab,
  onUpdateWeights,
  onLogRest,
  onPlugDrain,
}) => {
  const { lang, t } = useI18n();
  const [editingWeights, setEditingWeights] = useState(false);

  const projectCap = Number(getConfigValue(snapshot.configRadar, 'project_cap', '3')) || 3;
  const holidayCsv = getConfigValue(snapshot.configRadar, 'holiday_dates', '12-24,12-25,12-26,01-01');
  const holidayActive = isHolidayToday(holidayCsv) || snapshot.radar.holidays.length > 0;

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

  const windowCompletions =
    horizon === 'today'
      ? completedHistory.windowToday
      : horizon === '7d'
        ? completedHistory.window7d
        : completedHistory.window30d;

  const windowNonCompletionLogs = useMemo(
    () =>
      filterWellnessLogByWindow(snapshot.wellnessLog, horizon, nowMs).filter(
        (entry) => !isWellnessCompletionEntry(entry),
      ),
    [snapshot.wellnessLog, horizon, nowMs],
  );

  const weightedScore = useMemo(() => {
    const multiplierFor = (tag: string): number => {
      const s = tag.toLowerCase();
      if (s.includes('energy')) return weights.energyRefunded / 3;
      if (s.includes('leverage') || s.includes('strategic')) return weights.strategicLeverage / 3;
      if (s.includes('fulfill')) return weights.fulfillmentLived / 3;
      return weights.peaceProtected / 3;
    };
    const completionTotal = windowCompletions.reduce(
      (sum, item) => sum + (item.impactPoints ?? 3) * multiplierFor(item.qualTag ?? 'Peace Protected'),
      0,
    );
    const logTotal = windowNonCompletionLogs.reduce(
      (sum, entry) => sum + entry.impact_points * multiplierFor(entry.qual_tag),
      0,
    );
    return Math.round(completionTotal + logTotal);
  }, [windowCompletions, windowNonCompletionLogs, weights]);

  const fulfillmentPts = useMemo(() => {
    return windowNonCompletionLogs
      .filter((w) => isWellnessFulfillmentEntry(w))
      .reduce((sum, w) => sum + w.impact_points, 0);
  }, [windowNonCompletionLogs]);

  const dedupedLog = useMemo(() => dedupeWellnessLog(snapshot.wellnessLog), [snapshot.wellnessLog]);

  const { weeklySeries, normalizedLog } = useMemo(() => {
    const now = new Date();
    const currentNowMs = now.getTime();
    const currentIsoWeek = getIsoWeekLabel(now);
    const chronological = [...dedupedLog].reverse();

    let maxRelNum = 0;
    let latestRelWeek: string | null = null;
    let latestRelDateMs = -Infinity;

    for (const entry of chronological) {
      const label = (entry.week_label || '').trim().toUpperCase();
      const match = /^W(\d+)$/.exec(label);
      if (match) {
        const num = Number(match[1]);
        if (num >= maxRelNum) {
          maxRelNum = num;
          latestRelWeek = `W${num}`;
        }
        const ts = Date.parse(entry.date);
        if (!Number.isNaN(ts) && ts > latestRelDateMs) {
          latestRelDateMs = ts;
        }
      }
    }

    const normalized = chronological.map((entry) => {
      const rawLabel = (entry.week_label || '').trim().toUpperCase();
      let displayLabel = rawLabel;

      if (latestRelWeek) {
        if (/^W\d+$/.test(rawLabel)) {
          displayLabel = rawLabel;
        } else {
          const ts = Date.parse(entry.date);
          const isRecent = !Number.isNaN(ts) && (currentNowMs - ts <= 7 * 86400000 || ts >= latestRelDateMs);
          if (
            !rawLabel ||
            rawLabel === 'W-NOW' ||
            rawLabel === 'W-ACTUAL' ||
            rawLabel === currentIsoWeek ||
            (/^\d{4}-W\d{2}$/.test(rawLabel) && isRecent)
          ) {
            displayLabel = latestRelWeek;
          }
        }
      } else if (!rawLabel || rawLabel === 'W-NOW' || rawLabel === 'W-ACTUAL') {
        displayLabel = currentIsoWeek;
      }

      return { ...entry, displayLabel };
    });

    const buckets = new Map<string, number>();
    for (const entry of normalized) {
      buckets.set(entry.displayLabel, (buckets.get(entry.displayLabel) ?? 0) + entry.impact_points);
    }

    const entries = Array.from(buckets.entries()).slice(-5);
    return {
      weeklySeries: entries.length > 0 ? entries : [['W1', 0] as [string, number]],
      normalizedLog: normalized,
    };
  }, [dedupedLog]);

  const maxWeekly = Math.max(10, ...weeklySeries.map(([, v]) => Number(v)));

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

  return (
    <div className="space-y-4">
      {/* Header + Horizon Switcher */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('wellness.title')}</h1>
            <p className="text-xs text-ink-muted">{t('wellness.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenCompleted(horizon)}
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

        <div className="grid grid-cols-3 gap-1.5 bg-surface border border-hairline rounded-2xl p-1">
          {(['today', '7d', '30d'] as Horizon[]).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => onChangeHorizon(h)}
              aria-pressed={horizon === h}
              className={`min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
                horizon === h ? 'bg-accent text-white shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {h === 'today'
                ? t('wellness.horizonToday')
                : h === '7d'
                  ? t('wellness.horizon7d')
                  : t('wellness.horizon30d')}
            </button>
          ))}
        </div>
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
          <div>
            <div className="text-xs font-bold text-ink-muted uppercase tracking-wide">
              {t('wellness.fairMeterTitle')}
            </div>
            <div className="text-2xl font-extrabold text-ink tabular-nums">
              {t('wellness.fairMeterPoints', { pts: weightedScore })}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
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

      {/* 30-Day Proof & Quality Visualizer */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-ink">{t('wellness.proofTitle')}</h2>
            <p className="text-[11px] text-ink-muted">{t('wellness.proofSubtitle')}</p>
          </div>
          <TrendingUp className="w-5 h-5 text-accent shrink-0" />
        </div>

        {weeklySeries.length === 0 ? (
          <p className="text-xs text-ink-soft">{t('wellness.proofEmpty')}</p>
        ) : (
          <>
            <div className="w-full overflow-hidden">
              <svg viewBox="0 0 320 130" className="w-full h-[130px]" role="img" aria-label={t('wellness.proofTitle')}>
                {weeklySeries.map(([label, val], idx) => {
                  const slot = 300 / Math.max(weeklySeries.length, 1);
                  const barW = Math.min(44, slot * 0.56);
                  const x = 10 + idx * slot + (slot - barW) / 2;
                  const h = Math.max(10, (Number(val) / maxWeekly) * 78);
                  const y = 98 - h;
                  return (
                    <g key={String(label) + idx}>
                      <rect x={x} y={y} width={barW} height={h} rx={8} fill="#BCE0E0" />
                      <text
                        x={x + barW / 2}
                        y={y - 6}
                        textAnchor="middle"
                        className="fill-ink text-[10px] font-bold"
                      >
                        {String(val)}
                      </text>
                      <text
                        x={x + barW / 2}
                        y={116}
                        textAnchor="middle"
                        className="fill-ink-muted text-[10px] font-semibold"
                      >
                        {String(label)}
                      </text>
                    </g>
                  );
                })}
                {/* Upward dashed trajectory line */}
                {weeklySeries.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#1D6B62"
                    strokeWidth="2.5"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={weeklySeries
                      .map(([, val], idx) => {
                        const slot = 300 / weeklySeries.length;
                        const cx = 10 + idx * slot + slot / 2;
                        const h = Math.max(10, (Number(val) / maxWeekly) * 78);
                        return `${cx},${98 - h}`;
                      })
                      .join(' ')}
                  />
                )}
              </svg>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {normalizedLog.slice(-4).map((entry, idx) => {
                const isDemoNote = /^sys_[1-4]$/.test(entry.task_id);
                const noteText = isDemoNote
                  ? t(`wellness.demoNotes.${entry.task_id}`)
                  : entry.notes || entry.qual_tag;
                return (
                  <span
                    key={`${entry.date}-${idx}`}
                    className="px-2.5 py-1 rounded-full bg-canvas border border-hairline text-[10px] font-semibold text-ink-muted max-w-full truncate"
                  >
                    {entry.displayLabel}: {noteText}
                  </span>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
