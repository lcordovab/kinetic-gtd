import React, { useState, useEffect, useRef } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  Inbox,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { BrainParkItem, Lang } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import { parseBrainParkTimestamp } from '../lib/sheetsApi';

interface BrainParkDrawerProps {
  open: boolean;
  items: BrainParkItem[];
  onClose: () => void;
  onEditItem: (item: BrainParkItem, nextText: string) => void;
  onDeleteItem: (item: BrainParkItem) => void;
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
          className="text-accent dark:text-teal-400 underline decoration-accent/40 dark:decoration-teal-400/50 underline-offset-2 hover:text-accent-hover dark:hover:text-teal-300 break-all"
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
  onEditItem,
  onDeleteItem,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const timerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingKey(null);
      setEditDraft('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingKey !== null) {
          setEditingKey(null);
          setEditDraft('');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, editingKey]);

  useEffect(() => {
    if (editingKey !== null && textareaRef.current) {
      const el = textareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editingKey]);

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

  const startEditing = (key: string, currentText: string) => {
    setEditingKey(key);
    setEditDraft(currentText);
  };

  const cancelEditing = () => {
    setEditingKey(null);
    setEditDraft('');
  };

  const saveEditing = (item: BrainParkItem) => {
    const cleaned = editDraft.trim();
    if (!cleaned) return;
    onEditItem(item, cleaned);
    setEditingKey(null);
    setEditDraft('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('brainPark.drawerTitle')}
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
              <div className="w-8 h-8 rounded-xl bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                <Inbox className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-ink dark:text-slate-100 leading-tight truncate">
                    {t('brainPark.drawerTitle')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[11px] font-bold tabular-nums shrink-0">
                    {items.length}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted dark:text-slate-400 leading-snug mt-0.5 break-words">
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
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-slate-100 hover:bg-canvas dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Copy All for Gemini Action */}
        {items.length > 0 && (
          <div className="px-4 py-2.5 bg-canvas/70 dark:bg-slate-950/50 border-b border-hairline dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={handleCopyAll}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold leading-snug text-center flex items-center justify-center gap-2 transition-colors shadow-sm"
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
            <div className="rounded-3xl bg-canvas dark:bg-slate-800/50 border border-hairline dark:border-slate-700 p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 mx-auto flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100">
                {t('brainPark.emptyTitle')}
              </div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                {t('brainPark.emptyBody')}
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const itemKey = item.id ? `id:${item.id}` : `${item.timestamp}-${idx}`;
              const isCopied = copiedKey === itemKey;
              const isEditing = editingKey === itemKey;
              return (
                <article
                  key={itemKey}
                  className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-700 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/60 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold uppercase tracking-wide shrink-0">
                        {item.lang_detected}
                      </span>
                      <span className="text-[11px] font-medium text-ink-muted dark:text-slate-400 tabular-nums truncate">
                        {formatCompactTimestamp(item.timestamp, lang, t)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyItem(itemKey, item.raw_text)}
                        aria-label={t('common.copy')}
                        title={t('common.copy')}
                        className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                          isCopied
                            ? 'bg-sage-bg border-sage-border text-sage-text dark:bg-emerald-950/60 dark:border-emerald-800/60 dark:text-emerald-300'
                            : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 hover:text-accent dark:hover:text-teal-400 hover:border-accent/40 dark:hover:border-teal-600'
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

                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            cancelEditing();
                          } else {
                            startEditing(itemKey, item.raw_text);
                          }
                        }}
                        aria-label={t('brainPark.editAria')}
                        title={t('common.edit')}
                        className={`min-w-[36px] min-h-[36px] px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 shrink-0 transition-colors ${
                          isEditing
                            ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text dark:bg-teal-950/60 dark:border-teal-700 dark:text-teal-300'
                            : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 hover:text-accent dark:hover:text-teal-400 hover:border-accent/40 dark:hover:border-teal-600'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden sm:inline">{t('common.edit')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) cancelEditing();
                          onDeleteItem(item);
                        }}
                        aria-label={t('brainPark.deleteAria')}
                        title={t('common.delete')}
                        className="min-w-[36px] min-h-[36px] px-2 rounded-xl border bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 hover:text-amberwarm-text hover:bg-amberwarm-bg hover:border-amberwarm-border dark:hover:text-rose-300 dark:hover:bg-rose-950/50 dark:hover:border-rose-800/60 text-[11px] font-bold flex items-center justify-center gap-1 shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden sm:inline">{t('common.delete')}</span>
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2 pt-0.5">
                      <textarea
                        ref={textareaRef}
                        rows={3}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        placeholder={t('brainPark.editPlaceholder')}
                        aria-label={t('brainPark.editAria')}
                        className="w-full px-3 py-2 rounded-xl border border-hairline dark:border-slate-600 bg-surface dark:bg-slate-950 text-sm text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/30 dark:focus:ring-teal-500/30 focus:border-accent dark:focus:border-teal-500 resize-y"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="min-h-[40px] rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink-muted dark:text-slate-300 hover:text-ink dark:hover:text-slate-100"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={!editDraft.trim()}
                          onClick={() => saveEditing(item)}
                          className="min-h-[40px] rounded-xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold"
                        >
                          {t('common.save')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-ink dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                      {renderLinkedText(item.raw_text)}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
