export type Lang = 'EN' | 'IT' | 'ES' | 'PT';
export const PRIMARY_TAB_ORDER = [
  'wellness',
  'autopilot',
  'gatekeeper',
  'execute',
  'focus',
] as const;
export type TabId = (typeof PRIMARY_TAB_ORDER)[number];
export type EnergyLevel = 'E-Low' | 'E-Mid' | 'E-High';
export type TaskStatus = 'ACTIVE' | 'WAIT' | 'DONE' | 'PARKED';
export type ProjectStatus = 'ACTIVE' | 'PARKED' | 'COMPLETED' | 'SIMPLIFIED' | 'AUTOPILOT' | 'GRADUATED';
export type KitShape = 'flat' | 'fields';

export interface KitField {
  label: string;
  val: string;
}

export type WaitingType = 'FOLLOW_UP' | 'WAITING_DATE';
export type WaitingStatus = 'WAITING' | 'DUE_72H' | 'REPLIED' | 'RESOLVED' | 'CANCELLED';
export type WaitingSource = 'Waiting_For' | 'Tasks';
export type DraftCreatedFlag = 'YES' | 'NO';

export interface WaitingMetadata {
  wait_type?: WaitingType;
  wait_until_date?: string; // YYYY-MM-DD
  sent_at?: string;
  followup_due_at?: string;
  nudge_count?: number;
  thread_ref?: string;
  recipient_lang?: Lang;
  recipient?: string;
  subject?: string;
}

export interface TaskItem {
  id: string;
  status: TaskStatus;
  decay: number; // Normalized 0..5 (>= 4 = High Decay)
  rawDecay?: string | number;
  energy: EnergyLevel;
  context: string;
  time_mins: number;
  burn_rate_eur_wk: number;
  days_open: number;
  project_code: string;
  title_en: string;
  title_it: string;
  title_es: string;
  title_pt: string;
  silent_decay_en: string;
  silent_decay_it?: string;
  silent_decay_es?: string;
  silent_decay_pt?: string;
  anchor_en: string;
  anchor_it?: string;
  anchor_es?: string;
  anchor_pt?: string;
  kit_lang: Lang;
  kit_fields: KitField[];
  kit_shape: KitShape;
  qual_tag: string;
  updated_at: string;
  wait_type?: WaitingType;
  wait_until_date?: string; // YYYY-MM-DD
  sent_at?: string;
  followup_due_at?: string;
  nudge_count?: number;
  thread_ref?: string;
  recipient_lang?: Lang;
  recipient?: string;
}

export interface WaitingForItem {
  id: string;
  source: WaitingSource;
  task_id?: string;
  wait_type?: WaitingType;
  wait_until_date?: string; // YYYY-MM-DD
  status: WaitingStatus;
  recipient: string;
  subject: string;
  context: string;
  sent_at: string;
  followup_due_at: string;
  nudge_count: number;
  thread_ref: string;
  updated_at?: string;
  draft_created?: DraftCreatedFlag;
  recipient_lang?: Lang;
  qual_tag?: string;
  notes?: string;
  title_en?: string;
  title_it?: string;
  title_es?: string;
  title_pt?: string;
}

export interface WaitingTiming {
  sentAtMs: number;
  dueAtMs: number;
  elapsedHours: number;
  hoursRemaining: number;
  overdueHours: number;
  isOverdue72h: boolean;
}

export interface WaitingDateTiming {
  waitUntilDate: string; // normalized YYYY-MM-DD or ''
  daysUntilDate: number | null;
  isDateReached: boolean;
}

export interface NormalizedWaitingEntry {
  item: WaitingForItem;
  waitType: WaitingType;
  timing: WaitingTiming;
  dateTiming?: WaitingDateTiming;
}

export interface PartitionedWaitingItems {
  followUps: {
    replied: NormalizedWaitingEntry[];
    dueNow: NormalizedWaitingEntry[];
    within72h: NormalizedWaitingEntry[];
    all: NormalizedWaitingEntry[];
  };
  waitingByDate: {
    readyNow: NormalizedWaitingEntry[];
    upcoming: NormalizedWaitingEntry[];
    all: NormalizedWaitingEntry[];
  };
}

