'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  CalendarRange,
  Check,
  Clock,
  Edit2,
  Home,
  Lock,
  NotebookPen,
  Package,
  PauseCircle,
  Pill,
  PlayCircle,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import AquariumShop from '@/components/AquariumShop';
import DiaryAndReportHub from '@/components/DiaryAndReportHub';
import ForecasterHub from '@/components/ForecasterHub';
import InventoryHub from '@/components/InventoryHub';
import LivingAquarium from '@/components/LivingAquarium';
import LockScreen from '@/components/LockScreen';
import OnboardingModal from '@/components/OnboardingModal';
import RuleWizardModal from '@/components/RuleWizardModal';
import SettingsAndGuideHub from '@/components/SettingsAndGuideHub';
import { getDictionary } from '@/lib/i18n';
import {
  buildNaturalRuleSummary,
  checkSpacingConflicts,
  evaluatePrnEligibility,
  formatMinutesToHhMm,
  getRulePhaseStatus,
  parseHhMmToMinutes,
} from '@/lib/ruleEngine';
import {
  AquariumItemDTO,
  AquariumStateDTO,
  DailyDiaryDTO,
  DoseLogDTO,
  MedicationRuleDTO,
  StockBatchDTO,
  StockSimulationResult,
  UserSettingsDTO,
  VendorLinkDTO,
} from '@/lib/types';

type ActiveTab = 'today' | 'therapies' | 'inventory' | 'forecast' | 'diary' | 'settings';

interface BootstrapPayload {
  todayKey: string;
  settings: UserSettingsDTO;
  rules: MedicationRuleDTO[];
  stockBatches: StockBatchDTO[];
  vendorLinks: VendorLinkDTO[];
  doseLogs: DoseLogDTO[];
  todayDiary: DailyDiaryDTO | null;
  dailyDiaries: DailyDiaryDTO[];
  aquariumState: AquariumStateDTO;
  aquariumItems: AquariumItemDTO[];
  holidayInfo: { isWeekend: boolean; isPublicHoliday: boolean; holidayName?: string };
  stockSimulations: StockSimulationResult[];
  vapidPublicKey: string;
}

function extractLocalHhMm(isoString: string, timezone?: string): string {
  try {
    return new Intl.DateTimeFormat('it-IT', {
      timeZone: timezone || 'Europe/Rome',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoString));
  } catch {
    return new Date(isoString).toTimeString().slice(0, 5);
  }
}

