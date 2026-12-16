import { NextRequest, NextResponse } from 'next/server';
import { executeDoseAction } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = await executeDoseAction(body);
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Dose action failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
