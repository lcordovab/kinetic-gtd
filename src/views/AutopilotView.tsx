import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Headphones,
  HeartPulse,
  Leaf,
  RotateCcw,
  ShoppingBag,
  Tag,
  Truck,
  CalendarClock,
} from 'lucide-react';
import type { AutopilotItem, KineticSnapshot, LocalPrefs, PriceWatchItem } from '../types/gtd';
import { useI18n } from '../lib/i18n';
import {
  getAutopilotNotes,
  getAutopilotTitle,
  getPriceWatchItemName,
  getPriceWatchNotes,
} from '../lib/sheetsApi';

interface AutopilotViewProps {
  snapshot: KineticSnapshot;
  prefs: LocalPrefs;
  onUpdatePrefs: (patch: Partial<LocalPrefs>) => void;
  onUpdateAutopilot: (item: AutopilotItem, nextStatus: string) => void;
}

const DEMO_TITLE_KEY_MAP: Record<string, { title: string; details: string }> = {
  demo_ap_mobility: {
    title: 'autopilot.itemTitles.dailyMobility',
    details: 'autopilot.itemTitles.dailyMobilityDetails',
  },
  demo_ap_supp: {
    title: 'autopilot.itemTitles.supplements',
    details: 'autopilot.itemTitles.supplementsDetails',
  },
  demo_ap_care: {
    title: 'autopilot.itemTitles.eveningCheck',
    details: 'autopilot.itemTitles.eveningCheckDetails',
  },
  demo_ap_audio: {
    title: 'autopilot.itemTitles.audioLibrary',
    details: 'autopilot.itemTitles.audioLibraryDetails',
  },
  demo_ap_groceries: {
    title: 'autopilot.itemTitles.groceriesMode',
    details: 'autopilot.itemTitles.groceriesModeDetails',
  },
  demo_ap_clean: {
    title: 'autopilot.itemTitles.sharedCleanCook',
    details: 'autopilot.itemTitles.sharedCleanCookDetails',
  },
  demo_ap_bills: {
    title: 'autopilot.itemTitles.utilityReview',
    details: 'autopilot.itemTitles.utilityReviewDetails',
  },
  demo_ap_trip: {
    title: 'autopilot.itemTitles.tripBooking',
    details: 'autopilot.itemTitles.tripBookingDetails',
  },
};

