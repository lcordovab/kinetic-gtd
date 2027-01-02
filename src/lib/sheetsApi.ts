import type {
  AutopilotItem,
  AutopilotLayer,
  AutopilotStatus,
  AutopilotUpdatePatch,
  BrainParkItem,
  BrainParkStatus,
  CompletedHistoryItem,
  CompletedWindow,
  ConfigRadarItem,
  CoreGateEvaluation,
  CoreGateRequirement,
  CoreGateWindow,
  DailyFairMeterMetrics,
  DailyFairMeterPoint,
  DraftCreatedFlag,
  EnergyLevel,
  FairMeterWeights,
  GmailReplyItem,
  GroupedCompletedHistory,
  KineticSnapshot,
  KitField,
  KitShape,
  Lang,
  MilestoneItem,
  NormalizedWaitingEntry,
  PartitionedWaitingItems,
  PriceWatchItem,
  ProjectItem,
  ProjectStatus,
  QueuedMutation,
  RadarPayload,
  SheetActionType,
  TaskItem,
  TaskStatus,
  VaultCredentials,
  WaitingDateTiming,
  WaitingForItem,
  WaitingMetadata,
  WaitingStatus,
  WaitingTiming,
  WaitingType,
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

export const FOLLOWUP_WINDOW_HOURS = 72;
export const FOLLOWUP_WINDOW_MS = FOLLOWUP_WINDOW_HOURS * 3_600_000;

export function normalizeLang(val: unknown): Lang {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'IT' || s === 'ES' || s === 'PT' || s === 'EN') return s;
  return 'EN';
}

export function normalizeOptionalLang(val: unknown): Lang | undefined {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'IT' || s === 'ES' || s === 'PT' || s === 'EN') return s;
  return undefined;
}

export function normalizeTaskStatus(val: unknown): TaskStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'WAIT' || s === 'WAITING') return 'WAIT';
  if (s === 'DONE' || s === 'COMPLETED' || s === 'COMPLETE' || s === 'CLOSED') return 'DONE';
  if (s === 'PARKED') return 'PARKED';
  return 'ACTIVE';
}

export function normalizeProjectStatus(val: unknown): ProjectStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (
    s === 'PARKED' ||
    s === 'COMPLETED' ||
    s === 'SIMPLIFIED' ||
    s === 'AUTOPILOT' ||
    s === 'GRADUATED'
  ) {
    return s;
  }
  return 'ACTIVE';
}

export function isAutopilotProjectStatus(status: ProjectStatus | string): boolean {
  const s = String(status ?? '').trim().toUpperCase();
  return s === 'AUTOPILOT' || s === 'GRADUATED';
}

export function normalizeWaitingStatus(val: unknown): WaitingStatus {
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'REPLIED' || s === 'REPLY_RECEIVED') return 'REPLIED';
  if (s === 'RESOLVED' || s === 'DONE' || s === 'CLOSED') return 'RESOLVED';
  if (s === 'CANCELLED' || s === 'CANCELED' || s === 'DISCARD') return 'CANCELLED';
  if (s === 'DUE_72H' || s === 'DUE' || s === 'OVERDUE' || s === 'OVERDUE_72H') return 'DUE_72H';
  return 'WAITING';
}

export function normalizeWaitingType(val: unknown): WaitingType | undefined {
  const s = String(val ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!s) return undefined;
  if (s === 'FOLLOW_UP' || s === 'FOLLOWUP' || s === 'EMAIL' || s === '72H') {
    return 'FOLLOW_UP';
  }
  if (
    s === 'WAITING_DATE' ||
    s === 'WAIT_DATE' ||
    s === 'WAITING_BY_DATE' ||
    s === 'BY_DATE' ||
    s === 'DATE'
  ) {
    return 'WAITING_DATE';
  }
  return undefined;
}

export function isGmailHexThreadRef(val: unknown): boolean {
  return /^[0-9a-f]{12,32}$/i.test(cleanStr(val));
}

export function resolveWaitingType(item: {
  wait_type?: WaitingType | string;
  wait_until_date?: string;
  source?: string;
  thread_ref?: string;
}): WaitingType {
  const explicit = normalizeWaitingType(item.wait_type);
  if (explicit) return explicit;
  if (normalizeIsoDateOnly(item.wait_until_date)) return 'WAITING_DATE';
  if (item.source === 'Tasks' && !isGmailHexThreadRef(item.thread_ref)) return 'WAITING_DATE';
  return 'FOLLOW_UP';
}

export function isWaitingStatusActive(status: WaitingStatus): boolean {
  return status === 'WAITING' || status === 'DUE_72H' || status === 'REPLIED';
}

export function normalizeDraftCreated(val: unknown): DraftCreatedFlag {
  if (val === true) return 'YES';
  const s = String(val ?? '').trim().toUpperCase();
  if (s === 'YES' || s === 'TRUE' || s === '1') return 'YES';
  return 'NO';
}

function normalizeWaitingCompareKey(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .replace(/^(?:\s*(?:re|fw|fwd)\s*:\s*|\s*\[\s*wait\s*\]\s*[:\-–—]?\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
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

export function parseTimestampMs(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return ts;
  }
  const cleaned = String(ts ?? '').trim();
  if (!cleaned) return 0;
  const parsed = Date.parse(cleaned);
  if (!Number.isNaN(parsed)) return parsed;
  const isoLike = Date.parse(cleaned.replace(' ', 'T'));
  return Number.isNaN(isoLike) ? 0 : isoLike;
}

export function parseBrainParkTimestamp(ts: string): number {
  return parseTimestampMs(ts);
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
    .map((r) => {
      const id = cleanStr(r.id) || undefined;
      return {
        ...(id ? { id } : {}),
        timestamp: String(r.timestamp ?? ''),
        raw_text: String(r.raw_text ?? '').trim(),
        lang_detected: normalizeLang(r.lang_detected),
        status: normalizeBrainParkStatus(r.status),
      };
    });
  return sortBrainParkNewestFirst(normalized);
}

export function generateBrainParkId(nowMs: number = Date.now()): string {
  return `bp_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
}

export function matchesBrainParkItem(
  candidate: BrainParkItem,
  target: Pick<BrainParkItem, 'id' | 'timestamp' | 'raw_text'>,
): boolean {
  const candId = cleanStr(candidate.id);
  const targId = cleanStr(target.id);
  if (candId && targId) {
    return candId === targId;
  }
  return (
    cleanStr(candidate.timestamp) === cleanStr(target.timestamp) &&
    cleanStr(candidate.raw_text) === cleanStr(target.raw_text)
  );
}

export function updateBrainParkItemInList(
  items: BrainParkItem[],
  target: Pick<BrainParkItem, 'id' | 'timestamp' | 'raw_text'>,
  patch: { raw_text?: string; status?: 'PARKED' | 'DISCARD' },
): BrainParkItem[] {
  let updated = false;
  const next = (items ?? []).map((item) => {
    if (updated || !matchesBrainParkItem(item, target)) return item;
    updated = true;
    const trimmedText = patch.raw_text !== undefined ? patch.raw_text.trim() : undefined;
    return {
      ...item,
      ...(trimmedText ? { raw_text: trimmedText } : {}),
      ...(patch.status !== undefined ? { status: normalizeBrainParkStatus(patch.status) } : {}),
    };
  });
  return sortBrainParkNewestFirst(next);
}

export function buildUpdateBrainParkPayload(
  target: Pick<BrainParkItem, 'id' | 'timestamp' | 'raw_text'>,
  patch: { raw_text?: string; status?: 'PARKED' | 'DISCARD' },
): Record<string, unknown> {
  return {
    ...(target.id ? { id: target.id } : {}),
    timestamp: target.timestamp,
    prev_raw_text: target.raw_text,
    ...(patch.raw_text !== undefined ? { raw_text: patch.raw_text.trim() } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
  };
}

export function getActiveBrainParkItems(items: BrainParkItem[]): BrainParkItem[] {
  return sortBrainParkNewestFirst(items.filter(isBrainParkActive));
}

function cleanStr(val: unknown): string {
  return String(val ?? '').trim();
}

function toNonNegInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

function parseWaitingMetadataObj(raw: unknown): WaitingMetadata | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const wait_type = normalizeWaitingType(rec.wait_type);
  const wait_until_date = normalizeIsoDateOnly(rec.wait_until_date ?? rec.target_date ?? rec.wait_date);
  const sent_at = cleanStr(rec.sent_at);
  const followup_due_at = cleanStr(rec.followup_due_at);
  const thread_ref = cleanStr(rec.thread_ref);
  const recipient = cleanStr(rec.recipient);
  const subject = cleanStr(rec.subject);
  const recipient_lang = normalizeOptionalLang(rec.recipient_lang);
  const hasNudge = rec.nudge_count !== undefined && rec.nudge_count !== '' && rec.nudge_count !== null;
  const nudge_count = hasNudge ? toNonNegInt(rec.nudge_count, 0) : undefined;

  if (
    !wait_type &&
    !wait_until_date &&
    !sent_at &&
    !followup_due_at &&
    nudge_count === undefined &&
    !thread_ref &&
    !recipient_lang &&
    !recipient &&
    !subject
  ) {
    return undefined;
  }

  return {
    ...(wait_type ? { wait_type } : {}),
    ...(wait_until_date ? { wait_until_date } : {}),
    ...(sent_at ? { sent_at } : {}),
    ...(followup_due_at ? { followup_due_at } : {}),
    ...(nudge_count !== undefined ? { nudge_count } : {}),
    ...(thread_ref ? { thread_ref } : {}),
    ...(recipient_lang ? { recipient_lang } : {}),
    ...(recipient ? { recipient } : {}),
    ...(subject ? { subject } : {}),
  };
}

export function parseKitJson(raw: unknown): {
  fields: KitField[];
  shape: KitShape;
  waitingMeta?: WaitingMetadata;
} {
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
    const waitingMeta = parseWaitingMetadataObj(obj._waiting);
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
      return { fields, shape: 'fields', waitingMeta };
    }
    const fields = Object.entries(obj)
      .filter(([k]) => k !== '_waiting')
      .map(([k, v]) => ({
        label: k,
        val: typeof v === 'string' ? v : JSON.stringify(v),
      }));
    return { fields, shape: 'flat', waitingMeta };
  }
  return { fields: [], shape: 'flat' };
}

export function extractTaskWaitingMetadata(task: TaskItem): WaitingMetadata | undefined {
  return parseWaitingMetadataObj({
    wait_type: task.wait_type,
    wait_until_date: task.wait_until_date,
    sent_at: task.sent_at,
    followup_due_at: task.followup_due_at,
    nudge_count: task.nudge_count,
    thread_ref: task.thread_ref,
    recipient_lang: task.recipient_lang,
    recipient: task.recipient,
  });
}

export function serializeKitJson(
  fields: KitField[],
  shape: KitShape,
  waitingMeta?: WaitingMetadata,
): Record<string, unknown> {
  const clean = fields.filter((f) => f.label.trim() !== '' || f.val.trim() !== '');
  const cleanMeta = parseWaitingMetadataObj(waitingMeta);
  if (shape === 'fields') {
    return {
      fields: clean.map((f) => ({ label: f.label.trim(), val: f.val })),
      ...(cleanMeta ? { _waiting: cleanMeta } : {}),
    };
  }
  const obj: Record<string, unknown> = {};
  for (const f of clean) {
    const key = f.label.trim() || 'Note';
    if (key === '_waiting') continue;
    obj[key] = f.val;
  }
  if (cleanMeta) {
    obj._waiting = cleanMeta;
  }
  return obj;
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function inferKitField(fields: KitField[], pattern: RegExp): string {
  const hit = fields.find((f) => pattern.test(f.label.trim()));
  return hit ? hit.val.trim() : '';
}

function stripWaitPrefix(title: string): string {
  return title.replace(/^\s*\[?\s*WAIT\s*\]?\s*[:\-–—]?\s*/i, '').trim() || title.trim();
}

export function resolveWaitingThreadUrl(val: string): string | null {
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  if (isGmailHexThreadRef(trimmed)) {
    return `https://mail.google.com/mail/#all/${encodeURIComponent(trimmed)}`;
  }
  return null;
}

export function getWaitingGmailUrl(
  item: Pick<WaitingForItem, 'thread_ref' | 'subject' | 'recipient'>,
): string {
  const direct = resolveWaitingThreadUrl(item.thread_ref);
  if (direct) return direct;
  const query = cleanStr(item.subject) || cleanStr(item.recipient);
  if (query) {
    return `https://mail.google.com/mail/#search/${encodeURIComponent(query)}`;
  }
  return 'https://mail.google.com/mail/#inbox';
}

export function computeWaitingTiming(
  item: Pick<WaitingForItem, 'sent_at' | 'followup_due_at'> &
    Partial<Pick<WaitingForItem, 'status' | 'wait_type' | 'wait_until_date' | 'source' | 'thread_ref'>>,
  nowMs: number = Date.now(),
): WaitingTiming {
  const parsedSent = parseTimestampMs(item.sent_at);
  const parsedDue = parseTimestampMs(item.followup_due_at);

  const sentAtMs =
    parsedSent > 0
      ? parsedSent
      : parsedDue > 0
        ? parsedDue - FOLLOWUP_WINDOW_MS
        : nowMs;

  const elapsedHours = Math.max(0, (nowMs - sentAtMs) / 3_600_000);

  if (resolveWaitingType(item) === 'WAITING_DATE') {
    return {
      sentAtMs,
      dueAtMs: 0,
      elapsedHours,
      hoursRemaining: 0,
      overdueHours: 0,
      isOverdue72h: false,
    };
  }

  const dueAtMs = parsedDue > 0 ? parsedDue : sentAtMs + FOLLOWUP_WINDOW_MS;

  if (item.status === 'REPLIED') {
    return {
      sentAtMs,
      dueAtMs,
      elapsedHours,
      hoursRemaining: 0,
      overdueHours: 0,
      isOverdue72h: false,
    };
  }

  const rawHoursRemaining = (dueAtMs - nowMs) / 3_600_000;
  const isOverdue72h = rawHoursRemaining <= 0 || item.status === 'DUE_72H';
  const hoursRemaining = isOverdue72h ? 0 : rawHoursRemaining;
  const overdueHours = rawHoursRemaining <= 0 ? Math.abs(rawHoursRemaining) : 0;

  return {
    sentAtMs,
    dueAtMs,
    elapsedHours,
    hoursRemaining,
    overdueHours,
    isOverdue72h,
  };
}

export function computeWaitingDateTiming(
  item: Pick<WaitingForItem, 'wait_until_date'>,
  nowMs: number = Date.now(),
): WaitingDateTiming {
  const waitUntilDate = normalizeIsoDateOnly(item.wait_until_date) ?? '';
  if (!waitUntilDate) {
    return {
      waitUntilDate: '',
      daysUntilDate: null,
      isDateReached: false,
    };
  }
  const todayStr = formatLocalDateStr(new Date(nowMs));
  const isDateReached = todayStr >= waitUntilDate;
  const daysUntilDate = getDaysUntilDue(waitUntilDate, nowMs);
  return {
    waitUntilDate,
    daysUntilDate,
    isDateReached,
  };
}

const WAITING_DATE_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-US',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

function parseLocalNoonDate(isoDate: string): Date | null {
  const normalized = normalizeIsoDateOnly(isoDate);
  if (!normalized) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatWaitingShortDate(
  isoDate: string,
  lang: Lang,
  nowMs: number = Date.now(),
): string {
  const dt = parseLocalNoonDate(isoDate);
  if (!dt) return isoDate;
  const sameYear = dt.getFullYear() === new Date(nowMs).getFullYear();
  try {
    return new Intl.DateTimeFormat(WAITING_DATE_LOCALE_MAP[lang], {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: '2-digit' }),
    }).format(dt);
  } catch {
    return formatLocalDateStr(dt);
  }
}

