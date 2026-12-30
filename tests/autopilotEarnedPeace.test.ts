import test from 'node:test';
import assert from 'node:assert/strict';
import type { AutopilotItem, PriceWatchItem, WellnessLogItem } from '../src/types/gtd';
import {
  addDaysToDateStr,
  buildUpdateAutopilotPayload,
  computeDueAutopilotCompletion,
  filterWellnessLogByWindow,
  formatLocalDateStr,
  getActiveAutopilotItems,
  getActiveWaitingItems,
  getCompletedHistory,
  hasAutopilotLogForDay,
  isAutopilotItemDue,
  isAutopilotItemHidden,
  isPriceWatchArchived,
  normalizeSnapshot,
  partitionAutopilotItems,
  partitionPriceWatchItems,
} from '../src/lib/sheetsApi';
import { searchSnapshot } from '../src/lib/search';
import { createDemoSnapshot } from '../src/data/demoData';

const FIXED_NOW_MS = new Date(2026, 11, 30, 10, 0, 0, 0).getTime();
const TODAY_STR = formatLocalDateStr(new Date(FIXED_NOW_MS));

function makeAutopilot(overrides: Partial<AutopilotItem> = {}): AutopilotItem {
  return {
    id: 'ap_base',
    category: 'Finance',
    frequency: 'Quarterly',
    title: 'Sample autopilot item',
    title_en: 'Sample autopilot item',
    details: 'Sample details',
    status_value: '0',
    target_value: '1',
    ...overrides,
  };
}

function makePriceWatch(overrides: Partial<PriceWatchItem> = {}): PriceWatchItem {
  return {
    id: 'pw_base',
    item: 'Sample item',
    item_en: 'Sample item',
    target_condition: 'Under target',
    notes: '',
    status: 'WATCHING',
    ...overrides,
  };
}

test('Archived and paused Autopilot/Price_Watch items stay hidden across Autopilot, Wellness, and Search', () => {
  const activeFloor = makeAutopilot({
    id: 'ap_floor',
    title: 'Daily Mobility',
    title_en: 'Daily Mobility',
    autopilot_status: 'ACTIVE',
    layer: 'FLOOR',
    status_value: '1',
    target_value: '3',
  });
  const archivedByStatus = makeAutopilot({
    id: 'ap_arch_status',
    title: 'Archived By Status',
    title_en: 'Archived By Status',
    autopilot_status: 'ARCHIVED',
    layer: 'CONQUERED',
    status_value: '3',
    target_value: '3',
  });
  const archivedByLayer = makeAutopilot({
    id: 'ap_arch_layer',
    title: 'Archived By Layer',
    title_en: 'Archived By Layer',
    autopilot_status: 'SCHEDULED',
    layer: 'ARCHIVED',
    next_due_date: TODAY_STR,
  });
  const pausedByStatus = makeAutopilot({
    id: 'ap_paused_status',
    title: 'Paused By Status',
    title_en: 'Paused By Status',
    autopilot_status: 'PAUSED',
    layer: 'FLOOR',
  });
  const legacyPaused = makeAutopilot({
    id: 'ap_legacy_paused',
    title: 'Legacy Paused',
    title_en: 'Legacy Paused',
    status_value: 'PAUSED',
  });

  assert.equal(isAutopilotItemHidden(activeFloor), false);
  assert.equal(isAutopilotItemHidden(archivedByStatus), true);
  assert.equal(isAutopilotItemHidden(archivedByLayer), true);
  assert.equal(isAutopilotItemHidden(pausedByStatus), true);
  assert.equal(isAutopilotItemHidden(legacyPaused), true);

  // Wellness "Running on Autopilot" snapshot uses getActiveAutopilotItems
  const wellnessVisible = getActiveAutopilotItems([
    activeFloor,
    archivedByStatus,
    archivedByLayer,
    pausedByStatus,
    legacyPaused,
  ]);
  assert.deepEqual(
    wellnessVisible.map((a) => a.id),
    ['ap_floor'],
  );

  // AutopilotView partitioning excludes all archived/paused items even if due today
  const partitioned = partitionAutopilotItems(
    [activeFloor, archivedByStatus, archivedByLayer, pausedByStatus, legacyPaused],
    FIXED_NOW_MS,
  );
  assert.equal(partitioned.dueNow.length, 0);
  assert.equal(partitioned.standingConquered.length, 0);
  assert.equal(partitioned.sleeping.length, 0);
  assert.deepEqual(
    partitioned.floors.map((a) => a.id),
    ['ap_floor'],
  );

  // Price_Watch partitioning
  const pwActive = makePriceWatch({
    id: 'pw_active',
    item: 'Noise Cancelling Headphones',
    status: 'ACTIVE_WATCHER',
    watcher_tool: 'Keepa',
    watcher_url: 'https://keepa.com/',
  });
  const pwWatchingWithTool = makePriceWatch({
    id: 'pw_watching_tool',
    item: 'Espresso Grinder',
    status: 'WATCHING',
    watcher_tool: 'CamelCamelCamel',
  });
  const pwWatchingNoTool = makePriceWatch({
    id: 'pw_watching_no_tool',
    item: 'Standing Desk',
    status: 'WATCHING',
  });
  const pwSetupNeeded = makePriceWatch({
    id: 'pw_setup',
    item: 'Monitor Arm',
    status: 'SETUP_NEEDED',
  });
  const pwWaitingSize = makePriceWatch({
    id: 'pw_size',
    item: 'Winter Coat',
    status: 'WAITING_SIZE',
  });
  const pwArchived = makePriceWatch({
    id: 'pw_archived',
    item: 'Retired Gadget',
    status: 'ARCHIVED',
  });

  assert.equal(isPriceWatchArchived(pwArchived), true);
  assert.equal(isPriceWatchArchived(pwActive), false);

  const pwParts = partitionPriceWatchItems([
    pwActive,
    pwWatchingWithTool,
    pwWatchingNoTool,
    pwSetupNeeded,
    pwWaitingSize,
    pwArchived,
  ]);
  assert.deepEqual(
    pwParts.activeWatchers.map((p) => p.id),
    ['pw_active', 'pw_watching_tool'],
  );
  assert.deepEqual(
    pwParts.pendingSetup.map((p) => p.id),
    ['pw_watching_no_tool', 'pw_setup', 'pw_size'],
  );

  // Global search hides archived/paused Autopilot and archived Price_Watch rows
  const snap = {
    ...createDemoSnapshot(),
    autopilot: [activeFloor, archivedByStatus, archivedByLayer, pausedByStatus],
    priceWatch: [pwActive, pwSetupNeeded, pwArchived],
  };
  const searchRes = searchSnapshot({
    snapshot: snap,
    completedHistory: getCompletedHistory(snap, FIXED_NOW_MS),
    activeWaiting: getActiveWaitingItems(snap, FIXED_NOW_MS),
    activeBrainPark: snap.brainPark,
    rawEnergyPct: 55,
    pinnedTaskId: null,
    query: '',
    category: 'autopilot',
    lang: 'EN',
  });
  assert.deepEqual(
    searchRes.items.map((r) => r.key),
    ['autopilot:ap_floor', 'pw:pw_active', 'pw:pw_setup'],
  );
});

