import React, { useState, useEffect } from 'react';
import {
  Check,
  Clock,
  Copy,
  Edit3,
  Globe,
  PauseCircle,
  PinOff,
  Plus,
  Trash2,
  Lock,
  ChevronDown,
  ChevronUp,
  Anchor,
  AlertTriangle,
} from 'lucide-react';
import type { KitField, Lang, TaskItem } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { getTaskAnchor, getTaskSilentDecay, getTaskTitle } from '../lib/sheetsApi';
import { copyText } from '../lib/clipboard';

const LANG_ORDER: Lang[] = ['EN', 'IT', 'ES', 'PT'];

interface TaskCardProps {
  task: TaskItem;
  isHero?: boolean;
  isPinned?: boolean;
  defaultKitOpen?: boolean;
  coreLocked?: boolean;
  onGoToCore?: () => void;
  onUnpin?: () => void;
  onComplete: (task: TaskItem) => void;
  onWait: (task: TaskItem) => void;
  onUpdateKit: (task: TaskItem, fields: KitField[]) => void;
  onToast: (msg: string) => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  isHero = false,
  isPinned = false,
  defaultKitOpen = false,
  coreLocked = false,
  onGoToCore,
  onUnpin,
  onComplete,
  onWait,
  onUpdateKit,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [cardLang, setCardLang] = useState<Lang>(lang);
  const [kitOpen, setKitOpen] = useState(defaultKitOpen || isHero);
  const [editing, setEditing] = useState(false);
  const [draftFields, setDraftFields] = useState<KitField[]>(task.kit_fields);
  const [copiedIdx, setCopiedIdx] = useState<number | 'all' | null>(null);

  useEffect(() => {
    setCardLang(lang);
  }, [lang]);

  useEffect(() => {
    if (defaultKitOpen) setKitOpen(true);
  }, [defaultKitOpen]);

  useEffect(() => {
    setDraftFields(task.kit_fields);
  }, [task.kit_fields]);

  const cycleCardLang = () => {
    const next = LANG_ORDER[(LANG_ORDER.indexOf(cardLang) + 1) % LANG_ORDER.length];
    setCardLang(next);
  };

  const handleCopyField = async (idx: number, val: string) => {
    const ok = await copyText(val);
    if (ok) {
      setCopiedIdx(idx);
      onToast(t('common.copied'));
      setTimeout(() => setCopiedIdx(null), 1600);
    }
  };

  const handleCopyAll = async () => {
    const all = task.kit_fields.map((f) => `${f.label}: ${f.val}`).join('\n');
    const ok = await copyText(all);
    if (ok) {
      setCopiedIdx('all');
      onToast(t('common.copiedAll'));
      setTimeout(() => setCopiedIdx(null), 1600);
    }
  };

  const handleSaveKit = () => {
    onUpdateKit(task, draftFields);
    setEditing(false);
    onToast(t('common.save'));
  };

  const title = getTaskTitle(task, cardLang);
  const isHighDecay = task.decay >= 4;

