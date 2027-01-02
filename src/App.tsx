import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Moon } from 'lucide-react';
import type {
  AutopilotItem,
  BrainParkItem,
  CompletedHistoryItem,
  CompletedWindow,
  KineticSnapshot,
  KitField,
  Lang,
  LocalPrefs,
  ProjectItem,
  SheetActionType,
  SyncState,
  TabId,
  TaskItem,
  VaultCredentials,
  WaitingForItem,
  WaitingMetadata,
  WaitingType,
  WellnessTileKey,
} from './types/gtd';
import { I18nProvider, useI18n } from './lib/i18n';
import {
  applyThemeToDocument,
  clearVaultDevice,
  getNextQuickToggleTheme,
  getVaultCreds,
  loadLocalPrefs,
  resolveEffectiveTheme,
  saveLocalPrefs,
  saveVaultCreds,
} from './lib/vault';
import {
  FOLLOWUP_WINDOW_MS,
  buildUpdateAutopilotPayload,
  buildUpdateBrainParkPayload,
  buildDailyFairMeterSeries,
  buildUpsertDailyFairMeterPayload,
  clampAutopilotStep,
  computeCoreFloorResets,
  computeDueAutopilotCompletion,
  computeTodayFairMeter,
  enqueueMutation,
  evaluateCoreGate,
  extractDailyFairMeterSnapshots,
  extractTaskWaitingMetadata,
  fetchLiveSnapshot,
  flushQueue,
  generateBrainParkId,
  getActionableWaitingCounts,
  getActiveBrainParkItems,
  getActiveWaitingItems,
  getAutopilotTitle,
  getCompletedHistory,
  getProjectTitle,
  getRomeDateKey,
  getRomeIsoWeekLabel,
  getWaitingDisplaySubject,
  hasAutopilotLogForDay,
  hasSimplifyLogForDay,
  isAutopilotTargetReached,
  isDailyCareAutopilotItem,
  isProjectLinkedTask,
  isWellnessCompletionEntry,
  loadQueue,
  loadSnapshotCache,
  normalizeSimplifyNote,
  parseAutopilotCounter,
  postMutation,
  resolveWaitingType,
  revokeAutopilotLogForDay,
  saveQueue,
  saveSnapshotCache,
  serializeKitJson,
  shouldDebounceWellnessLog,
  shouldRevokeAutopilotWellnessLog,
  sortBrainParkNewestFirst,
  updateBrainParkItemInList,
  upsertDailyFairMeterInLog,
} from './lib/sheetsApi';
import { createDemoSnapshot } from './data/demoData';
import { UnlockVault } from './components/UnlockVault';
import { Header } from './components/Header';
import { BrainParkBar } from './components/BrainParkBar';
import { BrainParkDrawer } from './components/BrainParkDrawer';
import { WaitingForDrawer } from './components/WaitingForDrawer';
import { CompletedDrawer } from './components/CompletedDrawer';
import { WellnessTileDrawer } from './components/WellnessTileDrawer';
import { SearchDrawer } from './components/SearchDrawer';
import { BottomNav } from './components/BottomNav';
import { SettingsModal } from './components/SettingsModal';
import { WellnessView } from './views/WellnessView';
import { ExecuteNowView } from './views/ExecuteNowView';
import { GatekeeperView } from './views/GatekeeperView';
import { AutopilotView } from './views/AutopilotView';
import { FocusCalmView } from './views/FocusCalmView';

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

