import React, { useState } from 'react';
import { Eye, EyeOff, Lock, PlayCircle, ShieldCheck, Globe } from 'lucide-react';
import type { Lang, VaultCredentials } from '../types/gtd';
import { useI18n } from '../lib/i18n';

interface UnlockVaultProps {
  onUnlock: (creds: VaultCredentials, skipVerify?: boolean) => Promise<'ok' | 'unauthorized' | 'network'>;
  onDemo: () => void;
}

const LANGS: Lang[] = ['EN', 'IT', 'ES', 'PT'];

export const UnlockVault: React.FC<UnlockVaultProps> = ({ onUnlock, onDemo }) => {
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
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Language switcher */}
        <div className="flex items-center justify-end gap-1">
          <Globe className="w-4 h-4 text-ink-soft mr-1" />
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              className={`min-w-[44px] min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
                lang === l
                  ? 'bg-accent text-white shadow-sm'
                  : 'bg-surface border border-hairline text-ink-muted hover:text-ink'
              }`}
            >
              {l}
            </button>
          ))}
        </div>

        {/* Main Card */}
        <div className="bg-surface border border-hairline rounded-3xl p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-accent flex items-center justify-center text-white shrink-0">
              <Lock className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('vault.title')}</h1>
              <p className="text-xs text-ink-muted leading-snug">{t('vault.subtitle')}</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="vault-url"
                className="block text-xs font-semibold text-ink-muted mb-1.5"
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
                className="w-full min-h-[48px] px-3.5 rounded-2xl border border-hairline bg-canvas text-sm text-ink placeholder:text-ink-soft focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
              />
            </div>

            <div>
              <label
                htmlFor="vault-token"
                className="block text-xs font-semibold text-ink-muted mb-1.5"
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
                  className="w-full min-h-[48px] pl-3.5 pr-12 rounded-2xl border border-hairline bg-canvas text-sm text-ink placeholder:text-ink-soft focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  aria-label={showToken ? t('common.hide') : t('common.show')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-soft hover:text-ink"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-ink-soft">{t('vault.passwordHint')}</p>
            </div>

            {errorKey && (
              <div
                role="alert"
                className="rounded-2xl bg-amberwarm-bg border border-amberwarm-border px-3.5 py-2.5 text-xs font-medium text-amberwarm-text"
              >
                {t(errorKey)}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-2xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-bold shadow-sm transition-colors"
            >
              {loading ? t('vault.unlocking') : t('vault.unlockBtn')}
            </button>

            {allowOffline && (
              <button
                type="button"
                onClick={handleSaveOffline}
                className="w-full min-h-[44px] rounded-2xl bg-surface border border-hairline text-ink text-xs font-semibold hover:bg-canvas"
              >
                {t('vault.saveOfflineBtn')}
              </button>
            )}
          </form>

          <div className="pt-2 border-t border-hairline space-y-3">
            <button
              type="button"
              onClick={onDemo}
              className="w-full min-h-[46px] rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-sm font-bold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              <PlayCircle className="w-4 h-4" />
              {t('vault.demoBtn')}
            </button>

            <div className="flex items-start gap-2 text-[11px] text-ink-soft leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-sage-text shrink-0 mt-0.5" />
              <span>{t('vault.privacyNote')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
