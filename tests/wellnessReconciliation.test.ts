import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PRIMARY_TAB_ORDER,
  type AutopilotItem,
  type PriceWatchItem,
  type ProjectItem,
  type TaskItem,
  type WaitingForItem,
  type WellnessLogItem,
} from '../src/types/gtd';
import {
  WELLNESS_DEBOUNCE_WINDOW_MS,
  computeWaitingTiming,
  filterWellnessLogByWindow,
  formatLocalDateStr,
  getActiveAutopilotItems,
  getActiveWaitingItems,
  getAutopilotNotes,
  getAutopilotTitle,
  getCompletedHistory,
  getPriceWatchItemName,
  getPriceWatchNotes,
  getProjectNextAction,
  getProjectOutcome,
  getProjectTitle,
  getTaskAnchor,
  getTaskSilentDecay,
  getWaitingGmailUrl,
  hasAutopilotLogForDay,
  hasSimplifyLogForDay,
  isAutopilotProjectStatus,
  isAutopilotTargetReached,
  isCompletedLeakWin,
  isCompletedPrioritizingWin,
  isDailyCareAutopilotItem,
  isHighLeakTask,
  isWaitingStatusActive,
  isWellnessCompletionEntry,
  isWellnessFulfillmentEntry,
  normalizeProjectStatus,
  normalizeWaitingStatus,
  pickLocalizedField,
  shouldDebounceWellnessLog,
} from '../src/lib/sheetsApi';
import { matchesSearchQuery, normalizeSearchText, searchSnapshot } from '../src/lib/search';
import { createDemoSnapshot } from '../src/data/demoData';

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't1',
    status: 'ACTIVE',
    decay: 2,
    rawDecay: 'MD',
    energy: 'E-Mid',
    context: '#LAPTOP',
    time_mins: 10,
    burn_rate_eur_wk: 0,
    days_open: 1,
    project_code: 'NONE',
    title_en: 'Sample task',
    title_it: 'Attività esempio',
    title_es: 'Tarea ejemplo',
    title_pt: 'Tarefa exemplo',
    silent_decay_en: '',
    anchor_en: '',
    kit_lang: 'EN',
    kit_fields: [],
    kit_shape: 'flat',
    qual_tag: 'Peace Protected',
    updated_at: '2026-12-29T08:00:00.000Z',
    ...overrides,
  };
}

function makeLog(overrides: Partial<WellnessLogItem> = {}): WellnessLogItem {
  return {
    date: '2026-12-29',
    week_label: '2026-W53',
    task_id: 'MANUAL',
    action_type: 'REST',
    qual_tag: 'Peace Protected',
    impact_points: 2,
    notes: 'Zero-penalty rest',
    ...overrides,
  };
}

const FIXED_NOW_MS = new Date(2026, 11, 29, 12, 0, 0, 0).getTime();
const TODAY_STR = formatLocalDateStr(new Date(FIXED_NOW_MS));
const YESTERDAY_STR = formatLocalDateStr(new Date(FIXED_NOW_MS - 86_400_000));

test('SIMPLIFY deduplication collapses duplicate project_code, normalized notes, and legacy MANUAL entries per day', () => {
  const logs: WellnessLogItem[] = [
    makeLog({
      date: TODAY_STR,
      task_id: 'MANUAL',
      action_type: 'SIMPLIFICATION',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Home Admin → 1 Task',
    }),
    makeLog({
      date: `${TODAY_STR}T10:15:00`,
      task_id: 'PRJ-HomeAdmin',
      action_type: 'SIMPLIFY',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Home Admin -> 1 Task',
    }),
    makeLog({
      date: `${TODAY_STR}T11:30:00`,
      task_id: 'PRJ-HomeAdmin',
      action_type: 'SIMPLIFIED',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Different wording same project',
    }),
    // Different day MUST be kept separately
    makeLog({
      date: YESTERDAY_STR,
      task_id: 'PRJ-HomeAdmin',
      action_type: 'SIMPLIFY',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Home Admin → 1 Task',
    }),
  ];

  const todayDeduped = filterWellnessLogByWindow(logs, 'today', FIXED_NOW_MS);
  assert.equal(todayDeduped.length, 1);
  assert.equal(todayDeduped[0].task_id, 'PRJ-HomeAdmin');

  const sevenDayDeduped = filterWellnessLogByWindow(logs, '7d', FIXED_NOW_MS);
  assert.equal(sevenDayDeduped.length, 2);

  assert.equal(hasSimplifyLogForDay(logs, 'PRJ-HomeAdmin', 'Other note', TODAY_STR), true);
  assert.equal(hasSimplifyLogForDay(logs, 'PRJ-New', 'Home Admin -> 1 Task', TODAY_STR), true);
  assert.equal(hasSimplifyLogForDay(logs, 'PRJ-Other', 'Unrelated → 1 Task', TODAY_STR), false);
});

