import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AutopilotItem,
  BrainParkItem,
  KineticSnapshot,
  WellnessLogItem,
} from '../src/types/gtd';
import {
  getCompletedHistory,
  buildUpdateAutopilotPayload,
  buildUpdateBrainParkPayload,
  clampAutopilotStep,
  computeTodayFairMeter,
  evaluateCoreGate,
  generateBrainParkId,
  getActiveBrainParkItems,
  matchesBrainParkItem,
  revokeAutopilotLogForDay,
  shouldRevokeAutopilotWellnessLog,
  updateBrainParkItemInList,
} from '../src/lib/sheetsApi';
import { searchSnapshot } from '../src/lib/search';
import {
  DEFAULT_PREFS,
  getNextQuickToggleTheme,
  resolveEffectiveTheme,
  sanitizeThemeMode,
} from '../src/lib/vault';

function makeAutopilot(overrides: Partial<AutopilotItem> = {}): AutopilotItem {
  return {
    id: 'ap_water',
    category: 'Daily Care',
    frequency: 'Daily',
    title: 'Drink Water',
    title_en: 'Drink Water',
    details: '',
    status_value: '0',
    target_value: '3',
    autopilot_status: 'ACTIVE',
    layer: 'FLOOR',
    ...overrides,
  };
}

function makeEmptySnapshot(overrides: Partial<KineticSnapshot> = {}): KineticSnapshot {
  return {
    tasks: [],
    projects: [],
    autopilot: [],
    brainPark: [],
    priceWatch: [],
    wellnessLog: [],
    calendarRadar: [],
    waitingFor: [],
    configRadar: [],
    syncedAt: '2026-05-10T10:00:00.000Z',
    ...overrides,
  };
}

test('clampAutopilotStep clamps at 0 on decrement and caps at target on increment', () => {
  assert.equal(clampAutopilotStep('0', -1, '3'), 0);
  assert.equal(clampAutopilotStep('1', -1, '3'), 0);
  assert.equal(clampAutopilotStep('2', -1, '3'), 1);
  assert.equal(clampAutopilotStep('2', -5, '3'), 0);
  assert.equal(clampAutopilotStep('2', 1, '3'), 3);
  assert.equal(clampAutopilotStep('3', 1, '3'), 3);
  assert.equal(clampAutopilotStep('not-a-number', -1, '3'), 0);
  assert.equal(clampAutopilotStep('11', 1, '12'), 12);
  assert.equal(clampAutopilotStep('12', -1, '12'), 11);
});

test('shouldRevokeAutopilotWellnessLog triggers only when daily care drops below target', () => {
  const dailyCare = makeAutopilot({ id: 'ap_care', category: 'Daily Care', target_value: '3' });
  assert.equal(shouldRevokeAutopilotWellnessLog(dailyCare, '3', '2'), true);
  assert.equal(shouldRevokeAutopilotWellnessLog(dailyCare, '2', '1'), false);
  assert.equal(shouldRevokeAutopilotWellnessLog(dailyCare, '2', '3'), false);

  const nonDaily = makeAutopilot({
    id: 'ap_monthly',
    category: 'Finance',
    frequency: 'Monthly',
    target_value: '1',
  });
  assert.equal(shouldRevokeAutopilotWellnessLog(nonDaily, '1', '0'), false);
});

test('revokeAutopilotLogForDay removes only today Europe/Rome matching AUTOPILOT row and updates Fair Meter', () => {
  // 2026-05-10 10:00 UTC -> 12:00 Europe/Rome (CEST)
  const nowMs = Date.parse('2026-05-10T10:00:00.000Z');
  const todayKey = '2026-05-10';
  const yesterdayKey = '2026-05-09';

  const log: WellnessLogItem[] = [
    {
      date: '2026-05-10T09:15:00.000Z',
      week_label: '2026-W19',
      action_type: 'AUTOPILOT',
      task_id: 'ap_water',
      impact_points: 1,
      qual_tag: 'Peace Protected',
      notes: 'Drink Water',
    },
    {
      date: '2026-05-09T20:00:00.000Z',
      week_label: '2026-W19',
      action_type: 'AUTOPILOT',
      task_id: 'ap_water',
      impact_points: 1,
      qual_tag: 'Peace Protected',
      notes: 'Drink Water yesterday',
    },
    {
      date: '2026-05-10T08:00:00.000Z',
      week_label: '2026-W19',
      action_type: 'AUTOPILOT',
      task_id: 'ap_stretch',
      impact_points: 1,
      qual_tag: 'Peace Protected',
      notes: 'Stretch',
    },
  ];

  const beforeSnap = makeEmptySnapshot({ wellnessLog: log });
  const beforeHistory = getCompletedHistory(beforeSnap, nowMs);
  const beforeMeter = computeTodayFairMeter(beforeSnap, beforeHistory, DEFAULT_PREFS.fairMeterWeights, nowMs);

  const { nextLog, removed } = revokeAutopilotLogForDay(log, 'ap_water', todayKey);
  assert.equal(removed, true);
  assert.equal(nextLog.length, 2);
  assert.ok(nextLog.some((e) => e.task_id === 'ap_water' && e.date.startsWith(yesterdayKey)));
  assert.ok(nextLog.some((e) => e.task_id === 'ap_stretch' && e.date.startsWith(todayKey)));

  const afterSnap = makeEmptySnapshot({ wellnessLog: nextLog });
  const afterHistory = getCompletedHistory(afterSnap, nowMs);
  const afterMeter = computeTodayFairMeter(afterSnap, afterHistory, DEFAULT_PREFS.fairMeterWeights, nowMs);
  assert.equal(afterMeter.points, beforeMeter.points - 1);

  const payload = buildUpdateAutopilotPayload('ap_water', {
    status_value: '2',
    revoke_wellness_log: true,
    revoke_date: todayKey,
  });
  assert.deepEqual(payload, {
    id: 'ap_water',
    status_value: '2',
    revoke_wellness_log: true,
    revoke_date: todayKey,
  });
});