export function formatWaitingFullDate(isoDate: string, lang: Lang): string {
  const dt = parseLocalNoonDate(isoDate);
  if (!dt) return isoDate;
  try {
    return new Intl.DateTimeFormat(WAITING_DATE_LOCALE_MAP[lang], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
  } catch {
    return formatLocalDateStr(dt);
  }
}

export function normalizeWaitingForList(rows: unknown): WaitingForItem[] {
  if (!Array.isArray(rows)) return [];
  const items: WaitingForItem[] = [];

  rows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const subject = cleanStr(r.subject ?? r.title ?? r.topic ?? r.item);
    const recipient = cleanStr(r.recipient ?? r.to ?? r.contact ?? r.person);
    const threadRef = cleanStr(r.thread_id ?? r.thread_ref ?? r.gmail_thread ?? r.email_ref);
    const id = cleanStr(r.id ?? r.thread_id ?? r.wait_id ?? r.task_id) || `wf-${idx + 1}`;
    const title_en = cleanStr(r.title_en) || undefined;
    const title_it = cleanStr(r.title_it) || undefined;
    const title_es = cleanStr(r.title_es) || undefined;
    const title_pt = cleanStr(r.title_pt) || undefined;
    if (!subject && !title_en && !recipient && !threadRef && !cleanStr(r.id ?? r.wait_id ?? r.task_id)) {
      return;
    }

    const explicitWaitType = normalizeWaitingType(r.wait_type ?? r.type);
    const waitUntilDate = normalizeIsoDateOnly(r.wait_until_date ?? r.target_date ?? r.wait_date);
    const waitType = resolveWaitingType({
      wait_type: explicitWaitType,
      wait_until_date: waitUntilDate,
      source: 'Waiting_For',
      thread_ref: threadRef,
    });

    const sentAtRaw = cleanStr(r.sent_at ?? r.created_at ?? r.date_sent ?? r.timestamp);
    const dueAtRaw = cleanStr(r.followup_due_at ?? r.due_at ?? r.check_date);
    const sentMs = parseTimestampMs(sentAtRaw);
    const computedDue =
      waitType === 'WAITING_DATE'
        ? ''
        : dueAtRaw || (sentMs > 0 ? new Date(sentMs + FOLLOWUP_WINDOW_MS).toISOString() : '');

    items.push({
      id,
      source: 'Waiting_For',
      task_id: cleanStr(r.task_id) || undefined,
      wait_type: waitType,
      ...(waitUntilDate ? { wait_until_date: waitUntilDate } : {}),
      status: normalizeWaitingStatus(r.status),
      recipient,
      subject: stripWaitPrefix(subject || title_en || recipient || id),
      context: cleanStr(r.context ?? r.project_code),
      sent_at: sentAtRaw,
      followup_due_at: computedDue,
      nudge_count: toNonNegInt(r.nudge_count ?? r.nudges, 0),
      thread_ref: threadRef,
      updated_at: cleanStr(r.updated_at),
      draft_created: normalizeDraftCreated(r.draft_created),
      recipient_lang: normalizeOptionalLang(r.recipient_lang ?? r.lang ?? r.kit_lang),
      qual_tag: cleanStr(r.qual_tag) || 'Peace Protected',
      notes: cleanStr(r.notes),
      ...(title_en ? { title_en } : {}),
      ...(title_it ? { title_it } : {}),
      ...(title_es ? { title_es } : {}),
      ...(title_pt ? { title_pt } : {}),
    });
  });

  return items;
}

export function taskToWaitingItem(task: TaskItem, nowMs: number = Date.now()): WaitingForItem {
  const recipientFromKit = inferKitField(
    task.kit_fields,
    /^(to|recipient|destinatario|para|contact|contatto|contacto|contato|email|advisor|beneficiario|struttura)$/i,
  );
  const threadFromKit = inferKitField(
    task.kit_fields,
    /^(thread|thread_ref|thread_id|gmail|link|url|ref)$/i,
  );
  const threadRef = cleanStr(task.thread_ref) || threadFromKit;
  const waitUntilDate = normalizeIsoDateOnly(task.wait_until_date);
  const waitType = resolveWaitingType({
    wait_type: task.wait_type,
    wait_until_date: waitUntilDate,
    source: 'Tasks',
    thread_ref: threadRef,
  });

  const explicitSent = cleanStr(task.sent_at);
  let sentAt = explicitSent;
  if (!sentAt) {
    if (task.days_open > 0) {
      sentAt = new Date(nowMs - task.days_open * 86_400_000).toISOString();
    } else if (parseTimestampMs(task.updated_at) > 0) {
      sentAt = task.updated_at;
    } else {
      sentAt = new Date(nowMs).toISOString();
    }
  }

  const sentMs = parseTimestampMs(sentAt);
  const followupDueAt =
    waitType === 'WAITING_DATE'
      ? ''
      : cleanStr(task.followup_due_at) ||
        (sentMs > 0 ? new Date(sentMs + FOLLOWUP_WINDOW_MS).toISOString() : '');

  const contextParts = [
    cleanStr(task.context),
    task.project_code && task.project_code !== 'NONE' ? cleanStr(task.project_code) : '',
  ].filter(Boolean);

  return {
    id: task.id,
    source: 'Tasks',
    task_id: task.id,
    wait_type: waitType,
    ...(waitUntilDate ? { wait_until_date: waitUntilDate } : {}),
    status: 'WAITING',
    recipient: cleanStr(task.recipient) || recipientFromKit,
    subject: stripWaitPrefix(task.title_en || task.id),
    context: contextParts.join(' · '),
    sent_at: sentAt,
    followup_due_at: followupDueAt,
    nudge_count: toNonNegInt(task.nudge_count, 0),
    thread_ref: threadRef,
    updated_at: cleanStr(task.updated_at),
    draft_created: 'NO',
    recipient_lang: task.recipient_lang ?? task.kit_lang,
    qual_tag: task.qual_tag || 'Peace Protected',
    notes: cleanStr(task.silent_decay_en),
    title_en: stripWaitPrefix(task.title_en),
    title_it: stripWaitPrefix(task.title_it || task.title_en),
    title_es: stripWaitPrefix(task.title_es || task.title_en),
    title_pt: stripWaitPrefix(task.title_pt || task.title_en),
  };
}

export function getWaitingDisplaySubject(item: WaitingForItem, lang: Lang): string {
  switch (lang) {
    case 'IT':
      return cleanStr(item.title_it) || cleanStr(item.subject) || cleanStr(item.title_en) || item.id;
    case 'ES':
      return cleanStr(item.title_es) || cleanStr(item.subject) || cleanStr(item.title_en) || item.id;
    case 'PT':
      return cleanStr(item.title_pt) || cleanStr(item.subject) || cleanStr(item.title_en) || item.id;
    default:
      return cleanStr(item.title_en) || cleanStr(item.subject) || item.id;
  }
}

export function partitionWaitingItems(
  snapshot: Pick<KineticSnapshot, 'tasks' | 'waitingFor'>,
  nowMs: number = Date.now(),
): PartitionedWaitingItems {
  // Deduplicate Waiting_For rows sharing the same thread_ref or id, keeping the latest by updated_at/sent_at.
  const dedupedMap = new Map<string, { item: WaitingForItem; ts: number; idx: number }>();
  (snapshot.waitingFor ?? []).forEach((w, idx) => {
    const normThread = cleanStr(w.thread_ref).toLowerCase();
    const key = normThread ? `thread:${normThread}` : `id:${cleanStr(w.id).toLowerCase()}`;
    const ts = parseTimestampMs(w.updated_at || w.sent_at);
    const existing = dedupedMap.get(key);
    if (!existing || ts > existing.ts || (ts === existing.ts && idx >= existing.idx)) {
      dedupedMap.set(key, { item: w, ts, idx });
    }
  });

  const dedupedTabItems = Array.from(dedupedMap.values()).map((entry) => entry.item);

  // Track all thread_refs present in Waiting_For (including RESOLVED) so Tasks WAIT rows don't resurrect them.
  const seenIds = new Set<string>();
  const seenThreads = new Set<string>();
  const seenSignatures = new Set<string>();
  const combined: WaitingForItem[] = [];

  for (const w of dedupedTabItems) {
    const normThread = cleanStr(w.thread_ref).toLowerCase();
    if (normThread) seenThreads.add(normThread);
    if (!isWaitingStatusActive(w.status)) continue;

    seenIds.add(w.id);
    if (w.task_id) seenIds.add(w.task_id);
    const recKey = normalizeWaitingCompareKey(w.recipient);
    const subKey = normalizeWaitingCompareKey(w.subject);
    if (recKey && subKey) seenSignatures.add(`${recKey}::${subKey}`);
    combined.push(w);
  }

  for (const tk of snapshot.tasks ?? []) {
    if (tk.status !== 'WAIT') continue;
    if (seenIds.has(tk.id)) continue;
    const mapped = taskToWaitingItem(tk, nowMs);
    const normThread = cleanStr(mapped.thread_ref).toLowerCase();
    if (normThread && seenThreads.has(normThread)) continue;
    const recKey = normalizeWaitingCompareKey(mapped.recipient);
    const subKey = normalizeWaitingCompareKey(mapped.subject);
    if (recKey && subKey && seenSignatures.has(`${recKey}::${subKey}`)) continue;

    seenIds.add(tk.id);
    if (normThread) seenThreads.add(normThread);
    if (recKey && subKey) seenSignatures.add(`${recKey}::${subKey}`);
    combined.push(mapped);
  }

  const followUpEntries: NormalizedWaitingEntry[] = [];
  const waitingDateEntries: NormalizedWaitingEntry[] = [];

  for (const item of combined) {
    const waitType = resolveWaitingType(item);
    const timing = computeWaitingTiming({ ...item, wait_type: waitType }, nowMs);
    if (waitType === 'WAITING_DATE') {
      waitingDateEntries.push({
        item: { ...item, wait_type: waitType },
        waitType,
        timing,
        dateTiming: computeWaitingDateTiming(item, nowMs),
      });
    } else {
      followUpEntries.push({
        item: { ...item, wait_type: waitType },
        waitType,
        timing,
      });
    }
  }

  const replied = followUpEntries
    .filter((e) => e.item.status === 'REPLIED')
    .sort((a, b) => {
      const bTs = parseTimestampMs(b.item.updated_at || b.item.sent_at);
      const aTs = parseTimestampMs(a.item.updated_at || a.item.sent_at);
      return bTs - aTs;
    });

  const dueNow = followUpEntries
    .filter((e) => e.item.status !== 'REPLIED' && e.timing.isOverdue72h)
    .sort((a, b) => a.timing.dueAtMs - b.timing.dueAtMs);

  const within72h = followUpEntries
    .filter((e) => e.item.status !== 'REPLIED' && !e.timing.isOverdue72h)
    .sort((a, b) => a.timing.dueAtMs - b.timing.dueAtMs);

  const compareByTargetDate = (a: NormalizedWaitingEntry, b: NormalizedWaitingEntry): number => {
    const da = a.dateTiming?.waitUntilDate || '';
    const db = b.dateTiming?.waitUntilDate || '';
    if (da && db && da !== db) return da.localeCompare(db);
    if (da && !db) return -1;
    if (!da && db) return 1;
    return parseTimestampMs(a.item.sent_at) - parseTimestampMs(b.item.sent_at);
  };

  const readyNow = waitingDateEntries
    .filter((e) => Boolean(e.dateTiming?.isDateReached))
    .sort(compareByTargetDate);

  const upcoming = waitingDateEntries
    .filter((e) => !e.dateTiming?.isDateReached)
    .sort(compareByTargetDate);

  return {
    followUps: {
      replied,
      dueNow,
      within72h,
      all: [...replied, ...dueNow, ...within72h],
    },
    waitingByDate: {
      readyNow,
      upcoming,
      all: [...readyNow, ...upcoming],
    },
  };
}