test('Cause-and-effect: isHighLeakTask excludes @E-High and every completed open leak appears in Energía Recuperada', () => {
  const openStrategicSprint = makeTask({
    id: 't_strat',
    energy: 'E-High',
    decay: 5,
    rawDecay: 'HD',
    burn_rate_eur_wk: 80,
    project_code: 'PRJ-Career',
    qual_tag: 'Strategic Leverage',
  });
  const openPeaceLeak = makeTask({
    id: 't_peace_leak',
    energy: 'E-Mid',
    decay: 5,
    rawDecay: 'HD',
    burn_rate_eur_wk: 45,
    project_code: 'PRJ-Health',
    qual_tag: 'Peace Protected',
  });
  const openBurnLeak = makeTask({
    id: 't_burn_leak',
    energy: 'E-Low',
    decay: 2,
    rawDecay: 'MD',
    burn_rate_eur_wk: 15,
    project_code: 'NONE',
    qual_tag: 'Other Tag',
  });
  const openLowNonLeak = makeTask({
    id: 't_peace_ld',
    energy: 'E-Low',
    decay: 1,
    rawDecay: 'LD',
    burn_rate_eur_wk: 0,
    project_code: 'NONE',
    qual_tag: 'Peace Protected',
  });

  // @E-High strategic sprint lives in Prioritizing, not Energy Leaks
  assert.equal(isHighLeakTask(openStrategicSprint), false);
  assert.equal(isHighLeakTask(openPeaceLeak), true);
  assert.equal(isHighLeakTask(openBurnLeak), true);
  assert.equal(isHighLeakTask(openLowNonLeak), false);

  // Simulate completing all 4 tasks via getCompletedHistory
  const completedNow = new Date(FIXED_NOW_MS - 3_600_000).toISOString();
  const history = getCompletedHistory(
    {
      tasks: [
        { ...openStrategicSprint, status: 'DONE', updated_at: completedNow },
        { ...openPeaceLeak, status: 'DONE', updated_at: completedNow },
        { ...openBurnLeak, status: 'DONE', updated_at: completedNow },
        { ...openLowNonLeak, status: 'DONE', updated_at: completedNow },
      ],
      wellnessLog: [],
    },
    FIXED_NOW_MS,
  );

  const byId = new Map(history.windowToday.map((item) => [item.id, item]));

  // Strategic sprint -> Prioritizing only, NOT Energy Leaks
  assert.equal(isCompletedPrioritizingWin(byId.get('t_strat')!), true);
  assert.equal(isCompletedLeakWin(byId.get('t_strat')!), false);

  // Every open leak MUST appear in Energía Recuperada upon completion
  assert.equal(isCompletedLeakWin(byId.get('t_peace_leak')!), true);
  assert.equal(isCompletedLeakWin(byId.get('t_burn_leak')!), true);

  // Project task (even with Peace Protected) ALSO appears in Prioritizing -> Avance
  assert.equal(isCompletedPrioritizingWin(byId.get('t_peace_leak')!), true);

  // Peace Protected task completion with LD and €0/wk is NOT a black hole
  assert.equal(isCompletedLeakWin(byId.get('t_peace_ld')!), true);
});

