import { NextRequest, NextResponse } from 'next/server';
import { saveDailyDiaryEntry } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const entry = await saveDailyDiaryEntry(body);
    return NextResponse.json({ entry });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Diary save error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
