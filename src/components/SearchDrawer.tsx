import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderKanban,
  Hourglass,
  Inbox,
  Lock,
  Mail,
  MailCheck,
  Repeat,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import type {
  BrainParkItem,
  CompletedHistoryItem,
  GroupedCompletedHistory,
  KineticSnapshot,
  TaskItem,
  WaitingType,
} from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import {
  formatWaitingShortDate,
  getActiveWaitingItems,
  getAutopilotNotes,
  getAutopilotTitle,
  getCompletedDisplayTitle,
  getPriceWatchItemName,
  getPriceWatchNotes,
  getProjectOutcome,
  getProjectTitle,
  getTaskTitle,
  getWaitingDisplaySubject,
  getWaitingGmailUrl,
  resolveWaitingThreadUrl,
} from '../lib/sheetsApi';
import {
  searchSnapshot,
  type SearchCategory,
  type SearchResultItem,
} from '../lib/search';

interface SearchDrawerProps {
  open: boolean;
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  activeWaiting: ReturnType<typeof getActiveWaitingItems>;
  activeBrainPark: BrainParkItem[];
  rawEnergyPct: number;
  pinnedTaskId: string | null;
  onClose: () => void;
  onJumpToTask: (task: TaskItem) => void;
  onOpenWaiting: (tab?: WaitingType) => void;
  onOpenGatekeeper: () => void;
  onOpenAutopilot: () => void;
  onReopenCompleted: (item: CompletedHistoryItem) => void;
  onToast: (msg: string) => void;
}

const CHIPS: { id: SearchCategory; labelKey: string }[] = [
  { id: 'all', labelKey: 'search.chipAll' },
  { id: 'active', labelKey: 'search.chipActive' },
  { id: 'waiting', labelKey: 'search.chipWaiting' },
  { id: 'brainPark', labelKey: 'search.chipBrainPark' },
  { id: 'projects', labelKey: 'search.chipProjects' },
  { id: 'autopilot', labelKey: 'search.chipAutopilot' },
  { id: 'done', labelKey: 'search.chipDone' },
];

