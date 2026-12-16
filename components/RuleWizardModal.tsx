'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import {
  buildNaturalRuleSummary,
  checkSpacingConflicts,
  getRulePhaseStatus,
  parseJsonArray,
} from '@/lib/ruleEngine';
import {
  ActiveWindow,
  AppLanguage,
  DosageForm,
  IntakeNoteType,
  MacroFrequency,
  MedicationRuleDTO,
} from '@/lib/types';

interface RuleWizardModalProps {
  language: AppLanguage;
  todayKey: string;
  existingRule?: MedicationRuleDTO | null;
  allActiveRules: MedicationRuleDTO[];
  geminiScannerEnabled: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const DEFAULT_TIMES_BY_COUNT: Record<number, string[]> = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '14:00', '20:00'],
  4: ['07:30', '12:30', '17:30', '22:00'],
  5: ['07:00', '11:00', '15:00', '19:00', '22:30'],
  6: ['06:00', '10:00', '14:00', '18:00', '21:00', '23:30'],
};

const PALETTE = ['#4A7C59', '#D97757', '#3B82A6', '#7C6A96', '#C98A3B', '#2E8B8B'];

export default function RuleWizardModal({
  language,
  todayKey,
  existingRule,
  allActiveRules,
  geminiScannerEnabled,
  onClose,
  onSaved,
}: RuleWizardModalProps) {
  const t = getDictionary(language);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Optional AI Scanner state
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiRawText, setAiRawText] = useState('');
  const [aiImageBase64, setAiImageBase64] = useState<string | null>(null);
  const [aiImageMime, setAiImageMime] = useState<string>('image/jpeg');
  const [aiScanning, setAiScanning] = useState(false);
  const [aiConfidenceNote, setAiConfidenceNote] = useState<string | null>(null);

  // Step 1 fields
  const [name, setName] = useState(existingRule?.name || '');
  const [dosageStrength, setDosageStrength] = useState(existingRule?.dosageStrength || '');
  const [dosageForm, setDosageForm] = useState<DosageForm>(existingRule?.dosageForm || 'compresse');
  const [unitsPerDose, setUnitsPerDose] = useState<number>(existingRule?.unitsPerDose ?? 1);
  const [unitsPerPack, setUnitsPerPack] = useState<number>(existingRule?.unitsPerPack ?? 20);
  const [packPriceEur, setPackPriceEur] = useState<number>(existingRule?.packPriceEur ?? 12.9);
  const [initialInHandUnits, setInitialInHandUnits] = useState<number>(
    existingRule ? 0 : 20
  );
  const [intakeNote, setIntakeNote] = useState<IntakeNoteType>(
    existingRule?.intakeNote || 'A_STOMACO_PIENO'
  );
  const [customIntakeNote, setCustomIntakeNote] = useState(existingRule?.customIntakeNote || '');
  const [color, setColor] = useState(existingRule?.color || '#4A7C59');
  const [minSpacingMinutes, setMinSpacingMinutes] = useState<number>(
    existingRule?.minSpacingMinutesFromOthers ?? 0
  );

  // Step 2 fields
  const [startDate, setStartDate] = useState(existingRule?.startDate || todayKey);
  const [macroFrequency, setMacroFrequency] = useState<MacroFrequency>(
    existingRule?.macroFrequency || 'EVERY_MONTH'
  );
  const [cycleDaysOn, setCycleDaysOn] = useState<number>(existingRule?.cycleDaysOn ?? 15);
  const [cycleDaysOff, setCycleDaysOff] = useState<number>(existingRule?.cycleDaysOff ?? 15);
  const [fixedDurationDays, setFixedDurationDays] = useState<number>(
    existingRule?.fixedDurationDays ?? 10
  );
  const [maxDosesPerDay, setMaxDosesPerDay] = useState<number>(
    existingRule?.maxDosesPerDay ?? 3
  );
  const [minHoursBetweenDoses, setMinHoursBetweenDoses] = useState<number>(
    existingRule?.minHoursBetweenDoses ?? 6
  );
  const [activeWindow, setActiveWindow] = useState<ActiveWindow>(
    existingRule?.activeWindow || 'ALL_DAYS'
  );
  const [dayRangeStart, setDayRangeStart] = useState<number>(existingRule?.dayRangeStart ?? 1);
  const [dayRangeEnd, setDayRangeEnd] = useState<number>(existingRule?.dayRangeEnd ?? 15);
  const [weekdays, setWeekdays] = useState<number[]>(
    parseJsonArray<number>(existingRule?.weekdaysJson, [1, 2, 3, 4, 5])
  );
  const [doseTimes, setDoseTimes] = useState<string[]>(
    parseJsonArray<string>(existingRule?.doseTimesJson, ['08:00'])
  );

  // Step 3 fields
  const [followupMinutes, setFollowupMinutes] = useState<number>(
    existingRule?.followupMinutes ?? 30
  );
  const [maxRetries, setMaxRetries] = useState<number>(existingRule?.maxRetries ?? 1);
  const [weekendHolidayShift, setWeekendHolidayShift] = useState<boolean>(
    existingRule?.weekendHolidayShift ?? true
  );
  const [weekendOffset, setWeekendOffset] = useState<number>(
    existingRule?.weekendHolidayOffsetMinutes ?? 90
  );
  const [privacyMode, setPrivacyMode] = useState<boolean>(existingRule?.privacyMode ?? false);

  const draftRule: MedicationRuleDTO = useMemo(
    () => ({
      id: existingRule?.id || 'draft',
      groupId: existingRule?.groupId || 'draft-grp',
      version: existingRule ? existingRule.version + 1 : 1,
      name: name || (language === 'it' ? 'Nuovo Farmaco' : 'New Medication'),
      dosageForm,
      dosageStrength,
      unitsPerDose,
      unitsPerPack,
      packPriceEur,
      intakeNote,
      customIntakeNote,
      color,
      icon: 'pill',
      minSpacingMinutesFromOthers: minSpacingMinutes,
      startDate,
      endDate: null,
      validFrom: todayKey,
      validTo: null,
      isPaused: false,
      pausedUntil: null,
      macroFrequency,
      cycleDaysOn,
      cycleDaysOff,
      fixedDurationDays,
      maxDosesPerDay,
      minHoursBetweenDoses,
      activeWindow,
      dayRangeStart,
      dayRangeEnd,
      weekdaysJson: JSON.stringify(weekdays),
      doseTimesJson: JSON.stringify(doseTimes),
      followupMinutes,
      maxRetries,
      weekendHolidayShift,
      weekendHolidayOffsetMinutes: weekendOffset,
      privacyMode,
      lowStockAlertDays: 10,
      isActive: true,
      createdAt: todayKey,
      updatedAt: todayKey,
    }),
    [
      existingRule,
      name,
      language,
      dosageForm,
      dosageStrength,
      unitsPerDose,
      unitsPerPack,
      packPriceEur,
      intakeNote,
      customIntakeNote,
      color,
      minSpacingMinutes,
      startDate,
      todayKey,
      macroFrequency,
      cycleDaysOn,
      cycleDaysOff,
      fixedDurationDays,
      maxDosesPerDay,
      minHoursBetweenDoses,
      activeWindow,
      dayRangeStart,
      dayRangeEnd,
      weekdays,
      doseTimes,
      followupMinutes,
      maxRetries,
      weekendHolidayShift,
      weekendOffset,
      privacyMode,
    ]
  );

  const livePhase = useMemo(() => getRulePhaseStatus(draftRule, todayKey), [draftRule, todayKey]);
  const liveSummary = useMemo(
    () => buildNaturalRuleSummary(draftRule, language),
    [draftRule, language]
  );

  // Check safety spacing warnings against other active scheduled rules
  const spacingWarnings = useMemo(() => {
    if (macroFrequency === 'AS_NEEDED') return [];
    const otherDoses: Array<{ rule: MedicationRuleDTO; effectiveHhMm: string }> = [];
    for (const r of allActiveRules) {
      if (existingRule && r.groupId === existingRule.groupId) continue;
      if (r.macroFrequency === 'AS_NEEDED') continue;
      for (const tm of parseJsonArray<string>(r.doseTimesJson, [])) {
        otherDoses.push({ rule: r, effectiveHhMm: tm });
      }
    }
    const found = [];
    for (const cand of doseTimes) {
      found.push(...checkSpacingConflicts(draftRule, cand, otherDoses));
    }
    return found;
  }, [macroFrequency, allActiveRules, existingRule, doseTimes, draftRule]);

  const handleDosesCountChange = (count: number) => {
    setDoseTimes(DEFAULT_TIMES_BY_COUNT[count] || ['08:00']);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiImageMime(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64Part = result.includes(',') ? result.split(',')[1] : result;
      setAiImageBase64(base64Part);
    };
    reader.readAsDataURL(file);
  };

  const handleRunAiScan = async () => {
    setAiScanning(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'SCAN_PRESCRIPTION',
          imageBase64: aiImageBase64,
          mimeType: aiImageMime,
          rawText: aiRawText,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Errore scanner AI');
      const ex = json.extracted;
      if (ex.name) setName(ex.name);
      if (ex.dosageStrength) setDosageStrength(ex.dosageStrength);
      if (ex.dosageForm) setDosageForm(ex.dosageForm);
      if (ex.unitsPerDose) setUnitsPerDose(Number(ex.unitsPerDose));
      if (ex.unitsPerPack) setUnitsPerPack(Number(ex.unitsPerPack));
      if (ex.intakeNote) setIntakeNote(ex.intakeNote);
      if (ex.macroFrequency) setMacroFrequency(ex.macroFrequency);
      if (ex.cycleDaysOn) setCycleDaysOn(Number(ex.cycleDaysOn));
      if (ex.cycleDaysOff) setCycleDaysOff(Number(ex.cycleDaysOff));
      if (ex.fixedDurationDays) setFixedDurationDays(Number(ex.fixedDurationDays));
      if (Array.isArray(ex.doseTimes) && ex.doseTimes.length > 0) {
        setDoseTimes(ex.doseTimes);
      }
      setAiConfidenceNote(
        ex.confidenceNote ||
          (language === 'it'
            ? 'Regola precompilata da Gemini AI: controlla dosaggi e orari prima di salvare.'
            : 'Pre-filled by Gemini AI: please review dosages and times before saving.')
      );
      setShowAiPanel(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore scansione');
    } finally {
      setAiScanning(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setError(
        language === 'it'
          ? 'Inserisci il nome del farmaco o integratore.'
          : 'Please enter the medication name.'
      );
      setStep(1);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draftRule,
          existingRuleId: existingRule?.id,
          initialInHandUnits: existingRule ? 0 : initialInHandUnits,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Errore salvataggio regola');
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore');
    } finally {
      setSaving(false);
    }
  };

  const weekdayLabels =
    language === 'it'
      ? [
          { d: 1, l: 'Lun' },
          { d: 2, l: 'Mar' },
          { d: 3, l: 'Mer' },
          { d: 4, l: 'Gio' },
          { d: 5, l: 'Ven' },
          { d: 6, l: 'Sab' },
          { d: 0, l: 'Dom' },
        ]
      : [
          { d: 1, l: 'Mon' },
          { d: 2, l: 'Tue' },
          { d: 3, l: 'Wed' },
          { d: 4, l: 'Thu' },
          { d: 5, l: 'Fri' },
          { d: 6, l: 'Sat' },
          { d: 0, l: 'Sun' },
        ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1F2D27]/55 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#E5DFD5] bg-[#FAF8F5] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5DFD5] bg-white px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-[#1F2D27]">
              {existingRule ? t.wizard.editTitle : t.wizard.createTitle}
            </h2>
            {existingRule && (
              <p className="text-[11px] text-[#4A7C59]">
                Versione v{existingRule.version} → v{existingRule.version + 1} (storico preservato)
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#FAF8F5] p-2 text-[#5C6B63] hover:bg-[#EFECE6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-[#E5DFD5] bg-[#F4F1EA] px-4 py-2.5 text-xs font-semibold">
          {[
            { s: 1, label: t.wizard.step1 },
            { s: 2, label: t.wizard.step2 },
            { s: 3, label: t.wizard.step3 },
          ].map((item) => (
            <button
              key={item.s}
              type="button"
              onClick={() => setStep(item.s as 1 | 2 | 3)}
              className={`rounded-xl py-2 text-center transition ${
                step === item.s
                  ? 'bg-[#4A7C59] text-white shadow-xs'
                  : 'bg-white/70 text-[#5C6B63]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="space-y-4 overflow-y-auto p-5">
          {/* Optional Gemini AI Prescription Scanner Banner */}
          {geminiScannerEnabled && !existingRule && (
            <div className="rounded-2xl border border-[#3B82A6]/30 bg-[#EBF5F9] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#256385]">
                  <Wand2 className="h-4 w-4" />
                  {t.wizard.aiScanBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAiPanel((v) => !v)}
                  className="rounded-xl bg-[#3B82A6] px-3 py-1 text-xs font-semibold text-white"
                >
                  {showAiPanel ? t.common.close : 'Scansiona'}
                </button>
              </div>

              {showAiPanel && (
                <div className="mt-3 space-y-2.5 border-t border-[#3B82A6]/20 pt-3">
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#3B82A6] bg-white py-2.5 text-xs font-semibold text-[#3B82A6]">
                    <Camera className="h-4 w-4" />
                    {aiImageBase64
                      ? 'Foto ricetta caricata ✓'
                      : 'Scatta o carica foto ricetta scritta'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  <textarea
                    rows={2}
                    value={aiRawText}
                    onChange={(e) => setAiRawText(e.target.value)}
                    placeholder="Oppure incolla il testo scritto dal medico (es. Rifaximina 200mg 2 cp ore 8 e 20 per 15 gg al mese)..."
                    className="w-full rounded-xl border border-[#CFE2EC] bg-white p-2.5 text-xs focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={aiScanning || (!aiImageBase64 && !aiRawText.trim())}
                    onClick={handleRunAiScan}
                    className="w-full rounded-xl bg-[#4A7C59] py-2 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    {aiScanning ? 'Analisi con Gemini 2.5 Flash...' : 'Estrai campi nella regola'}
                  </button>
                </div>
              )}
            </div>
          )}

          {aiConfidenceNote && (
            <div className="rounded-2xl border border-[#4A7C59]/30 bg-[#4A7C59]/10 px-3.5 py-2.5 text-xs text-[#2D5238]">
              ✨ {aiConfidenceNote}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.medName} *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Es. Normix / Vitamina D3 / Probiotico"
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3.5 py-2.5 text-sm focus:border-[#4A7C59] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.dosageStrength}
                  </label>
                  <input
                    type="text"
                    value={dosageStrength}
                    onChange={(e) => setDosageStrength(e.target.value)}
                    placeholder="200 mg"
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3.5 py-2.5 text-sm focus:border-[#4A7C59] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.dosageForm}
                  </label>
                  <select
                    value={dosageForm}
                    onChange={(e) => setDosageForm(e.target.value as DosageForm)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="compresse">{t.wizard.forms.compresse}</option>
                    <option value="bustine">{t.wizard.forms.bustine}</option>
                    <option value="gocce">{t.wizard.forms.gocce}</option>
                    <option value="fiale">{t.wizard.forms.fiale}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.unitsPerDose}
                  </label>
                  <input
                    type="number"
                    min={0.25}
                    step={0.5}
                    value={unitsPerDose}
                    onChange={(e) => setUnitsPerDose(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.unitsPerPack}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={unitsPerPack}
                    onChange={(e) => setUnitsPerPack(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.packPriceEur}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={packPriceEur}
                    onChange={(e) => setPackPriceEur(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  />
                </div>

                {!existingRule && (
                  <div>
                    <label className="block text-xs font-semibold text-[#46534C]">
                      {language === 'it' ? 'Scorta iniziale già in casa' : 'Initial units in hand'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={initialInHandUnits}
                      onChange={(e) => setInitialInHandUnits(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.intakeNote}
                  </label>
                  <select
                    value={intakeNote}
                    onChange={(e) => setIntakeNote(e.target.value as IntakeNoteType)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  >
                    <option value="A_STOMACO_VUOTO">{t.wizard.intakeNotes.A_STOMACO_VUOTO}</option>
                    <option value="A_STOMACO_PIENO">{t.wizard.intakeNotes.A_STOMACO_PIENO}</option>
                    <option value="PRIMA_DI_DORMIRE">{t.wizard.intakeNotes.PRIMA_DI_DORMIRE}</option>
                    <option value="LONTANO_DA_ALTRI">{t.wizard.intakeNotes.LONTANO_DA_ALTRI}</option>
                    <option value="CUSTOM">{t.wizard.intakeNotes.CUSTOM}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.minSpacingLabel}
                  </label>
                  <select
                    value={minSpacingMinutes}
                    onChange={(e) => setMinSpacingMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  >
                    <option value={0}>{language === 'it' ? 'Nessun vincolo' : 'None'}</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min (1 ora)</option>
                    <option value={120}>120 min (2 ore)</option>
                    <option value={180}>180 min (3 ore)</option>
                  </select>
                </div>
              </div>

              {intakeNote === 'CUSTOM' && (
                <input
                  type="text"
                  value={customIntakeNote}
                  onChange={(e) => setCustomIntakeNote(e.target.value)}
                  placeholder="Scrivi indicazione personalizzata (es. sciogliere in mezzo bicchiere d'acqua)"
                  className="w-full rounded-2xl border border-[#D8D0C5] bg-white px-3.5 py-2 text-sm"
                />
              )}

              <div>
                <label className="block text-xs font-semibold text-[#46534C]">
                  {language === 'it' ? 'Colore identificativo' : 'Accent color'}
                </label>
                <div className="mt-1.5 flex items-center gap-2.5">
                  {PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setColor(hex)}
                      style={{ backgroundColor: hex }}
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-white transition ${
                        color === hex ? 'ring-2 ring-offset-2 ring-[#1F2D27] scale-110' : ''
                      }`}
                    >
                      {color === hex && <Check className="h-4 w-4" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {/* Retroactive & Future Start Date Anchor */}
              <div className="rounded-2xl border border-[#DCE8E0] bg-white p-3.5">
                <label className="block text-xs font-semibold text-[#1F2D27]">
                  {t.wizard.startDateLabel}
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-sm font-medium"
                />
                <p className="mt-1.5 text-[11px] text-[#5C6B63]">{t.wizard.startDateHint}</p>
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#4A7C59]/12 px-3 py-1 text-xs font-semibold text-[#4A7C59]">
                  <Sparkles className="h-3.5 w-3.5" />
                  {language === 'it' ? livePhase.badgeTextIt : livePhase.badgeTextEn}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#46534C]">
                  {t.wizard.macroFrequencyLabel}
                </label>
                <select
                  value={macroFrequency}
                  onChange={(e) => setMacroFrequency(e.target.value as MacroFrequency)}
                  className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm font-medium"
                >
                  <option value="EVERY_MONTH">{t.wizard.macroFrequencies.EVERY_MONTH}</option>
                  <option value="ALTERNATE_MONTHS">{t.wizard.macroFrequencies.ALTERNATE_MONTHS}</option>
                  <option value="ON_OFF_CYCLE">{t.wizard.macroFrequencies.ON_OFF_CYCLE}</option>
                  <option value="ALTERNATE_WEEKS">{t.wizard.macroFrequencies.ALTERNATE_WEEKS}</option>
                  <option value="FIXED_DURATION">{t.wizard.macroFrequencies.FIXED_DURATION}</option>
                  <option value="AS_NEEDED">{t.wizard.macroFrequencies.AS_NEEDED}</option>
                </select>
              </div>

              {macroFrequency === 'ON_OFF_CYCLE' && (
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E5DFD5] bg-white p-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#4A7C59]">
                      {t.wizard.cycleDaysOn}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={cycleDaysOn}
                      onChange={(e) => setCycleDaysOn(Number(e.target.value) || 1)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C5] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#D97757]">
                      {t.wizard.cycleDaysOff}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={cycleDaysOff}
                      onChange={(e) => setCycleDaysOff(Number(e.target.value) || 1)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C5] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              {macroFrequency === 'FIXED_DURATION' && (
                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.fixedDurationDays}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={fixedDurationDays}
                    onChange={(e) => setFixedDurationDays(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}

              {macroFrequency === 'AS_NEEDED' ? (
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E5DFD5] bg-white p-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#46534C]">
                      {t.wizard.maxDosesPerDay}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={maxDosesPerDay}
                      onChange={(e) => setMaxDosesPerDay(Number(e.target.value) || 1)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C5] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#46534C]">
                      {t.wizard.minHoursBetweenDoses}
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={minHoursBetweenDoses}
                      onChange={(e) => setMinHoursBetweenDoses(Number(e.target.value) || 1)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C5] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[#46534C]">
                      {t.wizard.activeWindowLabel}
                    </label>
                    <select
                      value={activeWindow}
                      onChange={(e) => setActiveWindow(e.target.value as ActiveWindow)}
                      className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="ALL_DAYS">{t.wizard.activeWindows.ALL_DAYS}</option>
                      <option value="DAY_RANGE_OF_MONTH">
                        {t.wizard.activeWindows.DAY_RANGE_OF_MONTH}
                      </option>
                      <option value="SPECIFIC_WEEKDAYS">
                        {t.wizard.activeWindows.SPECIFIC_WEEKDAYS}
                      </option>
                    </select>
                  </div>

                  {activeWindow === 'DAY_RANGE_OF_MONTH' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#5C6B63]">Dal giorno</label>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dayRangeStart}
                          onChange={(e) => setDayRangeStart(Number(e.target.value) || 1)}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5C6B63]">Al giorno</label>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dayRangeEnd}
                          onChange={(e) => setDayRangeEnd(Number(e.target.value) || 15)}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {activeWindow === 'SPECIFIC_WEEKDAYS' && (
                    <div className="flex flex-wrap gap-2">
                      {weekdayLabels.map((item) => {
                        const active = weekdays.includes(item.d);
                        return (
                          <button
                            key={item.d}
                            type="button"
                            onClick={() =>
                              setWeekdays((prev) =>
                                prev.includes(item.d)
                                  ? prev.filter((x) => x !== item.d)
                                  : [...prev, item.d]
                              )
                            }
                            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                              active
                                ? 'bg-[#4A7C59] text-white'
                                : 'border border-[#D8D0C5] bg-white text-[#5C6B63]'
                            }`}
                          >
                            {item.l}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Daily Doses & 24h Time Pickers */}
                  <div className="rounded-2xl border border-[#E5DFD5] bg-white p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[#1F2D27]">
                        <Clock className="mr-1 inline h-3.5 w-3.5 text-[#4A7C59]" />
                        {t.wizard.dosesPerDayLabel}
                      </label>
                      <select
                        value={doseTimes.length}
                        onChange={(e) => handleDosesCountChange(Number(e.target.value))}
                        className="rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold"
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} {language === 'it' ? 'al giorno' : '/ day'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {doseTimes.map((tm, idx) => (
                        <div key={idx}>
                          <span className="text-[10px] font-semibold text-[#5C6B63]">
                            Dose #{idx + 1} (24h)
                          </span>
                          <input
                            type="time"
                            value={tm}
                            onChange={(e) => {
                              const next = [...doseTimes];
                              next[idx] = e.target.value;
                              setDoseTimes(next);
                            }}
                            className="mt-0.5 w-full rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-2.5 py-2 text-sm font-semibold"
                          />
                        </div>
                      ))}
                    </div>

                    {spacingWarnings.length > 0 && (
                      <div className="rounded-xl bg-[#FFF4EC] border border-[#D97757]/40 p-2.5 text-xs text-[#9C4427]">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {t.today.spacingWarningTitle}
                        </div>
                        {spacingWarnings.map((w, i) => (
                          <p key={i} className="mt-0.5 text-[11px]">
                            • Vicino a <strong>{w.conflictingRuleName}</strong> ({w.conflictingDoseTime}
                            ): {w.distanceMinutes} min (consigliati ≥ {w.requiredMinutes} min).
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.followupLabel}
                  </label>
                  <select
                    value={followupMinutes}
                    onChange={(e) => setFollowupMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  >
                    <option value={0}>{language === 'it' ? 'Disattivato' : 'Off'}</option>
                    <option value={15}>Dopo 15 minuti</option>
                    <option value={30}>Dopo 30 minuti</option>
                    <option value={45}>Dopo 45 minuti</option>
                    <option value={60}>Dopo 60 minuti</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#46534C]">
                    {t.wizard.retriesLabel}
                  </label>
                  <select
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(Number(e.target.value))}
                    className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-white px-3 py-2.5 text-sm"
                  >
                    <option value={0}>0 solleciti</option>
                    <option value={1}>1 sollecito</option>
                    <option value={2}>2 solleciti</option>
                  </select>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E5DFD5] bg-white p-4 space-y-3">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-[#1F2D27]">
                    {t.wizard.weekendShiftLabel}
                  </span>
                  <input
                    type="checkbox"
                    checked={weekendHolidayShift}
                    onChange={(e) => setWeekendHolidayShift(e.target.checked)}
                    className="h-4 w-4 accent-[#4A7C59]"
                  />
                </label>

                {weekendHolidayShift && (
                  <div>
                    <label className="block text-xs text-[#5C6B63]">
                      {t.wizard.weekendOffsetLabel}
                    </label>
                    <select
                      value={weekendOffset}
                      onChange={(e) => setWeekendOffset(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-sm"
                    >
                      <option value={30}>+30 minuti</option>
                      <option value={60}>+1 ora (+60 min)</option>
                      <option value={90}>+1 ora e 30 min (+90 min)</option>
                      <option value={120}>+2 ore (+120 min)</option>
                      <option value={180}>+3 ore (+180 min)</option>
                    </select>
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#E5DFD5] bg-white p-4">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="h-5 w-5 text-[#3B82A6]" />
                  <span className="text-sm font-medium text-[#1F2D27]">
                    {t.wizard.privacyModeLabel}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={privacyMode}
                  onChange={(e) => setPrivacyMode(e.target.checked)}
                  className="h-4 w-4 accent-[#4A7C59]"
                />
              </label>
            </div>
          )}

          {/* Live Natural-Language Summary Card */}
          <div className="rounded-2xl border border-[#4A7C59]/30 bg-[#F3F8F5] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A7C59]">
              {t.wizard.liveSummaryTitle}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#1F2D27]">{liveSummary}</p>
          </div>

          {error && (
            <div className="rounded-2xl bg-[#D97757]/15 px-3.5 py-2.5 text-xs font-medium text-[#A8482B]">
              {error}
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between border-t border-[#E5DFD5] bg-white px-5 py-3.5">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
              className="rounded-2xl border border-[#D8D0C5] px-4 py-2 text-sm font-medium text-[#46534C]"
            >
              {t.common.back}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl px-4 py-2 text-sm font-medium text-[#5C6B63]"
            >
              {t.common.cancel}
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              className="rounded-2xl bg-[#4A7C59] px-6 py-2.5 text-sm font-semibold text-white shadow-xs"
            >
              {t.common.next}
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="rounded-2xl bg-[#D97757] px-6 py-2.5 text-sm font-semibold text-white shadow-md disabled:opacity-50"
            >
              {saving ? t.common.loading : t.common.save}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