test('Autopilot & Graduated projects do not consume Active Project Cap and daily care wins deduplicate to 1/day', () => {
  assert.equal(normalizeProjectStatus('AUTOPILOT'), 'AUTOPILOT');
  assert.equal(normalizeProjectStatus('GRADUATED'), 'GRADUATED');
  assert.equal(normalizeProjectStatus('graduated'), 'GRADUATED');
  assert.equal(normalizeProjectStatus('unknown'), 'ACTIVE');
  assert.equal(isAutopilotProjectStatus('AUTOPILOT'), true);
  assert.equal(isAutopilotProjectStatus('GRADUATED'), true);
  assert.equal(isAutopilotProjectStatus('ACTIVE'), false);
  assert.equal(isAutopilotProjectStatus('SIMPLIFIED'), false);

  const projects = [
    { code: 'P1', status: normalizeProjectStatus('ACTIVE') },
    { code: 'P2', status: normalizeProjectStatus('AUTOPILOT') },
    { code: 'P3', status: normalizeProjectStatus('GRADUATED') },
    { code: 'P4', status: normalizeProjectStatus('SIMPLIFIED') },
  ];
  const activeCount = projects.filter((p) => p.status === 'ACTIVE').length;
  assert.equal(activeCount, 1);

  const healthItem: AutopilotItem = {
    id: 'ap_mob',
    category: 'Health Floor',
    frequency: 'Daily',
    title: 'Daily Mobility',
    details: '',
    status_value: '3',
    target_value: '3',
  };
  const coupleItem: AutopilotItem = {
    id: 'ap_couple',
    category: 'Couple Care',
    frequency: 'Daily',
    title: 'Evening check-in',
    details: '',
    status_value: '1',
    target_value: '1',
  };
  const pausedItem: AutopilotItem = {
    id: 'ap_paused',
    category: 'Finance',
    frequency: 'Monthly',
    title: 'Old routine',
    details: '',
    status_value: 'PAUSED',
    target_value: '1',
  };
  assert.equal(isDailyCareAutopilotItem(healthItem), true);
  assert.equal(isDailyCareAutopilotItem(coupleItem), true);
  assert.equal(isAutopilotTargetReached('3', '3'), true);
  assert.equal(isAutopilotTargetReached('2', '3'), false);
  assert.equal(getActiveAutopilotItems([healthItem, coupleItem, pausedItem]).length, 2);

  const logs: WellnessLogItem[] = [
    makeLog({
      date: TODAY_STR,
      task_id: 'ap_mob',
      action_type: 'AUTOPILOT',
      qual_tag: 'Peace Protected',
      impact_points: 1,
      notes: 'Daily Mobility',
    }),
    makeLog({
      date: `${TODAY_STR}T18:00:00`,
      task_id: 'ap_mob',
      action_type: 'AUTOPILOT',
      qual_tag: 'Peace Protected',
      impact_points: 1,
      notes: 'Daily Mobility',
    }),
    makeLog({
      date: TODAY_STR,
      task_id: 'ap_couple',
      action_type: 'AUTOPILOT',
      qual_tag: 'Peace Protected',
      impact_points: 1,
      notes: 'Evening check-in',
    }),
  ];

  const todayDeduped = filterWellnessLogByWindow(logs, 'today', FIXED_NOW_MS);
  assert.equal(todayDeduped.length, 2);
  assert.equal(hasAutopilotLogForDay(logs, 'ap_mob', TODAY_STR), true);
  assert.equal(hasAutopilotLogForDay(logs, 'ap_other', TODAY_STR), false);

  // Autopilot wins reflect positively in Solo Disfrutar (Fulfillment) and stay out of task completions
  for (const entry of todayDeduped) {
    assert.equal(isWellnessFulfillmentEntry(entry), true);
    assert.equal(isWellnessCompletionEntry(entry), false);
  }
});

