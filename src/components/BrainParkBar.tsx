import React, { useState, useRef } from 'react';
import { Clock, Inbox, Mic, MicOff, Send } from 'lucide-react';
import type { Lang } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const SPEECH_LANG_MAP: Record<Lang, string> = {
  ES: 'es-PE',
  IT: 'it-IT',
  EN: 'en-US',
  PT: 'pt-BR',
};

interface BrainParkBarProps {
  parkedCount: number;
  waitCount: number;
  waitDueCount: number;
  waitRepliedCount?: number;
  waitDateReadyCount?: number;
  onCapture: (text: string, lang: Lang) => void;
  onOpenDrawer: () => void;
  onOpenWaiting: () => void;
  onToast: (msg: string) => void;
}

export const BrainParkBar: React.FC<BrainParkBarProps> = ({
  parkedCount,
  waitCount,
  waitDueCount,
  waitRepliedCount = 0,
  waitDateReadyCount = 0,
  onCapture,
  onOpenDrawer,
  onOpenWaiting,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) {
      onToast(t('brainPark.emptyError'));
      return;
    }
    onCapture(cleaned, lang);
    setText('');
    onToast(t('brainPark.savedToast'));
  };

  const toggleVoice = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      onToast(t('brainPark.voiceUnsupported'));
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = SPEECH_LANG_MAP[lang];
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      onToast(t('brainPark.voiceUnsupported'));
    }
  };

  const amberCount = waitDueCount + waitDateReadyCount;
  const hasUrgentBadge = waitRepliedCount > 0 || amberCount > 0;

  return (
    <div className="w-full bg-canvas/95 backdrop-blur border-b border-hairline px-2.5 py-2">
      <div className="max-w-lg mx-auto space-y-1.5">
        <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? t('brainPark.voiceStop') : t('brainPark.voiceStart')}
            className={`min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center shrink-0 transition-colors border ${
              listening
                ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text animate-pulse'
                : 'bg-surface border-hairline text-accent hover:bg-tealsoft-bg'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              listening ? t('brainPark.voiceListening', { lang }) : t('brainPark.placeholder')
            }
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-2xl border border-hairline bg-surface text-sm text-ink placeholder:text-ink-soft focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          />

          <button
            type="submit"
            aria-label={t('brainPark.send')}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-2xl bg-accent hover:bg-accent-hover text-white flex items-center justify-center shrink-0 text-xs font-bold transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label={t('brainPark.openDrawerAria', { count: parkedCount })}
            className={`min-h-[44px] px-2.5 rounded-2xl border flex items-center justify-center gap-1 shrink-0 text-[11px] font-bold whitespace-nowrap tabular-nums transition-colors ${
              parkedCount > 0
                ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text hover:bg-tealsoft-border/40'
                : 'bg-surface border-hairline text-ink-muted hover:text-ink hover:bg-canvas'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" />
            <span>{t('brainPark.parkedBtn', { count: parkedCount })}</span>
          </button>

          <button
            type="button"
            onClick={onOpenWaiting}
            aria-label={t('waiting.openDrawerAria', { count: waitCount, due: amberCount })}
            className={`flex-1 min-w-0 min-h-[44px] px-2.5 rounded-2xl border flex items-center gap-1.5 text-[11px] font-bold tabular-nums transition-colors ${
              hasUrgentBadge
                ? amberCount > 0
                  ? 'justify-between bg-surface border-amberwarm-border text-ink hover:bg-amberwarm-bg/30'
                  : 'justify-between bg-surface border-sage-border text-ink hover:bg-sage-bg/30'
                : waitCount > 0
                  ? 'justify-center bg-tealsoft-bg border-tealsoft-border text-tealsoft-text hover:bg-tealsoft-border/40'
                  : 'justify-center bg-surface border-hairline text-ink-muted hover:text-ink hover:bg-canvas'
            }`}
          >
            <span className="inline-flex items-center gap-1 min-w-0">
              <Clock
                className={`w-3.5 h-3.5 shrink-0 ${
                  amberCount > 0
                    ? 'text-amberwarm-text'
                    : waitRepliedCount > 0
                      ? 'text-sage-text'
                      : ''
                }`}
              />
              <span className="truncate">{t('waiting.waitBtn', { count: waitCount })}</span>
            </span>

            {hasUrgentBadge && (
              <span className="flex items-center gap-1 shrink-0">
                {waitRepliedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sage-bg border border-sage-border text-sage-text text-[10px] font-extrabold whitespace-nowrap shrink-0">
                    {t('waiting.repliedShortBadge', { count: waitRepliedCount })}
                  </span>
                )}
                {amberCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold whitespace-nowrap shrink-0">
                    {waitDueCount > 0 && waitDateReadyCount > 0
                      ? t('waiting.actionableShortBadge', { count: amberCount })
                      : waitDueCount > 0
                        ? t('waiting.dueBadge', { count: waitDueCount })
                        : t('waiting.readyShortBadge', { count: waitDateReadyCount })}
                  </span>
                )}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