const CockpitShell: React.FC<{
  prefs: LocalPrefs;
  isDark: boolean;
  onToggleTheme: () => void;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
}> = ({ prefs, isDark, onToggleTheme, onUpdatePrefs }) => {
  const { lang, t } = useI18n();
  const [creds, setCreds] = useState<VaultCredentials | null>(() => getVaultCreds());
  const [demoMode, setDemoMode] = useState(false);
  const [snapshot, setSnapshot] = useState<KineticSnapshot | null>(() => {
    const c = getVaultCreds();
    return c ? loadSnapshotCache() : null;
  });
  const [syncState, setSyncState] = useState<SyncState>(() =>
    getVaultCreds() ? 'offline' : 'demo',
  );
  const [queuedCount, setQueuedCount] = useState<number>(() => loadQueue().length);
  const [activeTab, setActiveTab] = useState<TabId>('wellness');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [brainParkOpen, setBrainParkOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const [waitingTab, setWaitingTab] = useState<WaitingType>('FOLLOW_UP');
  const [waitingTabSeq, setWaitingTabSeq] = useState(0);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [completedWindow, setCompletedWindow] = useState<CompletedWindow>('today');
  const [activeTileDrawer, setActiveTileDrawer] = useState<WellnessTileKey | null>(null);
  const [windowResetSeq, setWindowResetSeq] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [pinnedTaskId, setPinnedTaskId] = useState<string | null>(null);
  const [openKitTaskId, setOpenKitTaskId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const snapshotRef = useRef<KineticSnapshot | null>(snapshot);
  snapshotRef.current = snapshot;
  const recentWellnessLogRef = useRef<Map<string, number>>(new Map());
  const recentDailyLogKeysRef = useRef<Set<string>>(new Set());
  const lastRomeDayRef = useRef<string>(getRomeDateKey(Date.now()));
  const lastUpsertedMeterRef = useRef<string | null>(null);
  const prefsRef = useRef<LocalPrefs>(prefs);
  prefsRef.current = prefs;
  const pendingCoreResetRef = useRef<Promise<void>>(Promise.resolve());

  const resetToToday = useCallback(() => {
    const now = Date.now();
    lastRomeDayRef.current = getRomeDateKey(now);
    setCompletedWindow('today');
    setWindowResetSeq((n) => n + 1);
    setNowMs(now);
  }, []);

  const checkSolarDayRollover = useCallback((forceResetWindow = false) => {
    const now = Date.now();
    const nextDay = getRomeDateKey(now);
    setNowMs(now);
    if (nextDay !== lastRomeDayRef.current) {
      lastRomeDayRef.current = nextDay;
      recentDailyLogKeysRef.current.clear();
      lastUpsertedMeterRef.current = null;
      setCompletedWindow('today');
      setWindowResetSeq((n) => n + 1);
      return;
    }
    if (forceResetWindow) {
      setCompletedWindow('today');
      setWindowResetSeq((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => checkSolarDayRollover(false), 60_000);
    return () => window.clearInterval(id);
  }, [checkSolarDayRollover]);

  // Flip solar day immediately past 00:00 Europe/Rome and reopen on Today on resume/focus/bfcache.
  useEffect(() => {
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHidden = true;
      } else if (document.visibilityState === 'visible') {
        const returningFromHidden = wasHidden;
        wasHidden = false;
        checkSolarDayRollover(returningFromHidden);
      }
    };
    const onFocus = () => {
      checkSolarDayRollover(false);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      checkSolarDayRollover(event.persisted);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [checkSolarDayRollover]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number },
    ) => {
      setToast({
        message: msg,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const duration = options?.durationMs ?? 2400;
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, duration);
    },
    [],
  );

  useEffect(() => {
    if ((!creds && !demoMode) || prefs.eveningBrakeEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creds, demoMode, prefs.eveningBrakeEnabled]);

  const mutate = useCallback(
    async (action: SheetActionType, payload: Record<string, unknown>) => {
      if (!creds || demoMode) return;
      const ok = await postMutation(creds, action, payload);
      if (!ok) {
        const next = enqueueMutation(loadQueue(), {
          id: `${Date.now()}-${Math.random()}`,
          action,
          payload,
          createdAt: new Date().toISOString(),
        });
        saveQueue(next);
        setQueuedCount(next.length);
        setSyncState('offline');
      } else {
        setSyncState('synced');
      }
    },
    [creds, demoMode],
  );

  const applyCoreFloorResets = useCallback(
    (
      targetSnap: KineticSnapshot,
      currentNowMs: number,
      persistPrefs: boolean,
      syncCreds: VaultCredentials | null,
    ): { nextSnap: KineticSnapshot; didResetItems: boolean } => {
      const resetRes = computeCoreFloorResets(
        targetSnap.autopilot,
        currentNowMs,
        prefsRef.current.lastCoreResetDate,
        prefsRef.current.lastCoreWeeklyResetWeek,
      );

      const nextSnap =
        resetRes.itemsToReset.length > 0
          ? { ...targetSnap, autopilot: resetRes.nextAutopilot }
          : targetSnap;

      if (resetRes.itemsToReset.length > 0 && syncCreds && !demoMode) {
        saveSnapshotCache(nextSnap);
        const batch = resetRes.itemsToReset;
        const job = (async () => {
          for (const item of batch) {
            await mutate('UPDATE_AUTOPILOT', { id: item.id, status_value: '0' });
          }
        })();
        pendingCoreResetRef.current = pendingCoreResetRef.current.then(() => job);
      }

      if (persistPrefs && (resetRes.shouldRecordDaily || resetRes.shouldRecordWeekly)) {
        const patch: Partial<LocalPrefs> = {};
        if (resetRes.shouldRecordDaily) patch.lastCoreResetDate = resetRes.todayKey;
        if (resetRes.shouldRecordWeekly) patch.lastCoreWeeklyResetWeek = resetRes.currentWeek;
        prefsRef.current = { ...prefsRef.current, ...patch };
        onUpdatePrefs(patch);
      }

      return { nextSnap, didResetItems: resetRes.itemsToReset.length > 0 };
    },
    [demoMode, mutate, onUpdatePrefs],
  );

  const syncWithSheet = useCallback(
    async (activeCreds: VaultCredentials) => {
      setSyncState('syncing');
      await pendingCoreResetRef.current;
      const remaining = await flushQueue(activeCreds);
      setQueuedCount(remaining.length);
      const result = await fetchLiveSnapshot(activeCreds);
      if (!result.error) {
        const { nextSnap } = applyCoreFloorResets(
          result.snapshot,
          Date.now(),
          true,
          activeCreds,
        );
        setSnapshot(nextSnap);
        saveSnapshotCache(nextSnap);
        setSyncState(remaining.length > 0 ? 'offline' : 'synced');
      } else {
        setSyncState('offline');
      }
    },
    [applyCoreFloorResets],
  );

  const romeTodayKey = getRomeDateKey(nowMs);
  const romeCurrentWeek = getRomeIsoWeekLabel(nowMs);

  // Automatic Europe/Rome midnight & Monday rollover reset for active Daily/Weekly Core floors.
  // Declared before the mount sync effect so pending reset mutations queue before fetchLiveSnapshot.
  useEffect(() => {
    if (!snapshot || demoMode) return;
    const { nextSnap, didResetItems } = applyCoreFloorResets(snapshot, nowMs, true, creds);
    if (didResetItems) {
      setSnapshot(nextSnap);
    }
  }, [snapshot, demoMode, romeTodayKey, romeCurrentWeek, nowMs, creds, applyCoreFloorResets]);

  useEffect(() => {
    if (creds && !demoMode) {
      syncWithSheet(creds);
    }
  }, [creds, demoMode, syncWithSheet]);

  useEffect(() => {
    const onOnline = () => {
      if (creds && !demoMode) syncWithSheet(creds);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [creds, demoMode, syncWithSheet]);

  const commitSnapshot = useCallback(
    (updater: (prev: KineticSnapshot) => KineticSnapshot) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (!demoMode) saveSnapshotCache(next);
        return next;
      });
    },
    [demoMode],
  );

  const handleUnlock = async (
    newCreds: VaultCredentials,
    skipVerify = false,
  ): Promise<'ok' | 'unauthorized' | 'network'> => {
    if (skipVerify) {
      lastUpsertedMeterRef.current = null;
      saveVaultCreds(newCreds);
      setCreds(newCreds);
      setDemoMode(false);
      setSnapshot(loadSnapshotCache() ?? createEmptySnapshot());
      setSyncState('offline');
      setActiveTileDrawer(null);
      resetToToday();
      return 'ok';
    }
    const res = await fetchLiveSnapshot(newCreds);
    if (res.error === 'unauthorized') return 'unauthorized';
    if (res.error === 'network') return 'network';
    lastUpsertedMeterRef.current = null;
    saveVaultCreds(newCreds);
    setCreds(newCreds);
    setDemoMode(false);
    setSnapshot(res.snapshot);
    setSyncState('synced');
    setActiveTileDrawer(null);
    resetToToday();
    return 'ok';
  };

  const handleStartDemo = () => {
    recentWellnessLogRef.current.clear();
    recentDailyLogKeysRef.current.clear();
    lastUpsertedMeterRef.current = null;
    setDemoMode(true);
    setSnapshot(createDemoSnapshot());
    setSyncState('demo');
    setActiveTileDrawer(null);
    setCompletedOpen(false);
    setSearchOpen(false);
    resetToToday();
    setActiveTab('wellness');
  };

  const handleLockClear = () => {
    recentWellnessLogRef.current.clear();
    recentDailyLogKeysRef.current.clear();
    lastUpsertedMeterRef.current = null;
    clearVaultDevice();
    setCreds(null);
    setDemoMode(false);
    setSnapshot(null);
    setQueuedCount(0);
    setPinnedTaskId(null);
    setOpenKitTaskId(null);
    setSearchOpen(false);
    setBrainParkOpen(false);
    setWaitingOpen(false);
    setCompletedOpen(false);
    setActiveTileDrawer(null);
    resetToToday();
    setActiveTab('wellness');
  };

  const handleLogWellness = useCallback(
    (actionType: string, qualTag: string, pts: number, notes: string, taskId = 'MANUAL'): boolean => {
      const now = Date.now();
      if (shouldDebounceWellnessLog(recentWellnessLogRef.current, actionType, notes, now)) {
        return false;
      }
      const dateStr = getRomeDateKey(now);
      const weekLabel = getRomeIsoWeekLabel(now);
      commitSnapshot((prev) => ({
        ...prev,
        wellnessLog: [
          ...prev.wellnessLog,
          {
            date: dateStr,
            week_label: weekLabel,
            task_id: taskId,
            action_type: actionType,
            qual_tag: qualTag,
            impact_points: pts,
            notes,
          },
        ],
      }));
      void mutate('LOG_WELLNESS', {
        date: dateStr,
        week_label: weekLabel,
        task_id: taskId,
        action_type: actionType,
        qual_tag: qualTag,
        impact_points: pts,
        notes,
      });
      return true;
    },
    [commitSnapshot, mutate],
  );

  const handleBrainPark = (rawText: string, detectedLang: Lang) => {
    const cleaned = rawText.trim();
    if (!cleaned) return;
    const id = generateBrainParkId();
    const ts = new Date().toISOString();
    commitSnapshot((prev) => ({
      ...prev,
      brainPark: sortBrainParkNewestFirst([
        { id, timestamp: ts, raw_text: cleaned, lang_detected: detectedLang, status: 'PARKED' },
        ...prev.brainPark,
      ]),
    }));
    void mutate('ADD_BRAIN_PARK', {
      id,
      timestamp: ts,
      raw_text: cleaned,
      lang_detected: detectedLang,
    });
  };

  const handleEditBrainPark = (item: BrainParkItem, nextText: string) => {
    const cleaned = nextText.trim();
    if (!cleaned || cleaned === item.raw_text.trim()) return;
    commitSnapshot((prev) => ({
      ...prev,
      brainPark: updateBrainParkItemInList(prev.brainPark, item, { raw_text: cleaned }),
    }));
    void mutate('UPDATE_BRAIN_PARK', buildUpdateBrainParkPayload(item, { raw_text: cleaned }));
    showToast(t('brainPark.updatedToast'));
  };

  const handleDeleteBrainPark = (item: BrainParkItem) => {
    commitSnapshot((prev) => ({
      ...prev,
      brainPark: updateBrainParkItemInList(prev.brainPark, item, { status: 'DISCARD' }),
    }));
    void mutate('UPDATE_BRAIN_PARK', buildUpdateBrainParkPayload(item, { status: 'DISCARD' }));
    showToast(t('brainPark.deletedToast'), {
      durationMs: 5000,
      actionLabel: t('common.undo'),
      onAction: () => {
        commitSnapshot((prev) => ({
          ...prev,
          brainPark: updateBrainParkItemInList(prev.brainPark, item, { status: 'PARKED' }),
        }));
        void mutate('UPDATE_BRAIN_PARK', buildUpdateBrainParkPayload(item, { status: 'PARKED' }));
        showToast(t('brainPark.restoredToast'));
      },
    });
  };

  const handleCompleteTask = (task: TaskItem) => {
    const gate = evaluateCoreGate(snapshot?.autopilot ?? [], nowMs, prefsRef.current.coreGateOverrideDate);
    if (!gate.unlocked && isProjectLinkedTask(task)) {
      showToast(t('coreGate.lockedToast'));
      setActiveTab('autopilot');
      return;
    }
    commitSnapshot((prev) => ({
      ...prev,
      tasks: prev.tasks.map((tk) =>
        tk.id === task.id ? { ...tk, status: 'DONE', updated_at: new Date().toISOString() } : tk,
      ),
    }));
    if (pinnedTaskId === task.id) setPinnedTaskId(null);
    if (openKitTaskId === task.id) setOpenKitTaskId(null);
    void mutate('COMPLETE_TASK', { task_id: task.id });
    handleLogWellness('COMPLETION', task.qual_tag || 'Peace Protected', 3, task.title_en, task.id);
    showToast(t('execute.completedToast', { tag: task.qual_tag || t('tags.peaceProtected') }));
  };

  const handleWaitTask = (task: TaskItem) => {
    const gate = evaluateCoreGate(snapshot?.autopilot ?? [], nowMs, prefsRef.current.coreGateOverrideDate);
    if (!gate.unlocked && isProjectLinkedTask(task)) {
      showToast(t('coreGate.lockedToast'));
      setActiveTab('autopilot');
      return;
    }
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const waitType = resolveWaitingType({
      wait_type: task.wait_type,
      wait_until_date: task.wait_until_date,
      source: 'Tasks',
      thread_ref: task.thread_ref,
    });
    const dueIso = waitType === 'FOLLOW_UP' ? new Date(now + FOLLOWUP_WINDOW_MS).toISOString() : '';
    const nextNudge = task.nudge_count ?? 0;
    const nextLang = task.recipient_lang ?? task.kit_lang;
    const waitingMeta: WaitingMetadata = {
      wait_type: waitType,
      ...(task.wait_until_date ? { wait_until_date: task.wait_until_date } : {}),
      sent_at: nowIso,
      ...(dueIso ? { followup_due_at: dueIso } : {}),
      nudge_count: nextNudge,
      ...(task.thread_ref ? { thread_ref: task.thread_ref } : {}),
      ...(nextLang ? { recipient_lang: nextLang } : {}),
      ...(task.recipient ? { recipient: task.recipient } : {}),
    };

    commitSnapshot((prev) => ({
      ...prev,
      tasks: prev.tasks.map((tk) =>
        tk.id === task.id
          ? {
              ...tk,
              status: 'WAIT',
              updated_at: nowIso,
              wait_type: waitType,
              ...(task.wait_until_date ? { wait_until_date: task.wait_until_date } : {}),
              sent_at: nowIso,
              ...(dueIso ? { followup_due_at: dueIso } : { followup_due_at: undefined }),
              nudge_count: nextNudge,
              recipient_lang: nextLang,
            }
          : tk,
      ),
    }));
    setNowMs(now);
    if (pinnedTaskId === task.id) setPinnedTaskId(null);
    void (async () => {
      await mutate('MOVE_TO_WAIT', {
        task_id: task.id,
        wait_type: waitType,
        ...(task.wait_until_date ? { wait_until_date: task.wait_until_date } : {}),
        sent_at: nowIso,
        ...(dueIso ? { followup_due_at: dueIso } : {}),
        nudge_count: nextNudge,
        recipient_lang: nextLang,
      });
      await mutate('UPDATE_KIT', {
        task_id: task.id,
        kit_json: serializeKitJson(task.kit_fields, task.kit_shape, waitingMeta),
      });
    })();
    showToast(t('execute.waitedToast'));
  };

  const handleUpdateWaitingDate = (item: WaitingForItem, nextDate: string) => {
    const cleanDate = nextDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return;
    const nowIso = new Date().toISOString();
    const linkedTaskId = item.task_id ?? (item.source === 'Tasks' ? item.id : undefined);
    const linkedTask = linkedTaskId
      ? (snapshot?.tasks ?? []).find((tk) => tk.id === linkedTaskId)
      : undefined;

    commitSnapshot((prev) => ({
      ...prev,
      waitingFor: prev.waitingFor.map((w) =>
        w.id === item.id || (Boolean(item.thread_ref) && w.thread_ref === item.thread_ref)
          ? {
              ...w,
              status: 'WAITING',
              wait_type: 'WAITING_DATE',
              wait_until_date: cleanDate,
              followup_due_at: '',
              updated_at: nowIso,
            }
          : w,
      ),
      tasks: linkedTaskId
        ? prev.tasks.map((tk) =>
            tk.id === linkedTaskId
              ? {
                  ...tk,
                  wait_type: 'WAITING_DATE',
                  wait_until_date: cleanDate,
                  followup_due_at: undefined,
                  updated_at: nowIso,
                }
              : tk,
          )
        : prev.tasks,
    }));

    void mutate('UPDATE_WAITING_DATE', {
      thread_id: item.thread_ref || '',
      id: item.id,
      task_id: linkedTaskId ?? '',
      wait_type: 'WAITING_DATE',
      wait_until_date: cleanDate,
      updated_at: nowIso,
    });

    if (item.source === 'Tasks' && linkedTask) {
      const nextMeta: WaitingMetadata = {
        ...extractTaskWaitingMetadata(linkedTask),
        wait_type: 'WAITING_DATE',
        wait_until_date: cleanDate,
        followup_due_at: undefined,
        ...(item.thread_ref ? { thread_ref: item.thread_ref } : {}),
        ...(item.recipient_lang ? { recipient_lang: item.recipient_lang } : {}),
        ...(item.recipient ? { recipient: item.recipient } : {}),
      };
      void mutate('UPDATE_KIT', {
        task_id: linkedTask.id,
        kit_json: serializeKitJson(linkedTask.kit_fields, linkedTask.kit_shape, nextMeta),
      });
    }

    showToast(t('waiting.dateUpdatedToast', { date: cleanDate }));
  };

  const handleActivateWaiting = (item: WaitingForItem) => {
    const nowIso = new Date().toISOString();
    const linkedTaskId = item.task_id ?? (item.source === 'Tasks' ? item.id : undefined);
    const existingTask = linkedTaskId
      ? (snapshot?.tasks ?? []).find((tk) => tk.id === linkedTaskId)
      : undefined;
    const activatedTaskId = existingTask ? existingTask.id : `wf_act_${item.id}`;
    const displaySubject = getWaitingDisplaySubject(item, lang);

    commitSnapshot((prev) => {
      const nextWaitingFor = prev.waitingFor.map((w) =>
        w.id === item.id || (Boolean(item.thread_ref) && w.thread_ref === item.thread_ref)
          ? { ...w, status: 'RESOLVED' as const, updated_at: nowIso }
          : w,
      );

      let nextTasks: TaskItem[];
      if (existingTask) {
        nextTasks = prev.tasks.map((tk) =>
          tk.id === existingTask.id
            ? {
                ...tk,
                status: 'ACTIVE' as const,
                wait_type: undefined,
                wait_until_date: undefined,
                followup_due_at: undefined,
                updated_at: nowIso,
              }
            : tk,
        );
      } else {
        const newTask: TaskItem = {
          id: activatedTaskId,
          status: 'ACTIVE',
          decay: 3,
          rawDecay: 'MD',
          energy: 'E-Low',
          context: item.context || '#MOBILE',
          time_mins: 5,
          burn_rate_eur_wk: 0,
          days_open: 0,
          project_code: 'NONE',
          title_en: item.title_en || item.subject || displaySubject,
          title_it: item.title_it || item.subject || displaySubject,
          title_es: item.title_es || item.subject || displaySubject,
          title_pt: item.title_pt || item.subject || displaySubject,
          silent_decay_en: item.notes || '',
          anchor_en: '',
          kit_lang: item.recipient_lang ?? lang,
          kit_fields: item.recipient ? [{ label: 'Contact', val: item.recipient }] : [],
          kit_shape: 'flat',
          qual_tag: item.qual_tag || 'Peace Protected',
          updated_at: nowIso,
        };
        nextTasks = [newTask, ...prev.tasks];
      }

      return {
        ...prev,
        waitingFor: nextWaitingFor,
        tasks: nextTasks,
      };
    });

    void mutate('ACTIVATE_WAITING_TASK', {
      thread_id: item.thread_ref || '',
      id: item.id,
      task_id: existingTask?.id ?? '',
      new_task_id: activatedTaskId,
      title_en: item.title_en || item.subject || displaySubject,
      title_it: item.title_it || item.subject || displaySubject,
      title_es: item.title_es || item.subject || displaySubject,
      title_pt: item.title_pt || item.subject || displaySubject,
      context: item.context || '#MOBILE',
      notes: item.notes || '',
      recipient: item.recipient || '',
      qual_tag: item.qual_tag || 'Peace Protected',
      updated_at: nowIso,
    });

    setPinnedTaskId(activatedTaskId);
    setWaitingOpen(false);
    setActiveTab('execute');
    showToast(t('waiting.movedToActiveToast'));
  };

  const handleNudgeWaiting = (item: WaitingForItem) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const nextDueIso = new Date(now + FOLLOWUP_WINDOW_MS).toISOString();
    const nextNudge = item.nudge_count + 1;
    const preservedSent = item.sent_at || nowIso;
    const linkedTaskId = item.task_id ?? (item.source === 'Tasks' ? item.id : undefined);
    const linkedTask = linkedTaskId
      ? (snapshot?.tasks ?? []).find((tk) => tk.id === linkedTaskId)
      : undefined;

    commitSnapshot((prev) => ({
      ...prev,
      waitingFor: prev.waitingFor.map((w) =>
        w.id === item.id || (Boolean(item.thread_ref) && w.thread_ref === item.thread_ref)
          ? {
              ...w,
              status: 'WAITING',
              wait_type: 'FOLLOW_UP',
              sent_at: preservedSent,
              followup_due_at: nextDueIso,
              nudge_count: nextNudge,
              updated_at: nowIso,
            }
          : w,
      ),
      tasks: linkedTaskId
        ? prev.tasks.map((tk) =>
            tk.id === linkedTaskId
              ? {
                  ...tk,
                  wait_type: 'FOLLOW_UP',
                  sent_at: preservedSent,
                  followup_due_at: nextDueIso,
                  nudge_count: nextNudge,
                  updated_at: nowIso,
                }
              : tk,
          )
        : prev.tasks,
    }));
    setNowMs(now);

    if (item.source === 'Tasks' && linkedTask) {
      const nextMeta: WaitingMetadata = {
        ...extractTaskWaitingMetadata(linkedTask),
        wait_type: 'FOLLOW_UP',
        sent_at: preservedSent,
        followup_due_at: nextDueIso,
        nudge_count: nextNudge,
        ...(item.thread_ref ? { thread_ref: item.thread_ref } : {}),
        ...(item.recipient_lang ? { recipient_lang: item.recipient_lang } : {}),
        ...(item.recipient ? { recipient: item.recipient } : {}),
      };
      void mutate('UPDATE_KIT', {
        task_id: linkedTask.id,
        kit_json: serializeKitJson(linkedTask.kit_fields, linkedTask.kit_shape, nextMeta),
        sent_at: preservedSent,
        followup_due_at: nextDueIso,
        nudge_count: nextNudge,
      });
    } else {
      void mutate('NUDGE_WAITING', {
        thread_id: item.thread_ref || item.id,
        id: item.id,
        task_id: item.task_id ?? '',
        wait_type: 'FOLLOW_UP',
        sent_at: preservedSent,
        followup_due_at: nextDueIso,
        nudge_count: nextNudge,
        status: 'WAITING',
        updated_at: nowIso,
      });
    }

    showToast(t('waiting.nudgedToast', { count: nextNudge }));
  };

  const handleResolveWaiting = (item: WaitingForItem) => {
    const nowIso = new Date().toISOString();
    const linkedTaskId = item.task_id ?? (item.source === 'Tasks' ? item.id : undefined);
    const subjectNote = getWaitingDisplaySubject(item, lang);
    const logNote = item.recipient ? `${item.recipient}: ${subjectNote}` : subjectNote;

    commitSnapshot((prev) => ({
      ...prev,
      waitingFor: prev.waitingFor.map((w) =>
        w.id === item.id || (Boolean(item.thread_ref) && w.thread_ref === item.thread_ref)
          ? { ...w, status: 'RESOLVED', updated_at: nowIso }
          : w,
      ),
      tasks: linkedTaskId
        ? prev.tasks.map((tk) =>
            tk.id === linkedTaskId ? { ...tk, status: 'DONE', updated_at: nowIso } : tk,
          )
        : prev.tasks,
    }));

    if (item.source === 'Tasks' && linkedTaskId) {
      void mutate('COMPLETE_TASK', { task_id: linkedTaskId });
    } else {
      void (async () => {
        await mutate('RESOLVE_WAITING', {
          thread_id: item.thread_ref || item.id,
          id: item.id,
          task_id: item.task_id ?? '',
          status: 'RESOLVED',
          updated_at: nowIso,
          resolved_at: nowIso,
        });
        if (linkedTaskId) {
          await mutate('COMPLETE_TASK', { task_id: linkedTaskId });
        }
      })();
    }

    handleLogWellness(
      'COMPLETION',
      item.qual_tag || 'Peace Protected',
      2,
      logNote,
      linkedTaskId || item.id,
    );
    showToast(t('waiting.resolvedToast'));
  };

  const handleUpdateKit = (task: TaskItem, fields: KitField[]) => {
    const waitingMeta = extractTaskWaitingMetadata(task);
    commitSnapshot((prev) => ({
      ...prev,
      tasks: prev.tasks.map((tk) =>
        tk.id === task.id ? { ...tk, kit_fields: fields, updated_at: new Date().toISOString() } : tk,
      ),
    }));
    void mutate('UPDATE_KIT', {
      task_id: task.id,
      kit_json: serializeKitJson(fields, task.kit_shape, waitingMeta),
    });
  };

  const handleSimplifyProject = (project: ProjectItem, taskId: string) => {
    if (project.status === 'SIMPLIFIED') return;
    commitSnapshot((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.code === project.code ? { ...p, status: 'SIMPLIFIED', active_task_id: taskId } : p,
      ),
    }));
    void mutate('SIMPLIFY_PROJECT', {
      project_code: project.code,
      active_task_id: taskId,
      status: 'SIMPLIFIED',
    });

    const todayStr = getRomeDateKey(nowMs);
    const note = `${getProjectTitle(project, 'EN')} → 1 Task`;
    const idDayKey = `simplify:id:${todayStr}::${project.code.trim().toLowerCase()}`;
    const noteDayKey = `simplify:note:${todayStr}::${normalizeSimplifyNote(note)}`;
    if (
      !recentDailyLogKeysRef.current.has(idDayKey) &&
      !recentDailyLogKeysRef.current.has(noteDayKey) &&
      !hasSimplifyLogForDay(snapshot?.wellnessLog ?? [], project.code, note, todayStr)
    ) {
      recentDailyLogKeysRef.current.add(idDayKey);
      recentDailyLogKeysRef.current.add(noteDayKey);
      handleLogWellness('SIMPLIFY', 'Peace Protected', 3, note, project.code);
    }
  };

  const handleActivateProject = (projectCode: string, deactivateCode?: string) => {
    const gate = evaluateCoreGate(snapshot?.autopilot ?? [], nowMs, prefsRef.current.coreGateOverrideDate);
    if (!gate.unlocked) {
      showToast(t('coreGate.lockedToast'));
      setActiveTab('autopilot');
      return;
    }
    commitSnapshot((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.code === projectCode) return { ...p, status: 'ACTIVE' };
        if (deactivateCode && p.code === deactivateCode) return { ...p, status: 'PARKED' };
        return p;
      }),
    }));
    void mutate('ACTIVATE_PROJECT', {
      project_code: projectCode,
      ...(deactivateCode ? { deactivate_code: deactivateCode } : {}),
    });
  };

  const handleUpdateAutopilot = (
    item: AutopilotItem,
    nextStatus: string,
    options?: { fromUndo?: boolean },
  ) => {
    const latestItem =
      snapshotRef.current?.autopilot.find((a) => a.id === item.id) ?? item;
    const prevNum = parseAutopilotCounter(latestItem.status_value) ?? 0;
    const nextNum = Math.max(0, parseAutopilotCounter(nextStatus) ?? 0);
    const cleanNextStatus = String(nextNum);
    const todayStr = getRomeDateKey(Date.now());
    const apKey = `autopilot:${todayStr}::${latestItem.id.trim().toLowerCase()}`;
    const shouldRevoke = shouldRevokeAutopilotWellnessLog(
      latestItem,
      latestItem.status_value,
      cleanNextStatus,
    );

    commitSnapshot((prev) => {
      const nextAutopilot = prev.autopilot.map((a) =>
        a.id === latestItem.id ? { ...a, status_value: cleanNextStatus } : a,
      );
      const nextWellnessLog = shouldRevoke
        ? revokeAutopilotLogForDay(prev.wellnessLog, latestItem.id, todayStr).nextLog
        : prev.wellnessLog;
      return {
        ...prev,
        autopilot: nextAutopilot,
        wellnessLog: nextWellnessLog,
      };
    });

    if (shouldRevoke) {
      recentDailyLogKeysRef.current.delete(apKey);
    }

    void mutate(
      'UPDATE_AUTOPILOT',
      buildUpdateAutopilotPayload(latestItem.id, {
        status_value: cleanNextStatus,
        ...(shouldRevoke ? { revoke_wellness_log: true, revoke_date: todayStr } : {}),
      }),
    );

    if (nextNum > prevNum) {
      let loggedCare = false;
      if (
        isDailyCareAutopilotItem(latestItem) &&
        isAutopilotTargetReached(cleanNextStatus, latestItem.target_value)
      ) {
        if (
          !recentDailyLogKeysRef.current.has(apKey) &&
          !hasAutopilotLogForDay(snapshotRef.current?.wellnessLog ?? [], latestItem.id, todayStr)
        ) {
          recentDailyLogKeysRef.current.add(apKey);
          handleLogWellness(
            'AUTOPILOT',
            'Peace Protected',
            1,
            getAutopilotTitle(latestItem, 'EN'),
            latestItem.id,
          );
          loggedCare = true;
        }
      }

      const targetNum = Math.max(1, parseAutopilotCounter(latestItem.target_value) ?? 1);
      showToast(
        loggedCare
          ? t('autopilot.careLoggedToast')
          : t('autopilot.incrementedToast', { current: nextNum, target: targetNum }),
        {
          durationMs: 5000,
          actionLabel: t('common.undo'),
          onAction: () => {
            const cur =
              snapshotRef.current?.autopilot.find((a) => a.id === latestItem.id) ?? {
                ...latestItem,
                status_value: cleanNextStatus,
              };
            const dec = clampAutopilotStep(cur.status_value, -1);
            handleUpdateAutopilot(cur, String(dec), { fromUndo: true });
          },
        },
      );
    } else if (options?.fromUndo) {
      showToast(t('autopilot.undoneToast'));
    }
  };

  const handleCompleteDueAutopilot = (item: AutopilotItem) => {
    const { patch, retired } = computeDueAutopilotCompletion(item, nowMs);
    commitSnapshot((prev) => ({
      ...prev,
      autopilot: prev.autopilot.map((a) => (a.id === item.id ? { ...a, ...patch } : a)),
    }));
    void mutate('UPDATE_AUTOPILOT', buildUpdateAutopilotPayload(item.id, patch));

    const todayStr = getRomeDateKey(nowMs);
    const apKey = `autopilot:${todayStr}::${item.id.trim().toLowerCase()}`;
    if (
      !recentDailyLogKeysRef.current.has(apKey) &&
      !hasAutopilotLogForDay(snapshot?.wellnessLog ?? [], item.id, todayStr)
    ) {
      recentDailyLogKeysRef.current.add(apKey);
      handleLogWellness('AUTOPILOT', 'Peace Protected', 1, getAutopilotTitle(item, 'EN'), item.id);
    }

    if (retired) {
      showToast(t('autopilot.dueRetiredToast'));
    } else if (patch.next_due_date) {
      showToast(t('autopilot.dueCompletedToast', { date: patch.next_due_date }));
    } else {
      showToast(t('autopilot.careLoggedToast'));
    }
  };

  const handleReopenCompleted = (item: CompletedHistoryItem) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const targetTaskId = item.taskId?.trim() ?? '';
    const isRealTaskId = Boolean(targetTaskId) && targetTaskId.toUpperCase() !== 'MANUAL';
    const normTaskId = targetTaskId.toLowerCase();

    commitSnapshot((prev) => {
      const nextTasks =
        item.canReopenTask && isRealTaskId
          ? prev.tasks.map((tk) =>
              tk.id.trim().toLowerCase() === normTaskId
                ? { ...tk, status: 'ACTIVE' as const, updated_at: nowIso }
                : tk,
            )
          : prev.tasks;

      let nextWellnessLog = prev.wellnessLog;
      if (isRealTaskId) {
        nextWellnessLog = prev.wellnessLog.filter(
          (w) =>
            !(
              isWellnessCompletionEntry(w) &&
              w.task_id.trim().toLowerCase() === normTaskId
            ),
        );
      } else {
        const targetDate = item.rawLogDate ?? '';
        const targetNotes = item.rawLogNotes ?? '';
        let removeIdx = -1;
        for (let i = prev.wellnessLog.length - 1; i >= 0; i -= 1) {
          const w = prev.wellnessLog[i];
          if (
            isWellnessCompletionEntry(w) &&
            w.date === targetDate &&
            w.notes === targetNotes
          ) {
            removeIdx = i;
            break;
          }
        }
        if (removeIdx !== -1) {
          nextWellnessLog = prev.wellnessLog.filter((_, idx) => idx !== removeIdx);
        }
      }

      return {
        ...prev,
        tasks: nextTasks,
        wellnessLog: nextWellnessLog,
      };
    });

    setNowMs(now);
    void mutate('REOPEN_TASK', {
      task_id: item.taskId ?? '',
      completed_at: item.completedAt,
      date: item.rawLogDate ?? '',
      notes: item.rawLogNotes ?? '',
      title: item.titleEn,
    });
    showToast(item.canReopenTask ? t('completed.reopenedToast') : t('completed.undoneToast'));
  };

  const activeSnap = snapshot ?? createEmptySnapshot();
  const activeBrainParkItems = useMemo(
    () => getActiveBrainParkItems(activeSnap.brainPark),
    [activeSnap.brainPark],
  );
  const activeWaiting = useMemo(
    () => getActiveWaitingItems(activeSnap, nowMs),
    [activeSnap, nowMs],
  );
  const waitingCounts = useMemo(
    () => getActionableWaitingCounts(activeWaiting),
    [activeWaiting],
  );
  const openWaitingDrawer = useCallback(
    (preferredTab?: WaitingType) => {
      const nextTab: WaitingType =
        preferredTab ??
        (waitingCounts.repliedCount > 0 || waitingCounts.due72hCount > 0
          ? 'FOLLOW_UP'
          : waitingCounts.dateReadyCount > 0
            ? 'WAITING_DATE'
            : waitingCounts.followUpCount > 0
              ? 'FOLLOW_UP'
              : 'WAITING_DATE');
      setWaitingTab(nextTab);
      setWaitingTabSeq((n) => n + 1);
      setWaitingOpen(true);
    },
    [waitingCounts],
  );
  const completedHistory = useMemo(
    () => getCompletedHistory(activeSnap, nowMs),
    [activeSnap, nowMs],
  );
  const liveFairMeter = useMemo(
    () => computeTodayFairMeter(activeSnap, completedHistory, prefs.fairMeterWeights, nowMs),
    [activeSnap, completedHistory, prefs.fairMeterWeights, nowMs],
  );
  const dailyFairMeterSeries = useMemo(
    () =>
      buildDailyFairMeterSeries(
        activeSnap,
        completedHistory,
        prefs.fairMeterWeights,
        nowMs,
        liveFairMeter,
      ),
    [activeSnap, completedHistory, prefs.fairMeterWeights, nowMs, liveFairMeter],
  );
  const coreGate = useMemo(
    () => evaluateCoreGate(activeSnap.autopilot, nowMs, prefs.coreGateOverrideDate),
    [activeSnap.autopilot, nowMs, prefs.coreGateOverrideDate],
  );

  // Debounced auto-upsert of Today's FAIR_METER_DAY snapshot whenever live points change.
  useEffect(() => {
    if (!snapshot) return;
    const { dateKey, points } = liveFairMeter;
    if (!dateKey) return;
    const existingSaved = extractDailyFairMeterSnapshots(snapshot.wellnessLog).get(dateKey);
    if (existingSaved === points) return;
    if (existingSaved === undefined && points === 0) return;

    const sig = `${dateKey}:${points}`;
    if (lastUpsertedMeterRef.current === sig) return;

    const timerId = window.setTimeout(() => {
      const weekLabel = getRomeIsoWeekLabel(dateKey);
      lastUpsertedMeterRef.current = sig;
      commitSnapshot((prev) => ({
        ...prev,
        wellnessLog: upsertDailyFairMeterInLog(prev.wellnessLog, dateKey, points, weekLabel),
      }));
      void mutate('UPSERT_DAILY_FAIR_METER', buildUpsertDailyFairMeterPayload(dateKey, points, weekLabel));
    }, 1000);

    return () => window.clearTimeout(timerId);
  }, [snapshot, liveFairMeter, commitSnapshot, mutate]);

  const handleLogRestAction = () => {
    const logged = handleLogWellness('REST', 'Peace Protected', 2, 'Zero-penalty rest');
    showToast(logged ? t('wellness.restLogged') : t('wellness.alreadyLoggedRecently'));
  };

  const handleLogFunAction = () => {
    const logged = handleLogWellness('FULFILLMENT', 'Fulfillment Lived', 2, t('focus.funTitle'));
    showToast(logged ? t('focus.funLogged') : t('wellness.alreadyLoggedRecently'));
  };

  const handlePlugDrainAction = (task: TaskItem) => {
    setPinnedTaskId(task.id);
    setOpenKitTaskId(task.id);
    setActiveTab('execute');
  };

  // Show Unlock Vault when neither live credentials nor demo mode are active
  if (!creds && !demoMode) {
    return (
      <UnlockVault
        onUnlock={handleUnlock}
        onDemo={handleStartDemo}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />
    );
  }

  return (
    <div className="min-h-screen bg-canvas dark:bg-slate-950 text-ink dark:text-slate-100 flex flex-col">
      {/* Pinned Top Chrome */}
      <div className="sticky top-0 z-20">
        <Header
          syncState={demoMode ? 'demo' : syncState}
          queuedCount={queuedCount}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
          onRefresh={() => {
            if (creds && !demoMode) void syncWithSheet(creds);
          }}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        {demoMode && (
          <div className="w-full bg-indigosoft-bg dark:bg-indigo-950/50 border-b border-indigosoft-border dark:border-indigo-800/60 px-3 py-1.5">
            <div className="max-w-lg mx-auto flex items-center justify-between gap-2 text-[11px] font-semibold text-indigosoft-text dark:text-indigo-200">
              <span className="truncate">{t('sync.demoBanner')}</span>
              <button
                type="button"
                onClick={handleLockClear}
                className="px-2.5 py-1 rounded-lg bg-surface dark:bg-slate-900 border border-indigosoft-border dark:border-indigo-700 text-[10px] font-bold shrink-0"
              >
                {t('sync.demoConnect')}
              </button>
            </div>
          </div>
        )}
        <BrainParkBar
          parkedCount={activeBrainParkItems.length}
          waitCount={waitingCounts.totalCount}
          waitDueCount={waitingCounts.due72hCount}
          waitRepliedCount={waitingCounts.repliedCount}
          waitDateReadyCount={waitingCounts.dateReadyCount}
          onCapture={handleBrainPark}
          onOpenDrawer={() => setBrainParkOpen(true)}
          onOpenWaiting={() => openWaitingDrawer()}
          onToast={showToast}
        />
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-3 pt-4 safe-pb">
        {activeTab === 'wellness' && (
          <WellnessView
            snapshot={activeSnap}
            completedHistory={completedHistory}
            waiting={activeWaiting}
            rawEnergyPct={prefs.rawEnergyPct}
            liveFairMeter={liveFairMeter}
            dailyFairMeterSeries={dailyFairMeterSeries}
            nowMs={nowMs}
            completedCount={completedHistory.windowToday.length}
            isDark={isDark}
            onOpenCompleted={(win) => {
              setCompletedWindow(win);
              setCompletedOpen(true);
            }}
            onOpenTile={setActiveTileDrawer}
            onOpenWaitingTab={(tab) => openWaitingDrawer(tab)}
            onLogRest={handleLogRestAction}
            onPlugDrain={handlePlugDrainAction}
          />
        )}

        {activeTab === 'autopilot' && (
          <AutopilotView
            snapshot={activeSnap}
            coreGate={coreGate}
            nowMs={nowMs}
            onUpdateAutopilot={handleUpdateAutopilot}
            onCompleteDueAutopilot={handleCompleteDueAutopilot}
          />
        )}

        {activeTab === 'gatekeeper' && (
          <GatekeeperView
            snapshot={activeSnap}
            coreGate={coreGate}
            isDark={isDark}
            onGoToCore={() => setActiveTab('autopilot')}
            onSimplifyProject={handleSimplifyProject}
            onActivateProject={handleActivateProject}
            onToast={showToast}
          />
        )}

        {activeTab === 'execute' && (
          <ExecuteNowView
            snapshot={activeSnap}
            prefs={prefs}
            coreGate={coreGate}
            pinnedTaskId={pinnedTaskId}
            openKitTaskId={openKitTaskId}
            waitCount={waitingCounts.totalCount}
            waitDueCount={waitingCounts.due72hCount}
            waitRepliedCount={waitingCounts.repliedCount}
            waitDateReadyCount={waitingCounts.dateReadyCount}
            isDark={isDark}
            onGoToCore={() => setActiveTab('autopilot')}
            onUpdatePrefs={onUpdatePrefs}
            onPinTask={setPinnedTaskId}
            onCompleteTask={handleCompleteTask}
            onWaitTask={handleWaitTask}
            onUpdateKit={handleUpdateKit}
            onOpenWaiting={() => openWaitingDrawer()}
            onToast={showToast}
          />
        )}

        {activeTab === 'focus' && (
          <FocusCalmView
            snapshot={activeSnap}
            prefs={prefs}
            onUpdatePrefs={onUpdatePrefs}
            onLogWellness={(type, tag, pts, notes) => handleLogWellness(type, tag, pts, notes)}
            onJumpToELow={() => {
              onUpdatePrefs({ rawEnergyPct: 25 });
              setActiveTab('execute');
            }}
            onToast={showToast}
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        coreGateUnlocked={coreGate.unlocked}
        onSelect={setActiveTab}
      />

      {/* Evening Brake Cooldown Overlay */}
      {prefs.eveningBrakeEnabled && (
        <div className="fixed inset-0 z-40 bg-[#1B2430]/95 backdrop-blur-md flex items-center justify-center p-6 text-center text-white">
          <div className="max-w-xs space-y-4">
            <div className="w-16 h-16 rounded-full bg-white/10 mx-auto flex items-center justify-center">
              <Moon className="w-8 h-8 text-indigosoft-border" />
            </div>
            <h2 className="text-xl font-extrabold">{t('focus.brakeOverlayTitle')}</h2>
            <p className="text-sm text-white/80 leading-relaxed">{t('focus.brakeOverlayBody')}</p>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ eveningBrakeEnabled: false })}
              className="w-full min-h-[48px] rounded-2xl bg-white/15 border border-white/25 text-white text-xs font-bold"
            >
              {t('focus.brakeOverlayUnlock')}
            </button>
          </div>
        </div>
      )}

      {/* Global Search Drawer */}
      <SearchDrawer
        open={searchOpen}
        snapshot={activeSnap}
        completedHistory={completedHistory}
        activeWaiting={activeWaiting}
        activeBrainPark={activeBrainParkItems}
        rawEnergyPct={prefs.rawEnergyPct}
        pinnedTaskId={pinnedTaskId}
        onClose={() => setSearchOpen(false)}
        onJumpToTask={handlePlugDrainAction}
        onOpenWaiting={(tab) => openWaitingDrawer(tab)}
        onOpenGatekeeper={() => setActiveTab('gatekeeper')}
        onOpenAutopilot={() => setActiveTab('autopilot')}
        onReopenCompleted={handleReopenCompleted}
        onToast={showToast}
      />

      {/* Brain Park Drawer */}
      <BrainParkDrawer
        open={brainParkOpen}
        items={activeBrainParkItems}
        onClose={() => setBrainParkOpen(false)}
        onEditItem={handleEditBrainPark}
        onDeleteItem={handleDeleteBrainPark}
        onToast={showToast}
      />

      {/* Waiting For & Follow-Up Drawer */}
      <WaitingForDrawer
        open={waitingOpen}
        initialTab={waitingTab}
        tabSelectSeq={waitingTabSeq}
        followUps={activeWaiting.followUps}
        waitingByDate={activeWaiting.waitingByDate}
        nowMs={nowMs}
        onClose={() => setWaitingOpen(false)}
        onNudge={handleNudgeWaiting}
        onGotReply={handleResolveWaiting}
        onActivateWaiting={handleActivateWaiting}
        onUpdateWaitingDate={handleUpdateWaitingDate}
        onToast={showToast}
      />

      {/* Completed History Drawer */}
      <CompletedDrawer
        open={completedOpen}
        initialWindow={completedWindow}
        resetSeq={windowResetSeq}
        history={completedHistory}
        nowMs={nowMs}
        onClose={() => setCompletedOpen(false)}
        onReopen={handleReopenCompleted}
      />

      {/* Wellness Tile Breakdown Drawer */}
      <WellnessTileDrawer
        tile={activeTileDrawer}
        snapshot={activeSnap}
        completedHistory={completedHistory}
        waiting={activeWaiting}
        rawEnergyPct={prefs.rawEnergyPct}
        nowMs={nowMs}
        coreGateUnlocked={coreGate.unlocked}
        onClose={() => setActiveTileDrawer(null)}
        onPlugDrain={handlePlugDrainAction}
        onSimplifyProject={handleSimplifyProject}
        onActivateProject={handleActivateProject}
        onLogRest={handleLogRestAction}
        onLogFun={handleLogFunAction}
        onOpenGatekeeper={() => setActiveTab('gatekeeper')}
        onOpenFocus={() => setActiveTab('focus')}
        onOpenWaitingTab={(tab) => openWaitingDrawer(tab)}
        onToast={showToast}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        creds={demoMode ? null : creds}
        syncState={demoMode ? 'demo' : syncState}
        prefs={prefs}
        nowMs={nowMs}
        completedCount={completedHistory.windowToday.length}
        onOpenCompleted={() => {
          setSettingsOpen(false);
          setCompletedWindow('today');
          setCompletedOpen(true);
        }}
        onUpdatePrefs={onUpdatePrefs}
        onSyncNow={() => {
          if (creds && !demoMode) void syncWithSheet(creds);
        }}
        onLockClear={handleLockClear}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-[84px] z-50 flex items-center gap-2.5 pl-4 pr-2.5 py-2 rounded-full bg-ink text-white dark:bg-slate-800 dark:text-slate-100 dark:border dark:border-slate-700 text-xs font-bold shadow-lg max-w-[calc(100vw-24px)]"
        >
          <span className={toast.actionLabel ? 'truncate' : 'truncate pr-1.5'}>
            {toast.message}
          </span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onAction;
                dismissToast();
                fn?.();
              }}
              className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 dark:bg-teal-500/25 dark:hover:bg-teal-500/35 text-tealsoft-bg dark:text-teal-200 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}

      {/* Screen-reader lang sync */}
      <span className="sr-only">{lang}</span>
    </div>
  );
};

