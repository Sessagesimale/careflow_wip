import { NextRequest, NextResponse } from 'next/server';
import { mutateInventory } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    await mutateInventory(body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Inventory mutation error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
