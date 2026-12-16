import Holidays from 'date-holidays';
import {
  AppLanguage,
  DoseLogDTO,
  LongTermForecastResult,
  MedicationRuleDTO,
  MonthlyProjectionBucket,
  OrderBatchRecommendation,
  PhaseStatusInfo,
  SpacingConflictWarning,
  StockBatchDTO,
  StockSimulationResult,
  TimezoneBehavior,
} from './types';

const holidayInstances = new Map<string, Holidays>();

function getHolidayEngine(countryCode: string): Holidays {
  const code = (countryCode || 'IT').toUpperCase();
  let engine = holidayInstances.get(code);
  if (!engine) {
    engine = new Holidays(code);
    holidayInstances.set(code, engine);
  }
  return engine;
}

/**
 * Parses "YYYY-MM-DD" into a UTC noon Date so calendar math is immune to DST shifts.
 */
export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

export function formatDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayDateKeyInTimezone(timezone = 'Europe/Rome', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return now.toISOString().slice(0, 10);
}

export function addDays(dateKey: string, days: number): string {
  const dt = parseDateKey(dateKey);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatDateKey(dt);
}

export function diffDays(fromDateKey: string, toDateKey: string): number {
  const a = parseDateKey(fromDateKey).getTime();
  const b = parseDateKey(toDateKey).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function diffCalendarMonths(fromDateKey: string, toDateKey: string): number {
  const [fy, fm] = fromDateKey.split('-').map(Number);
  const [ty, tm] = toDateKey.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function getDayOfMonth(dateKey: string): number {
  return Number(dateKey.split('-')[2]);
}

export function getWeekday(dateKey: string): number {
  // 0 = Sunday ... 6 = Saturday
  return parseDateKey(dateKey).getUTCDay();
}

export function parseJsonArray<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function parseHhMmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 8) * 60 + (Number.isFinite(m) ? m : 0);
}

export function formatMinutesToHhMm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function isWeekendOrPublicHoliday(
  dateKey: string,
  countryCode = 'IT'
): { isWeekend: boolean; isPublicHoliday: boolean; holidayName?: string } {
  const weekday = getWeekday(dateKey);
  const isWeekend = weekday === 0 || weekday === 6;
  const [y, m, d] = dateKey.split('-').map(Number);
  const localCheckDate = new Date(y, m - 1, d, 12, 0, 0);
  const hd = getHolidayEngine(countryCode);
  const res = hd.isHoliday(localCheckDate);
  const publicHol = Array.isArray(res)
    ? res.find((h) => h.type === 'public' || h.type === 'bank')
    : undefined;

  return {
    isWeekend,
    isPublicHoliday: Boolean(publicHol),
    holidayName: publicHol?.name,
  };
}

/**
 * Resolves a dateKey + HH:mm into a UTC ISO string respecting timezoneBehavior.
 */
export function resolveWallClockToIso(
  dateKey: string,
  hhmm: string,
  timezoneBehavior: TimezoneBehavior,
  homeTimezone: string,
  currentClientTimezone?: string
): string {
  const targetTz =
    timezoneBehavior === 'LOCAL_WALL_CLOCK'
      ? currentClientTimezone || homeTimezone || 'Europe/Rome'
      : homeTimezone || 'Europe/Rome';

  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);

  // Estimate UTC instant corresponding to wall clock time in targetTz
  const approxUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: targetTz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const parts = fmt.formatToParts(approxUtc);
    const py = Number(parts.find((p) => p.type === 'year')?.value ?? y);
    const pm = Number(parts.find((p) => p.type === 'month')?.value ?? m);
    const pd = Number(parts.find((p) => p.type === 'day')?.value ?? d);
    let ph = Number(parts.find((p) => p.type === 'hour')?.value ?? hh);
    if (ph === 24) ph = 0;
    const pmin = Number(parts.find((p) => p.type === 'minute')?.value ?? mm);

    const renderedAsUtc = Date.UTC(py, pm - 1, pd, ph, pmin, 0);
    const offsetMs = renderedAsUtc - approxUtc.getTime();
    return new Date(approxUtc.getTime() - offsetMs).toISOString();
  } catch {
    return approxUtc.toISOString();
  }
}

/**
 * Checks whether a rule is paused on a specific dateKey.
 */
export function isRulePausedOnDate(rule: MedicationRuleDTO, dateKey: string): boolean {
  if (!rule.isPaused) return false;
  if (rule.pausedUntil && dateKey >= rule.pausedUntil) {
    return false;
  }
  return true;
}

/**
 * Evaluates whether a rule has active scheduled doses on `dateKey`,
 * anchored mathematically to `rule.startDate` (supports past, today, and future dates).
 */
