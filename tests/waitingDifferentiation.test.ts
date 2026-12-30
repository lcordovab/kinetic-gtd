import test from 'node:test';
import assert from 'node:assert/strict';
import type { TaskItem, WaitingForItem } from '../src/types/gtd';
import {
  computeWaitingDateTiming,
  computeWaitingTiming,
  formatLocalDateStr,
  formatWaitingFullDate,
  formatWaitingShortDate,
  getActionableWaitingCounts,
  getActiveWaitingItems,
  getWaitingDisplaySubject,
  isGmailHexThreadRef,
  isHighLeakTask,
  normalizeSnapshot,
  normalizeWaitingForList,
  normalizeWaitingType,
  partitionWaitingItems,
  resolveWaitingType,
  serializeKitJson,
} from '../src/lib/sheetsApi';
import { searchSnapshot } from '../src/lib/search';
import { getCompletedHistory } from '../src/lib/sheetsApi';
import { createDemoSnapshot } from '../src/data/demoData';

const FIXED_NOW_MS = new Date(2026, 11, 30, 10, 0, 0, 0).getTime(); // 2026-12-30 local
const TODAY_STR = formatLocalDateStr(new Date(FIXED_NOW_MS));
const YESTERDAY_STR = formatLocalDateStr(new Date(2026, 11, 29, 12, 0, 0, 0));
const PLUS_8D_STR = formatLocalDateStr(new Date(2027, 0, 7, 12, 0, 0, 0));
const PLUS_18D_STR = formatLocalDateStr(new Date(2027, 0, 17, 12, 0, 0, 0));

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'tk_base',
    status: 'WAIT',
    decay: 4,
    rawDecay: 'HD',
    energy: 'E-Low',
    context: '#LAPTOP',
    time_mins: 5,
    burn_rate_eur_wk: 20,
    days_open: 10,
    project_code: 'NONE',
    title_en: 'Base task',
    title_it: 'Attività base',
    title_es: 'Tarea base',
    title_pt: 'Tarefa base',
    silent_decay_en: '',
    anchor_en: '',
    kit_lang: 'EN',
    kit_fields: [],
    kit_shape: 'flat',
    qual_tag: 'Peace Protected',
    updated_at: '2026-12-20T09:00:00.000Z',
    ...overrides,
  };
}

test('Smart classification: Gmail rows classify as FOLLOW_UP; date-bound or non-email WAIT rows classify as WAITING_DATE', () => {
  assert.equal(normalizeWaitingType('FOLLOW_UP'), 'FOLLOW_UP');
  assert.equal(normalizeWaitingType('followup'), 'FOLLOW_UP');
  assert.equal(normalizeWaitingType('72h'), 'FOLLOW_UP');
  assert.equal(normalizeWaitingType('WAITING_DATE'), 'WAITING_DATE');
  assert.equal(normalizeWaitingType('by date'), 'WAITING_DATE');
  assert.equal(normalizeWaitingType(''), undefined);

  assert.equal(isGmailHexThreadRef('18f123456789abcd'), true);
  assert.equal(isGmailHexThreadRef('custom-note-ref'), false);
  assert.equal(isGmailHexThreadRef(''), false);

  // Explicit overrides take precedence
  assert.equal(
    resolveWaitingType({
      wait_type: 'FOLLOW_UP',
      wait_until_date: PLUS_8D_STR,
      source: 'Tasks',
      thread_ref: '',
    }),
    'FOLLOW_UP',
  );
  assert.equal(
    resolveWaitingType({
      wait_type: 'WAITING_DATE',
      source: 'Waiting_For',
      thread_ref: '18f123456789abcd',
    }),
    'WAITING_DATE',
  );

  // Blank wait_type: wait_until_date set -> WAITING_DATE
  assert.equal(
    resolveWaitingType({
      wait_until_date: PLUS_8D_STR,
      source: 'Waiting_For',
      thread_ref: '18f123456789abcd',
    }),
    'WAITING_DATE',
  );

  // Blank wait_type: Tasks WAIT without Gmail hex thread_ref -> WAITING_DATE
  assert.equal(
    resolveWaitingType({
      source: 'Tasks',
      thread_ref: 'manual-note-123',
    }),
    'WAITING_DATE',
  );
  assert.equal(
    resolveWaitingType({
      source: 'Tasks',
      thread_ref: '',
    }),
    'WAITING_DATE',
  );

  // Blank wait_type: Tasks WAIT WITH Gmail hex thread_ref -> FOLLOW_UP
  assert.equal(
    resolveWaitingType({
      source: 'Tasks',
      thread_ref: '18f123456789abcd',
    }),
    'FOLLOW_UP',
  );

  // Blank wait_type: Waiting_For Gmail row -> FOLLOW_UP
  assert.equal(
    resolveWaitingType({
      source: 'Waiting_For',
      thread_ref: '18f123456789abcd',
    }),
    'FOLLOW_UP',
  );

  // 4-language localized titles on WaitingForItem fall back cleanly to subject
  const normalizedWf = normalizeWaitingForList([
    {
      id: 'wf_gmail',
      thread_id: '18f123456789abcd',
      recipient: 'Desk',
      subject: 'Fallback subject',
      title_it: 'Oggetto italiano',
      sent_at: new Date(FIXED_NOW_MS - 10 * 3_600_000).toISOString(),
      status: 'WAITING',
    },
    {
      id: 'wf_dated',
      subject: 'Enrollment opens',
      wait_until_date: PLUS_8D_STR,
      status: 'WAITING',
      title_es: 'Apertura de inscripciones',
      title_pt: 'Abertura de inscrições',
    },
  ]);

  assert.equal(normalizedWf[0].wait_type, 'FOLLOW_UP');
  assert.ok(normalizedWf[0].followup_due_at.length > 0);
  assert.equal(getWaitingDisplaySubject(normalizedWf[0], 'IT'), 'Oggetto italiano');
  assert.equal(getWaitingDisplaySubject(normalizedWf[0], 'ES'), 'Fallback subject');

  assert.equal(normalizedWf[1].wait_type, 'WAITING_DATE');
  assert.equal(normalizedWf[1].wait_until_date, PLUS_8D_STR);
  assert.equal(normalizedWf[1].followup_due_at, '');
  assert.equal(getWaitingDisplaySubject(normalizedWf[1], 'ES'), 'Apertura de inscripciones');
  assert.equal(getWaitingDisplaySubject(normalizedWf[1], 'PT'), 'Abertura de inscrições');
  assert.equal(getWaitingDisplaySubject(normalizedWf[1], 'EN'), 'Enrollment opens');
});

