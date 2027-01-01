import test from 'node:test';
import assert from 'node:assert/strict';
import type { AutopilotItem, ProjectItem, WellnessLogItem } from '../src/types/gtd';
import {
  computeCoreFloorResets,
  evaluateCoreGate,
  getConqueredProjectsForToday,
  getCoreGateWindow,
  getRomeDateKey,
  getRomeHour,
  getRomeIsoWeekLabel,
  isDailyCoreFloor,
  isProjectLinkedTask,
  isWeeklyCoreFloor,
  parseDailyExplicitHour,
  partitionAutopilotItems,
} from '../src/lib/sheetsApi';

function makeFloor(overrides: Partial<AutopilotItem> = {}): AutopilotItem {
  return {
    id: 'floor_base',
    category: 'Health Floor',
    frequency: 'Daily',
    title: 'Sample floor',
    title_en: 'Sample floor',
    details: '',
    status_value: '0',
    target_value: '1',
    autopilot_status: 'ACTIVE',
    layer: 'FLOOR',
    ...overrides,
  };
}

function makeProject(overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    code: 'PRJ-Test',
    status: 'SIMPLIFIED',
    domain: 'Finance',
    title: 'Test Project',
    title_en: 'Test Project',
    desired_outcome: 'Outcome',
    active_task_id: 'NONE',
    scratchpad_notes: '',
    ...overrides,
  };
}

test('Core Gate enforces Morning, Midday, Evening, and Daily HH:MM windows in Europe/Rome (CET & CEST)', () => {
  const items: AutopilotItem[] = [
    makeFloor({ id: 'mob', frequency: 'Daily', target_value: '3', status_value: '0' }),
    makeFloor({ id: 'supp', frequency: 'Daily', target_value: '2', status_value: '0' }),
    makeFloor({ id: 'one', frequency: 'Daily', target_value: '1', status_value: '0' }),
    makeFloor({ id: 'care21', frequency: 'Daily 21:00', target_value: '1', status_value: '0' }),
    // Non-daily / cumulative / conquered items must never gate Projects
    makeFloor({ id: 'audio12', frequency: '1-Month Capture', target_value: '12', status_value: '0' }),
    makeFloor({ id: 'weekly', frequency: 'Weekly', target_value: '2', status_value: '0' }),
    makeFloor({
      id: 'conq',
      frequency: 'Daily',
      target_value: '1',
      status_value: '0',
      autopilot_status: 'AUTOMATED',
      layer: 'CONQUERED',
    }),
  ];

  assert.equal(parseDailyExplicitHour('Daily 21:00'), 21);
  assert.equal(parseDailyExplicitHour('Daily 8:30'), 8);
  assert.equal(parseDailyExplicitHour('Daily'), null);
  assert.equal(getCoreGateWindow(0), 'morning');
  assert.equal(getCoreGateWindow(11), 'morning');
  assert.equal(getCoreGateWindow(12), 'midday');
  assert.equal(getCoreGateWindow(18), 'midday');
  assert.equal(getCoreGateWindow(19), 'evening');
  assert.equal(getCoreGateWindow(23), 'evening');
  assert.equal(isProjectLinkedTask({ project_code: 'NONE' }), false);
  assert.equal(isProjectLinkedTask({ project_code: 'PRJ-Alpha' }), true);

  // CET (UTC+1): 2027-01-05 08:00 UTC = 09:00 CET (Morning)
  const morningCet = Date.parse('2027-01-05T08:00:00.000Z');
  assert.equal(getRomeHour(morningCet), 9);
  const gMorningLocked = evaluateCoreGate(items, morningCet);
  assert.equal(gMorningLocked.window, 'morning');
  assert.equal(gMorningLocked.unlocked, false);
  assert.deepEqual(
    gMorningLocked.missingItems.map((m) => m.item.id),
    ['mob', 'supp', 'one'],
  );

  // Satisfy Morning minimums: mob 1/3, supp 1/2, one 1/1 (care21 NOT required yet)
  const morningDone = items.map((it) =>
    it.id === 'mob' || it.id === 'supp' || it.id === 'one'
      ? { ...it, status_value: '1' }
      : it,
  );
  const gMorningOpen = evaluateCoreGate(morningDone, morningCet);
  assert.equal(gMorningOpen.unlocked, true);
  assert.equal(gMorningOpen.missingItems.length, 0);

  // Midday CET (12:30 CET = 11:30 UTC): mob now requires 2, supp stays 1, care21 still excluded
  const middayCet = Date.parse('2027-01-05T11:30:00.000Z');
  assert.equal(getRomeHour(middayCet), 12);
  const gMiddayLocked = evaluateCoreGate(morningDone, middayCet);
  assert.equal(gMiddayLocked.window, 'midday');
  assert.equal(gMiddayLocked.unlocked, false);
  assert.deepEqual(
    gMiddayLocked.missingItems.map((m) => [m.item.id, m.required]),
    [['mob', 2]],
  );

  // Evening before 21:00 (20:59 CET = 19:59 UTC): mob=3, supp=2, one=1; care21 NOT required yet
  const evening2059Cet = Date.parse('2027-01-05T19:59:00.000Z');
  assert.equal(getRomeHour(evening2059Cet), 20);
  const eveningBasicsDone = items.map((it) => {
    if (it.id === 'mob') return { ...it, status_value: '3' };
    if (it.id === 'supp') return { ...it, status_value: '2' };
    if (it.id === 'one') return { ...it, status_value: '1' };
    return it;
  });
  const gEvening2059 = evaluateCoreGate(eveningBasicsDone, evening2059Cet);
  assert.equal(gEvening2059.window, 'evening');
  assert.equal(gEvening2059.unlocked, true);

  // Evening at 21:00 CET (20:00 UTC): care21 now required
  const evening2100Cet = Date.parse('2027-01-05T20:00:00.000Z');
  assert.equal(getRomeHour(evening2100Cet), 21);
  const gEvening2100Locked = evaluateCoreGate(eveningBasicsDone, evening2100Cet);
  assert.equal(gEvening2100Locked.unlocked, false);
  assert.deepEqual(
    gEvening2100Locked.missingItems.map((m) => m.item.id),
    ['care21'],
  );

  // Completing care21 unlocks at 21:00 CET
  const eveningAllDone = eveningBasicsDone.map((it) =>
    it.id === 'care21' ? { ...it, status_value: '1' } : it,
  );
  assert.equal(evaluateCoreGate(eveningAllDone, evening2100Cet).unlocked, true);

  // CEST (UTC+2): 19:00 UTC = 21:00 CEST
  const evening2100Cest = Date.parse('2027-07-15T19:00:00.000Z');
  assert.equal(getRomeHour(evening2100Cest), 21);
  assert.equal(evaluateCoreGate(eveningBasicsDone, evening2100Cest).unlocked, false);

  // Emergency override unlocks for Today (2027-01-05) and expires automatically at 00:00 Europe/Rome
  const overrideDay = getRomeDateKey(evening2100Cet);
  assert.equal(overrideDay, '2027-01-05');
  const gOverridden = evaluateCoreGate(items, evening2100Cet, overrideDay);
  assert.equal(gOverridden.overriddenToday, true);
  assert.equal(gOverridden.unlocked, true);
  assert.ok(gOverridden.missingItems.length > 0);

  // 23:05 UTC = 00:05 CET on 2027-01-06 -> override automatically expired
  const afterMidnightCet = Date.parse('2027-01-05T23:05:00.000Z');
  assert.equal(getRomeDateKey(afterMidnightCet), '2027-01-06');
  const gExpired = evaluateCoreGate(items, afterMidnightCet, overrideDay);
  assert.equal(gExpired.overriddenToday, false);
  assert.equal(gExpired.unlocked, false);
});