export function isRuleScheduledOnDate(
  rule: MedicationRuleDTO,
  dateKey: string,
  options?: { ignoreValidFromForFutureSim?: boolean }
): boolean {
  if (!rule.isActive) return false;
  if (rule.macroFrequency === 'AS_NEEDED') return false;

  // Versioning window check
  if (!options?.ignoreValidFromForFutureSim && rule.validFrom && dateKey < rule.validFrom) {
    // Allow if validFrom <= startDate for future rules
    if (dateKey < rule.startDate) return false;
  }
  if (rule.validTo && dateKey > rule.validTo) return false;

  // Anchor boundaries
  if (dateKey < rule.startDate) return false;
  if (rule.endDate && dateKey > rule.endDate) return false;

  // Temporary pause check
  if (isRulePausedOnDate(rule, dateKey)) return false;

  const daysSinceStart = diffDays(rule.startDate, dateKey);

  // 1. Macro-frequency evaluation
  switch (rule.macroFrequency) {
    case 'EVERY_MONTH':
      break;
    case 'ALTERNATE_MONTHS': {
      const monthDiff = diffCalendarMonths(rule.startDate, dateKey);
      if (monthDiff < 0 || monthDiff % 2 !== 0) return false;
      break;
    }
    case 'ON_OFF_CYCLE': {
      const daysOn = Math.max(1, rule.cycleDaysOn ?? 15);
      const daysOff = Math.max(1, rule.cycleDaysOff ?? 15);
      const cycleLen = daysOn + daysOff;
      const posInCycle = daysSinceStart % cycleLen;
      if (posInCycle >= daysOn) return false;
      break;
    }
    case 'ALTERNATE_WEEKS': {
      const weekIndex = Math.floor(daysSinceStart / 7);
      if (weekIndex % 2 !== 0) return false;
      break;
    }
    case 'FIXED_DURATION': {
      const totalDays = Math.max(1, rule.fixedDurationDays ?? 7);
      if (daysSinceStart >= totalDays) return false;
      break;
    }
    default:
      break;
  }

  // 2. Active Window within period
  if (rule.activeWindow === 'DAY_RANGE_OF_MONTH') {
    const dom = getDayOfMonth(dateKey);
    const startDom = rule.dayRangeStart ?? 1;
    const endDom = rule.dayRangeEnd ?? 15;
    if (dom < startDom || dom > endDom) return false;
  } else if (rule.activeWindow === 'SPECIFIC_WEEKDAYS') {
    const weekdays = parseJsonArray<number>(rule.weekdaysJson, [1, 2, 3, 4, 5]);
    if (weekdays.length > 0 && !weekdays.includes(getWeekday(dateKey))) {
      return false;
    }
  }

  return true;
}

/**
 * Computes human-readable phase status badge (including retroactive start anchor & future start countdown).
 */
export function getRulePhaseStatus(rule: MedicationRuleDTO, todayKey: string): PhaseStatusInfo {
  if (rule.macroFrequency === 'AS_NEEDED') {
    const maxPartIt = rule.maxDosesPerDay ? `max ${rule.maxDosesPerDay}/giorno` : 'libero';
    const maxPartEn = rule.maxDosesPerDay ? `max ${rule.maxDosesPerDay}/day` : 'flexible';
    return {
      phaseType: 'PRN',
      daysSinceStart: Math.max(0, diffDays(rule.startDate, todayKey)),
      daysUntilStart: 0,
      badgeTextIt: `Al bisogno (PRN • ${maxPartIt})`,
      badgeTextEn: `As needed (PRN • ${maxPartEn})`,
    };
  }

  if (isRulePausedOnDate(rule, todayKey)) {
    const untilIt = rule.pausedUntil ? ` fino al ${rule.pausedUntil}` : '';
    const untilEn = rule.pausedUntil ? ` until ${rule.pausedUntil}` : '';
    return {
      phaseType: 'PAUSED',
      daysSinceStart: Math.max(0, diffDays(rule.startDate, todayKey)),
      daysUntilStart: 0,
      badgeTextIt: `In pausa temporanea${untilIt}`,
      badgeTextEn: `Temporarily paused${untilEn}`,
    };
  }

  if (todayKey < rule.startDate) {
    const daysUntil = diffDays(todayKey, rule.startDate);
    return {
      phaseType: 'FUTURE_SCHEDULED',
      daysSinceStart: 0,
      daysUntilStart: daysUntil,
      badgeTextIt: `Programmata (inizia tra ${daysUntil} ${daysUntil === 1 ? 'giorno' : 'giorni'})`,
      badgeTextEn: `Scheduled (starts in ${daysUntil} ${daysUntil === 1 ? 'day' : 'days'})`,
    };
  }

  const daysSinceStart = diffDays(rule.startDate, todayKey);
  const startedRetroIt =
    daysSinceStart > 0 ? `Terapia avviata da ${daysSinceStart} gg: ` : 'Iniziata oggi: ';
  const startedRetroEn =
    daysSinceStart > 0 ? `Started ${daysSinceStart}d ago: ` : 'Started today: ';

  if (rule.endDate && todayKey > rule.endDate) {
    return {
      phaseType: 'COMPLETED',
      daysSinceStart,
      daysUntilStart: 0,
      badgeTextIt: 'Ciclo concluso',
      badgeTextEn: 'Therapy completed',
    };
  }

  if (rule.macroFrequency === 'FIXED_DURATION') {
    const total = Math.max(1, rule.fixedDurationDays ?? 7);
    if (daysSinceStart >= total) {
      return {
        phaseType: 'COMPLETED',
        daysSinceStart,
        daysUntilStart: 0,
        badgeTextIt: `Ciclo di ${total} giorni completato`,
        badgeTextEn: `${total}-day course completed`,
      };
    }
    const dayNum = daysSinceStart + 1;
    return {
      phaseType: 'ACTIVE_ON',
      daysSinceStart,
      daysUntilStart: 0,
      cycleDayIndex: dayNum,
      cyclePhaseTotal: total,
      badgeTextIt: `${startedRetroIt}oggi giorno ${dayNum}/${total}`,
      badgeTextEn: `${startedRetroEn}today is day ${dayNum}/${total}`,
    };
  }

  if (rule.macroFrequency === 'ON_OFF_CYCLE') {
    const daysOn = Math.max(1, rule.cycleDaysOn ?? 15);
    const daysOff = Math.max(1, rule.cycleDaysOff ?? 15);
    const pos = daysSinceStart % (daysOn + daysOff);
    if (pos < daysOn) {
      const dayNum = pos + 1;
      return {
        phaseType: 'ACTIVE_ON',
        daysSinceStart,
        daysUntilStart: 0,
        cycleDayIndex: dayNum,
        cyclePhaseTotal: daysOn,
        badgeTextIt: `${startedRetroIt}oggi sei al giorno ${dayNum}/${daysOn} ON`,
        badgeTextEn: `${startedRetroEn}today is day ${dayNum}/${daysOn} ON`,
      };
    } else {
      const offDayNum = pos - daysOn + 1;
      return {
        phaseType: 'REST_OFF',
        daysSinceStart,
        daysUntilStart: 0,
        cycleDayIndex: offDayNum,
        cyclePhaseTotal: daysOff,
        badgeTextIt: `${startedRetroIt}pausa ciclo giorno ${offDayNum}/${daysOff} OFF`,
        badgeTextEn: `${startedRetroEn}rest phase day ${offDayNum}/${daysOff} OFF`,
      };
    }
  }

  if (rule.macroFrequency === 'ALTERNATE_MONTHS') {
    const monthDiff = diffCalendarMonths(rule.startDate, todayKey);
    const isOn = monthDiff % 2 === 0 && isRuleScheduledOnDate(rule, todayKey, { ignoreValidFromForFutureSim: true });
    if (monthDiff % 2 === 0) {
      return {
        phaseType: isOn ? 'ACTIVE_ON' : 'REST_OFF',
        daysSinceStart,
        daysUntilStart: 0,
        badgeTextIt: isOn ? 'Mese ATTIVO (mesi alterni)' : 'Mese attivo (fuori finestra giorni)',
        badgeTextEn: isOn ? 'ACTIVE Month (alternating months)' : 'Active month (outside day window)',
      };
    }
    return {
      phaseType: 'REST_OFF',
      daysSinceStart,
      daysUntilStart: 0,
      badgeTextIt: 'Mese di PAUSA (mesi alterni)',
      badgeTextEn: 'OFF Month (alternating months)',
    };
  }

  const activeToday = isRuleScheduledOnDate(rule, todayKey, { ignoreValidFromForFutureSim: true });
  return {
    phaseType: activeToday ? 'ACTIVE_ON' : 'REST_OFF',
    daysSinceStart,
    daysUntilStart: 0,
    badgeTextIt: activeToday ? 'Attiva oggi' : 'Giorno di riposo programmato',
    badgeTextEn: activeToday ? 'Active today' : 'Scheduled rest day',
  };
}