test('Due-window auto-activation activates items within 7 days, sleeps >7 days, and normalizeSnapshot parses optional columns', () => {
  const overdue = makeAutopilot({
    id: 'ap_overdue',
    autopilot_status: 'SCHEDULED',
    layer: 'CONQUERED',
    next_due_date: addDaysToDateStr(TODAY_STR, -2),
    interval_days: 90,
  });
  const dueToday = makeAutopilot({
    id: 'ap_today',
    autopilot_status: 'AUTOMATED',
    next_due_date: TODAY_STR,
    interval_days: 30,
  });
  const dueIn7 = makeAutopilot({
    id: 'ap_in_7',
    autopilot_status: 'SCHEDULED',
    next_due_date: addDaysToDateStr(TODAY_STR, 7),
    interval_days: 90,
  });
  const sleepIn8 = makeAutopilot({
    id: 'ap_in_8',
    autopilot_status: 'SCHEDULED',
    next_due_date: addDaysToDateStr(TODAY_STR, 8),
    interval_days: 90,
  });
  const sleepIn45 = makeAutopilot({
    id: 'ap_in_45',
    layer: 'CONQUERED',
    next_due_date: addDaysToDateStr(TODAY_STR, 45),
    interval_days: 90,
  });
  const standing = makeAutopilot({
    id: 'ap_standing',
    autopilot_status: 'AUTOMATED',
    layer: 'CONQUERED',
    proof_badge: 'Auto-Pay Active',
  });
  const watcherLayer = makeAutopilot({
    id: 'ap_watcher_ignored',
    layer: 'WATCHER',
  });

  assert.equal(isAutopilotItemDue(overdue, FIXED_NOW_MS), true);
  assert.equal(isAutopilotItemDue(dueToday, FIXED_NOW_MS), true);
  assert.equal(isAutopilotItemDue(dueIn7, FIXED_NOW_MS), true);
  assert.equal(isAutopilotItemDue(sleepIn8, FIXED_NOW_MS), false);
  assert.equal(isAutopilotItemDue(sleepIn45, FIXED_NOW_MS), false);
  assert.equal(isAutopilotItemDue(standing, FIXED_NOW_MS), false);

  const parts = partitionAutopilotItems(
    [sleepIn45, dueIn7, standing, overdue, watcherLayer, sleepIn8, dueToday],
    FIXED_NOW_MS,
  );
  assert.deepEqual(
    parts.dueNow.map((a) => a.id),
    ['ap_overdue', 'ap_today', 'ap_in_7'],
  );
  assert.deepEqual(
    parts.sleeping.map((a) => a.id),
    ['ap_in_8', 'ap_in_45'],
  );
  assert.deepEqual(
    parts.standingConquered.map((a) => a.id),
    ['ap_standing'],
  );

  // Raw sheet normalization handles optional columns, ISO Date cells, and blocks unsafe URLs
  const normalized = normalizeSnapshot({
    timestamp: '2026-12-30T10:00:00.000Z',
    tabs: {
      Autopilot: [
        {
          id: 'sheet_ap_1',
          category: 'Finance',
          frequency: 'Quarterly',
          title: 'Plan Check',
          status_value: '0',
          target_value: '1',
          autopilot_status: 'scheduled',
          layer: 'conquered',
          next_due_date: '2027-02-15T12:00:00.000Z',
          interval_days: '90',
          proof_badge: '90-Day Rhythm',
        },
      ],
      Price_Watch: [
        {
          id: 'sheet_pw_1',
          item: 'Safe Watcher',
          status: 'active_watcher',
          watcher_tool: 'Keepa',
          watcher_url: 'https://keepa.com/#!product/123',
        },
        {
          id: 'sheet_pw_2',
          item: 'Unsafe URL Watcher',
          status: 'setup_needed',
          watcher_url: 'javascript:alert(1)',
        },
      ],
    },
  });

  assert.equal(normalized.autopilot[0].autopilot_status, 'SCHEDULED');
  assert.equal(normalized.autopilot[0].layer, 'CONQUERED');
  assert.equal(normalized.autopilot[0].next_due_date, '2027-02-15');
  assert.equal(normalized.autopilot[0].interval_days, 90);
  assert.equal(normalized.autopilot[0].proof_badge, '90-Day Rhythm');

  assert.equal(normalized.priceWatch[0].status, 'ACTIVE_WATCHER');
  assert.equal(normalized.priceWatch[0].watcher_tool, 'Keepa');
  assert.equal(normalized.priceWatch[0].watcher_url, 'https://keepa.com/#!product/123');
  assert.equal(normalized.priceWatch[1].status, 'SETUP_NEEDED');
  assert.equal(normalized.priceWatch[1].watcher_url, undefined);
});

