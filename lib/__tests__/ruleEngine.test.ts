import { describe, expect, it } from 'vitest';
import {
  addDays,
  checkSpacingConflicts,
  consumeFifoFromBatches,
  evaluatePrnEligibility,
  generateIcsCalendar,
  getRulePhaseStatus,
  getScheduledSlotsForDate,
  isRuleScheduledOnDate,
  isWeekendOrPublicHoliday,
  simulateLongTermForecast,
  simulateRuleStock,
} from '../ruleEngine';
import { DoseLogDTO, MedicationRuleDTO, StockBatchDTO } from '../types';

function makeBaseRule(overrides: Partial<MedicationRuleDTO> = {}): MedicationRuleDTO {
  return {
    id: 'rule-1',
    groupId: 'grp-1',
    version: 1,
    name: 'CicloGastro 200mg',
    dosageForm: 'compresse',
    dosageStrength: '200 mg',
    unitsPerDose: 1,
    unitsPerPack: 20,
    packPriceEur: 14.5,
    intakeNote: 'A_STOMACO_VUOTO',
    customIntakeNote: null,
    color: '#4A7C59',
    icon: 'pill',
    minSpacingMinutesFromOthers: 120,
    startDate: '2026-12-03',
    endDate: null,
    validFrom: '2026-12-16',
    validTo: null,
    isPaused: false,
    pausedUntil: null,
    macroFrequency: 'ON_OFF_CYCLE',
    cycleDaysOn: 15,
    cycleDaysOff: 15,
    fixedDurationDays: null,
    maxDosesPerDay: null,
    minHoursBetweenDoses: null,
    activeWindow: 'ALL_DAYS',
    dayRangeStart: null,
    dayRangeEnd: null,
    weekdaysJson: '[]',
    doseTimesJson: '["08:00","20:00"]',
    followupMinutes: 30,
    maxRetries: 1,
    weekendHolidayShift: true,
    weekendHolidayOffsetMinutes: 90,
    privacyMode: false,
    lowStockAlertDays: 10,
    isActive: true,
    createdAt: '2026-12-16T08:00:00.000Z',
    updatedAt: '2026-12-16T08:00:00.000Z',
    ...overrides,
  };
}

