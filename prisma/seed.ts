import { PrismaClient } from '@prisma/client';
import { buildSeedDataset } from '../lib/seedData';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding CareFlow PostgreSQL database...');
  const seed = buildSeedDataset();

  await prisma.userSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      language: seed.settings.language,
      countryCode: seed.settings.countryCode,
      homeTimezone: seed.settings.homeTimezone,
      timezoneBehavior: seed.settings.timezoneBehavior,
      onboardingCompleted: seed.settings.onboardingCompleted,
      pinEnabled: false,
      biometricsEnabled: false,
      autoLockMinutes: seed.settings.autoLockMinutes,
      symptomMode: seed.settings.symptomMode,
      eveningCheckinTime: seed.settings.eveningCheckinTime,
      calendarFeedToken: seed.settings.calendarFeedToken,
      geminiScannerEnabled: false,
      lowStockAlertDaysDefault: 10,
    },
  });

  for (const rule of seed.rules) {
    await prisma.medicationRule.upsert({
      where: { id: rule.id },
      update: {},
      create: {
        id: rule.id,
        groupId: rule.groupId,
        version: rule.version,
        name: rule.name,
        dosageForm: rule.dosageForm,
        dosageStrength: rule.dosageStrength,
        unitsPerDose: rule.unitsPerDose,
        unitsPerPack: rule.unitsPerPack,
        packPriceEur: rule.packPriceEur,
        intakeNote: rule.intakeNote,
        customIntakeNote: rule.customIntakeNote,
        color: rule.color,
        icon: rule.icon,
        minSpacingMinutesFromOthers: rule.minSpacingMinutesFromOthers,
        startDate: rule.startDate,
        endDate: rule.endDate,
        validFrom: rule.validFrom,
        validTo: rule.validTo,
        isPaused: rule.isPaused,
        pausedUntil: rule.pausedUntil,
        macroFrequency: rule.macroFrequency,
        cycleDaysOn: rule.cycleDaysOn,
        cycleDaysOff: rule.cycleDaysOff,
        fixedDurationDays: rule.fixedDurationDays,
        maxDosesPerDay: rule.maxDosesPerDay,
        minHoursBetweenDoses: rule.minHoursBetweenDoses,
        activeWindow: rule.activeWindow,
        dayRangeStart: rule.dayRangeStart,
        dayRangeEnd: rule.dayRangeEnd,
        weekdaysJson: rule.weekdaysJson,
        doseTimesJson: rule.doseTimesJson,
        followupMinutes: rule.followupMinutes,
        maxRetries: rule.maxRetries,
        weekendHolidayShift: rule.weekendHolidayShift,
        weekendHolidayOffsetMinutes: rule.weekendHolidayOffsetMinutes,
        privacyMode: rule.privacyMode,
        lowStockAlertDays: rule.lowStockAlertDays,
        isActive: rule.isActive,
      },
    });
  }

  for (const batch of seed.stockBatches) {
    await prisma.stockBatch.upsert({
      where: { id: batch.id },
      update: {},
      create: {
        id: batch.id,
        ruleGroupId: batch.ruleGroupId,
        ruleId: batch.ruleId,
        status: batch.status,
        initialUnits: batch.initialUnits,
        remainingUnits: batch.remainingUnits,
        expectedDeliveryDate: batch.expectedDeliveryDate,
        receivedAt: batch.receivedAt ? new Date(batch.receivedAt) : null,
        expirationDate: batch.expirationDate,
        purchasePriceEur: batch.purchasePriceEur,
        vendorName: batch.vendorName,
        notes: batch.notes,
      },
    });
  }

  for (const vl of seed.vendorLinks) {
    await prisma.vendorLink.upsert({
      where: { id: vl.id },
      update: {},
      create: {
        id: vl.id,
        ruleGroupId: vl.ruleGroupId,
        ruleId: vl.ruleId,
        storeName: vl.storeName,
        productUrl: vl.productUrl,
        lastPaidPriceEur: vl.lastPaidPriceEur,
      },
    });
  }

  await prisma.aquariumState.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      pearls: seed.aquariumState.pearls,
      lifetimePearls: seed.aquariumState.lifetimePearls,
      tankLevel: seed.aquariumState.tankLevel,
      streakDays: seed.aquariumState.streakDays,
    },
  });

  for (const item of seed.aquariumItems) {
    await prisma.aquariumItem.upsert({
      where: { catalogKey: item.catalogKey },
      update: {},
      create: {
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

  for (const diary of seed.dailyDiaries) {
    await prisma.dailyDiary.upsert({
      where: { dateKey: diary.dateKey },
      update: {},
      create: {
        id: diary.id,
        dateKey: diary.dateKey,
        moodScore: diary.moodScore,
        energyScore: diary.energyScore,
        symptomsJson: diary.symptomsJson,
        notes: diary.notes,
        dailyBonusClaimed: diary.dailyBonusClaimed,
      },
    });
  }

  console.log('✅ CareFlow seed completed (4 Italian generic therapies + FIFO batches + Aquarium items).');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
