import { NextRequest, NextResponse } from 'next/server';
import { syncDailyStateAndGetBootstrap } from '@/lib/dataStore';
import { generateIcsCalendar } from '@/lib/ruleEngine';

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token');
    const download = req.nextUrl.searchParams.get('download') === '1';
    const data = await syncDailyStateAndGetBootstrap();

    if (token && token !== data.settings.calendarFeedToken) {
      return new NextResponse('Token calendario non valido', { status: 403 });
    }

    const ics = generateIcsCalendar(data.rules, data.stockBatches, data.todayKey, {
      countryCode: data.settings.countryCode,
      language: data.settings.language,
      horizonDays: 120,
      homeTimezone: data.settings.homeTimezone,
    });

    const headers: Record<string, string> = {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    };
    if (download) {
      headers['Content-Disposition'] = 'attachment; filename="careflow-terapie.ics"';
    }

    return new NextResponse(ics, { status: 200, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Calendar feed error';
    return new NextResponse(message, { status: 500 });
  }
}
