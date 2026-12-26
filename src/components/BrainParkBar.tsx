import React, { useState, useRef } from 'react';
import { Inbox, Mic, MicOff, Send } from 'lucide-react';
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
  onCapture: (text: string, lang: Lang) => void;
  onOpenDrawer: () => void;
  onToast: (msg: string) => void;
}

export const BrainParkBar: React.FC<BrainParkBarProps> = ({
  parkedCount,
  onCapture,
  onOpenDrawer,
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

  return (
    <div className="w-full bg-canvas/95 backdrop-blur border-b border-hairline px-2.5 py-2">
      <form onSubmit={handleSubmit} className="max-w-lg mx-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? t('brainPark.voiceStop') : t('brainPark.voiceStart')}
          className={`min-w-[40px] min-h-[44px] rounded-2xl flex items-center justify-center shrink-0 transition-colors border ${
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
          className="min-w-[40px] min-h-[44px] px-2.5 rounded-2xl bg-accent hover:bg-accent-hover text-white flex items-center justify-center shrink-0 text-xs font-bold transition-colors"
        >
          <Send className="w-4 h-4" />
        </button>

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
      </form>
    </div>
  );
};
