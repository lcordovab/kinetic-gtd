import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Lock,
  MessageSquare,
  Minimize2,
  Shield,
  Users,
  X,
  ArrowRightLeft,
} from 'lucide-react';
import type { CoreGateEvaluation, KineticSnapshot, ProjectItem } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  getAutopilotTitle,
  getConfigValue,
  getProjectNextAction,
  getProjectOutcome,
  getProjectTitle,
  getTaskTitle,
  isAutopilotProjectStatus,
} from '../lib/sheetsApi';
import { copyText } from '../lib/clipboard';

interface GatekeeperViewProps {
  snapshot: KineticSnapshot;
  coreGate: CoreGateEvaluation;
  isDark?: boolean;
  onGoToCore: () => void;
  onSimplifyProject: (project: ProjectItem, taskId: string) => void;
  onActivateProject: (projectCode: string, deactivateCode?: string) => void;
  onToast: (msg: string) => void;
}

export const GatekeeperView: React.FC<GatekeeperViewProps> = ({
  snapshot,
  coreGate,
  isDark = false,
  onGoToCore,
  onSimplifyProject,
  onActivateProject,
  onToast,
}) => {
  const { lang, t } = useI18n();
  const projectCap = Number(getConfigValue(snapshot.configRadar, 'project_cap', '3')) || 3;
  const capacityCapPct = Number(getConfigValue(snapshot.configRadar, 'dfa_capacity_pct', '30')) || 30;

  const activeProjects = snapshot.projects.filter((p) => p.status === 'ACTIVE');
  const parkedProjects = snapshot.projects.filter((p) => p.status === 'PARKED');
  const simplifiedProjects = snapshot.projects.filter((p) => p.status === 'SIMPLIFIED');
  const autopilotProjects = snapshot.projects.filter((p) => isAutopilotProjectStatus(p.status));

  const [confirmSimplifyCode, setConfirmSimplifyCode] = useState<string | null>(null);
  const [swapTarget, setSwapTarget] = useState<ProjectItem | null>(null);
  const [selectedPause, setSelectedPause] = useState<string>('');
  const [currentLoadPct, setCurrentLoadPct] = useState(25);
  const [delChecks, setDelChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);

  const [reqText, setReqText] = useState('');
  const [tradeText, setTradeText] = useState('');
  const [tone, setTone] = useState<'warm' | 'direct' | 'exec'>('warm');

  useEffect(() => {
    if (!coreGate.unlocked && swapTarget) {
      setSwapTarget(null);
    }
  }, [coreGate.unlocked, swapTarget]);

  const handleActivateClick = (proj: ProjectItem) => {
    if (!coreGate.unlocked) return;
    if (activeProjects.length >= projectCap) {
      setSwapTarget(proj);
      setSelectedPause(activeProjects[0]?.code ?? '');
    } else {
      onActivateProject(proj.code);
      onToast(t('gatekeeper.swappedToast'));
    }
  };

  const confirmSwap = () => {
    if (!coreGate.unlocked || !swapTarget || !selectedPause) return;
    onActivateProject(swapTarget.code, selectedPause);
    setSwapTarget(null);
    onToast(t('gatekeeper.swappedToast'));
  };

  const windowLabel =
    coreGate.window === 'morning'
      ? t('coreGate.windowMorning')
      : coreGate.window === 'midday'
        ? t('coreGate.windowMidday')
        : t('coreGate.windowEvening');

  const scriptKey =
    tone === 'warm'
      ? 'gatekeeper.scriptTemplateWarm'
      : tone === 'direct'
        ? 'gatekeeper.scriptTemplateDirect'
        : 'gatekeeper.scriptTemplateExec';

  const generatedScript = t(scriptKey, {
    req: reqText.trim() || t('gatekeeper.scriptDefaultReq'),
    trade: tradeText.trim() || t('gatekeeper.scriptDefaultTrade'),
  });

  const handleCopyScript = async () => {
    const ok = await copyText(generatedScript);
    if (ok) onToast(t('common.copied'));
  };

  const overCap = currentLoadPct > capacityCapPct;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink dark:text-slate-100 tracking-tight">
          {t('gatekeeper.title')}
        </h1>
        <p className="text-xs text-ink-muted dark:text-slate-400">{t('gatekeeper.subtitle')}</p>
      </div>

      {/* Firm Core Gate Lock Panel */}
      {!coreGate.unlocked && (
        <section className="rounded-3xl bg-amberwarm-bg dark:bg-amber-950/45 border border-amberwarm-border dark:border-amber-800/60 p-4 space-y-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amberwarm-text dark:text-amber-300 min-w-0">
              <Lock className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-extrabold leading-snug">
                {t('coreGate.gatekeeperLockedTitle')}
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-bold shrink-0">
              {windowLabel}
            </span>
          </div>
          <p className="text-xs text-amberwarm-text/90 dark:text-amber-200/85 leading-relaxed">
            {t('coreGate.gatekeeperLockedBody', { window: windowLabel })}
          </p>
          <ul className="space-y-1.5">
            {coreGate.missingItems.map((req) => (
              <li
                key={req.item.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-surface/90 dark:bg-slate-900/90 border border-amberwarm-border/70 dark:border-amber-800/50 px-3 py-2 text-xs"
              >
                <span className="font-bold text-ink dark:text-slate-100 truncate">
                  {getAutopilotTitle(req.item, lang)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg dark:bg-amber-950/60 border border-amberwarm-border dark:border-amber-800/60 text-amberwarm-text dark:text-amber-300 text-[10px] font-extrabold tabular-nums shrink-0">
                  {req.current}/{req.required}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onGoToCore}
            className="w-full min-h-[46px] rounded-2xl bg-accent hover:bg-accent-hover dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <span>{t('coreGate.goToCoreBtn')}</span>
          </button>
        </section>
      )}

      {/* 3-Project Cap Bar */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
            <Shield className="w-4 h-4 text-accent dark:text-teal-400" />
            <span>{t('gatekeeper.capLabel')}</span>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              activeProjects.length <= projectCap
                ? 'bg-sage-bg border-sage-border text-sage-text dark:bg-emerald-950/50 dark:border-emerald-800/60 dark:text-emerald-300'
                : 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text dark:bg-amber-950/50 dark:border-amber-800/60 dark:text-amber-300'
            }`}
          >
            {t('gatekeeper.capStatus', { active: activeProjects.length, cap: projectCap })}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: projectCap }).map((_, i) => (
            <div
              key={i}
              className={`h-2.5 rounded-full ${
                i < activeProjects.length ? 'bg-accent dark:bg-teal-500' : 'bg-hairline dark:bg-slate-800'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Active Projects */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted dark:text-slate-400 px-1">
          {t('gatekeeper.activeSection')}
        </h2>
        {activeProjects.map((proj) => {
          const linkedTask =
            snapshot.tasks.find((tk) => tk.id === proj.active_task_id) ||
            snapshot.tasks.find((tk) => tk.project_code === proj.code && tk.status === 'ACTIVE');
          return (
            <div
              key={proj.code}
              className="rounded-3xl bg-surface dark:bg-slate-900 border border-sage-border dark:border-emerald-800/60 shadow-sm p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-sage-text dark:text-emerald-400">
                    {proj.domain} · {proj.code}
                  </div>
                  <h3 className="text-sm font-extrabold text-ink dark:text-slate-100 leading-snug">
                    {getProjectTitle(proj, lang)}
                  </h3>
                </div>
              </div>
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                <span className="font-bold text-ink dark:text-slate-200">
                  {t('gatekeeper.outcomeLabel')}:{' '}
                </span>
                {getProjectOutcome(proj, lang)}
              </p>
              <div className="rounded-2xl bg-canvas dark:bg-slate-800/65 border border-hairline dark:border-slate-700 p-2.5 text-xs">
                <div className="text-[10px] font-bold text-ink-soft dark:text-slate-400 uppercase">
                  {t('gatekeeper.nextStepLabel')}
                </div>
                <div className="font-semibold text-ink dark:text-slate-100 mt-0.5">
                  {linkedTask
                    ? getTaskTitle(linkedTask, lang)
                    : getProjectNextAction(proj, lang) || t('gatekeeper.noNextStep')}
                </div>
              </div>
              {confirmSimplifyCode === proj.code ? (
                <div className="rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-tealsoft-text dark:text-teal-200 leading-snug">
                    {t('gatekeeper.simplifyConfirmPrompt')}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmSimplifyCode(null)}
                      className="min-h-[40px] rounded-xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink-muted dark:text-slate-300"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSimplifyProject(proj, linkedTask?.id ?? proj.active_task_id ?? 'NONE');
                        setConfirmSimplifyCode(null);
                        onToast(t('gatekeeper.simplifyDone'));
                      }}
                      className="min-h-[40px] rounded-xl bg-accent dark:bg-teal-600 text-white text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('gatekeeper.simplifyConfirmBtn')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmSimplifyCode(proj.code)}
                  className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Minimize2 className="w-4 h-4" />
                  {t('gatekeeper.simplifyBtn')}
                </button>
              )}
            </div>
          );
        })}
      </section>

      {/* Parked Projects */}
      {parkedProjects.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted dark:text-slate-400 px-1">
            {t('gatekeeper.parkedSection')}
          </h2>
          {parkedProjects.map((proj) => (
            <div
              key={proj.code}
              className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 p-4 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-ink-soft dark:text-slate-400 uppercase">
                  {proj.domain} · {proj.code}
                </div>
                <div className="text-sm font-bold text-ink dark:text-slate-100">
                  {getProjectTitle(proj, lang)}
                </div>
                <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5 leading-snug">
                  {getProjectOutcome(proj, lang)}
                </p>
              </div>
              <button
                type="button"
                disabled={!coreGate.unlocked}
                onClick={() => handleActivateClick(proj)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold shrink-0 inline-flex items-center gap-1 ${
                  coreGate.unlocked
                    ? 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-accent dark:text-teal-400'
                    : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-soft dark:text-slate-500 opacity-60 cursor-not-allowed'
                }`}
              >
                {!coreGate.unlocked && <Lock className="w-3.5 h-3.5 shrink-0" />}
                <span>{t('gatekeeper.activateBtn')}</span>
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Simplified Projects */}
      {simplifiedProjects.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted dark:text-slate-400 px-1">
            {t('gatekeeper.simplifiedSection')}
          </h2>
          {simplifiedProjects.map((proj) => (
            <div
              key={proj.code}
              className="rounded-2xl bg-tealsoft-bg/60 dark:bg-teal-950/40 border border-tealsoft-border dark:border-teal-800/60 p-3.5"
            >
              <div className="text-xs font-bold text-tealsoft-text dark:text-teal-200">
                {getProjectTitle(proj, lang)}
              </div>
              <div className="text-[11px] text-tealsoft-text/85 dark:text-teal-300/80 mt-0.5">
                {getProjectNextAction(proj, lang) || proj.scratchpad_notes}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Graduated / Running on Autopilot Projects (outside 3-Project Cap) */}
      {autopilotProjects.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted dark:text-slate-400 px-1">
            {t('gatekeeper.autopilotSection')}
          </h2>
          {autopilotProjects.map((proj) => {
            const sub =
              getProjectNextAction(proj, lang) ||
              proj.scratchpad_notes ||
              getProjectOutcome(proj, lang);
            return (
              <div
                key={proj.code}
                className="rounded-2xl bg-sage-bg/50 dark:bg-emerald-950/35 border border-sage-border dark:border-emerald-800/60 p-3.5 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold text-sage-text dark:text-emerald-400 uppercase">
                    {proj.domain} · {proj.code}
                  </div>
                  <div className="text-xs font-bold text-ink dark:text-slate-100">
                    {getProjectTitle(proj, lang)}
                  </div>
                  {sub && (
                    <div className="text-[11px] text-ink-muted dark:text-slate-400 mt-0.5 leading-snug">
                      {sub}
                    </div>
                  )}
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface dark:bg-slate-900 border border-sage-border dark:border-emerald-800/60 text-sage-text dark:text-emerald-300 text-[10px] font-bold">
                  {t('wellnessBreakdown.autopilotProjectBadge')}
                </span>
              </div>
            );
          })}
        </section>
      )}

      {/* 30% Capacity Guard */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-ink dark:text-slate-100">
            {t('gatekeeper.capacityTitle')}
          </h2>
          <span className="text-[11px] font-bold text-ink-muted dark:text-slate-400 tabular-nums">
            {t('gatekeeper.capacityTarget', { pct: capacityCapPct })}
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-hairline dark:bg-slate-800 overflow-hidden relative">
          <div
            className={`h-full transition-all ${
              overCap ? 'bg-amberwarm-text dark:bg-amber-500' : 'bg-accent dark:bg-teal-500'
            }`}
            style={{ width: `${Math.min(100, currentLoadPct)}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-ink dark:bg-slate-200"
            style={{ left: `${capacityCapPct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={80}
          step={5}
          value={currentLoadPct}
          onChange={(e) => setCurrentLoadPct(Number(e.target.value))}
          className="w-full energy-slider"
          style={{
            background: `linear-gradient(to right, ${
              overCap ? (isDark ? '#F59E0B' : '#8C4F0B') : isDark ? '#14B8A6' : '#1D6B62'
            } 0%, ${
              overCap ? (isDark ? '#F59E0B' : '#8C4F0B') : isDark ? '#14B8A6' : '#1D6B62'
            } ${(currentLoadPct / 80) * 100}%, ${isDark ? '#1E293B' : '#E8E5DF'} ${(currentLoadPct / 80) * 100}%, ${isDark ? '#1E293B' : '#E8E5DF'} 100%)`,
          }}
        />
        <div
          className={`text-xs font-semibold ${
            overCap ? 'text-amberwarm-text dark:text-amber-300' : 'text-sage-text dark:text-emerald-300'
          }`}
        >
          {t('gatekeeper.capacityCurrent', { pct: currentLoadPct })} ·{' '}
          {overCap ? t('gatekeeper.capacityWarn', { pct: capacityCapPct }) : t('gatekeeper.capacitySafe')}
        </div>
      </section>

      {/* 10-80-10 Delegation Validator */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
          <Users className="w-4 h-4 text-accent dark:text-teal-400" />
          <span>{t('gatekeeper.delegationTitle')}</span>
        </div>
        {[
          { idx: 0, titleKey: 'gatekeeper.del10aTitle', descKey: 'gatekeeper.del10aDesc' },
          { idx: 1, titleKey: 'gatekeeper.del80Title', descKey: 'gatekeeper.del80Desc' },
          { idx: 2, titleKey: 'gatekeeper.del10bTitle', descKey: 'gatekeeper.del10bDesc' },
        ].map((step) => {
          const checked = delChecks[step.idx];
          return (
            <button
              key={step.idx}
              type="button"
              onClick={() => {
                const next = [...delChecks] as [boolean, boolean, boolean];
                next[step.idx] = !next[step.idx];
                setDelChecks(next);
              }}
              className={`w-full text-left rounded-2xl p-3 border flex items-start gap-2.5 transition-colors ${
                checked
                  ? 'bg-sage-bg border-sage-border dark:bg-emerald-950/45 dark:border-emerald-800/60'
                  : 'bg-canvas border-hairline dark:bg-slate-800/60 dark:border-slate-700'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                  checked
                    ? 'bg-accent border-accent dark:bg-teal-600 dark:border-teal-500 text-white'
                    : 'bg-surface border-hairline dark:bg-slate-900 dark:border-slate-600 text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-ink dark:text-slate-100">
                  {t(step.titleKey)}
                </span>
                <span className="block text-[11px] text-ink-muted dark:text-slate-400">
                  {t(step.descKey)}
                </span>
              </span>
            </button>
          );
        })}
      </section>

      {/* "Yes, If..." Script Synthesizer */}
      <section className="rounded-3xl bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink dark:text-slate-100">
          <MessageSquare className="w-4 h-4 text-accent dark:text-teal-400" />
          <span>{t('gatekeeper.scriptTitle')}</span>
        </div>
        <div className="space-y-2">
          <input
            type="text"
            value={reqText}
            onChange={(e) => setReqText(e.target.value)}
            placeholder={t('gatekeeper.scriptRequestPlaceholder')}
            aria-label={t('gatekeeper.scriptRequestLabel')}
            className="w-full min-h-[44px] px-3 rounded-2xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-800 text-xs text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/25 dark:focus:ring-teal-500/30"
          />
          <input
            type="text"
            value={tradeText}
            onChange={(e) => setTradeText(e.target.value)}
            placeholder={t('gatekeeper.scriptTradeoffPlaceholder')}
            aria-label={t('gatekeeper.scriptTradeoffLabel')}
            className="w-full min-h-[44px] px-3 rounded-2xl border border-hairline dark:border-slate-700 bg-canvas dark:bg-slate-800 text-xs text-ink dark:text-slate-100 placeholder:text-ink-soft dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-accent/25 dark:focus:ring-teal-500/30"
          />
          <div className="grid grid-cols-3 gap-1.5">
            {(['warm', 'direct', 'exec'] as const).map((tn) => (
              <button
                key={tn}
                type="button"
                onClick={() => setTone(tn)}
                className={`min-h-[44px] rounded-xl text-xs font-bold border ${
                  tone === tn
                    ? 'bg-accent dark:bg-teal-600 text-white border-accent dark:border-teal-500'
                    : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink-muted dark:text-slate-300'
                }`}
              >
                {tn === 'warm'
                  ? t('gatekeeper.toneWarm')
                  : tn === 'direct'
                    ? t('gatekeeper.toneDirect')
                    : t('gatekeeper.toneExec')}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-2xl bg-canvas dark:bg-slate-800/70 border border-hairline dark:border-slate-700 p-3 text-xs text-ink dark:text-slate-200 leading-relaxed">
          {generatedScript}
        </div>
        <button
          type="button"
          onClick={handleCopyScript}
          className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg dark:bg-teal-950/50 border border-tealsoft-border dark:border-teal-800/60 text-tealsoft-text dark:text-teal-300 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Copy className="w-4 h-4" />
          {t('common.copy')}
        </button>
      </section>

      {/* Trade-Off Modal */}
      {swapTarget && (
        <div className="fixed inset-0 z-50 bg-ink/45 dark:bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md bg-surface dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-ink dark:text-slate-100">
                <ArrowRightLeft className="w-5 h-5 text-amberwarm-text dark:text-amber-300 shrink-0" />
                <h3 className="text-base font-extrabold">{t('gatekeeper.modalTitle')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSwapTarget(null)}
                aria-label={t('common.close')}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-soft dark:text-slate-400 hover:bg-canvas dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
              {t('gatekeeper.modalBody', { target: getProjectTitle(swapTarget, lang) })}
            </p>
            <div className="space-y-2">
              {activeProjects.map((ap) => (
                <button
                  key={ap.code}
                  type="button"
                  onClick={() => setSelectedPause(ap.code)}
                  className={`w-full min-h-[48px] px-3 py-2 rounded-2xl border text-left text-xs font-bold transition-colors ${
                    selectedPause === ap.code
                      ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text dark:bg-amber-950/55 dark:border-amber-700 dark:text-amber-300'
                      : 'bg-canvas dark:bg-slate-800 border-hairline dark:border-slate-700 text-ink dark:text-slate-100'
                  }`}
                >
                  {getProjectTitle(ap, lang)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSwapTarget(null)}
                className="min-h-[46px] rounded-2xl bg-canvas dark:bg-slate-800 border border-hairline dark:border-slate-700 text-xs font-semibold text-ink-muted dark:text-slate-300"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmSwap}
                className="min-h-[46px] rounded-2xl bg-accent dark:bg-teal-600 text-white text-xs font-bold"
              >
                {t('gatekeeper.modalConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