export function getActiveWaitingItems(
  snapshot: Pick<KineticSnapshot, 'tasks' | 'waitingFor'>,
  nowMs: number = Date.now(),
): PartitionedWaitingItems & {
  replied: NormalizedWaitingEntry[];
  dueNow: NormalizedWaitingEntry[];
  waitingSoon: NormalizedWaitingEntry[];
  all: NormalizedWaitingEntry[];
} {
  const partitioned = partitionWaitingItems(snapshot, nowMs);
  return {
    ...partitioned,
    replied: partitioned.followUps.replied,
    dueNow: partitioned.followUps.dueNow,
    waitingSoon: partitioned.followUps.within72h,
    all: [
      ...partitioned.followUps.replied,
      ...partitioned.followUps.dueNow,
      ...partitioned.waitingByDate.readyNow,
      ...partitioned.followUps.within72h,
      ...partitioned.waitingByDate.upcoming,
    ],
  };
}

export function getActionableWaitingCounts(partitioned: PartitionedWaitingItems): {
  totalCount: number;
  followUpCount: number;
  waitingByDateCount: number;
  repliedCount: number;
  due72hCount: number;
  dateReadyCount: number;
  amberAlertCount: number;
  actionableCount: number;
} {
  const followUpCount = partitioned.followUps.all.length;
  const waitingByDateCount = partitioned.waitingByDate.all.length;
  const repliedCount = partitioned.followUps.replied.length;
  const due72hCount = partitioned.followUps.dueNow.length;
  const dateReadyCount = partitioned.waitingByDate.readyNow.length;
  const amberAlertCount = due72hCount + dateReadyCount;
  return {
    totalCount: followUpCount + waitingByDateCount,
    followUpCount,
    waitingByDateCount,
    repliedCount,
    due72hCount,
    dateReadyCount,
    amberAlertCount,
    actionableCount: repliedCount + amberAlertCount,
  };
}

export function parseAutopilotCounter(val: string): number | null {
  const match = String(val ?? '').match(/\d+/);
  return match ? Number(match[0]) : null;
}

export function isDailyCareAutopilotItem(
  item: Pick<AutopilotItem, 'category' | 'frequency' | 'title'> &
    Partial<Pick<AutopilotItem, 'title_en' | 'title_it' | 'title_es' | 'title_pt'>>,
): boolean {
  const haystack = [
    item.category,
    item.title,
    item.title_en,
    item.title_it,
    item.title_es,
    item.title_pt,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    haystack.includes('health floor') ||
    haystack.includes('couple care') ||
    haystack.includes('health') ||
    haystack.includes('care') ||
    haystack.includes('couple') ||
    haystack.includes('salud') ||
    haystack.includes('salute') ||
    haystack.includes('saúde') ||
    haystack.includes('saude') ||
    haystack.includes('pareja') ||
    haystack.includes('coppia') ||
    haystack.includes('casal')
  );
}

export function isAutopilotTargetReached(statusValue: string, targetValue: string): boolean {
  const statusUpper = String(statusValue ?? '').trim().toUpperCase();
  if (
    statusUpper === 'DONE' ||
    statusUpper === 'COMPLETED' ||
    statusUpper === 'YES' ||
    statusUpper === 'TRUE'
  ) {
    return true;
  }
  const targetNum = parseAutopilotCounter(targetValue);
  const statusNum = parseAutopilotCounter(statusValue);
  if (targetNum !== null && targetNum > 0 && statusNum !== null) {
    return statusNum >= targetNum;
  }
  const targetUpper = String(targetValue ?? '').trim().toUpperCase();
  return Boolean(statusUpper) && Boolean(targetUpper) && statusUpper === targetUpper;
}

export const AUTOPILOT_DUE_WINDOW_DAYS = 7;

const VALID_AUTOPILOT_STATUSES = new Set<AutopilotStatus>([
  'ACTIVE',
  'AUTOMATED',
  'SCHEDULED',
  'PAUSED',
  'ARCHIVED',
]);

const VALID_AUTOPILOT_LAYERS = new Set<AutopilotLayer>([
  'CONQUERED',
  'FLOOR',
  'WATCHER',
  'ARCHIVED',
]);

export function normalizeAutopilotStatus(val: unknown): AutopilotStatus | undefined {
  const s = cleanStr(val).toUpperCase() as AutopilotStatus;
  return VALID_AUTOPILOT_STATUSES.has(s) ? s : undefined;
}

export function normalizeAutopilotLayer(val: unknown): AutopilotLayer | undefined {
  const s = cleanStr(val).toUpperCase() as AutopilotLayer;
  return VALID_AUTOPILOT_LAYERS.has(s) ? s : undefined;
}

export function normalizeIsoDateOnly(val: unknown): string | undefined {
  const cleaned = cleanStr(val);
  if (!cleaned) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
  const parsed = Date.parse(cleaned);
  if (Number.isNaN(parsed)) return undefined;
  return formatLocalDateStr(new Date(parsed));
}

export function normalizeIntervalDays(val: unknown): number | undefined {
  const raw = cleanStr(val);
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n);
}

export function normalizePriceWatchStatus(val: unknown): string {
  const s = cleanStr(val).toUpperCase();
  return s || 'WATCHING';
}

export function normalizeSafeExternalUrl(val: unknown): string | undefined {
  const cleaned = cleanStr(val);
  if (!cleaned) return undefined;
  return /^https?:\/\/\S+$/i.test(cleaned) ? cleaned : undefined;
}

const INACTIVE_AUTOPILOT_STATUSES = new Set(['ARCHIVED', 'DISABLED', 'INACTIVE', 'PAUSED']);

export function isAutopilotItemHidden(item: AutopilotItem): boolean {
  const apStatus = normalizeAutopilotStatus(item.autopilot_status);
  if (apStatus === 'ARCHIVED' || apStatus === 'PAUSED') return true;
  const layer = normalizeAutopilotLayer(item.layer);
  if (layer === 'ARCHIVED') return true;
  const statusUpper = cleanStr(item.status_value).toUpperCase();
  return INACTIVE_AUTOPILOT_STATUSES.has(statusUpper);
}

export function getActiveAutopilotItems(items: AutopilotItem[]): AutopilotItem[] {
  return (items ?? []).filter((item) => {
    if (!cleanStr(getAutopilotTitle(item, 'EN'))) return false;
    return !isAutopilotItemHidden(item);
  });
}

function parseLocalDateMidnightMs(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.getTime();
}

export function getDaysUntilDue(
  nextDueDate?: string,
  nowMs: number = Date.now(),
): number | null {
  const normalized = normalizeIsoDateOnly(nextDueDate);
  if (!normalized) return null;
  const dueMs = parseLocalDateMidnightMs(normalized);
  if (dueMs === null) return null;
  const nowDate = new Date(nowMs);
  const todayMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  return Math.round((dueMs - todayMs) / 86_400_000);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) {
    const base = new Date();
    base.setDate(base.getDate() + Math.round(days));
    return formatLocalDateStr(base);
  }
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  dt.setDate(dt.getDate() + Math.round(days));
  return formatLocalDateStr(dt);
}

export function isConqueredLayerAutopilotItem(item: AutopilotItem): boolean {
  const apStatus = normalizeAutopilotStatus(item.autopilot_status);
  if (apStatus === 'AUTOMATED' || apStatus === 'SCHEDULED') return true;
  return normalizeAutopilotLayer(item.layer) === 'CONQUERED';
}

export function isAutopilotItemDue(
  item: AutopilotItem,
  nowMs: number = Date.now(),
  windowDays: number = AUTOPILOT_DUE_WINDOW_DAYS,
): boolean {
  if (isAutopilotItemHidden(item)) return false;
  if (!isConqueredLayerAutopilotItem(item)) return false;
  const days = getDaysUntilDue(item.next_due_date, nowMs);
  return days !== null && days <= windowDays;
}

export function partitionAutopilotItems(
  items: AutopilotItem[],
  nowMs: number = Date.now(),
  windowDays: number = AUTOPILOT_DUE_WINDOW_DAYS,
): {
  dueNow: AutopilotItem[];
  standingConquered: AutopilotItem[];
  sleeping: AutopilotItem[];
  floors: AutopilotItem[];
} {
  const active = getActiveAutopilotItems(items);
  const dueEntries: { item: AutopilotItem; days: number }[] = [];
  const sleepingEntries: { item: AutopilotItem; days: number }[] = [];
  const standingConquered: AutopilotItem[] = [];
  const floors: AutopilotItem[] = [];

  for (const item of active) {
    if (isConqueredLayerAutopilotItem(item)) {
      const days = getDaysUntilDue(item.next_due_date, nowMs);
      if (days !== null && days <= windowDays) {
        dueEntries.push({ item, days });
      } else if (days !== null && days > windowDays) {
        sleepingEntries.push({ item, days });
      } else {
        standingConquered.push(item);
      }
      continue;
    }

    if (normalizeAutopilotLayer(item.layer) === 'WATCHER') {
      continue;
    }

    floors.push(item);
  }

  dueEntries.sort((a, b) => a.days - b.days);
  sleepingEntries.sort((a, b) => a.days - b.days);

  return {
    dueNow: dueEntries.map((e) => e.item),
    standingConquered,
    sleeping: sleepingEntries.map((e) => e.item),
    floors,
  };
}

export function computeDueAutopilotCompletion(
  item: AutopilotItem,
  nowMs: number = Date.now(),
): {
  patch: AutopilotUpdatePatch;
  nextItem: AutopilotItem;
  retired: boolean;
} {
  const todayStr = formatLocalDateStr(new Date(nowMs));
  const targetNum = parseAutopilotCounter(item.target_value) ?? 1;
  const currentNum = parseAutopilotCounter(item.status_value) ?? 0;
  const intervalDays = normalizeIntervalDays(item.interval_days) ?? 0;
  const dueStr = normalizeIsoDateOnly(item.next_due_date);
  const baseDateStr = dueStr && dueStr > todayStr ? dueStr : todayStr;

  let patch: AutopilotUpdatePatch;
  let retired = false;

  if (targetNum > 1) {
    const nextCount = Math.min(targetNum, currentNum + 1);
    if (nextCount >= targetNum) {
      patch = { status_value: String(nextCount), autopilot_status: 'ARCHIVED' };
      retired = true;
    } else {
      patch = {
        status_value: String(nextCount),
        ...(intervalDays > 0 ? { next_due_date: addDaysToDateStr(baseDateStr, intervalDays) } : {}),
      };
    }
  } else if (intervalDays > 0) {
    patch = {
      status_value: item.status_value,
      next_due_date: addDaysToDateStr(baseDateStr, intervalDays),
      ...(item.autopilot_status ? { autopilot_status: item.autopilot_status } : {}),
    };
  } else {
    patch = { status_value: '1', autopilot_status: 'ARCHIVED' };
    retired = true;
  }

  return {
    patch,
    nextItem: { ...item, ...patch },
    retired,
  };
}

export function clampAutopilotStep(
  currentStatusValue: string,
  delta: number,
  targetValue?: string,
): number {
  const current = parseAutopilotCounter(currentStatusValue) ?? 0;
  if (delta < 0) {
    return Math.max(0, current + delta);
  }
  if (delta > 0) {
    const target = targetValue !== undefined ? parseAutopilotCounter(targetValue) : null;
    if (target !== null && target > 0) {
      return Math.min(target, current + delta);
    }
    return current + delta;
  }
  return Math.max(0, current);
}

export function shouldRevokeAutopilotWellnessLog(
  item: AutopilotItem,
  prevStatus: string,
  nextStatus: string,
): boolean {
  return (
    isDailyCareAutopilotItem(item) &&
    isAutopilotTargetReached(prevStatus, item.target_value) &&
    !isAutopilotTargetReached(nextStatus, item.target_value)
  );
}

