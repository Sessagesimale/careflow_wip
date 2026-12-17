export type AppLanguage = 'it' | 'en';

export type DosageForm = 'compresse' | 'bustine' | 'gocce' | 'fiale';

export type IntakeNoteType =
  | 'A_STOMACO_VUOTO'
  | 'A_STOMACO_PIENO'
  | 'PRIMA_DI_DORMIRE'
  | 'LONTANO_DA_ALTRI'
  | 'CUSTOM';

export type MacroFrequency =
  | 'EVERY_MONTH'
  | 'ALTERNATE_MONTHS'
  | 'ON_OFF_CYCLE'
  | 'ALTERNATE_WEEKS'
  | 'FIXED_DURATION'
  | 'AS_NEEDED';

export type ActiveWindow = 'ALL_DAYS' | 'DAY_RANGE_OF_MONTH' | 'SPECIFIC_WEEKDAYS';

export type TimezoneBehavior = 'LOCAL_WALL_CLOCK' | 'HOME_TIMEZONE';

export type StockBatchStatus = 'IN_HAND' | 'SCHEDULED_DELIVERY';

export type DoseStatus =
  | 'SCHEDULED'
  | 'NOTIFIED'
  | 'FOLLOWUP_PENDING'
  | 'CONFIRMED'
  | 'SNOOZED'
  | 'SKIPPED'
  | 'MISSED';

export type SymptomMode = 'PASSIVE_MANUAL' | 'GUIDED_EVENING_CHECKIN';