test('Completing a due periodic item logs +1 Peace Protected, advances next_due_date by +interval_days, or retires at target_value', () => {
  // 1. Recurring 90-day rhythm (due in 2 days -> preserves schedule + 90 days)
  const rhythm = makeAutopilot({
    id: 'ap_rhythm_90',
    autopilot_status: 'SCHEDULED',
    layer: 'CONQUERED',
    status_value: '0',
    target_value: '1',
    next_due_date: addDaysToDateStr(TODAY_STR, 2),
    interval_days: 90,
  });
  const rhythmResult = computeDueAutopilotCompletion(rhythm, FIXED_NOW_MS);
  assert.equal(rhythmResult.retired, false);
  assert.equal(
    rhythmResult.patch.next_due_date,
    addDaysToDateStr(addDaysToDateStr(TODAY_STR, 2), 90),
  );
  assert.equal(rhythmResult.patch.autopilot_status, 'SCHEDULED');
  assert.equal(isAutopilotItemDue(rhythmResult.nextItem, FIXED_NOW_MS), false);
  assert.deepEqual(buildUpdateAutopilotPayload(rhythm.id, rhythmResult.patch), {
    id: 'ap_rhythm_90',
    status_value: '0',
    next_due_date: rhythmResult.patch.next_due_date,
    autopilot_status: 'SCHEDULED',
  });

  // 2. Overdue periodic item advances from today so it goes back to sleep
  const overdue = makeAutopilot({
    id: 'ap_overdue_90',
    autopilot_status: 'SCHEDULED',
    layer: 'CONQUERED',
    status_value: '0',
    target_value: '1',
    next_due_date: addDaysToDateStr(TODAY_STR, -10),
    interval_days: 90,
  });
  const overdueResult = computeDueAutopilotCompletion(overdue, FIXED_NOW_MS);
  assert.equal(overdueResult.retired, false);
  assert.equal(overdueResult.patch.next_due_date, addDaysToDateStr(TODAY_STR, 90));
  assert.equal(isAutopilotItemDue(overdueResult.nextItem, FIXED_NOW_MS), false);

  // 3. Finite series step 2/3 increments counter and advances next_due_date
  const seriesStep2 = makeAutopilot({
    id: 'ap_series_3',
    autopilot_status: 'SCHEDULED',
    layer: 'CONQUERED',
    status_value: '1',
    target_value: '3',
    next_due_date: TODAY_STR,
    interval_days: 30,
  });
  const step2Result = computeDueAutopilotCompletion(seriesStep2, FIXED_NOW_MS);
  assert.equal(step2Result.retired, false);
  assert.equal(step2Result.patch.status_value, '2');
  assert.equal(step2Result.patch.next_due_date, addDaysToDateStr(TODAY_STR, 30));
  assert.equal(step2Result.patch.autopilot_status, undefined);

  // 4. Finite series final step 3/3 flips autopilot_status to ARCHIVED and retires cleanly
  const step3Result = computeDueAutopilotCompletion(step2Result.nextItem, FIXED_NOW_MS);
  assert.equal(step3Result.retired, true);
  assert.equal(step3Result.patch.status_value, '3');
  assert.equal(step3Result.patch.autopilot_status, 'ARCHIVED');
  assert.equal(isAutopilotItemHidden(step3Result.nextItem), true);
  assert.equal(getActiveAutopilotItems([step3Result.nextItem]).length, 0);
  assert.deepEqual(buildUpdateAutopilotPayload(seriesStep2.id, step3Result.patch), {
    id: 'ap_series_3',
    status_value: '3',
    autopilot_status: 'ARCHIVED',
  });

  // 5. Deduplicated +1 Peace Protected (AUTOPILOT) log entry per day
  const logs: WellnessLogItem[] = [
    {
      date: TODAY_STR,
      week_label: '2026-W53',
      task_id: 'ap_rhythm_90',
      action_type: 'AUTOPILOT',
      qual_tag: 'Peace Protected',
      impact_points: 1,
      notes: 'Sample autopilot item',
    },
    {
      date: `${TODAY_STR}T15:00:00`,
      week_label: '2026-W53',
      task_id: 'ap_rhythm_90',
      action_type: 'AUTOPILOT',
      qual_tag: 'Peace Protected',
      impact_points: 1,
      notes: 'Sample autopilot item',
    },
  ];
  assert.equal(hasAutopilotLogForDay(logs, 'ap_rhythm_90', TODAY_STR), true);
  assert.equal(filterWellnessLogByWindow(logs, 'today', FIXED_NOW_MS).length, 1);
});

