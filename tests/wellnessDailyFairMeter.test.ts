import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  FairMeterWeights,
  QueuedMutation,
  TaskItem,
  WellnessLogItem,
} from '../src/types/gtd';
import {
  FAIR_METER_DAY_ACTION,
  FAIR_METER_DAY_QUAL_TAG,
  FAIR_METER_DAY_TASK_ID,
  addDaysToDateKey,
  buildDailyFairMeterSeries,
  buildUpsertDailyFairMeterPayload,
  computeTodayFairMeter,
  dedupeWellnessLog,
  enqueueMutation,
  filterWellnessLogByWindow,
  getCompletedHistory,
  getRomeDateKey,
  isFairMeterDayEntry,
  isSyntheticSeedEntry,
  isWellnessAutopilotEntry,
  isWellnessCompletionEntry,
  isWellnessEnergyEntry,
  isWellnessFulfillmentEntry,
  isWellnessSimplificationEntry,
  normalizeSnapshot,
  upsertDailyFairMeterInLog,
} from '../src/lib/sheetsApi';
import { createDemoSnapshot } from '../src/data/demoData';

const DEFAULT_WEIGHTS: FairMeterWeights = {
  energyRefunded: 3,
  strategicLeverage: 3,
  peaceProtected: 3,
  fulfillmentLived: 3,
};

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'tk_sample',
    status: 'DONE',
    decay: 3,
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
    updated_at: '2026-12-29T12:00:00.000Z',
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

test('Europe/Rome midnight rollover flips solar day in both CET and CEST with zero rolling-24h bleed', () => {
  // CET (UTC+1): 22:55 UTC = 23:55 CET (Dec 29); 23:05 UTC = 00:05 CET (Dec 30)
  const cetBeforeMidnightIso = '2026-12-29T22:55:00.000Z';
  const cetAfterMidnightIso = '2026-12-29T23:05:00.000Z';
  assert.equal(getRomeDateKey(cetBeforeMidnightIso), '2026-12-29');
  assert.equal(getRomeDateKey(cetAfterMidnightIso), '2026-12-30');

  // CEST (UTC+2): 21:55 UTC = 23:55 CEST (Jul 15); 22:05 UTC = 00:05 CEST (Jul 16)
  const cestBeforeMidnightIso = '2026-07-15T21:55:00.000Z';
  const cestAfterMidnightIso = '2026-07-15T22:05:00.000Z';
  assert.equal(getRomeDateKey(cestBeforeMidnightIso), '2026-07-15');
  assert.equal(getRomeDateKey(cestAfterMidnightIso), '2026-07-16');

  const cetNowMs = Date.parse(cetAfterMidnightIso);
  const cetTasks = [makeTask({ id: 't_late_cet', updated_at: cetBeforeMidnightIso })];
  const cetLogs = [
    makeLog({ date: cetBeforeMidnightIso, task_id: 'MANUAL', action_type: 'REST', impact_points: 2 }),
    makeLog({ date: '2026-12-29', task_id: 'MANUAL', action_type: 'FULFILLMENT', impact_points: 2 }),
  ];

  const cetHistory = getCompletedHistory({ tasks: cetTasks, wellnessLog: cetLogs }, cetNowMs);
  assert.equal(cetHistory.windowToday.length, 0);
  assert.equal(cetHistory.earlier7d.length, 1);
  assert.equal(cetHistory.earlier7d[0].dateKey, '2026-12-29');
  assert.equal(filterWellnessLogByWindow(cetLogs, 'today', cetNowMs).length, 0);
  assert.equal(filterWellnessLogByWindow(cetLogs, '7d', cetNowMs).length, 2);

  // Even 10 minutes after CEST midnight, a 23:55 CEST win must NOT bleed into Today
  const cestNowMs = Date.parse(cestAfterMidnightIso);
  const cestTasks = [makeTask({ id: 't_late_cest', updated_at: cestBeforeMidnightIso })];
  const cestLogs = [
    makeLog({ date: cestBeforeMidnightIso, task_id: 'MANUAL', action_type: 'REST', impact_points: 2 }),
  ];
  const cestHistory = getCompletedHistory({ tasks: cestTasks, wellnessLog: cestLogs }, cestNowMs);
  assert.equal(cestHistory.windowToday.length, 0);
  assert.equal(cestHistory.earlier7d.length, 1);
  assert.equal(cestHistory.earlier7d[0].dateKey, '2026-07-15');
  assert.equal(filterWellnessLogByWindow(cestLogs, 'today', cestNowMs).length, 0);
});