test('evaluateCoreGate re-locks immediately when decrement drops below window requirement', () => {
  // 2026-05-10 12:00 UTC -> 14:00 Europe/Rome (midday window requires 2/3)
  const middayMs = Date.parse('2026-05-10T12:00:00.000Z');
  const metFloor = makeAutopilot({ status_value: '2', target_value: '3' });
  const unlocked = evaluateCoreGate([metFloor], middayMs);
  assert.equal(unlocked.unlocked, true);

  const decrementedFloor = makeAutopilot({
    status_value: String(clampAutopilotStep(metFloor.status_value, -1, metFloor.target_value)),
    target_value: '3',
  });
  const relocked = evaluateCoreGate([decrementedFloor], middayMs);
  assert.equal(relocked.unlocked, false);
  assert.equal(relocked.missingItems.length, 1);
  assert.equal(relocked.missingItems[0].current, 1);
  assert.equal(relocked.missingItems[0].required, 2);
});

test('Brain Park edit, soft-delete (DISCARD), undo restore, and search filtering work for id and legacy rows', () => {
  const newId = generateBrainParkId(1700000000000);
  assert.ok(newId.startsWith('bp_1700000000000_'));

  const idItem: BrainParkItem = {
    id: 'bp_1',
    timestamp: '2026-05-10T09:00:00.000Z',
    raw_text: 'Initial idea https://example.com',
    lang_detected: 'EN',
    status: 'PARKED',
  };
  const legacyItem: BrainParkItem = {
    timestamp: '2026-05-10T08:00:00.000Z',
    raw_text: 'Legacy thought without id',
    lang_detected: 'EN',
    status: 'PARKED',
  };

  // Match by id takes priority even if text changed
  assert.equal(matchesBrainParkItem(idItem, { id: 'bp_1', timestamp: 'other', raw_text: 'other' }), true);
  assert.equal(matchesBrainParkItem(idItem, { id: 'bp_2', timestamp: idItem.timestamp, raw_text: idItem.raw_text }), false);
  // Fallback match by timestamp + raw_text for legacy items without id
  assert.equal(matchesBrainParkItem(legacyItem, { timestamp: legacyItem.timestamp, raw_text: legacyItem.raw_text }), true);

  let list: BrainParkItem[] = [idItem, legacyItem];

  // Edit with trim
  list = updateBrainParkItemInList(list, idItem, { raw_text: '  Updated idea https://example.com  ' });
  assert.equal(list[0].raw_text, 'Updated idea https://example.com');
  assert.equal(list[0].id, 'bp_1');

  const editPayload = buildUpdateBrainParkPayload(idItem, { raw_text: '  Updated idea  ' });
  assert.deepEqual(editPayload, {
    id: 'bp_1',
    timestamp: '2026-05-10T09:00:00.000Z',
    prev_raw_text: 'Initial idea https://example.com',
    raw_text: 'Updated idea',
  });

  // Soft-delete legacy item -> hidden from active list & search
  list = updateBrainParkItemInList(list, legacyItem, { status: 'DISCARD' });
  const activeAfterDelete = getActiveBrainParkItems(list);
  assert.equal(activeAfterDelete.length, 1);
  assert.equal(activeAfterDelete[0].id, 'bp_1');

  const snap = makeEmptySnapshot({ brainPark: list });
  const history = getCompletedHistory(snap, Date.parse('2026-05-10T10:00:00.000Z'));
  const searchAfterDelete = searchSnapshot({
    snapshot: snap,
    completedHistory: history,
    activeWaiting: {
      all: [],
      dueNow: [],
      within72h: [],
      replied: [],
      followUps: { all: [], replied: [], dueNow: [], within72h: [] },
      waitingByDate: { all: [], readyNow: [], upcoming: [] },
    },
    activeBrainPark: activeAfterDelete,
    rawEnergyPct: 55,
    pinnedTaskId: null,
    query: 'Legacy thought',
    category: 'all',
    lang: 'EN',
  });
  assert.equal(searchAfterDelete.items.length, 0);

  // Undo restore -> status PARKED
  const discardedLegacy = list.find((i) => !i.id)!;
  list = updateBrainParkItemInList(list, discardedLegacy, { status: 'PARKED' });
  const activeAfterRestore = getActiveBrainParkItems(list);
  assert.equal(activeAfterRestore.length, 2);

  const restorePayload = buildUpdateBrainParkPayload(discardedLegacy, { status: 'PARKED' });
  assert.deepEqual(restorePayload, {
    timestamp: '2026-05-10T08:00:00.000Z',
    prev_raw_text: 'Legacy thought without id',
    status: 'PARKED',
  });
});

test('theme sanitization, resolution, and quick toggle behave consistently', () => {
  assert.equal(sanitizeThemeMode('dark'), 'dark');
  assert.equal(sanitizeThemeMode(' LIGHT '), 'light');
  assert.equal(sanitizeThemeMode('system'), 'system');
  assert.equal(sanitizeThemeMode('invalid'), 'system');
  assert.equal(sanitizeThemeMode(undefined), 'system');

  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');

  assert.equal(getNextQuickToggleTheme('system', true), 'light');
  assert.equal(getNextQuickToggleTheme('system', false), 'dark');
  assert.equal(getNextQuickToggleTheme('dark', false), 'light');
  assert.equal(getNextQuickToggleTheme('light', true), 'dark');
});
