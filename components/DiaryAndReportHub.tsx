'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  History,
  Printer,
  Smile,
  Zap,
} from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { parseJsonArray } from '@/lib/ruleEngine';
import {
  AppLanguage,
  DailyDiaryDTO,
  DoseLogDTO,
  DoseStatus,
  MedicationRuleDTO,
} from '@/lib/types';

interface DiaryAndReportHubProps {
  language: AppLanguage;
  todayKey: string;
  rules: MedicationRuleDTO[];
  doseLogs: DoseLogDTO[];
  todayDiary: DailyDiaryDTO | null;
  dailyDiaries: DailyDiaryDTO[];
  onRefresh: () => Promise<void>;
}

const SYMPTOM_TAGS_IT = [
  'Digestione regolare',
  'Sonno ristoratore',
  'Stanchezza lieve',
  'Gonfiore addominale',
  'Mal di testa',
  'Nausea',
  'Reflusso',
];

const SYMPTOM_TAGS_EN = [
  'Smooth digestion',
  'Restful sleep',
  'Mild fatigue',
  'Bloating',
  'Headache',
  'Nausea',
  'Acid reflux',
];

export default function DiaryAndReportHub({
  language,
  todayKey,
  rules,
  doseLogs,
  todayDiary,
  dailyDiaries,
  onRefresh,
}: DiaryAndReportHubProps) {
  const t = getDictionary(language);
  const rulesById = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);

  // Symptom Editor State
  const [mood, setMood] = useState<number>(todayDiary?.moodScore ?? 4);
  const [energy, setEnergy] = useState<number>(todayDiary?.energyScore ?? 4);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>(
    parseJsonArray<string>(todayDiary?.symptomsJson, [])
  );
  const [notes, setNotes] = useState<string>(todayDiary?.notes ?? '');
  const [savingDiary, setSavingDiary] = useState(false);

  // Retroactive Audit Edit Modal State
  const [editingLog, setEditingLog] = useState<DoseLogDTO | null>(null);
  const [newStatus, setNewStatus] = useState<DoseStatus>('CONFIRMED');
  const [auditReason, setAuditReason] = useState('');

  // Adherence statistics
  const scheduledLogs = doseLogs.filter((l) => !l.isPrn);
  const confirmedCount = scheduledLogs.filter((l) => l.status === 'CONFIRMED').length;
  const adherencePct =
    scheduledLogs.length > 0 ? Math.round((confirmedCount / scheduledLogs.length) * 100) : 100;
  const prnLogsCount = doseLogs.filter((l) => l.isPrn).length;

  const allAuditEntries = useMemo(() => {
    const entries: Array<{
      id: string;
      medName: string;
      dateKey: string;
      timeSlot: string;
      previousStatus: string;
      newStatus: string;
      reason?: string | null;
      editedAt: string;
    }> = [];
    for (const log of doseLogs) {
      const medName = rulesById.get(log.ruleId)?.name || 'Terapia';
      for (const a of log.auditLogs || []) {
        entries.push({
          id: a.id,
          medName,
          dateKey: log.dateKey,
          timeSlot: log.timeSlot,
          previousStatus: a.previousStatus,
          newStatus: a.newStatus,
          reason: a.reason,
          editedAt: a.editedAt,
        });
      }
    }
    return entries.sort((a, b) => b.editedAt.localeCompare(a.editedAt));
  }, [doseLogs, rulesById]);

  const handleSaveDiary = async () => {
    setSavingDiary(true);
    try {
      await fetch('/api/diary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: todayKey,
          moodScore: mood,
          energyScore: energy,
          symptoms: selectedSymptoms,
          notes,
        }),
      });
      await onRefresh();
    } finally {
      setSavingDiary(false);
    }
  };

  const handleSaveRetroactiveEdit = async () => {
    if (!editingLog) return;
    await fetch('/api/doses/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'RETROACTIVE_EDIT',
        doseLogId: editingLog.id,
        newStatus,
        auditReason:
          auditReason.trim() ||
          (language === 'it' ? 'Correzione manuale dal Diario' : 'Manual Diary correction'),
      }),
    });
    setEditingLog(null);
    setAuditReason('');
    await onRefresh();
  };

  const symptomCatalog = language === 'it' ? SYMPTOM_TAGS_IT : SYMPTOM_TAGS_EN;

  return (
    <div className="space-y-4">
      {/* Header + Doctor Report Print/PDF Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xs">
        <div>
          <h2 className="text-lg font-bold text-[#1F2D27]">{t.diary.title}</h2>
          <p className="mt-0.5 text-xs text-[#5C6B63]">{t.diary.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-2 rounded-2xl bg-[#4A7C59] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#3D684A]"
        >
          <Printer className="h-4 w-4" />
          {t.diary.printReportBtn}
        </button>
      </div>

      {/* Summary Medical KPIs (Visible on Screen & Print Doctor Report) */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4 text-center">
          <div className="text-xs text-[#5C6B63]">{t.diary.adherenceRate}</div>
          <div className="mt-1 text-2xl font-extrabold text-[#4A7C59]">{adherencePct}%</div>
          <div className="text-[11px] text-[#6E7D75]">
            {confirmedCount}/{scheduledLogs.length} {t.common.doses}
          </div>
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4 text-center">
          <div className="text-xs text-[#5C6B63]">Dosi PRN (Al bisogno)</div>
          <div className="mt-1 text-2xl font-extrabold text-[#7C6A96]">{prnLogsCount}</div>
          <div className="text-[11px] text-[#6E7D75]">ultimi 30 gg</div>
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-4 text-center">
          <div className="text-xs text-[#5C6B63]">Modifiche Audit</div>
          <div className="mt-1 text-2xl font-extrabold text-[#3B82A6]">
            {allAuditEntries.length}
          </div>
          <div className="text-[11px] text-[#6E7D75]">tracciate</div>
        </div>
      </div>

      {/* Daily Symptom & Wellbeing Tracker */}
      <div className="no-print rounded-3xl border border-[#DCE8E0] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1F2D27]">
            {t.diary.symptomCardTitle} ({todayKey})
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#46534C]">
              <Smile className="h-4 w-4 text-[#4A7C59]" />
              {t.diary.moodLabel} (1–5)
            </label>
            <div className="mt-2 flex gap-2">
              {[1, 2, 3, 4, 5].map((score) => (
                <button
                  key={score}
                  type="button"
                  onClick={() => setMood(score)}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    mood === score
                      ? 'bg-[#4A7C59] text-white'
                      : 'border border-[#E5DFD5] bg-[#FAF8F5] text-[#5C6B63]'
                  }`}
                >
                  {score}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#46534C]">
              <Zap className="h-4 w-4 text-[#D97757]" />
              {t.diary.energyLabel} (1–5)
            </label>
            <div className="mt-2 flex gap-2">
              {[1, 2, 3, 4, 5].map((score) => (
                <button
                  key={score}
                  type="button"
                  onClick={() => setEnergy(score)}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
                    energy === score
                      ? 'bg-[#D97757] text-white'
                      : 'border border-[#E5DFD5] bg-[#FAF8F5] text-[#5C6B63]'
                  }`}
                >
                  {score}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#46534C]">
            {t.diary.symptomsLabel}
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {symptomCatalog.map((tag) => {
              const active = selectedSymptoms.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setSelectedSymptoms((prev) =>
                      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
                    )
                  }
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#3B82A6] text-white'
                      : 'border border-[#E5DFD5] bg-[#FAF8F5] text-[#46534C]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t.diary.notesPlaceholder}
          className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] p-3 text-xs focus:border-[#4A7C59] focus:outline-none"
        />

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingDiary}
            onClick={handleSaveDiary}
            className="rounded-2xl bg-[#4A7C59] px-5 py-2 text-xs font-semibold text-white shadow-2xs"
          >
            {savingDiary ? t.common.loading : t.common.save}
          </button>
        </div>
      </div>

      {/* Printable Active Therapy Summary (Included in Doctor Report) */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
          <FileText className="h-4 w-4 text-[#4A7C59]" />
          Piano Terapeutico Attivo (Riepilogo per il Medico Curante)
        </div>
        <div className="divide-y divide-[#F0ECE4] text-xs">
          {rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <span className="font-bold text-[#1F2D27]">{r.name}</span>{' '}
                {r.dosageStrength && <span className="text-[#5C6B63]">({r.dosageStrength})</span>}
                <div className="text-[11px] text-[#5C6B63]">
                  {r.unitsPerDose} {r.dosageForm} • Ciclo: {r.macroFrequency} • Inizio:{' '}
                  {r.startDate}
                </div>
              </div>
              <span className="rounded-full bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#4A7C59]">
                v{r.version}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Automated Dose Log Timeline + Retroactive Edit Button */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#1F2D27]">
          Cronologia Assunzioni (Tocca Modifica per rettifica retroattiva)
        </h3>

        <div className="space-y-2">
          {[...doseLogs]
            .sort((a, b) => b.effectiveAt.localeCompare(a.effectiveAt))
            .map((log) => {
              const rule = rulesById.get(log.ruleId);
              return (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F0ECE4] bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#1F2D27]">
                      {rule?.name || 'Farmaco'}{' '}
                      {log.isPrn && (
                        <span className="ml-1 rounded-full bg-[#7C6A96]/15 px-2 py-0.5 text-[10px] text-[#7C6A96]">
                          PRN
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#5C6B63]">
                      {log.dateKey} • Slot {log.timeSlot}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        log.status === 'CONFIRMED'
                          ? 'bg-[#4A7C59]/15 text-[#356343]'
                          : log.status === 'SKIPPED' || log.status === 'MISSED'
                          ? 'bg-[#D97757]/15 text-[#A8482B]'
                          : 'bg-[#3B82A6]/15 text-[#256385]'
                      }`}
                    >
                      {log.status}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingLog(log);
                        setNewStatus(log.status === 'CONFIRMED' ? 'SKIPPED' : 'CONFIRMED');
                      }}
                      className="no-print inline-flex items-center gap-1 rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#46534C] hover:border-[#4A7C59]"
                    >
                      <Edit3 className="h-3 w-3" />
                      {t.common.edit}
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* Certified Audit Trail */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
          <History className="h-4 w-4 text-[#3B82A6]" />
          {t.diary.auditHistoryTitle}
        </div>

        {allAuditEntries.length === 0 ? (
          <p className="text-xs text-[#6E7D75]">
            Nessuna modifica retroattiva registrata finora.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {allAuditEntries.map((a) => (
              <div
                key={a.id}
                className="rounded-2xl border border-[#EBF2F6] bg-[#F7FAFC] px-3.5 py-2.5"
              >
                <div className="flex flex-wrap justify-between gap-1 font-semibold text-[#1F2D27]">
                  <span>
                    {a.medName} ({a.dateKey} • {a.timeSlot})
                  </span>
                  <span className="text-[11px] text-[#5C6B63]">
                    {new Date(a.editedAt).toLocaleString()}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[#256385]">
                  Stato: <strong>{a.previousStatus}</strong> → <strong>{a.newStatus}</strong>
                  {a.reason ? ` • Motivo: "${a.reason}"` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Wellbeing Diary History (for Doctor Report) */}
      {dailyDiaries.length > 0 && (
        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-2.5">
          <h3 className="text-sm font-bold text-[#1F2D27]">Storico Sintomi & Note Giornaliere</h3>
          {dailyDiaries.map((d) => {
            const sym = parseJsonArray<string>(d.symptomsJson, []);
            return (
              <div
                key={d.id}
                className="rounded-2xl border border-[#F0ECE4] bg-[#FAF8F5] p-3 text-xs"
              >
                <div className="flex justify-between font-bold text-[#1F2D27]">
                  <span>{d.dateKey}</span>
                  <span>
                    Umore: {d.moodScore ?? '—'}/5 • Energia: {d.energyScore ?? '—'}/5
                  </span>
                </div>
                {sym.length > 0 && (
                  <div className="mt-1 text-[11px] text-[#3B82A6] font-medium">
                    {sym.join(' • ')}
                  </div>
                )}
                {d.notes && <p className="mt-1 text-[11px] text-[#46534C]">{d.notes}</p>}
              </div>
            );
          })}
        </div>
      )}

      {/* Retroactive Status Edit Modal */}
      {editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2D27]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[#1F2D27]">{t.diary.editStatusTitle}</h3>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#46534C]">Nuovo stato</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as DoseStatus)}
                className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2.5 text-sm font-semibold"
              >
                <option value="CONFIRMED">CONFIRMED (Assunta)</option>
                <option value="SKIPPED">SKIPPED (Saltata volontariamente)</option>
                <option value="MISSED">MISSED (Dimenticata)</option>
                <option value="SCHEDULED">SCHEDULED (In programma)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#46534C]">
                Motivazione (Audit Trail)
              </label>
              <input
                type="text"
                value={auditReason}
                onChange={(e) => setAuditReason(e.target.value)}
                placeholder={t.diary.auditReasonPlaceholder}
                className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#5C6B63]"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleSaveRetroactiveEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4A7C59] px-4 py-2 text-xs font-semibold text-white"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t.common.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