test('FAIR_METER_DAY rows are strictly excluded from History, activity logs, tile counts, and live Fair Meter scoring', () => {
  const nowMs = Date.parse('2026-12-30T10:00:00.000Z');
  const snapshotRow: WellnessLogItem = {
    date: '2026-12-30',
    week_label: '2026-W53',
    task_id: FAIR_METER_DAY_TASK_ID,
    action_type: FAIR_METER_DAY_ACTION,
    qual_tag: FAIR_METER_DAY_QUAL_TAG,
    impact_points: 95,
    notes: '',
  };
  const energyTaggedSnapshot: WellnessLogItem = {
    ...snapshotRow,
    qual_tag: 'Energy Refunded',
  };
  const realRest = makeLog({
    date: '2026-12-30',
    task_id: 'MANUAL',
    action_type: 'REST',
    qual_tag: 'Peace Protected',
    impact_points: 2,
  });

  assert.equal(isFairMeterDayEntry(snapshotRow), true);
  assert.equal(isWellnessCompletionEntry(snapshotRow), false);
  assert.equal(isWellnessSimplificationEntry(snapshotRow), false);
  assert.equal(isWellnessAutopilotEntry(snapshotRow), false);
  assert.equal(isWellnessFulfillmentEntry(snapshotRow), false);
  assert.equal(isWellnessEnergyEntry(energyTaggedSnapshot), false);

  const deduped = dedupeWellnessLog([snapshotRow, realRest]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].action_type, 'REST');

  const todayLogs = filterWellnessLogByWindow([snapshotRow, realRest], 'today', nowMs);
  assert.equal(todayLogs.length, 1);
  assert.equal(todayLogs[0].action_type, 'REST');

  const history = getCompletedHistory({ tasks: [], wellnessLog: [snapshotRow, realRest] }, nowMs);
  assert.equal(history.all.length, 0);
  assert.equal(history.windowToday.length, 0);

  // Live score uses only realRest (2 / 10 = 20%), NOT the 95 snapshot row
  const live = computeTodayFairMeter(
    { wellnessLog: [snapshotRow, realRest], configRadar: [] },
    history,
    DEFAULT_WEIGHTS,
    nowMs,
  );
  assert.equal(live.weightedPoints, 2);
  assert.equal(live.score, 20);
  assert.equal(live.eventCount, 1);

  // normalizeSnapshot keeps explicit 0 and defaults empty impact_points to 0 for FAIR_METER_DAY
  const normalized = normalizeSnapshot({
    tabs: {
      Wellness_Log: [
        { date: '2026-12-30', task_id: 'DAILY_METER', action_type: 'FAIR_METER_DAY', qual_tag: 'Daily Meter', impact_points: '' },
        { date: '2026-12-29', task_id: 'DAILY_METER', action_type: 'FAIR_METER_DAY', qual_tag: 'Daily Meter', impact_points: 0 },
      ],
    },
  });
  assert.equal(normalized.wellnessLog[0].impact_points, 0);
  assert.equal(normalized.wellnessLog[1].impact_points, 0);
});

