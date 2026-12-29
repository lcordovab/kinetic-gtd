import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Hourglass,
  Link2,
  Mail,
  MailCheck,
  RotateCw,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { Lang, NormalizedWaitingEntry, WaitingForItem } from '../types/gtd';
import { translateForLang, useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import {
  getWaitingDisplaySubject,
  getWaitingGmailUrl,
  resolveWaitingThreadUrl,
} from '../lib/sheetsApi';

interface WaitingForDrawerProps {
  open: boolean;
  replied: NormalizedWaitingEntry[];
  dueNow: NormalizedWaitingEntry[];
  waitingSoon: NormalizedWaitingEntry[];
  onClose: () => void;
  onNudge: (item: WaitingForItem) => void;
  onGotReply: (item: WaitingForItem) => void;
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
  replied,
  dueNow,
  waitingSoon,
  onClose,
  onNudge,
  onGotReply,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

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

  const totalCount = replied.length + dueNow.length + waitingSoon.length;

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

  const renderCard = (entry: NormalizedWaitingEntry) => {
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
            ? 'bg-sage-bg/40 border-sage-border'
            : timing.isOverdue72h
              ? 'bg-amberwarm-bg/35 border-amberwarm-border'
              : 'bg-canvas border-hairline'
        }`}
      >
        {/* Top metadata row: recipient + language + nudge count */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <User className="w-3.5 h-3.5 text-ink-soft shrink-0" />
            <span className="text-xs font-bold text-ink truncate">
              {item.recipient || t('waiting.recipientFallback')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold uppercase tracking-wide">
              {targetLang}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${
                item.nudge_count > 0
                  ? 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text'
                  : 'bg-surface border-hairline text-ink-muted'
              }`}
            >
              {nudgeLabel}
            </span>
          </div>
        </div>

        {/* Subject & Context */}
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-ink leading-snug break-words">
            {displaySubject}
          </h3>
          {(item.context || item.thread_ref || item.draft_created === 'YES') && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
              {item.context && (
                <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline font-semibold">
                  {item.context}
                </span>
              )}
              {item.draft_created === 'YES' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text font-semibold">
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
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface border border-hairline text-accent hover:text-accent-hover font-semibold max-w-full truncate"
                  >
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{t('waiting.threadLink')}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface border border-hairline text-ink-soft font-medium max-w-[180px] truncate">
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.thread_ref}</span>
                  </span>
                );
              })()}
            </div>
          )}
          {item.notes && (
            <p className="text-xs text-ink-muted leading-relaxed break-words">{item.notes}</p>
          )}
        </div>

        {/* Status / Elapsed & 72h Countdown Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[11px] tabular-nums">
          <span className="inline-flex items-center gap-1 font-medium text-ink-muted">
            <Clock className="w-3.5 h-3.5 shrink-0 text-ink-soft" />
            <span>{t('waiting.elapsedLabel', { time: elapsedLabel })}</span>
          </span>

          {isReplied ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text font-bold max-w-full">
              <MailCheck className="w-3 h-3 shrink-0" />
              <span className="truncate">{t('waiting.repliedPill')}</span>
            </span>
          ) : timing.isOverdue72h ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text font-bold">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>
                {timing.overdueHours >= 1
                  ? t('waiting.overdueBy', { time: overdueLabel })
                  : t('waiting.dueNowBadge')}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text font-bold">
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
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-accent hover:bg-accent-hover border border-accent text-white shadow-sm text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>{t('waiting.openGmailBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
            </a>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNudge(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-surface border border-hairline hover:border-accent/40 text-ink text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0 text-amberwarm-text" />
                <span className="truncate">{t('waiting.nudgeBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => onGotReply(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-sage-bg border border-sage-border hover:bg-sage-border/50 text-sage-text text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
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
                  ? 'bg-sage-bg border-sage-border text-sage-text'
                  : timing.isOverdue72h
                    ? 'bg-accent hover:bg-accent-hover border-accent text-white shadow-sm'
                    : 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text hover:bg-tealsoft-border/40'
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
                className="min-h-[44px] px-2.5 rounded-xl bg-surface border border-hairline hover:border-accent/40 text-ink text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0 text-amberwarm-text" />
                <span className="truncate">{t('waiting.nudgeBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => onGotReply(item)}
                className="min-h-[44px] px-2.5 rounded-xl bg-sage-bg border border-sage-border hover:bg-sage-border/50 text-sage-text text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('waiting.drawerTitle')}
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
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                  replied.length > 0
                    ? 'bg-sage-bg border-sage-border text-sage-text'
                    : dueNow.length > 0
                      ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
                      : 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
                }`}
              >
                {replied.length > 0 ? (
                  <MailCheck className="w-4 h-4" />
                ) : (
                  <Mail className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-base font-extrabold text-ink leading-tight">
                    {t('waiting.drawerTitle')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[11px] font-bold tabular-nums shrink-0">
                    {t('waiting.waitBadge', { count: totalCount })}
                  </span>
                  {replied.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[11px] font-bold tabular-nums shrink-0">
                      {t('waiting.repliedBadge', { count: replied.length })}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 ${
                      dueNow.length > 0
                        ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
                        : 'bg-canvas border-hairline text-ink-soft'
                    }`}
                  >
                    {t('waiting.dueBadge', { count: dueNow.length })}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted leading-snug mt-0.5 break-words">
                  {totalCount === 0
                    ? t('waiting.drawerSubtitleEmpty')
                    : replied.length > 0
                      ? t('waiting.drawerSubtitleReplied', {
                          replied: replied.length,
                          total: totalCount,
                        })
                      : dueNow.length > 0
                        ? t('waiting.drawerSubtitleDue', { due: dueNow.length, total: totalCount })
                        : t('waiting.drawerSubtitleCalm', { total: totalCount })}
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

        {/* Grouped Waiting Items */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {totalCount === 0 ? (
            <div className="rounded-3xl bg-canvas border border-hairline p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-sage-bg border border-sage-border text-sage-text mx-auto flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink">{t('waiting.emptyTitle')}</div>
              <p className="text-xs text-ink-muted leading-relaxed max-w-xs mx-auto">
                {t('waiting.emptyBody')}
              </p>
            </div>
          ) : (
            <>
              {/* Group 0: Replied — Manual Decision Required */}
              {replied.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-sage-text min-w-0">
                      <MailCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('waiting.groupReplied')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-bold tabular-nums shrink-0">
                      {replied.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">{replied.map(renderCard)}</div>
                </section>
              )}

              {/* Group 1: Due Now (72h+) */}
              {dueNow.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amberwarm-text">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('waiting.groupDueNow')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-bold tabular-nums">
                      {dueNow.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">{dueNow.map(renderCard)}</div>
                </section>
              )}

              {/* Group 2: Waiting (<72h) */}
              {waitingSoon.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-ink-muted">
                      <Hourglass className="w-3.5 h-3.5 shrink-0 text-tealsoft-text" />
                      <span>{t('waiting.groupWaiting')}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold tabular-nums">
                      {waitingSoon.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">{waitingSoon.map(renderCard)}</div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
