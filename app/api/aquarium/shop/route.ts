import { NextRequest, NextResponse } from 'next/server';
import { mutateAquariumShop } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const result = await mutateAquariumShop(body);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Aquarium shop error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
