import React, { useState, useEffect, useRef } from 'react';
import { Check, ClipboardList, Copy, ExternalLink, Inbox, Sparkles, X } from 'lucide-react';
import type { BrainParkItem, Lang } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import { parseBrainParkTimestamp } from '../lib/sheetsApi';

interface BrainParkDrawerProps {
  open: boolean;
  items: BrainParkItem[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

const DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

const URL_REGEX = /((?:https?:\/\/|www\.)[^\s<>"']+)/gi;

function splitTrailingPunctuation(rawUrl: string): { url: string; trailing: string } {
  let url = rawUrl;
  let trailing = '';

  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?"']/.test(last)) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')') {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes > opens) {
        trailing = last + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    if (last === ']') {
      const opens = (url.match(/\[/g) ?? []).length;
      const closes = (url.match(/\]/g) ?? []).length;
      if (closes > opens) {
        trailing = last + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { url, trailing };
}

function renderLinkedText(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  URL_REGEX.lastIndex = 0;
  while ((match = URL_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawMatch = match[0];
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const { url, trailing } = splitTrailingPunctuation(rawMatch);
    if (url.length > 0) {
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      nodes.push(
        <a
          key={`bp-link-${keyIdx++}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-hover break-all"
        >
          {url}
          <ExternalLink className="w-3 h-3 inline ml-0.5 -mt-0.5 align-baseline" aria-hidden="true" />
        </a>,
      );
    }
    if (trailing) {
      nodes.push(trailing);
    }
    lastIndex = start + rawMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [text];
}

function formatCompactTimestamp(
  timestamp: string,
  lang: Lang,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const ms = parseBrainParkTimestamp(timestamp);
  if (ms === 0) return t('brainPark.timeUnknown');

  const now = Date.now();
  const diffMs = now - ms;
  if (diffMs < 60_000) return t('brainPark.timeJustNow');
  if (diffMs < 3_600_000) {
    return t('brainPark.timeMinsAgo', { n: Math.max(1, Math.floor(diffMs / 60_000)) });
  }
  if (diffMs < 86_400_000) {
    return t('brainPark.timeHoursAgo', { n: Math.max(1, Math.floor(diffMs / 3_600_000)) });
  }

  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays === 1) return t('brainPark.timeYesterday');
  if (diffDays < 7) return t('brainPark.timeDaysAgo', { n: diffDays });

  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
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

export const BrainParkDrawer: React.FC<BrainParkDrawerProps> = ({
  open,
  items,
  onClose,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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

  const markCopied = (key: string, durationMs = 1600) => {
    setCopiedKey(key);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedKey(null), durationMs);
  };

  const handleCopyItem = async (key: string, rawText: string) => {
    const ok = await copyText(rawText);
    if (ok) {
      markCopied(key);
      onToast(t('common.copied'));
    }
  };

  const handleCopyAll = async () => {
    if (items.length === 0) return;
    const header = t('brainPark.mindSweepHeader', { count: items.length });
    const lines = items.map((item, idx) => {
      const ms = parseBrainParkTimestamp(item.timestamp);
      const dateStr = ms > 0 ? new Date(ms).toISOString().split('T')[0] : '';
      const meta = dateStr ? `${dateStr} | ${item.lang_detected}` : item.lang_detected;
      return `${idx + 1}. [${meta}] ${item.raw_text}`;
    });
    const ok = await copyText(`${header}\n${lines.join('\n')}`);
    if (ok) {
      markCopied('all', 1800);
      onToast(t('brainPark.copiedAllMindSweep'));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('brainPark.drawerTitle')}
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
              <div className="w-8 h-8 rounded-xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text flex items-center justify-center shrink-0 mt-0.5">
                <Inbox className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-ink leading-tight truncate">
                    {t('brainPark.drawerTitle')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[11px] font-bold tabular-nums shrink-0">
                    {items.length}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted leading-snug mt-0.5 break-words">
                  {items.length === 0
                    ? t('brainPark.drawerSubtitleEmpty')
                    : items.length === 1
                      ? t('brainPark.drawerSubtitleSingle')
                      : t('brainPark.drawerSubtitle', { count: items.length })}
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

        {/* Copy All for Gemini Action */}
        {items.length > 0 && (
          <div className="px-4 py-2.5 bg-canvas/70 border-b border-hairline shrink-0">
            <button
              type="button"
              onClick={handleCopyAll}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-accent hover:bg-accent-hover text-white text-xs font-bold leading-snug text-center flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {copiedKey === 'all' ? (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span className="min-w-0 break-words">{t('brainPark.copiedAllMindSweep')}</span>
                </>
              ) : (
                <>
                  <ClipboardList className="w-4 h-4 shrink-0" />
                  <span className="min-w-0 break-words">{t('brainPark.copyAllMindSweep')}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Parked Items List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {items.length === 0 ? (
            <div className="rounded-3xl bg-canvas border border-hairline p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text mx-auto flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink">{t('brainPark.emptyTitle')}</div>
              <p className="text-xs text-ink-muted leading-relaxed max-w-xs mx-auto">
                {t('brainPark.emptyBody')}
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const itemKey = `${item.timestamp}-${idx}`;
              const isCopied = copiedKey === itemKey;
              return (
                <article
                  key={itemKey}
                  className="rounded-2xl bg-canvas border border-hairline p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-[10px] font-bold uppercase tracking-wide shrink-0">
                        {item.lang_detected}
                      </span>
                      <span className="text-[11px] font-medium text-ink-muted tabular-nums truncate">
                        {formatCompactTimestamp(item.timestamp, lang, t)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyItem(itemKey, item.raw_text)}
                      aria-label={t('common.copy')}
                      className={`min-h-[36px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                        isCopied
                          ? 'bg-sage-bg border-sage-border text-sage-text'
                          : 'bg-surface border-hairline text-ink-muted hover:text-accent hover:border-accent/40'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('common.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('common.copy')}</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap break-words">
                    {renderLinkedText(item.raw_text)}
                  </p>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
