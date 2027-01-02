import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Hourglass,
  Link2,
  Mail,
  MailCheck,
  Play,
  RotateCw,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  Lang,
  NormalizedWaitingEntry,
  PartitionedWaitingItems,
  WaitingForItem,
  WaitingType,
} from '../types/gtd';
import { translateForLang, useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import {
  addDaysToDateStr,
  formatLocalDateStr,
  formatWaitingFullDate,
  getWaitingDisplaySubject,
  getWaitingGmailUrl,
  resolveWaitingThreadUrl,
} from '../lib/sheetsApi';

interface WaitingForDrawerProps {
  open: boolean;
  initialTab?: WaitingType;
  tabSelectSeq?: number;
  followUps: PartitionedWaitingItems['followUps'];
  waitingByDate: PartitionedWaitingItems['waitingByDate'];
  nowMs: number;
  onClose: () => void;
  onNudge: (item: WaitingForItem) => void;
  onGotReply: (item: WaitingForItem) => void;
  onActivateWaiting: (item: WaitingForItem) => void;
  onUpdateWaitingDate: (item: WaitingForItem, nextDate: string) => void;
  onToast: (msg: string) => void;
}

function formatDurationCompact(
  hoursFloat: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const totalHours = Math.max(0, Math.round(hoursFloat));
  if (totalHours < 1) return t('waiting.durationUnder1h');
  if (totalHours < 24) return t('waiting.durationHours', { h: totalHours });
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (remHours === 0) return t('waiting.durationDays', { d: days });
  return t('waiting.durationDaysHours', { d: days, h: remHours });
}

function extractGreetingName(rawRecipient: string): string {
  const trimmed = rawRecipient.trim();
  if (!trimmed) return '';
  const angleMatch = /^([^<]+)<[^>]+>$/.exec(trimmed);
  if (angleMatch) {
    return angleMatch[1].trim().replace(/^["']|["']$/g, '');
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function buildCheckInTemplate(
  item: WaitingForItem,
  targetLang: Lang,
): string {
  const subject = getWaitingDisplaySubject(item, targetLang);
  const greetingName = extractGreetingName(item.recipient);
  if (greetingName) {
    return translateForLang(targetLang, 'waiting.checkInTemplateWithRecipient', {
      recipient: greetingName,
      subject,
    });
  }
  return translateForLang(targetLang, 'waiting.checkInTemplateGeneric', {
    subject,
  });
}

export const WaitingForDrawer: React.FC<WaitingForDrawerProps> = ({
  open,
  initialTab = 'FOLLOW_UP',
  tabSelectSeq = 0,
  followUps,
  waitingByDate,
  nowMs,
  onClose,
  onNudge,
  onGotReply,
  onActivateWaiting,
  onUpdateWaitingDate,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<WaitingType>(initialTab);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [datePickerKey, setDatePickerKey] = useState<string | null>(null);
  const [dateDraft, setDateDraft] = useState<string>('');
  const timerRef = useRef<number | null>(null);
  const prevOpenRef = useRef<boolean>(false);
  const prevSeqRef = useRef<number>(tabSelectSeq);

  useEffect(() => {
    if (open && (!prevOpenRef.current || tabSelectSeq !== prevSeqRef.current)) {
      setActiveTab(initialTab);
      setDatePickerKey(null);
    }
    if (!open) {
      setDatePickerKey(null);
    }
    prevOpenRef.current = open;
    prevSeqRef.current = tabSelectSeq;
  }, [open, initialTab, tabSelectSeq]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!open) return null;

  const { replied, dueNow, within72h } = followUps;
  const { readyNow, upcoming } = waitingByDate;
  const followUpTotal = followUps.all.length;
  const waitingDateTotal = waitingByDate.all.length;
  const todayStr = formatLocalDateStr(new Date(nowMs));

  const handleCopyCheckIn = async (item: WaitingForItem) => {
    const targetLang: Lang = item.recipient_lang ?? lang;
    const body = buildCheckInTemplate(item, targetLang);
    const ok = await copyText(body);
    if (ok) {
      setCopiedId(item.id);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
      onToast(t('waiting.copiedCheckInToast', { lang: targetLang }));
    }
  };

  const renderFollowUpCard = (entry: NormalizedWaitingEntry) => {
    const { item, timing } = entry;
    const isReplied = item.status === 'REPLIED';
    const displaySubject = getWaitingDisplaySubject(item, lang);
    const targetLang: Lang = item.recipient_lang ?? lang;
    const isCopied = copiedId === item.id;
    const elapsedLabel = formatDurationCompact(timing.elapsedHours, t);
    const remainingLabel = formatDurationCompact(timing.hoursRemaining, t);
    const overdueLabel = formatDurationCompact(timing.overdueHours, t);
    const gmailUrl = getWaitingGmailUrl(item);
    const nudgeLabel =
      item.nudge_count === 1
        ? t('waiting.nudgeCountSingle')
        : t('waiting.nudgeCount', { count: item.nudge_count });

    return (
      <article
        key={`${item.source}-${item.id}`}
        className={`rounded-2xl border p-3.5 space-y-2.5 ${
          isReplied
            ? 'bg-sage-bg/40 dark:bg-emerald-950/30 border-sage-border dark:border-emerald-800/60'
            : timing.isOverdue72h
              ? 'bg-amberwarm-bg/35 dark:bg-amber-950/30 border-amberwarm-border dark:border-amber-800/60'
              : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-800'
        }`}
      >
        {/* Top metadata row: recipient + language + nudge count */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <User className="w-3.5 h-3.5 text-ink-soft dark:text-slate-500 shrink-0" />
            <span className="text-xs font-bold text-ink dark:text-slate-100 truncate">
              {item.recipient || t('waiting.recipientFallback')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold uppercase tracking-wide">
              {targetLang}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${
                item.nudge_count > 0
                  ? 'bg-indigosoft-bg dark:bg-indigo-950/45 border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300'
                  : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-400'
              }`}
            >
              {nudgeLabel}
            </span>
          </div>
        </div>

        {/* Subject & Context */}
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {displaySubject}
          </h3>
          {(item.context || item.thread_ref || item.draft_created === 'YES') && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted dark:text-slate-400">
              {item.context && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {item.context}
                </span>
              )}
              {item.draft_created === 'YES' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 font-semibold">
                  <MailCheck className="w-3 h-3 shrink-0" />
                  <span>{t('waiting.draftReady')}</span>
                </span>
              )}
              {item.thread_ref && (() => {
                const threadUrl = resolveWaitingThreadUrl(item.thread_ref);
                return threadUrl ? (
                  <a
                    href={threadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-accent dark:text-teal-400 hover:text-accent-hover dark:hover:text-teal-300 font-semibold max-w-full truncate"
                  >
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{t('waiting.threadLink')}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-ink-soft dark:text-slate-400 font-medium max-w-[180px] truncate">
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.thread_ref}</span>
                  </span>
                );
              })()}
            </div>
          )}
          {item.notes && (
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed break-words">{item.notes}</p>
          )}
        </div>

        {/* Status / Elapsed & 72h Countdown Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[11px] tabular-nums">
          <span className="inline-flex items-center gap-1 font-medium text-ink-muted dark:text-slate-400">
            <Clock className="w-3.5 h-3.5 shrink-0 text-ink-soft dark:text-slate-500" />
            <span>{t('waiting.elapsedLabel', { time: elapsedLabel })}</span>
          </span>

          {isReplied ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 font-bold max-w-full">
              <MailCheck className="w-3 h-3 shrink-0" />
              <span className="truncate">{t('waiting.repliedPill')}</span>
            </span>
          ) : timing.isOverdue72h ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 font-bold">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>
                {timing.overdueHours >= 1
                  ? t('waiting.overdueBy', { time: overdueLabel })
                  : t('waiting.dueNowBadge')}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 font-bold">
              <Hourglass className="w-3 h-3 shrink-0" />
              <span>{t('waiting.remainingLabel', { time: remainingLabel })}</span>
            </span>
          )}
        </div>

        {/* 1-Tap Actions */}
        {isReplied ? (
          <div className="space-y-2 pt-1">
            <a
              href={gmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 border border-accent dark:border-teal-600 text-white shadow-sm text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>{t('waiting.openGmailBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
            </a>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNudge(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0 text-amberwarm-text dark:text-amber-300" />
                <span className="truncate">{t('waiting.nudgeBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => onGotReply(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 hover:bg-sage-border/50 dark:hover:bg-emerald-900/50 text-sage-text dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('waiting.resolveDoneBtn')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopyCheckIn(item)}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                isCopied
                  ? 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300'
                  : timing.isOverdue72h
                    ? 'bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 border-accent dark:border-teal-600 text-white shadow-sm'
                    : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 hover:bg-tealsoft-border/40 dark:hover:bg-teal-900/50'
              }`}
            >
              {isCopied ? (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{t('waiting.copiedCheckInBtn', { lang: targetLang })}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" />
                  <span>{t('waiting.copyCheckInBtn', { lang: targetLang })}</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNudge(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0 text-amberwarm-text dark:text-amber-300" />
                <span className="truncate">{t('waiting.nudgeBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => onGotReply(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 hover:bg-sage-border/50 dark:hover:bg-emerald-900/50 text-sage-text dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('waiting.resolveDoneBtn')}</span>
              </button>
            </div>
          </div>
        )}
      </article>
    );
  };

  const renderWaitingDateCard = (entry: NormalizedWaitingEntry) => {
    const { item, dateTiming } = entry;
    const cardKey = `${item.source}-${item.id}`;
    const displaySubject = getWaitingDisplaySubject(item, lang);
    const targetDate = dateTiming?.waitUntilDate || '';
    const isReady = Boolean(dateTiming?.isDateReached);
    const days = dateTiming?.daysUntilDate ?? null;
    const isPickerOpen = datePickerKey === cardKey;
    const nextPlus7Base = targetDate && targetDate > todayStr ? targetDate : todayStr;
    const nextPlus7Date = addDaysToDateStr(nextPlus7Base, 7);

    const statusBadgeText = !targetDate
      ? t('waiting.noDateBadge')
      : isReady
        ? days !== null && days < 0
          ? t('waiting.readyDaysAgoBadge', { days: Math.abs(days) })
          : t('waiting.readyTodayBadge')
        : days !== null
          ? t('waiting.daysUntilDateLabel', { days })
          : t('waiting.upcomingBadge');

    return (
      <article
        key={cardKey}
        className={`rounded-2xl border p-3.5 space-y-2.5 ${
          isReady
            ? 'bg-amberwarm-bg/35 dark:bg-amber-950/30 border-amberwarm-border dark:border-amber-800/60'
            : 'bg-canvas dark:bg-slate-800/60 border-tealsoft-border/70 dark:border-teal-800/60'
        }`}
      >
        {/* Top row: target date pill + days remaining */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${
              isReady
                ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {targetDate ? formatWaitingFullDate(targetDate, lang) : t('waiting.noDateBadge')}
            </span>
          </span>

          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${
              isReady
                ? 'bg-surface dark:bg-slate-900 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-400'
            }`}
          >
            {statusBadgeText}
          </span>
        </div>

        {/* Title, recipient, context & notes */}
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {displaySubject}
          </h3>
          {(item.recipient || item.context) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted dark:text-slate-400">
              {item.recipient && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold max-w-full">
                  <User className="w-3 h-3 text-ink-soft dark:text-slate-500 shrink-0" />
                  <span className="truncate">{item.recipient}</span>
                </span>
              )}
              {item.context && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 font-semibold">
                  {item.context}
                </span>
              )}
            </div>
          )}
          {item.notes && (
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed break-words">{item.notes}</p>
          )}
        </div>

        {/* Actions: Move to Active, Push Date (+7d / date picker), Done / Resolve */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => onActivateWaiting(item)}
            className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              isReady
                ? 'bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 border-accent dark:border-teal-600 text-white shadow-sm'
                : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 hover:bg-tealsoft-border/40 dark:hover:bg-teal-900/50'
            }`}
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>{t('waiting.moveToActiveBtn')}</span>
          </button>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateWaitingDate(item, nextPlus7Date)}
              className="min-h-[44px] px-1.5 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5 shrink-0 text-tealsoft-text dark:text-teal-300" />
              <span>{t('waiting.push7dBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isPickerOpen) {
                  setDatePickerKey(null);
                } else {
                  setDateDraft(targetDate || nextPlus7Date);
                  setDatePickerKey(cardKey);
                }
              }}
              aria-expanded={isPickerOpen}
              className={`min-h-[44px] px-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                isPickerOpen
                  ? 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
                  : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('waiting.pickDateBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => onGotReply(item)}
              className="min-h-[44px] px-1.5 rounded-xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 hover:bg-sage-border/50 dark:hover:bg-emerald-900/50 text-sage-text dark:text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('common.done')}</span>
            </button>
          </div>

          {isPickerOpen && (
            <div className="rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 p-2.5 space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-wide text-ink-soft dark:text-slate-400">
                {t('waiting.pickDateLabel')}
              </label>
              <input
                type="date"
                value={dateDraft}
                onChange={(e) => setDateDraft(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-950 text-sm text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-accent/25 dark:focus:ring-teal-500/30 focus:border-accent dark:focus:border-teal-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDatePickerKey(null)}
                  className="min-h-[40px] rounded-xl bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink-muted dark:text-slate-300"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={!/^\d{4}-\d{2}-\d{2}$/.test(dateDraft)}
                  onClick={() => {
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateDraft)) return;
                    onUpdateWaitingDate(item, dateDraft);
                    setDatePickerKey(null);
                  }}
                  className="min-h-[40px] rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold"
                >
                  {t('common.apply')}
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    );
  };

  const isFollowUpTab = activeTab === 'FOLLOW_UP';
  const headerIconClass = isFollowUpTab
    ? replied.length > 0
      ? 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300'
      : dueNow.length > 0
        ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
        : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
    : readyNow.length > 0
      ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
      : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300';

  const headerSubtitle = isFollowUpTab
    ? followUpTotal === 0
      ? t('waiting.drawerSubtitleEmpty')
      : replied.length > 0
        ? t('waiting.drawerSubtitleReplied', { replied: replied.length, total: followUpTotal })
        : dueNow.length > 0
          ? t('waiting.drawerSubtitleDue', { due: dueNow.length, total: followUpTotal })
          : t('waiting.drawerSubtitleCalm', { total: followUpTotal })
    : waitingDateTotal === 0
      ? t('waiting.drawerSubtitleDateEmpty')
      : readyNow.length > 0
        ? t('waiting.drawerSubtitleDateReady', { ready: readyNow.length, total: waitingDateTotal })
        : t('waiting.drawerSubtitleDateCalm', { total: waitingDateTotal });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('waiting.drawerTitle')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-ink/40 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full max-w-lg bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Drawer Header */}
        <div className="px-4 pt-4 pb-3 border-b border-hairline dark:border-slate-800 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <div
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${headerIconClass}`}
                >
                  {isFollowUpTab ? (
                    replied.length > 0 ? (
                      <MailCheck className="w-4 h-4" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )
                  ) : (
                    <CalendarClock className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-base font-extrabold text-ink dark:text-slate-100 leading-tight">
                      {t('waiting.drawerTitle')}
                    </h2>
                    {isFollowUpTab ? (
                      <>
                        {replied.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[11px] font-bold tabular-nums shrink-0">
                            {t('waiting.repliedBadge', { count: replied.length })}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 ${
                            dueNow.length > 0
                              ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                              : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-soft dark:text-slate-400'
                          }`}
                        >
                          {t('waiting.dueBadge', { count: dueNow.length })}
                        </span>
                      </>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 ${
                          readyNow.length > 0
                            ? 'bg-amberwarm-bg dark:bg-amber-950/45 border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300'
                            : 'bg-tealsoft-bg dark:bg-teal-950/45 border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300'
                        }`}
                      >
                        {readyNow.length > 0
                          ? t('waiting.readyShortBadge', { count: readyNow.length })
                          : t('waiting.dateCalmBadge', { count: waitingDateTotal })}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug mt-0.5 break-words">
                    {headerSubtitle}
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

          {/* 2-Tab Segmented Switcher (360px-safe) */}
          <div
            role="tablist"
            aria-label={t('waiting.drawerTitle')}
            className="grid grid-cols-2 gap-1.5 bg-canvas dark:bg-slate-950 border border-hairline dark:border-slate-800 rounded-2xl p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isFollowUpTab}
              onClick={() => setActiveTab('FOLLOW_UP')}
              className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                isFollowUpTab
                  ? 'bg-accent dark:bg-teal-600 text-white shadow-sm'
                  : 'text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-slate-100'
              }`}
            >
              <Hourglass className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('waiting.tabFollowUp', { count: followUpTotal })}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isFollowUpTab}
              onClick={() => setActiveTab('WAITING_DATE')}
              className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                !isFollowUpTab
                  ? 'bg-accent dark:bg-teal-600 text-white shadow-sm'
                  : 'text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-slate-100'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('waiting.tabWaitingDate', { count: waitingDateTotal })}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {isFollowUpTab ? (
            followUpTotal === 0 ? (
              <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2 my-2">
                <div className="w-12 h-12 rounded-2xl bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 mx-auto flex items-center justify-center">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="text-sm font-extrabold text-ink dark:text-slate-100">{t('waiting.emptyTitle')}</div>
                <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                  {t('waiting.emptyBody')}
                </p>
              </div>
            ) : (
              <>
                {/* Group 0: Replied — Manual Decision Required */}
                {replied.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-sage-text dark:text-emerald-300 min-w-0">
                        <MailCheck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{t('waiting.groupReplied')}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold tabular-nums shrink-0">
                        {replied.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">{replied.map(renderFollowUpCard)}</div>
                  </section>
                )}

                {/* Group 1: Due Now (72h+) */}
                {dueNow.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amberwarm-text dark:text-amber-300">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('waiting.groupDueNow')}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold tabular-nums">
                        {dueNow.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">{dueNow.map(renderFollowUpCard)}</div>
                  </section>
                )}

                {/* Group 2: Waiting (<72h) */}
                {within72h.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-ink-muted dark:text-slate-400">
                        <Hourglass className="w-3.5 h-3.5 shrink-0 text-tealsoft-text dark:text-teal-300" />
                        <span>{t('waiting.groupWaiting')}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums">
                        {within72h.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">{within72h.map(renderFollowUpCard)}</div>
                  </section>
                )}
              </>
            )
          ) : waitingDateTotal === 0 ? (
            <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 mx-auto flex items-center justify-center">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100">{t('waiting.emptyDateTitle')}</div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                {t('waiting.emptyDateBody')}
              </p>
            </div>
          ) : (
            <>
              {/* Group 1: Ready Now (Date Reached) */}
              {readyNow.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amberwarm-text dark:text-amber-300 min-w-0">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('waiting.groupReadyNow')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold tabular-nums shrink-0">
                      {readyNow.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">{readyNow.map(renderWaitingDateCard)}</div>
                </section>
              )}

              {/* Group 2: Upcoming by Date */}
              {upcoming.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-tealsoft-text dark:text-teal-300 min-w-0">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('waiting.groupUpcomingByDate')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold tabular-nums shrink-0">
                      {upcoming.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">{upcoming.map(renderWaitingDateCard)}</div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