test('Demo snapshot showcases all Earned Peace layers and hides archived rows', () => {
  const demo = createDemoSnapshot();
  assert.equal(
    demo.projects.some((p) => p.status === 'GRADUATED'),
    true,
  );

  const apParts = partitionAutopilotItems(demo.autopilot);
  assert.ok(apParts.dueNow.length >= 1, 'Demo should include a due periodic check');
  assert.ok(apParts.standingConquered.length >= 1, 'Demo should include a standing conquered item');
  assert.ok(apParts.sleeping.length >= 1, 'Demo should include a sleeping 90-day rhythm');
  assert.ok(apParts.floors.length >= 3, 'Demo should include active daily floors');
  assert.equal(
    demo.autopilot.some((a) => a.autopilot_status === 'ARCHIVED'),
    true,
  );
  assert.equal(
    getActiveAutopilotItems(demo.autopilot).some((a) => a.id === 'demo_ap_archived'),
    false,
  );

  const pwParts = partitionPriceWatchItems(demo.priceWatch);
  assert.ok(
    pwParts.activeWatchers.some((p) => p.watcher_tool === 'Keepa'),
    'Demo should include active Keepa watchers',
  );
  assert.ok(pwParts.pendingSetup.length >= 1, 'Demo should include pending setup watchers');
  assert.equal(
    demo.priceWatch.some((p) => p.status === 'ARCHIVED'),
    true,
  );
  assert.equal(
    pwParts.activeWatchers.some((p) => p.id === 'demo_pw_5'),
    false,
  );
  assert.equal(
    pwParts.pendingSetup.some((p) => p.id === 'demo_pw_5'),
    false,
  );
});