test('Daily Fair Meter series skips sys_* seed rows, reconstructs past days cleanly without open-leak bleed, honors snapshots, and marks empty gaps as rest', () => {
  const nowMs = Date.parse('2026-12-30T11:00:00.000Z'); // 2026-12-30 in Europe/Rome

  const tasks: TaskItem[] = [
    // Open high-leak task today must NOT retroactively penalize past days
    makeTask({
      id: 'open_leak_today',
      status: 'ACTIVE',
      decay: 5,
      rawDecay: 'HD',
      energy: 'E-Low',
      burn_rate_eur_wk: 80,
      updated_at: '2026-12-30T09:00:00.000Z',
    }),
    // Synthetic sys_* DONE task should be skipped as chart start date
    makeTask({
      id: 'sys_legacy_done',
      status: 'DONE',
      updated_at: '2026-12-05T09:00:00.000Z',
    }),
    // Real completion on Dec 26
    makeTask({
      id: 't_dec26',
      status: 'DONE',
      qual_tag: 'Energy Refunded',
      updated_at: '2026-12-26T15:00:00.000Z',
    }),
    // Real completion on Dec 30 (Today)
    makeTask({
      id: 't_dec30',
      status: 'DONE',
      qual_tag: 'Strategic Leverage',
      updated_at: '2026-12-30T08:00:00.000Z',
    }),
  ];

  const wellnessLog: WellnessLogItem[] = [
    // Synthetic seed entries (must be ignored)
    makeLog({ date: '2026-12-03', week_label: 'W1', task_id: 'sys_init', action_type: 'SIMPLIFY', impact_points: 14 }),
    makeLog({ date: '2026-12-10', week_label: 'W2', task_id: 'sys_2', action_type: 'SIMPLIFY', impact_points: 22 }),
    makeLog({ date: '2026-12-17', week_label: 'W3', task_id: 'sys_3', action_type: 'COMPLETE', impact_points: 28 }),
    makeLog({ date: '2026-12-24', week_label: 'W4', task_id: 'sys_4', action_type: 'SIMPLIFY', impact_points: 36 }),
    // Real Dec 26 log (3 pts completion + 2 pts rest = 5 pts -> 50%)
    makeLog({ date: '2026-12-26', task_id: 't_dec26', action_type: 'COMPLETION', qual_tag: 'Energy Refunded', impact_points: 3 }),
    makeLog({ date: '2026-12-26', task_id: 'MANUAL', action_type: 'REST', qual_tag: 'Peace Protected', impact_points: 2 }),
    // Dec 27 intentionally empty -> neutral rest day (score: null)
    // Dec 28 has locked snapshot = 75 (overrides reconstructed 2 pts = 20%)
    makeLog({ date: '2026-12-28', task_id: 'MANUAL', action_type: 'REST', qual_tag: 'Peace Protected', impact_points: 2 }),
    makeLog({
      date: '2026-12-28',
      task_id: FAIR_METER_DAY_TASK_ID,
      action_type: FAIR_METER_DAY_ACTION,
      qual_tag: FAIR_METER_DAY_QUAL_TAG,
      impact_points: 75,
    }),
    // Dec 29 reconstructed: 1 autopilot (1) + 1 simplify (3) = 4 pts -> 40%
    makeLog({ date: '2026-12-29', task_id: 'ap_mob', action_type: 'AUTOPILOT', qual_tag: 'Peace Protected', impact_points: 1 }),
    makeLog({ date: '2026-12-29', task_id: 'PRJ-X', action_type: 'SIMPLIFY', qual_tag: 'Peace Protected', impact_points: 3 }),
    // Stale FAIR_METER_DAY row for Today (must NOT override live Today score)
    makeLog({
      date: '2026-12-30',
      task_id: FAIR_METER_DAY_TASK_ID,
      action_type: FAIR_METER_DAY_ACTION,
      qual_tag: FAIR_METER_DAY_QUAL_TAG,
      impact_points: 12,
    }),
    // Real Today log: t_dec30 (3 pts) + rest (2 pts) = 5 pts -> 50%
    makeLog({ date: '2026-12-30', task_id: 'MANUAL', action_type: 'REST', qual_tag: 'Peace Protected', impact_points: 2 }),
  ];

  assert.equal(isSyntheticSeedEntry(wellnessLog[0]), true);
  assert.equal(isSyntheticSeedEntry(wellnessLog[4]), false);

  const customWeights: FairMeterWeights = {
    energyRefunded: 3,
    strategicLeverage: 3,
    peaceProtected: 3,
    fulfillmentLived: 3,
  };
  const history = getCompletedHistory({ tasks, wellnessLog }, nowMs);
  const live = computeTodayFairMeter({ wellnessLog, configRadar: [] }, history, customWeights, nowMs);
  const series = buildDailyFairMeterSeries({ tasks, wellnessLog, configRadar: [] }, history, customWeights, nowMs, live);

  assert.deepEqual(
    series.map((p) => p.dateKey),
    ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'],
  );

  // Dec 26 reconstructed (3 + 2 = 5 -> 50%)
  assert.equal(series[0].source, 'reconstructed');
  assert.equal(series[0].score, 50);

  // Dec 27 neutral rest day (no punitive 0 crash)
  assert.equal(series[1].source, 'rest');
  assert.equal(series[1].score, null);

  // Dec 28 locked snapshot overrides raw log
  assert.equal(series[2].source, 'snapshot');
  assert.equal(series[2].score, 75);

  // Dec 29 reconstructed (1 + 3 = 4 -> 40%)
  assert.equal(series[3].source, 'reconstructed');
  assert.equal(series[3].score, 40);

  // Dec 30 always equals live Today score (50%), ignoring stale 12% snapshot
  assert.equal(series[4].source, 'live');
  assert.equal(series[4].isToday, true);
  assert.equal(series[4].score, live.score);
  assert.equal(series[4].score, 50);

  // Adjusting weights scales reconstructed scores and Today's live score consistently
  const boostedWeights: FairMeterWeights = {
    energyRefunded: 3,
    strategicLeverage: 5,
    peaceProtected: 3,
    fulfillmentLived: 3,
  };
  const boostedLive = computeTodayFairMeter({ wellnessLog, configRadar: [] }, history, boostedWeights, nowMs);
  const boostedSeries = buildDailyFairMeterSeries(
    { tasks, wellnessLog, configRadar: [] },
    history,
    boostedWeights,
    nowMs,
    boostedLive,
  );
  // 3 * (5/3) + 2 = 7 -> 70%
  assert.equal(boostedLive.score, 70);
  assert.equal(boostedSeries[4].score, 70);
  // Past locked snapshot remains untouched at 75
  assert.equal(boostedSeries[2].score, 75);
});

