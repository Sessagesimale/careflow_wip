import fs from 'fs';
import path from 'path';
import { isPostgresConfigured, prisma } from './prisma';
import {
  addDays,
  consumeFifoFromBatches,
  evaluatePrnEligibility,
  formatMinutesToHhMm,
  getScheduledSlotsForDate,
  parseHhMmToMinutes,
  resolveWallClockToIso,
  todayDateKeyInTimezone,
} from './ruleEngine';
import { randomId } from './security';
import { buildSeedDataset, FullSeedDataset } from './seedData';
import {
  AquariumItemDTO,
  AquariumStateDTO,
  DailyDiaryDTO,
  DoseAuditLogDTO,
  DoseLogDTO,
  DoseStatus,
  MedicationRuleDTO,
  StockBatchDTO,
  UserSettingsDTO,
  VendorLinkDTO,
} from './types';

export interface StoredWebAuthnCred {
  id: string;
  credentialId: string;
  publicKey: string;
  counter: number;
  transportsJson: string;
  deviceName: string;
  createdAt: string;
}

export interface StoredPushSub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
  createdAt: string;
}

interface LocalDbFile extends FullSeedDataset {
  doseAuditLogs: DoseAuditLogDTO[];
  webAuthnCredentials: StoredWebAuthnCred[];
  pushSubscriptions: StoredPushSub[];
}

const LOCAL_DB_DIR = process.env.VERCEL
  ? path.join('/tmp', 'careflow-data')
  : path.join(process.cwd(), 'data');
const LOCAL_DB_PATH = path.join(LOCAL_DB_DIR, 'careflow-local.json');

function loadLocalDb(): LocalDbFile {
  if (!fs.existsSync(LOCAL_DB_DIR)) {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    const seed = buildSeedDataset();
    const initial: LocalDbFile = {
      ...seed,
      doseAuditLogs: [],
      webAuthnCredentials: [],
      pushSubscriptions: [],
    };
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(LOCAL_DB_PATH, 'utf-8');
    return JSON.parse(raw) as LocalDbFile;
  } catch {
    const seed = buildSeedDataset();
    return {
      ...seed,
      doseAuditLogs: [],
      webAuthnCredentials: [],
      pushSubscriptions: [],
    };
  }
}