export interface MedicationRuleDTO {
  id: string;
  groupId: string;
  version: number;
  name: string;
  dosageForm: DosageForm;
  dosageStrength?: string | null;
  unitsPerDose: number;
  unitsPerPack: number;
  packPriceEur: number;
  intakeNote: IntakeNoteType;
  customIntakeNote?: string | null;
  color: string;
  icon: string;
  minSpacingMinutesFromOthers: number;
  startDate: string; // YYYY-MM-DD
  endDate?: string | null;
  validFrom: string; // YYYY-MM-DD
  validTo?: string | null;
  isPaused: boolean;
  pausedUntil?: string | null;
  macroFrequency: MacroFrequency;
  cycleDaysOn?: number | null;
  cycleDaysOff?: number | null;
  fixedDurationDays?: number | null;
  maxDosesPerDay?: number | null;
  minHoursBetweenDoses?: number | null;
  activeWindow: ActiveWindow;
  dayRangeStart?: number | null;
  dayRangeEnd?: number | null;
  weekdaysJson: string; // JSON number[] (0=Sun..6=Sat)
  doseTimesJson: string; // JSON string[] ("HH:mm")
  followupMinutes: number;
  maxRetries: number;
  weekendHolidayShift: boolean;
  weekendHolidayOffsetMinutes: number;
  privacyMode: boolean;
  lowStockAlertDays: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockBatchDTO {
  id: string;
  ruleGroupId: string;
  ruleId?: string | null;
  status: StockBatchStatus;
  initialUnits: number;
  remainingUnits: number;
  expectedDeliveryDate?: string | null;
  receivedAt?: string | null;
  expirationDate?: string | null;
  purchasePriceEur?: number | null;
  vendorName?: string | null;
  notes?: string | null;
  lowStockNotifiedAt?: string | null;
  expiryNotifiedAt?: string | null;
  createdAt: string;
}

export interface VendorLinkDTO {
  id: string;
  ruleGroupId: string;
  ruleId?: string | null;
  storeName: string;
  productUrl: string;
  lastPaidPriceEur?: number | null;
  createdAt: string;
}

export interface DoseAuditLogDTO {
  id: string;
  doseLogId: string;
  previousStatus: DoseStatus;
  newStatus: DoseStatus;
  reason?: string | null;
  editedAt: string;
}

export interface DoseLogDTO {
  id: string;
  ruleId: string;
  ruleGroupId: string;
  dateKey: string;
  timeSlot: string;
  isPrn: boolean;
  scheduledAt: string;
  effectiveAt: string;
  confirmedAt?: string | null;
  status: DoseStatus;
  retryCount: number;
  lastNotifiedAt?: string | null;
  consumedBatchId?: string | null;
  pearlsAwarded: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  auditLogs?: DoseAuditLogDTO[];
}

export interface DailyDiaryDTO {
  id: string;
  dateKey: string;
  moodScore?: number | null;
  energyScore?: number | null;
  symptomsJson: string;
  notes?: string | null;
  dailyBonusClaimed: boolean;
  updatedAt: string;
}

export interface UserSettingsDTO {
  id: string;
  language: AppLanguage;
  countryCode: string;
  homeTimezone: string;
  timezoneBehavior: TimezoneBehavior;
  onboardingCompleted: boolean;
  pinEnabled: boolean;
  hasPinConfigured?: boolean;
  hasRecoveryConfigured?: boolean;
  recoveryHint?: string | null;
  hasServerAccessPassword?: boolean;
  biometricsEnabled: boolean;
  autoLockMinutes: number;
  symptomMode: SymptomMode;
  eveningCheckinTime: string;
  calendarFeedToken: string;
  geminiScannerEnabled: boolean;
  hasGeminiApiKey?: boolean;
  geminiApiKeyMasked?: string;
  lowStockAlertDaysDefault: number;
  storageDriver?: 'postgresql' | 'local-json';
}

export interface AquariumStateDTO {
  id: string;
  pearls: number;
  lifetimePearls: number;
  tankLevel: number;
  streakDays: number;
  updatedAt: string;
}

export interface AquariumItemDTO {
  id: string;
  catalogKey: string;
  category: 'TANK' | 'FISH' | 'CORAL' | 'PLANT' | 'LIMITED';
  nameIt: string;
  nameEn: string;
  descriptionIt: string;
  descriptionEn: string;
  pricePearls: number;
  emoji: string;
  colorAccent: string;
  unlocked: boolean;
  placed: boolean;
  isLimited: boolean;
  limitedEndsAt?: string | null;
  posX: number;
  posY: number;
}

export interface PhaseStatusInfo {
  phaseType: 'ACTIVE_ON' | 'REST_OFF' | 'FUTURE_SCHEDULED' | 'PAUSED' | 'PRN' | 'COMPLETED';
  daysSinceStart: number;
  daysUntilStart: number;
  cycleDayIndex?: number; // 1-based day inside current ON or OFF phase
  cyclePhaseTotal?: number;
  badgeTextIt: string;
  badgeTextEn: string;
}

export interface StockSimulationResult {
  ruleGroupId: string;
  medicationName: string;
  inHandUnits: number;
  scheduledDeliveryUnits: number;
  combinedUnits: number;
  nextDeliveryDate?: string | null;
  hasDeliveryGap: boolean;
  deliveryGapDate?: string | null;
  deliveryGapShortfallUnits: number;
  inHandDepletionDate?: string | null;
  estimatedDepletionDate?: string | null; // combined
  daysUntilCombinedDepletion?: number | null;
  isLowStockAlert: boolean;
  expiringBatches: Array<{
    batchId: string;
    expirationDate: string;
    daysUntilExpiry: number;
    remainingUnits: number;
    isExpired: boolean;
  }>;
}

export interface MonthlyProjectionBucket {
  monthKey: string; // YYYY-MM
  labelIt: string;
  labelEn: string;
  totalDoses: number;
  totalUnits: number;
  packsNeeded: number;
  estimatedCostEur: number;
  byMedication: Array<{
    ruleGroupId: string;
    name: string;
    color: string;
    doses: number;
    units: number;
    packsNeeded: number;
    costEur: number;
    isOffMonth: boolean;
  }>;
}

export interface OrderBatchRecommendation {
  windowStartDate: string;
  windowEndDate: string;
  recommendedOrderDate: string;
  medications: Array<{
    ruleGroupId: string;
    name: string;
    depletionDate: string;
    suggestedPacks: number;
    estimatedCostEur: number;
  }>;
  totalEstimatedCostEur: number;
}

export interface LongTermForecastResult {
  horizonMonths: 3 | 6 | 12;
  startDate: string;
  endDate: string;
  totalDoses: number;
  totalPacks: number;
  totalEstimatedCostEur: number;
  estimatedPharmacyTrips: number;
  monthlyBuckets: MonthlyProjectionBucket[];
  orderBatches: OrderBatchRecommendation[];
}

export interface SpacingConflictWarning {
  conflictingRuleName: string;
  conflictingDoseTime: string;
  distanceMinutes: number;
  requiredMinutes: number;
}