test('Merged Task + Log reconciliation includes DONE tasks missing from Wellness_Log and excludes non-completion events', () => {
  const history = getCompletedHistory(
    {
      tasks: [
        makeTask({
          id: 'task_only',
          status: 'DONE',
          decay: 5,
          rawDecay: 'HD',
          energy: 'E-Low',
          burn_rate_eur_wk: 20,
          qual_tag: 'Peace Protected',
          updated_at: new Date(FIXED_NOW_MS - 7_200_000).toISOString(),
        }),
        makeTask({
          id: 'merged_task',
          status: 'DONE',
          decay: 2,
          rawDecay: 'MD',
          energy: 'E-High',
          project_code: 'PRJ-Career',
          qual_tag: 'Strategic Leverage',
          updated_at: new Date(FIXED_NOW_MS - 3_600_000).toISOString(),
        }),
      ],
      wellnessLog: [
        makeLog({
          date: TODAY_STR,
          task_id: 'merged_task',
          action_type: 'COMPLETION',
          qual_tag: 'Strategic Leverage',
          impact_points: 3,
          notes: 'Merged task title',
        }),
        makeLog({
          date: TODAY_STR,
          task_id: 'MANUAL',
          action_type: 'COMPLETION',
          qual_tag: 'Energy Refunded',
          impact_points: 2,
          notes: 'Manual completion win',
        }),
        // Non-completion entries MUST NOT appear in getCompletedHistory
        makeLog({ date: TODAY_STR, task_id: 'MANUAL', action_type: 'REST', notes: 'Rest' }),
        makeLog({ date: TODAY_STR, task_id: 'MANUAL', action_type: 'FULFILLMENT', notes: 'Joy' }),
        makeLog({ date: TODAY_STR, task_id: 'PRJ-1', action_type: 'SIMPLIFY', notes: 'P1 → 1 Task' }),
        makeLog({ date: TODAY_STR, task_id: 'ap_mob', action_type: 'AUTOPILOT', notes: 'Mobility' }),
      ],
    },
    FIXED_NOW_MS,
  );

  assert.equal(history.windowToday.length, 3);
  const sources = new Map(history.windowToday.map((item) => [item.key, item.source]));
  assert.equal(sources.get('task:task_only'), 'Tasks');
  assert.equal(sources.get('task:merged_task'), 'Merged');
  assert.equal(
    history.windowToday.some((item) => item.source === 'Wellness_Log' && item.titleEn === 'Manual completion win'),
    true,
  );

  const taskOnly = history.windowToday.find((item) => item.id === 'task_only')!;
  assert.equal(isCompletedLeakWin(taskOnly), true);

  const merged = history.windowToday.find((item) => item.id === 'merged_task')!;
  assert.equal(isCompletedPrioritizingWin(merged), true);
  assert.equal(merged.impactPoints, 3);
});

test('Anti-double-tap guard debounces identical REST/FULFILLMENT logs within 60s', () => {
  const recent = new Map<string, number>();
  const t0 = 1_700_000_000_000;

  assert.equal(shouldDebounceWellnessLog(recent, 'REST', 'Zero-penalty rest', t0), false);
  assert.equal(shouldDebounceWellnessLog(recent, 'REST', 'Zero-penalty rest', t0 + 15_000), true);
  assert.equal(shouldDebounceWellnessLog(recent, 'REST', 'Zero-penalty rest', t0 + WELLNESS_DEBOUNCE_WINDOW_MS), false);

  assert.equal(shouldDebounceWellnessLog(recent, 'FULFILLMENT', 'Just for Fun', t0 + 1_000), false);
  assert.equal(shouldDebounceWellnessLog(recent, 'FULFILLMENT', 'Just for Fun', t0 + 20_000), true);
  assert.equal(shouldDebounceWellnessLog(recent, 'FULFILLMENT', 'Different joy', t0 + 20_000), false);

  // Task completions are never debounced by this guard
  assert.equal(shouldDebounceWellnessLog(recent, 'COMPLETION', 'Same title', t0), false);
  assert.equal(shouldDebounceWellnessLog(recent, 'COMPLETION', 'Same title', t0 + 100), false);
});