export function revokeAutopilotLogForDay(
  log: WellnessLogItem[],
  autopilotId: string,
  romeDateKey: string,
): { nextLog: WellnessLogItem[]; removed: boolean } {
  const targetDay = getRomeDateKey(romeDateKey);
  const normId = cleanStr(autopilotId).toLowerCase();
  if (!targetDay || !normId) {
    return { nextLog: log ?? [], removed: false };
  }
  const source = log ?? [];
  const nextLog = source.filter((entry) => {
    if (!isWellnessAutopilotEntry(entry)) return true;
    if (getRomeDateKey(entry.date) !== targetDay) return true;
    return cleanStr(entry.task_id).toLowerCase() !== normId;
  });
  return { nextLog, removed: nextLog.length < source.length };
}

export function buildUpdateAutopilotPayload(
  id: string,
  patch: AutopilotUpdatePatch,
): Record<string, unknown> {
  return {
    id,
    ...(patch.status_value !== undefined ? { status_value: patch.status_value } : {}),
    ...(patch.next_due_date !== undefined ? { next_due_date: patch.next_due_date } : {}),
    ...(patch.autopilot_status !== undefined ? { autopilot_status: patch.autopilot_status } : {}),
    ...(patch.revoke_wellness_log ? { revoke_wellness_log: true } : {}),
    ...(patch.revoke_date ? { revoke_date: patch.revoke_date } : {}),
  };
}

export function isPriceWatchArchived(item: Pick<PriceWatchItem, 'status'>): boolean {
  return cleanStr(item.status).toUpperCase() === 'ARCHIVED';
}

export function partitionPriceWatchItems(items: PriceWatchItem[]): {
  activeWatchers: PriceWatchItem[];
  pendingSetup: PriceWatchItem[];
} {
  const activeWatchers: PriceWatchItem[] = [];
  const pendingSetup: PriceWatchItem[] = [];

  for (const item of items ?? []) {
    const status = cleanStr(item.status).toUpperCase();
    if (status === 'ARCHIVED' || status === 'ACQUIRED' || status === 'DONE') {
      continue;
    }
    const hasTool = cleanStr(item.watcher_tool).length > 0;
    if (status === 'ACTIVE_WATCHER' || ((status === 'WATCHING' || status === 'TRIGGERED') && hasTool)) {
      activeWatchers.push(item);
      continue;
    }
    pendingSetup.push(item);
  }

  return { activeWatchers, pendingSetup };
}

export const ROME_TIMEZONE = 'Europe/Rome';
export const FAIR_METER_DAY_ACTION = 'FAIR_METER_DAY';
export const FAIR_METER_DAY_TASK_ID = 'DAILY_METER';
export const FAIR_METER_DAY_QUAL_TAG = 'Daily Meter';
export const FAIR_METER_DAY_PTS_TAG = 'pts';
export const DAILY_FAIR_METER_MIN_PEAK = 10;

const ROME_DATE_KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: ROME_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ROME_HOUR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: ROME_TIMEZONE,
  hour: '2-digit',
  hour12: false,
});

const DAILY_METER_SHORT_LOCALE_MAP: Record<Lang, string> = {
  EN: 'en-GB',
  IT: 'it-IT',
  ES: 'es-ES',
  PT: 'pt-BR',
};

export function getRomeDateKey(input?: Date | number | string): string {
  if (input === undefined) {
    return ROME_DATE_KEY_FORMATTER.format(new Date());
  }
  if (typeof input === 'string') {
    const cleaned = input.trim();
    if (!cleaned) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
    const parsedMs = parseTimestampMs(cleaned);
    if (parsedMs <= 0) return '';
    return ROME_DATE_KEY_FORMATTER.format(new Date(parsedMs));
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return '';
    return ROME_DATE_KEY_FORMATTER.format(new Date(input));
  }
  if (Number.isNaN(input.getTime())) return '';
  return ROME_DATE_KEY_FORMATTER.format(input);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanStr(dateKey));
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Math.round(deltaDays)));
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function diffDateKeys(laterKey: string, earlierKey: string): number {
  const lm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanStr(laterKey));
  const em = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanStr(earlierKey));
  if (!lm || !em) return 0;
  const laterUtc = Date.UTC(Number(lm[1]), Number(lm[2]) - 1, Number(lm[3]));
  const earlierUtc = Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]));
  return Math.round((laterUtc - earlierUtc) / 86_400_000);
}

export function getRomeIsoWeekLabel(input?: Date | number | string): string {
  const dateKey = getRomeDateKey(input) || getRomeDateKey();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return '';
  const tmp = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function romeDateKeyToMidnightMs(dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanStr(dateKey));
  if (!m) return 0;
  const utcMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  const romeHour = Number(ROME_HOUR_FORMATTER.format(new Date(utcMidnight))) % 24;
  return utcMidnight - romeHour * 3_600_000;
}

export function getRomeHour(input: Date | number = Date.now()): number {
  const dt = typeof input === 'number' ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) return 0;
  return Number(ROME_HOUR_FORMATTER.format(dt)) % 24;
}

export function getCoreGateWindow(romeHour: number): CoreGateWindow {
  if (romeHour < 12) return 'morning';
  if (romeHour < 19) return 'midday';
  return 'evening';
}

export function parseDailyExplicitHour(frequency: string): number | null {
  const match = /^daily\s+(\d{1,2})(?::(\d{2}))?/i.exec(cleanStr(frequency));
  if (!match) return null;
  const hour = Number(match[1]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  return hour;
}

export function isCoreFloorItem(item: AutopilotItem): boolean {
  if (isAutopilotItemHidden(item)) return false;
  if (!cleanStr(getAutopilotTitle(item, 'EN'))) return false;
  if (isConqueredLayerAutopilotItem(item)) return false;
  if (normalizeAutopilotLayer(item.layer) === 'WATCHER') return false;
  return true;
}

export function isDailyCoreFloor(item: AutopilotItem): boolean {
  if (!isCoreFloorItem(item)) return false;
  if (!/^daily\b/i.test(cleanStr(item.frequency))) return false;
  const target = parseAutopilotCounter(item.target_value) ?? 1;
  return target >= 1 && target <= 5;
}

export function isWeeklyCoreFloor(item: AutopilotItem): boolean {
  if (!isCoreFloorItem(item)) return false;
  if (!/^weekly\b/i.test(cleanStr(item.frequency))) return false;
  const target = parseAutopilotCounter(item.target_value) ?? 1;
  return target >= 1 && target <= 5;
}

export function isProjectLinkedTask(task: Pick<TaskItem, 'project_code'>): boolean {
  const code = cleanStr(task.project_code).toUpperCase();
  return Boolean(code) && code !== 'NONE';
}

export function evaluateCoreGate(
  autopilotItems: AutopilotItem[],
  nowMs: number = Date.now(),
  overrideDateKey?: string,
): CoreGateEvaluation {
  const dateKey = getRomeDateKey(nowMs);
  const romeHour = getRomeHour(nowMs);
  const window = getCoreGateWindow(romeHour);
  const requiredItems: CoreGateRequirement[] = [];
  const missingItems: CoreGateRequirement[] = [];

  for (const item of autopilotItems ?? []) {
    if (!isDailyCoreFloor(item)) continue;
    const target = parseAutopilotCounter(item.target_value) ?? 1;
    const rawCurrent = parseAutopilotCounter(item.status_value) ?? 0;
    const current = isAutopilotTargetReached(item.status_value, item.target_value)
      ? Math.max(rawCurrent, target)
      : rawCurrent;
    const dueHour = parseDailyExplicitHour(item.frequency);

    let required: number;
    if (dueHour !== null) {
      if (romeHour < dueHour) continue;
      required = 1;
    } else if (target >= 3) {
      required = window === 'morning' ? 1 : window === 'midday' ? 2 : Math.min(target, 3);
    } else if (target === 2) {
      required = window === 'evening' ? 2 : 1;
    } else {
      required = 1;
    }

    const req: CoreGateRequirement = {
      item,
      current,
      required,
      target,
      met: current >= required,
      ...(dueHour !== null ? { dueHour } : {}),
    };
    requiredItems.push(req);
    if (!req.met) {
      missingItems.push(req);
    }
  }

  const normalizedOverride = normalizeIsoDateOnly(overrideDateKey);
  const overriddenToday = Boolean(normalizedOverride && dateKey && normalizedOverride === dateKey);
  const unlocked = overriddenToday || missingItems.length === 0;

  return {
    unlocked,
    window,
    romeHour,
    dateKey,
    requiredItems,
    missingItems,
    overriddenToday,
  };
}

export function computeCoreFloorResets(
  items: AutopilotItem[],
  nowMs: number = Date.now(),
  lastDailyResetDate?: string,
  lastWeeklyResetWeek?: string,
): {
  todayKey: string;
  currentWeek: string;
  dailyDue: boolean;
  weeklyDue: boolean;
  shouldRecordDaily: boolean;
  shouldRecordWeekly: boolean;
  itemsToReset: AutopilotItem[];
  nextAutopilot: AutopilotItem[];
} {
  const todayKey = getRomeDateKey(nowMs);
  const currentWeek = getRomeIsoWeekLabel(nowMs);
  const normLastDaily = normalizeIsoDateOnly(lastDailyResetDate) ?? '';
  const normLastWeekly = cleanStr(lastWeeklyResetWeek);

  const dailyDue = Boolean(normLastDaily && todayKey && todayKey > normLastDaily);
  const weeklyDue = Boolean(normLastWeekly && currentWeek && currentWeek > normLastWeekly);
  const shouldRecordDaily = Boolean(todayKey && todayKey !== normLastDaily);
  const shouldRecordWeekly = Boolean(currentWeek && currentWeek !== normLastWeekly);

  const itemsToReset: AutopilotItem[] = [];
  const resetIds = new Set<string>();

  for (const item of items ?? []) {
    const matchesReset =
      (dailyDue && isDailyCoreFloor(item)) || (weeklyDue && isWeeklyCoreFloor(item));
    if (!matchesReset) continue;
    const current = parseAutopilotCounter(item.status_value) ?? 0;
    if (current > 0) {
      itemsToReset.push(item);
      resetIds.add(item.id);
    }
  }

  const nextAutopilot =
    resetIds.size > 0
      ? (items ?? []).map((item) => (resetIds.has(item.id) ? { ...item, status_value: '0' } : item))
      : items ?? [];

  return {
    todayKey,
    currentWeek,
    dailyDue,
    weeklyDue,
    shouldRecordDaily,
    shouldRecordWeekly,
    itemsToReset,
    nextAutopilot,
  };
}

export function isRomeHolidayToday(holidayDatesCsv: string, nowMs: number = Date.now()): boolean {
  const todayKey = getRomeDateKey(nowMs);
  if (!todayKey) return false;
  const md = todayKey.slice(5);
  return holidayDatesCsv
    .split(',')
    .map((s) => s.trim())
    .includes(md);
}

export function formatDailyMeterDateLabel(
  dateKey: string,
  lang: Lang,
  isToday: boolean,
  todayLabel: string,
): string {
  if (isToday) return todayLabel;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanStr(dateKey));
  if (!m) return dateKey;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0));
  if (Number.isNaN(dt.getTime())) return dateKey;
  try {
    const raw = new Intl.DateTimeFormat(DAILY_METER_SHORT_LOCALE_MAP[lang], {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt);
    if (lang === 'PT') {
      return raw.replace(/\s+de\s+/i, ' ').replace(/\.$/, '');
    }
    return raw;
  } catch {
    return `${m[3]}/${m[2]}`;
  }
}

export function isFairMeterDayEntry(
  entry: Pick<WellnessLogItem, 'action_type'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  const action = String(entry.action_type ?? '').trim().toUpperCase();
  if (action === FAIR_METER_DAY_ACTION) return true;
  const taskId = String(entry.task_id ?? '').trim().toUpperCase();
  return taskId === FAIR_METER_DAY_TASK_ID && action.startsWith('FAIR_METER');
}

export function isSyntheticSeedTaskId(taskId?: string): boolean {
  return /^sys_/i.test(cleanStr(taskId));
}

export function isSyntheticSeedEntry(entry: Partial<Pick<WellnessLogItem, 'task_id'>>): boolean {
  return isSyntheticSeedTaskId(entry.task_id);
}

const WELLNESS_COMPLETION_ACTIONS = new Set([
  'COMPLETION',
  'COMPLETE',
  'COMPLETED',
  'DONE',
  'TASK_COMPLETE',
  'TASK_COMPLETED',
]);

export function isWellnessCompletionEntry(
  entry: Pick<WellnessLogItem, 'action_type'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  if (isFairMeterDayEntry(entry)) return false;
  return WELLNESS_COMPLETION_ACTIONS.has(String(entry.action_type ?? '').trim().toUpperCase());
}

const WELLNESS_SIMPLIFICATION_ACTIONS = new Set([
  'SIMPLIFY',
  'SIMPLIFICATION',
  'SIMPLIFIED',
]);

export function isWellnessSimplificationEntry(
  entry: Pick<WellnessLogItem, 'action_type'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  if (isFairMeterDayEntry(entry)) return false;
  return WELLNESS_SIMPLIFICATION_ACTIONS.has(String(entry.action_type ?? '').trim().toUpperCase());
}