/**
 * Generates effective dose slots for a rule on a specific dateKey (>= today for active logs),
 * applying weekend/national holiday auto-shift when enabled.
 */
export function getScheduledSlotsForDate(
  rule: MedicationRuleDTO,
  dateKey: string,
  countryCode = 'IT'
): Array<{
  baseTime: string;
  effectiveTime: string;
  isShifted: boolean;
  holidayName?: string;
}> {
  if (!isRuleScheduledOnDate(rule, dateKey, { ignoreValidFromForFutureSim: true })) {
    return [];
  }
  const times = parseJsonArray<string>(rule.doseTimesJson, ['08:00']);
  const hol = isWeekendOrPublicHoliday(dateKey, countryCode);
  const shouldShift = rule.weekendHolidayShift && (hol.isWeekend || hol.isPublicHoliday);
  const offset = shouldShift ? rule.weekendHolidayOffsetMinutes : 0;

  return times.map((baseTime) => {
    const baseMins = parseHhMmToMinutes(baseTime);
    // Primarily shift morning/daytime doses or all doses according to offset while clamping <= 23:59
    const effectiveTime = shouldShift ? formatMinutesToHhMm(baseMins + offset) : baseTime;
    return {
      baseTime,
      effectiveTime,
      isShifted: shouldShift && effectiveTime !== baseTime,
      holidayName: hol.holidayName,
    };
  });
}

/**
 * Validates PRN (As-Needed) dose eligibility against maxDosesPerDay and minHoursBetweenDoses.
 */
