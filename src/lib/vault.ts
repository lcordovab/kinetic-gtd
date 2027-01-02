import type { LocalPrefs, ThemeMode, VaultCredentials } from '../types/gtd';

const VAULT_KEY = 'kinetic_gtd_vault_v1';
const CACHE_KEY = 'kinetic_gtd_cache_v1';
const QUEUE_KEY = 'kinetic_gtd_queue_v1';
const PREFS_KEY = 'kinetic_gtd_prefs_v1';

export const THEME_COLOR_LIGHT = '#FAF9F6';
export const THEME_COLOR_DARK = '#020617';

export const DEFAULT_PREFS: LocalPrefs = {
  activeLang: 'EN',
  themeMode: 'system',
  rawEnergyPct: 55,
  morningMode: 'RECOVERY',
  partnerBusyWeekend: false,
  eveningBrakeEnabled: false,
  fairMeterWeights: {
    energyRefunded: 3,
    strategicLeverage: 3,
    peaceProtected: 3,
    fulfillmentLived: 3,
  },
};

export function sanitizeThemeMode(val: unknown): ThemeMode {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (s === 'light' || s === 'dark' || s === 'system') return s;
  return 'system';
}

export function resolveEffectiveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

export function getNextQuickToggleTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): 'light' | 'dark' {
  return resolveEffectiveTheme(mode, systemPrefersDark) === 'dark' ? 'light' : 'dark';
}

export function applyThemeToDocument(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): 'light' | 'dark' {
  const effective = resolveEffectiveTheme(mode, systemPrefersDark);
  if (typeof document === 'undefined') return effective;
  const root = document.documentElement;
  if (effective === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.style.colorScheme = effective;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute(
      'content',
      effective === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT,
    );
  }
  return effective;
}

export function getVaultCreds(): VaultCredentials | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VaultCredentials>;
    if (
      typeof parsed.appsScriptUrl === 'string' &&
      parsed.appsScriptUrl.trim().startsWith('https://') &&
      typeof parsed.syncToken === 'string' &&
      parsed.syncToken.trim().length > 0
    ) {
      return {
        appsScriptUrl: parsed.appsScriptUrl.trim(),
        syncToken: parsed.syncToken.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveVaultCreds(creds: VaultCredentials): void {
  localStorage.setItem(
    VAULT_KEY,
    JSON.stringify({
      appsScriptUrl: creds.appsScriptUrl.trim(),
      syncToken: creds.syncToken.trim(),
    }),
  );
}

export function clearVaultDevice(): void {
  localStorage.removeItem(VAULT_KEY);
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(QUEUE_KEY);
  localStorage.removeItem(PREFS_KEY);
}

export function getStorageKeys() {
  return { CACHE_KEY, QUEUE_KEY, PREFS_KEY };
}

function sanitizeIsoDateKey(val: unknown): string | undefined {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())
    ? val.trim()
    : undefined;
}

function sanitizeIsoWeekKey(val: unknown): string | undefined {
  return typeof val === 'string' && /^\d{4}-W\d{2}$/.test(val.trim())
    ? val.trim()
    : undefined;
}

function sanitizeLocalPrefs(raw: Record<string, unknown>): LocalPrefs {
  // Never hydrate or persist a time window/horizon so the app always opens on Today.
  const {
    horizon: _ignoredHorizon,
    wellnessWindow: _ignoredWellnessWindow,
    completedWindow: _ignoredCompletedWindow,
    activeWindow: _ignoredActiveWindow,
    installmentsPaid: _ignoredInstallments,
    coreGateOverrideDate,
    lastCoreResetDate,
    lastCoreWeeklyResetWeek,
    ...rest
  } = raw;
  const parsed = rest as Partial<LocalPrefs>;
  const cleanOverrideDate = sanitizeIsoDateKey(coreGateOverrideDate);
  const cleanLastResetDate = sanitizeIsoDateKey(lastCoreResetDate);
  const cleanLastWeeklyResetWeek = sanitizeIsoWeekKey(lastCoreWeeklyResetWeek);
  return {
    ...DEFAULT_PREFS,
    ...parsed,
    themeMode: sanitizeThemeMode(parsed.themeMode),
    ...(cleanOverrideDate ? { coreGateOverrideDate: cleanOverrideDate } : {}),
    ...(cleanLastResetDate ? { lastCoreResetDate: cleanLastResetDate } : {}),
    ...(cleanLastWeeklyResetWeek ? { lastCoreWeeklyResetWeek: cleanLastWeeklyResetWeek } : {}),
    fairMeterWeights: {
      ...DEFAULT_PREFS.fairMeterWeights,
      ...(parsed.fairMeterWeights || {}),
    },
  };
}

export function loadLocalPrefs(): LocalPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_PREFS;
    }
    return sanitizeLocalPrefs(parsed);
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveLocalPrefs(prefs: LocalPrefs): void {
  try {
    const clean = sanitizeLocalPrefs(prefs as unknown as Record<string, unknown>);
    localStorage.setItem(PREFS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function maskEndpoint(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}/…/exec`;
  } catch {
    return '…/exec';
  }
}