test('All 4 locale files maintain exact key and placeholder parity', () => {
  const flattenMap = (obj: Record<string, unknown>, prefix = ''): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        Object.assign(out, flattenMap(v as Record<string, unknown>, key));
      } else {
        out[key] = String(v ?? '');
      }
    }
    return out;
  };
  const extractPlaceholders = (s: string): string[] =>
    Array.from(s.matchAll(/\{\{(\w+)\}\}/g), (m) => m[1]).sort();

  const baseDir = path.resolve(process.cwd(), 'src/locales');
  const enMap = flattenMap(JSON.parse(fs.readFileSync(path.join(baseDir, 'en.json'), 'utf8')));
  const enKeys = Object.keys(enMap).sort();

  for (const lang of ['it', 'es', 'pt']) {
    const map = flattenMap(JSON.parse(fs.readFileSync(path.join(baseDir, `${lang}.json`), 'utf8')));
    const keys = Object.keys(map).sort();
    assert.deepEqual(keys, enKeys, `Locale key mismatch in ${lang}.json`);
    for (const key of enKeys) {
      assert.deepEqual(
        extractPlaceholders(map[key]),
        extractPlaceholders(enMap[key]),
        `Placeholder mismatch for "${key}" in ${lang}.json`,
      );
    }
  }
});

test('Manual-only Waiting For: REPLIED stays active, never flags 72h overdue, and groups at the top', () => {
  assert.equal(normalizeWaitingStatus('REPLIED'), 'REPLIED');
  assert.equal(normalizeWaitingStatus('replied'), 'REPLIED');
  assert.equal(normalizeWaitingStatus('REPLY_RECEIVED'), 'REPLIED');
  assert.equal(normalizeWaitingStatus('RESOLVED'), 'RESOLVED');
  assert.equal(normalizeWaitingStatus('DONE'), 'RESOLVED');
  assert.equal(normalizeWaitingStatus('CANCELLED'), 'CANCELLED');
  assert.equal(normalizeWaitingStatus('DUE_72H'), 'DUE_72H');
  assert.equal(normalizeWaitingStatus('WAITING'), 'WAITING');

  assert.equal(isWaitingStatusActive('REPLIED'), true);
  assert.equal(isWaitingStatusActive('WAITING'), true);
  assert.equal(isWaitingStatusActive('DUE_72H'), true);
  assert.equal(isWaitingStatusActive('RESOLVED'), false);
  assert.equal(isWaitingStatusActive('CANCELLED'), false);

  const oldSentIso = new Date(FIXED_NOW_MS - 120 * 3_600_000).toISOString();
  const oldDueIso = new Date(FIXED_NOW_MS - 48 * 3_600_000).toISOString();
  const repliedItem: WaitingForItem = {
    id: 'wf_replied',
    source: 'Waiting_For',
    status: 'REPLIED',
    recipient: 'Coordinator Desk',
    subject: 'Schedule reply received',
    context: '#EMAIL',
    sent_at: oldSentIso,
    followup_due_at: oldDueIso,
    nudge_count: 0,
    thread_ref: '18f123456789abcd',
    updated_at: new Date(FIXED_NOW_MS - 3_600_000).toISOString(),
  };
  const dueItem: WaitingForItem = {
    ...repliedItem,
    id: 'wf_due',
    status: 'DUE_72H',
    thread_ref: '18f123456789abce',
  };
  const soonItem: WaitingForItem = {
    ...repliedItem,
    id: 'wf_soon',
    status: 'WAITING',
    sent_at: new Date(FIXED_NOW_MS - 10 * 3_600_000).toISOString(),
    followup_due_at: new Date(FIXED_NOW_MS + 62 * 3_600_000).toISOString(),
    thread_ref: '18f123456789abcf',
  };
  const resolvedItem: WaitingForItem = {
    ...repliedItem,
    id: 'wf_resolved',
    status: 'RESOLVED',
    thread_ref: '18f123456789abd0',
  };
  const cancelledItem: WaitingForItem = {
    ...repliedItem,
    id: 'wf_cancelled',
    status: 'CANCELLED',
    thread_ref: '18f123456789abd1',
  };

  const repliedTiming = computeWaitingTiming(repliedItem, FIXED_NOW_MS);
  assert.equal(repliedTiming.isOverdue72h, false);
  assert.equal(repliedTiming.overdueHours, 0);
  assert.equal(repliedTiming.hoursRemaining, 0);

  const grouped = getActiveWaitingItems(
    { tasks: [], waitingFor: [repliedItem, dueItem, soonItem, resolvedItem, cancelledItem] },
    FIXED_NOW_MS,
  );
  assert.equal(grouped.replied.length, 1);
  assert.equal(grouped.replied[0].item.id, 'wf_replied');
  assert.equal(grouped.dueNow.length, 1);
  assert.equal(grouped.dueNow[0].item.id, 'wf_due');
  assert.equal(grouped.waitingSoon.length, 1);
  assert.equal(grouped.waitingSoon[0].item.id, 'wf_soon');
  assert.equal(grouped.all.length, 3);
  assert.equal(grouped.all[0].item.id, 'wf_replied');

  // Gmail URL helpers handle raw hex thread IDs and fallback search URLs
  assert.equal(
    getWaitingGmailUrl(repliedItem),
    'https://mail.google.com/mail/#all/18f123456789abcd',
  );
  assert.equal(
    getWaitingGmailUrl({ thread_ref: 'non-hex-ref', subject: 'Budget Note', recipient: '' }),
    'https://mail.google.com/mail/#search/Budget%20Note',
  );
});