export function evaluatePrnEligibility(
  rule: MedicationRuleDTO,
  todayPrnLogs: DoseLogDTO[],
  now = new Date()
): {
  canTake: boolean;
  dosesTakenToday: number;
  maxDosesPerDay: number | null;
  nextAvailableAt?: string;
  reasonIt?: string;
  reasonEn?: string;
} {
  const confirmedToday = todayPrnLogs.filter((l) => l.status === 'CONFIRMED');
  const dosesTakenToday = confirmedToday.length;
  const maxDoses = rule.maxDosesPerDay ?? null;

  if (maxDoses && dosesTakenToday >= maxDoses) {
    return {
      canTake: false,
      dosesTakenToday,
      maxDosesPerDay: maxDoses,
      reasonIt: `Limite giornaliero raggiunto (${dosesTakenToday}/${maxDoses} dosi oggi).`,
      reasonEn: `Daily maximum reached (${dosesTakenToday}/${maxDoses} doses today).`,
    };
  }

  if (rule.minHoursBetweenDoses && confirmedToday.length > 0) {
    const latestTs = Math.max(
      ...confirmedToday.map((l) => new Date(l.confirmedAt || l.effectiveAt).getTime())
    );
    const minMs = rule.minHoursBetweenDoses * 3_600_000;
    const nextAllowed = latestTs + minMs;
    if (now.getTime() < nextAllowed) {
      const nextIso = new Date(nextAllowed).toISOString();
      const minsLeft = Math.ceil((nextAllowed - now.getTime()) / 60_000);
      return {
        canTake: false,
        dosesTakenToday,
        maxDosesPerDay: maxDoses,
        nextAvailableAt: nextIso,
        reasonIt: `Attendi altri ${minsLeft} min per rispettare l'intervallo minimo di ${rule.minHoursBetweenDoses}h.`,
        reasonEn: `Please wait ${minsLeft} min to respect the ${rule.minHoursBetweenDoses}h minimum interval.`,
      };
    }
  }

  return {
    canTake: true,
    dosesTakenToday,
    maxDosesPerDay: maxDoses,
  };
}

/**
 * Checks spacing conflicts between a candidate time ("HH:mm") for targetRule and other doses on the same day.
 */
export function checkSpacingConflicts(
  targetRule: MedicationRuleDTO,
  candidateHhMm: string,
  otherDosesOnDay: Array<{
    doseId?: string;
    rule: MedicationRuleDTO;
    effectiveHhMm: string;
  }>,
  excludeDoseId?: string
): SpacingConflictWarning[] {
  const targetMins = parseHhMmToMinutes(candidateHhMm);
  const warnings: SpacingConflictWarning[] = [];

  for (const item of otherDosesOnDay) {
    if (excludeDoseId && item.doseId === excludeDoseId) continue;
    const otherMins = parseHhMmToMinutes(item.effectiveHhMm);
    const dist = Math.abs(targetMins - otherMins);

    if (item.rule.groupId === targetRule.groupId) {
      // Same drug overlap warning (< 60 minutes)
      if (dist < 60) {
        warnings.push({
          conflictingRuleName: `${item.rule.name} (stesso farmaco)`,
          conflictingDoseTime: item.effectiveHhMm,
          distanceMinutes: dist,
          requiredMinutes: 60,
        });
      }
      continue;
    }

    const requiredSpacing = Math.max(
      targetRule.minSpacingMinutesFromOthers || 0,
      item.rule.minSpacingMinutesFromOthers || 0
    );
    if (requiredSpacing > 0 && dist < requiredSpacing) {
      warnings.push({
        conflictingRuleName: item.rule.name,
        conflictingDoseTime: item.effectiveHhMm,
        distanceMinutes: dist,
        requiredMinutes: requiredSpacing,
      });
    }
  }

  return warnings;
}

/**
 * FIFO Stock Decrement helper: consumes `unitsToConsume` from the oldest IN_HAND batches first.
 */
export function consumeFifoFromBatches(
  batches: StockBatchDTO[],
  unitsToConsume: number
): {
  updatedBatches: Array<{ id: string; newRemainingUnits: number }>;
  primaryConsumedBatchId: string | null;
} {
  const inHand = batches
    .filter((b) => b.status === 'IN_HAND' && b.remainingUnits > 0)
    .sort((a, b) => {
      // Oldest createdAt first (classic FIFO), tie-break by earliest expirationDate
      const ca = new Date(a.createdAt).getTime();
      const cb = new Date(b.createdAt).getTime();
      if (ca !== cb) return ca - cb;
      if (a.expirationDate && b.expirationDate) {
        return a.expirationDate.localeCompare(b.expirationDate);
      }
      return 0;
    });

  let remainingNeeded = unitsToConsume;
  const updates: Array<{ id: string; newRemainingUnits: number }> = [];
  let primaryId: string | null = null;

  for (const batch of inHand) {
    if (remainingNeeded <= 0) break;
    const take = Math.min(batch.remainingUnits, remainingNeeded);
    if (take > 0) {
      if (!primaryId) primaryId = batch.id;
      updates.push({
        id: batch.id,
        newRemainingUnits: Number((batch.remainingUnits - take).toFixed(2)),
      });
      remainingNeeded -= take;
    }
  }

  return {
    updatedBatches: updates,
    primaryConsumedBatchId: primaryId,
  };
}

/**
 * Simulates day-by-day FIFO consumption, scheduled delivery arrivals, gap detection,
 * 10-day advance depletion alerts, and 30-day physical box expiration alerts.
 */