const WELLNESS_GRADUATION_ACTIONS = new Set([
  'GRADUATE',
  'GRADUATED',
  'GRADUATION',
]);

export function isWellnessProjectConquestEntry(
  entry: Pick<WellnessLogItem, 'action_type'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  if (isFairMeterDayEntry(entry) || isSyntheticSeedEntry(entry)) return false;
  if (isWellnessSimplificationEntry(entry)) return true;
  return WELLNESS_GRADUATION_ACTIONS.has(String(entry.action_type ?? '').trim().toUpperCase());
}

export function getConqueredProjectsForToday(
  projects: ProjectItem[],
  wellnessLog: WellnessLogItem[],
  nowMs: number = Date.now(),
): ProjectItem[] {
  const todayKey = getRomeDateKey(nowMs);
  if (!todayKey) return [];

  const todayConquests = (wellnessLog ?? []).filter(
    (entry) => isWellnessProjectConquestEntry(entry) && getRomeDateKey(entry.date) === todayKey,
  );
  if (todayConquests.length === 0) return [];

  const projectCodeSet = new Set(
    (projects ?? []).map((p) => cleanStr(p.code).toLowerCase()).filter(Boolean),
  );

  return (projects ?? []).filter((p) => {
    if (p.status !== 'SIMPLIFIED' && !isAutopilotProjectStatus(p.status)) {
      return false;
    }
    const pCode = cleanStr(p.code).toLowerCase();
    const titleCandidates = [p.title, p.title_en, p.title_it, p.title_es, p.title_pt, p.code]
      .map((s) => normalizeSimplifyNote(s ?? ''))
      .filter((s) => s.length >= 2);

    return todayConquests.some((entry) => {
      const entryTaskId = isRealRefId(entry.task_id) ? cleanStr(entry.task_id).toLowerCase() : '';
      if (entryTaskId && pCode && entryTaskId === pCode) return true;
      // Do not fuzzy-match a log row that explicitly belongs to a different project code.
      if (entryTaskId && projectCodeSet.has(entryTaskId) && entryTaskId !== pCode) {
        return false;
      }
      const normNote = normalizeSimplifyNote(entry.notes);
      if (!normNote) return false;
      return titleCandidates.some((candidate) => normNote.includes(candidate));
    });
  });
}

const WELLNESS_AUTOPILOT_ACTIONS = new Set([
  'AUTOPILOT',
  'AUTOPILOT_WIN',
]);

export function isWellnessAutopilotEntry(
  entry: Pick<WellnessLogItem, 'action_type'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  if (isFairMeterDayEntry(entry)) return false;
  return WELLNESS_AUTOPILOT_ACTIONS.has(String(entry.action_type ?? '').trim().toUpperCase());
}

export function isWellnessFulfillmentEntry(
  entry: Pick<WellnessLogItem, 'action_type' | 'qual_tag'> & Partial<Pick<WellnessLogItem, 'task_id'>>,
): boolean {
  if (
    isFairMeterDayEntry(entry) ||
    isWellnessCompletionEntry(entry) ||
    isWellnessSimplificationEntry(entry)
  ) {
    return false;
  }
  const action = String(entry.action_type ?? '').trim().toUpperCase();
  if (
    action === 'REST' ||
    action === 'FULFILLMENT' ||
    action === 'JOY' ||
    isWellnessAutopilotEntry(entry)
  ) {
    return true;
  }
  const tag = String(entry.qual_tag ?? '').trim().toLowerCase();
  return tag.includes('fulfill');
}

export function isWellnessEnergyEntry(
  entry: Pick<WellnessLogItem, 'qual_tag'> &
    Partial<Pick<WellnessLogItem, 'action_type' | 'task_id'>>,
): boolean {
  if (entry.action_type !== undefined && isFairMeterDayEntry({ action_type: entry.action_type, task_id: entry.task_id })) {
    return false;
  }
  return String(entry.qual_tag ?? '').trim().toLowerCase().includes('energy');
}

export function formatLocalDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWellnessEntryLocalDateStr(dateStr: string): string {
  return getRomeDateKey(dateStr);
}

export function normalizeSimplifyNote(notes: string): string {
  return String(notes ?? '')
    .trim()
    .toLowerCase()
    .replace(/[→—–]+/g, '->')
    .replace(/\s*->\s*/g, ' -> ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRealRefId(rawId: string): boolean {
  const upper = cleanStr(rawId).toUpperCase();
  return Boolean(upper) && upper !== 'MANUAL' && upper !== 'NONE';
}

export function hasSimplifyLogForDay(
  log: WellnessLogItem[],
  projectCode: string,
  notes: string,
  localDateStr: string,
): boolean {
  const targetDay = getRomeDateKey(localDateStr);
  if (!targetDay) return false;
  const normCode = isRealRefId(projectCode) ? cleanStr(projectCode).toLowerCase() : '';
  const normNote = normalizeSimplifyNote(notes);
  if (!normCode && !normNote) return false;

  return (log ?? []).some((entry) => {
    if (!isWellnessSimplificationEntry(entry)) return false;
    if (getRomeDateKey(entry.date) !== targetDay) return false;
    const entryCode = isRealRefId(entry.task_id) ? cleanStr(entry.task_id).toLowerCase() : '';
    if (normCode && entryCode && entryCode === normCode) return true;
    const entryNote = normalizeSimplifyNote(entry.notes);
    if (normNote && entryNote && entryNote === normNote) return true;
    return false;
  });
}

export function hasAutopilotLogForDay(
  log: WellnessLogItem[],
  autopilotId: string,
  localDateStr: string,
): boolean {
  const targetDay = getRomeDateKey(localDateStr);
  const normId = isRealRefId(autopilotId) ? cleanStr(autopilotId).toLowerCase() : '';
  if (!targetDay || !normId) return false;

  return (log ?? []).some((entry) => {
    if (!isWellnessAutopilotEntry(entry)) return false;
    if (getRomeDateKey(entry.date) !== targetDay) return false;
    return cleanStr(entry.task_id).toLowerCase() === normId;
  });
}

export function dedupeWellnessLog(log: WellnessLogItem[]): WellnessLogItem[] {
  const sorted = (log ?? [])
    .filter((entry) => !isFairMeterDayEntry(entry))
    .map((entry, idx) => ({ entry, idx, parsed: parseCompletedTimestamp(entry.date) }))
    .sort((a, b) => {
      if (b.parsed.ms !== a.parsed.ms) return b.parsed.ms - a.parsed.ms;
      return b.idx - a.idx;
    });

  const seenSimplifyKeys = new Set<string>();
  const seenAutopilotKeys = new Set<string>();
  const result: WellnessLogItem[] = [];

  for (const { entry } of sorted) {
    const dayKey = getRomeDateKey(entry.date) || 'unknown';

    if (isWellnessSimplificationEntry(entry)) {
      const idKey = isRealRefId(entry.task_id)
        ? `simplify:id:${dayKey}::${cleanStr(entry.task_id).toLowerCase()}`
        : '';
      const normNote = normalizeSimplifyNote(entry.notes);
      const noteKey = normNote ? `simplify:note:${dayKey}::${normNote}` : '';
      if ((idKey && seenSimplifyKeys.has(idKey)) || (noteKey && seenSimplifyKeys.has(noteKey))) {
        if (idKey) seenSimplifyKeys.add(idKey);
        if (noteKey) seenSimplifyKeys.add(noteKey);
        continue;
      }
      if (idKey) seenSimplifyKeys.add(idKey);
      if (noteKey) seenSimplifyKeys.add(noteKey);
      result.push(entry);
      continue;
    }

    if (isWellnessAutopilotEntry(entry)) {
      const idKey = isRealRefId(entry.task_id)
        ? `autopilot:id:${dayKey}::${cleanStr(entry.task_id).toLowerCase()}`
        : '';
      const normNote = normalizeSimplifyNote(entry.notes);
      const noteKey = !idKey && normNote ? `autopilot:note:${dayKey}::${normNote}` : '';
      if ((idKey && seenAutopilotKeys.has(idKey)) || (noteKey && seenAutopilotKeys.has(noteKey))) {
        continue;
      }
      if (idKey) seenAutopilotKeys.add(idKey);
      if (noteKey) seenAutopilotKeys.add(noteKey);
      result.push(entry);
      continue;
    }

    result.push(entry);
  }

  return result;
}

export const WELLNESS_DEBOUNCE_WINDOW_MS = 60_000;

export function isRestOrFulfillmentAction(actionType: string): boolean {
  const s = String(actionType ?? '').trim().toUpperCase();
  return s === 'REST' || s === 'FULFILLMENT' || s === 'JOY';
}

export function getWellnessDebounceKey(actionType: string, notes: string): string {
  const action = String(actionType ?? '').trim().toUpperCase();
  const normNotes = normalizeSimplifyNote(notes);
  return `${action}::${normNotes}`;
}

export function shouldDebounceWellnessLog(
  recentMap: Map<string, number>,
  actionType: string,
  notes: string,
  nowMs: number = Date.now(),
  windowMs: number = WELLNESS_DEBOUNCE_WINDOW_MS,
): boolean {
  if (!isRestOrFulfillmentAction(actionType)) return false;
  const key = getWellnessDebounceKey(actionType, notes);
  const lastMs = recentMap.get(key);
  if (lastMs !== undefined && nowMs - lastMs < windowMs) {
    return true;
  }
  recentMap.set(key, nowMs);
  return false;
}

export function isDateKeyInWindow(
  dateKey: string,
  window: CompletedWindow,
  nowMs: number = Date.now(),
): boolean {
  const todayKey = getRomeDateKey(nowMs);
  if (!todayKey) return false;
  if (window === 'today') {
    return Boolean(dateKey) && dateKey === todayKey;
  }
  if (window === '7d') {
    const cutoff7dKey = addDaysToDateKey(todayKey, -7);
    return Boolean(dateKey) && dateKey >= cutoff7dKey && dateKey <= todayKey;
  }
  const cutoff30dKey = addDaysToDateKey(todayKey, -30);
  return !dateKey || (dateKey >= cutoff30dKey && dateKey <= todayKey);
}

export function isTimestampInWindow(
  ms: number,
  window: CompletedWindow,
  nowMs: number = Date.now(),
): boolean {
  const dateKey = ms > 0 ? getRomeDateKey(ms) : '';
  return isDateKeyInWindow(dateKey, window, nowMs);
}

export function filterWellnessLogByWindow(
  log: WellnessLogItem[],
  window: CompletedWindow,
  nowMs: number = Date.now(),
): WellnessLogItem[] {
  const inWindow = (log ?? []).filter((entry) => {
    if (isFairMeterDayEntry(entry)) return false;
    return isDateKeyInWindow(getRomeDateKey(entry.date), window, nowMs);
  });
  return dedupeWellnessLog(inWindow);
}

export function isHighLeakTask(
  task: Pick<TaskItem, 'status' | 'decay' | 'burn_rate_eur_wk' | 'energy'> &
    Partial<Pick<TaskItem, 'rawDecay'>>,
): boolean {
  if (normalizeTaskStatus(task.status) !== 'ACTIVE') return false;
  if (normalizeEnergy(task.energy) === 'E-High') return false;
  const isHighDecay =
    task.decay >= 4 || String(task.rawDecay ?? '').trim().toUpperCase() === 'HD';
  return isHighDecay || task.burn_rate_eur_wk >= 15;
}

export function isCompletedLeakWin(
  item: Pick<CompletedHistoryItem, 'decay' | 'rawDecay' | 'burnRateEurWk' | 'qualTag' | 'energy'>,
): boolean {
  const tag = cleanStr(item.qualTag).toLowerCase();
  if (tag.includes('energy') || tag.includes('peace')) return true;
  if (item.energy && normalizeEnergy(item.energy) === 'E-High') return false;
  const isHd =
    (item.decay !== undefined && item.decay >= 4) ||
    cleanStr(item.rawDecay).toUpperCase() === 'HD';
  const hasBurn = (item.burnRateEurWk ?? 0) >= 15;
  return isHd || hasBurn;
}

export function isCompletedPrioritizingWin(
  item: Pick<CompletedHistoryItem, 'projectCode' | 'qualTag'>,
): boolean {
  const projectCode = cleanStr(item.projectCode).toUpperCase();
  if (projectCode && projectCode !== 'NONE') return true;
  const tag = cleanStr(item.qualTag).toLowerCase();
  return tag.includes('leverage') || tag.includes('strategic');
}

export function sortHighLeakTasks(tasks: TaskItem[], prefersLow = false): TaskItem[] {
  const isUnpaid = (tk: TaskItem) => /unpaid weight/i.test(tk.silent_decay_en);
  const plugScore = (tk: TaskItem) =>
    tk.burn_rate_eur_wk / Math.max(1, tk.time_mins || 5) +
    (isUnpaid(tk) ? 3 : 0) +
    (prefersLow && tk.energy === 'E-Low' ? 2 : 0);

  return [...tasks].sort((a, b) => {
    if (b.burn_rate_eur_wk !== a.burn_rate_eur_wk) {
      return b.burn_rate_eur_wk - a.burn_rate_eur_wk;
    }
    const scoreDiff = plugScore(b) - plugScore(a);
    if (Math.abs(scoreDiff) > 0.0001) return scoreDiff;
    if (b.decay !== a.decay) return b.decay - a.decay;
    if (a.time_mins !== b.time_mins) return a.time_mins - b.time_mins;
    return b.days_open - a.days_open;
  });
}

export function parseCompletedTimestamp(ts: unknown): { ms: number; hasExplicitTime: boolean } {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return { ms: ts, hasExplicitTime: true };
  }
  const cleaned = String(ts ?? '').trim();
  if (!cleaned) return { ms: 0, hasExplicitTime: false };

  // Parse YYYY-MM-DD as Europe/Rome solar-day midnight so date-only entries never drift across timezones.
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    const romeMs = romeDateKeyToMidnightMs(cleaned);
    return romeMs > 0 ? { ms: romeMs, hasExplicitTime: false } : { ms: 0, hasExplicitTime: false };
  }

  const parsedMs = parseTimestampMs(cleaned);
  return parsedMs > 0 ? { ms: parsedMs, hasExplicitTime: true } : { ms: 0, hasExplicitTime: false };
}