test('Global Search: calm empty state, accent-insensitive 4-language matching, kits, and energy-shielded status', () => {
  assert.equal(normalizeSearchText('Calefacción Renovação'), 'calefaccion renovacao');
  assert.equal(matchesSearchQuery(['Programar pagos de calefacción'], 'calefaccion'), true);

  const snapshot = createDemoSnapshot();
  const activeWaiting = getActiveWaitingItems(snapshot, FIXED_NOW_MS);
  const completedHistory = getCompletedHistory(snapshot, FIXED_NOW_MS);
  const activeBrainPark = snapshot.brainPark;

  // Idle empty state when query is blank and category is 'all'
  const idle = searchSnapshot({
    snapshot,
    completedHistory,
    activeWaiting,
    activeBrainPark,
    rawEnergyPct: 25,
    pinnedTaskId: null,
    query: '',
    category: 'all',
    lang: 'EN',
  });
  assert.equal(idle.isIdleEmpty, true);
  assert.equal(idle.items.length, 0);

  // Selecting a chip without typing shows only that slice
  const waitingOnly = searchSnapshot({
    snapshot,
    completedHistory,
    activeWaiting,
    activeBrainPark,
    rawEnergyPct: 25,
    pinnedTaskId: null,
    query: '   ',
    category: 'waiting',
    lang: 'EN',
  });
  assert.equal(waitingOnly.isIdleEmpty, false);
  assert.equal(waitingOnly.items.length, activeWaiting.all.length);
  assert.equal(waitingOnly.items.every((i) => i.kind === 'waiting'), true);
  assert.equal(
    waitingOnly.items[0].kind === 'waiting' && waitingOnly.items[0].entry.item.status === 'REPLIED',
    true,
  );

  // Accent-insensitive search matches ES field ("calefacción") when UI is EN
  const accentHit = searchSnapshot({
    snapshot,
    completedHistory,
    activeWaiting,
    activeBrainPark,
    rawEnergyPct: 25,
    pinnedTaskId: null,
    query: 'calefaccion',
    category: 'all',
    lang: 'EN',
  });
  assert.equal(
    accentHit.items.some((r) => r.kind === 'task' && r.task.id === 'demo_005'),
    true,
  );

  // Search matches Copy-Paste Kit values and includes kit match snippet
  const kitHit = searchSnapshot({
    snapshot,
    completedHistory,
    activeWaiting,
    activeBrainPark,
    rawEnergyPct: 25,
    pinnedTaskId: null,
    query: 'EXEMPLO',
    category: 'all',
    lang: 'EN',
  });
  const demo001 = kitHit.items.find((r) => r.kind === 'task' && r.task.id === 'demo_001');
  assert.ok(demo001 && demo001.kind === 'task');
  assert.ok(demo001.matchedKitSnippet?.includes('STUDIO EXEMPLO SRL'));

  // Energy-shielded status: @E-High task at 25% energy is flagged as shieldState: 'energy'
  const highHit = searchSnapshot({
    snapshot,
    completedHistory,
    activeWaiting,
    activeBrainPark,
    rawEnergyPct: 25,
    pinnedTaskId: null,
    query: 'PRJ-Career',
    category: 'active',
    lang: 'EN',
  });
  const demo007 = highHit.items.find((r) => r.kind === 'task' && r.task.id === 'demo_007');
  assert.ok(demo007 && demo007.kind === 'task');
  assert.equal(demo007.shieldState, 'energy');

  // Matches across Brain Park, Projects, Autopilot, Price Watch, and Completed
  assert.equal(
    searchSnapshot({
      snapshot,
      completedHistory,
      activeWaiting,
      activeBrainPark,
      rawEnergyPct: 55,
      pinnedTaskId: null,
      query: 'acoustic',
      category: 'brainPark',
      lang: 'EN',
    }).items.length,
    2,
  );
  assert.equal(
    searchSnapshot({
      snapshot,
      completedHistory,
      activeWaiting,
      activeBrainPark,
      rawEnergyPct: 55,
      pinnedTaskId: null,
      query: 'Transizione',
      category: 'projects',
      lang: 'EN',
    }).items.length,
    1,
  );
  assert.equal(
    searchSnapshot({
      snapshot,
      completedHistory,
      activeWaiting,
      activeBrainPark,
      rawEnergyPct: 55,
      pinnedTaskId: null,
      query: 'Termostato',
      category: 'autopilot',
      lang: 'EN',
    }).items.some((r) => r.kind === 'priceWatch' && r.item.id === 'demo_pw_2'),
    true,
  );
  assert.equal(
    searchSnapshot({
      snapshot,
      completedHistory,
      activeWaiting,
      activeBrainPark,
      rawEnergyPct: 55,
      pinnedTaskId: null,
      query: 'auto-debit',
      category: 'done',
      lang: 'EN',
    }).items.some((r) => r.kind === 'completed' && r.item.id === 'demo_010'),
    true,
  );
});