function parseCounter(val: string): number {
  const match = String(val).match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export const AutopilotView: React.FC<AutopilotViewProps> = ({
  snapshot,
  prefs,
  onUpdatePrefs,
  onUpdateAutopilot,
}) => {
  const { lang, t } = useI18n();
  const [produceOpen, setProduceOpen] = useState(false);

  const labelCategory = (cat: string) => {
    const s = cat.toLowerCase();
    if (s.includes('health')) return t('autopilot.cat.health');
    if (s.includes('care')) return t('autopilot.cat.care');
    if (s.includes('medit') || s.includes('mind')) return t('autopilot.cat.meditation');
    if (s.includes('house') || s.includes('domest')) return t('autopilot.cat.household');
    if (s.includes('finan')) return t('autopilot.cat.finance');
    if (s.includes('travel')) return t('autopilot.cat.travel');
    if (s.includes('admin')) return t('autopilot.cat.admin');
    return cat || t('autopilot.cat.other');
  };

  const labelFreq = (freq: string) => {
    const s = freq.toLowerCase();
    if (s.includes('daily')) return t('autopilot.freq.daily');
    if (s.includes('bi-week') || s.includes('biweek')) return t('autopilot.freq.biweekly');
    if (s.includes('week')) return t('autopilot.freq.weekly');
    if (s.includes('month') && s.includes('capture')) return t('autopilot.freq.capture');
    if (s.includes('month')) return t('autopilot.freq.monthly');
    if (s.includes('semi')) return t('autopilot.freq.semiannual');
    if (s.includes('by ')) return t('autopilot.freq.deadline');
    return freq;
  };

  const itemTitle = (item: AutopilotItem) => {
    const hasLocalized = Boolean(
      item.title_en || item.title_it || item.title_es || item.title_pt,
    );
    if (hasLocalized) return getAutopilotTitle(item, lang);
    const mapped = DEMO_TITLE_KEY_MAP[item.id];
    return mapped ? t(mapped.title) : getAutopilotTitle(item, lang);
  };

  const itemDetails = (item: AutopilotItem) => {
    const hasLocalized = Boolean(
      item.notes_en || item.notes_it || item.notes_es || item.notes_pt,
    );
    if (hasLocalized) return getAutopilotNotes(item, lang);
    const mapped = DEMO_TITLE_KEY_MAP[item.id];
    return mapped ? t(mapped.details) : getAutopilotNotes(item, lang);
  };

  const priceItemTitle = (pw: PriceWatchItem) => {
    const hasLocalized = Boolean(pw.item_en || pw.item_it || pw.item_es || pw.item_pt);
    if (hasLocalized) return getPriceWatchItemName(pw, lang);
    return pw.id.startsWith('demo_pw_')
      ? t(`autopilot.demoPrice.${pw.id}.item`)
      : getPriceWatchItemName(pw, lang);
  };

  const priceItemNotes = (pw: PriceWatchItem) => {
    const hasLocalized = Boolean(pw.notes_en || pw.notes_it || pw.notes_es || pw.notes_pt);
    if (hasLocalized) return getPriceWatchNotes(pw, lang);
    return pw.id.startsWith('demo_pw_')
      ? t(`autopilot.demoPrice.${pw.id}.notes`)
      : getPriceWatchNotes(pw, lang);
  };

  const healthItems = snapshot.autopilot.filter((a) => {
    const c = a.category.toLowerCase();
    return c.includes('health') || c.includes('care');
  });

  const audioItem = snapshot.autopilot.find((a) => parseCounter(a.target_value) === 12);
  const groceriesItem = snapshot.autopilot.find(
    (a) =>
      a.id.toLowerCase().includes('groc') ||
      a.status_value.includes('VOUCHERS') ||
      a.status_value.includes('DELIVERY'),
  );
  const otherItems = snapshot.autopilot.filter(
    (a) => !healthItems.includes(a) && a !== audioItem && a !== groceriesItem,
  );

  const audioCount = audioItem ? Math.min(12, parseCounter(audioItem.status_value)) : 0;
  const isOnline = groceriesItem?.status_value.includes('ONLINE') ?? false;

  const produceKeys = ['tomatoes', 'leafy', 'avocado', 'broccoli', 'citrus', 'peppers'];

  const statusBadge = (status: string) => {
    const key = status.toUpperCase();
    const cls =
      key === 'TRIGGERED' || key === 'DONE'
        ? 'bg-sage-bg border-sage-border text-sage-text'
        : key === 'WAITING_SIZE' || key === 'PENDING'
          ? 'bg-amberwarm-bg border-amberwarm-border text-amberwarm-text'
          : key === 'ACQUIRED'
            ? 'bg-indigosoft-bg border-indigosoft-border text-indigosoft-text'
            : 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text';
    const known = ['WATCHING', 'WAITING_SIZE', 'TRIGGERED', 'ACQUIRED', 'PENDING', 'DONE'];
    return (
      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${cls}`}>
        {known.includes(key) ? t(`autopilot.status.${key}`) : status}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink tracking-tight">{t('autopilot.title')}</h1>
        <p className="text-xs text-ink-muted">{t('autopilot.subtitle')}</p>
      </div>

      {/* Daily Health Floor */}
      {healthItems.length > 0 && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
              <HeartPulse className="w-4 h-4 text-sage-text" />
              <span>{t('autopilot.healthFloorTitle')}</span>
            </div>
            <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.healthFloorSub')}</p>
          </div>
          <div className="space-y-2.5">
            {healthItems.map((item) => {
              const target = Math.max(1, parseCounter(item.target_value));
              const current = Math.min(target, parseCounter(item.status_value));
              const done = current >= target;
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-3 space-y-2 transition-colors ${
                    done ? 'bg-sage-bg/70 border-sage-border' : 'bg-canvas border-hairline'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase text-ink-soft">
                        {labelCategory(item.category)} · {labelFreq(item.frequency)}
                      </div>
                      <div className="text-xs font-bold text-ink">{itemTitle(item)}</div>
                      <div className="text-[11px] text-ink-muted">{itemDetails(item)}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-hairline text-xs font-extrabold text-ink tabular-nums shrink-0">
                      {current}/{target}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={done}
                      onClick={() => onUpdateAutopilot(item, String(Math.min(target, current + 1)))}
                      className="flex-1 min-h-[44px] rounded-xl bg-accent disabled:bg-sage-text text-white text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <Check className="w-4 h-4" />
                      {done ? t('autopilot.completedBadge') : t('autopilot.markDone')}
                    </button>
                    {current > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateAutopilot(item, '0')}
                        aria-label={t('autopilot.resetCounter')}
                        className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-surface border border-hairline text-ink-muted flex items-center justify-center"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 12-Dot Visual Audio Capture Meter */}
      {audioItem && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
                <Headphones className="w-4 h-4 text-accent shrink-0" />
                <span>{t('autopilot.audioCaptureTitle')}</span>
              </div>
              <p className="text-[11px] text-ink-muted mt-0.5">{itemTitle(audioItem)}</p>
            </div>
            <span className="text-xs font-extrabold text-tealsoft-text tabular-nums shrink-0">
              {audioCount}/12
            </span>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {Array.from({ length: 12 }).map((_, i) => {
              const filled = i < audioCount;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    const nextVal = filled && i + 1 === audioCount ? i : i + 1;
                    onUpdateAutopilot(audioItem, String(nextVal));
                  }}
                  aria-label={`${i + 1} / 12`}
                  className={`min-h-[44px] rounded-2xl border text-xs font-extrabold tabular-nums transition-colors ${
                    filled
                      ? 'bg-accent border-accent text-white shadow-sm'
                      : 'bg-canvas border-hairline text-ink-soft hover:border-accent/40'
                  }`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-ink-soft">
            {t('autopilot.audioCaptureProgress', { done: audioCount, total: 12 })} ·{' '}
            {t('autopilot.audioCaptureHint')}
          </p>
        </section>
      )}

      {/* 3x Recurring Installments Tracker */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
            <CalendarClock className="w-4 h-4 text-accent" />
            <span>{t('autopilot.installmentsTitle')}</span>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.installmentsSub')}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((idx) => {
            const paid = prefs.installmentsPaid[idx];
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  const next = [...prefs.installmentsPaid] as [boolean, boolean, boolean];
                  next[idx] = !next[idx];
                  onUpdatePrefs({ installmentsPaid: next });
                }}
                className={`min-h-[60px] rounded-2xl border p-2 flex flex-col items-center justify-center gap-1 transition-colors ${
                  paid
                    ? 'bg-sage-bg border-sage-border text-sage-text'
                    : 'bg-canvas border-hairline text-ink-muted'
                }`}
              >
                <span className="text-[10px] font-bold">
                  {t('autopilot.installmentLabel', { num: idx + 1 })}
                </span>
                <span className="text-[10px] font-extrabold">
                  {paid ? t('autopilot.installmentPaid') : t('autopilot.installmentPending')}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-ink-soft">{t('autopilot.installmentLinkHint')}</p>
      </section>

      {/* Groceries Logistics Toggle */}
      {groceriesItem && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
            <ShoppingBag className="w-4 h-4 text-accent" />
            <span>{t('autopilot.groceriesTitle')}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdateAutopilot(groceriesItem, 'IN_PERSON_VOUCHERS')}
              className={`min-h-[48px] px-2 py-1.5 rounded-2xl border text-[11px] leading-tight font-bold flex items-center justify-center gap-1.5 text-center ${
                !isOnline
                  ? 'bg-tealsoft-bg border-tealsoft-border text-tealsoft-text'
                  : 'bg-canvas border-hairline text-ink-muted'
              }`}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>{t('autopilot.groceriesVouchers')}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateAutopilot(groceriesItem, 'ONLINE_DELIVERY')}
              className={`min-h-[48px] px-2 py-1.5 rounded-2xl border text-[11px] leading-tight font-bold flex items-center justify-center gap-1.5 text-center ${
                isOnline
                  ? 'bg-sage-bg border-sage-border text-sage-text'
                  : 'bg-canvas border-hairline text-ink-muted'
              }`}
            >
              <Truck className="w-4 h-4 shrink-0" />
              <span>{t('autopilot.groceriesOnline')}</span>
            </button>
          </div>
          <p className="text-[11px] text-ink-muted">
            {isOnline ? t('autopilot.groceriesHintOnline') : t('autopilot.groceriesHintVouchers')}
          </p>
        </section>
      )}

      {/* Fresh Produce Selection Cheat-Sheet */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setProduceOpen((o) => !o)}
          className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Leaf className="w-4 h-4 text-sage-text shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-ink">
                {t('autopilot.produceTitle')}
              </div>
              <div className="text-[11px] text-ink-muted leading-snug">
                {t('autopilot.produceSubtitle')}
              </div>
            </div>
          </div>
          {produceOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
        </button>
        {produceOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-hairline space-y-2">
            {produceKeys.map((pk) => (
              <div
                key={pk}
                className="rounded-2xl bg-sage-bg/50 border border-sage-border px-3 py-2 text-xs text-sage-text leading-snug"
              >
                {t(`autopilot.produceItems.${pk}`)}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Domestic & Life Cadence */}
      {otherItems.length > 0 && (
        <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
          <h2 className="text-xs font-extrabold text-ink">{t('autopilot.domesticTitle')}</h2>
          {otherItems.map((item) => {
            const target = Math.max(1, parseCounter(item.target_value));
            const current = Math.min(target, parseCounter(item.status_value));
            const done = current >= target;
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-canvas border border-hairline p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase text-ink-soft">
                    {labelCategory(item.category)} · {labelFreq(item.frequency)}
                  </div>
                  <div className="text-xs font-bold text-ink leading-snug">{itemTitle(item)}</div>
                  <div className="text-[11px] text-ink-muted leading-snug">{itemDetails(item)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateAutopilot(item, done ? '0' : String(current + 1))}
                  className={`min-w-[54px] min-h-[44px] px-2 rounded-xl border text-xs font-extrabold tabular-nums shrink-0 ${
                    done
                      ? 'bg-sage-bg border-sage-border text-sage-text'
                      : 'bg-surface border-hairline text-accent'
                  }`}
                >
                  {current}/{target}
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Price Watch */}
      <section className="rounded-3xl bg-surface border border-hairline shadow-sm p-4 space-y-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
            <Tag className="w-4 h-4 text-accent" />
            <span>{t('autopilot.priceWatchTitle')}</span>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">{t('autopilot.priceWatchSub')}</p>
        </div>
        {snapshot.priceWatch.length === 0 ? (
          <p className="text-xs text-ink-soft">{t('autopilot.priceEmpty')}</p>
        ) : (
          <div className="space-y-2">
            {snapshot.priceWatch.map((pw) => {
              const isDemoPw = pw.id.startsWith('demo_pw_');
              const titleText = priceItemTitle(pw);
              const condText = isDemoPw
                ? t(`autopilot.demoPrice.${pw.id}.cond`)
                : pw.target_condition;
              const notesText = priceItemNotes(pw);
              return (
                <div
                  key={pw.id}
                  className="rounded-2xl bg-canvas border border-hairline p-3 space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-ink leading-snug">{titleText}</div>
                    {statusBadge(pw.status)}
                  </div>
                  <div className="text-[11px] font-semibold text-accent">{condText}</div>
                  {notesText && <div className="text-[11px] text-ink-muted">{notesText}</div>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