export function getCompletedDisplayTitle(item: CompletedHistoryItem, lang: Lang): string {
  switch (lang) {
    case 'IT':
      return item.titleIt || item.titleEn || item.id;
    case 'ES':
      return item.titleEs || item.titleEn || item.id;
    case 'PT':
      return item.titlePt || item.titleEn || item.id;
    default:
      return item.titleEn || item.id;
  }
}

export function getCompletedHistory(
  snapshot: Pick<KineticSnapshot, 'tasks' | 'wellnessLog'>,
  nowMs: number = Date.now(),
): GroupedCompletedHistory {
  const taskById = new Map<string, TaskItem>();
  for (const tk of snapshot.tasks ?? []) {
    const normId = cleanStr(tk.id).toLowerCase();
    if (normId) taskById.set(normId, tk);
  }

  const deduped = new Map<string, { item: CompletedHistoryItem; order: number }>();
  let orderCounter = 0;

  // 1. Collect DONE / COMPLETED tasks.
  for (const tk of snapshot.tasks ?? []) {
    if (normalizeTaskStatus(tk.status) !== 'DONE') continue;
    const rawId = cleanStr(tk.id);
    if (!rawId) continue;
    const key = `task:${rawId.toLowerCase()}`;
    const parsed = parseCompletedTimestamp(tk.updated_at);
    const dateKey = getRomeDateKey(tk.updated_at) || undefined;
    const projectCode =
      tk.project_code && tk.project_code.trim().toUpperCase() !== 'NONE'
        ? cleanStr(tk.project_code)
        : undefined;
    const candidate: CompletedHistoryItem = {
      key,
      id: rawId,
      taskId: rawId,
      source: 'Tasks',
      canReopenTask: true,
      titleEn: cleanStr(tk.title_en) || rawId,
      titleIt: cleanStr(tk.title_it) || undefined,
      titleEs: cleanStr(tk.title_es) || undefined,
      titlePt: cleanStr(tk.title_pt) || undefined,
      completedAt: cleanStr(tk.updated_at),
      completedAtMs: parsed.ms,
      dateKey,
      hasExplicitTime: parsed.hasExplicitTime,
      qualTag: cleanStr(tk.qual_tag) || undefined,
      projectCode,
      context: cleanStr(tk.context) || undefined,
      decay: tk.decay,
      rawDecay: tk.rawDecay,
      burnRateEurWk: tk.burn_rate_eur_wk,
      energy: tk.energy,
    };

    const existing = deduped.get(key);
    if (
      !existing ||
      candidate.completedAtMs > existing.item.completedAtMs ||
      (candidate.completedAtMs === existing.item.completedAtMs && orderCounter >= existing.order)
    ) {
      deduped.set(key, { item: candidate, order: orderCounter });
    }
    orderCounter += 1;
  }

  // 2. Collect Wellness_Log completion entries and merge matching DONE tasks.
  for (const entry of snapshot.wellnessLog ?? []) {
    if (isFairMeterDayEntry(entry)) continue;
    if (!isWellnessCompletionEntry(entry)) continue;
    const rawTaskId = cleanStr(entry.task_id);
    const normTaskId = rawTaskId.toLowerCase();
    const isRealTaskId = Boolean(rawTaskId) && rawTaskId.toUpperCase() !== 'MANUAL';
    const parsed = parseCompletedTimestamp(entry.date);
    const dateKey = getRomeDateKey(entry.date) || undefined;
    const points =
      Number.isFinite(entry.impact_points) && entry.impact_points > 0
        ? Math.round(entry.impact_points)
        : undefined;
    const logNotes = cleanStr(entry.notes);
    const logQualTag = cleanStr(entry.qual_tag);
    const logWeekLabel = cleanStr(entry.week_label) || undefined;

    const taskKey = `task:${normTaskId}`;
    if (isRealTaskId && deduped.has(taskKey)) {
      const existingEntry = deduped.get(taskKey)!;
      const existing = existingEntry.item;
      const notesDiffersFromTitle =
        logNotes && logNotes.toLowerCase() !== existing.titleEn.toLowerCase() ? logNotes : undefined;

      const keepExistingTs =
        existing.hasExplicitTime &&
        (existing.completedAtMs >= parsed.ms || Math.abs(parsed.ms - existing.completedAtMs) <= 86_400_000);
      const useLogTs = !keepExistingTs && parsed.ms > existing.completedAtMs;

      deduped.set(taskKey, {
        item: {
          ...existing,
          source: 'Merged',
          qualTag: logQualTag || existing.qualTag,
          impactPoints: points ?? existing.impactPoints,
          notes: notesDiffersFromTitle ?? existing.notes,
          weekLabel: logWeekLabel || existing.weekLabel,
          rawLogDate: entry.date,
          rawLogNotes: entry.notes,
          rawActionType: entry.action_type,
          ...(useLogTs
            ? {
                completedAt: cleanStr(entry.date),
                completedAtMs: parsed.ms,
                dateKey,
                hasExplicitTime: parsed.hasExplicitTime,
              }
            : {
                dateKey: existing.dateKey || dateKey,
              }),
        },
        order: Math.max(existingEntry.order, orderCounter),
      });
      orderCounter += 1;
      continue;
    }

    const linkedTask = isRealTaskId ? taskById.get(normTaskId) : undefined;
    const normDateKey = cleanStr(entry.date).toLowerCase();
    const normSig = cleanStr(entry.notes || entry.qual_tag)
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const key = isRealTaskId
      ? `log-task:${normTaskId}`
      : `log-manual:${normDateKey}::${normSig}`;

    const titleEn =
      cleanStr(linkedTask?.title_en) || logNotes || logQualTag || rawTaskId || 'Completed';
    const notes =
      linkedTask && logNotes && logNotes.toLowerCase() !== titleEn.toLowerCase()
        ? logNotes
        : undefined;

    const candidate: CompletedHistoryItem = {
      key,
      id: rawTaskId || `${entry.date}-${orderCounter}`,
      taskId: isRealTaskId ? rawTaskId : undefined,
      source: 'Wellness_Log',
      canReopenTask: false,
      titleEn,
      titleIt: cleanStr(linkedTask?.title_it) || undefined,
      titleEs: cleanStr(linkedTask?.title_es) || undefined,
      titlePt: cleanStr(linkedTask?.title_pt) || undefined,
      completedAt: cleanStr(entry.date),
      completedAtMs: parsed.ms,
      dateKey,
      hasExplicitTime: parsed.hasExplicitTime,
      qualTag: logQualTag || undefined,
      impactPoints: points,
      notes,
      projectCode:
        linkedTask?.project_code && linkedTask.project_code.trim().toUpperCase() !== 'NONE'
          ? cleanStr(linkedTask.project_code)
          : undefined,
      context: cleanStr(linkedTask?.context) || undefined,
      isDemoNote: /^sys_[1-4]$/.test(rawTaskId),
      rawLogDate: entry.date,
      rawLogNotes: entry.notes,
      rawActionType: entry.action_type,
      decay: linkedTask?.decay,
      rawDecay: linkedTask?.rawDecay,
      burnRateEurWk: linkedTask?.burn_rate_eur_wk,
      energy: linkedTask?.energy,
      weekLabel: logWeekLabel,
    };

    const existing = deduped.get(key);
    if (
      !existing ||
      candidate.completedAtMs > existing.item.completedAtMs ||
      (candidate.completedAtMs === existing.item.completedAtMs && orderCounter >= existing.order)
    ) {
      deduped.set(key, { item: candidate, order: orderCounter });
    }
    orderCounter += 1;
  }

  const all = Array.from(deduped.values())
    .sort((a, b) => {
      if (b.item.completedAtMs !== a.item.completedAtMs) {
        return b.item.completedAtMs - a.item.completedAtMs;
      }
      return b.order - a.order;
    })
    .map((entry) => entry.item);

  const todayKey = getRomeDateKey(nowMs);
  const cutoff7dKey = addDaysToDateKey(todayKey, -7);
  const cutoff30dKey = addDaysToDateKey(todayKey, -30);

  const today: CompletedHistoryItem[] = [];
  const earlier7d: CompletedHistoryItem[] = [];
  const earlier30d: CompletedHistoryItem[] = [];

  for (const item of all) {
    const itemDateKey = item.dateKey || (item.completedAtMs > 0 ? getRomeDateKey(item.completedAtMs) : '');
    if (itemDateKey && itemDateKey === todayKey) {
      today.push(item);
    } else if (itemDateKey && itemDateKey >= cutoff7dKey && itemDateKey < todayKey) {
      earlier7d.push(item);
    } else if (!itemDateKey || (itemDateKey >= cutoff30dKey && itemDateKey < cutoff7dKey)) {
      earlier30d.push(item);
    }
  }

  return {
    today,
    earlier7d,
    earlier30d,
    windowToday: today,
    window7d: [...today, ...earlier7d],
    window30d: [...today, ...earlier7d, ...earlier30d],
    all,
  };
}

export function getFairMeterTagMultiplier(tag: string, weights: FairMeterWeights): number {
  const s = String(tag ?? '').trim().toLowerCase();
  if (s.includes('energy')) return weights.energyRefunded / 3;
  if (s.includes('leverage') || s.includes('strategic')) return weights.strategicLeverage / 3;
  if (s.includes('fulfill') || s.includes('just for fun')) return weights.fulfillmentLived / 3;
  return weights.peaceProtected / 3;
}

export function isPointsFairMeterSnapshot(entry: Pick<WellnessLogItem, 'notes'>): boolean {
  const notes = cleanStr(entry.notes);
  if (!notes) return false;
  if (/%|pct|percent/i.test(notes)) return false;
  return /(?:^|[\s;,|])pts(?:$|[\s;,|:=])/i.test(notes);
}

export function computeDayFairMeter(
  completions: Pick<CompletedHistoryItem, 'taskId' | 'id' | 'impactPoints' | 'qualTag'>[],
  nonCompletionLogs: Pick<WellnessLogItem, 'task_id' | 'action_type' | 'qual_tag' | 'impact_points'>[],
  weights: FairMeterWeights,
): { points: number; eventCount: number } {
  const realCompletions = (completions ?? []).filter(
    (item) => !isSyntheticSeedTaskId(item.taskId || item.id),
  );
  const realLogs = (nonCompletionLogs ?? []).filter(
    (entry) =>
      !isFairMeterDayEntry(entry) &&
      !isWellnessCompletionEntry(entry) &&
      !isSyntheticSeedEntry(entry),
  );

  const completionTotal = realCompletions.reduce(
    (sum, item) =>
      sum + (item.impactPoints ?? 3) * getFairMeterTagMultiplier(item.qualTag ?? 'Peace Protected', weights),
    0,
  );
  const logTotal = realLogs.reduce(
    (sum, entry) =>
      sum + Math.max(0, entry.impact_points) * getFairMeterTagMultiplier(entry.qual_tag, weights),
    0,
  );

  const points = Math.max(0, Math.round(completionTotal + logTotal));

  return {
    points,
    eventCount: realCompletions.length + realLogs.length,
  };
}

export function computeTodayFairMeter(
  snapshot: Pick<KineticSnapshot, 'wellnessLog'> & Partial<Pick<KineticSnapshot, 'configRadar'>>,
  completedHistory: Pick<GroupedCompletedHistory, 'windowToday'>,
  weights: FairMeterWeights,
  nowMs: number = Date.now(),
): DailyFairMeterMetrics {
  const dateKey = getRomeDateKey(nowMs);
  const todayNonCompletionLogs = filterWellnessLogByWindow(snapshot.wellnessLog, 'today', nowMs).filter(
    (entry) => !isWellnessCompletionEntry(entry),
  );
  const metrics = computeDayFairMeter(
    completedHistory.windowToday,
    todayNonCompletionLogs,
    weights,
  );
  return {
    dateKey,
    ...metrics,
  };
}

export function extractDailyFairMeterSnapshots(wellnessLog: WellnessLogItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of wellnessLog ?? []) {
    if (!isFairMeterDayEntry(entry)) continue;
    if (!isPointsFairMeterSnapshot(entry)) continue;
    const dateKey = getRomeDateKey(entry.date);
    if (!dateKey) continue;
    const raw = Number(entry.impact_points);
    const pts = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
    map.set(dateKey, pts);
  }
  return map;
}

