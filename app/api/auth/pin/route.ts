import { NextRequest, NextResponse } from 'next/server';
import { getRawSettingsRecord, updateSettingsRecord } from '@/lib/dataStore';
import { hashPin, isValidPinFormat, verifyPin } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, pin } = body as { action: 'VERIFY' | 'SET' | 'DISABLE'; pin?: string };
    const raw = await getRawSettingsRecord();

    if (action === 'VERIFY') {
      if (!raw.pinEnabled || !raw.pinHash) {
        return NextResponse.json({ verified: true });
      }
      const ok = verifyPin(String(pin || ''), raw.pinHash);
      if (!ok) {
        return NextResponse.json({ verified: false, error: 'PIN non valido' }, { status: 401 });
      }
      return NextResponse.json({ verified: true });
    }

    if (action === 'SET') {
      if (!pin || !isValidPinFormat(pin)) {
        return NextResponse.json(
          { error: 'Il PIN deve essere composto da 4 a 6 cifre.' },
          { status: 400 }
        );
      }
      const settings = await updateSettingsRecord({
        pinHash: hashPin(pin),
        pinEnabled: true,
      });
      return NextResponse.json({ ok: true, settings });
    }

    if (action === 'DISABLE') {
      const settings = await updateSettingsRecord({
        pinHash: null,
        pinEnabled: false,
      });
      return NextResponse.json({ ok: true, settings });
    }

    return NextResponse.json({ error: 'Azione non valida' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auth PIN error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