export interface ProjectItem {
  code: string;
  status: ProjectStatus;
  domain: string;
  title: string;
  title_en?: string;
  title_it?: string;
  title_es?: string;
  title_pt?: string;
  desired_outcome: string;
  outcome?: string;
  outcome_en?: string;
  outcome_it?: string;
  outcome_es?: string;
  outcome_pt?: string;
  next_action?: string;
  next_action_en?: string;
  next_action_it?: string;
  next_action_es?: string;
  next_action_pt?: string;
  active_task_id: string;
  scratchpad_notes: string;
}

export type AutopilotStatus = 'ACTIVE' | 'AUTOMATED' | 'SCHEDULED' | 'PAUSED' | 'ARCHIVED';
export type AutopilotLayer = 'CONQUERED' | 'FLOOR' | 'WATCHER' | 'ARCHIVED';
export type PriceWatchStatus =
  | 'ACTIVE_WATCHER'
  | 'WATCHING'
  | 'SETUP_NEEDED'
  | 'WAITING_SIZE'
  | 'TRIGGERED'
  | 'ACQUIRED'
  | 'PENDING'
  | 'DONE'
  | 'ARCHIVED';

export interface AutopilotUpdatePatch {
  status_value?: string;
  next_due_date?: string;
  autopilot_status?: AutopilotStatus;
  revoke_wellness_log?: boolean;
  revoke_date?: string; // YYYY-MM-DD in Europe/Rome
}

export interface AutopilotItem {
  id: string;
  category: string;
  frequency: string;
  title: string;
  title_en?: string;
  title_it?: string;
  title_es?: string;
  title_pt?: string;
  details: string;
  notes?: string;
  notes_en?: string;
  notes_it?: string;
  notes_es?: string;
  notes_pt?: string;
  status_value: string;
  target_value: string;
  autopilot_status?: AutopilotStatus;
  layer?: AutopilotLayer;
  next_due_date?: string;
  interval_days?: number;
  proof_badge?: string;
}

export interface WellnessLogItem {
  date: string;
  week_label: string;
  task_id: string;
  action_type: string;
  qual_tag: string;
  impact_points: number;
  notes: string;
}

export interface PriceWatchItem {
  id: string;
  item: string;
  item_en?: string;
  item_it?: string;
  item_es?: string;
  item_pt?: string;
  target_condition: string;
  notes: string;
  notes_en?: string;
  notes_it?: string;
  notes_es?: string;
  notes_pt?: string;
  status: PriceWatchStatus | string;
  watcher_tool?: string;
  watcher_url?: string;
}

export type BrainParkStatus = 'PARKED' | 'PROCESSED' | 'DISCARD';

export interface BrainParkItem {
  id?: string;
  timestamp: string;
  raw_text: string;
  lang_detected: Lang;
  status: BrainParkStatus | string;
}

export interface ConfigRadarItem {
  key: string;
  value: string;
  description: string;
}

export interface RadarEvent {
  title: string;
  start: string;
  end: string;
}

export interface RadarPayload {
  upcoming_events: RadarEvent[];
  holidays: RadarEvent[];
  birthdays: RadarEvent[];
  visitor_flag: boolean;
}

export interface GmailReplyItem {
  subject: string;
  snippet: string;
  id: string;
}

export interface MilestoneItem {
  date: string;
  label: string;
}

export interface KineticSnapshot {
  timestamp: string;
  tasks: TaskItem[];
  waitingFor: WaitingForItem[];
  projects: ProjectItem[];
  autopilot: AutopilotItem[];
  wellnessLog: WellnessLogItem[];
  priceWatch: PriceWatchItem[];
  brainPark: BrainParkItem[];
  configRadar: ConfigRadarItem[];
  radar: RadarPayload;
  gmailReplies: GmailReplyItem[];
}

export type SyncState = 'synced' | 'syncing' | 'offline' | 'demo';

export interface VaultCredentials {
  appsScriptUrl: string;
  syncToken: string;
}