export function simulateRuleStock(
  rule: MedicationRuleDTO,
  batches: StockBatchDTO[],
  todayKey: string,
  countryCode = 'IT',
  alreadyConfirmedUnitsToday = 0
): StockSimulationResult {
  const groupBatches = batches.filter((b) => b.ruleGroupId === rule.groupId);
  const inHandBatches = groupBatches.filter((b) => b.status === 'IN_HAND' && b.remainingUnits > 0);
  const deliveryBatches = groupBatches
    .filter((b) => b.status === 'SCHEDULED_DELIVERY' && b.remainingUnits > 0)
    .sort((a, b) => (a.expectedDeliveryDate || '9999-12-31').localeCompare(b.expectedDeliveryDate || '9999-12-31'));

  const inHandUnits = Number(
    inHandBatches.reduce((acc, b) => acc + b.remainingUnits, 0).toFixed(2)
  );
  const scheduledDeliveryUnits = Number(
    deliveryBatches.reduce((acc, b) => acc + b.remainingUnits, 0).toFixed(2)
  );
  const combinedUnits = Number((inHandUnits + scheduledDeliveryUnits).toFixed(2));
  const nextDeliveryDate = deliveryBatches[0]?.expectedDeliveryDate ?? null;

  // Check physical box expiration within 30 days
  const expiringBatches = inHandBatches
    .filter((b) => Boolean(b.expirationDate))
    .map((b) => {
      const daysUntilExpiry = diffDays(todayKey, b.expirationDate!);
      return {
        batchId: b.id,
        expirationDate: b.expirationDate!,
        daysUntilExpiry,
        remainingUnits: b.remainingUnits,
        isExpired: daysUntilExpiry < 0,
      };
    })
    .filter((e) => e.daysUntilExpiry <= 30)
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);

  if (rule.macroFrequency === 'AS_NEEDED') {
    return {
      ruleGroupId: rule.groupId,
      medicationName: rule.name,
      inHandUnits,
      scheduledDeliveryUnits,
      combinedUnits,
      nextDeliveryDate,
      hasDeliveryGap: false,
      deliveryGapDate: null,
      deliveryGapShortfallUnits: 0,
      inHandDepletionDate: null,
      estimatedDepletionDate: null,
      daysUntilCombinedDepletion: null,
      isLowStockAlert: combinedUnits <= rule.unitsPerDose * 3,
      expiringBatches,
    };
  }

  let simInHandOnly = inHandUnits;
  let simCombinedPool = inHandUnits;
  let inHandDepletionDate: string | null = inHandUnits <= 0 ? todayKey : null;
  let estimatedDepletionDate: string | null = combinedUnits <= 0 ? todayKey : null;
  let hasDeliveryGap = false;
  let deliveryGapDate: string | null = null;
  let deliveryGapShortfallUnits = 0;

  const deliveriesByDate = new Map<string, number>();
  for (const d of deliveryBatches) {
    const arrDate = d.expectedDeliveryDate && d.expectedDeliveryDate > todayKey ? d.expectedDeliveryDate : todayKey;
    deliveriesByDate.set(arrDate, (deliveriesByDate.get(arrDate) ?? 0) + d.remainingUnits);
  }

  const maxSimDays = 400;
  for (let offset = 0; offset <= maxSimDays; offset++) {
    const dayKey = addDays(todayKey, offset);

    // Add deliveries arriving at start of dayKey
    const arriving = deliveriesByDate.get(dayKey) ?? 0;
    if (arriving > 0) {
      simCombinedPool += arriving;
    }

    const slots = getScheduledSlotsForDate(rule, dayKey, countryCode);
    if (slots.length === 0) continue;

    let unitsToday = slots.length * rule.unitsPerDose;
    if (offset === 0 && alreadyConfirmedUnitsToday > 0) {
      unitsToday = Math.max(0, unitsToday - alreadyConfirmedUnitsToday);
    }
    if (unitsToday <= 0) continue;

    // 1. Track pure in-hand depletion
    simInHandOnly -= unitsToday;
    if (simInHandOnly < 0 && !inHandDepletionDate) {
      inHandDepletionDate = dayKey;
    }

    // 2. Track combined pool (detecting gap BEFORE scheduled deliveries arrive!)
    if (simCombinedPool < unitsToday) {
      // Determine whether unarrived deliveries still exist in the future
      const hasFutureUnarrived = Array.from(deliveriesByDate.entries()).some(
        ([delivDate, qty]) => delivDate > dayKey && qty > 0
      );
      if (hasFutureUnarrived) {
        hasDeliveryGap = true;
        if (!deliveryGapDate) deliveryGapDate = dayKey;
        deliveryGapShortfallUnits += Number((unitsToday - Math.max(0, simCombinedPool)).toFixed(2));
        simCombinedPool = 0;
      } else {
        simCombinedPool -= unitsToday;
        if (!estimatedDepletionDate) {
          estimatedDepletionDate = dayKey;
        }
      }
    } else {
      simCombinedPool -= unitsToday;
      if (simCombinedPool === 0 && !estimatedDepletionDate) {
        // Check if future deliveries exist; if none, next active dose day or today is depletion boundary
        const hasFutureUnarrived = Array.from(deliveriesByDate.entries()).some(
          ([delivDate, qty]) => delivDate > dayKey && qty > 0
        );
        if (!hasFutureUnarrived) {
          estimatedDepletionDate = dayKey;
        }
      }
    }
  }

  const daysUntilCombinedDepletion = estimatedDepletionDate
    ? Math.max(0, diffDays(todayKey, estimatedDepletionDate))
    : null;

  const alertThreshold = rule.lowStockAlertDays ?? 10;
  const isLowStockAlert =
    hasDeliveryGap ||
    (daysUntilCombinedDepletion !== null && daysUntilCombinedDepletion <= alertThreshold);

  return {
    ruleGroupId: rule.groupId,
    medicationName: rule.name,
    inHandUnits,
    scheduledDeliveryUnits,
    combinedUnits,
    nextDeliveryDate,
    hasDeliveryGap,
    deliveryGapDate,
    deliveryGapShortfallUnits: Number(deliveryGapShortfallUnits.toFixed(2)),
    inHandDepletionDate,
    estimatedDepletionDate,
    daysUntilCombinedDepletion,
    isLowStockAlert,
    expiringBatches,
  };
}

