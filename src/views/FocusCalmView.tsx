import React, { useState, useEffect } from 'react';
import {
  Check,
  Copy,
  Heart,
  LifeBuoy,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Wind,
  Zap,
} from 'lucide-react';
import type { KineticSnapshot, LocalPrefs } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import { copyText } from '../lib/clipboard';
import { getActiveBrainParkItems } from '../lib/sheetsApi';

interface FocusCalmViewProps {
  snapshot: KineticSnapshot;
  prefs: LocalPrefs;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
  onLogWellness: (actionType: string, qualTag: string, pts: number, notes: string) => boolean | void;
  onJumpToELow: () => void;
  onToast: (msg: string) => void;
}

const FOCUS_SECS = 25 * 60;
const REST_SECS = 10 * 60;

export const FocusCalmView: React.FC<FocusCalmViewProps> = ({
  snapshot,
  prefs,
  onUpdatePrefs,
  onLogWellness,
  onJumpToELow,
  onToast,
}) => {
  const { t } = useI18n();

  // Pomodoro state
  const [phase, setPhase] = useState<'focus' | 'rest'>('focus');
  const [secsLeft, setSecsLeft] = useState(FOCUS_SECS);
  const [running, setRunning] = useState(false);
  const [moveChecks, setMoveChecks] = useState([false, false, false, false]);

  // Breathing 60s state
  const [breathActive, setBreathActive] = useState(false);
  const [breathLeft, setBreathLeft] = useState(60);

  // Stuck reset flag
  const [stuckTriggered, setStuckTriggered] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (phase === 'focus') {
            setPhase('rest');
            return REST_SECS;
          }
          setPhase('focus');
          return FOCUS_SECS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, phase]);

  useEffect(() => {
    if (!breathActive) return;
    const id = window.setInterval(() => {
      setBreathLeft((prev) => {
        if (prev <= 1) {
          setBreathActive(false);
          const logged = onLogWellness('REST', 'Peace Protected', 1, '60s breathing reset');
          onToast(logged === false ? t('wellness.alreadyLoggedRecently') : t('focus.breathDone'));
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [breathActive, onLogWellness, onToast, t]);

  const mm = String(Math.floor(secsLeft / 60)).padStart(2, '0');
  const ss = String(secsLeft % 60).padStart(2, '0');

  // 14s cycle: 0-3 inhale, 4-7 hold, 8-13 exhale
  const cyclePos = (60 - breathLeft) % 14;
  const breathPhase = !breathActive
    ? { label: t('focus.breathReady'), scale: 0.92 }
    : cyclePos < 4
      ? { label: t('focus.breathInhale'), scale: 1.12 }
      : cyclePos < 8
        ? { label: t('focus.breathHold'), scale: 1.12 }
        : { label: t('focus.breathExhale'), scale: 0.84 };

  const energyPct = prefs.rawEnergyPct;
  const disclosureText =
    energyPct <= 35
      ? t('focus.disclosureLow', { pct: energyPct })
      : energyPct <= 70
        ? t('focus.disclosureMid', { pct: energyPct })
        : t('focus.disclosureHigh', { pct: energyPct });

  const localHour = new Date().getHours();
  const suggestBrake = localHour >= 21 && !prefs.eveningBrakeEnabled;

  const handleStuckReset = () => {
    setStuckTriggered(true);
    onUpdatePrefs({ rawEnergyPct: 25, stuckDraftTitle: 'DRAFT_v1_RAW' });
    onLogWellness('SIMPLIFICATION', 'Peace Protected', 2, 'Stuck? Reset -> DRAFT_v1_RAW');
    onToast(t('focus.stuckSuccess'));
  };

  const handleCopyDisclosure = async () => {
    const ok = await copyText(disclosureText);
    if (ok) onToast(t('common.copied'));
  };

  const parkedIdeas = getActiveBrainParkItems(snapshot.brainPark);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink dark:text-slate-100 tracking-tight">
          {t('focus.title')}
        </h1>
        <p className="text-xs text-ink-muted dark:text-slate-400">{t('focus.subtitle')}</p>
      </div>

      {/* 25/10 Pomodoro + Movement Reset */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
            <Timer className="w-4 h-4 text-accent dark:text-teal-400" />
            <span>{t('focus.pomodoroTitle')}</span>
          </div>
          <div className="flex items-center gap-1">
            {(['focus', 'rest'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setRunning(false);
                  setPhase(p);
                  setSecsLeft(p === 'focus' ? FOCUS_SECS : REST_SECS);
                }}
                className={`min-h-[36px] px-2.5 rounded-xl text-[10px] font-bold border ${
                  phase === p
                    ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text dark:bg-teal-950/60 dark:border-teal-700 dark:text-teal-300'
                    : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-400'
                }`}
              >
                {p === 'focus' ? t('focus.phaseFocus') : t('focus.phaseRest')}
              </button>
            ))}
          </div>
        </div>

        <div className="text-center py-2">
          <div className="text-5xl font-extrabold text-ink dark:text-slate-100 tabular-nums tracking-tight">
            {mm}:{ss}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="min-h-[46px] rounded-2xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {running ? t('focus.pause') : t('focus.start')}
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setSecsLeft(phase === 'focus' ? FOCUS_SECS : REST_SECS);
            }}
            className="min-h-[46px] rounded-2xl bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300 text-xs font-bold flex items-center justify-center gap-1"
          >
            <RotateCcw className="w-4 h-4" />
            {t('common.reset')}
          </button>
          <button
            type="button"
            onClick={() => {
              onLogWellness('COMPLETION', 'Strategic Leverage', 3, '25/10 focus sprint');
              onToast(t('focus.sprintLogged'));
            }}
            className="min-h-[46px] rounded-2xl bg-sage-bg dark:bg-emerald-950/50 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[11px] font-bold px-1"
          >
            {t('focus.completeSprint')}
          </button>
        </div>

        {/* Physical Reset Checklist */}
        <div className="pt-2 border-t border-hairline dark:border-slate-800 space-y-1.5">
          <div className="text-[11px] font-bold text-ink-muted dark:text-slate-400">
            {t('focus.movementResetTitle')}
          </div>
          {['move1', 'move2', 'move3', 'move4'].map((key, idx) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                const next = [...moveChecks];
                next[idx] = !next[idx];
                setMoveChecks(next);
              }}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs flex items-center gap-2 transition-colors ${
                moveChecks[idx]
                  ? 'bg-sage-bg border-sage-border text-sage-text dark:bg-emerald-950/45 dark:border-emerald-800/60 dark:text-emerald-300 line-through'
                  : 'bg-canvas dark:bg-slate-800/60 border-hairline dark:border-slate-700 text-ink dark:text-slate-200'
              }`}
            >
              <Check className={`w-4 h-4 shrink-0 ${moveChecks[idx] ? 'opacity-100' : 'opacity-25'}`} />
              <span>{t(`focus.${key}`)}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Stuck? Reset Circuit-Breaker */}
      <section className="rounded-3xl bg-amberwarm-bg/70 dark:bg-amber-950/40 border border-amberwarm-border dark:border-amber-800/60 p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-amberwarm-text dark:text-amber-300">
          <LifeBuoy className="w-4 h-4 shrink-0" />
          <span>{t('focus.stuckTitle')}</span>
        </div>
        <p className="text-xs text-amberwarm-text/90 dark:text-amber-200/85 leading-relaxed">
          {t('focus.stuckBody')}
        </p>
        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={handleStuckReset}
            className="w-full min-h-[46px] rounded-2xl bg-amberwarm-text dark:bg-amber-600 hover:dark:bg-amber-500 text-white text-xs font-bold transition-colors"
          >
            {t('focus.stuckBtn')}
          </button>
          {stuckTriggered && (
            <button
              type="button"
              onClick={onJumpToELow}
              className="w-full min-h-[44px] rounded-2xl bg-surface dark:bg-slate-900 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Zap className="w-4 h-4" />
              {t('focus.stuckJumpBtn')}
            </button>
          )}
        </div>
      </section>

      {/* 60-Second Breathing Reset */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-3 text-center">
        <div className="flex items-center justify-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
          <Wind className="w-4 h-4 text-accent dark:text-teal-400" />
          <span>{t('focus.breathTitle')}</span>
        </div>
        <div className="py-3 flex items-center justify-center">
          <div
            className="breathe-ring w-28 h-28 rounded-full bg-tealsoft-bg dark:bg-teal-950/60 border-4 border-accent/40 dark:border-teal-500/50 flex flex-col items-center justify-center shadow-inner"
            style={{ transform: `scale(${breathPhase.scale})` }}
          >
            <span className="text-2xl font-extrabold text-accent dark:text-teal-300 tabular-nums">
              {breathLeft}s
            </span>
            <span className="text-[10px] font-bold text-tealsoft-text dark:text-teal-200 px-2 leading-tight">
              {breathPhase.label}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (breathActive) {
              setBreathActive(false);
              setBreathLeft(60);
            } else {
              setBreathLeft(60);
              setBreathActive(true);
            }
          }}
          className="w-full min-h-[46px] rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold"
        >
          {breathActive ? t('focus.breathStop') : t('focus.breathStart')}
        </button>
      </section>

      {/* Just for Fun Anchors */}
      <section className="rounded-3xl bg-indigosoft-bg/60 dark:bg-indigo-950/40 border border-indigosoft-border dark:border-indigo-800/60 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-extrabold text-indigosoft-text dark:text-indigo-300">
              <Sparkles className="w-4 h-4" />
              <span>{t('focus.funTitle')}</span>
            </div>
            <p className="text-[11px] text-indigosoft-text/80 dark:text-indigo-200/80">
              {t('focus.funSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const logged = onLogWellness('FULFILLMENT', 'Fulfillment Lived', 2, t('focus.funTitle'));
              onToast(logged === false ? t('wellness.alreadyLoggedRecently') : t('focus.funLogged'));
            }}
            className="min-h-[44px] px-3 rounded-xl bg-surface dark:bg-slate-900 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-[11px] font-bold shrink-0"
          >
            {t('focus.funLogBtn')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-surface/90 dark:bg-slate-900/80 border border-indigosoft-border dark:border-indigo-800/50 p-3"
            >
              <div className="text-xs font-bold text-ink dark:text-slate-100 leading-snug">
                {t(`focus.funItem${n}`)}
              </div>
              <div className="text-[10px] text-ink-muted dark:text-slate-400 mt-1 leading-snug">
                {t(`focus.funItem${n}Desc`)}
              </div>
            </div>
          ))}
        </div>
        {parkedIdeas.length > 0 && (
          <div className="pt-2 border-t border-indigosoft-border dark:border-indigo-800/50 space-y-1.5">
            <div className="text-[10px] font-bold uppercase text-indigosoft-text dark:text-indigo-300">
              {t('focus.parkedIdeas', { count: parkedIdeas.length })}
            </div>
            {parkedIdeas.slice(0, 4).map((b, i) => (
              <div
                key={b.id || i}
                className="text-xs text-ink dark:text-slate-200 bg-surface/80 dark:bg-slate-900/75 rounded-xl px-2.5 py-1.5 break-words"
              >
                {b.raw_text}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Partner Energy Disclosure Builder */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
          <Heart className="w-4 h-4 text-accent dark:text-teal-400" />
          <span>{t('focus.disclosureTitle')}</span>
        </div>
        <p className="text-[11px] text-ink-muted dark:text-slate-400">
          {t('focus.disclosureSub', { pct: energyPct })}
        </p>
        <div className="rounded-2xl bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 p-3 text-xs text-ink dark:text-slate-200 leading-relaxed">
          {disclosureText}
        </div>
        <button
          type="button"
          onClick={handleCopyDisclosure}
          className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Copy className="w-4 h-4" />
          {t('common.copy')}
        </button>
      </section>

      {/* Evening Brake Lock */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
          <Moon className="w-4 h-4 text-indigosoft-text dark:text-indigo-300" />
          <span>{t('focus.brakeTitle')}</span>
        </div>
        <p className="text-[11px] text-ink-muted dark:text-slate-400">
          {suggestBrake ? t('focus.brakeSuggested') : t('focus.brakeSub')}
        </p>
        <button
          type="button"
          onClick={() => onUpdatePrefs({ eveningBrakeEnabled: !prefs.eveningBrakeEnabled })}
          className="w-full min-h-[46px] rounded-2xl bg-indigosoft-bg dark:bg-indigo-950/50 border border-indigosoft-border dark:border-indigo-800/60 text-indigosoft-text dark:text-indigo-300 text-xs font-bold"
        >
          {prefs.eveningBrakeEnabled ? t('focus.brakeDisable') : t('focus.brakeEnable')}
        </button>
      </section>
    </div>
  );
};