export interface FairMeterWeights {
  energyRefunded: number;
  strategicLeverage: number;
  peaceProtected: number;
  fulfillmentLived: number;
}

export type CoreGateWindow = 'morning' | 'midday' | 'evening';

export interface CoreGateRequirement {
  item: AutopilotItem;
  current: number;
  required: number;
  target: number;
  met: boolean;
  dueHour?: number;
}

export interface CoreGateEvaluation {
  unlocked: boolean;
  window: CoreGateWindow;
  romeHour: number;
  dateKey: string;
  requiredItems: CoreGateRequirement[];
  missingItems: CoreGateRequirement[];
  overriddenToday: boolean;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface LocalPrefs {
  activeLang: Lang;
  themeMode: ThemeMode;
  rawEnergyPct: number;
  morningMode: 'RECOVERY' | 'ACTIVE_GYM';
  partnerBusyWeekend: boolean;
  eveningBrakeEnabled: boolean;
  fairMeterWeights: FairMeterWeights;
  stuckDraftTitle?: string;
  coreGateOverrideDate?: string; // YYYY-MM-DD in Europe/Rome; expires at 00:00 Europe/Rome
  lastCoreResetDate?: string; // YYYY-MM-DD in Europe/Rome
  lastCoreWeeklyResetWeek?: string; // YYYY-Www ISO week in Europe/Rome
}

export type CompletedWindow = 'today' | '7d' | '30d';
export type DailyFairMeterSource = 'live' | 'snapshot' | 'reconstructed' | 'rest';

export interface DailyFairMeterPoint {
  dateKey: string; // YYYY-MM-DD in Europe/Rome
  points: number | null; // non-negative integer points; null only for intermediate rest days
  source: DailyFairMeterSource;
  isToday: boolean;
  eventCount: number;
}

export interface DailyFairMeterMetrics {
  dateKey: string;
  points: number; // non-negative integer points
  eventCount: number;
}

export type WellnessTileKey = 'prioritizing' | 'simplified' | 'leaks' | 'fulfillment';
export type CompletedSource = 'Tasks' | 'Wellness_Log' | 'Merged';

export interface CompletedHistoryItem {
  key: string;
  id: string;
  taskId?: string;
  source: CompletedSource;
  canReopenTask: boolean;
  titleEn: string;
  titleIt?: string;
  titleEs?: string;
  titlePt?: string;
  completedAt: string;
  completedAtMs: number;
  dateKey?: string; // YYYY-MM-DD in Europe/Rome
  hasExplicitTime: boolean;
  qualTag?: string;
  impactPoints?: number;
  notes?: string;
  projectCode?: string;
  context?: string;
  isDemoNote?: boolean;
  rawLogDate?: string;
  rawLogNotes?: string;
  rawActionType?: string;
  decay?: number;
  rawDecay?: string | number;
  burnRateEurWk?: number;
  energy?: EnergyLevel;
  weekLabel?: string;
}

export interface GroupedCompletedHistory {
  today: CompletedHistoryItem[];
  earlier7d: CompletedHistoryItem[];
  earlier30d: CompletedHistoryItem[];
  windowToday: CompletedHistoryItem[];
  window7d: CompletedHistoryItem[];
  window30d: CompletedHistoryItem[];
  all: CompletedHistoryItem[];
}

export type SheetActionType =
  | 'COMPLETE_TASK'
  | 'REOPEN_TASK'
  | 'ADD_BRAIN_PARK'
  | 'UPDATE_BRAIN_PARK'
  | 'UPDATE_KIT'
  | 'MOVE_TO_WAIT'
  | 'NUDGE_WAITING'
  | 'RESOLVE_WAITING'
  | 'UPDATE_WAITING_DATE'
  | 'ACTIVATE_WAITING_TASK'
  | 'UPDATE_AUTOPILOT'
  | 'LOG_WELLNESS'
  | 'UPSERT_DAILY_FAIR_METER'
  | 'SIMPLIFY_PROJECT'
  | 'ACTIVATE_PROJECT';

export interface QueuedMutation {
  id: string;
  action: SheetActionType;
  payload: Record<string, unknown>;
  createdAt: string;
}