test('Future WAITING_DATE items never trigger isOverdue72h, Energy Leak drag, or actionable amber alerts', () => {
  const veryOldSentIso = new Date(FIXED_NOW_MS - 240 * 3_600_000).toISOString();
  const veryOldDueIso = new Date(FIXED_NOW_MS - 168 * 3_600_000).toISOString();

  const futureDatedTask = makeTask({
    id: 'tk_future_wait',
    status: 'WAIT',
    decay: 5,
    rawDecay: 'HD',
    burn_rate_eur_wk: 80,
    wait_until_date: PLUS_8D_STR,
    sent_at: veryOldSentIso,
    followup_due_at: veryOldDueIso,
  });

  // Never counted as an Energy Leak because status is WAIT (not ACTIVE)
  assert.equal(isHighLeakTask(futureDatedTask), false);

  const futureDatedWf: WaitingForItem = {
    id: 'wf_future',
    source: 'Waiting_For',
    status: 'DUE_72H', // Even if a stale sheet row says DUE_72H
    wait_type: 'WAITING_DATE',
    wait_until_date: PLUS_8D_STR,
    recipient: 'Portal',
    subject: 'Calm future milestone',
    context: '#LAPTOP',
    sent_at: veryOldSentIso,
    followup_due_at: veryOldDueIso,
    nudge_count: 0,
    thread_ref: '',
  };

  const timing = computeWaitingTiming(futureDatedWf, FIXED_NOW_MS);
  assert.equal(timing.isOverdue72h, false);
  assert.equal(timing.overdueHours, 0);
  assert.equal(timing.dueAtMs, 0);

  const partitioned = partitionWaitingItems(
    { tasks: [futureDatedTask], waitingFor: [futureDatedWf] },
    FIXED_NOW_MS,
  );
  assert.equal(partitioned.followUps.all.length, 0);
  assert.equal(partitioned.waitingByDate.readyNow.length, 0);
  assert.equal(partitioned.waitingByDate.upcoming.length, 2);

  const counts = getActionableWaitingCounts(partitioned);
  assert.equal(counts.totalCount, 2);
  assert.equal(counts.due72hCount, 0);
  assert.equal(counts.dateReadyCount, 0);
  assert.equal(counts.amberAlertCount, 0);
  assert.equal(counts.actionableCount, 0);
});

