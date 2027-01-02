import React, { useState, useEffect, useMemo } from 'react';
import {
  Battery,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  Heart,
  Lock,
  Mail,
  PhoneCall,
  Sparkles,
  Sun,
  Users,
  Utensils,
} from 'lucide-react';
import type {
  CoreGateEvaluation,
  KineticSnapshot,
  KitField,
  LocalPrefs,
  TaskItem,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  getAutopilotTitle,
  getConfigValue,
  getTaskTitle,
  isProjectLinkedTask,
  parseMilestones,
  partitionExecuteTasks,
} from '../lib/sheetsApi';
import { TaskCard } from '../components/TaskCard';

interface ExecuteNowViewProps {
  snapshot: KineticSnapshot;
  prefs: LocalPrefs;
  coreGate: CoreGateEvaluation;
  pinnedTaskId: string | null;
  openKitTaskId: string | null;
  waitCount: number;
  waitDueCount: number;
  waitRepliedCount?: number;
  waitDateReadyCount?: number;
  isDark?: boolean;
  onGoToCore: () => void;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
  onPinTask: (taskId: string | null) => void;
  onCompleteTask: (task: TaskItem) => void;
  onWaitTask: (task: TaskItem) => void;
  onUpdateKit: (task: TaskItem, fields: KitField[]) => void;
  onOpenWaiting: () => void;
  onToast: (msg: string) => void;
}

function fmtTime(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    return '--:--';
  }
}

function getHourMin(date: Date, timeZone: string): { h: number; m: number; md: string; dow: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
      timeZone,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const h = Number(get('hour')) % 24;
    const m = Number(get('minute'));
    const md = `${get('month')}-${get('day')}`;
    const wd = get('weekday');
    const dow = wd === 'Sat' ? 6 : wd === 'Sun' ? 0 : 1;
    return { h, m, md, dow };
  } catch {
    return { h: date.getHours(), m: date.getMinutes(), md: '01-01', dow: date.getDay() };
  }
}

