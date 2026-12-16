'use client';

import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Download,
  Euro,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { simulateLongTermForecast } from '@/lib/ruleEngine';
import { AppLanguage, MedicationRuleDTO, StockBatchDTO } from '@/lib/types';

interface ForecasterHubProps {
  language: AppLanguage;
  todayKey: string;
  countryCode: string;
  calendarFeedToken: string;
  rules: MedicationRuleDTO[];
  batches: StockBatchDTO[];
}

export default function ForecasterHub({
  language,
  todayKey,
  countryCode,
  calendarFeedToken,
  rules,
  batches,
}: ForecasterHubProps) {
  const t = getDictionary(language);
  const [horizon, setHorizon] = useState<3 | 6 | 12>(6);
  const [copied, setCopied] = useState(false);

  const forecast = useMemo(
    () => simulateLongTermForecast(rules, batches, todayKey, horizon, countryCode),
    [rules, batches, todayKey, horizon, countryCode]
  );

  const maxMonthlyCost = Math.max(
    1,
    ...forecast.monthlyBuckets.map((b) => b.estimatedCostEur)
  );

  const handleCopyWebcal = () => {
    if (typeof window === 'undefined') return;
    const host = window.location.host;
    const webcalUrl = `webcal://${host}/api/calendar/feed?token=${encodeURIComponent(
      calendarFeedToken
    )}`;
    navigator.clipboard.writeText(webcalUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-4">
      {/* Header + 3/6/12 Month Horizon Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xs">
        <div>
          <h2 className="text-lg font-bold text-[#1F2D27]">{t.forecast.title}</h2>
          <p className="mt-0.5 text-xs text-[#5C6B63]">{t.forecast.subtitle}</p>
        </div>

        <div className="flex rounded-2xl bg-[#FAF8F5] p-1 border border-[#E5DFD5]">
          {([3, 6, 12] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setHorizon(m)}
              className={`rounded-xl px-4 py-1.5 text-xs font-bold transition ${
                horizon === m
                  ? 'bg-[#4A7C59] text-white shadow-2xs'
                  : 'text-[#5C6B63] hover:text-[#1F2D27]'
              }`}
            >
              {m === 3 ? t.forecast.horizon3 : m === 6 ? t.forecast.horizon6 : t.forecast.horizon12}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4A7C59]">
            <Euro className="h-4 w-4" />
            {t.forecast.totalCost}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1F2D27]">
            €{forecast.totalEstimatedCostEur.toFixed(2)}
          </div>
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#D97757]">
            <Package className="h-4 w-4" />
            {t.forecast.totalPacks}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1F2D27]">
            {forecast.totalPacks}
          </div>
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#3B82A6]">
            <TrendingUp className="h-4 w-4" />
            {t.forecast.totalDoses}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1F2D27]">
            {forecast.totalDoses}
          </div>
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7C6A96]">
            <ShoppingBag className="h-4 w-4" />
            {t.forecast.pharmacyTrips}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1F2D27]">
            {forecast.estimatedPharmacyTrips}
          </div>
        </div>
      </div>

      {/* Monthly Cost & OFF/ON Breakdown */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#1F2D27]">{t.forecast.monthlyBreakdownTitle}</h3>

        <div className="space-y-3">
          {forecast.monthlyBuckets.map((bucket) => {
            const widthPct = Math.max(
              4,
              Math.round((bucket.estimatedCostEur / maxMonthlyCost) * 100)
            );
            return (
              <div
                key={bucket.monthKey}
                className="rounded-2xl border border-[#F0ECE4] bg-[#FAF8F5] p-3.5"
              >
                <div className="flex items-center justify-between text-xs font-bold text-[#1F2D27]">
                  <span>{language === 'it' ? bucket.labelIt : bucket.labelEn}</span>
                  <span>
                    €{bucket.estimatedCostEur.toFixed(2)} • {bucket.packsNeeded} conf. (
                    {bucket.totalDoses} {t.common.doses})
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#E8E2D8]">
                  <div
                    style={{ width: `${widthPct}%` }}
                    className="h-full rounded-full bg-gradient-to-r from-[#4A7C59] to-[#3B82A6]"
                  />
                </div>

                {/* Per-Medication Chips showing ON vs OFF months */}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {bucket.byMedication.map((m) => (
                    <span
                      key={m.ruleGroupId}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        m.isOffMonth
                          ? 'bg-white text-[#8B9690] line-through'
                          : 'bg-white text-[#1F2D27] shadow-2xs'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: m.color }}
                        className="h-2 w-2 rounded-full"
                      />
                      {m.name}:{' '}
                      {m.isOffMonth
                        ? `${t.forecast.offMonthBadge} (€0)`
                        : `${m.doses}d • €${m.costEur.toFixed(2)}`}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pharmacy Trip / Order Batching Advisor */}
      <div className="rounded-3xl border border-[#DCE8E0] bg-white p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-[#1F2D27]">{t.forecast.batchAdvisorTitle}</h3>
          <p className="text-xs text-[#5C6B63]">{t.forecast.batchAdvisorSub}</p>
        </div>

        {forecast.orderBatches.length === 0 ? (
          <p className="rounded-2xl bg-[#FAF8F5] p-4 text-xs text-[#4A7C59] font-medium">
            ✓ Le tue scorte attuali e in consegna coprono già l’intero periodo selezionato senza ulteriori acquisti!
          </p>
        ) : (
          <div className="space-y-2.5">
            {forecast.orderBatches.map((batch, i) => (
              <div
                key={i}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5DFD5] bg-[#FAF8F5] p-3.5"
              >
                <div>
                  <div className="text-xs font-bold text-[#4A7C59]">
                    📦 Ordine cumulativo #{i + 1} consigliato entro il {batch.recommendedOrderDate}
                  </div>
                  <div className="mt-1 text-xs text-[#1F2D27]">
                    {batch.medications
                      .map((m) => `${m.name} (${m.suggestedPacks} conf.)`)
                      .join(' + ')}
                  </div>
                </div>
                <div className="rounded-xl bg-white px-3 py-1.5 text-sm font-bold text-[#1F2D27] border border-[#E5DFD5]">
                  €{batch.totalEstimatedCostEur.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* External Calendar Sync (.ics & webcal://) */}
      <div className="rounded-3xl border border-[#CFE2EC] bg-gradient-to-br from-white to-[#F2F9FC] p-5 space-y-3">
        <div className="flex items-center gap-2 text-[#256385]">
          <Calendar className="h-5 w-5" />
          <h3 className="text-sm font-bold">{t.forecast.calendarTitle}</h3>
        </div>
        <p className="text-xs text-[#5C6B63]">{t.forecast.calendarSub}</p>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <a
            href={`/api/calendar/feed?token=${encodeURIComponent(calendarFeedToken)}&download=1`}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#3B82A6] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#2F6D8D]"
          >
            <Download className="h-4 w-4" />
            {t.forecast.downloadIcsBtn}
          </a>

          <button
            type="button"
            onClick={handleCopyWebcal}
            className="inline-flex items-center gap-2 rounded-2xl border border-[#3B82A6]/40 bg-white px-4 py-2.5 text-xs font-semibold text-[#256385] hover:bg-[#EBF5F9]"
          >
            {copied ? <Check className="h-4 w-4 text-[#4A7C59]" /> : <Copy className="h-4 w-4" />}
            {copied ? t.forecast.copied : t.forecast.copyWebcalBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