const MONTH_NAMES_IT = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre',
];
const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Simulates 3, 6, or 12 months ahead across all active, paused-with-resume, and future-dated rules:
 * - Monthly exact doses, packs needed (Math.ceil), and EUR expenditure (reflecting OFF months vs ON months).
 * - Consolidated Pharmacy Trip / Order Batching Advisor grouping nearby depletion dates.
 */
export function simulateLongTermForecast(
  rules: MedicationRuleDTO[],
  batches: StockBatchDTO[],
  todayKey: string,
  horizonMonths: 3 | 6 | 12,
  countryCode = 'IT'
): LongTermForecastResult {
  const activeRules = rules.filter((r) => r.isActive && !r.validTo && r.macroFrequency !== 'AS_NEEDED');

  // Compute end date key at end of (horizonMonths) window
  const [startY, startM] = todayKey.split('-').map(Number);
  const endMonthDate = new Date(Date.UTC(startY, startM - 1 + horizonMonths, 0, 12, 0, 0));
  // Ensure full horizon days (approx 30.4 * horizonMonths)
  const minEndKey = addDays(todayKey, horizonMonths * 30);
  const endDate = formatDateKey(endMonthDate) > minEndKey ? formatDateKey(endMonthDate) : minEndKey;
  const totalSimDays = diffDays(todayKey, endDate);

  // Track monthly consumption per rule
  const monthRuleUsage = new Map<string, Map<string, { doses: number; units: number }>>();
  const orderedMonthKeys: string[] = [];

  // Track running stock per rule to identify exact restock/depletion dates for order batching
  const runningStock = new Map<string, number>();
  const deliveriesMap = new Map<string, Map<string, number>>();
  const restockEvents: Array<{
    dateKey: string;
    rule: MedicationRuleDTO;
    packsBought: number;
    costEur: number;
  }> = [];

  for (const rule of activeRules) {
    const rb = batches.filter((b) => b.ruleGroupId === rule.groupId && b.remainingUnits > 0);
    const initialInHand = rb
      .filter((b) => b.status === 'IN_HAND')
      .reduce((acc, b) => acc + b.remainingUnits, 0);
    runningStock.set(rule.groupId, initialInHand);

    const dMap = new Map<string, number>();
    for (const deliv of rb.filter((b) => b.status === 'SCHEDULED_DELIVERY')) {
      const dk =
        deliv.expectedDeliveryDate && deliv.expectedDeliveryDate > todayKey
          ? deliv.expectedDeliveryDate
          : todayKey;
      dMap.set(dk, (dMap.get(dk) ?? 0) + deliv.remainingUnits);
    }
    deliveriesMap.set(rule.groupId, dMap);
  }

  for (let d = 0; d <= totalSimDays; d++) {
    const dayKey = addDays(todayKey, d);
    const monthKey = dayKey.slice(0, 7);
    if (!monthRuleUsage.has(monthKey)) {
      monthRuleUsage.set(monthKey, new Map());
      orderedMonthKeys.push(monthKey);
    }
    const mMap = monthRuleUsage.get(monthKey)!;

    for (const rule of activeRules) {
      const arrived = deliveriesMap.get(rule.groupId)?.get(dayKey) ?? 0;
      if (arrived > 0) {
        runningStock.set(rule.groupId, (runningStock.get(rule.groupId) ?? 0) + arrived);
      }

      const slots = getScheduledSlotsForDate(rule, dayKey, countryCode);
      if (slots.length === 0) continue;

      const dosesToday = slots.length;
      const unitsToday = dosesToday * rule.unitsPerDose;

      const prev = mMap.get(rule.groupId) ?? { doses: 0, units: 0 };
      mMap.set(rule.groupId, {
        doses: prev.doses + dosesToday,
        units: Number((prev.units + unitsToday).toFixed(2)),
      });

      // Check running stock depletion for pharmacy order batching advisor
      let stock = (runningStock.get(rule.groupId) ?? 0) - unitsToday;
      if (stock < 0) {
        const shortfall = Math.abs(stock);
        const packSize = Math.max(1, rule.unitsPerPack);
        const packsToBuy = Math.max(1, Math.ceil(shortfall / packSize));
        stock += packsToBuy * packSize;
        restockEvents.push({
          dateKey: dayKey,
          rule,
          packsBought: packsToBuy,
          costEur: Number((packsToBuy * rule.packPriceEur).toFixed(2)),
        });
      }
      runningStock.set(rule.groupId, stock);
    }
  }

  // Build monthly breakdown buckets (trim to exact horizonMonths count if needed)
  const targetMonths = orderedMonthKeys.slice(0, horizonMonths);
  const monthlyBuckets: MonthlyProjectionBucket[] = targetMonths.map((monthKey) => {
    const [yr, mo] = monthKey.split('-').map(Number);
    const mMap = monthRuleUsage.get(monthKey) ?? new Map();

    let bucketDoses = 0;
    let bucketUnits = 0;
    let bucketPacks = 0;
    let bucketCost = 0;

    const byMedication = activeRules.map((rule) => {
      const usage = mMap.get(rule.groupId) ?? { doses: 0, units: 0 };
      const packsNeeded = usage.units > 0 ? Math.ceil(usage.units / Math.max(1, rule.unitsPerPack)) : 0;
      const costEur = Number((packsNeeded * rule.packPriceEur).toFixed(2));
      bucketDoses += usage.doses;
      bucketUnits += usage.units;
      bucketPacks += packsNeeded;
      bucketCost += costEur;

      return {
        ruleGroupId: rule.groupId,
        name: rule.name,
        color: rule.color,
        doses: usage.doses,
        units: usage.units,
        packsNeeded,
        costEur,
        isOffMonth: usage.doses === 0,
      };
    });

    return {
      monthKey,
      labelIt: `${MONTH_NAMES_IT[mo - 1]} ${yr}`,
      labelEn: `${MONTH_NAMES_EN[mo - 1]} ${yr}`,
      totalDoses: bucketDoses,
      totalUnits: Number(bucketUnits.toFixed(2)),
      packsNeeded: bucketPacks,
      estimatedCostEur: Number(bucketCost.toFixed(2)),
      byMedication,
    };
  });

  // Group restockEvents within 12-day consolidation windows into OrderBatchRecommendations
  const sortedEvents = [...restockEvents].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const orderBatches: OrderBatchRecommendation[] = [];
  const MERGE_WINDOW_DAYS = 12;

  for (const ev of sortedEvents) {
    const lastBatch = orderBatches[orderBatches.length - 1];
    if (lastBatch && diffDays(lastBatch.windowStartDate, ev.dateKey) <= MERGE_WINDOW_DAYS) {
      lastBatch.windowEndDate = ev.dateKey;
      const existingMed = lastBatch.medications.find((m) => m.ruleGroupId === ev.rule.groupId);
      if (existingMed) {
        existingMed.suggestedPacks += ev.packsBought;
        existingMed.estimatedCostEur = Number((existingMed.estimatedCostEur + ev.costEur).toFixed(2));
      } else {
        lastBatch.medications.push({
          ruleGroupId: ev.rule.groupId,
          name: ev.rule.name,
          depletionDate: ev.dateKey,
          suggestedPacks: ev.packsBought,
          estimatedCostEur: ev.costEur,
        });
      }
      lastBatch.totalEstimatedCostEur = Number(
        lastBatch.medications.reduce((s, m) => s + m.estimatedCostEur, 0).toFixed(2)
      );
    } else {
      const recOrderDate =
        diffDays(todayKey, ev.dateKey) > 5 ? addDays(ev.dateKey, -5) : todayKey;
      orderBatches.push({
        windowStartDate: ev.dateKey,
        windowEndDate: ev.dateKey,
        recommendedOrderDate: recOrderDate,
        medications: [
          {
            ruleGroupId: ev.rule.groupId,
            name: ev.rule.name,
            depletionDate: ev.dateKey,
            suggestedPacks: ev.packsBought,
            estimatedCostEur: ev.costEur,
          },
        ],
        totalEstimatedCostEur: ev.costEur,
      });
    }
  }

  const totalDoses = monthlyBuckets.reduce((s, b) => s + b.totalDoses, 0);
  const totalPacks = monthlyBuckets.reduce((s, b) => s + b.packsNeeded, 0);
  const totalEstimatedCostEur = Number(
    monthlyBuckets.reduce((s, b) => s + b.estimatedCostEur, 0).toFixed(2)
  );

  return {
    horizonMonths,
    startDate: todayKey,
    endDate,
    totalDoses,
    totalPacks,
    totalEstimatedCostEur,
    estimatedPharmacyTrips: orderBatches.length,
    monthlyBuckets,
    orderBatches,
  };
}