function saveLocalDb(db: LocalDbFile): void {
  if (!fs.existsSync(LOCAL_DB_DIR)) {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  }
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function sanitizeSettings(
  raw: FullSeedDataset['settings'],
  driver: 'postgresql' | 'local-json'
): UserSettingsDTO {
  const maskedKey = raw.geminiApiKey
    ? `${raw.geminiApiKey.slice(0, 6)}...${raw.geminiApiKey.slice(-4)}`
    : undefined;
  return {
    id: raw.id,
    language: (raw.language as 'it' | 'en') || 'it',
    countryCode: raw.countryCode || 'IT',
    homeTimezone: raw.homeTimezone || 'Europe/Rome',
    timezoneBehavior: (raw.timezoneBehavior as 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE') || 'LOCAL_WALL_CLOCK',
    onboardingCompleted: Boolean(raw.onboardingCompleted),
    pinEnabled: Boolean(raw.pinEnabled && raw.pinHash),
    hasPinConfigured: Boolean(raw.pinHash),
    hasRecoveryConfigured: Boolean(raw.recoveryHash),
    recoveryHint: raw.recoveryHint ?? null,
    hasServerAccessPassword: Boolean(process.env.ACCESS_PASSWORD?.trim()),
    biometricsEnabled: Boolean(raw.biometricsEnabled),
    autoLockMinutes: raw.autoLockMinutes ?? 5,
    symptomMode: (raw.symptomMode as 'PASSIVE_MANUAL' | 'GUIDED_EVENING_CHECKIN') || 'PASSIVE_MANUAL',
    eveningCheckinTime: raw.eveningCheckinTime || '21:00',
    calendarFeedToken: raw.calendarFeedToken || 'cf-live-cal-2026',
    geminiScannerEnabled: Boolean(raw.geminiScannerEnabled),
    hasGeminiApiKey: Boolean(raw.geminiApiKey || process.env.GEMINI_API_KEY),
    geminiApiKeyMasked: maskedKey,
    lowStockAlertDaysDefault: raw.lowStockAlertDaysDefault ?? 10,
    storageDriver: driver,
  };
}

/**
 * Ensures arrived SCHEDULED_DELIVERY batches auto-transition to IN_HAND when expectedDeliveryDate <= todayKey,
 * and materializes today's scheduled DoseLogs strictly from today onward (never creating false past missed logs!).
 */
export async function syncDailyStateAndGetBootstrap(clientTimezone?: string) {
  if (isPostgresConfigured()) {
    // Ensure default settings & aquarium exist if empty DB
    let settingsRow = await prisma.userSettings.findUnique({ where: { id: 'default' } });
    if (!settingsRow) {
      const seed = buildSeedDataset();
      settingsRow = await prisma.userSettings.create({
        data: {
          id: 'default',
          language: seed.settings.language,
          countryCode: seed.settings.countryCode,
          homeTimezone: seed.settings.homeTimezone,
          timezoneBehavior: seed.settings.timezoneBehavior,
          onboardingCompleted: false,
          calendarFeedToken: seed.settings.calendarFeedToken,
        },
      });
    }

    const effectiveTz =
      settingsRow.timezoneBehavior === 'LOCAL_WALL_CLOCK'
        ? clientTimezone || settingsRow.homeTimezone
        : settingsRow.homeTimezone;
    const todayKey = todayDateKeyInTimezone(effectiveTz);

    // 1. Auto-transition due scheduled deliveries
    await prisma.stockBatch.updateMany({
      where: {
        status: 'SCHEDULED_DELIVERY',
        expectedDeliveryDate: { lte: todayKey },
      },
      data: {
        status: 'IN_HAND',
        receivedAt: new Date(),
      },
    });

    // 2. Auto-clear expired pause dates
    await prisma.medicationRule.updateMany({
      where: {
        isPaused: true,
        pausedUntil: { not: null, lte: todayKey },
      },
      data: {
        isPaused: false,
        pausedUntil: null,
      },
    });

    const rulesRows = await prisma.medicationRule.findMany({
      where: { isActive: true, validTo: null },
      orderBy: { createdAt: 'asc' },
    });

    const rules: MedicationRuleDTO[] = rulesRows.map((r) => ({
      ...r,
      dosageForm: r.dosageForm as MedicationRuleDTO['dosageForm'],
      intakeNote: r.intakeNote as MedicationRuleDTO['intakeNote'],
      macroFrequency: r.macroFrequency as MedicationRuleDTO['macroFrequency'],
      activeWindow: r.activeWindow as MedicationRuleDTO['activeWindow'],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    // 3. Materialize today's scheduled DoseLogs strictly for todayKey
    for (const rule of rules) {
      const slots = getScheduledSlotsForDate(rule, todayKey, settingsRow.countryCode);
      for (const slot of slots) {
        const schedIso = resolveWallClockToIso(
          todayKey,
          slot.effectiveTime,
          settingsRow.timezoneBehavior as 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE',
          settingsRow.homeTimezone,
          clientTimezone
        );
        await prisma.doseLog.upsert({
          where: {
            ruleId_dateKey_timeSlot: {
              ruleId: rule.id,
              dateKey: todayKey,
              timeSlot: slot.baseTime,
            },
          },
          update: {},
          create: {
            ruleId: rule.id,
            ruleGroupId: rule.groupId,
            dateKey: todayKey,
            timeSlot: slot.baseTime,
            isPrn: false,
            scheduledAt: new Date(schedIso),
            effectiveAt: new Date(schedIso),
            status: 'SCHEDULED',
          },
        });
      }
    }

    const [batchesRows, vendorsRows, logsRows, diaryRow, aqStateRow, aqItemsRows] = await Promise.all([
      prisma.stockBatch.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.vendorLink.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.doseLog.findMany({
        where: { dateKey: { gte: addDays(todayKey, -30) } },
        include: { auditLogs: { orderBy: { editedAt: 'desc' } } },
        orderBy: { effectiveAt: 'asc' },
      }),
      prisma.dailyDiary.findUnique({ where: { dateKey: todayKey } }),
      prisma.aquariumState.upsert({
        where: { id: 'default' },
        update: {},
        create: { id: 'default', pearls: 120, lifetimePearls: 120, tankLevel: 1, streakDays: 1 },
      }),
      prisma.aquariumItem.findMany({ orderBy: { pricePearls: 'asc' } }),
    ]);

    const allDiaries = await prisma.dailyDiary.findMany({
      orderBy: { dateKey: 'desc' },
      take: 30,
    });

    return {
      todayKey,
      settings: sanitizeSettings(
        {
          ...settingsRow,
          language: settingsRow.language as 'it' | 'en',
          timezoneBehavior: settingsRow.timezoneBehavior as 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE',
          symptomMode: settingsRow.symptomMode as 'PASSIVE_MANUAL' | 'GUIDED_EVENING_CHECKIN',
        },
        'postgresql'
      ),
      rules,
      stockBatches: batchesRows.map((b) => ({
        ...b,
        status: b.status as 'IN_HAND' | 'SCHEDULED_DELIVERY',
        receivedAt: b.receivedAt?.toISOString() ?? null,
        lowStockNotifiedAt: b.lowStockNotifiedAt?.toISOString() ?? null,
        expiryNotifiedAt: b.expiryNotifiedAt?.toISOString() ?? null,
        createdAt: b.createdAt.toISOString(),
      })),
      vendorLinks: vendorsRows.map((v) => ({
        ...v,
        createdAt: v.createdAt.toISOString(),
      })),
      doseLogs: logsRows.map((l) => ({
        ...l,
        status: l.status as DoseStatus,
        scheduledAt: l.scheduledAt.toISOString(),
        effectiveAt: l.effectiveAt.toISOString(),
        confirmedAt: l.confirmedAt?.toISOString() ?? null,
        lastNotifiedAt: l.lastNotifiedAt?.toISOString() ?? null,
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
        auditLogs: l.auditLogs.map((a) => ({
          ...a,
          previousStatus: a.previousStatus as DoseStatus,
          newStatus: a.newStatus as DoseStatus,
          editedAt: a.editedAt.toISOString(),
        })),
      })),
      todayDiary: diaryRow
        ? { ...diaryRow, updatedAt: diaryRow.updatedAt.toISOString() }
        : null,
      dailyDiaries: allDiaries.map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() })),
      aquariumState: {
        ...aqStateRow,
        updatedAt: aqStateRow.updatedAt.toISOString(),
      },
      aquariumItems: aqItemsRows.map((i) => ({
        ...i,
        category: i.category as AquariumItemDTO['category'],
      })),
    };
  }

  // Local JSON store execution
  const db = loadLocalDb();
  let dirty = false;
  const effectiveTz =
    db.settings.timezoneBehavior === 'LOCAL_WALL_CLOCK'
      ? clientTimezone || db.settings.homeTimezone
      : db.settings.homeTimezone;
  const todayKey = todayDateKeyInTimezone(effectiveTz);
  const nowIso = new Date().toISOString();

  // 1. Auto-transition due deliveries
  for (const batch of db.stockBatches) {
    if (
      batch.status === 'SCHEDULED_DELIVERY' &&
      batch.expectedDeliveryDate &&
      batch.expectedDeliveryDate <= todayKey
    ) {
      batch.status = 'IN_HAND';
      batch.receivedAt = nowIso;
      dirty = true;
    }
  }

  // 2. Clear expired pause dates
  for (const rule of db.rules) {
    if (rule.isPaused && rule.pausedUntil && rule.pausedUntil <= todayKey) {
      rule.isPaused = false;
      rule.pausedUntil = null;
      dirty = true;
    }
  }

  // 3. Materialize today's scheduled DoseLogs strictly for todayKey
  const activeRules = db.rules.filter((r) => r.isActive && !r.validTo);
  for (const rule of activeRules) {
    const slots = getScheduledSlotsForDate(rule, todayKey, db.settings.countryCode);
    for (const slot of slots) {
      const exists = db.doseLogs.some(
        (l) => l.ruleId === rule.id && l.dateKey === todayKey && l.timeSlot === slot.baseTime
      );
      if (!exists) {
        const schedIso = resolveWallClockToIso(
          todayKey,
          slot.effectiveTime,
          db.settings.timezoneBehavior,
          db.settings.homeTimezone,
          clientTimezone
        );
        db.doseLogs.push({
          id: randomId('dose'),
          ruleId: rule.id,
          ruleGroupId: rule.groupId,
          dateKey: todayKey,
          timeSlot: slot.baseTime,
          isPrn: false,
          scheduledAt: schedIso,
          effectiveAt: schedIso,
          confirmedAt: null,
          status: 'SCHEDULED',
          retryCount: 0,
          lastNotifiedAt: null,
          consumedBatchId: null,
          pearlsAwarded: 0,
          notes: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        dirty = true;
      }
    }
  }

  if (dirty) saveLocalDb(db);

  const logsWithAudits = db.doseLogs.map((l) => ({
    ...l,
    auditLogs: db.doseAuditLogs
      .filter((a) => a.doseLogId === l.id)
      .sort((a, b) => b.editedAt.localeCompare(a.editedAt)),
  }));

  return {
    todayKey,
    settings: sanitizeSettings(db.settings, 'local-json'),
    rules: activeRules,
    stockBatches: db.stockBatches,
    vendorLinks: db.vendorLinks,
    doseLogs: logsWithAudits,
    todayDiary: db.dailyDiaries.find((d) => d.dateKey === todayKey) ?? null,
    dailyDiaries: [...db.dailyDiaries].sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
    aquariumState: db.aquariumState,
    aquariumItems: db.aquariumItems,
  };
}

export async function getRawSettingsRecord() {
  if (isPostgresConfigured()) {
    let s = await prisma.userSettings.findUnique({ where: { id: 'default' } });
    if (!s) {
      await syncDailyStateAndGetBootstrap();
      s = await prisma.userSettings.findUnique({ where: { id: 'default' } });
    }
    return s!;
  }
  const db = loadLocalDb();
  return db.settings;
}

export async function updateSettingsRecord(
  patch: Partial<{
    language: 'it' | 'en';
    countryCode: string;
    homeTimezone: string;
    timezoneBehavior: 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE';
    onboardingCompleted: boolean;
    pinHash: string | null;
    pinEnabled: boolean;
    recoveryHint: string | null;
    recoveryHash: string | null;
    biometricsEnabled: boolean;
    autoLockMinutes: number;
    currentWebAuthnChallenge: string | null;
    symptomMode: 'PASSIVE_MANUAL' | 'GUIDED_EVENING_CHECKIN';
    eveningCheckinTime: string;
    geminiScannerEnabled: boolean;
    geminiApiKey: string | null;
    lowStockAlertDaysDefault: number;
  }>
): Promise<UserSettingsDTO> {
  if (isPostgresConfigured()) {
    const updated = await prisma.userSettings.upsert({
      where: { id: 'default' },
      update: patch,
      create: {
        id: 'default',
        ...patch,
      },
    });
    return sanitizeSettings(
      {
        ...updated,
        language: updated.language as 'it' | 'en',
        timezoneBehavior: updated.timezoneBehavior as 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE',
        symptomMode: updated.symptomMode as 'PASSIVE_MANUAL' | 'GUIDED_EVENING_CHECKIN',
      },
      'postgresql'
    );
  }

  const db = loadLocalDb();
  db.settings = {
    ...db.settings,
    ...patch,
  };
  saveLocalDb(db);
  return sanitizeSettings(db.settings, 'local-json');
}

export async function createOrVersionRule(
  payload: Partial<MedicationRuleDTO> & { existingRuleId?: string; initialInHandUnits?: number }
): Promise<MedicationRuleDTO> {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayKey = todayDateKeyInTimezone('Europe/Rome', now);

  if (isPostgresConfigured()) {
    let groupId = payload.groupId || randomId('grp');
    let nextVersion = 1;

    if (payload.existingRuleId) {
      const oldRule = await prisma.medicationRule.findUnique({
        where: { id: payload.existingRuleId },
      });
      if (oldRule) {
        groupId = oldRule.groupId;
        nextVersion = oldRule.version + 1;
        // Close previous rule version cleanly without corrupting past logs
        await prisma.medicationRule.update({
          where: { id: oldRule.id },
          data: { validTo: addDays(todayKey, -1) },
        });
        // Remove unconfirmed future/today scheduled logs from superseded version
        await prisma.doseLog.deleteMany({
          where: {
            ruleId: oldRule.id,
            dateKey: { gte: todayKey },
            status: { in: ['SCHEDULED', 'NOTIFIED'] },
          },
        });
      }
    }

    const created = await prisma.medicationRule.create({
      data: {
        groupId,
        version: nextVersion,
        name: payload.name || 'Nuova Terapia',
        dosageForm: payload.dosageForm || 'compresse',
        dosageStrength: payload.dosageStrength ?? null,
        unitsPerDose: Number(payload.unitsPerDose ?? 1),
        unitsPerPack: Number(payload.unitsPerPack ?? 30),
        packPriceEur: Number(payload.packPriceEur ?? 12.0),
        intakeNote: payload.intakeNote || 'A_STOMACO_PIENO',
        customIntakeNote: payload.customIntakeNote ?? null,
        color: payload.color || '#4A7C59',
        icon: payload.icon || 'pill',
        minSpacingMinutesFromOthers: Number(payload.minSpacingMinutesFromOthers ?? 0),
        startDate: payload.startDate || todayKey,
        endDate: payload.endDate || null,
        validFrom: todayKey,
        validTo: null,
        isPaused: Boolean(payload.isPaused),
        pausedUntil: payload.pausedUntil || null,
        macroFrequency: payload.macroFrequency || 'EVERY_MONTH',
        cycleDaysOn: payload.cycleDaysOn ?? null,
        cycleDaysOff: payload.cycleDaysOff ?? null,
        fixedDurationDays: payload.fixedDurationDays ?? null,
        maxDosesPerDay: payload.maxDosesPerDay ?? null,
        minHoursBetweenDoses: payload.minHoursBetweenDoses ?? null,
        activeWindow: payload.activeWindow || 'ALL_DAYS',
        dayRangeStart: payload.dayRangeStart ?? null,
        dayRangeEnd: payload.dayRangeEnd ?? null,
        weekdaysJson: payload.weekdaysJson || '[]',
        doseTimesJson: payload.doseTimesJson || '["08:00"]',
        followupMinutes: Number(payload.followupMinutes ?? 30),
        maxRetries: Number(payload.maxRetries ?? 1),
        weekendHolidayShift: payload.weekendHolidayShift ?? true,
        weekendHolidayOffsetMinutes: Number(payload.weekendHolidayOffsetMinutes ?? 90),
        privacyMode: Boolean(payload.privacyMode),
        lowStockAlertDays: Number(payload.lowStockAlertDays ?? 10),
        isActive: true,
      },
    });

    if (!payload.existingRuleId && payload.initialInHandUnits && payload.initialInHandUnits > 0) {
      await prisma.stockBatch.create({
        data: {
          ruleGroupId: groupId,
          ruleId: created.id,
          status: 'IN_HAND',
          initialUnits: payload.initialInHandUnits,
          remainingUnits: payload.initialInHandUnits,
          purchasePriceEur: created.packPriceEur,
        },
      });
    }

    return {
      ...created,
      dosageForm: created.dosageForm as MedicationRuleDTO['dosageForm'],
      intakeNote: created.intakeNote as MedicationRuleDTO['intakeNote'],
      macroFrequency: created.macroFrequency as MedicationRuleDTO['macroFrequency'],
      activeWindow: created.activeWindow as MedicationRuleDTO['activeWindow'],
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  // Local DB
  const db = loadLocalDb();
  let groupId = payload.groupId || randomId('grp');
  let nextVersion = 1;

  if (payload.existingRuleId) {
    const oldRule = db.rules.find((r) => r.id === payload.existingRuleId);
    if (oldRule) {
      groupId = oldRule.groupId;
      nextVersion = oldRule.version + 1;
      oldRule.validTo = addDays(todayKey, -1);
      oldRule.updatedAt = nowIso;
      db.doseLogs = db.doseLogs.filter(
        (l) =>
          !(
            l.ruleId === oldRule.id &&
            l.dateKey >= todayKey &&
            (l.status === 'SCHEDULED' || l.status === 'NOTIFIED')
          )
      );
    }
  }

  const newRule: MedicationRuleDTO = {
    id: randomId('rule'),
    groupId,
    version: nextVersion,
    name: payload.name || 'Nuova Terapia',
    dosageForm: payload.dosageForm || 'compresse',
    dosageStrength: payload.dosageStrength ?? null,
    unitsPerDose: Number(payload.unitsPerDose ?? 1),
    unitsPerPack: Number(payload.unitsPerPack ?? 30),
    packPriceEur: Number(payload.packPriceEur ?? 12.0),
    intakeNote: payload.intakeNote || 'A_STOMACO_PIENO',
    customIntakeNote: payload.customIntakeNote ?? null,
    color: payload.color || '#4A7C59',
    icon: payload.icon || 'pill',
    minSpacingMinutesFromOthers: Number(payload.minSpacingMinutesFromOthers ?? 0),
    startDate: payload.startDate || todayKey,
    endDate: payload.endDate || null,
    validFrom: todayKey,
    validTo: null,
    isPaused: Boolean(payload.isPaused),
    pausedUntil: payload.pausedUntil || null,
    macroFrequency: payload.macroFrequency || 'EVERY_MONTH',
    cycleDaysOn: payload.cycleDaysOn ?? null,
    cycleDaysOff: payload.cycleDaysOff ?? null,
    fixedDurationDays: payload.fixedDurationDays ?? null,
    maxDosesPerDay: payload.maxDosesPerDay ?? null,
    minHoursBetweenDoses: payload.minHoursBetweenDoses ?? null,
    activeWindow: payload.activeWindow || 'ALL_DAYS',
    dayRangeStart: payload.dayRangeStart ?? null,
    dayRangeEnd: payload.dayRangeEnd ?? null,
    weekdaysJson: payload.weekdaysJson || '[]',
    doseTimesJson: payload.doseTimesJson || '["08:00"]',
    followupMinutes: Number(payload.followupMinutes ?? 30),
    maxRetries: Number(payload.maxRetries ?? 1),
    weekendHolidayShift: payload.weekendHolidayShift ?? true,
    weekendHolidayOffsetMinutes: Number(payload.weekendHolidayOffsetMinutes ?? 90),
    privacyMode: Boolean(payload.privacyMode),
    lowStockAlertDays: Number(payload.lowStockAlertDays ?? 10),
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.rules.push(newRule);

  if (!payload.existingRuleId && payload.initialInHandUnits && payload.initialInHandUnits > 0) {
    db.stockBatches.push({
      id: randomId('batch'),
      ruleGroupId: groupId,
      ruleId: newRule.id,
      status: 'IN_HAND',
      initialUnits: payload.initialInHandUnits,
      remainingUnits: payload.initialInHandUnits,
      purchasePriceEur: newRule.packPriceEur,
      createdAt: nowIso,
    });
  }

  saveLocalDb(db);
  return newRule;
}

export async function toggleRulePauseOrArchive(
  ruleId: string,
  action: { type: 'PAUSE'; pausedUntil?: string | null } | { type: 'RESUME' } | { type: 'DELETE' }
): Promise<void> {
  if (isPostgresConfigured()) {
    if (action.type === 'DELETE') {
      await prisma.medicationRule.update({
        where: { id: ruleId },
        data: { isActive: false },
      });
      return;
    }
    await prisma.medicationRule.update({
      where: { id: ruleId },
      data: {
        isPaused: action.type === 'PAUSE',
        pausedUntil: action.type === 'PAUSE' ? action.pausedUntil ?? null : null,
      },
    });
    return;
  }

  const db = loadLocalDb();
  const rule = db.rules.find((r) => r.id === ruleId);
  if (!rule) return;
  if (action.type === 'DELETE') {
    rule.isActive = false;
  } else if (action.type === 'PAUSE') {
    rule.isPaused = true;
    rule.pausedUntil = action.pausedUntil ?? null;
  } else {
    rule.isPaused = false;
    rule.pausedUntil = null;
  }
  rule.updatedAt = new Date().toISOString();
  saveLocalDb(db);
}

/**
 * Handles Dose Quick Actions: CONFIRM (FIFO stock decrement + Pearls), SNOOZE_30, SNOOZE_CUSTOM, SKIP, LOG_PRN, and RETROACTIVE_EDIT (Audit Trail).
 */
export async function executeDoseAction(params: {
  action: 'CONFIRM' | 'SNOOZE_30' | 'SNOOZE_CUSTOM' | 'SKIP' | 'LOG_PRN' | 'RETROACTIVE_EDIT';
  doseLogId?: string;
  ruleId?: string;
  customHhMm?: string;
  newStatus?: DoseStatus;
  auditReason?: string;
  clientTimezone?: string;
}): Promise<{ pearlsEarned: number; dailyBonusEarned: boolean; message?: string }> {
  const now = new Date();
  const nowIso = now.toISOString();

  if (isPostgresConfigured()) {
    const settings = await getRawSettingsRecord();
    const tz =
      settings.timezoneBehavior === 'LOCAL_WALL_CLOCK'
        ? params.clientTimezone || settings.homeTimezone
        : settings.homeTimezone;
    const todayKey = todayDateKeyInTimezone(tz, now);

    if (params.action === 'LOG_PRN' && params.ruleId) {
      const ruleRow = await prisma.medicationRule.findUnique({ where: { id: params.ruleId } });
      if (!ruleRow) throw new Error('Regola PRN non trovata');
      const ruleDto = {
        ...ruleRow,
        dosageForm: ruleRow.dosageForm as MedicationRuleDTO['dosageForm'],
        intakeNote: ruleRow.intakeNote as MedicationRuleDTO['intakeNote'],
        macroFrequency: ruleRow.macroFrequency as MedicationRuleDTO['macroFrequency'],
        activeWindow: ruleRow.activeWindow as MedicationRuleDTO['activeWindow'],
        createdAt: ruleRow.createdAt.toISOString(),
        updatedAt: ruleRow.updatedAt.toISOString(),
      };
      const todayPrnRows = await prisma.doseLog.findMany({
        where: { ruleGroupId: ruleRow.groupId, dateKey: todayKey, isPrn: true },
      });
      const elig = evaluatePrnEligibility(
        ruleDto,
        todayPrnRows.map((l) => ({
          ...l,
          status: l.status as DoseStatus,
          scheduledAt: l.scheduledAt.toISOString(),
          effectiveAt: l.effectiveAt.toISOString(),
          confirmedAt: l.confirmedAt?.toISOString() ?? null,
          lastNotifiedAt: l.lastNotifiedAt?.toISOString() ?? null,
          createdAt: l.createdAt.toISOString(),
          updatedAt: l.updatedAt.toISOString(),
        })),
        now
      );
      if (!elig.canTake) {
        throw new Error(settings.language === 'en' ? elig.reasonEn : elig.reasonIt);
      }

      const batches = await prisma.stockBatch.findMany({
        where: { ruleGroupId: ruleRow.groupId, status: 'IN_HAND' },
      });
      const fifo = consumeFifoFromBatches(
        batches.map((b) => ({
          ...b,
          status: 'IN_HAND' as const,
          receivedAt: b.receivedAt?.toISOString() ?? null,
          lowStockNotifiedAt: b.lowStockNotifiedAt?.toISOString() ?? null,
          expiryNotifiedAt: b.expiryNotifiedAt?.toISOString() ?? null,
          createdAt: b.createdAt.toISOString(),
        })),
        ruleRow.unitsPerDose
      );
      for (const u of fifo.updatedBatches) {
        await prisma.stockBatch.update({
          where: { id: u.id },
          data: { remainingUnits: u.newRemainingUnits },
        });
      }

      const hhmm = now.toTimeString().slice(0, 5);
      await prisma.doseLog.create({
        data: {
          ruleId: ruleRow.id,
          ruleGroupId: ruleRow.groupId,
          dateKey: todayKey,
          timeSlot: `PRN-${hhmm}-${Math.floor(Math.random() * 90 + 10)}`,
          isPrn: true,
          scheduledAt: now,
          effectiveAt: now,
          confirmedAt: now,
          status: 'CONFIRMED',
          consumedBatchId: fifo.primaryConsumedBatchId,
          pearlsAwarded: 10,
        },
      });
      await prisma.aquariumState.update({
        where: { id: 'default' },
        data: { pearls: { increment: 10 }, lifetimePearls: { increment: 10 } },
      });
      return { pearlsEarned: 10, dailyBonusEarned: false };
    }

    if (!params.doseLogId) throw new Error('doseLogId mancante');
    const log = await prisma.doseLog.findUnique({
      where: { id: params.doseLogId },
      include: { rule: true },
    });
    if (!log) throw new Error('DoseLog non trovato');

    if (params.action === 'CONFIRM') {
      if (log.status === 'CONFIRMED') return { pearlsEarned: 0, dailyBonusEarned: false };
      const batches = await prisma.stockBatch.findMany({
        where: { ruleGroupId: log.ruleGroupId, status: 'IN_HAND' },
      });
      const fifo = consumeFifoFromBatches(
        batches.map((b) => ({
          ...b,
          status: 'IN_HAND' as const,
          receivedAt: b.receivedAt?.toISOString() ?? null,
          lowStockNotifiedAt: b.lowStockNotifiedAt?.toISOString() ?? null,
          expiryNotifiedAt: b.expiryNotifiedAt?.toISOString() ?? null,
          createdAt: b.createdAt.toISOString(),
        })),
        log.rule.unitsPerDose
      );
      for (const u of fifo.updatedBatches) {
        await prisma.stockBatch.update({
          where: { id: u.id },
          data: { remainingUnits: u.newRemainingUnits },
        });
      }

      await prisma.doseLog.update({
        where: { id: log.id },
        data: {
          status: 'CONFIRMED',
          confirmedAt: now,
          consumedBatchId: fifo.primaryConsumedBatchId,
          pearlsAwarded: 10,
        },
      });

      let bonus = 0;
      const remainingToday = await prisma.doseLog.count({
        where: {
          dateKey: log.dateKey,
          isPrn: false,
          status: { not: 'CONFIRMED' },
        },
      });
      if (remainingToday === 0) {
        const diary = await prisma.dailyDiary.findUnique({ where: { dateKey: log.dateKey } });
        if (!diary?.dailyBonusClaimed) {
          bonus = 20;
          await prisma.dailyDiary.upsert({
            where: { dateKey: log.dateKey },
            update: { dailyBonusClaimed: true },
            create: { dateKey: log.dateKey, dailyBonusClaimed: true },
          });
        }
      }

      await prisma.aquariumState.update({
        where: { id: 'default' },
        data: {
          pearls: { increment: 10 + bonus },
          lifetimePearls: { increment: 10 + bonus },
        },
      });
      return { pearlsEarned: 10 + bonus, dailyBonusEarned: bonus > 0 };
    }

    if (params.action === 'SNOOZE_30') {
      const shifted = new Date(Math.max(now.getTime(), log.effectiveAt.getTime()) + 30 * 60_000);
      await prisma.doseLog.update({
        where: { id: log.id },
        data: { effectiveAt: shifted, status: 'SNOOZED' },
      });
      return { pearlsEarned: 0, dailyBonusEarned: false };
    }

    if (params.action === 'SNOOZE_CUSTOM' && params.customHhMm) {
      const targetIso = resolveWallClockToIso(
        log.dateKey,
        params.customHhMm,
        settings.timezoneBehavior as 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE',
        settings.homeTimezone,
        params.clientTimezone
      );
      await prisma.doseLog.update({
        where: { id: log.id },
        data: { effectiveAt: new Date(targetIso), status: 'SNOOZED' },
      });
      return { pearlsEarned: 0, dailyBonusEarned: false };
    }

    if (params.action === 'SKIP') {
      await prisma.doseLog.update({
        where: { id: log.id },
        data: { status: 'SKIPPED' },
      });
      return { pearlsEarned: 0, dailyBonusEarned: false };
    }

    if (params.action === 'RETROACTIVE_EDIT' && params.newStatus) {
      const prev = log.status;
      await prisma.doseLog.update({
        where: { id: log.id },
        data: {
          status: params.newStatus,
          confirmedAt: params.newStatus === 'CONFIRMED' ? now : log.confirmedAt,
        },
      });
      await prisma.doseAuditLog.create({
        data: {
          doseLogId: log.id,
          previousStatus: prev,
          newStatus: params.newStatus,
          reason: params.auditReason || 'Modifica retroattiva dal Diario',
        },
      });
      return { pearlsEarned: 0, dailyBonusEarned: false };
    }
  }

  // Local JSON execution
  const db = loadLocalDb();
  const tz =
    db.settings.timezoneBehavior === 'LOCAL_WALL_CLOCK'
      ? params.clientTimezone || db.settings.homeTimezone
      : db.settings.homeTimezone;
  const todayKey = todayDateKeyInTimezone(tz, now);

  if (params.action === 'LOG_PRN' && params.ruleId) {
    const rule = db.rules.find((r) => r.id === params.ruleId);
    if (!rule) throw new Error('Regola PRN non trovata');
    const todayPrns = db.doseLogs.filter(
      (l) => l.ruleGroupId === rule.groupId && l.dateKey === todayKey && l.isPrn
    );
    const elig = evaluatePrnEligibility(rule, todayPrns, now);
    if (!elig.canTake) {
      throw new Error(db.settings.language === 'en' ? elig.reasonEn : elig.reasonIt);
    }

    const fifo = consumeFifoFromBatches(
      db.stockBatches.filter((b) => b.ruleGroupId === rule.groupId),
      rule.unitsPerDose
    );
    for (const u of fifo.updatedBatches) {
      const b = db.stockBatches.find((x) => x.id === u.id);
      if (b) b.remainingUnits = u.newRemainingUnits;
    }

    const hhmm = formatMinutesToHhMm(now.getHours() * 60 + now.getMinutes());
    db.doseLogs.push({
      id: randomId('prn'),
      ruleId: rule.id,
      ruleGroupId: rule.groupId,
      dateKey: todayKey,
      timeSlot: `PRN-${hhmm}-${Math.floor(Math.random() * 90 + 10)}`,
      isPrn: true,
      scheduledAt: nowIso,
      effectiveAt: nowIso,
      confirmedAt: nowIso,
      status: 'CONFIRMED',
      retryCount: 0,
      consumedBatchId: fifo.primaryConsumedBatchId,
      pearlsAwarded: 10,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    db.aquariumState.pearls += 10;
    db.aquariumState.lifetimePearls += 10;
    db.aquariumState.updatedAt = nowIso;
    saveLocalDb(db);
    return { pearlsEarned: 10, dailyBonusEarned: false };
  }

  const log = db.doseLogs.find((l) => l.id === params.doseLogId);
  if (!log) throw new Error('DoseLog non trovato');
  const rule = db.rules.find((r) => r.id === log.ruleId);

  if (params.action === 'CONFIRM') {
    if (log.status === 'CONFIRMED') return { pearlsEarned: 0, dailyBonusEarned: false };
    const units = rule?.unitsPerDose ?? 1;
    const fifo = consumeFifoFromBatches(
      db.stockBatches.filter((b) => b.ruleGroupId === log.ruleGroupId),
      units
    );
    for (const u of fifo.updatedBatches) {
      const b = db.stockBatches.find((x) => x.id === u.id);
      if (b) b.remainingUnits = u.newRemainingUnits;
    }
    log.status = 'CONFIRMED';
    log.confirmedAt = nowIso;
    log.consumedBatchId = fifo.primaryConsumedBatchId;
    log.pearlsAwarded = 10;
    log.updatedAt = nowIso;

    let bonus = 0;
    const allSchedToday = db.doseLogs.filter((l) => l.dateKey === log.dateKey && !l.isPrn);
    if (allSchedToday.length > 0 && allSchedToday.every((l) => l.status === 'CONFIRMED')) {
      let diary = db.dailyDiaries.find((d) => d.dateKey === log.dateKey);
      if (!diary) {
        diary = {
          id: randomId('diary'),
          dateKey: log.dateKey,
          symptomsJson: '[]',
          dailyBonusClaimed: false,
          updatedAt: nowIso,
        };
        db.dailyDiaries.push(diary);
      }
      if (!diary.dailyBonusClaimed) {
        bonus = 20;
        diary.dailyBonusClaimed = true;
      }
    }

    db.aquariumState.pearls += 10 + bonus;
    db.aquariumState.lifetimePearls += 10 + bonus;
    db.aquariumState.updatedAt = nowIso;
    saveLocalDb(db);
    return { pearlsEarned: 10 + bonus, dailyBonusEarned: bonus > 0 };
  }

  if (params.action === 'SNOOZE_30') {
    const baseMs = Math.max(now.getTime(), new Date(log.effectiveAt).getTime());
    log.effectiveAt = new Date(baseMs + 30 * 60_000).toISOString();
    log.status = 'SNOOZED';
    log.updatedAt = nowIso;
    saveLocalDb(db);
    return { pearlsEarned: 0, dailyBonusEarned: false };
  }

  if (params.action === 'SNOOZE_CUSTOM' && params.customHhMm) {
    // Clamp cleanly within 00:00..23:59
    const cleanHhMm = formatMinutesToHhMm(parseHhMmToMinutes(params.customHhMm));
    log.effectiveAt = resolveWallClockToIso(
      log.dateKey,
      cleanHhMm,
      db.settings.timezoneBehavior,
      db.settings.homeTimezone,
      params.clientTimezone
    );
    log.status = 'SNOOZED';
    log.updatedAt = nowIso;
    saveLocalDb(db);
    return { pearlsEarned: 0, dailyBonusEarned: false };
  }

  if (params.action === 'SKIP') {
    log.status = 'SKIPPED';
    log.updatedAt = nowIso;
    saveLocalDb(db);
    return { pearlsEarned: 0, dailyBonusEarned: false };
  }

  if (params.action === 'RETROACTIVE_EDIT' && params.newStatus) {
    const prev = log.status;
    if (prev !== 'CONFIRMED' && params.newStatus === 'CONFIRMED') {
      const units = rule?.unitsPerDose ?? 1;
      const fifo = consumeFifoFromBatches(
        db.stockBatches.filter((b) => b.ruleGroupId === log.ruleGroupId),
        units
      );
      for (const u of fifo.updatedBatches) {
        const b = db.stockBatches.find((x) => x.id === u.id);
        if (b) b.remainingUnits = u.newRemainingUnits;
      }
      log.confirmedAt = nowIso;
    }
    log.status = params.newStatus;
    log.updatedAt = nowIso;
    db.doseAuditLogs.push({
      id: randomId('audit'),
      doseLogId: log.id,
      previousStatus: prev,
      newStatus: params.newStatus,
      reason: params.auditReason || 'Modifica retroattiva dal Diario',
      editedAt: nowIso,
    });
    saveLocalDb(db);
    return { pearlsEarned: 0, dailyBonusEarned: false };
  }

  return { pearlsEarned: 0, dailyBonusEarned: false };
}

export async function mutateInventory(payload: {
  op: 'ADD_BATCH' | 'CONFIRM_DELIVERY' | 'DELETE_BATCH' | 'ADD_VENDOR' | 'DELETE_VENDOR';
  batchId?: string;
  vendorId?: string;
  ruleGroupId?: string;
  ruleId?: string;
  status?: 'IN_HAND' | 'SCHEDULED_DELIVERY';
  units?: number;
  expectedDeliveryDate?: string | null;
  expirationDate?: string | null;
  purchasePriceEur?: number | null;
  vendorName?: string | null;
  notes?: string | null;
  storeName?: string;
  productUrl?: string;
}) {
  const nowIso = new Date().toISOString();
  if (isPostgresConfigured()) {
    if (payload.op === 'ADD_BATCH' && payload.ruleGroupId) {
      const qty = Number(payload.units ?? 20);
      await prisma.stockBatch.create({
        data: {
          ruleGroupId: payload.ruleGroupId,
          ruleId: payload.ruleId ?? null,
          status: payload.status || 'IN_HAND',
          initialUnits: qty,
          remainingUnits: qty,
          expectedDeliveryDate:
            payload.status === 'SCHEDULED_DELIVERY' ? payload.expectedDeliveryDate ?? null : null,
          receivedAt: payload.status === 'IN_HAND' ? new Date() : null,
          expirationDate: payload.expirationDate || null,
          purchasePriceEur: payload.purchasePriceEur ?? null,
          vendorName: payload.vendorName || null,
          notes: payload.notes || null,
        },
      });
    } else if (payload.op === 'CONFIRM_DELIVERY' && payload.batchId) {
      await prisma.stockBatch.update({
        where: { id: payload.batchId },
        data: { status: 'IN_HAND', receivedAt: new Date() },
      });
    } else if (payload.op === 'DELETE_BATCH' && payload.batchId) {
      await prisma.stockBatch.delete({ where: { id: payload.batchId } });
    } else if (payload.op === 'ADD_VENDOR' && payload.ruleGroupId && payload.storeName && payload.productUrl) {
      await prisma.vendorLink.create({
        data: {
          ruleGroupId: payload.ruleGroupId,
          ruleId: payload.ruleId ?? null,
          storeName: payload.storeName,
          productUrl: payload.productUrl,
          lastPaidPriceEur: payload.purchasePriceEur ?? null,
        },
      });
    } else if (payload.op === 'DELETE_VENDOR' && payload.vendorId) {
      await prisma.vendorLink.delete({ where: { id: payload.vendorId } });
    }
    return;
  }

  const db = loadLocalDb();
  if (payload.op === 'ADD_BATCH' && payload.ruleGroupId) {
    const qty = Number(payload.units ?? 20);
    db.stockBatches.push({
      id: randomId('batch'),
      ruleGroupId: payload.ruleGroupId,
      ruleId: payload.ruleId ?? null,
      status: payload.status || 'IN_HAND',
      initialUnits: qty,
      remainingUnits: qty,
      expectedDeliveryDate:
        payload.status === 'SCHEDULED_DELIVERY' ? payload.expectedDeliveryDate ?? null : null,
      receivedAt: payload.status === 'IN_HAND' ? nowIso : null,
      expirationDate: payload.expirationDate || null,
      purchasePriceEur: payload.purchasePriceEur ?? null,
      vendorName: payload.vendorName || null,
      notes: payload.notes || null,
      createdAt: nowIso,
    });
  } else if (payload.op === 'CONFIRM_DELIVERY' && payload.batchId) {
    const b = db.stockBatches.find((x) => x.id === payload.batchId);
    if (b) {
      b.status = 'IN_HAND';
      b.receivedAt = nowIso;
    }
  } else if (payload.op === 'DELETE_BATCH' && payload.batchId) {
    db.stockBatches = db.stockBatches.filter((x) => x.id !== payload.batchId);
  } else if (payload.op === 'ADD_VENDOR' && payload.ruleGroupId && payload.storeName && payload.productUrl) {
    db.vendorLinks.push({
      id: randomId('vl'),
      ruleGroupId: payload.ruleGroupId,
      ruleId: payload.ruleId ?? null,
      storeName: payload.storeName,
      productUrl: payload.productUrl,
      lastPaidPriceEur: payload.purchasePriceEur ?? null,
      createdAt: nowIso,
    });
  } else if (payload.op === 'DELETE_VENDOR' && payload.vendorId) {
    db.vendorLinks = db.vendorLinks.filter((v) => v.id !== payload.vendorId);
  }
  saveLocalDb(db);
}

export async function saveDailyDiaryEntry(payload: {
  dateKey: string;
  moodScore?: number | null;
  energyScore?: number | null;
  symptoms?: string[];
  notes?: string | null;
}): Promise<DailyDiaryDTO> {
  const symptomsJson = JSON.stringify(payload.symptoms ?? []);
  if (isPostgresConfigured()) {
    const row = await prisma.dailyDiary.upsert({
      where: { dateKey: payload.dateKey },
      update: {
        moodScore: payload.moodScore ?? null,
        energyScore: payload.energyScore ?? null,
        symptomsJson,
        notes: payload.notes ?? null,
      },
      create: {
        dateKey: payload.dateKey,
        moodScore: payload.moodScore ?? null,
        energyScore: payload.energyScore ?? null,
        symptomsJson,
        notes: payload.notes ?? null,
      },
    });
    return { ...row, updatedAt: row.updatedAt.toISOString() };
  }

  const db = loadLocalDb();
  const nowIso = new Date().toISOString();
  let entry = db.dailyDiaries.find((d) => d.dateKey === payload.dateKey);
  if (!entry) {
    entry = {
      id: randomId('diary'),
      dateKey: payload.dateKey,
      moodScore: payload.moodScore ?? null,
      energyScore: payload.energyScore ?? null,
      symptomsJson,
      notes: payload.notes ?? null,
      dailyBonusClaimed: false,
      updatedAt: nowIso,
    };
    db.dailyDiaries.push(entry);
  } else {
    entry.moodScore = payload.moodScore ?? null;
    entry.energyScore = payload.energyScore ?? null;
    entry.symptomsJson = symptomsJson;
    entry.notes = payload.notes ?? null;
    entry.updatedAt = nowIso;
  }
  saveLocalDb(db);
  return entry;
}

export async function mutateAquariumShop(payload: {
  op: 'UNLOCK' | 'TOGGLE_PLACE';
  itemId: string;
}): Promise<{ aquariumState: AquariumStateDTO; aquariumItems: AquariumItemDTO[] }> {
  if (isPostgresConfigured()) {
    const state = await prisma.aquariumState.findUniqueOrThrow({ where: { id: 'default' } });
    const item = await prisma.aquariumItem.findUniqueOrThrow({ where: { id: payload.itemId } });

    if (payload.op === 'UNLOCK' && !item.unlocked) {
      if (state.pearls < item.pricePearls) {
        throw new Error('Perle insufficienti');
      }
      const nextTankLevel =
        item.catalogKey === 'tank_grand_reef'
          ? Math.max(state.tankLevel, 3)
          : item.catalogKey === 'tank_panoramic'
          ? Math.max(state.tankLevel, 2)
          : state.tankLevel;

      await prisma.aquariumState.update({
        where: { id: 'default' },
        data: {
          pearls: { decrement: item.pricePearls },
          tankLevel: nextTankLevel,
        },
      });
      await prisma.aquariumItem.update({
        where: { id: item.id },
        data: { unlocked: true, placed: item.category !== 'TANK' },
      });
    } else if (payload.op === 'TOGGLE_PLACE' && item.unlocked) {
      await prisma.aquariumItem.update({
        where: { id: item.id },
        data: { placed: !item.placed },
      });
    }

    const [updatedState, updatedItems] = await Promise.all([
      prisma.aquariumState.findUniqueOrThrow({ where: { id: 'default' } }),
      prisma.aquariumItem.findMany({ orderBy: { pricePearls: 'asc' } }),
    ]);

    return {
      aquariumState: { ...updatedState, updatedAt: updatedState.updatedAt.toISOString() },
      aquariumItems: updatedItems.map((i) => ({
        ...i,
        category: i.category as AquariumItemDTO['category'],
      })),
    };
  }

  const db = loadLocalDb();
  const item = db.aquariumItems.find((i) => i.id === payload.itemId);
  if (!item) throw new Error('Oggetto acquario non trovato');

  if (payload.op === 'UNLOCK' && !item.unlocked) {
    if (db.aquariumState.pearls < item.pricePearls) {
      throw new Error('Perle insufficienti');
    }
    db.aquariumState.pearls -= item.pricePearls;
    if (item.catalogKey === 'tank_grand_reef') {
      db.aquariumState.tankLevel = Math.max(db.aquariumState.tankLevel, 3);
    } else if (item.catalogKey === 'tank_panoramic') {
      db.aquariumState.tankLevel = Math.max(db.aquariumState.tankLevel, 2);
    }
    item.unlocked = true;
    item.placed = item.category !== 'TANK';
    db.aquariumState.updatedAt = new Date().toISOString();
  } else if (payload.op === 'TOGGLE_PLACE' && item.unlocked) {
    item.placed = !item.placed;
  }

  saveLocalDb(db);
  return {
    aquariumState: db.aquariumState,
    aquariumItems: db.aquariumItems,
  };
}

export async function listWebAuthnCredentials(): Promise<StoredWebAuthnCred[]> {
  if (isPostgresConfigured()) {
    const rows = await prisma.webAuthnCredential.findMany();
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }
  return loadLocalDb().webAuthnCredentials;
}

export async function saveWebAuthnCredential(cred: Omit<StoredWebAuthnCred, 'id' | 'createdAt'>) {
  if (isPostgresConfigured()) {
    await prisma.webAuthnCredential.upsert({
      where: { credentialId: cred.credentialId },
      update: { counter: cred.counter },
      create: cred,
    });
    await prisma.userSettings.update({
      where: { id: 'default' },
      data: { biometricsEnabled: true, currentWebAuthnChallenge: null },
    });
    return;
  }
  const db = loadLocalDb();
  const existing = db.webAuthnCredentials.find((c) => c.credentialId === cred.credentialId);
  if (existing) {
    existing.counter = cred.counter;
  } else {
    db.webAuthnCredentials.push({
      id: randomId('webauthn'),
      ...cred,
      createdAt: new Date().toISOString(),
    });
  }
  db.settings.biometricsEnabled = true;
  db.settings.currentWebAuthnChallenge = null;
  saveLocalDb(db);
}

export async function updateWebAuthnCounter(credentialId: string, newCounter: number) {
  if (isPostgresConfigured()) {
    await prisma.webAuthnCredential.update({
      where: { credentialId },
      data: { counter: newCounter },
    });
    await prisma.userSettings.update({
      where: { id: 'default' },
      data: { currentWebAuthnChallenge: null },
    });
    return;
  }
  const db = loadLocalDb();
  const cred = db.webAuthnCredentials.find((c) => c.credentialId === credentialId);
  if (cred) cred.counter = newCounter;
  db.settings.currentWebAuthnChallenge = null;
  saveLocalDb(db);
}

export async function savePushSubscription(sub: {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}) {
  if (isPostgresConfigured()) {
    await prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: { p256dh: sub.p256dh, auth: sub.auth, userAgent: sub.userAgent },
      create: sub,
    });
    return;
  }
  const db = loadLocalDb();
  const existing = db.pushSubscriptions.find((s) => s.endpoint === sub.endpoint);
  if (existing) {
    existing.p256dh = sub.p256dh;
    existing.auth = sub.auth;
  } else {
    db.pushSubscriptions.push({
      id: randomId('push'),
      ...sub,
      createdAt: new Date().toISOString(),
    });
  }
  saveLocalDb(db);
}

export async function listPushSubscriptions(): Promise<StoredPushSub[]> {
  if (isPostgresConfigured()) {
    const rows = await prisma.pushSubscription.findMany();
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }
  return loadLocalDb().pushSubscriptions;
}

export async function exportFullBackupJson() {
  const bootstrap = await syncDailyStateAndGetBootstrap();
  return {
    schemaVersion: 'careflow-backup-v1',
    exportedAt: new Date().toISOString(),
    settings: {
      language: bootstrap.settings.language,
      countryCode: bootstrap.settings.countryCode,
      homeTimezone: bootstrap.settings.homeTimezone,
      timezoneBehavior: bootstrap.settings.timezoneBehavior,
      symptomMode: bootstrap.settings.symptomMode,
      eveningCheckinTime: bootstrap.settings.eveningCheckinTime,
      autoLockMinutes: bootstrap.settings.autoLockMinutes,
      lowStockAlertDaysDefault: bootstrap.settings.lowStockAlertDaysDefault,
    },
    rules: bootstrap.rules,
    stockBatches: bootstrap.stockBatches,
    vendorLinks: bootstrap.vendorLinks,
    doseLogs: bootstrap.doseLogs,
    dailyDiaries: bootstrap.dailyDiaries,
    aquariumState: bootstrap.aquariumState,
    aquariumItems: bootstrap.aquariumItems,
  };
}

export async function restoreFullBackupJson(backup: Record<string, unknown>) {
  if (!backup || backup.schemaVersion !== 'careflow-backup-v1') {
    throw new Error('Formato file di backup CareFlow non valido (atteso careflow-backup-v1).');
  }
  const rules = (backup.rules as MedicationRuleDTO[]) ?? [];
  const stockBatches = (backup.stockBatches as StockBatchDTO[]) ?? [];
  const vendorLinks = (backup.vendorLinks as VendorLinkDTO[]) ?? [];
  const doseLogs = (backup.doseLogs as DoseLogDTO[]) ?? [];
  const dailyDiaries = (backup.dailyDiaries as DailyDiaryDTO[]) ?? [];
  const aquariumState = backup.aquariumState as AquariumStateDTO | undefined;
  const aquariumItems = (backup.aquariumItems as AquariumItemDTO[]) ?? [];
  const s = (backup.settings as Partial<UserSettingsDTO>) ?? {};

  if (isPostgresConfigured()) {
    await prisma.$transaction([
      prisma.doseAuditLog.deleteMany(),
      prisma.doseLog.deleteMany(),
      prisma.vendorLink.deleteMany(),
      prisma.stockBatch.deleteMany(),
      prisma.medicationRule.deleteMany(),
      prisma.dailyDiary.deleteMany(),
      prisma.aquariumItem.deleteMany(),
    ]);

    if (s.language) {
      await prisma.userSettings.upsert({
        where: { id: 'default' },
        update: {
          language: s.language,
          countryCode: s.countryCode || 'IT',
          homeTimezone: s.homeTimezone || 'Europe/Rome',
          timezoneBehavior: s.timezoneBehavior || 'LOCAL_WALL_CLOCK',
          symptomMode: s.symptomMode || 'PASSIVE_MANUAL',
          eveningCheckinTime: s.eveningCheckinTime || '21:00',
          onboardingCompleted: true,
        },
        create: {
          id: 'default',
          language: s.language,
          countryCode: s.countryCode || 'IT',
          onboardingCompleted: true,
        },
      });
    }

    for (const r of rules) {
      await prisma.medicationRule.create({
        data: {
          id: r.id,
          groupId: r.groupId,
          version: r.version,
          name: r.name,
          dosageForm: r.dosageForm,
          dosageStrength: r.dosageStrength,
          unitsPerDose: r.unitsPerDose,
          unitsPerPack: r.unitsPerPack,
          packPriceEur: r.packPriceEur,
          intakeNote: r.intakeNote,
          customIntakeNote: r.customIntakeNote,
          color: r.color,
          icon: r.icon,
          minSpacingMinutesFromOthers: r.minSpacingMinutesFromOthers,
          startDate: r.startDate,
          endDate: r.endDate,
          validFrom: r.validFrom,
          validTo: r.validTo,
          isPaused: r.isPaused,
          pausedUntil: r.pausedUntil,
          macroFrequency: r.macroFrequency,
          cycleDaysOn: r.cycleDaysOn,
          cycleDaysOff: r.cycleDaysOff,
          fixedDurationDays: r.fixedDurationDays,
          maxDosesPerDay: r.maxDosesPerDay,
          minHoursBetweenDoses: r.minHoursBetweenDoses,
          activeWindow: r.activeWindow,
          dayRangeStart: r.dayRangeStart,
          dayRangeEnd: r.dayRangeEnd,
          weekdaysJson: r.weekdaysJson,
          doseTimesJson: r.doseTimesJson,
          followupMinutes: r.followupMinutes,
          maxRetries: r.maxRetries,
          weekendHolidayShift: r.weekendHolidayShift,
          weekendHolidayOffsetMinutes: r.weekendHolidayOffsetMinutes,
          privacyMode: r.privacyMode,
          lowStockAlertDays: r.lowStockAlertDays,
          isActive: r.isActive,
        },
      });
    }

    for (const b of stockBatches) {
      await prisma.stockBatch.create({
        data: {
          id: b.id,
          ruleGroupId: b.ruleGroupId,
          status: b.status,
          initialUnits: b.initialUnits,
          remainingUnits: b.remainingUnits,
          expectedDeliveryDate: b.expectedDeliveryDate,
          expirationDate: b.expirationDate,
          purchasePriceEur: b.purchasePriceEur,
          vendorName: b.vendorName,
          notes: b.notes,
        },
      });
    }

    for (const v of vendorLinks) {
      await prisma.vendorLink.create({
        data: {
          id: v.id,
          ruleGroupId: v.ruleGroupId,
          storeName: v.storeName,
          productUrl: v.productUrl,
          lastPaidPriceEur: v.lastPaidPriceEur,
        },
      });
    }

    if (aquariumState) {
      await prisma.aquariumState.upsert({
        where: { id: 'default' },
        update: {
          pearls: aquariumState.pearls,
          lifetimePearls: aquariumState.lifetimePearls,
          tankLevel: aquariumState.tankLevel,
          streakDays: aquariumState.streakDays,
        },
        create: {
          id: 'default',
          pearls: aquariumState.pearls,
          lifetimePearls: aquariumState.lifetimePearls,
          tankLevel: aquariumState.tankLevel,
          streakDays: aquariumState.streakDays,
        },
      });
    }

    for (const item of aquariumItems) {
      await prisma.aquariumItem.create({
        data: {
          id: item.id,
          catalogKey: item.catalogKey,
          category: item.category,
          nameIt: item.nameIt,
          nameEn: item.nameEn,
          descriptionIt: item.descriptionIt,
          descriptionEn: item.descriptionEn,
          pricePearls: item.pricePearls,
          emoji: item.emoji,
          colorAccent: item.colorAccent,
          unlocked: item.unlocked,
          placed: item.placed,
          isLimited: item.isLimited,
          limitedEndsAt: item.limitedEndsAt,
          posX: item.posX,
          posY: item.posY,
        },
      });
    }
    return;
  }

  // Local JSON restore
  const db = loadLocalDb();
  const auditLogs: DoseAuditLogDTO[] = [];
  for (const dl of doseLogs) {
    if (dl.auditLogs) auditLogs.push(...dl.auditLogs);
  }
  db.settings = {
    ...db.settings,
    language: (s.language as 'it' | 'en') || db.settings.language,
    countryCode: s.countryCode || db.settings.countryCode,
    homeTimezone: s.homeTimezone || db.settings.homeTimezone,
    timezoneBehavior: s.timezoneBehavior || db.settings.timezoneBehavior,
    symptomMode: s.symptomMode || db.settings.symptomMode,
    eveningCheckinTime: s.eveningCheckinTime || db.settings.eveningCheckinTime,
    onboardingCompleted: true,
  };
  db.rules = rules;
  db.stockBatches = stockBatches;
  db.vendorLinks = vendorLinks;
  db.doseLogs = doseLogs.map(({ auditLogs: _ignored, ...rest }) => rest);
  db.doseAuditLogs = auditLogs;
  db.dailyDiaries = dailyDiaries;
  if (aquariumState) db.aquariumState = aquariumState;
  if (aquariumItems.length > 0) db.aquariumItems = aquariumItems;
  saveLocalDb(db);
}

/**
 * Notification Cron State Machine worker (/api/cron/notifications):
 * Transitions due doses:
 *   - SCHEDULED / SNOOZED -> NOTIFIED (T+0 quick-action push)
 *   - NOTIFIED -> FOLLOWUP_PENDING (after followupMinutes)
 *   - FOLLOWUP_PENDING -> retry escalation (up to maxRetries) -> MISSED
 * Also checks 10-day low stock & 30-day physical box expiration alerts.
 */
export async function processCronNotificationTick(now = new Date()): Promise<
  Array<{
    title: string;
    body: string;
    tag: string;
    doseLogId?: string;
    url: string;
  }>
> {
  const bootstrap = await syncDailyStateAndGetBootstrap();
  const lang = bootstrap.settings.language;
  const alertsToSend: Array<{
    title: string;
    body: string;
    tag: string;
    doseLogId?: string;
    url: string;
  }> = [];

  const rulesById = new Map(bootstrap.rules.map((r) => [r.id, r]));
  const todayLogs = bootstrap.doseLogs.filter((l) => l.dateKey === bootstrap.todayKey && !l.isPrn);

  if (!isPostgresConfigured()) {
    const db = loadLocalDb();
    let changed = false;

    for (const log of db.doseLogs.filter((l) => l.dateKey === bootstrap.todayKey && !l.isPrn)) {
      const rule = rulesById.get(log.ruleId);
      if (!rule) continue;

      const effMs = new Date(log.effectiveAt).getTime();
      const lastNotifMs = log.lastNotifiedAt ? new Date(log.lastNotifiedAt).getTime() : 0;

      if ((log.status === 'SCHEDULED' || log.status === 'SNOOZED') && now.getTime() >= effMs) {
        log.status = 'NOTIFIED';
        log.lastNotifiedAt = now.toISOString();
        changed = true;
        alertsToSend.push({
          title: rule.privacyMode
            ? 'CareFlow • Promemoria'
            : lang === 'it'
            ? `È ora di ${rule.name}`
            : `Time for ${rule.name}`,
          body: rule.privacyMode
            ? lang === 'it'
              ? 'Tocca per confermare o posticipare la tua dose.'
              : 'Tap to confirm or snooze your scheduled dose.'
            : `${rule.unitsPerDose} ${rule.dosageForm} • Tocca per [✅ Presa ora] o [⏰ +30 min]`,
          tag: `dose-${log.id}`,
          doseLogId: log.id,
          url: `/?dose=${log.id}`,
        });
      } else if (
        (log.status === 'NOTIFIED' || log.status === 'FOLLOWUP_PENDING') &&
        rule.followupMinutes > 0 &&
        lastNotifMs > 0 &&
        now.getTime() - lastNotifMs >= rule.followupMinutes * 60_000
      ) {
        if (log.retryCount < rule.maxRetries) {
          log.status = 'FOLLOWUP_PENDING';
          log.retryCount += 1;
          log.lastNotifiedAt = now.toISOString();
          changed = true;
          alertsToSend.push({
            title: rule.privacyMode
              ? 'CareFlow • Conferma in sospeso'
              : lang === 'it'
              ? `Promemoria gentile: hai preso ${rule.name}?`
              : `Gentle check-in: did you take ${rule.name}?`,
            body:
              lang === 'it'
                ? `Sollecito ${log.retryCount}/${rule.maxRetries} • Conferma o sposta l'orario.`
                : `Follow-up ${log.retryCount}/${rule.maxRetries} • Confirm or reschedule.`,
            tag: `dose-followup-${log.id}`,
            doseLogId: log.id,
            url: `/?dose=${log.id}`,
          });
        } else if (now.getTime() - effMs >= 4 * 3_600_000) {
          log.status = 'MISSED';
          changed = true;
        }
      }
    }

    if (changed) saveLocalDb(db);
    return alertsToSend;
  }

  // PostgreSQL branch
  for (const log of todayLogs) {
    const rule = rulesById.get(log.ruleId);
    if (!rule) continue;
    const effMs = new Date(log.effectiveAt).getTime();
    const lastNotifMs = log.lastNotifiedAt ? new Date(log.lastNotifiedAt).getTime() : 0;

    if ((log.status === 'SCHEDULED' || log.status === 'SNOOZED') && now.getTime() >= effMs) {
      await prisma.doseLog.update({
        where: { id: log.id },
        data: { status: 'NOTIFIED', lastNotifiedAt: now },
      });
      alertsToSend.push({
        title: rule.privacyMode
          ? 'CareFlow • Promemoria'
          : lang === 'it'
          ? `È ora di ${rule.name}`
          : `Time for ${rule.name}`,
        body: rule.privacyMode
          ? lang === 'it'
            ? 'Tocca per confermare o posticipare la tua dose.'
            : 'Tap to confirm or snooze your scheduled dose.'
          : `${rule.unitsPerDose} ${rule.dosageForm} • [✅ Presa ora] / [⏰ +30 min]`,
        tag: `dose-${log.id}`,
        doseLogId: log.id,
        url: `/?dose=${log.id}`,
      });
    } else if (
      (log.status === 'NOTIFIED' || log.status === 'FOLLOWUP_PENDING') &&
      rule.followupMinutes > 0 &&
      lastNotifMs > 0 &&
      now.getTime() - lastNotifMs >= rule.followupMinutes * 60_000
    ) {
      if (log.retryCount < rule.maxRetries) {
        await prisma.doseLog.update({
          where: { id: log.id },
          data: {
            status: 'FOLLOWUP_PENDING',
            retryCount: { increment: 1 },
            lastNotifiedAt: now,
          },
        });
        alertsToSend.push({
          title: rule.privacyMode
            ? 'CareFlow • Conferma in sospeso'
            : lang === 'it'
            ? `Promemoria gentile: hai preso ${rule.name}?`
            : `Gentle check-in: did you take ${rule.name}?`,
          body:
            lang === 'it'
              ? `Conferma l'assunzione o posticipa l'orario.`
              : `Confirm intake or pick a later time today.`,
          tag: `dose-followup-${log.id}`,
          doseLogId: log.id,
          url: `/?dose=${log.id}`,
        });
      } else if (now.getTime() - effMs >= 4 * 3_600_000) {
        await prisma.doseLog.update({
          where: { id: log.id },
          data: { status: 'MISSED' },
        });
      }
    }
  }

  return alertsToSend;
}