test('Automatic Europe/Rome midnight & Monday resets clear Daily/Weekly floors while sparing cumulative 12-item trackers', () => {
  const items: AutopilotItem[] = [
    makeFloor({ id: 'daily_mob', frequency: 'Daily', target_value: '3', status_value: '2' }),
    makeFloor({ id: 'daily_care', frequency: 'Daily 21:00', target_value: '1', status_value: '1' }),
    makeFloor({ id: 'daily_zero', frequency: 'Daily', target_value: '1', status_value: '0' }),
    makeFloor({ id: 'audio_12', frequency: '1-Month Capture', target_value: '12', status_value: '5' }),
    makeFloor({ id: 'daily_big_series', frequency: 'Daily', target_value: '12', status_value: '6' }),
    makeFloor({ id: 'weekly_clean', frequency: 'Weekly', target_value: '2', status_value: '1' }),
  ];

  assert.equal(isDailyCoreFloor(items[0]), true);
  assert.equal(isDailyCoreFloor(items[3]), false);
  assert.equal(isDailyCoreFloor(items[4]), false);
  assert.equal(isWeeklyCoreFloor(items[5]), true);

  // 1. First launch (no stored lastResetDate/Week) records baseline without wiping mid-day progress
  const sunMs = Date.parse('2027-01-03T18:00:00.000Z'); // Sunday in Europe/Rome
  const firstRun = computeCoreFloorResets(items, sunMs);
  assert.equal(firstRun.dailyDue, false);
  assert.equal(firstRun.weeklyDue, false);
  assert.equal(firstRun.shouldRecordDaily, true);
  assert.equal(firstRun.shouldRecordWeekly, true);
  assert.equal(firstRun.itemsToReset.length, 0);

  // 2. Same solar day -> no resets
  const sameDay = computeCoreFloorResets(
    items,
    sunMs + 3_600_000,
    getRomeDateKey(sunMs),
    getRomeIsoWeekLabel(sunMs),
  );
  assert.equal(sameDay.itemsToReset.length, 0);
  assert.equal(sameDay.shouldRecordDaily, false);
  assert.equal(sameDay.shouldRecordWeekly, false);

  // 3. Rollover to Monday 00:05 CET (Sunday 23:05 UTC): resets Daily >0 AND Weekly >0, spares 12-item trackers
  const monMidnightMs = Date.parse('2027-01-03T23:05:00.000Z'); // 2027-01-04 (Monday) in CET
  assert.equal(getRomeDateKey(monMidnightMs), '2027-01-04');
  assert.notEqual(getRomeIsoWeekLabel(monMidnightMs), getRomeIsoWeekLabel(sunMs));

  const monReset = computeCoreFloorResets(
    items,
    monMidnightMs,
    getRomeDateKey(sunMs),
    getRomeIsoWeekLabel(sunMs),
  );
  assert.equal(monReset.dailyDue, true);
  assert.equal(monReset.weeklyDue, true);
  assert.deepEqual(
    monReset.itemsToReset.map((i) => i.id),
    ['daily_mob', 'daily_care', 'weekly_clean'],
  );
  assert.equal(monReset.nextAutopilot.find((i) => i.id === 'daily_mob')?.status_value, '0');
  assert.equal(monReset.nextAutopilot.find((i) => i.id === 'daily_care')?.status_value, '0');
  assert.equal(monReset.nextAutopilot.find((i) => i.id === 'weekly_clean')?.status_value, '0');
  assert.equal(monReset.nextAutopilot.find((i) => i.id === 'audio_12')?.status_value, '5');
  assert.equal(monReset.nextAutopilot.find((i) => i.id === 'daily_big_series')?.status_value, '6');

  // 4. Tuesday rollover resets Daily only, spares Weekly
  const tueMs = Date.parse('2027-01-04T23:05:00.000Z'); // 2027-01-05 (Tuesday) CET
  const tueReset = computeCoreFloorResets(
    items,
    tueMs,
    '2027-01-04',
    getRomeIsoWeekLabel(monMidnightMs),
  );
  assert.equal(tueReset.dailyDue, true);
  assert.equal(tueReset.weeklyDue, false);
  assert.deepEqual(
    tueReset.itemsToReset.map((i) => i.id),
    ['daily_mob', 'daily_care'],
  );
  assert.equal(tueReset.nextAutopilot.find((i) => i.id === 'weekly_clean')?.status_value, '1');
});