export const ExecuteNowView: React.FC<ExecuteNowViewProps> = ({
  snapshot,
  prefs,
  coreGate,
  pinnedTaskId,
  openKitTaskId,
  waitCount,
  waitDueCount,
  waitRepliedCount = 0,
  waitDateReadyCount = 0,
  isDark = false,
  onGoToCore,
  onUpdatePrefs,
  onPinTask,
  onCompleteTask,
  onWaitTask,
  onUpdateKit,
  onOpenWaiting,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [now, setNow] = useState(() => new Date());
  const [radarOpen, setRadarOpen] = useState(false);
  const [shieldedOpen, setShieldedOpen] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const turin = getHourMin(now, 'Europe/Rome');
  const lima = getHourMin(now, 'America/Lima');
  const isWeekend = turin.dow === 0 || turin.dow === 6;

  const holidayCsv = getConfigValue(snapshot.configRadar, 'holiday_dates', '12-24,12-25,12-26,01-01');
  const gentleCsv = getConfigValue(snapshot.configRadar, 'gentle_dates', '12-05,05-01');
  const peruWindowLabel = getConfigValue(snapshot.configRadar, 'peru_call_window_winter', '14:00-15:00 CET');

  const isHoliday =
    holidayCsv.split(',').map((s) => s.trim()).includes(turin.md) ||
    snapshot.radar.holidays.length > 0;
  const isGentle =
    gentleCsv.split(',').map((s) => s.trim()).includes(turin.md) ||
    snapshot.radar.birthdays.length > 0;

  const peruWindowNow = lima.h === 8;
  const turinMins = turin.h * 60 + turin.m;
  const lunchAlert = turinMins >= 12 * 60 + 10 && turinMins <= 12 * 60 + 35;
  const breakfastTime = prefs.morningMode === 'RECOVERY' ? '07:30' : '08:15';

  const milestones = useMemo(() => parseMilestones(snapshot.configRadar), [snapshot.configRadar]);
  const visitorKeywords = ['visit', 'guest', 'ospite', 'tecnico', 'tech', 'maint', 'clean', 'repair'];
  const tenDayVisitor =
    snapshot.radar.visitor_flag ||
    milestones.some((m) => {
      const diff = (Date.parse(m.date) - now.getTime()) / 86400000;
      const lower = m.label.toLowerCase();
      return diff >= -1 && diff <= 10 && visitorKeywords.some((k) => lower.includes(k));
    });

  // Energy Tier Gating
  const energyPct = prefs.rawEnergyPct;

  const activeTasks = useMemo(
    () => snapshot.tasks.filter((tk) => tk.status === 'ACTIVE'),
    [snapshot.tasks],
  );

  const { activeTier, visibleTasks, shieldedTasks } = useMemo(
    () => partitionExecuteTasks(activeTasks, energyPct, pinnedTaskId),
    [activeTasks, energyPct, pinnedTaskId],
  );

  const upcomingCount = snapshot.radar.upcoming_events.length + milestones.length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink dark:text-slate-100 tracking-tight">
          {t('execute.title')}
        </h1>
        <p className="text-xs text-ink-muted dark:text-slate-400">{t('execute.subtitle')}</p>
      </div>

      {/* Top Radar & Pace Strip */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-3.5 space-y-2.5">
        {/* Tri-zone live clock */}
        <div className="grid grid-cols-3 gap-1.5 text-center">
          {[
            { label: t('execute.clockTurin'), tz: 'Europe/Rome' },
            { label: t('execute.clockBH'), tz: 'America/Sao_Paulo' },
            { label: t('execute.clockLima'), tz: 'America/Lima' },
          ].map((c) => (
            <div
              key={c.tz}
              className="rounded-2xl bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 py-2 px-1"
            >
              <div className="text-[10px] font-bold text-ink-soft dark:text-slate-400 truncate">
                {c.label}
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100 tabular-nums">
                {fmtTime(now, c.tz)}
              </div>
            </div>
          ))}
        </div>

        {/* Status banners */}
        {isHoliday && (
          <div className="flex items-start gap-2 rounded-2xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 px-3 py-2 text-xs font-semibold text-sage-text dark:text-emerald-300">
            <Sun className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('execute.holidayBanner')}</span>
          </div>
        )}

        {isGentle && (
          <div className="flex items-start gap-2 rounded-2xl bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 px-3 py-2 text-xs font-semibold text-indigosoft-text dark:text-indigo-300">
            <Heart className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('execute.gentleBanner')}</span>
          </div>
        )}

        {tenDayVisitor && (
          <div className="flex items-start gap-2 rounded-2xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 px-3 py-2 text-xs font-semibold text-amberwarm-text dark:text-amber-300">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('execute.visitorNudge')}</span>
          </div>
        )}

        {isWeekend && (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 px-3 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-tealsoft-text dark:text-teal-300 leading-tight">
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>{t('execute.weekendBanner')}</span>
              </div>
              <div className="text-[10px] text-tealsoft-text/80 dark:text-teal-300/80">
                {prefs.partnerBusyWeekend
                  ? t('execute.partnerBusyState')
                  : t('execute.partnerFreeState')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ partnerBusyWeekend: !prefs.partnerBusyWeekend })}
              className={`min-h-[40px] px-2.5 rounded-xl text-[10px] font-bold border shrink-0 transition-colors ${
                prefs.partnerBusyWeekend
                  ? 'bg-accent dark:bg-teal-600 text-white border-accent dark:border-teal-500'
                  : 'bg-surface dark:bg-slate-900 text-tealsoft-text dark:text-teal-300 border-tealsoft-border dark:border-teal-800/60'
              }`}
            >
              {t('execute.partnerBusyToggle')}
            </button>
          </div>
        )}

        {/* Meal cutoffs + Peru call window */}
        <div className="flex flex-wrap gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold ${
              peruWindowNow
                ? 'bg-sage-bg border-sage-border text-sage-text dark:bg-emerald-950/50 dark:border-emerald-800/60 dark:text-emerald-300'
                : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
            }`}
          >
            <PhoneCall className="w-3 h-3 shrink-0" />
            {peruWindowNow
              ? t('execute.peruWindowActive')
              : t('execute.peruWindowUpcoming', { winter: peruWindowLabel })}
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
            <Utensils className="w-3 h-3 shrink-0" />
            {t('execute.cutoffBreakfast', { time: breakfastTime })}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold ${
              lunchAlert
                ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text dark:bg-amber-950/55 dark:border-amber-700 dark:text-amber-300 animate-pulse'
                : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
            }`}
          >
            {lunchAlert ? t('execute.cutoffLunchAlert') : t('execute.cutoffLunch')}
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
            {t('execute.cutoffDinner')}
          </span>
        </div>

        {/* Collapsible 14-day radar + Gmail replies */}
        <button
          type="button"
          onClick={() => setRadarOpen((o) => !o)}
          className="w-full min-h-[44px] px-3 rounded-2xl bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 flex items-center justify-between text-xs font-bold text-ink-muted dark:text-slate-300"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Calendar className="w-3.5 h-3.5 shrink-0 text-accent dark:text-teal-400" />
            <span className="truncate">{t('execute.upcomingEvents', { count: upcomingCount })}</span>
            {snapshot.gmailReplies.length > 0 && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-indigosoft-bg dark:bg-indigo-950/60 text-indigosoft-text dark:text-indigo-300 text-[10px] font-bold shrink-0">
                <Mail className="w-3 h-3" />
                {snapshot.gmailReplies.length}
              </span>
            )}
          </span>
          {radarOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
        </button>

        {radarOpen && (
          <div className="space-y-1.5 pt-1">
            {upcomingCount === 0 && snapshot.gmailReplies.length === 0 && (
              <p className="text-xs text-ink-soft dark:text-slate-400 px-1">
                {t('execute.noEvents')}
              </p>
            )}
            {snapshot.radar.upcoming_events.map((ev, i) => (
              <div
                key={`ev-${i}`}
                className="flex items-center justify-between gap-2 text-xs bg-canvas dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-hairline dark:border-slate-700"
              >
                <span className="font-semibold text-ink dark:text-slate-100 truncate">
                  {ev.title}
                </span>
                <span className="text-[10px] text-ink-soft dark:text-slate-400 shrink-0 tabular-nums">
                  {ev.start.split('T')[0]}
                </span>
              </div>
            ))}
            {milestones.slice(0, 6).map((m, i) => (
              <div
                key={`ms-${i}`}
                className="flex items-center justify-between gap-2 text-xs bg-canvas dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-hairline dark:border-slate-700"
              >
                <span className="font-semibold text-ink dark:text-slate-100 truncate">
                  {m.label}
                </span>
                <span className="text-[10px] text-ink-soft dark:text-slate-400 shrink-0 tabular-nums">
                  {m.date}
                </span>
              </div>
            ))}
            {snapshot.gmailReplies.map((g) => (
              <div
                key={g.id}
                className="flex items-center gap-2 text-xs bg-indigosoft-bg dark:bg-indigo-950/50 rounded-xl px-3 py-2 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-200"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-semibold">{g.subject}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Hard Raw Energy Gating Slider */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-ink dark:text-slate-100">
            <Battery className="w-4 h-4 text-accent dark:text-teal-400" />
            <span>{t('execute.energyLabel')}</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-xs font-extrabold text-tealsoft-text dark:text-teal-300 tabular-nums">
            {energyPct}% · @{activeTier}
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          value={energyPct}
          onChange={(e) => onUpdatePrefs({ rawEnergyPct: Number(e.target.value) })}
          className="w-full energy-slider"
          style={{
            background: `linear-gradient(to right, ${isDark ? '#14B8A6' : '#1D6B62'} 0%, ${isDark ? '#14B8A6' : '#1D6B62'} ${energyPct}%, ${isDark ? '#1E293B' : '#E8E5DF'} ${energyPct}%, ${isDark ? '#1E293B' : '#E8E5DF'} 100%)`,
          }}
        />

        <div className="grid grid-cols-3 gap-2">
          {[
            { pct: 25, labelKey: 'execute.pillLow', tier: 'E-Low' },
            { pct: 55, labelKey: 'execute.pillMid', tier: 'E-Mid' },
            { pct: 85, labelKey: 'execute.pillHigh', tier: 'E-High' },
          ].map((pill) => (
            <button
              key={pill.tier}
              type="button"
              onClick={() => onUpdatePrefs({ rawEnergyPct: pill.pct })}
              className={`min-h-[44px] rounded-xl text-[11px] font-bold border transition-colors ${
                activeTier === pill.tier
                  ? 'bg-accent dark:bg-teal-600 text-white border-accent dark:border-teal-500'
                  : 'bg-canvas dark:bg-slate-800/70 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
              }`}
            >
              {t(pill.labelKey)}
            </button>
          ))}
        </div>

        <p className="text-[11px] text-ink-muted dark:text-slate-400">
          {activeTier === 'E-Low'
            ? t('execute.tierLowDesc')
            : activeTier === 'E-Mid'
              ? t('execute.tierMidDesc')
              : t('execute.tierHighDesc')}
        </p>
      </section>

      {/* Strictly 1 Hero Move + Max 2 Secondary Cards */}
      <section className="space-y-3">
        {!coreGate.unlocked && visibleTasks.some((tk) => isProjectLinkedTask(tk)) && (
          <div className="rounded-3xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 p-3.5 space-y-2.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amberwarm-text dark:text-amber-300 min-w-0">
                <Lock className="w-4 h-4 shrink-0" />
                <div className="text-xs font-extrabold leading-snug">
                  {t('coreGate.executeBannerTitle')}
                </div>
              </div>
              <button
                type="button"
                onClick={onGoToCore}
                className="shrink-0 min-h-[36px] px-3 rounded-xl bg-accent dark:bg-teal-600 text-white text-[11px] font-bold whitespace-nowrap"
              >
                {t('coreGate.goToCoreBtn')}
              </button>
            </div>
            <p className="text-[11px] text-amberwarm-text/90 dark:text-amber-200/85 leading-snug">
              {t('coreGate.executeBannerBody', {
                window:
                  coreGate.window === 'morning'
                    ? t('coreGate.windowMorning')
                    : coreGate.window === 'midday'
                      ? t('coreGate.windowMidday')
                      : t('coreGate.windowEvening'),
              })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {coreGate.missingItems.map((req) => (
                <span
                  key={req.item.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-amberwarm-border/70 dark:border-amber-800/60 text-[10px] font-bold text-ink dark:text-slate-100"
                >
                  <span className="truncate max-w-[180px]">{getAutopilotTitle(req.item, lang)}</span>
                  <span className="text-amberwarm-text dark:text-amber-300 tabular-nums">
                    {req.current}/{req.required}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {visibleTasks.length === 0 ? (
          <div className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 p-6 text-center text-sm text-ink-muted dark:text-slate-400">
            {t('execute.emptyState')}
          </div>
        ) : (
          visibleTasks.map((task, idx) => (
            <TaskCard
              key={task.id}
              task={task}
              isHero={idx === 0}
              isPinned={task.id === pinnedTaskId}
              defaultKitOpen={task.id === openKitTaskId}
              coreLocked={!coreGate.unlocked && isProjectLinkedTask(task)}
              onGoToCore={onGoToCore}
              onUnpin={task.id === pinnedTaskId ? () => onPinTask(null) : undefined}
              onComplete={onCompleteTask}
              onWait={onWaitTask}
              onUpdateKit={onUpdateKit}
              onToast={onToast}
            />
          ))
        )}
      </section>

      {/* Peek at Shielded Tasks */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShieldedOpen((o) => !o)}
          className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-xs font-bold text-ink-muted dark:text-slate-300"
        >
          <span className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-ink-soft dark:text-slate-400" />
            {t('execute.shieldedToggle', { count: shieldedTasks.length })}
          </span>
          {shieldedOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {shieldedOpen && (
          <div className="px-4 pb-4 space-y-2 border-t border-hairline dark:border-slate-800 pt-3">
            {shieldedTasks.map(({ task, reasonKey }) => {
              const isTaskCoreLocked = !coreGate.unlocked && isProjectLinkedTask(task);
              return (
                <div
                  key={task.id}
                  className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-ink dark:text-slate-100 leading-snug">
                      {isTaskCoreLocked && (
                        <Lock className="w-3.5 h-3.5 text-amberwarm-text dark:text-amber-300 shrink-0" />
                      )}
                      <span className="min-w-0 break-words">{getTaskTitle(task, lang)}</span>
                    </div>
                    <div className="text-[11px] text-ink-soft dark:text-slate-400 mt-0.5">
                      @{task.energy} · {t(reasonKey)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onPinTask(task.id);
                      setShieldedOpen(false);
                    }}
                    className="min-h-[44px] px-2.5 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-bold text-accent dark:text-teal-400 shrink-0"
                  >
                    {t('execute.pinNow')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Waiting For / Follow-Up Tracker trigger */}
      {waitCount > 0 && (() => {
        const amberCount = waitDueCount + waitDateReadyCount;
        return (
          <section
            className={`rounded-3xl bg-surface dark:bg-slate-900 border shadow-sm overflow-hidden ${
              amberCount > 0
                ? 'border-amberwarm-border dark:border-amber-800/60'
                : waitRepliedCount > 0
                  ? 'border-sage-border dark:border-emerald-800/60'
                  : 'border-hairline dark:border-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={onOpenWaiting}
              className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold text-ink dark:text-slate-100"
            >
              <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                <Clock
                  className={`w-4 h-4 shrink-0 ${
                    amberCount > 0
                      ? 'text-amberwarm-text dark:text-amber-300'
                      : waitRepliedCount > 0
                        ? 'text-sage-text dark:text-emerald-300'
                        : 'text-accent dark:text-teal-400'
                  }`}
                />
                <span className="truncate">{t('execute.waitSection', { count: waitCount })}</span>
                {waitRepliedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/60 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-extrabold whitespace-nowrap tabular-nums shrink-0">
                    {t('waiting.repliedShortBadge', { count: waitRepliedCount })}
                  </span>
                )}
                {waitDueCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-extrabold whitespace-nowrap tabular-nums shrink-0">
                    {t('waiting.dueBadge', { count: waitDueCount })}
                  </span>
                )}
                {waitDateReadyCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-extrabold whitespace-nowrap tabular-nums shrink-0">
                    {t('waiting.readyShortBadge', { count: waitDateReadyCount })}
                  </span>
                )}
              </span>
              <ChevronRight className="w-4 h-4 text-ink-soft dark:text-slate-500 shrink-0" />
            </button>
          </section>
        );
      })()}
    </div>
  );
};
