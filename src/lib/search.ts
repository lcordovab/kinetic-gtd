import type {
  AutopilotItem,
  BrainParkItem,
  CompletedHistoryItem,
  GroupedCompletedHistory,
  KineticSnapshot,
  Lang,
  NormalizedWaitingEntry,
  PriceWatchItem,
  ProjectItem,
  TaskItem,
} from '../types/gtd';
import {
  getActiveAutopilotItems,
  getActiveWaitingItems,
  isPriceWatchArchived,
  partitionExecuteTasks,
} from './sheetsApi';

export type SearchCategory =
  | 'all'
  | 'active'
  | 'waiting'
  | 'brainPark'
  | 'projects'
  | 'autopilot'
  | 'done';

export interface SearchTaskResult {
  kind: 'task';
  key: string;
  task: TaskItem;
  shieldState: 'visible' | 'energy' | 'cap';
  matchedKitSnippet?: string;
}

export interface SearchWaitingResult {
  kind: 'waiting';
  key: string;
  entry: NormalizedWaitingEntry;
}

export interface SearchBrainParkResult {
  kind: 'brainPark';
  key: string;
  item: BrainParkItem;
  index: number;
}

export interface SearchProjectResult {
  kind: 'project';
  key: string;
  project: ProjectItem;
}

export interface SearchAutopilotResult {
  kind: 'autopilot';
  key: string;
  item: AutopilotItem;
}

export interface SearchPriceWatchResult {
  kind: 'priceWatch';
  key: string;
  item: PriceWatchItem;
}

export interface SearchCompletedResult {
  kind: 'completed';
  key: string;
  item: CompletedHistoryItem;
}

export type SearchResultItem =
  | SearchTaskResult
  | SearchWaitingResult
  | SearchBrainParkResult
  | SearchProjectResult
  | SearchAutopilotResult
  | SearchPriceWatchResult
  | SearchCompletedResult;

export interface SearchSnapshotParams {
  snapshot: KineticSnapshot;
  completedHistory: GroupedCompletedHistory;
  activeWaiting: ReturnType<typeof getActiveWaitingItems>;
  activeBrainPark: BrainParkItem[];
  rawEnergyPct: number;
  pinnedTaskId: string | null;
  query: string;
  category: SearchCategory;
  lang: Lang;
}

export interface SearchSnapshotResult {
  items: SearchResultItem[];
  counts: Record<SearchCategory, number>;
  isIdleEmpty: boolean;
}