export default function CareFlowApp() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [isLocked, setIsLocked] = useState(false);
  const lockInitialized = useRef(false);

  // Modals & Toasts
  const [shopOpen, setShopOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<MedicationRuleDTO | null>(null);
  const [snoozeTargetLog, setSnoozeTargetLog] = useState<DoseLogDTO | null>(null);
  const [customSnoozeHhMm, setCustomSnoozeHhMm] = useState('20:30');
  const [pauseModalRule, setPauseModalRule] = useState<MedicationRuleDTO | null>(null);
  const [pauseUntilDate, setPauseUntilDate] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const fetchBootstrap = useCallback(async () => {
    const clientTz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : 'Europe/Rome';
    const res = await fetch(`/api/bootstrap?tz=${encodeURIComponent(clientTz)}`);
    const json = (await res.json()) as BootstrapPayload;
    setData(json);
    if (!lockInitialized.current) {
      lockInitialized.current = true;
      if (json.settings.pinEnabled || json.settings.biometricsEnabled) {
        setIsLocked(true);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchBootstrap();
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, [fetchBootstrap]);

  // Auto-lock inactivity timer when PIN or Face ID is enabled
  useEffect(() => {
    const hasAppLock = Boolean(data?.settings.pinEnabled || data?.settings.biometricsEnabled);
    if (!hasAppLock || isLocked) return;
    const timeoutMs = Math.max(1, data?.settings.autoLockMinutes ?? 5) * 60_000;
    let timer = setTimeout(() => setIsLocked(true), timeoutMs);

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setIsLocked(true), timeoutMs);
    };

    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [data?.settings.pinEnabled, data?.settings.biometricsEnabled, data?.settings.autoLockMinutes, isLocked]);

  const lang = data?.settings.language || 'it';
  const t = getDictionary(lang);

  const rulesById = useMemo(
    () => new Map((data?.rules || []).map((r) => [r.id, r])),
    [data?.rules]
  );

  const todayScheduledLogs = useMemo(
    () =>
      (data?.doseLogs || [])
        .filter((l) => l.dateKey === data?.todayKey && !l.isPrn)
        .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt)),
    [data?.doseLogs, data?.todayKey]
  );

  const prnRules = useMemo(
    () => (data?.rules || []).filter((r) => r.macroFrequency === 'AS_NEEDED' && !r.isPaused),
    [data?.rules]
  );

  const futureRules = useMemo(
    () =>
      (data?.rules || []).filter(
        (r) => data && r.startDate > data.todayKey && r.macroFrequency !== 'AS_NEEDED'
      ),
    [data?.rules, data]
  );

  const displayTz = useMemo(() => {
    if (!data) return 'Europe/Rome';
    const localTz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : data.settings.homeTimezone;
    return data.settings.timezoneBehavior === 'LOCAL_WALL_CLOCK'
      ? localTz
      : data.settings.homeTimezone;
  }, [data]);

  const handleDoseQuickAction = async (
    action: 'CONFIRM' | 'SNOOZE_30' | 'SNOOZE_CUSTOM' | 'SKIP',
    log: DoseLogDTO,
    customHhMm?: string
  ) => {
    try {
      const res = await fetch('/api/doses/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          doseLogId: log.id,
          customHhMm,
          clientTimezone: displayTz,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);

      if (action === 'CONFIRM' && json.pearlsEarned > 0) {
        showToast(
          json.dailyBonusEarned
            ? `🎉 +${json.pearlsEarned} ${t.common.pearls}! (${t.aquarium.dailyBonusBadge})`
            : `🐚 +${json.pearlsEarned} ${t.common.pearls} per il tuo acquario!`
        );
      } else if (action === 'SNOOZE_30' || action === 'SNOOZE_CUSTOM') {
        showToast(lang === 'it' ? '⏰ Orario dose aggiornato' : '⏰ Dose rescheduled');
      }
      setSnoozeTargetLog(null);
      await fetchBootstrap();
    } catch (e) {
      showToast(`⚠️ ${e instanceof Error ? e.message : 'Errore'}`);
    }
  };

  const handleLogPrn = async (rule: MedicationRuleDTO) => {
    try {
      const res = await fetch('/api/doses/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'LOG_PRN',
          ruleId: rule.id,
          clientTimezone: displayTz,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      showToast(`🐚 Dose PRN registrata (+${json.pearlsEarned} ${t.common.pearls})`);
      await fetchBootstrap();
    } catch (e) {
      showToast(`⚠️ ${e instanceof Error ? e.message : 'Limite PRN attivo'}`);
    }
  };

  const handleRuleLifecycle = async (
    ruleId: string,
    op: 'PAUSE' | 'RESUME' | 'DELETE',
    pausedUntil?: string | null
  ) => {
    await fetch('/api/rules', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ruleId, op, pausedUntil }),
    });
    setPauseModalRule(null);
    setPauseUntilDate('');
    await fetchBootstrap();
  };

  // Spacing conflict check inside Dynamic Snooze Modal
  const snoozeSpacingWarnings = useMemo(() => {
    if (!snoozeTargetLog || !data) return [];
    const targetRule = rulesById.get(snoozeTargetLog.ruleId);
    if (!targetRule) return [];
    const others = todayScheduledLogs
      .filter((l) => l.id !== snoozeTargetLog.id && l.status !== 'SKIPPED')
      .map((l) => {
        const r = rulesById.get(l.ruleId);
        return r
          ? {
              doseId: l.id,
              rule: r,
              effectiveHhMm: extractLocalHhMm(l.effectiveAt, displayTz),
            }
          : null;
      })
      .filter(Boolean) as Array<{ doseId: string; rule: MedicationRuleDTO; effectiveHhMm: string }>;

    return checkSpacingConflicts(targetRule, customSnoozeHhMm, others, snoozeTargetLog.id);
  }, [snoozeTargetLog, data, rulesById, todayScheduledLogs, displayTz, customSnoozeHhMm]);

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5]">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-3 border-[#4A7C59] border-t-transparent" />
          <p className="text-xs font-semibold text-[#5C6B63]">CareFlow...</p>
        </div>
      </div>
    );
  }

  if (isLocked && (data.settings.pinEnabled || data.settings.biometricsEnabled)) {
    return (
      <LockScreen
        language={lang}
        pinEnabled={data.settings.pinEnabled}
        biometricsEnabled={data.settings.biometricsEnabled}
        hasRecoveryConfigured={data.settings.hasRecoveryConfigured}
        recoveryHint={data.settings.recoveryHint}
        hasServerAccessPassword={data.settings.hasServerAccessPassword}
        onUnlocked={() => setIsLocked(false)}
        onPinReset={async () => {
          await fetchBootstrap();
          setIsLocked(false);
        }}
      />
    );
  }

  const allScheduledDone =
    todayScheduledLogs.length > 0 &&
    todayScheduledLogs.every((l) => l.status === 'CONFIRMED');

  const lowStockWarnings = data.stockSimulations.filter(
    (s) => s.hasDeliveryGap || s.isLowStockAlert || s.expiringBatches.length > 0
  );

  return (
    <div className="min-h-screen pb-28 safe-top">
      {/* Initial First-Launch Onboarding Wizard */}
      {!data.settings.onboardingCompleted && (
        <OnboardingModal
          initialLanguage={data.settings.language}
          initialCountry={data.settings.countryCode}
          onComplete={fetchBootstrap}
        />
      )}

      {/* Floating Pearl / Action Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full bg-[#1F2D27] px-5 py-2.5 text-xs font-semibold text-white shadow-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Mobile Header */}
      <header className="no-print mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-[#1F2D27]">
              {t.appName}
            </h1>
            {(data.holidayInfo.isWeekend || data.holidayInfo.isPublicHoliday) && (
              <span className="rounded-full bg-[#D97757]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#B84E2F]">
                🎉 {data.holidayInfo.holidayName || t.today.holidayShiftedBadge}
              </span>
            )}
          </div>
          <p className="text-xs text-[#5C6B63]">
            {data.todayKey} • {data.settings.countryCode}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingRule(null);
              setWizardOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#4A7C59] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#3D684A] active:scale-95"
          >
            <Plus className="h-4 w-4" />
            {lang === 'it' ? 'Nuova Regola' : 'New Rule'}
          </button>

          {(data.settings.pinEnabled || data.settings.biometricsEnabled) && (
            <button
              type="button"
              onClick={() => setIsLocked(true)}
              className="rounded-2xl border border-[#E5DFD5] bg-white p-2 text-[#5C6B63] hover:text-[#1F2D27]"
              title={t.lock.lockNow}
            >
              <Lock className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-2xl px-4 space-y-4">
        {/* TAB 1: OGGI (HOME DASHBOARD + LIVING AQUARIUM) */}
        {activeTab === 'today' && (
          <>
            {/* 1. Primary Home Placement: Living Aquarium */}
            <LivingAquarium
              language={lang}
              state={data.aquariumState}
              items={data.aquariumItems}
              onOpenShop={() => setShopOpen(true)}
            />

            {/* 2. Urgent Stock / Delivery Gap / Box Expiry Banner */}
            {lowStockWarnings.length > 0 && (
              <div
                onClick={() => setActiveTab('inventory')}
                className="cursor-pointer rounded-3xl border border-[#D97757]/40 bg-[#FFF4EE] p-4 transition hover:bg-[#FFEDE3]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#A84224]">
                    <AlertTriangle className="h-4 w-4 text-[#D97757]" />
                    {lang === 'it'
                      ? `${lowStockWarnings.length} avvisi Scorte FIFO / Consegne / Scadenze`
                      : `${lowStockWarnings.length} FIFO Stock / Delivery / Expiry alerts`}
                  </div>
                  <span className="text-[11px] font-semibold text-[#D97757]">
                    {t.nav.inventory} →
                  </span>
                </div>
                <div className="mt-1.5 space-y-0.5 text-[11px] text-[#7D351E]">
                  {lowStockWarnings.slice(0, 2).map((w) => (
                    <p key={w.ruleGroupId}>
                      • <strong>{w.medicationName}</strong>:{' '}
                      {w.hasDeliveryGap
                        ? `${t.inventory.gapWarningTitle} (${w.deliveryGapDate})`
                        : w.expiringBatches.length > 0
                        ? `Confezione in scadenza tra ${w.expiringBatches[0].daysUntilExpiry} gg`
                        : `${w.combinedUnits} unità totali rimanenti`}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {/* 3. Today's Scheduled Doses & Quick Actions */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-base font-bold text-[#1F2D27]">{t.today.greeting}</h2>
                {data.settings.symptomMode === 'PASSIVE_MANUAL' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('diary')}
                    className="rounded-full border border-[#DCE8E0] bg-white px-3 py-1 text-xs font-semibold text-[#4A7C59]"
                  >
                    {t.today.passiveSymptomBtn}
                  </button>
                )}
              </div>

              {allScheduledDone && (
                <div className="rounded-3xl border border-[#4A7C59]/30 bg-[#EEF7F1] p-4 text-xs text-[#2B5437]">
                  <div className="font-bold">✨ {t.today.allDoneTitle}</div>
                  <p className="mt-0.5">{t.today.allDoneSub}</p>
                </div>
              )}

              {todayScheduledLogs.length === 0 ? (
                <div className="rounded-3xl border border-[#E5DFD5] bg-white p-6 text-center text-xs text-[#5C6B63]">
                  {t.today.noDosesToday}
                </div>
              ) : (
                todayScheduledLogs.map((log) => {
                  const rule = rulesById.get(log.ruleId);
                  if (!rule) return null;
                  const phase = getRulePhaseStatus(rule, data.todayKey);
                  const effHhMm = extractLocalHhMm(log.effectiveAt, displayTz);
                  const isShiftedFromBase = effHhMm !== log.timeSlot;
                  const isConfirmed = log.status === 'CONFIRMED';

                  return (
                    <div
                      key={log.id}
                      className={`rounded-3xl border p-4 transition ${
                        isConfirmed
                          ? 'border-[#DCE8E0] bg-[#F6FAF7] opacity-85'
                          : 'border-[#E5DFD5] bg-white shadow-2xs'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3">
                          <div
                            style={{ backgroundColor: `${rule.color}18`, color: rule.color }}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl font-bold text-sm"
                          >
                            {effHhMm}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-sm font-bold text-[#1F2D27]">{rule.name}</h3>
                              {rule.dosageStrength && (
                                <span className="text-xs text-[#5C6B63]">
                                  {rule.dosageStrength}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#5C6B63]">
                              {rule.unitsPerDose} {rule.dosageForm} •{' '}
                              {t.wizard.intakeNotes[rule.intakeNote] || rule.customIntakeNote}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#4A7C59] border border-[#E5DFD5]">
                                {lang === 'it' ? phase.badgeTextIt : phase.badgeTextEn}
                              </span>
                              {isShiftedFromBase && (
                                <span className="rounded-full bg-[#3B82A6]/12 px-2 py-0.5 text-[10px] font-semibold text-[#256385]">
                                  Slot {log.timeSlot} → {effHhMm}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                            isConfirmed
                              ? 'bg-[#4A7C59] text-white'
                              : log.status === 'SNOOZED'
                              ? 'bg-[#3B82A6]/15 text-[#256385]'
                              : log.status === 'SKIPPED'
                              ? 'bg-[#E5DFD5] text-[#5C6B63]'
                              : 'bg-[#FFF3EC] text-[#C85A39]'
                          }`}
                        >
                          {isConfirmed
                            ? `✓ ${t.today.confirmedBadge}`
                            : log.status === 'SNOOZED'
                            ? t.today.snoozedBadge
                            : log.status === 'SKIPPED'
                            ? t.today.skippedBadge
                            : log.timeSlot}
                        </span>
                      </div>

                      {/* T+0 Push / In-App Quick Actions */}
                      {!isConfirmed && log.status !== 'SKIPPED' && (
                        <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-[#F2EFE9] pt-3">
                          <button
                            type="button"
                            onClick={() => handleDoseQuickAction('CONFIRM', log)}
                            className="flex items-center justify-center gap-1 rounded-2xl bg-[#4A7C59] py-2.5 text-xs font-bold text-white shadow-2xs active:scale-95"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {t.today.takeNow}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDoseQuickAction('SNOOZE_30', log)}
                            className="flex items-center justify-center gap-1 rounded-2xl border border-[#E5DFD5] bg-[#FAF8F5] py-2.5 text-xs font-semibold text-[#1F2D27] active:scale-95"
                          >
                            <Clock className="h-3.5 w-3.5 text-[#3B82A6]" />
                            {t.today.snooze30}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCustomSnoozeHhMm(
                                formatMinutesToHhMm(parseHhMmToMinutes(effHhMm) + 60)
                              );
                              setSnoozeTargetLog(log);
                            }}
                            className="flex items-center justify-center gap-1 rounded-2xl border border-[#E5DFD5] bg-[#FAF8F5] py-2.5 text-[11px] font-semibold text-[#46534C] active:scale-95"
                          >
                            🕒 {lang === 'it' ? 'Scegli ora' : 'Pick time'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* 4. 1-Tap PRN ("Farmaci al bisogno") Home Section */}
            {prnRules.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="px-1 text-sm font-bold text-[#1F2D27]">
                  {t.today.prnSectionTitle}
                </h2>
                {prnRules.map((rule) => {
                  const todayPrns = data.doseLogs.filter(
                    (l) =>
                      l.ruleGroupId === rule.groupId &&
                      l.dateKey === data.todayKey &&
                      l.isPrn
                  );
                  const elig = evaluatePrnEligibility(rule, todayPrns);
                  return (
                    <div
                      key={rule.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E5DFD5] bg-white p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            style={{ backgroundColor: rule.color }}
                            className="h-2.5 w-2.5 rounded-full"
                          />
                          <h3 className="text-sm font-bold text-[#1F2D27]">{rule.name}</h3>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5C6B63]">
                          Oggi: {elig.dosesTakenToday}/{rule.maxDosesPerDay ?? '∞'} dosi • Min{' '}
                          {rule.minHoursBetweenDoses ?? 0}h tra dosi
                        </p>
                        {!elig.canTake && (
                          <p className="mt-0.5 text-[11px] font-medium text-[#D97757]">
                            {lang === 'it' ? elig.reasonIt : elig.reasonEn}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!elig.canTake}
                        onClick={() => handleLogPrn(rule)}
                        className="rounded-2xl bg-[#7C6A96] px-4 py-2.5 text-xs font-semibold text-white shadow-2xs disabled:opacity-40 active:scale-95"
                      >
                        + {t.today.logPrnButton}
                      </button>
                    </div>
                  );
                })}
              </section>
            )}

            {/* 5. Future-Dated Upcoming Therapies Section */}
            {futureRules.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="px-1 text-sm font-bold text-[#1F2D27]">
                  {t.today.upcomingSectionTitle}
                </h2>
                {futureRules.map((rule) => {
                  const phase = getRulePhaseStatus(rule, data.todayKey);
                  return (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between rounded-3xl border border-[#CFE2EC] bg-[#F4FAFD] p-4"
                    >
                      <div>
                        <h3 className="text-sm font-bold text-[#1F2D27]">{rule.name}</h3>
                        <p className="text-xs text-[#256385]">
                          {lang === 'it' ? phase.badgeTextIt : phase.badgeTextEn} ({rule.startDate})
                        </p>
                      </div>
                      <span className="rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#3B82A6] border border-[#CFE2EC]">
                        {t.common.upcoming}
                      </span>
                    </div>
                  );
                })}
              </section>
            )}

            {/* 6. Guided Evening Check-in Card (when enabled in Settings) */}
            {data.settings.symptomMode === 'GUIDED_EVENING_CHECKIN' && (
              <div className="rounded-3xl border border-[#DCE8E0] bg-gradient-to-r from-[#F3F8F5] to-white p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#4A7C59]">
                    🌙 {t.today.eveningCheckinTitle}
                  </div>
                  <p className="text-[11px] text-[#5C6B63]">
                    Orario check-in: {data.settings.eveningCheckinTime}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('diary')}
                  className="rounded-2xl bg-[#4A7C59] px-4 py-2 text-xs font-semibold text-white"
                >
                  Compila ora
                </button>
              </div>
            )}
          </>
        )}

        {/* TAB 2: TERAPIE (ALL RULES, VERSIONED EDIT, PAUSE/RESUME) */}
        {activeTab === 'therapies' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-3xl border border-[#E5DFD5] bg-white p-5">
              <div>
                <h2 className="text-lg font-bold text-[#1F2D27]">
                  {lang === 'it' ? 'Le Tue Regole Terapeutiche' : 'Your Medication Rules'}
                </h2>
                <p className="text-xs text-[#5C6B63]">
                  {lang === 'it'
                    ? 'Cicli ON/OFF, mesi alterni, PRN, pause temporanee e cronologia versioni.'
                    : 'ON/OFF cycles, alternate months, PRN, temporary pauses & versioned rules.'}
                </p>
              </div>
            </div>

            {data.rules.map((rule) => {
              const phase = getRulePhaseStatus(rule, data.todayKey);
              return (
                <div
                  key={rule.id}
                  className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ backgroundColor: rule.color }}
                        className="h-3.5 w-3.5 rounded-full"
                      />
                      <div>
                        <h3 className="text-base font-bold text-[#1F2D27]">
                          {rule.name}{' '}
                          <span className="text-xs font-normal text-[#5C6B63]">
                            v{rule.version}
                          </span>
                        </h3>
                        <span className="inline-block mt-0.5 rounded-full bg-[#4A7C59]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#4A7C59]">
                          {lang === 'it' ? phase.badgeTextIt : phase.badgeTextEn}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRule(rule);
                          setWizardOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1F2D27]"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        {t.common.edit}
                      </button>

                      {rule.isPaused ? (
                        <button
                          type="button"
                          onClick={() => handleRuleLifecycle(rule.id, 'RESUME')}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#4A7C59] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          <PlayCircle className="h-3.5 w-3.5" />
                          {t.wizard.resumeBtn}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPauseModalRule(rule)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD5] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#5C6B63]"
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          {t.wizard.pauseBtn}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRuleLifecycle(rule.id, 'DELETE')}
                        className="rounded-xl p-1.5 text-[#8A948E] hover:text-[#D97757]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <p className="rounded-2xl bg-[#FAF8F5] p-3 text-xs leading-relaxed text-[#46534C]">
                    {buildNaturalRuleSummary(rule, lang)}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: SCORTE FIFO & CONSEGNE */}
        {activeTab === 'inventory' && (
          <InventoryHub
            language={lang}
            todayKey={data.todayKey}
            rules={data.rules}
            batches={data.stockBatches}
            vendorLinks={data.vendorLinks}
            simulations={data.stockSimulations}
            onRefresh={fetchBootstrap}
          />
        )}

        {/* TAB 4: PREVISIONI 3/6/12 MESI & CALENDARIO */}
        {activeTab === 'forecast' && (
          <ForecasterHub
            language={lang}
            todayKey={data.todayKey}
            countryCode={data.settings.countryCode}
            calendarFeedToken={data.settings.calendarFeedToken}
            rules={data.rules}
            batches={data.stockBatches}
          />
        )}

        {/* TAB 5: DIARIO, AUDIT TRAIL & REPORT MEDICO */}
        {activeTab === 'diary' && (
          <DiaryAndReportHub
            language={lang}
            todayKey={data.todayKey}
            rules={data.rules}
            doseLogs={data.doseLogs}
            todayDiary={data.todayDiary}
            dailyDiaries={data.dailyDiaries}
            onRefresh={fetchBootstrap}
          />
        )}

        {/* TAB 6: IMPOSTAZIONI, GEMINI AI, BACKUP JSON & GUIDA */}
        {activeTab === 'settings' && (
          <SettingsAndGuideHub
            settings={data.settings}
            vapidPublicKey={data.vapidPublicKey}
            onRefresh={fetchBootstrap}
            onLockNow={() => setIsLocked(true)}
          />
        )}
      </main>

      {/* Dynamic Snooze / End-of-Day Time Picker Modal with Spacing Conflict Checker */}
      {snoozeTargetLog && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1F2D27]/50 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[#1F2D27]">{t.today.snoozeModalTitle}</h3>

            {/* Quick Presets */}
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              {[
                {
                  label: t.today.preset1h,
                  time: formatMinutesToHhMm(
                    parseHhMmToMinutes(extractLocalHhMm(snoozeTargetLog.effectiveAt, displayTz)) + 60
                  ),
                },
                { label: t.today.presetLunch, time: '13:00' },
                { label: t.today.presetEvening, time: '20:30' },
                { label: t.today.presetEndDay, time: '22:30' },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setCustomSnoozeHhMm(p.time)}
                  className={`rounded-2xl border py-2.5 px-3 text-left transition ${
                    customSnoozeHhMm === p.time
                      ? 'border-[#4A7C59] bg-[#4A7C59]/10 text-[#1F2D27]'
                      : 'border-[#E5DFD5] bg-[#FAF8F5] text-[#46534C]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#46534C]">
                {t.today.customTimeLabel}
              </label>
              <input
                type="time"
                value={customSnoozeHhMm}
                onChange={(e) => setCustomSnoozeHhMm(e.target.value)}
                className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-4 py-2.5 text-base font-bold"
              />
            </div>

            {/* Spacing & Same-Drug Overlap Warning */}
            {snoozeSpacingWarnings.length > 0 && (
              <div className="rounded-2xl border border-[#D97757]/40 bg-[#FFF4EE] p-3 text-xs text-[#9C3B1F]">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  {t.today.spacingWarningTitle}
                </div>
                {snoozeSpacingWarnings.map((w, idx) => (
                  <p key={idx} className="mt-0.5 text-[11px]">
                    • A {w.distanceMinutes} min da <strong>{w.conflictingRuleName}</strong> (
                    {w.conflictingDoseTime}) — distanza consigliata ≥ {w.requiredMinutes} min.
                  </p>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleDoseQuickAction('SKIP', snoozeTargetLog)}
                className="rounded-2xl border border-[#D97757]/40 px-3.5 py-2.5 text-xs font-semibold text-[#B84E2F]"
              >
                {t.today.skipDose}
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSnoozeTargetLog(null)}
                  className="rounded-2xl px-4 py-2.5 text-xs font-medium text-[#5C6B63]"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDoseQuickAction('SNOOZE_CUSTOM', snoozeTargetLog, customSnoozeHhMm)
                  }
                  className="rounded-2xl bg-[#4A7C59] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  {t.common.confirm} ({customSnoozeHhMm})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Temporary Pause Rule Modal */}
      {pauseModalRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2D27]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[#1F2D27]">
              {t.wizard.pauseBtn}: {pauseModalRule.name}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[#46534C]">
                {t.wizard.pauseUntilOptional}
              </label>
              <input
                type="date"
                min={data.todayKey}
                value={pauseUntilDate}
                onChange={(e) => setPauseUntilDate(e.target.value)}
                className="mt-1.5 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPauseModalRule(null)}
                className="rounded-xl px-4 py-2 text-xs text-[#5C6B63]"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={() =>
                  handleRuleLifecycle(pauseModalRule.id, 'PAUSE', pauseUntilDate || null)
                }
                className="rounded-xl bg-[#D97757] px-4 py-2 text-xs font-semibold text-white"
              >
                {t.wizard.pauseBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aquarium Lagoon Shop Modal */}
      {shopOpen && (
        <AquariumShop
          language={lang}
          state={data.aquariumState}
          items={data.aquariumItems}
          onClose={() => setShopOpen(false)}
          onUpdated={(newState, newItems) =>
            setData((prev) =>
              prev ? { ...prev, aquariumState: newState, aquariumItems: newItems } : prev
            )
          }
        />
      )}

      {/* 3-Step Guided Rule Wizard Modal */}
      {wizardOpen && (
        <RuleWizardModal
          language={lang}
          todayKey={data.todayKey}
          existingRule={editingRule}
          allActiveRules={data.rules}
          geminiScannerEnabled={data.settings.geminiScannerEnabled}
          onClose={() => setWizardOpen(false)}
          onSaved={fetchBootstrap}
        />
      )}

      {/* iPhone Bottom Tab Navigation */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#E5DFD5] bg-white/95 backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-2xl grid-cols-6 px-1 pt-2">
          {(
            [
              { id: 'today', label: t.nav.today, icon: Home },
              { id: 'therapies', label: t.nav.therapies, icon: Pill },
              { id: 'inventory', label: t.nav.inventory, icon: Package },
              { id: 'forecast', label: t.nav.forecast, icon: CalendarRange },
              { id: 'diary', label: t.nav.diary, icon: NotebookPen },
              { id: 'settings', label: t.nav.settings, icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 py-1 text-[10px] font-semibold transition ${
                  active ? 'text-[#4A7C59]' : 'text-[#7A8780]'
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-2xl transition ${
                    active ? 'bg-[#4A7C59]/14 text-[#4A7C59]' : ''
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate max-w-full px-0.5">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