test('Conquered projects show only on their simplification/graduation Europe/Rome solar day, ignoring sys_* seed rows', () => {
  const projects: ProjectItem[] = [
    makeProject({ code: 'PRJ-TodaySimp', status: 'SIMPLIFIED', title_en: 'Today Simplified' }),
    makeProject({ code: 'PRJ-TodayGrad', status: 'GRADUATED', title_en: 'Today Graduated' }),
    makeProject({ code: 'PRJ-Old', status: 'GRADUATED', title_en: 'Old Graduated' }),
    makeProject({ code: 'PRJ-Seed', status: 'SIMPLIFIED', title_en: 'Seeded Project' }),
  ];

  const logs: WellnessLogItem[] = [
    {
      date: '2027-01-05T10:00:00.000Z',
      week_label: '2027-W01',
      task_id: 'PRJ-TodaySimp',
      action_type: 'SIMPLIFY',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Today Simplified → 1 Task',
    },
    {
      date: '2027-01-05',
      week_label: '2027-W01',
      task_id: 'PRJ-TodayGrad',
      action_type: 'GRADUATED',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Today Graduated',
    },
    {
      date: '2027-01-04',
      week_label: '2027-W01',
      task_id: 'PRJ-Old',
      action_type: 'SIMPLIFY',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Old Graduated → Autopilot',
    },
    {
      date: '2027-01-05',
      week_label: '2027-W01',
      task_id: 'sys_1',
      action_type: 'SIMPLIFY',
      qual_tag: 'Peace Protected',
      impact_points: 3,
      notes: 'Seeded Project → 1 Task',
    },
  ];

  const duringDay = Date.parse('2027-01-05T18:00:00.000Z');
  assert.deepEqual(
    getConqueredProjectsForToday(projects, logs, duringDay).map((p) => p.code),
    ['PRJ-TodaySimp', 'PRJ-TodayGrad'],
  );

  // After 00:00 Europe/Rome midnight (23:05 UTC = 00:05 CET Jan 6), conquered cards vanish automatically
  const afterMidnight = Date.parse('2027-01-05T23:05:00.000Z');
  assert.deepEqual(getConqueredProjectsForToday(projects, logs, afterMidnight), []);

  // Scheduled periodic checks keep working normally regardless of conquered project date
  const periodicItem = makeFloor({
    id: 'periodic_90d',
    autopilot_status: 'SCHEDULED',
    layer: 'CONQUERED',
    next_due_date: '2027-01-07',
    interval_days: 90,
  });
  const partitioned = partitionAutopilotItems([periodicItem], afterMidnight);
  assert.equal(partitioned.dueNow.length, 1);
  assert.equal(partitioned.dueNow[0].id, 'periodic_90d');
});