test('WAITING_DATE flips to isDateReached = true on/after wait_until_date, sorts chronologically, and persists via kit_json._waiting', () => {
  const pastTiming = computeWaitingDateTiming({ wait_until_date: YESTERDAY_STR }, FIXED_NOW_MS);
  assert.equal(pastTiming.isDateReached, true);
  assert.equal(pastTiming.daysUntilDate, -1);

  const todayTiming = computeWaitingDateTiming({ wait_until_date: TODAY_STR }, FIXED_NOW_MS);
  assert.equal(todayTiming.isDateReached, true);
  assert.equal(todayTiming.daysUntilDate, 0);

  const futureTiming = computeWaitingDateTiming({ wait_until_date: PLUS_8D_STR }, FIXED_NOW_MS);
  assert.equal(futureTiming.isDateReached, false);
  assert.equal(futureTiming.daysUntilDate, 8);

  const emptyTiming = computeWaitingDateTiming({}, FIXED_NOW_MS);
  assert.equal(emptyTiming.isDateReached, false);
  assert.equal(emptyTiming.daysUntilDate, null);

  // Formatters stay timezone-safe at local noon
  assert.ok(formatWaitingShortDate(PLUS_8D_STR, 'EN', FIXED_NOW_MS).includes('7'));
  assert.ok(formatWaitingFullDate(PLUS_8D_STR, 'EN').includes('2027'));

  // Normalize Tasks row with kit_json._waiting metadata
  const serializedKit = serializeKitJson([{ label: 'Note', val: 'Check portal' }], 'flat', {
    wait_type: 'WAITING_DATE',
    wait_until_date: PLUS_18D_STR,
  });
  const snap = normalizeSnapshot({
    timestamp: new Date(FIXED_NOW_MS).toISOString(),
    tabs: {
      Tasks: [
        {
          id: 'tk_kit_wait',
          status: 'WAIT',
          title_en: 'Portal milestone',
          kit_json: JSON.stringify(serializedKit),
        },
        {
          id: 'tk_ready_today',
          status: 'WAIT',
          title_en: 'Ready today item',
          wait_until_date: TODAY_STR,
        },
        {
          id: 'tk_ready_yesterday',
          status: 'WAIT',
          title_en: 'Ready yesterday item',
          wait_until_date: YESTERDAY_STR,
        },
        {
          id: 'tk_upcoming_soon',
          status: 'WAIT',
          title_en: 'Upcoming soon item',
          wait_until_date: PLUS_8D_STR,
        },
      ],
      Waiting_For: [
        {
          thread_id: '18f00000000000ff',
          recipient: 'Advisor',
          subject: 'Email overdue 72h',
          sent_at: new Date(FIXED_NOW_MS - 90 * 3_600_000).toISOString(),
          followup_due_at: new Date(FIXED_NOW_MS - 18 * 3_600_000).toISOString(),
          status: 'DUE_72H',
        },
      ],
    },
  });

  const partitioned = partitionWaitingItems(snap, FIXED_NOW_MS);
  assert.equal(partitioned.followUps.dueNow.length, 1);
  assert.deepEqual(
    partitioned.waitingByDate.readyNow.map((e) => e.item.id),
    ['tk_ready_yesterday', 'tk_ready_today'],
  );
  assert.deepEqual(
    partitioned.waitingByDate.upcoming.map((e) => e.item.id),
    ['tk_upcoming_soon', 'tk_kit_wait'],
  );

  const counts = getActionableWaitingCounts(partitioned);
  assert.equal(counts.due72hCount, 1);
  assert.equal(counts.dateReadyCount, 2);
  assert.equal(counts.amberAlertCount, 3);
  assert.equal(counts.actionableCount, 3);
});

test('Demo snapshot showcases both FOLLOW_UP and WAITING_DATE and Search matches target dates', () => {
  const demo = createDemoSnapshot();
  const activeWaiting = getActiveWaitingItems(demo, Date.now());
  const counts = getActionableWaitingCounts(activeWaiting);

  assert.ok(activeWaiting.followUps.replied.length >= 1);
  assert.ok(activeWaiting.followUps.dueNow.length >= 1);
  assert.ok(activeWaiting.followUps.within72h.length >= 1);
  assert.ok(activeWaiting.waitingByDate.readyNow.length >= 1);
  assert.ok(activeWaiting.waitingByDate.upcoming.length >= 2);
  assert.equal(counts.amberAlertCount, activeWaiting.followUps.dueNow.length + activeWaiting.waitingByDate.readyNow.length);

  // First item in flat list remains REPLIED follow-up
  assert.equal(activeWaiting.all[0].waitType, 'FOLLOW_UP');
  assert.equal(activeWaiting.all[0].item.status, 'REPLIED');

  // Search finds a WAITING_DATE item by its target date string
  const targetDate = activeWaiting.waitingByDate.upcoming[0].dateTiming?.waitUntilDate ?? '';
  assert.ok(targetDate.length === 10);
  const res = searchSnapshot({
    snapshot: demo,
    completedHistory: getCompletedHistory(demo, Date.now()),
    activeWaiting,
    activeBrainPark: demo.brainPark,
    rawEnergyPct: 55,
    pinnedTaskId: null,
    query: targetDate,
    category: 'waiting',
    lang: 'EN',
  });
  assert.equal(
    res.items.some((r) => r.kind === 'waiting' && r.entry.waitType === 'WAITING_DATE'),
    true,
  );
});
