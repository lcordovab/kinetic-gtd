import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Headphones,
  HeartPulse,
  Lock,
  Moon,
  ShieldCheck,
  Tag,
  Unlock,
} from 'lucide-react';
import type {
  AutopilotItem,
  CoreGateEvaluation,
  KineticSnapshot,
  Lang,
  PriceWatchItem,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  getAutopilotNotes,
  getAutopilotTitle,
  getConqueredProjectsForToday,
  getDaysUntilDue,
  getPriceWatchItemName,
  getPriceWatchNotes,
  getProjectNextAction,
  getProjectOutcome,
  getProjectTitle,
  isDailyCareAutopilotItem,
  normalizeIsoDateOnly,
  parseAutopilotCounter,
  partitionAutopilotItems,
  partitionPriceWatchItems,
} from '../lib/sheetsApi';

interface AutopilotViewProps {
  snapshot: KineticSnapshot;
  coreGate: CoreGateEvaluation;
  nowMs: number;
  onUpdateAutopilot: (item: AutopilotItem, nextStatus: string) => void;
  onCompleteDueAutopilot: (item: AutopilotItem) => void;
}

const DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

function parseCounter(val: string): number {
  return parseAutopilotCounter(val) ?? 0;
}

function formatDueDate(dateStr: string | undefined, lang: Lang): string {
  const normalized = normalizeIsoDateOnly(dateStr);
  if (!normalized) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (!m) return normalized;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  try {
    return new Intl.DateTimeFormat(DATE_LOCALE_MAP[lang], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
  } catch {
    return normalized;
  }
}

export const AutopilotView: React.FC<AutopilotViewProps> = ({
  snapshot,
  coreGate,
  nowMs,
  onUpdateAutopilot,
  onCompleteDueAutopilot,
}) => {
  const { lang, t } = useI18n();
  const [sleepingOpen, setSleepingOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);

  const windowLabel =
    coreGate.window === 'morning'
      ? t('coreGate.windowMorning')
      : coreGate.window === 'midday'
        ? t('coreGate.windowMidday')
        : t('coreGate.windowEvening');

  const missingById = useMemo(() => {
    const map = new Map<string, { current: number; required: number }>();
    for (const req of coreGate.missingItems) {
      map.set(req.item.id, { current: req.current, required: req.required });
    }
    return map;
  }, [coreGate.missingItems]);

  const labelCategory = (cat: string) => {
    const s = cat.toLowerCase();
    if (s.includes('health')) return t('autopilot.cat.health');
    if (s.includes('care')) return t('autopilot.cat.care');
    if (s.includes('medit') || s.includes('mind')) return t('autopilot.cat.meditation');
    if (s.includes('house') || s.includes('domest')) return t('autopilot.cat.household');
    if (s.includes('finan')) return t('autopilot.cat.finance');
    if (s.includes('travel')) return t('autopilot.cat.travel');
    if (s.includes('admin')) return t('autopilot.cat.admin');
    return cat || t('autopilot.cat.other');
  };

  const labelFreq = (freq: string) => {
    const s = freq.toLowerCase();
    if (s.includes('daily')) return t('autopilot.freq.daily');
    if (s.includes('bi-week') || s.includes('biweek')) return t('autopilot.freq.biweekly');
    if (s.includes('week')) return t('autopilot.freq.weekly');
    if (s.includes('quarter') || s.includes('90')) return t('autopilot.freq.quarterly');
    if (s.includes('month') && s.includes('capture')) return t('autopilot.freq.capture');
    if (s.includes('month')) return t('autopilot.freq.monthly');
    if (s.includes('semi')) return t('autopilot.freq.semiannual');
    if (s.includes('by ')) return t('autopilot.freq.deadline');
    return freq;
  };

  const formatDueBadge = (item: AutopilotItem) => {
    const days = getDaysUntilDue(item.next_due_date, nowMs);
    if (days === null) return null;
    if (days < 0) return t('autopilot.dueOverdueDays', { days: Math.abs(days) });
    if (days === 0) return t('autopilot.dueToday');
    return t('autopilot.dueInDays', { days });
  };

  const conqueredTodayProjects = useMemo(
    () => getConqueredProjectsForToday(snapshot.projects, snapshot.wellnessLog, nowMs),
    [snapshot.projects, snapshot.wellnessLog, nowMs],
  );

  const { dueNow, standingConquered, sleeping, floors } = useMemo(
    () => partitionAutopilotItems(snapshot.autopilot, nowMs),
    [snapshot.autopilot, nowMs],
  );

  const healthItems = useMemo(
    () => floors.filter((a) => isDailyCareAutopilotItem(a)),
    [floors],
  );
  const audioItem = useMemo(
    () => floors.find((a) => !healthItems.includes(a) && parseCounter(a.target_value) === 12),
    [floors, healthItems],
  );
  const otherFloorItems = useMemo(
    () => floors.filter((a) => !healthItems.includes(a) && a !== audioItem),
    [floors, healthItems, audioItem],
  );
  const audioCount = audioItem ? Math.min(12, parseCounter(audioItem.status_value)) : 0;

  const { activeWatchers, pendingSetup } = useMemo(
    () => partitionPriceWatchItems(snapshot.priceWatch),
    [snapshot.priceWatch],
  );

  const conqueredCount =
    conqueredTodayProjects.length + standingConquered.length + sleeping.length;

  const statusBadge = (status: string) => {
    const key = status.toUpperCase();
    const cls =
      key === 'TRIGGERED' || key === 'DONE'
        ? 'bg-sage-bg border-sage-border text-sage-text'
        : key === 'WAITING_SIZE' || key === 'SETUP_NEEDED' || key === 'PENDING'
          ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
          : key === 'ACQUIRED'
            ? 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text'
            : key === 'ARCHIVED'
              ? 'bg-canvas border-hairline text-ink-soft'
              : 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text';
    const known = [
      'ACTIVE_WATCHER',
      'WATCHING',
      'SETUP_NEEDED',
      'WAITING_SIZE',
      'TRIGGERED',
      'ACQUIRED',
      'PENDING',
      'DONE',
      'ARCHIVED',
    ];
    return (
      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${cls}`}>
        {known.includes(key) ? t(`autopilot.status.${key}`) : status}
      </span>
    );
  };

  const renderWatcherCard = (pw: PriceWatchItem, isActive: boolean) => {
    const titleText = getPriceWatchItemName(pw, lang);
    const notesText = getPriceWatchNotes(pw, lang);
    const hasTool = Boolean(pw.watcher_tool?.trim());

    return (
      <article
        key={pw.id}
        className="rounded-2xl bg-canvas border border-hairline p-3 space-y-1.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs font-bold text-ink leading-snug min-w-0 break-words">
            {titleText}
          </div>
          {isActive && hasTool ? (
            <span className="px-2 py-0.5 rounded-full border bg-tealsoft-bg border-tealsoft-border text-tealsoft-text text-[10px] font-bold shrink-0">
              {pw.watcher_tool}
            </span>
          ) : (
            statusBadge(pw.status)
          )}
        </div>
        {pw.target_condition && (
          <div className="text-[11px] font-semibold text-accent break-words">
            {pw.target_condition}
          </div>
        )}
        {notesText && (
          <div className="text-[11px] text-ink-muted leading-snug break-words">{notesText}</div>
        )}
        {isActive && pw.watcher_url && (
          <div className="pt-1">
            <a
              href={pw.watcher_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] px-3 rounded-xl bg-surface border border-hairline hover:border-accent/40 text-accent text-[11px] font-bold items-center gap-1.5 transition-colors"
            >
              <span>{t('autopilot.openWatcherLink')}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('autopilot.title')}</h1>
        <p className="text-xs text-ink-muted">{t('autopilot.subtitle')}</p>
      </div>

      {/* Core Gate Status Banner */}
      {!coreGate.unlocked ? (
        <section className="rounded-3xl bg-amberwarm-bg border border-amberwarm-border shadow-sm p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amberwarm-text min-w-0">
              <Lock className="w-4 h-4 shrink-0" />
              <h2 className="text-xs font-extrabold leading-snug">
                {t('coreGate.lockedTitle')}
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-surface border border-amberwarm-border text-amberwarm-text text-[10px] font-bold shrink-0">
              {windowLabel}
            </span>
          </div>
          <p className="text-[11px] text-amberwarm-text/90 leading-snug">
            {t('coreGate.lockedSub')}
          </p>
          <ul className="space-y-1.5">
            {coreGate.missingItems.map((req) => (
              <li
                key={req.item.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-surface/90 border border-amberwarm-border/70 px-3 py-1.5 text-[11px]"
              >
                <span className="font-bold text-ink truncate">
                  {getAutopilotTitle(req.item, lang)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold tabular-nums shrink-0">
                  {req.current}/{req.required}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : coreGate.overriddenToday && coreGate.missingItems.length > 0 ? (
        <section className="rounded-3xl bg-indigosoft-bg border border-indigosoft-border p-3.5 flex items-start justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigosoft-text">
              <Unlock className="w-4 h-4 shrink-0" />
              <span>{t('coreGate.pausedTitle')}</span>
            </div>
            <p className="text-[11px] text-indigosoft-text/85 leading-snug">
              {t('coreGate.pausedSub')}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-surface border border-indigosoft-border text-indigosoft-text text-[10px] font-bold shrink-0">
            {windowLabel}
          </span>
        </section>
      ) : (
        <section className="rounded-3xl bg-sage-bg/80 border border-sage-border p-3.5 flex items-start justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-sage-text">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{t('coreGate.unlockedTitle')}</span>
            </div>
            <p className="text-[11px] text-sage-text/90 leading-snug">
              {t('coreGate.unlockedSub')}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-surface border border-sage-border text-sage-text text-[10px] font-bold shrink-0">
            {windowLabel}
          </span>
        </section>
      )}

      {/* Due Now — Auto-Activated Periodic Checks */}
      {dueNow.length > 0 && (
        <section className="rounded-3xl bg-amberwarm-bg/60 border border-amberwarm-border shadow-sm p-4 space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amberwarm-text min-w-0">
                <BellRing className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('autopilot.dueNowTitle')}</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-surface border border-amberwarm-border text-amberwarm-text text-[10px] font-bold tabular-nums shrink-0">
                {dueNow.length}
              </span>
            </div>
            <p className="text-[11px] text-amberwarm-text/90 mt-0.5">
              {t('autopilot.dueNowSub')}
            </p>
          </div>

          <div className="space-y-2.5">
            {dueNow.map((item) => {
              const target = Math.max(1, parseCounter(item.target_value));
              const current = Math.min(target, parseCounter(item.status_value));
              const dueLabel = formatDueBadge(item);
              const details = getAutopilotNotes(item, lang);
              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-surface border border-amberwarm-border p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.proof_badge && (
                          <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold">
                            {item.proof_badge}
                          </span>
                        )}
                        {dueLabel && (
                          <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-bold tabular-nums">
                            {dueLabel}
                          </span>
                        )}
                      </div>
                      <h3 className="text-xs font-extrabold text-ink leading-snug break-words">
                        {getAutopilotTitle(item, lang)}
                      </h3>
                      {details && (
                        <p className="text-[11px] text-ink-muted leading-snug break-words">
                          {details}
                        </p>
                      )}
                    </div>
                    {target > 1 && (
                      <span className="px-2 py-0.5 rounded-full bg-canvas border border-hairline text-[11px] font-extrabold text-ink tabular-nums shrink-0">
                        {current}/{target}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onCompleteDueAutopilot(item)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{t('autopilot.dueMarkDoneBtn')}</span>
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Layer 1 — Conquered & Running */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink min-w-0">
              <ShieldCheck className="w-4 h-4 text-sage-text shrink-0" />
              <span className="truncate">{t('autopilot.conqueredTitle')}</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums shrink-0">
              {conqueredCount}
            </span>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.conqueredSub')}</p>
        </div>

        {conqueredTodayProjects.length === 0 &&
        standingConquered.length === 0 &&
        sleeping.length === 0 &&
        dueNow.length === 0 ? (
          <p className="text-xs text-ink-soft">{t('autopilot.conqueredEmpty')}</p>
        ) : (
          <div className="space-y-2">
            {conqueredTodayProjects.map((proj) => {
              const sub =
                getProjectOutcome(proj, lang) ||
                getProjectNextAction(proj, lang) ||
                proj.scratchpad_notes;
              const badgeLabel =
                proj.status === 'SIMPLIFIED'
                  ? t('search.projectStatus.SIMPLIFIED')
                  : t('autopilot.graduatedBadge');
              return (
                <article
                  key={`grad-${proj.code}`}
                  className="rounded-2xl bg-sage-bg/50 border border-sage-border p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-sage-border text-sage-text text-[10px] font-bold">
                      {badgeLabel}
                    </span>
                    <span className="text-[10px] font-bold uppercase text-sage-text/90">
                      {[proj.domain, proj.code].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-ink leading-snug break-words">
                    {getProjectTitle(proj, lang)}
                  </div>
                  {sub && (
                    <div className="text-[11px] text-ink-muted leading-snug break-words">
                      {sub}
                    </div>
                  )}
                </article>
              );
            })}

            {standingConquered.map((item) => {
              const details = getAutopilotNotes(item, lang);
              const badge = item.proof_badge || t('autopilot.automatedBadge');
              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-sage-bg/35 border border-sage-border/80 p-3 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-sage-border text-sage-text text-[10px] font-bold">
                      {badge}
                    </span>
                    {(item.category || item.frequency) && (
                      <span className="text-[10px] font-bold uppercase text-ink-soft">
                        {[
                          item.category ? labelCategory(item.category) : '',
                          item.frequency ? labelFreq(item.frequency) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-ink leading-snug break-words">
                    {getAutopilotTitle(item, lang)}
                  </div>
                  {details && (
                    <div className="text-[11px] text-ink-muted leading-snug break-words">
                      {details}
                    </div>
                  )}
                </article>
              );
            })}

            {sleeping.length > 0 && (
              <div className="rounded-2xl bg-canvas border border-hairline overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSleepingOpen((o) => !o)}
                  aria-expanded={sleepingOpen}
                  className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Moon className="w-3.5 h-3.5 text-ink-soft shrink-0" />
                    <span className="text-xs font-bold text-ink-muted truncate">
                      {t('autopilot.sleepingToggle', { count: sleeping.length })}
                    </span>
                  </div>
                  {sleepingOpen ? (
                    <ChevronUp className="w-4 h-4 text-ink-soft shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-ink-soft shrink-0" />
                  )}
                </button>
                {sleepingOpen && (
                  <div className="px-3 pb-3 pt-1.5 border-t border-hairline space-y-2">
                    {sleeping.map((item) => {
                      const target = Math.max(1, parseCounter(item.target_value));
                      const current = Math.min(target, parseCounter(item.status_value));
                      const formattedDate = formatDueDate(item.next_due_date, lang);
                      const days = getDaysUntilDue(item.next_due_date, nowMs);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl bg-surface border border-hairline px-3 py-2 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-xs font-bold text-ink leading-snug break-words">
                              {getAutopilotTitle(item, lang)}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted tabular-nums">
                              {formattedDate && (
                                <span>{t('autopilot.dueOnDate', { date: formattedDate })}</span>
                              )}
                              {days !== null && (
                                <span className="text-ink-soft">
                                  · {t('autopilot.dueInDays', { days })}
                                </span>
                              )}
                            </div>
                            {item.proof_badge && (
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-sage-bg/70 border border-sage-border text-sage-text text-[10px] font-semibold">
                                {item.proof_badge}
                              </span>
                            )}
                          </div>
                          {target > 1 && (
                            <span className="px-2 py-0.5 rounded-full bg-canvas border border-hairline text-[10px] font-bold text-ink-muted tabular-nums shrink-0">
                              {current}/{target}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Layer 2 — Active Daily & Weekly Floors */}
      {healthItems.length > 0 && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
              <HeartPulse className="w-4 h-4 text-sage-text shrink-0" />
              <span>{t('autopilot.healthFloorTitle')}</span>
            </div>
            <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.healthFloorSub')}</p>
          </div>
          <div className="space-y-2.5">
            {healthItems.map((item) => {
              const target = Math.max(1, parseCounter(item.target_value));
              const current = Math.min(target, parseCounter(item.status_value));
              const done = current >= target;
              const details = getAutopilotNotes(item, lang);
              const missingReq = missingById.get(item.id);
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-3 space-y-2 transition-colors ${
                    done
                      ? 'bg-sage-bg/70 border-sage-border'
                      : missingReq
                        ? 'bg-amberwarm-bg/35 border-amberwarm-border'
                        : 'bg-canvas border-hairline'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase text-ink-soft">
                          {labelCategory(item.category)} · {labelFreq(item.frequency)}
                        </span>
                        {missingReq && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold tabular-nums">
                            {t('coreGate.requiredNowPill', {
                              current: missingReq.current,
                              required: missingReq.required,
                            })}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-ink break-words">
                        {getAutopilotTitle(item, lang)}
                      </div>
                      {details && (
                        <div className="text-[11px] text-ink-muted break-words">{details}</div>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-xs font-extrabold text-ink tabular-nums shrink-0">
                      {current}/{target}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={done}
                      onClick={() => onUpdateAutopilot(item, String(Math.min(target, current + 1)))}
                      className="flex-1 min-h-[44px] rounded-xl bg-accent disabled:bg-sage-text text-white text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <Check className="w-4 h-4" />
                      {done ? t('autopilot.completedBadge') : t('autopilot.markDone')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 12-Dot Visual Audio Capture Meter */}
      {audioItem && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
                <Headphones className="w-4 h-4 text-accent shrink-0" />
                <span>{t('autopilot.audioCaptureTitle')}</span>
              </div>
              <p className="text-[11px] text-ink-muted mt-0.5 break-words">
                {getAutopilotTitle(audioItem, lang)}
              </p>
            </div>
            <span className="text-xs font-extrabold text-tealsoft-text tabular-nums shrink-0">
              {audioCount}/12
            </span>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {Array.from({ length: 12 }).map((_, i) => {
              const filled = i < audioCount;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    const nextVal = filled && i + 1 === audioCount ? i : i + 1;
                    onUpdateAutopilot(audioItem, String(nextVal));
                  }}
                  aria-label={`${i + 1} / 12`}
                  className={`min-h-[44px] rounded-2xl border text-xs font-extrabold tabular-nums transition-colors ${
                    filled
                      ? 'bg-accent border-accent text-white shadow-sm'
                      : 'bg-canvas border-hairline text-ink-soft hover:border-accent/40'
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-ink-soft">
            {t('autopilot.audioCaptureProgress', { done: audioCount, total: 12 })} ·{' '}
            {t('autopilot.audioCaptureHint')}
          </p>
        </section>
      )}

      {/* Other Active Floor Routines */}
      {otherFloorItems.length > 0 && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
          <h2 className="text-xs font-extrabold text-ink">{t('autopilot.floorsTitle')}</h2>
          {otherFloorItems.map((item) => {
            const target = Math.max(1, parseCounter(item.target_value));
            const current = Math.min(target, parseCounter(item.status_value));
            const done = current >= target;
            const details = getAutopilotNotes(item, lang);
            const missingReq = missingById.get(item.id);
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-3 flex items-center justify-between gap-2 ${
                  missingReq ? 'bg-amberwarm-bg/35 border-amberwarm-border' : 'bg-canvas border-hairline'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-ink-soft">
                      {labelCategory(item.category)} · {labelFreq(item.frequency)}
                    </span>
                    {missingReq && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold tabular-nums">
                        {t('coreGate.requiredNowPill', {
                          current: missingReq.current,
                          required: missingReq.required,
                        })}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-ink leading-snug break-words">
                    {getAutopilotTitle(item, lang)}
                  </div>
                  {details && (
                    <div className="text-[11px] text-ink-muted leading-snug break-words">
                      {details}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={done}
                  onClick={() => onUpdateAutopilot(item, String(Math.min(target, current + 1)))}
                  className={`min-w-[54px] min-h-[44px] px-2 rounded-xl border text-xs font-extrabold tabular-nums shrink-0 ${
                    done
                      ? 'bg-sage-bg border-sage-border text-sage-text cursor-default'
                      : 'bg-surface border-hairline text-accent'
                  }`}
                >
                  {current}/{target}
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Layer 3 — Active Watchers */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink min-w-0">
              <Tag className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{t('autopilot.watchersTitle')}</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums shrink-0">
              {activeWatchers.length}
            </span>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.watchersSub')}</p>
        </div>

        {activeWatchers.length === 0 ? (
          <p className="text-xs text-ink-soft">{t('autopilot.watchersEmpty')}</p>
        ) : (
          <div className="space-y-2">{activeWatchers.map((pw) => renderWatcherCard(pw, true))}</div>
        )}

        {pendingSetup.length > 0 && (
          <div className="pt-1 space-y-2">
            <button
              type="button"
              onClick={() => setPendingOpen((o) => !o)}
              aria-expanded={pendingOpen}
              className="inline-flex min-h-[40px] px-3 rounded-full bg-canvas border border-hairline text-[11px] font-bold text-ink-muted items-center gap-1.5"
            >
              <span>{t('autopilot.pendingSetupPill', { count: pendingSetup.length })}</span>
              {pendingOpen ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
            {pendingOpen && (
              <div className="space-y-2">{pendingSetup.map((pw) => renderWatcherCard(pw, false))}</div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