export const SearchDrawer: React.FC<SearchDrawerProps> = ({
  open,
  snapshot,
  completedHistory,
  activeWaiting,
  activeBrainPark,
  rawEnergyPct,
  pinnedTaskId,
  onClose,
  onJumpToTask,
  onOpenWaiting,
  onOpenGatekeeper,
  onOpenAutopilot,
  onReopenCompleted,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SearchCategory>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
    prevOpenRef.current = open;
  }, [open]);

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
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const searchResult = useMemo(
    () =>
      searchSnapshot({
        snapshot,
        completedHistory,
        activeWaiting,
        activeBrainPark,
        rawEnergyPct,
        pinnedTaskId,
        query,
        category,
        lang,
      }),
    [
      snapshot,
      completedHistory,
      activeWaiting,
      activeBrainPark,
      rawEnergyPct,
      pinnedTaskId,
      query,
      category,
      lang,
    ],
  );

  if (!open) return null;

  const hasQuery = query.trim().length > 0;

  const handleCopyBrainPark = async (key: string, text: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1600);
      onToast(t('common.copied'));
    }
  };

  const renderProjectStatusLabel = (status: string) => {
    const upper = status.toUpperCase();
    if (
      upper === 'ACTIVE' ||
      upper === 'PARKED' ||
      upper === 'SIMPLIFIED' ||
      upper === 'COMPLETED' ||
      upper === 'AUTOPILOT' ||
      upper === 'GRADUATED'
    ) {
      return t(`search.projectStatus.${upper}`);
    }
    return status;
  };

  const renderResult = (res: SearchResultItem) => {
    if (res.kind === 'task') {
      const { task, shieldState, matchedKitSnippet } = res;
      const isEnergyShielded = shieldState === 'energy';
      const isCapShielded = shieldState === 'cap';
      return (
        <article
          key={res.key}
          className={`rounded-2xl border p-3.5 space-y-2 ${
            isEnergyShielded
              ? 'bg-amberwarm-bg/25 dark:bg-amber-950/30 border-amberwarm-border/70 dark:border-amber-800/60'
              : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {isEnergyShielded ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold">
                <Shield className="w-3 h-3 shrink-0" />
                <span>{t('search.statusShieldedEnergy', { energy: task.energy })}</span>
              </span>
            ) : isCapShielded ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-[10px] font-bold">
                <Shield className="w-3 h-3 shrink-0" />
                <span>{t('search.statusShieldedCap')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                <Zap className="w-3 h-3 shrink-0" />
                <span>{t('search.statusActive', { energy: task.energy })}</span>
              </span>
            )}
            {task.context && (
              <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
                {task.context}
              </span>
            )}
            {task.project_code && task.project_code.toUpperCase() !== 'NONE' && (
              <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
                {task.project_code}
              </span>
            )}
          </div>

          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {getTaskTitle(task, lang)}
          </h3>

          {matchedKitSnippet && (
            <div className="flex items-start gap-1.5 rounded-xl bg-tealsoft-bg/60 dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 px-2.5 py-1.5 text-[11px] text-tealsoft-text dark:text-teal-300">
              <Lock className="w-3 h-3 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">
                <strong className="font-bold">{t('search.kitMatchLabel')}: </strong>
                {matchedKitSnippet}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onJumpToTask(task);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-accent dark:bg-teal-600 hover:bg-accent-hover dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>{t('search.actionExecute')}</span>
            </button>
          </div>
        </article>
      );
    }

    if (res.kind === 'waiting') {
      const { item, timing, waitType, dateTiming } = res.entry;
      const isDateBound = waitType === 'WAITING_DATE';
      const isReplied = !isDateBound && item.status === 'REPLIED';
      const isDateReached = isDateBound && Boolean(dateTiming?.isDateReached);
      const shortDate =
        isDateBound && dateTiming?.waitUntilDate
          ? formatWaitingShortDate(dateTiming.waitUntilDate, lang)
          : '';
      const hasDirectThread = Boolean(resolveWaitingThreadUrl(item.thread_ref));
      const gmailUrl = getWaitingGmailUrl(item);

      return (
        <article
          key={res.key}
          className={`rounded-2xl border p-3.5 space-y-2 ${
            isReplied
              ? 'bg-sage-bg/35 dark:bg-emerald-950/30 border-sage-border dark:border-emerald-800/60'
              : timing.isOverdue72h || isDateReached
                ? 'bg-amberwarm-bg/30 dark:bg-amber-950/30 border-amberwarm-border dark:border-amber-800/60'
                : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {isDateBound ? (
              isDateReached ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold">
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  <span>
                    {shortDate
                      ? t('search.statusWaitingReadyDate', { date: shortDate })
                      : t('waiting.readyNowBadge')}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold">
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  <span>
                    {shortDate
                      ? t('search.statusWaitingDate', { date: shortDate })
                      : t('search.statusWaiting')}
                  </span>
                </span>
              )
            ) : isReplied ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                <MailCheck className="w-3 h-3 shrink-0" />
                <span>{t('search.statusReplied')}</span>
              </span>
            ) : timing.isOverdue72h ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>{t('search.statusDue72h')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold">
                <Hourglass className="w-3 h-3 shrink-0" />
                <span>{t('search.statusFollowUp72h')}</span>
              </span>
            )}
            {item.recipient && (
              <span className="text-[11px] font-semibold text-ink-muted dark:text-slate-400 truncate max-w-full">
                {item.recipient}
              </span>
            )}
          </div>

          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {getWaitingDisplaySubject(item, lang)}
          </h3>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
            {(!isDateBound || hasDirectThread) && (
              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-accent dark:text-teal-400 text-xs font-bold flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>{t('search.actionOpenGmail')}</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWaiting(isDateBound ? 'WAITING_DATE' : 'FOLLOW_UP');
              }}
              className="min-h-[40px] px-3 rounded-xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold flex items-center gap-1.5"
            >
              <span>
                {isDateBound ? t('search.actionOpenWaitingDate') : t('search.actionOpenFollowUp')}
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </article>
      );
    }

    if (res.kind === 'brainPark') {
      const { item } = res;
      const isCopied = copiedKey === res.key;
      return (
        <article
          key={res.key}
          className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold">
                <Inbox className="w-3 h-3 shrink-0" />
                <span>{t('search.statusBrainPark')}</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-bold text-ink-soft dark:text-slate-400 uppercase">
                {item.lang_detected}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyBrainPark(res.key, item.raw_text)}
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 shrink-0 transition-colors ${
                isCopied
                  ? 'bg-sage-bg dark:bg-emerald-950/45 border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300'
                  : 'bg-surface dark:bg-slate-900 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 hover:text-accent dark:hover:text-teal-400 hover:border-accent/40 dark:hover:border-teal-500/50'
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
          <p className="text-sm text-ink dark:text-slate-100 leading-relaxed break-words whitespace-pre-wrap">
            {item.raw_text}
          </p>
        </article>
      );
    }

    if (res.kind === 'project') {
      const { project } = res;
      const outcome = getProjectOutcome(project, lang);
      return (
        <article
          key={res.key}
          className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigosoft-bg dark:bg-indigo-950/45 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-[10px] font-bold">
              <FolderKanban className="w-3 h-3 shrink-0" />
              <span>{renderProjectStatusLabel(project.status)}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
              {project.code}
            </span>
            {project.domain && (
              <span className="text-[10px] font-bold uppercase text-ink-soft dark:text-slate-400">
                {project.domain}
              </span>
            )}
          </div>
          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {getProjectTitle(project, lang)}
          </h3>
          {outcome && (
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug break-words">{outcome}</p>
          )}
          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGatekeeper();
              }}
              className="min-h-[38px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              <span>{t('search.actionGatekeeper')}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-accent dark:text-teal-400" />
            </button>
          </div>
        </article>
      );
    }

    if (res.kind === 'autopilot') {
      const { item } = res;
      const notes = getAutopilotNotes(item, lang);
      return (
        <article
          key={res.key}
          className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-[10px] font-bold">
              <Repeat className="w-3 h-3 shrink-0" />
              <span>{t('search.statusAutopilot')}</span>
            </span>
            {item.category && (
              <span className="text-[10px] font-bold uppercase text-ink-soft dark:text-slate-400">
                {item.category}
              </span>
            )}
          </div>
          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {getAutopilotTitle(item, lang)}
          </h3>
          {notes && (
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug break-words">{notes}</p>
          )}
          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAutopilot();
              }}
              className="min-h-[38px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              <span>{t('search.actionAutopilot')}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-accent dark:text-teal-400" />
            </button>
          </div>
        </article>
      );
    }

    if (res.kind === 'priceWatch') {
      const { item } = res;
      const notes = getPriceWatchNotes(item, lang);
      return (
        <article
          key={res.key}
          className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold">
              <Tag className="w-3 h-3 shrink-0" />
              <span>{t('search.statusPriceWatch')}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
              {item.status}
            </span>
          </div>
          <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">
            {getPriceWatchItemName(item, lang)}
          </h3>
          {notes && (
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug break-words">{notes}</p>
          )}
          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAutopilot();
              }}
              className="min-h-[38px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              <span>{t('search.actionAutopilot')}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-accent dark:text-teal-400" />
            </button>
          </div>
        </article>
      );
    }

    // Completed item
    const { item } = res;
    const title =
      item.isDemoNote && item.taskId
        ? t(`wellness.demoNotes.${item.taskId}`)
        : getCompletedDisplayTitle(item, lang);
    return (
      <article
        key={res.key}
        className="rounded-2xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-3.5 space-y-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-bg dark:bg-emerald-950/45 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{t('search.statusDone')}</span>
              </span>
              {item.projectCode && (
                <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-[10px] font-semibold text-ink-muted dark:text-slate-300">
                  {item.projectCode}
                </span>
              )}
            </div>
            <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug break-words">{title}</h3>
          </div>

          <button
            type="button"
            onClick={() => onReopenCompleted(item)}
            className="shrink-0 min-h-[40px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:border-accent/40 dark:hover:border-teal-500/50 hover:text-accent dark:hover:text-teal-400 text-ink dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{item.canReopenTask ? t('completed.reopenBtn') : t('completed.undoBtn')}</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('search.title')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-ink/40 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full max-w-lg bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Drawer Header + Input */}
        <div className="px-4 pt-3.5 pb-3 border-b border-hairline dark:border-slate-800 space-y-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-ink-soft dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search.placeholder')}
                aria-label={t('search.title')}
                className="w-full min-h-[44px] pl-9 pr-9 rounded-2xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-950 text-sm text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/25 dark:focus:ring-teal-500/30 focus:border-accent dark:focus:border-teal-500"
              />
              {hasQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label={t('search.clearAria')}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-ink-soft dark:text-slate-400 hover:text-ink dark:hover:text-slate-100 absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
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

          {/* Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
            {CHIPS.map((chip) => {
              const active = category === chip.id;
              const count = searchResult.counts[chip.id];
              const showCount = hasQuery || (active && !searchResult.isIdleEmpty);
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setCategory(chip.id)}
                  aria-pressed={active}
                  className={`min-h-[36px] px-3 rounded-full border text-[11px] font-bold flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-accent dark:bg-teal-600 border-accent dark:border-teal-600 text-white shadow-sm'
                      : 'bg-canvas dark:bg-slate-800/70 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 hover:text-ink dark:hover:text-slate-100'
                  }`}
                >
                  <span>{t(chip.labelKey)}</span>
                  {showCount && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                        active ? 'bg-white/20 text-white' : 'bg-surface dark:bg-slate-900 text-ink-soft dark:text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Results / Calm Empty State */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {searchResult.isIdleEmpty ? (
            <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-tealsoft-bg dark:bg-teal-950/45 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 mx-auto flex items-center justify-center">
                <Search className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100">{t('search.idleTitle')}</div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                {t('search.idleBody')}
              </p>
            </div>
          ) : searchResult.items.length === 0 ? (
            <div className="rounded-3xl bg-canvas dark:bg-slate-800/60 border border-hairline dark:border-slate-800 p-6 text-center space-y-2 my-2">
              <div className="w-12 h-12 rounded-2xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-ink-soft dark:text-slate-400 mx-auto flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="text-sm font-extrabold text-ink dark:text-slate-100">{t('search.noResultsTitle')}</div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                {t('search.noResultsBody')}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-0.5 text-[11px] font-semibold text-ink-soft dark:text-slate-400 tabular-nums">
                <span>
                  {searchResult.items.length === 1
                    ? t('search.resultCountSingle')
                    : t('search.resultCountPlural', { count: searchResult.items.length })}
                </span>
                <span className="hidden sm:inline">⌘K / Esc</span>
              </div>
              <div className="space-y-2.5">{searchResult.items.map(renderResult)}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