function extractLegacyDailyFairMeterSnapshots(wellnessLog: WellnessLogItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of wellnessLog ?? []) {
    if (!isFairMeterDayEntry(entry)) continue;
    if (isPointsFairMeterSnapshot(entry)) continue;
    const dateKey = getRomeDateKey(entry.date);
    if (!dateKey) continue;
    const raw = Number(entry.impact_points);
    const legacyVal = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
    map.set(dateKey, legacyVal);
  }
  return map;
}

export function buildDailyFairMeterSeries(
  snapshot: Pick<KineticSnapshot, 'tasks' | 'wellnessLog'> & Partial<Pick<KineticSnapshot, 'configRadar'>>,
  completedHistory: Pick<GroupedCompletedHistory, 'all' | 'windowToday'>,
  weights: FairMeterWeights,
  nowMs: number = Date.now(),
  liveTodayOverride?: DailyFairMeterMetrics,
): DailyFairMeterPoint[] {
  const todayKey = getRomeDateKey(nowMs);
  if (!todayKey) return [];

  const liveToday =
    liveTodayOverride && liveTodayOverride.dateKey === todayKey
      ? liveTodayOverride
      : computeTodayFairMeter(snapshot, completedHistory, weights, nowMs);
  const pointsSnapshots = extractDailyFairMeterSnapshots(snapshot.wellnessLog);
  const legacySnapshots = extractLegacyDailyFairMeterSnapshots(snapshot.wellnessLog);

  let earliestDateKey = '';
  const considerDateKey = (candidate: string) => {
    if (!candidate || !/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return;
    if (candidate > todayKey) return;
    if (!earliestDateKey || candidate < earliestDateKey) {
      earliestDateKey = candidate;
    }
  };

  for (const entry of snapshot.wellnessLog ?? []) {
    if (isSyntheticSeedEntry(entry)) continue;
    considerDateKey(getRomeDateKey(entry.date));
  }

  for (const tk of snapshot.tasks ?? []) {
    if (normalizeTaskStatus(tk.status) !== 'DONE') continue;
    if (isSyntheticSeedTaskId(tk.id)) continue;
    considerDateKey(getRomeDateKey(tk.updated_at));
  }

  if (!earliestDateKey) {
    earliestDateKey = todayKey;
  }

  const completionsByDay = new Map<string, CompletedHistoryItem[]>();
  for (const item of completedHistory.all ?? []) {
    if (isSyntheticSeedTaskId(item.taskId || item.id)) continue;
    const itemDateKey =
      item.dateKey || (item.completedAtMs > 0 ? getRomeDateKey(item.completedAtMs) : '');
    if (!itemDateKey) continue;
    const bucket = completionsByDay.get(itemDateKey);
    if (bucket) {
      bucket.push(item);
    } else {
      completionsByDay.set(itemDateKey, [item]);
    }
  }

  const nonCompletionLogsByDay = new Map<string, WellnessLogItem[]>();
  for (const entry of dedupeWellnessLog(snapshot.wellnessLog)) {
    if (isWellnessCompletionEntry(entry) || isSyntheticSeedEntry(entry)) continue;
    const entryDateKey = getRomeDateKey(entry.date);
    if (!entryDateKey) continue;
    const bucket = nonCompletionLogsByDay.get(entryDateKey);
    if (bucket) {
      bucket.push(entry);
    } else {
      nonCompletionLogsByDay.set(entryDateKey, [entry]);
    }
  }

  const totalDays = Math.max(0, diffDateKeys(todayKey, earliestDateKey));
  const series: DailyFairMeterPoint[] = [];

  for (let offset = 0; offset <= totalDays; offset += 1) {
    const dayKey = addDaysToDateKey(earliestDateKey, offset);
    if (!dayKey) continue;

    if (dayKey === todayKey) {
      series.push({
        dateKey: dayKey,
        points: liveToday.points,
        source: 'live',
        isToday: true,
        eventCount: liveToday.eventCount,
      });
      continue;
    }

    const dayMetrics = computeDayFairMeter(
      completionsByDay.get(dayKey) ?? [],
      nonCompletionLogsByDay.get(dayKey) ?? [],
      weights,
    );

    if (pointsSnapshots.has(dayKey)) {
      series.push({
        dateKey: dayKey,
        points: pointsSnapshots.get(dayKey)!,
        source: 'snapshot',
        isToday: false,
        eventCount: dayMetrics.eventCount,
      });
    } else if (dayMetrics.eventCount > 0) {
      series.push({
        dateKey: dayKey,
        points: dayMetrics.points,
        source: 'reconstructed',
        isToday: false,
        eventCount: dayMetrics.eventCount,
      });
    } else if (legacySnapshots.has(dayKey) && legacySnapshots.get(dayKey)! > 0) {
      const legacyVal = legacySnapshots.get(dayKey)!;
      series.push({
        dateKey: dayKey,
        points: Math.max(1, Math.round(legacyVal / 10)),
        source: 'reconstructed',
        isToday: false,
        eventCount: 0,
      });
    } else {
      series.push({
        dateKey: dayKey,
        points: null,
        source: 'rest',
        isToday: false,
        eventCount: 0,
      });
    }
  }

  return series;
}

export function computeDailyFairMeterScale(
  series: Pick<DailyFairMeterPoint, 'points'>[],
): { peakPoints: number; maxPoints: number; ticks: [number, number, number] } {
  let peakPoints = 0;
  for (const pt of series ?? []) {
    if (pt.points !== null && Number.isFinite(pt.points) && pt.points > peakPoints) {
      peakPoints = pt.points;
    }
  }
  const maxPoints = Math.max(DAILY_FAIR_METER_MIN_PEAK, Math.round(peakPoints));
  return {
    peakPoints: Math.round(peakPoints),
    maxPoints,
    ticks: [maxPoints, Math.round(maxPoints / 2), 0],
  };
}

export function computeDailyFairMeterBarHeight(
  points: number | null,
  maxPoints: number,
  plotHeight: number,
): number {
  if (points === null || !Number.isFinite(points) || points <= 0) return 4;
  const safeMax = Math.max(DAILY_FAIR_METER_MIN_PEAK, maxPoints);
  return Math.max(8, Math.min(plotHeight, (points / safeMax) * plotHeight));
}

export function upsertDailyFairMeterInLog(
  log: WellnessLogItem[],
  dateKey: string,
  points: number,
  weekLabel?: string,
  notes = FAIR_METER_DAY_PTS_TAG,
): WellnessLogItem[] {
  const normalizedDate = getRomeDateKey(dateKey);
  if (!normalizedDate) return log;
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.round(points)) : 0;
  const resolvedWeek = cleanStr(weekLabel) || getRomeIsoWeekLabel(normalizedDate);
  const resolvedNotes = cleanStr(notes) || FAIR_METER_DAY_PTS_TAG;

  const nextRow: WellnessLogItem = {
    date: normalizedDate,
    week_label: resolvedWeek,
    task_id: FAIR_METER_DAY_TASK_ID,
    action_type: FAIR_METER_DAY_ACTION,
    qual_tag: FAIR_METER_DAY_QUAL_TAG,
    impact_points: safePoints,
    notes: resolvedNotes,
  };

  let replaced = false;
  const next: WellnessLogItem[] = [];
  for (const entry of log ?? []) {
    if (isFairMeterDayEntry(entry) && getRomeDateKey(entry.date) === normalizedDate) {
      if (!replaced) {
        next.push({
          ...entry,
          ...nextRow,
        });
        replaced = true;
      }
      continue;
    }
    next.push(entry);
  }

  if (!replaced) {
    next.push(nextRow);
  }
  return next;
}

export function buildUpsertDailyFairMeterPayload(
  dateKey: string,
  points: number,
  weekLabel?: string,
): Record<string, unknown> {
  const normalizedDate = getRomeDateKey(dateKey);
  const safePoints = Number.isFinite(points) ? Math.max(0, Math.round(points)) : 0;
  return {
    date: normalizedDate,
    week_label: cleanStr(weekLabel) || getRomeIsoWeekLabel(normalizedDate),
    task_id: FAIR_METER_DAY_TASK_ID,
    action_type: FAIR_METER_DAY_ACTION,
    qual_tag: FAIR_METER_DAY_QUAL_TAG,
    impact_points: safePoints,
    notes: FAIR_METER_DAY_PTS_TAG,
  };
}

export function enqueueMutation(
  queue: QueuedMutation[],
  mutation: QueuedMutation,
): QueuedMutation[] {
  if (mutation.action === 'UPSERT_DAILY_FAIR_METER') {
    const targetDate = getRomeDateKey(String(mutation.payload.date ?? ''));
    const nextQueue = [...queue];
    const existingIdx = nextQueue.findIndex(
      (item) =>
        item.action === 'UPSERT_DAILY_FAIR_METER' &&
        getRomeDateKey(String(item.payload.date ?? '')) === targetDate,
    );
    if (existingIdx !== -1) {
      nextQueue[existingIdx] = mutation;
      return nextQueue;
    }
    nextQueue.push(mutation);
    return nextQueue;
  }
  return [...queue, mutation];
}

function optLocalizedStr(val: unknown): string | undefined {
  const s = cleanStr(val);
  return s ? s : undefined;
}

function normalizeTask(row: Record<string, unknown>): TaskItem {
  const { fields, shape, waitingMeta } = parseKitJson(row.kit_json);
  const wait_type = normalizeWaitingType(row.wait_type) ?? waitingMeta?.wait_type;
  const wait_until_date =
    normalizeIsoDateOnly(row.wait_until_date ?? row.target_date ?? row.wait_date) ??
    waitingMeta?.wait_until_date;
  const sent_at = cleanStr(row.sent_at) || waitingMeta?.sent_at || undefined;
  const followup_due_at = cleanStr(row.followup_due_at) || waitingMeta?.followup_due_at || undefined;
  const hasRowNudge =
    row.nudge_count !== undefined && row.nudge_count !== '' && row.nudge_count !== null;
  const nudge_count = hasRowNudge
    ? toNonNegInt(row.nudge_count, 0)
    : waitingMeta?.nudge_count;
  const thread_ref = cleanStr(row.thread_ref) || waitingMeta?.thread_ref || undefined;
  const recipient_lang =
    normalizeOptionalLang(row.recipient_lang) ?? waitingMeta?.recipient_lang;
  const recipient = cleanStr(row.recipient) || waitingMeta?.recipient || undefined;

  const silent_decay_it = optLocalizedStr(row.silent_decay_it);
  const silent_decay_es = optLocalizedStr(row.silent_decay_es);
  const silent_decay_pt = optLocalizedStr(row.silent_decay_pt);
  const anchor_it = optLocalizedStr(row.anchor_it);
  const anchor_es = optLocalizedStr(row.anchor_es);
  const anchor_pt = optLocalizedStr(row.anchor_pt);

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
    title_en: cleanStr(row.title_en ?? row.title),
    title_it: cleanStr(row.title_it),
    title_es: cleanStr(row.title_es),
    title_pt: cleanStr(row.title_pt),
    silent_decay_en: cleanStr(row.silent_decay_en ?? row.silent_decay),
    ...(silent_decay_it ? { silent_decay_it } : {}),
    ...(silent_decay_es ? { silent_decay_es } : {}),
    ...(silent_decay_pt ? { silent_decay_pt } : {}),
    anchor_en: cleanStr(row.anchor_en ?? row.anchor),
    ...(anchor_it ? { anchor_it } : {}),
    ...(anchor_es ? { anchor_es } : {}),
    ...(anchor_pt ? { anchor_pt } : {}),
    kit_lang: normalizeLang(row.kit_lang),
    kit_fields: fields,
    kit_shape: shape,
    qual_tag: String(row.qual_tag ?? 'Peace Protected'),
    updated_at: String(row.updated_at ?? ''),
    ...(wait_type ? { wait_type } : {}),
    ...(wait_until_date ? { wait_until_date } : {}),
    ...(sent_at ? { sent_at } : {}),
    ...(followup_due_at ? { followup_due_at } : {}),
    ...(nudge_count !== undefined ? { nudge_count } : {}),
    ...(thread_ref ? { thread_ref } : {}),
    ...(recipient_lang ? { recipient_lang } : {}),
    ...(recipient ? { recipient } : {}),
  };
}

