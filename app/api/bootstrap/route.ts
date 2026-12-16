import { NextRequest, NextResponse } from 'next/server';
import { syncDailyStateAndGetBootstrap } from '@/lib/dataStore';
import { isWeekendOrPublicHoliday, simulateRuleStock } from '@/lib/ruleEngine';

export async function GET(req: NextRequest) {
  try {
    const clientTz = req.nextUrl.searchParams.get('tz') || undefined;
    const data = await syncDailyStateAndGetBootstrap(clientTz);
    const holidayInfo = isWeekendOrPublicHoliday(data.todayKey, data.settings.countryCode);

    const stockSimulations = data.rules.map((rule) => {
      const confirmedUnitsToday = data.doseLogs
        .filter(
          (l) =>
            l.ruleGroupId === rule.groupId &&
            l.dateKey === data.todayKey &&
            !l.isPrn &&
            l.status === 'CONFIRMED'
        )
        .reduce((acc) => acc + rule.unitsPerDose, 0);

      return simulateRuleStock(
        rule,
        data.stockBatches,
        data.todayKey,
        data.settings.countryCode,
        confirmedUnitsToday
      );
    });

    return NextResponse.json({
      ...data,
      holidayInfo,
      stockSimulations,
      vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bootstrap error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