function createEmptySnapshot(): KineticSnapshot {
  return {
    timestamp: new Date().toISOString(),
    tasks: [],
    waitingFor: [],
    projects: [],
    autopilot: [],
    wellnessLog: [],
    priceWatch: [],
    brainPark: [],
    configRadar: [],
    radar: { upcoming_events: [], holidays: [], birthdays: [], visitor_flag: false },
    gmailReplies: [],
  };
}

export const App: React.FC = () => {
  const [prefs, setPrefs] = useState<LocalPrefs>(() => loadLocalPrefs());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    applyThemeToDocument(prefs.themeMode, systemPrefersDark);
  }, [prefs.themeMode, systemPrefersDark]);

  const handleUpdatePrefs = useCallback((patch: Partial<LocalPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const isDark = resolveEffectiveTheme(prefs.themeMode, systemPrefersDark) === 'dark';

  const handleToggleTheme = useCallback(() => {
    setPrefs((prev) => {
      const nextTheme = getNextQuickToggleTheme(prev.themeMode, systemPrefersDark);
      const next = { ...prev, themeMode: nextTheme };
      saveLocalPrefs(next);
      return next;
    });
  }, [systemPrefersDark]);

  return (
    <I18nProvider
      lang={prefs.activeLang}
      setLang={(activeLang) => handleUpdatePrefs({ activeLang })}
    >
      <CockpitShell
        prefs={prefs}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        onUpdatePrefs={handleUpdatePrefs}
      />
    </I18nProvider>
  );
};

export default App;
