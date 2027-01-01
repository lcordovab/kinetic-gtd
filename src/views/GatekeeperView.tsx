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
  onGoToCore: () => void;
  onSimplifyProject: (project: ProjectItem, taskId: string) => void;
  onActivateProject: (projectCode: string, deactivateCode?: string) => void;
  onToast: (msg: string) => void;
}

export const GatekeeperView: React.FC<GatekeeperViewProps> = ({
  snapshot,
  coreGate,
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
        <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('gatekeeper.title')}</h1>
        <p className="text-xs text-ink-muted">{t('gatekeeper.subtitle')}</p>
      </div>

      {/* Firm Core Gate Lock Panel */}
      {!coreGate.unlocked && (
        <section className="rounded-3xl bg-amberwarm-bg border border-amberwarm-border p-4 space-y-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amberwarm-text min-w-0">
              <Lock className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-extrabold leading-snug">
                {t('coreGate.gatekeeperLockedTitle')}
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-surface border border-amberwarm-border text-amberwarm-text text-[10px] font-bold shrink-0">
              {windowLabel}
            </span>
          </div>
          <p className="text-xs text-amberwarm-text/90 leading-relaxed">
            {t('coreGate.gatekeeperLockedBody', { window: windowLabel })}
          </p>
          <ul className="space-y-1.5">
            {coreGate.missingItems.map((req) => (
              <li
                key={req.item.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-surface/90 border border-amberwarm-border/70 px-3 py-2 text-xs"
              >
                <span className="font-bold text-ink truncate">
                  {getAutopilotTitle(req.item, lang)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amberwarm-bg border border-amberwarm-border text-amberwarm-text text-[10px] font-extrabold tabular-nums shrink-0">
                  {req.current}/{req.required}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onGoToCore}
            className="w-full min-h-[46px] rounded-2xl bg-accent hover:bg-accent-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <span>{t('coreGate.goToCoreBtn')}</span>
          </button>
        </section>
      )}

      {/* 3-Project Cap Bar */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
            <Shield className="w-4 h-4 text-accent" />
            <span>{t('gatekeeper.capLabel')}</span>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              activeProjects.length <= projectCap
                ? 'bg-sage-bg border-sage-border text-sage-text'
                : 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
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
                i < activeProjects.length ? 'bg-accent' : 'bg-hairline'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Active Projects */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted px-1">
          {t('gatekeeper.activeSection')}
        </h2>
        {activeProjects.map((proj) => {
          const linkedTask =
            snapshot.tasks.find((tk) => tk.id === proj.active_task_id) ||
            snapshot.tasks.find((tk) => tk.project_code === proj.code && tk.status === 'ACTIVE');
          return (
            <div
              key={proj.code}
              className="rounded-3xl bg-surface border border-sage-border shadow-sm p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-sage-text">
                    {proj.domain} · {proj.code}
                  </div>
                  <h3 className="text-sm font-extrabold text-ink leading-snug">
                    {getProjectTitle(proj, lang)}
                  </h3>
                </div>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                <span className="font-bold text-ink">{t('gatekeeper.outcomeLabel')}: </span>
                {getProjectOutcome(proj, lang)}
              </p>
              <div className="rounded-2xl bg-canvas border border-hairline p-2.5 text-xs">
                <div className="text-[10px] font-bold text-ink-soft uppercase">
                  {t('gatekeeper.nextStepLabel')}
                </div>
                <div className="font-semibold text-ink mt-0.5">
                  {linkedTask
                    ? getTaskTitle(linkedTask, lang)
                    : getProjectNextAction(proj, lang) || t('gatekeeper.noNextStep')}
                </div>
              </div>
              {confirmSimplifyCode === proj.code ? (
                <div className="rounded-2xl bg-tealsoft-bg border border-tealsoft-border p-3 space-y-2">
                  <p className="text-[11px] font-bold text-tealsoft-text leading-snug">
                    {t('gatekeeper.simplifyConfirmPrompt')}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmSimplifyCode(null)}
                      className="min-h-[40px] rounded-xl bg-surface border border-hairline text-xs font-semibold text-ink-muted"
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
                      className="min-h-[40px] rounded-xl bg-accent text-white text-xs font-bold flex items-center justify-center gap-1"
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
                  className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5"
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
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted px-1">
            {t('gatekeeper.parkedSection')}
          </h2>
          {parkedProjects.map((proj) => (
            <div
              key={proj.code}
              className="rounded-3xl bg-surface border border-hairline p-4 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-ink-soft uppercase">
                  {proj.domain} · {proj.code}
                </div>
                <div className="text-sm font-bold text-ink">{getProjectTitle(proj, lang)}</div>
                <p className="text-xs text-ink-muted mt-0.5 leading-snug">
                  {getProjectOutcome(proj, lang)}
                </p>
              </div>
              <button
                type="button"
                disabled={!coreGate.unlocked}
                onClick={() => handleActivateClick(proj)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold shrink-0 inline-flex items-center gap-1 ${
                  coreGate.unlocked
                    ? 'bg-canvas border-hairline text-accent'
                    : 'bg-canvas border-hairline text-ink-soft opacity-60 cursor-not-allowed'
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
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted px-1">
            {t('gatekeeper.simplifiedSection')}
          </h2>
          {simplifiedProjects.map((proj) => (
            <div
              key={proj.code}
              className="rounded-2xl bg-tealsoft-bg/60 border border-tealsoft-border p-3.5"
            >
              <div className="text-xs font-bold text-tealsoft-text">
                {getProjectTitle(proj, lang)}
              </div>
              <div className="text-[11px] text-tealsoft-text/85 mt-0.5">
                {getProjectNextAction(proj, lang) || proj.scratchpad_notes}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Graduated / Running on Autopilot Projects (outside 3-Project Cap) */}
      {autopilotProjects.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-ink-muted px-1">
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
                className="rounded-2xl bg-sage-bg/50 border border-sage-border p-3.5 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold text-sage-text uppercase">
                    {proj.domain} · {proj.code}
                  </div>
                  <div className="text-xs font-bold text-ink">{getProjectTitle(proj, lang)}</div>
                  {sub && (
                    <div className="text-[11px] text-ink-muted mt-0.5 leading-snug">{sub}</div>
                  )}
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface border border-sage-border text-sage-text text-[10px] font-bold">
                  {t('wellnessBreakdown.autopilotProjectBadge')}
                </span>
              </div>
            );
          })}
        </section>
      )}

      {/* 30% Capacity Guard */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-ink">{t('gatekeeper.capacityTitle')}</h2>
          <span className="text-[11px] font-bold text-ink-muted tabular-nums">
            {t('gatekeeper.capacityTarget', { pct: capacityCapPct })}
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-hairline overflow-hidden relative">
          <div
            className={`h-full transition-all ${overCap ? 'bg-amberwarm-text' : 'bg-accent'}`}
            style={{ width: `${Math.min(100, currentLoadPct)}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-ink"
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
            background: `linear-gradient(to right, ${overCap ? '#8C4F0B' : '#1D6B62'} 0%, ${overCap ? '#8C4F0B' : '#1D6B62'} ${(currentLoadPct / 80) * 100}%, #E8E5DF ${(currentLoadPct / 80) * 100}%, #E8E5DF 100%)`,
          }}
        />
        <div className={`text-xs font-semibold ${overCap ? 'text-amberwarm-text' : 'text-sage-text'}`}>
          {t('gatekeeper.capacityCurrent', { pct: currentLoadPct })} ·{' '}
          {overCap ? t('gatekeeper.capacityWarn', { pct: capacityCapPct }) : t('gatekeeper.capacitySafe')}
        </div>
      </section>

      {/* 10-80-10 Delegation Validator */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
          <Users className="w-4 h-4 text-accent" />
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
                checked ? 'bg-sage-bg border-sage-border' : 'bg-canvas border-hairline'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                  checked
                    ? 'bg-accent border-accent text-white'
                    : 'bg-surface border-hairline text-transparent'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-ink">{t(step.titleKey)}</span>
                <span className="block text-[11px] text-ink-muted">{t(step.descKey)}</span>
              </span>
            </button>
          );
        })}
      </section>

      {/* "Yes, If..." Script Synthesizer */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
          <MessageSquare className="w-4 h-4 text-accent" />
          <span>{t('gatekeeper.scriptTitle')}</span>
        </div>
        <div className="space-y-2">
          <input
            type="text"
            value={reqText}
            onChange={(e) => setReqText(e.target.value)}
            placeholder={t('gatekeeper.scriptRequestPlaceholder')}
            aria-label={t('gatekeeper.scriptRequestLabel')}
            className="w-full min-h-[44px] px-3 rounded-2xl border border-hairline bg-canvas text-xs text-ink"
          />
          <input
            type="text"
            value={tradeText}
            onChange={(e) => setTradeText(e.target.value)}
            placeholder={t('gatekeeper.scriptTradeoffPlaceholder')}
            aria-label={t('gatekeeper.scriptTradeoffLabel')}
            className="w-full min-h-[44px] px-3 rounded-2xl border border-hairline bg-canvas text-xs text-ink"
          />
          <div className="grid grid-cols-3 gap-1.5">
            {(['warm', 'direct', 'exec'] as const).map((tn) => (
              <button
                key={tn}
                type="button"
                onClick={() => setTone(tn)}
                className={`min-h-[44px] rounded-xl text-xs font-bold border ${
                  tone === tn
                    ? 'bg-accent text-white border-accent'
                    : 'bg-canvas border-hairline text-ink-muted'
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
        <div className="rounded-2xl bg-canvas border border-hairline p-3 text-xs text-ink leading-relaxed">
          {generatedScript}
        </div>
        <button
          type="button"
          onClick={handleCopyScript}
          className="w-full min-h-[44px] rounded-2xl bg-tealsoft-bg border border-tealsoft-border text-tealsoft-text text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Copy className="w-4 h-4" />
          {t('common.copy')}
        </button>
      </section>

      {/* Trade-Off Modal */}
      {swapTarget && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md bg-surface border border-hairline rounded-3xl p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-ink">
                <ArrowRightLeft className="w-5 h-5 text-amberwarm-text shrink-0" />
                <h3 className="text-base font-extrabold">{t('gatekeeper.modalTitle')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSwapTarget(null)}
                aria-label={t('common.close')}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-ink-soft"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">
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
                      ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
                      : 'bg-canvas border-hairline text-ink'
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
                className="min-h-[46px] rounded-2xl bg-canvas border border-hairline text-xs font-semibold text-ink-muted"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmSwap}
                className="min-h-[46px] rounded-2xl bg-accent text-white text-xs font-bold"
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