describe('CareFlow Temporal Rule Engine', () => {
  it('calculates retroactive ON/OFF cycle anchor accurately without corrupting phase', () => {
    // Started 13 days before 2026-12-16 => today is Day 14 of 15 ON
    const rule = makeBaseRule({
      startDate: '2026-12-03',
      validFrom: '2026-12-16',
      cycleDaysOn: 15,
      cycleDaysOff: 15,
    });

    const statusToday = getRulePhaseStatus(rule, '2026-12-16');
    expect(statusToday.phaseType).toBe('ACTIVE_ON');
    expect(statusToday.cycleDayIndex).toBe(14);
    expect(statusToday.badgeTextIt).toContain('14/15 ON');

    // Day 15 ON is 2026-12-17
    expect(isRuleScheduledOnDate(rule, '2026-12-17')).toBe(true);
    // Day 16 (2026-12-18) transitions into 15-day OFF rest phase!
    expect(isRuleScheduledOnDate(rule, '2026-12-18')).toBe(false);
    const statusOff = getRulePhaseStatus(rule, '2026-12-18');
    expect(statusOff.phaseType).toBe('REST_OFF');
    expect(statusOff.cycleDayIndex).toBe(1);
  });

  it('handles ALTERNATE_MONTHS and future-dated rules accurately', () => {
    const altMonthRule = makeBaseRule({
      id: 'rule-alt',
      groupId: 'grp-alt',
      name: 'Vitamina D3 Ciclica',
      startDate: '2026-12-01',
      validFrom: '2026-12-01',
      macroFrequency: 'ALTERNATE_MONTHS',
      activeWindow: 'DAY_RANGE_OF_MONTH',
      dayRangeStart: 1,
      dayRangeEnd: 10,
      doseTimesJson: '["13:00"]',
    });

    // Dec 2026 (month 0) days 1..10 => ON, day 16 => outside window
    expect(isRuleScheduledOnDate(altMonthRule, '2026-12-05')).toBe(true);
    expect(isRuleScheduledOnDate(altMonthRule, '2026-12-16')).toBe(false);
    // Jan 2027 (month 1) => OFF month
    expect(isRuleScheduledOnDate(altMonthRule, '2027-01-05')).toBe(false);
    // Feb 2027 (month 2) => ON month again!
    expect(isRuleScheduledOnDate(altMonthRule, '2027-02-05')).toBe(true);

    const futureRule = makeBaseRule({
      id: 'rule-fut',
      groupId: 'grp-fut',
      startDate: '2027-01-10',
      validFrom: '2026-12-16',
      macroFrequency: 'EVERY_MONTH',
    });
    const futStatus = getRulePhaseStatus(futureRule, '2026-12-16');
    expect(futStatus.phaseType).toBe('FUTURE_SCHEDULED');
    expect(futStatus.daysUntilStart).toBe(25);
    expect(isRuleScheduledOnDate(futureRule, '2026-12-20')).toBe(false);
    expect(isRuleScheduledOnDate(futureRule, '2027-01-10')).toBe(true);
  });

  it('auto-shifts dose times on national holidays (date-holidays IT & NL) and weekends', () => {
    const rule = makeBaseRule({
      macroFrequency: 'EVERY_MONTH',
      startDate: '2026-12-01',
      validFrom: '2026-12-01',
      doseTimesJson: '["08:00"]',
      weekendHolidayShift: true,
      weekendHolidayOffsetMinutes: 90,
    });

    // Friday Dec 25, 2026 is Christmas (weekday 5, public holiday in IT & NL)
    const xmasHol = isWeekendOrPublicHoliday('2026-12-25', 'IT');
    expect(xmasHol.isPublicHoliday).toBe(true);
    const xmasSlots = getScheduledSlotsForDate(rule, '2026-12-25', 'IT');
    expect(xmasSlots[0].effectiveTime).toBe('09:30');
    expect(xmasSlots[0].isShifted).toBe(true);

    // Regular Wednesday Dec 16, 2026 => unshifted 08:00
    const wedSlots = getScheduledSlotsForDate(rule, '2026-12-16', 'IT');
    expect(wedSlots[0].effectiveTime).toBe('08:00');
    expect(wedSlots[0].isShifted).toBe(false);
  });

  it('simulates FIFO inventory, merges scheduled deliveries, and detects delivery coverage gaps', () => {
    const today = '2026-12-16';
    // 2 doses/day on Dec 16 & Dec 17 (4 units total before 15-day OFF cycle starts Dec 18!)
    const rule = makeBaseRule({
      startDate: '2026-12-03', // Day 14/15 ON on Dec 16, Day 15/15 ON on Dec 17, OFF Dec 18..Jan 1
      doseTimesJson: '["08:00","20:00"]',
      unitsPerDose: 1,
    });

    const batchesNoGap: StockBatchDTO[] = [
      {
        id: 'b1',
        ruleGroupId: rule.groupId,
        status: 'IN_HAND',
        initialUnits: 20,
        remainingUnits: 4,
        expirationDate: addDays(today, 20), // within 30 days -> should trigger expiry alert
        createdAt: '2026-11-01T00:00:00Z',
      },
      {
        id: 'b2',
        ruleGroupId: rule.groupId,
        status: 'SCHEDULED_DELIVERY',
        initialUnits: 40,
        remainingUnits: 40,
        expectedDeliveryDate: addDays(today, 3), // arrives Dec 19 during OFF phase!
        createdAt: '2026-12-15T00:00:00Z',
      },
    ];

    const simOk = simulateRuleStock(rule, batchesNoGap, today, 'IT');
    expect(simOk.combinedUnits).toBe(44);
    expect(simOk.hasDeliveryGap).toBe(false);
    expect(simOk.expiringBatches.length).toBe(1);

    // Now test gap detection when only 2 units are in hand (needs 4 units across Dec 16-17 before Dec 19 delivery)
    const batchesWithGap: StockBatchDTO[] = [
      { ...batchesNoGap[0], remainingUnits: 2 },
      batchesNoGap[1],
    ];
    const simGap = simulateRuleStock(rule, batchesWithGap, today, 'IT');
    expect(simGap.hasDeliveryGap).toBe(true);
    expect(simGap.deliveryGapDate).toBe('2026-12-17');
    expect(simGap.deliveryGapShortfallUnits).toBe(2);

    // Test FIFO consumption order across multiple IN_HAND batches
    const fifoRes = consumeFifoFromBatches(
      [
        { ...batchesNoGap[0], id: 'older', remainingUnits: 1, createdAt: '2026-10-01T00:00:00Z' },
        { ...batchesNoGap[0], id: 'newer', remainingUnits: 10, createdAt: '2026-11-15T00:00:00Z' },
      ],
      2
    );
    expect(fifoRes.primaryConsumedBatchId).toBe('older');
    expect(fifoRes.updatedBatches).toEqual([
      { id: 'older', newRemainingUnits: 0 },
      { id: 'newer', newRemainingUnits: 9 },
    ]);
  });

  it('enforces PRN limits, spacing warnings, 6-month forecast, and .ics calendar output', () => {
    const prnRule = makeBaseRule({
      id: 'prn-1',
      groupId: 'grp-prn',
      macroFrequency: 'AS_NEEDED',
      maxDosesPerDay: 2,
      minHoursBetweenDoses: 6,
    });
    const now = new Date('2026-12-16T14:00:00.000Z');
    const recentLog: DoseLogDTO = {
      id: 'dl-1',
      ruleId: 'prn-1',
      ruleGroupId: 'grp-prn',
      dateKey: '2026-12-16',
      timeSlot: 'PRN-12:00',
      isPrn: true,
      scheduledAt: '2026-12-16T12:00:00.000Z',
      effectiveAt: '2026-12-16T12:00:00.000Z',
      confirmedAt: '2026-12-16T12:00:00.000Z',
      status: 'CONFIRMED',
      retryCount: 0,
      pearlsAwarded: 10,
      createdAt: '2026-12-16T12:00:00.000Z',
      updatedAt: '2026-12-16T12:00:00.000Z',
    };
    const eligCooldown = evaluatePrnEligibility(prnRule, [recentLog], now);
    expect(eligCooldown.canTake).toBe(false);

    // Spacing warning check (120m required)
    const otherRule = makeBaseRule({ id: 'r2', groupId: 'grp-2', name: 'Ferro Chelato' });
    const conflicts = checkSpacingConflicts(makeBaseRule(), '09:00', [
      { rule: otherRule, effectiveHhMm: '08:00' },
    ]);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].distanceMinutes).toBe(60);

    // Forecast & ICS
    const forecast = simulateLongTermForecast([makeBaseRule()], [], '2026-12-16', 6, 'IT');
    expect(forecast.monthlyBuckets.length).toBe(6);
    expect(forecast.totalDoses).toBeGreaterThan(0);

    const ics = generateIcsCalendar([makeBaseRule()], [], '2026-12-16', { horizonDays: 14 });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
  });
});