test('4-language picker falls back gracefully: active lang -> EN -> legacy column', () => {
  assert.equal(
    pickLocalizedField({ en: 'English', it: 'Italiano', es: 'Español', pt: 'Português' }, 'IT'),
    'Italiano',
  );
  assert.equal(
    pickLocalizedField({ en: 'English', it: '   ', fallback: 'Legacy' }, 'IT'),
    'English',
  );
  assert.equal(
    pickLocalizedField({ en: '', es: '', fallback: 'Legacy value' }, 'ES'),
    'Legacy value',
  );

  const partialTask = makeTask({
    silent_decay_en: 'Decay EN',
    silent_decay_pt: 'Desgaste PT',
    anchor_en: 'Anchor EN',
    anchor_es: 'Ancla ES',
  });
  assert.equal(getTaskSilentDecay(partialTask, 'PT'), 'Desgaste PT');
  assert.equal(getTaskSilentDecay(partialTask, 'IT'), 'Decay EN');
  assert.equal(getTaskAnchor(partialTask, 'ES'), 'Ancla ES');
  assert.equal(getTaskAnchor(partialTask, 'PT'), 'Anchor EN');

  const project: ProjectItem = {
    code: 'PRJ-1',
    status: 'ACTIVE',
    domain: 'Work',
    title: 'Legacy Project Title',
    title_it: 'Titolo Progetto IT',
    desired_outcome: 'Legacy Outcome',
    outcome_en: 'Outcome EN',
    outcome_es: 'Resultado ES',
    next_action: 'Legacy Next',
    next_action_pt: 'Próxima Ação PT',
    active_task_id: 'NONE',
    scratchpad_notes: '',
  };
  assert.equal(getProjectTitle(project, 'IT'), 'Titolo Progetto IT');
  assert.equal(getProjectTitle(project, 'EN'), 'Legacy Project Title');
  assert.equal(getProjectOutcome(project, 'ES'), 'Resultado ES');
  assert.equal(getProjectOutcome(project, 'IT'), 'Outcome EN');
  assert.equal(getProjectNextAction(project, 'PT'), 'Próxima Ação PT');
  assert.equal(getProjectNextAction(project, 'EN'), 'Legacy Next');

  const ap: AutopilotItem = {
    id: 'ap_1',
    category: 'Health',
    frequency: 'Daily',
    title: 'Legacy AP Title',
    title_es: 'Título AP ES',
    details: 'Legacy AP Details',
    notes_it: 'Note AP IT',
    status_value: '0',
    target_value: '1',
  };
  assert.equal(getAutopilotTitle(ap, 'ES'), 'Título AP ES');
  assert.equal(getAutopilotTitle(ap, 'PT'), 'Legacy AP Title');
  assert.equal(getAutopilotNotes(ap, 'IT'), 'Note AP IT');
  assert.equal(getAutopilotNotes(ap, 'EN'), 'Legacy AP Details');

  const pw: PriceWatchItem = {
    id: 'pw_1',
    item: 'Legacy Item',
    item_pt: 'Item PT',
    target_condition: 'Drop 20%',
    notes: 'Legacy Notes',
    notes_es: 'Notas ES',
    status: 'WATCHING',
  };
  assert.equal(getPriceWatchItemName(pw, 'PT'), 'Item PT');
  assert.equal(getPriceWatchItemName(pw, 'IT'), 'Legacy Item');
  assert.equal(getPriceWatchNotes(pw, 'ES'), 'Notas ES');
  assert.equal(getPriceWatchNotes(pw, 'EN'), 'Legacy Notes');
});

