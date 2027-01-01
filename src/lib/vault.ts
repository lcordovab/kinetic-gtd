import type { LocalPrefs, VaultCredentials } from '../types/gtd';

const VAULT_KEY = 'kinetic_gtd_vault_v1';
const CACHE_KEY = 'kinetic_gtd_cache_v1';
const QUEUE_KEY = 'kinetic_gtd_queue_v1';
const PREFS_KEY = 'kinetic_gtd_prefs_v1';

export const DEFAULT_PREFS: LocalPrefs = {
  activeLang: 'EN',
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