test('Daily upsert deduplicates FAIR_METER_DAY rows in place and coalesces offline queued mutations', () => {
  const initial: WellnessLogItem[] = [
    makeLog({ date: '2026-12-29', task_id: FAIR_METER_DAY_TASK_ID, action_type: FAIR_METER_DAY_ACTION, qual_tag: FAIR_METER_DAY_QUAL_TAG, impact_points: 60 }),
    makeLog({ date: '2026-12-30', task_id: 'MANUAL', action_type: 'REST', qual_tag: 'Peace Protected', impact_points: 2 }),
    makeLog({ date: '2026-12-30', task_id: FAIR_METER_DAY_TASK_ID, action_type: FAIR_METER_DAY_ACTION, qual_tag: FAIR_METER_DAY_QUAL_TAG, impact_points: 20 }),
    makeLog({ date: '2026-12-30', task_id: FAIR_METER_DAY_TASK_ID, action_type: FAIR_METER_DAY_ACTION, qual_tag: FAIR_METER_DAY_QUAL_TAG, impact_points: 35 }),
  ];

  const updated = upsertDailyFairMeterInLog(initial, '2026-12-30', 142, '2026-W53');
  const dec30Snapshots = updated.filter(
    (e) => isFairMeterDayEntry(e) && e.date === '2026-12-30',
  );
  assert.equal(dec30Snapshots.length, 1);
  assert.equal(dec30Snapshots[0].impact_points, 100); // clamped to 0..100
  assert.equal(dec30Snapshots[0].task_id, FAIR_METER_DAY_TASK_ID);
  assert.equal(dec30Snapshots[0].qual_tag, FAIR_METER_DAY_QUAL_TAG);

  // Other day snapshot and activity logs are preserved
  assert.equal(updated.filter((e) => isFairMeterDayEntry(e) && e.date === '2026-12-29').length, 1);
  assert.equal(updated.filter((e) => e.action_type === 'REST').length, 1);

  // Appending a brand-new date adds exactly one row
  const appended = upsertDailyFairMeterInLog(updated, '2026-12-31', -12, '2026-W53');
  const dec31Snapshots = appended.filter(
    (e) => isFairMeterDayEntry(e) && e.date === '2026-12-31',
  );
  assert.equal(dec31Snapshots.length, 1);
  assert.equal(dec31Snapshots[0].impact_points, 0);

  // Offline mutation queue coalesces repeated UPSERT_DAILY_FAIR_METER entries for the same date
  const m1: QueuedMutation = {
    id: 'q1',
    action: 'LOG_WELLNESS',
    payload: { date: '2026-12-30', action_type: 'REST' },
    createdAt: '2026-12-30T10:00:00.000Z',
  };
  const m2: QueuedMutation = {
    id: 'q2',
    action: 'UPSERT_DAILY_FAIR_METER',
    payload: buildUpsertDailyFairMeterPayload('2026-12-30', 30, '2026-W53'),
    createdAt: '2026-12-30T10:01:00.000Z',
  };
  const m3: QueuedMutation = {
    id: 'q3',
    action: 'UPSERT_DAILY_FAIR_METER',
    payload: buildUpsertDailyFairMeterPayload('2026-12-30', 55, '2026-W53'),
    createdAt: '2026-12-30T10:02:00.000Z',
  };
  const m4: QueuedMutation = {
    id: 'q4',
    action: 'UPSERT_DAILY_FAIR_METER',
    payload: buildUpsertDailyFairMeterPayload('2026-12-31', 20, '2026-W53'),
    createdAt: '2026-12-31T00:05:00.000Z',
  };

  let queue: QueuedMutation[] = [];
  queue = enqueueMutation(queue, m1);
  queue = enqueueMutation(queue, m2);
  queue = enqueueMutation(queue, m3);
  queue = enqueueMutation(queue, m4);

  assert.equal(queue.length, 3);
  assert.equal(queue[1].id, 'q3');
  assert.equal(queue[1].payload.impact_points, 55);
  assert.equal(queue[2].id, 'q4');
});

test('Demo snapshot produces a valid Daily Fair Meter series skipping sys_* seed rows and matching live Today score', () => {
  const demo = createDemoSnapshot();
  const nowMs = Date.parse(demo.timestamp);
  const todayKey = getRomeDateKey(nowMs);
  const sys1Date = addDaysToDateKey(todayKey, -21);

  const history = getCompletedHistory(demo, nowMs);
  const live = computeTodayFairMeter(demo, history, DEFAULT_WEIGHTS, nowMs);
  const series = buildDailyFairMeterSeries(demo, history, DEFAULT_WEIGHTS, nowMs, live);

  assert.ok(series.length > 0);
  assert.ok(series[0].dateKey > sys1Date, `Expected series start ${series[0].dateKey} to be after sys_1 (${sys1Date})`);
  const todayPt = series[series.length - 1];
  assert.equal(todayPt.dateKey, todayKey);
  assert.equal(todayPt.isToday, true);
  assert.equal(todayPt.source, 'live');
  assert.equal(todayPt.score, live.score);
  assert.ok(series.some((pt) => pt.source === 'snapshot'));
  assert.ok(series.some((pt) => pt.source === 'reconstructed'));
  assert.ok(series.some((pt) => pt.source === 'rest' && pt.score === null));
});