/**
 * Generates a live natural-language summary of a rule in Italian or English.
 */
export function buildNaturalRuleSummary(
  rule: Partial<MedicationRuleDTO>,
  lang: AppLanguage = 'it'
): string {
  const name = rule.name?.trim() || (lang === 'it' ? 'Farmaco' : 'Medication');
  const units = rule.unitsPerDose ?? 1;
  const form = rule.dosageForm ?? 'compresse';
  const times = parseJsonArray<string>(rule.doseTimesJson, ['08:00']);

  if (rule.macroFrequency === 'AS_NEEDED') {
    const maxD = rule.maxDosesPerDay ?? 3;
    const minH = rule.minHoursBetweenDoses ?? 6;
    return lang === 'it'
      ? `${name}: ${units} ${form} al bisogno (PRN), massimo ${maxD} volte al giorno a distanza di almeno ${minH} ore.`
      : `${name}: ${units} ${form} as needed (PRN), up to ${maxD} doses/day spaced at least ${minH} hours apart.`;
  }

  let freqText = '';
  switch (rule.macroFrequency) {
    case 'ALTERNATE_MONTHS':
      freqText =
        lang === 'it'
          ? 'a mesi alterni (1 mese attivo / 1 mese di pausa)'
          : 'on alternating months (1 month ON / 1 month OFF)';
      break;
    case 'ON_OFF_CYCLE':
      freqText =
        lang === 'it'
          ? `a cicli di ${rule.cycleDaysOn ?? 15} giorni ON seguiti da ${rule.cycleDaysOff ?? 15} giorni OFF`
          : `in cycles of ${rule.cycleDaysOn ?? 15} days ON followed by ${rule.cycleDaysOff ?? 15} days OFF`;
      break;
    case 'ALTERNATE_WEEKS':
      freqText = lang === 'it' ? 'a settimane alterne' : 'on alternating weeks';
      break;
    case 'FIXED_DURATION':
      freqText =
        lang === 'it'
          ? `per una durata fissa di ${rule.fixedDurationDays ?? 7} giorni`
          : `for a fixed course of ${rule.fixedDurationDays ?? 7} days`;
      break;
    default:
      freqText = lang === 'it' ? 'ogni mese in modo continuativo' : 'every month continuously';
  }

  let windowText = '';
  if (rule.activeWindow === 'DAY_RANGE_OF_MONTH') {
    windowText =
      lang === 'it'
        ? `, dal giorno ${rule.dayRangeStart ?? 1} al ${rule.dayRangeEnd ?? 15} del mese`
        : `, from day ${rule.dayRangeStart ?? 1} to ${rule.dayRangeEnd ?? 15} of the month`;
  }

  const shiftText = rule.weekendHolidayShift
    ? lang === 'it'
      ? ` Nei weekend e festivi posticipa di +${rule.weekendHolidayOffsetMinutes ?? 90} min.`
      : ` Auto-shifts by +${rule.weekendHolidayOffsetMinutes ?? 90} min on weekends & holidays.`
    : '';

  return lang === 'it'
    ? `${name}: ${units} ${form} alle ore ${times.join(', ')}, ${freqText}${windowText} (ancorata al ${rule.startDate || 'oggi'}).${shiftText}`
    : `${name}: ${units} ${form} at ${times.join(', ')}, ${freqText}${windowText} (anchored on ${rule.startDate || 'today'}).${shiftText}`;
}

