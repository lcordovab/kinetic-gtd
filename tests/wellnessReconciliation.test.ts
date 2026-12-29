import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AutopilotItem, TaskItem, WellnessLogItem } from '../src/types/gtd';
import {
  WELLNESS_DEBOUNCE_WINDOW_MS,
  filterWellnessLogByWindow,
  formatLocalDateStr,
  getActiveAutopilotItems,
  getCompletedHistory,
  hasAutopilotLogForDay,
  hasSimplifyLogForDay,
  isAutopilotProjectStatus,
  isAutopilotTargetReached,
  isCompletedLeakWin,
  isCompletedPrioritizingWin,
  isDailyCareAutopilotItem,
  isHighLeakTask,
  isWellnessCompletionEntry,
  isWellnessFulfillmentEntry,
  normalizeProjectStatus,
  shouldDebounceWellnessLog,
} from '../src/lib/sheetsApi';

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

test('All 4 locale files maintain exact key parity', () => {
  const flatten = (obj: Record<string, unknown>, prefix = ''): string[] =>
    Object.entries(obj)
      .flatMap(([k, v]) => {
        const key = prefix ? `${prefix}.${k}` : k;
        return v && typeof v === 'object' && !Array.isArray(v)
          ? flatten(v as Record<string, unknown>, key)
          : [key];
      })
      .sort();

  const baseDir = path.resolve(process.cwd(), 'src/locales');
  const enKeys = flatten(JSON.parse(fs.readFileSync(path.join(baseDir, 'en.json'), 'utf8')));
  for (const lang of ['it', 'es', 'pt']) {
    const keys = flatten(JSON.parse(fs.readFileSync(path.join(baseDir, `${lang}.json`), 'utf8')));
    assert.deepEqual(keys, enKeys, `Locale key mismatch in ${lang}.json`);
  }
});