  return (
    <article
      className={`rounded-3xl border bg-surface p-4 space-y-3 transition-shadow ${
        isHero
          ? 'border-accent/40 shadow-md ring-1 ring-accent/10'
          : 'border-hairline shadow-sm'
      }`}
    >
      {/* Top badges row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
              isHero
                ? 'bg-accent text-white'
                : 'bg-tealsoft-bg text-tealsoft-text border border-tealsoft-border'
            }`}
          >
            {isHero ? t('execute.heroBadge') : t('execute.secondaryBadge')}
          </span>
          {isPinned && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigosoft-bg text-indigosoft-text border border-indigosoft-border text-[10px] font-bold">
              {t('execute.pinnedBadge')}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full bg-canvas border border-hairline text-[10px] font-semibold text-ink-muted">
            @{task.energy}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-canvas border border-hairline text-[10px] font-semibold text-ink-muted tabular-nums">
            <Clock className="w-3 h-3" />
            {t('common.minutesShort', { mins: task.time_mins })}
          </span>
          {coreLocked && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amberwarm-bg text-amberwarm-text border border-amberwarm-border text-[10px] font-bold">
              <Lock className="w-3 h-3 shrink-0" />
              {task.project_code} · {t('coreGate.projectLockedPill')}
            </span>
          )}
          {task.burn_rate_eur_wk > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-[10px] font-bold text-amberwarm-text tabular-nums">
              {t('common.eurWeek', { amount: task.burn_rate_eur_wk })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isPinned && onUnpin && (
            <button
              type="button"
              onClick={onUnpin}
              title={t('execute.unpin')}
              aria-label={t('execute.unpin')}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-canvas border border-hairline text-ink-muted flex items-center justify-center"
            >
              <PinOff className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={cycleCardLang}
            title={t('execute.cycleLangTitle')}
            aria-label={t('execute.cycleLangTitle')}
            className="min-w-[44px] min-h-[44px] px-2 rounded-xl bg-canvas border border-hairline text-ink-muted hover:text-accent flex items-center justify-center gap-1 text-[10px] font-bold"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{cardLang}</span>
          </button>
        </div>
      </div>

      {/* Title */}
      <h3 className={`font-extrabold text-ink leading-snug break-words ${isHero ? 'text-lg' : 'text-base'}`}>
        {title}
      </h3>

      {/* Cost of Waiting / Unpaid Weight */}
      {(() => {
        const cleanedSilentDecay = getTaskSilentDecay(task, cardLang)
          .replace(
            /^(unpaid weight|cost of waiting|peso sospeso|costo dell['’]attesa|pendiente que pesa|costo de esperar|pendência que pesa|custo de esperar)\s*:\s*/i,
            '',
          )
          .trim();
        if (!cleanedSilentDecay) return null;
        return (
          <div
            className={`rounded-2xl p-3 border text-xs leading-relaxed flex items-start gap-2 ${
              isHighDecay
                ? 'bg-amberwarm-bg/70 border-amberwarm-border text-amberwarm-text'
                : 'bg-canvas border-hairline text-ink-muted'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="font-bold">
                {isHighDecay ? t('terms.unpaidWeight') : t('terms.costOfWaiting')}:{' '}
              </span>
              <span>{cleanedSilentDecay}</span>
            </div>
          </div>
        );
      })()}

      {/* Long-Horizon Anchor */}
      {(() => {
        const anchorText = getTaskAnchor(task, cardLang);
        if (!anchorText) return null;
        return (
          <div className="flex items-start gap-2 text-xs text-sage-text bg-sage-bg/60 border border-sage-border rounded-2xl px-3 py-2">
            <Anchor className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="font-bold">{t('execute.anchorLabel')}: </span>
              <span>{anchorText}</span>
            </div>
          </div>
        );
      })()}

      {/* Copy-Paste Kit (locked to kit_lang) */}
      <div className="rounded-2xl border border-hairline bg-canvas overflow-hidden">
        <button
          type="button"
          onClick={() => setKitOpen((o) => !o)}
          className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <Lock className="w-3.5 h-3.5 text-tealsoft-text shrink-0" />
            <span className="text-xs font-bold text-ink">{t('execute.kitTitle')}</span>
            <span className="px-2 py-0.5 rounded-full bg-tealsoft-bg border border-tealsoft-border text-[10px] font-bold text-tealsoft-text">
              {t('execute.kitLocked', { lang: task.kit_lang })}
            </span>
          </div>
          {kitOpen ? (
            <ChevronUp className="w-4 h-4 text-ink-soft shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-ink-soft shrink-0" />
          )}
        </button>

        {kitOpen && (
          <div className="px-3 pb-3 pt-1 space-y-2 border-t border-hairline">
            {!editing ? (
              <>
                {task.kit_fields.length === 0 ? (
                  <p className="text-xs text-ink-soft py-1">{t('execute.kitEmpty')}</p>
                ) : (
                  <div className="space-y-2">
                    {task.kit_fields.map((field, idx) => (
                      <div
                        key={`${field.label}-${idx}`}
                        className="flex items-start justify-between gap-2 bg-surface border border-hairline rounded-xl p-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-bold text-ink-soft uppercase tracking-wide">
                            {field.label}
                          </div>
                          <div className="text-xs text-ink font-medium break-words whitespace-pre-wrap mt-0.5">
                            {field.val}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyField(idx, field.val)}
                          aria-label={`${t('common.copy')} ${field.label}`}
                          className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                            copiedIdx === idx
                              ? 'bg-sage-bg border-sage-border text-sage-text'
                              : 'bg-canvas border-hairline text-ink-muted hover:text-accent'
                          }`}
                        >
                          {copiedIdx === idx ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {task.kit_fields.length > 0 && (
                    <button
                      type="button"
                      onClick={handleCopyAll}
                      className="flex-1 min-h-[44px] rounded-xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      {copiedIdx === 'all' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          {t('common.copiedAll')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          {t('common.copyAll')}
                        </>
                      )}
                    </button>
                  )}
                  {!coreLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftFields(
                          task.kit_fields.length > 0
                            ? task.kit_fields.map((f) => ({ ...f }))
                            : [{ label: '', val: '' }],
                        );
                        setEditing(true);
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-surface border border-hairline text-ink-muted text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {t('execute.kitEdit')}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-2 pt-1">
                {draftFields.map((field, idx) => (
                  <div key={idx} className="space-y-1.5 bg-surface border border-hairline rounded-xl p-2.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={field.label}
                        placeholder={t('execute.kitFieldLabel')}
                        onChange={(e) => {
                          const next = [...draftFields];
                          next[idx] = { ...next[idx], label: e.target.value };
                          setDraftFields(next);
                        }}
                        className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-lg border border-hairline bg-canvas text-xs text-ink"
                      />
                      <button
                        type="button"
                        aria-label={t('common.remove')}
                        onClick={() => setDraftFields(draftFields.filter((_, i) => i !== idx))}
                        className="min-w-[40px] min-h-[40px] rounded-lg border border-hairline text-ink-soft flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={field.val}
                      placeholder={t('execute.kitFieldValue')}
                      onChange={(e) => {
                        const next = [...draftFields];
                        next[idx] = { ...next[idx], val: e.target.value };
                        setDraftFields(next);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-hairline bg-canvas text-xs text-ink resize-y"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => setDraftFields([...draftFields, { label: '', val: '' }])}
                  className="w-full min-h-[40px] rounded-xl border border-dashed border-hairline text-xs font-semibold text-ink-muted flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('execute.kitAddField')}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="min-h-[44px] rounded-xl bg-surface border border-hairline text-xs font-semibold text-ink-muted"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveKit}
                    className="min-h-[44px] rounded-xl bg-accent text-white text-xs font-bold"
                  >
                    {t('execute.kitSave')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      {coreLocked ? (
        <div className="pt-1 flex items-center justify-between gap-2 rounded-2xl bg-amberwarm-bg/70 border border-amberwarm-border px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amberwarm-text min-w-0">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="leading-snug">{t('coreGate.taskLockedHint')}</span>
          </div>
          {onGoToCore && (
            <button
              type="button"
              onClick={onGoToCore}
              className="shrink-0 min-h-[38px] px-3 rounded-xl bg-accent text-white text-[11px] font-bold whitespace-nowrap"
            >
              {t('coreGate.goToCoreBtn')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onComplete(task)}
            className="min-h-[46px] rounded-2xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Check className="w-4 h-4" />
            {t('execute.completeBtn')}
          </button>
          <button
            type="button"
            onClick={() => onWait(task)}
            className="min-h-[46px] rounded-2xl bg-canvas border border-hairline hover:bg-surface text-ink-muted text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <PauseCircle className="w-4 h-4" />
            {t('execute.waitBtn')}
          </button>
        </div>
      )}
    </article>
  );
};
