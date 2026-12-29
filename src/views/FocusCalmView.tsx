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
        <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('focus.title')}</h1>
        <p className="text-xs text-ink-muted">{t('focus.subtitle')}</p>
      </div>

      {/* 25/10 Pomodoro + Movement Reset */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
            <Timer className="w-4 h-4 text-accent" />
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
                    ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
                    : 'bg-canvas border-hairline text-ink-muted'
                }`}
              >
                {p === 'focus' ? t('focus.phaseFocus') : t('focus.phaseRest')}
              </button>
            ))}
          </div>
        </div>

        <div className="text-center py-2">
          <div className="text-5xl font-extrabold text-ink tabular-nums tracking-tight">
            {mm}:{ss}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="min-h-[46px] rounded-2xl bg-accent text-white text-xs font-bold flex items-center justify-center gap-1.5"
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
            className="min-h-[46px] rounded-2xl bg-canvas border border-hairline text-ink-muted text-xs font-bold flex items-center justify-center gap-1"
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
            className="min-h-[46px] rounded-2xl bg-sage-bg border border-sage-border text-sage-text text-[11px] font-bold px-1"
          >
            {t('focus.completeSprint')}
          </button>
        </div>

        {/* Physical Reset Checklist */}
        <div className="pt-2 border-t border-hairline space-y-1.5">
          <div className="text-[11px] font-bold text-ink-muted">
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
                  ? 'bg-sage-bg border-sage-border text-sage-text line-through'
                  : 'bg-canvas border-hairline text-ink'
              }`}
            >
              <Check className={`w-4 h-4 shrink-0 ${moveChecks[idx] ? 'opacity-100' : 'opacity-25'}`} />
              <span>{t(`focus.${key}`)}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Stuck? Reset Circuit-Breaker */}
      <section className="rounded-3xl bg-amberwarm-bg/70 border border-amberwarm-border p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-amberwarm-text">
          <LifeBuoy className="w-4 h-4 shrink-0" />
          <span>{t('focus.stuckTitle')}</span>
        </div>
        <p className="text-xs text-amberwarm-text/90 leading-relaxed">{t('focus.stuckBody')}</p>
        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={handleStuckReset}
            className="w-full min-h-[46px] rounded-2xl bg-amberwarm-text text-white text-xs font-bold"
          >
            {t('focus.stuckBtn')}
          </button>
          {stuckTriggered && (
            <button
              type="button"
              onClick={onJumpToELow}
              className="w-full min-h-[44px] rounded-2xl bg-surface border border-amberwarm-border text-amberwarm-text text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Zap className="w-4 h-4" />
              {t('focus.stuckJumpBtn')}
            </button>
          )}
        </div>
      </section>

      {/* 60-Second Breathing Reset */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3 text-center">
        <div className="flex items-center justify-center gap-2 text-xs font-extrabold text-ink">
          <Wind className="w-4 h-4 text-accent" />
          <span>{t('focus.breathTitle')}</span>
        </div>
        <div className="py-3 flex items-center justify-center">
          <div
            className="breathe-ring w-28 h-28 rounded-full bg-tealsoft-bg border-4 border-accent/40 flex flex-col items-center justify-center shadow-inner"
            style={{ transform: `scale(${breathPhase.scale})` }}
          >
            <span className="text-2xl font-extrabold text-accent tabular-nums">{breathLeft}s</span>
            <span className="text-[10px] font-bold text-tealsoft-text px-2 leading-tight">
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
          className="w-full min-h-[46px] rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold"
        >
          {breathActive ? t('focus.breathStop') : t('focus.breathStart')}
        </button>
      </section>

      {/* Just for Fun Anchors */}
      <section className="rounded-3xl bg-indigosoft-bg/60 border border-indigosoft-border p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-extrabold text-indigosoft-text">
              <Sparkles className="w-4 h-4" />
              <span>{t('focus.funTitle')}</span>
            </div>
            <p className="text-[11px] text-indigosoft-text/80">{t('focus.funSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              const logged = onLogWellness('FULFILLMENT', 'Fulfillment Lived', 2, t('focus.funTitle'));
              onToast(logged === false ? t('wellness.alreadyLoggedRecently') : t('focus.funLogged'));
            }}
            className="min-h-[44px] px-3 rounded-xl bg-surface border border-indigosoft-border text-indigosoft-text text-[11px] font-bold shrink-0"
          >
            {t('focus.funLogBtn')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="rounded-2xl bg-surface/90 border border-indigosoft-border p-3">
              <div className="text-xs font-bold text-ink leading-snug">{t(`focus.funItem${n}`)}</div>
              <div className="text-[10px] text-ink-muted mt-1 leading-snug">
                {t(`focus.funItem${n}Desc`)}
              </div>
            </div>
          ))}
        </div>
        {parkedIdeas.length > 0 && (
          <div className="pt-2 border-t border-indigosoft-border space-y-1.5">
            <div className="text-[10px] font-bold uppercase text-indigosoft-text">
              {t('focus.parkedIdeas', { count: parkedIdeas.length })}
            </div>
            {parkedIdeas.slice(0, 4).map((b, i) => (
              <div key={i} className="text-xs text-ink bg-surface/80 rounded-xl px-2.5 py-1.5">
                {b.raw_text}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Partner Energy Disclosure Builder */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
          <Heart className="w-4 h-4 text-accent" />
          <span>{t('focus.disclosureTitle')}</span>
        </div>
        <p className="text-[11px] text-ink-muted">
          {t('focus.disclosureSub', { pct: energyPct })}
        </p>
        <div className="rounded-2xl bg-canvas border border-hairline p-3 text-xs text-ink leading-relaxed">
          {disclosureText}
        </div>
        <button
          type="button"
          onClick={handleCopyDisclosure}
          className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Copy className="w-4 h-4" />
          {t('common.copy')}
        </button>
      </section>

      {/* Evening Brake Lock */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
          <Moon className="w-4 h-4 text-indigosoft-text" />
          <span>{t('focus.brakeTitle')}</span>
        </div>
        <p className="text-[11px] text-ink-muted">
          {suggestBrake ? t('focus.brakeSuggested') : t('focus.brakeSub')}
        </p>
        <button
          type="button"
          onClick={() => onUpdatePrefs({ eveningBrakeEnabled: !prefs.eveningBrakeEnabled })}
          className="w-full min-h-[46px] rounded-2xl bg-indigosoft-bg border border-indigosoft-border text-indigosoft-text text-xs font-bold"
        >
          {prefs.eveningBrakeEnabled ? t('focus.brakeDisable') : t('focus.brakeEnable')}
        </button>
      </section>
    </div>
  );
};