export function normalizeSearchText(val: unknown): string {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesSearchQuery(
  haystackParts: (string | undefined | null)[],
  rawQuery: string,
): boolean {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return true;
  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = normalizeSearchText(haystackParts.filter(Boolean).join(' '));
  if (!haystack) return false;
  return tokens.every((tok) => haystack.includes(tok));
}

function findMatchedKitSnippet(task: TaskItem, rawQuery: string): string | undefined {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return undefined;
  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return undefined;

  for (const field of task.kit_fields ?? []) {
    const combined = normalizeSearchText(`${field.label} ${field.val}`);
    if (tokens.some((tok) => combined.includes(tok))) {
      const compactVal = field.val.replace(/\s+/g, ' ').trim();
      const label = field.label.trim();
      return label ? `${label}: ${compactVal}` : compactVal;
    }
  }
  return undefined;
}

export function searchSnapshot({
  snapshot,
  completedHistory,
  activeWaiting,
  activeBrainPark,
  rawEnergyPct,
  pinnedTaskId,
  query,
  category,
}: SearchSnapshotParams): SearchSnapshotResult {
  const hasQuery = normalizeSearchText(query).length > 0;
  const isIdleEmpty = !hasQuery && category === 'all';

  // 1. Active Tasks (visible + shielded)
  const activeTasks = (snapshot.tasks ?? []).filter((tk) => tk.status === 'ACTIVE');
  const partitioned = partitionExecuteTasks(activeTasks, rawEnergyPct, pinnedTaskId);
  const shieldedMap = new Map(
    partitioned.shieldedTasks.map((entry) => [entry.task.id, entry.shieldType]),
  );

  const orderedActiveTasks: TaskItem[] = [
    ...partitioned.visibleTasks,
    ...partitioned.shieldedTasks.map((s) => s.task),
  ];

  const matchedTasks: SearchTaskResult[] = [];
  for (const task of orderedActiveTasks) {
    const kitParts = (task.kit_fields ?? []).flatMap((f) => [f.label, f.val]);
    const haystack = [
      task.id,
      task.title_en,
      task.title_it,
      task.title_es,
      task.title_pt,
      task.silent_decay_en,
      task.silent_decay_it,
      task.silent_decay_es,
      task.silent_decay_pt,
      task.anchor_en,
      task.anchor_it,
      task.anchor_es,
      task.anchor_pt,
      task.context,
      task.project_code,
      task.energy,
      task.qual_tag,
      ...kitParts,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;

    const shieldState: 'visible' | 'energy' | 'cap' = partitioned.visibleIds.has(task.id)
      ? 'visible'
      : shieldedMap.get(task.id) ?? 'cap';
    const matchedKitSnippet = hasQuery ? findMatchedKitSnippet(task, query) : undefined;

    matchedTasks.push({
      kind: 'task',
      key: `task:${task.id}`,
      task,
      shieldState,
      ...(matchedKitSnippet ? { matchedKitSnippet } : {}),
    });
  }

  // 2. Waiting For (replied -> dueNow -> waitingSoon)
  const matchedWaiting: SearchWaitingResult[] = [];
  for (const entry of activeWaiting.all) {
    const w = entry.item;
    const haystack = [
      w.id,
      w.recipient,
      w.subject,
      w.title_en,
      w.title_it,
      w.title_es,
      w.title_pt,
      w.context,
      w.notes,
      w.thread_ref,
      w.status,
      w.wait_type,
      w.wait_until_date,
      w.qual_tag,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;
    matchedWaiting.push({
      kind: 'waiting',
      key: `waiting:${w.source}:${w.id}`,
      entry,
    });
  }

  // 3. Brain Park
  const matchedBrainPark: SearchBrainParkResult[] = [];
  activeBrainPark.forEach((item, index) => {
    if (!matchesSearchQuery([item.raw_text, item.lang_detected], query)) return;
    matchedBrainPark.push({
      kind: 'brainPark',
      key: `bp:${item.timestamp}:${index}`,
      item,
      index,
    });
  });

  // 4. Projects
  const matchedProjects: SearchProjectResult[] = [];
  for (const project of snapshot.projects ?? []) {
    const haystack = [
      project.code,
      project.domain,
      project.status,
      project.title,
      project.title_en,
      project.title_it,
      project.title_es,
      project.title_pt,
      project.desired_outcome,
      project.outcome,
      project.outcome_en,
      project.outcome_it,
      project.outcome_es,
      project.outcome_pt,
      project.next_action,
      project.next_action_en,
      project.next_action_it,
      project.next_action_es,
      project.next_action_pt,
      project.scratchpad_notes,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;
    matchedProjects.push({
      kind: 'project',
      key: `project:${project.code}`,
      project,
    });
  }

  // 5. Autopilot + Price Watch
  const matchedAutopilot: SearchAutopilotResult[] = [];
  for (const item of getActiveAutopilotItems(snapshot.autopilot ?? [])) {
    const haystack = [
      item.id,
      item.category,
      item.frequency,
      item.title,
      item.title_en,
      item.title_it,
      item.title_es,
      item.title_pt,
      item.details,
      item.notes,
      item.notes_en,
      item.notes_it,
      item.notes_es,
      item.notes_pt,
      item.status_value,
      item.proof_badge,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;
    matchedAutopilot.push({
      kind: 'autopilot',
      key: `autopilot:${item.id}`,
      item,
    });
  }

  const matchedPriceWatch: SearchPriceWatchResult[] = [];
  for (const item of snapshot.priceWatch ?? []) {
    if (isPriceWatchArchived(item)) continue;
    const haystack = [
      item.id,
      item.item,
      item.item_en,
      item.item_it,
      item.item_es,
      item.item_pt,
      item.target_condition,
      item.notes,
      item.notes_en,
      item.notes_it,
      item.notes_es,
      item.notes_pt,
      item.status,
      item.watcher_tool,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;
    matchedPriceWatch.push({
      kind: 'priceWatch',
      key: `pw:${item.id}`,
      item,
    });
  }

  // 6. Completed History
  const matchedCompleted: SearchCompletedResult[] = [];
  for (const item of completedHistory.all) {
    const haystack = [
      item.id,
      item.taskId,
      item.titleEn,
      item.titleIt,
      item.titleEs,
      item.titlePt,
      item.notes,
      item.context,
      item.projectCode,
      item.qualTag,
    ];
    if (!matchesSearchQuery(haystack, query)) continue;
    matchedCompleted.push({
      kind: 'completed',
      key: `done:${item.key}`,
      item,
    });
  }

  const allItems: SearchResultItem[] = [
    ...matchedTasks,
    ...matchedWaiting,
    ...matchedBrainPark,
    ...matchedProjects,
    ...matchedAutopilot,
    ...matchedPriceWatch,
    ...matchedCompleted,
  ];

  const counts: Record<SearchCategory, number> = {
    all: allItems.length,
    active: matchedTasks.length,
    waiting: matchedWaiting.length,
    brainPark: matchedBrainPark.length,
    projects: matchedProjects.length,
    autopilot: matchedAutopilot.length + matchedPriceWatch.length,
    done: matchedCompleted.length,
  };

  if (isIdleEmpty) {
    return { items: [], counts, isIdleEmpty: true };
  }

  let items: SearchResultItem[];
  switch (category) {
    case 'active':
      items = matchedTasks;
      break;
    case 'waiting':
      items = matchedWaiting;
      break;
    case 'brainPark':
      items = matchedBrainPark;
      break;
    case 'projects':
      items = matchedProjects;
      break;
    case 'autopilot':
      items = [...matchedAutopilot, ...matchedPriceWatch];
      break;
    case 'done':
      items = matchedCompleted;
      break;
    default:
      items = allItems;
      break;
  }

  return { items, counts, isIdleEmpty: false };
}