function escapeIcsText(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function formatIcsLocalDateTime(dateKey: string, hhmm: string): string {
  const cleanDate = dateKey.replace(/-/g, '');
  const cleanTime = hhmm.replace(':', '') + '00';
  return `${cleanDate}T${cleanTime}`;
}

/**
 * Generates an RFC 5545 compliant .ics calendar feed containing scheduled doses + pharmacy batch reorder alerts.
 */
export function generateIcsCalendar(
  rules: MedicationRuleDTO[],
  batches: StockBatchDTO[],
  todayKey: string,
  options: {
    countryCode?: string;
    language?: AppLanguage;
    horizonDays?: number;
    homeTimezone?: string;
  } = {}
): string {
  const countryCode = options.countryCode || 'IT';
  const lang = options.language || 'it';
  const horizonDays = options.horizonDays ?? 90;
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CareFlow PWA//Smart Medication & FIFO Scheduler//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:CareFlow (${lang === 'it' ? 'Terapie & Ordini' : 'Therapies & Reorders'})`,
  ];

  const activeRules = rules.filter((r) => r.isActive && !r.validTo && r.macroFrequency !== 'AS_NEEDED');

  for (let d = 0; d <= horizonDays; d++) {
    const dayKey = addDays(todayKey, d);
    for (const rule of activeRules) {
      const slots = getScheduledSlotsForDate(rule, dayKey, countryCode);
      for (const slot of slots) {
        const dtStart = formatIcsLocalDateTime(dayKey, slot.effectiveTime);
        const endTime = formatMinutesToHhMm(parseHhMmToMinutes(slot.effectiveTime) + 15);
        const dtEnd = formatIcsLocalDateTime(dayKey, endTime);
        const title = rule.privacyMode
          ? lang === 'it'
            ? 'Promemoria CareFlow'
            : 'CareFlow Reminder'
          : `💊 ${rule.name} (${rule.unitsPerDose} ${rule.dosageForm})`;
        const desc = buildNaturalRuleSummary(rule, lang);

        lines.push(
          'BEGIN:VEVENT',
          `UID:dose-${rule.groupId}-${dayKey}-${slot.baseTime.replace(':', '')}@careflow.app`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${dtStart}`,
          `DTEND:${dtEnd}`,
          `SUMMARY:${escapeIcsText(title)}`,
          `DESCRIPTION:${escapeIcsText(desc)}`,
          'BEGIN:VALARM',
          'TRIGGER:-PT0M',
          'ACTION:DISPLAY',
          `DESCRIPTION:${escapeIcsText(title)}`,
          'END:VALARM',
          'END:VEVENT'
        );
      }
    }
  }

  // Include consolidated pharmacy reorder recommendations
  const forecast = simulateLongTermForecast(rules, batches, todayKey, 3, countryCode);
  for (const batch of forecast.orderBatches) {
    const medNames = batch.medications.map((m) => `${m.name} (${m.suggestedPacks} conf.)`).join(', ');
    const summary =
      lang === 'it'
        ? `📦 Ordine Farmacia Cumulativo: ${medNames}`
        : `📦 Consolidated Pharmacy Reorder: ${medNames}`;
    const cleanDate = batch.recommendedOrderDate.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:reorder-${cleanDate}-${batch.medications[0]?.ruleGroupId || 'batch'}@careflow.app`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${cleanDate}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(
        `Spesa stimata: €${batch.totalEstimatedCostEur.toFixed(2)} — ${medNames}`
      )}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
