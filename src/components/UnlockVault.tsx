import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Moon, PlayCircle, ShieldCheck, Sun } from 'lucide-react';
import type { Lang, VaultCredentials } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface UnlockVaultProps {
  onUnlock: (creds: VaultCredentials, skipVerify?: boolean) => Promise<'ok' | 'unauthorized' | 'network'>;
  onDemo: () => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
}

const LANGS: Lang[] = ['EN', 'IT', 'ES', 'PT'];

export const UnlockVault: React.FC<UnlockVaultProps> = ({
  onUnlock,
  onDemo,
  isDark = false,
  onToggleTheme,
}) => {
  const { lang, setLang, t } = useI18n();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [allowOffline, setAllowOffline] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey(null);
    const trimmedUrl = url.trim();
    const trimmedToken = token.trim();
    if (!trimmedUrl.startsWith('https://') || !trimmedUrl.includes('/exec')) {
      setErrorKey('sync.errorUrl');
      return;
    }
    if (!trimmedToken) {
      setErrorKey('sync.errorUnauthorized');
      return;
    }
    setLoading(true);
    const result = await onUnlock({ appsScriptUrl: trimmedUrl, syncToken: trimmedToken });
    setLoading(false);
    if (result === 'unauthorized') {
      setErrorKey('sync.errorUnauthorized');
      setAllowOffline(false);
    } else if (result === 'network') {
      setErrorKey('sync.errorFetch');
      setAllowOffline(true);
    }
  };

  const handleSaveOffline = async () => {
    setLoading(true);
    await onUnlock({ appsScriptUrl: url.trim(), syncToken: token.trim() }, true);
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-canvas dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Language & theme switcher */}
        <div className="flex items-center justify-between gap-2">
          {onToggleTheme ? (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? t('settings.switchToLightAria') : t('settings.switchToDarkAria')}
              title={isDark ? t('settings.switchToLightAria') : t('settings.switchToDarkAria')}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 text-ink-muted dark:text-slate-300 flex items-center justify-center transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1">
            <Globe className="w-4 h-4 text-ink-soft dark:text-slate-400 mr-1" />
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`min-w-[44px] min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
                  lang === l
                    ? 'bg-accent dark:bg-teal-600 text-white shadow-sm'
                    : 'bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 text-ink-muted dark:text-slate-300 hover:text-ink dark:hover:text-slate-100'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-accent dark:bg-teal-600 flex items-center justify-center text-white shrink-0">
              <Lock className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold text-ink dark:text-slate-100 tracking-tight">
                {t('vault.title')}
              </h1>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-snug">
                {t('vault.subtitle')}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="vault-url"
                className="block text-xs font-semibold text-ink-muted dark:text-slate-300 mb-1.5"
              >
                {t('vault.urlLabel')}
              </label>
              <input
                id="vault-url"
                name="appsScriptUrl"
                type="url"
                required
                autoComplete="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t('vault.urlPlaceholder')}
                className="w-full min-h-[48px] px-3.5 rounded-2xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-800 text-sm text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/30 dark:focus:ring-teal-500/30 focus:border-accent dark:focus:border-teal-500"
              />
            </div>

            <div>
              <label
                htmlFor="vault-token"
                className="block text-xs font-semibold text-ink-muted dark:text-slate-300 mb-1.5"
              >
                {t('vault.tokenLabel')}
              </label>
              <div className="relative">
                <input
                  id="vault-token"
                  name="password"
                  type={showToken ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={t('vault.tokenPlaceholder')}
                  className="w-full min-h-[48px] pl-3.5 pr-12 rounded-2xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-800 text-sm text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/30 dark:focus:ring-teal-500/30 focus:border-accent dark:focus:border-teal-500"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  aria-label={showToken ? t('common.hide') : t('common.show')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-soft dark:text-slate-400 hover:text-ink dark:hover:text-slate-100"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-ink-soft dark:text-slate-400">
                {t('vault.passwordHint')}
              </p>
            </div>

            {errorKey && (
              <div
                role="alert"
                className="rounded-2xl bg-amberwarm-bg dark:bg-amber-950/50 border border-amberwarm-border dark:border-amber-800/60 px-3.5 py-2.5 text-xs font-medium text-amberwarm-text dark:text-amber-300"
              >
                {t(errorKey)}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-2xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition-colors"
            >
              {loading ? t('vault.unlocking') : t('vault.unlockBtn')}
            </button>

            {allowOffline && (
              <button
                type="button"
                onClick={handleSaveOffline}
                className="w-full min-h-[44px] rounded-2xl bg-surface dark:bg-slate-800 border border-hairline dark:border-slate-700 text-ink dark:text-slate-200 text-xs font-semibold hover:bg-canvas dark:hover:bg-slate-700"
              >
                {t('vault.saveOfflineBtn')}
              </button>
            )}
          </form>

          <div className="pt-2 border-t border-hairline dark:border-slate-800 space-y-3">
            <button
              type="button"
              onClick={onDemo}
              className="w-full min-h-[46px] rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-sm font-bold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              <PlayCircle className="w-4 h-4" />
              {t('vault.demoBtn')}
            </button>

            <div className="flex items-start gap-2 text-[11px] text-ink-soft dark:text-slate-400 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-sage-text dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{t('vault.privacyNote')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
