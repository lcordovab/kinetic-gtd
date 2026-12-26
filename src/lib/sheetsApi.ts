import type {
  AutopilotItem,
  BrainParkItem,
  BrainParkStatus,
  ConfigRadarItem,
  EnergyLevel,
  GmailReplyItem,
  KineticSnapshot,
  KitField,
  KitShape,
  Lang,
  MilestoneItem,
  PriceWatchItem,
  ProjectItem,
  ProjectStatus,
  QueuedMutation,
  RadarPayload,
  SheetActionType,
  TaskItem,
  TaskStatus,
  VaultCredentials,
  WellnessLogItem,
} from '../types/gtd';
import { getStorageKeys } from './vault';

export function normalizeEnergy(val: unknown): EnergyLevel {
  const s = String(val ?? '').trim().toUpperCase().replace(/^@/, '');
  if (s.includes('LOW')) return 'E-Low';
  if (s.includes('HIGH')) return 'E-High';
  return 'E-Mid';
}

export function normalizeDecay(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) {
    return Math.max(0, Math.min(5, Math.round(val)));
  }
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'HD' || s === 'HIGH') return 5;
  if (s === 'LD' || s === 'LOW') return 1;
  if (s === 'MD' || s === 'MID' || s === 'MED') return 3;
  const n = Number(s);
  if (!Number.isNaN(n)) return Math.max(0, Math.min(5, Math.round(n)));
  return 2;
}

export function normalizeLang(val: unknown): Lang {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'IT' || s === 'ES' || s === 'PT' || s === 'EN') return s;
  return 'EN';
}

export function normalizeTaskStatus(val: unknown): TaskStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'WAIT' || s === 'DONE' || s === 'PARKED') return s;
  return 'ACTIVE';
}

export function normalizeProjectStatus(val: unknown): ProjectStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'PARKED' || s === 'COMPLETED' || s === 'SIMPLIFIED') return s;
  return 'ACTIVE';
}

/**
 * Treat PARKED, UNPROCESSED, and empty/missing status values identically as active
 * parked items. Only hide rows explicitly marked PROCESSED or DISCARD.
 */
export function normalizeBrainParkStatus(val: unknown): BrainParkStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'PROCESSED') return 'PROCESSED';
  if (s === 'DISCARD') return 'DISCARD';
  return 'PARKED';
}

export function isBrainParkActive(item: Pick<BrainParkItem, 'status' | 'raw_text'>): boolean {
  if (!String(item.raw_text ?? '').trim()) return false;
  const status = normalizeBrainParkStatus(item.status);
  return status !== 'PROCESSED' && status !== 'DISCARD';
}

export function parseBrainParkTimestamp(ts: string): number {
  const cleaned = String(ts ?? '').trim();
  if (!cleaned) return 0;
  const parsed = Date.parse(cleaned);
  if (!Number.isNaN(parsed)) return parsed;
  const isoLike = Date.parse(cleaned.replace(' ', 'T'));
  return Number.isNaN(isoLike) ? 0 : isoLike;
}

export function sortBrainParkNewestFirst(items: BrainParkItem[]): BrainParkItem[] {
  return items
    .map((item, idx) => ({ item, idx, ms: parseBrainParkTimestamp(item.timestamp) }))
    .sort((a, b) => {
      if (b.ms !== a.ms) return b.ms - a.ms;
      return a.idx - b.idx;
    })
    .map((x) => x.item);
}

export function normalizeBrainParkList(rows: unknown): BrainParkItem[] {
  if (!Array.isArray(rows)) return [];
  const normalized: BrainParkItem[] = rows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .filter((r) => String(r.raw_text ?? '').trim() !== '')
    .map((r) => ({
      timestamp: String(r.timestamp ?? ''),
      raw_text: String(r.raw_text ?? '').trim(),
      lang_detected: normalizeLang(r.lang_detected),
      status: normalizeBrainParkStatus(r.status),
    }));
  return sortBrainParkNewestFirst(normalized);
}

export function getActiveBrainParkItems(items: BrainParkItem[]): BrainParkItem[] {
  return sortBrainParkNewestFirst(items.filter(isBrainParkActive));
}

export function parseKitJson(raw: unknown): { fields: KitField[]; shape: KitShape } {
  if (!raw) return { fields: [], shape: 'flat' };
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { fields: [], shape: 'flat' };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { fields: [{ label: 'Note', val: trimmed }], shape: 'flat' };
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.fields)) {
      const fields = obj.fields
        .map((f) => {
          if (f && typeof f === 'object') {
            const rec = f as Record<string, unknown>;
            return {
              label: String(rec.label ?? ''),
              val: String(rec.val ?? rec.value ?? ''),
            };
          }
          return null;
        })
        .filter((f): f is KitField => f !== null && (f.label !== '' || f.val !== ''));
      return { fields, shape: 'fields' };
    }
    const fields = Object.entries(obj).map(([k, v]) => ({
      label: k,
      val: typeof v === 'string' ? v : JSON.stringify(v),
    }));
    return { fields, shape: 'flat' };
  }
  return { fields: [], shape: 'flat' };
}