test('Primary navigation tab order matches spec and has exact Core labels with zero % in Wellness Fair Meter copy', () => {
  assert.deepEqual(PRIMARY_TAB_ORDER, ['wellness', 'autopilot', 'gatekeeper', 'execute', 'focus']);
  assert.equal(PRIMARY_TAB_ORDER[0], 'wellness');

  const expectedCore: Record<string, string> = {
    en: 'Core',
    it: 'Nucleo',
    es: 'Núcleo',
    pt: 'Núcleo',
  };

  const baseDir = path.resolve(process.cwd(), 'src/locales');
  for (const lang of ['en', 'it', 'es', 'pt']) {
    const json = JSON.parse(fs.readFileSync(path.join(baseDir, `${lang}.json`), 'utf8')) as {
      nav?: Record<string, string>;
      autopilot?: Record<string, unknown>;
      wellness?: Record<string, unknown>;
    };
    assert.ok(json.nav, `Missing nav object in ${lang}.json`);
    for (const id of PRIMARY_TAB_ORDER) {
      const label = json.nav?.[id];
      assert.equal(typeof label, 'string', `Missing nav.${id} in ${lang}.json`);
      assert.ok(label.trim().length > 0, `Empty nav.${id} in ${lang}.json`);
    }
    assert.equal(json.nav?.autopilot, expectedCore[lang]);
    assert.equal(json.autopilot?.title, expectedCore[lang]);
    for (const [k, v] of Object.entries(json.wellness ?? {})) {
      if ((k.startsWith('fairMeter') || k.startsWith('dailyMeter')) && typeof v === 'string') {
        assert.equal(v.includes('%'), false, `Unexpected % in ${lang}.wellness.${k}: ${v}`);
      }
    }
  }
});