export function normalizeSnapshot(raw: Record<string, unknown>): KineticSnapshot {
  const tabs = (raw.tabs ?? {}) as Record<string, Record<string, unknown>[]>;
  const tasks = (tabs.Tasks ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map(normalizeTask);

  const waitingFor = normalizeWaitingForList(
    tabs.Waiting_For ?? tabs.WaitingFor ?? raw.waiting_for,
  );

  const projects: ProjectItem[] = (tabs.Projects ?? [])
    .filter((r) => r && String(r.code ?? '').trim() !== '')
    .map((r) => {
      const title_en = optLocalizedStr(r.title_en);
      const title_it = optLocalizedStr(r.title_it);
      const title_es = optLocalizedStr(r.title_es);
      const title_pt = optLocalizedStr(r.title_pt);
      const outcome = optLocalizedStr(r.outcome);
      const outcome_en = optLocalizedStr(r.outcome_en ?? r.desired_outcome_en);
      const outcome_it = optLocalizedStr(r.outcome_it ?? r.desired_outcome_it);
      const outcome_es = optLocalizedStr(r.outcome_es ?? r.desired_outcome_es);
      const outcome_pt = optLocalizedStr(r.outcome_pt ?? r.desired_outcome_pt);
      const next_action = optLocalizedStr(r.next_action);
      const next_action_en = optLocalizedStr(r.next_action_en);
      const next_action_it = optLocalizedStr(r.next_action_it);
      const next_action_es = optLocalizedStr(r.next_action_es);
      const next_action_pt = optLocalizedStr(r.next_action_pt);

      return {
        code: String(r.code ?? ''),
        status: normalizeProjectStatus(r.status),
        domain: String(r.domain ?? ''),
        title: cleanStr(r.title),
        ...(title_en ? { title_en } : {}),
        ...(title_it ? { title_it } : {}),
        ...(title_es ? { title_es } : {}),
        ...(title_pt ? { title_pt } : {}),
        desired_outcome: cleanStr(r.desired_outcome ?? r.outcome),
        ...(outcome ? { outcome } : {}),
        ...(outcome_en ? { outcome_en } : {}),
        ...(outcome_it ? { outcome_it } : {}),
        ...(outcome_es ? { outcome_es } : {}),
        ...(outcome_pt ? { outcome_pt } : {}),
        ...(next_action ? { next_action } : {}),
        ...(next_action_en ? { next_action_en } : {}),
        ...(next_action_it ? { next_action_it } : {}),
        ...(next_action_es ? { next_action_es } : {}),
        ...(next_action_pt ? { next_action_pt } : {}),
        active_task_id: String(r.active_task_id ?? ''),
        scratchpad_notes: String(r.scratchpad_notes ?? ''),
      };
    });

  const autopilot: AutopilotItem[] = (tabs.Autopilot ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map((r) => {
      const title_en = optLocalizedStr(r.title_en);
      const title_it = optLocalizedStr(r.title_it);
      const title_es = optLocalizedStr(r.title_es);
      const title_pt = optLocalizedStr(r.title_pt);
      const notes = optLocalizedStr(r.notes);
      const notes_en = optLocalizedStr(r.notes_en ?? r.details_en);
      const notes_it = optLocalizedStr(r.notes_it ?? r.details_it);
      const notes_es = optLocalizedStr(r.notes_es ?? r.details_es);
      const notes_pt = optLocalizedStr(r.notes_pt ?? r.details_pt);
      const autopilot_status = normalizeAutopilotStatus(r.autopilot_status);
      const layer = normalizeAutopilotLayer(r.layer);
      const next_due_date = normalizeIsoDateOnly(r.next_due_date);
      const interval_days = normalizeIntervalDays(r.interval_days);
      const proof_badge = optLocalizedStr(r.proof_badge);

      return {
        id: String(r.id ?? ''),
        category: String(r.category ?? ''),
        frequency: String(r.frequency ?? ''),
        title: cleanStr(r.title),
        ...(title_en ? { title_en } : {}),
        ...(title_it ? { title_it } : {}),
        ...(title_es ? { title_es } : {}),
        ...(title_pt ? { title_pt } : {}),
        details: cleanStr(r.details ?? r.notes),
        ...(notes ? { notes } : {}),
        ...(notes_en ? { notes_en } : {}),
        ...(notes_it ? { notes_it } : {}),
        ...(notes_es ? { notes_es } : {}),
        ...(notes_pt ? { notes_pt } : {}),
        status_value: String(r.status_value ?? '0'),
        target_value: String(r.target_value ?? '1'),
        ...(autopilot_status ? { autopilot_status } : {}),
        ...(layer ? { layer } : {}),
        ...(next_due_date ? { next_due_date } : {}),
        ...(interval_days !== undefined ? { interval_days } : {}),
        ...(proof_badge ? { proof_badge } : {}),
      };
    });

  const wellnessLog: WellnessLogItem[] = (tabs.Wellness_Log ?? [])
    .filter((r) => r && (r.date || r.notes || r.week_label))
    .map((r) => {
      const actionType = String(r.action_type ?? 'REST').trim().toUpperCase();
      const rawPts = r.impact_points;
      const fallbackPts = actionType === FAIR_METER_DAY_ACTION ? 0 : 1;
      const impactPoints =
        rawPts === '' || rawPts === null || rawPts === undefined
          ? fallbackPts
          : toNum(rawPts, fallbackPts);
      return {
        date: String(r.date ?? ''),
        week_label: String(r.week_label ?? ''),
        task_id: String(r.task_id ?? ''),
        action_type: actionType,
        qual_tag: String(r.qual_tag ?? 'Peace Protected'),
        impact_points: impactPoints,
        notes: String(r.notes ?? ''),
      };
    });

  const priceWatch: PriceWatchItem[] = (tabs.Price_Watch ?? [])
    .filter((r) => r && String(r.id ?? '').trim() !== '')
    .map((r) => {
      const item_en = optLocalizedStr(r.item_en);
      const item_it = optLocalizedStr(r.item_it);
      const item_es = optLocalizedStr(r.item_es);
      const item_pt = optLocalizedStr(r.item_pt);
      const notes_en = optLocalizedStr(r.notes_en);
      const notes_it = optLocalizedStr(r.notes_it);
      const notes_es = optLocalizedStr(r.notes_es);
      const notes_pt = optLocalizedStr(r.notes_pt);
      const watcher_tool = optLocalizedStr(r.watcher_tool);
      const watcher_url = normalizeSafeExternalUrl(r.watcher_url);

      return {
        id: String(r.id ?? ''),
        item: cleanStr(r.item),
        ...(item_en ? { item_en } : {}),
        ...(item_it ? { item_it } : {}),
        ...(item_es ? { item_es } : {}),
        ...(item_pt ? { item_pt } : {}),
        target_condition: String(r.target_condition ?? ''),
        notes: cleanStr(r.notes),
        ...(notes_en ? { notes_en } : {}),
        ...(notes_it ? { notes_it } : {}),
        ...(notes_es ? { notes_es } : {}),
        ...(notes_pt ? { notes_pt } : {}),
        status: normalizePriceWatchStatus(r.status),
        ...(watcher_tool ? { watcher_tool } : {}),
        ...(watcher_url ? { watcher_url } : {}),
      };
    });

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
    waitingFor,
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
      tasks: Array.isArray(parsed.tasks)
        ? parsed.tasks.map((tk) => {
            const wait_type = normalizeWaitingType(tk.wait_type);
            const wait_until_date = normalizeIsoDateOnly(tk.wait_until_date);
            return {
              ...tk,
              status: normalizeTaskStatus(tk.status),
              ...(wait_type ? { wait_type } : { wait_type: undefined }),
              ...(wait_until_date ? { wait_until_date } : { wait_until_date: undefined }),
            };
          })
        : [],
      projects: Array.isArray(parsed.projects)
        ? parsed.projects.map((p) => ({ ...p, status: normalizeProjectStatus(p.status) }))
        : [],
      autopilot: Array.isArray(parsed.autopilot)
        ? parsed.autopilot.map((a) => {
            const autopilot_status = normalizeAutopilotStatus(a.autopilot_status);
            const layer = normalizeAutopilotLayer(a.layer);
            const next_due_date = normalizeIsoDateOnly(a.next_due_date);
            const interval_days = normalizeIntervalDays(a.interval_days);
            return {
              ...a,
              ...(autopilot_status ? { autopilot_status } : { autopilot_status: undefined }),
              ...(layer ? { layer } : { layer: undefined }),
              ...(next_due_date ? { next_due_date } : { next_due_date: undefined }),
              ...(interval_days !== undefined ? { interval_days } : { interval_days: undefined }),
            };
          })
        : [],
      priceWatch: Array.isArray(parsed.priceWatch)
        ? parsed.priceWatch.map((pw) => {
            const watcher_url = normalizeSafeExternalUrl(pw.watcher_url);
            return {
              ...pw,
              status: normalizePriceWatchStatus(pw.status),
              ...(watcher_url ? { watcher_url } : { watcher_url: undefined }),
            };
          })
        : [],
      waitingFor: normalizeWaitingForList(parsed.waitingFor),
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

export interface LocalizedValues {
  en?: string;
  it?: string;
  es?: string;
  pt?: string;
  fallback?: string;
}

export function pickLocalizedField(values: LocalizedValues, lang: Lang): string {
  const byLang =
    lang === 'IT'
      ? values.it
      : lang === 'ES'
        ? values.es
        : lang === 'PT'
          ? values.pt
          : values.en;

  const candidates = [
    byLang,
    values.en,
    values.fallback,
    values.it,
    values.es,
    values.pt,
  ];
  for (const c of candidates) {
    const cleaned = cleanStr(c);
    if (cleaned) return cleaned;
  }
  return '';
}

export function getTaskTitle(task: TaskItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: task.title_en,
      it: task.title_it,
      es: task.title_es,
      pt: task.title_pt,
      fallback: task.id,
    },
    lang,
  );
}

export function getTaskSilentDecay(task: TaskItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: task.silent_decay_en,
      it: task.silent_decay_it,
      es: task.silent_decay_es,
      pt: task.silent_decay_pt,
    },
    lang,
  );
}

export function getTaskAnchor(task: TaskItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: task.anchor_en,
      it: task.anchor_it,
      es: task.anchor_es,
      pt: task.anchor_pt,
    },
    lang,
  );
}

export function getProjectTitle(project: ProjectItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: project.title_en,
      it: project.title_it,
      es: project.title_es,
      pt: project.title_pt,
      fallback: project.title || project.code,
    },
    lang,
  );
}

export function getProjectOutcome(project: ProjectItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: project.outcome_en,
      it: project.outcome_it,
      es: project.outcome_es,
      pt: project.outcome_pt,
      fallback: project.outcome || project.desired_outcome,
    },
    lang,
  );
}

export function getProjectNextAction(project: ProjectItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: project.next_action_en,
      it: project.next_action_it,
      es: project.next_action_es,
      pt: project.next_action_pt,
      fallback: project.next_action,
    },
    lang,
  );
}

export function getAutopilotTitle(item: AutopilotItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: item.title_en,
      it: item.title_it,
      es: item.title_es,
      pt: item.title_pt,
      fallback: item.title || item.id,
    },
    lang,
  );
}

export function getAutopilotNotes(item: AutopilotItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: item.notes_en,
      it: item.notes_it,
      es: item.notes_es,
      pt: item.notes_pt,
      fallback: item.notes || item.details,
    },
    lang,
  );
}

export function getPriceWatchItemName(pw: PriceWatchItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: pw.item_en,
      it: pw.item_it,
      es: pw.item_es,
      pt: pw.item_pt,
      fallback: pw.item || pw.id,
    },
    lang,
  );
}

export function getPriceWatchNotes(pw: PriceWatchItem, lang: Lang): string {
  return pickLocalizedField(
    {
      en: pw.notes_en,
      it: pw.notes_it,
      es: pw.notes_es,
      pt: pw.notes_pt,
      fallback: pw.notes,
    },
    lang,
  );
}

export function getActiveEnergyTier(rawEnergyPct: number): EnergyLevel {
  if (rawEnergyPct <= 35) return 'E-Low';
  if (rawEnergyPct <= 70) return 'E-Mid';
  return 'E-High';
}

export interface ShieldedTaskEntry {
  task: TaskItem;
  reasonKey: string;
  shieldType: 'energy' | 'cap';
}

export function partitionExecuteTasks(
  activeTasks: TaskItem[],
  rawEnergyPct: number,
  pinnedTaskId: string | null,
): {
  activeTier: EnergyLevel;
  visibleTasks: TaskItem[];
  visibleIds: Set<string>;
  shieldedTasks: ShieldedTaskEntry[];
} {
  const activeTier = getActiveEnergyTier(rawEnergyPct);
  const pinned = pinnedTaskId ? activeTasks.find((tk) => tk.id === pinnedTaskId) : undefined;
  const matched = activeTasks
    .filter((tk) => tk.id !== pinned?.id && tk.energy === activeTier)
    .sort((a, b) => b.decay * 10 + b.burn_rate_eur_wk - (a.decay * 10 + a.burn_rate_eur_wk));

  const combined = pinned ? [pinned, ...matched] : matched;
  const visibleTasks = combined.slice(0, 3);
  const visibleIds = new Set(visibleTasks.map((v) => v.id));

  const order: Record<EnergyLevel, number> = { 'E-Low': 1, 'E-Mid': 2, 'E-High': 3 };
  const shieldedTasks: ShieldedTaskEntry[] = activeTasks
    .filter((tk) => !visibleIds.has(tk.id))
    .map((tk) => {
      if (tk.energy !== activeTier) {
        const reasonKey =
          order[tk.energy] > order[activeTier]
            ? 'execute.shieldedReasonLow'
            : 'execute.shieldedReasonHigh';
        return { task: tk, reasonKey, shieldType: 'energy' as const };
      }
      return { task: tk, reasonKey: 'execute.shieldedReasonBudget', shieldType: 'cap' as const };
    });

  return { activeTier, visibleTasks, visibleIds, shieldedTasks };
}