export function serializeKitJson(
  fields: KitField[],
  shape: KitShape,
): Record<string, unknown> {
  const clean = fields.filter((f) => f.label.trim() !== '' || f.val.trim() !== '');
  if (shape === 'fields') {
    return { fields: clean.map((f) => ({ label: f.label.trim(), val: f.val })) };
  }
  const obj: Record<string, string> = {};
  for (const f of clean) {
    const key = f.label.trim() || 'Note';
    obj[key] = f.val;
  }
  return obj;
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeTask(row: Record<string, unknown>): TaskItem {
  const { fields, shape } = parseKitJson(row.kit_json);
  return {
    id: String(row.id ?? ''),
    status: normalizeTaskStatus(row.status),
    decay: normalizeDecay(row.decay),
    rawDecay: typeof row.decay === 'string' || typeof row.decay === 'number' ? row.decay : undefined,
    energy: normalizeEnergy(row.energy),
    context: String(row.context ?? ''),
    time_mins: toNum(row.time_mins, 5),
    burn_rate_eur_wk: toNum(row.burn_rate_eur_wk, 0),
    days_open: toNum(row.days_open, 0),
    project_code: String(row.project_code ?? 'NONE'),
    title_en: String(row.title_en ?? ''),
    title_it: String(row.title_it ?? row.title_en ?? ''),
    title_es: String(row.title_es ?? row.title_en ?? ''),
    title_pt: String(row.title_pt ?? row.title_en ?? ''),
    silent_decay_en: String(row.silent_decay_en ?? ''),
    anchor_en: String(row.anchor_en ?? ''),
    kit_lang: normalizeLang(row.kit_lang),
    kit_fields: fields,
    kit_shape: shape,
    qual_tag: String(row.qual_tag ?? 'Peace Protected'),
    updated_at: String(row.updated_at ?? ''),
  };
}

function normalizeSnapshot(raw: Record<string, unknown>): KineticSnapshot {
  const tabs = (raw.tabs ?? {}) as Record<string, Record<string, unknown>[]>;
  const tasks = (tabs.Tasks ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map(normalizeTask);

  const projects: ProjectItem[] = (tabs.Projects ?? [])
    .filter((r) => r && String(r.code ?? '').trim() !== '')
    .map((r) => ({
      code: String(r.code ?? ''),
      status: normalizeProjectStatus(r.status),
      domain: String(r.domain ?? ''),
      title: String(r.title ?? ''),
      desired_outcome: String(r.desired_outcome ?? ''),
      active_task_id: String(r.active_task_id ?? ''),
      scratchpad_notes: String(r.scratchpad_notes ?? ''),
    }));

  const autopilot: AutopilotItem[] = (tabs.Autopilot ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map((r) => ({
      id: String(r.id ?? ''),
      category: String(r.category ?? ''),
      frequency: String(r.frequency ?? ''),
      title: String(r.title ?? ''),
      details: String(r.details ?? ''),
      status_value: String(r.status_value ?? '0'),
      target_value: String(r.target_value ?? '1'),
    }));

  const wellnessLog: WellnessLogItem[] = (tabs.Wellness_Log ?? [])
    .filter((r) => r && (r.date || r.notes || r.week_label))
    .map((r) => ({
      date: String(r.date ?? ''),
      week_label: String(r.week_label ?? ''),
      task_id: String(r.task_id ?? ''),
      action_type: String(r.action_type ?? 'REST').toUpperCase(),
      qual_tag: String(r.qual_tag ?? 'Peace Protected'),
      impact_points: toNum(r.impact_points, 1),
      notes: String(r.notes ?? ''),
    }));

  const priceWatch: PriceWatchItem[] = (tabs.Price_Watch ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map((r) => ({
      id: String(r.id ?? ''),
      item: String(r.item ?? ''),
      target_condition: String(r.target_condition ?? ''),
      notes: String(r.notes ?? ''),
      status: String(r.status ?? 'WATCHING').toUpperCase(),
    }));

  const brainPark: BrainParkItem[] = normalizeBrainParkList(tabs.Brain_Park);

  const configRadar: ConfigRadarItem[] = (tabs.Config_Radar ?? [])
    .filter((r) => r && String(r.key ?? '').trim() !== '')
    .map((r) => ({
      key: String(r.key ?? ''),
      value: String(r.value ?? ''),
      description: String(r.description ?? ''),
    }));

  const rawRadar = (raw.radar ?? {}) as Partial<RadarPayload>;
  const radar: RadarPayload = {
    upcoming_events: Array.isArray(rawRadar.upcoming_events) ? rawRadar.upcoming_events : [],
    holidays: Array.isArray(rawRadar.holidays) ? rawRadar.holidays : [],
    birthdays: Array.isArray(rawRadar.birthdays) ? rawRadar.birthdays : [],
    visitor_flag: Boolean(rawRadar.visitor_flag),
  };

  const gmailReplies: GmailReplyItem[] = Array.isArray(raw.gmail_replies)
    ? (raw.gmail_replies as GmailReplyItem[])
    : [];

  return {
    timestamp: String(raw.timestamp ?? new Date().toISOString()),
    tasks,
    projects,
    autopilot,
    wellnessLog,
    priceWatch,
    brainPark,
    configRadar,
    radar,
    gmailReplies,
  };
}

export function getConfigValue(config: ConfigRadarItem[], key: string, fallback = ''): string {
  const hit = config.find((c) => c.key === key);
  return hit ? hit.value : fallback;
}

export function parseMilestones(config: ConfigRadarItem[]): MilestoneItem[] {
  const raw = getConfigValue(config, 'milestones_json', '[]');
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x === 'object' && x.date && x.label)
      .map((x) => ({ date: String(x.date), label: String(x.label) }));
  } catch {
    return [];
  }
}

export function saveSnapshotCache(snapshot: KineticSnapshot): void {
  try {
    const { CACHE_KEY } = getStorageKeys();
    localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSnapshotCache(): KineticSnapshot | null {
  try {
    const { CACHE_KEY } = getStorageKeys();
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KineticSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...parsed,
      brainPark: normalizeBrainParkList(parsed.brainPark),
    };
  } catch {
    return null;
  }
}

export function loadQueue(): QueuedMutation[] {
  try {
    const { QUEUE_KEY } = getStorageKeys();
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedMutation[]) : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue: QueuedMutation[]): void {
  try {
    const { QUEUE_KEY } = getStorageKeys();
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore
  }
}

export async function fetchLiveSnapshot(
  creds: VaultCredentials,
): Promise<{ snapshot: KineticSnapshot; error?: 'unauthorized' | 'network' }> {
  try {
    const sep = creds.appsScriptUrl.includes('?') ? '&' : '?';
    const url = `${creds.appsScriptUrl}${sep}token=${encodeURIComponent(creds.syncToken)}`;
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    if (!res.ok) {
      return { snapshot: {} as KineticSnapshot, error: 'network' };
    }
    const data = (await res.json()) as Record<string, unknown>;
    if (data.status !== 'success') {
      const msg = String(data.message ?? '').toLowerCase();
      if (msg.includes('unauthorized') || msg.includes('token')) {
        return { snapshot: {} as KineticSnapshot, error: 'unauthorized' };
      }
      return { snapshot: {} as KineticSnapshot, error: 'network' };
    }
    const snapshot = normalizeSnapshot(data);
    saveSnapshotCache(snapshot);
    return { snapshot };
  } catch {
    return { snapshot: {} as KineticSnapshot, error: 'network' };
  }
}

/**
 * STRICT CORS RULE for Google Apps Script:
 * Always send POST as 'Content-Type': 'text/plain;charset=utf-8' with JSON.stringify(body)
 * so the browser never triggers an OPTIONS preflight request.
 */
export async function postMutation(
  creds: VaultCredentials,
  action: SheetActionType,
  payload: Record<string, unknown>,
): Promise<boolean> {
  try {
    const res = await fetch(creds.appsScriptUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        token: creds.syncToken,
        action,
        ...payload,
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { status?: string };
    return json.status === 'success';
  } catch {
    return false;
  }
}

export async function flushQueue(creds: VaultCredentials): Promise<QueuedMutation[]> {
  const queue = loadQueue();
  if (queue.length === 0) return [];
  const remaining: QueuedMutation[] = [];
  let failed = false;
  for (const item of queue) {
    if (failed) {
      remaining.push(item);
      continue;
    }
    const ok = await postMutation(creds, item.action, item.payload);
    if (!ok) {
      failed = true;
      remaining.push(item);
    }
  }
  saveQueue(remaining);
  return remaining;
}

export function getTaskTitle(task: TaskItem, lang: Lang): string {
  switch (lang) {
    case 'IT':
      return task.title_it || task.title_en;
    case 'ES':
      return task.title_es || task.title_en;
    case 'PT':
      return task.title_pt || task.title_en;
    default:
      return task.title_en;
  }
}
