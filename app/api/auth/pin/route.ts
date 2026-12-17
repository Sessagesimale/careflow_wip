import { NextRequest, NextResponse } from 'next/server';
import { getRawSettingsRecord, updateSettingsRecord } from '@/lib/dataStore';
import {
  hashPin,
  isValidPinFormat,
  verifyPin,
  verifyRecoveryPhrase,
  verifyTimingSafeString,
} from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, pin, recoverySecret, newPin } = body as {
      action: 'VERIFY' | 'SET' | 'DISABLE' | 'RESET_FORGOTTEN';
      pin?: string;
      recoverySecret?: string;
      newPin?: string;
    };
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

    if (action === 'RESET_FORGOTTEN') {
      const serverAccessPass = process.env.ACCESS_PASSWORD?.trim() || '';
      const hasRecoveryHash = Boolean(raw.recoveryHash);
      const secretCandidate = String(recoverySecret || '').trim();

      let authorized = false;

      // 1. Check personal Recovery Phrase (case-insensitive)
      if (hasRecoveryHash && secretCandidate) {
        if (verifyRecoveryPhrase(secretCandidate, raw.recoveryHash)) {
          authorized = true;
        }
      }

      // 2. Check Vercel Private Site Password (ACCESS_PASSWORD) as Master Recovery Key
      if (!authorized && serverAccessPass && secretCandidate) {
        if (verifyTimingSafeString(secretCandidate, serverAccessPass)) {
          authorized = true;
        }
      }

      // 3. Local dev fallback ONLY when neither recovery phrase nor ACCESS_PASSWORD exists
      if (!authorized && !hasRecoveryHash && !serverAccessPass) {
        authorized = true;
      }

      if (!authorized) {
        return NextResponse.json(
          {
            ok: false,
            error:
              raw.language === 'en'
                ? 'Invalid recovery phrase or site access password.'
                : 'Parola di recupero o password di accesso al sito non corretta.',
          },
          { status: 401 }
        );
      }

      if (newPin && newPin.trim().length > 0) {
        if (!isValidPinFormat(newPin.trim())) {
          return NextResponse.json(
            {
              error:
                raw.language === 'en'
                  ? 'New PIN must be 4 to 6 digits.'
                  : 'Il nuovo PIN deve contenere da 4 a 6 cifre.',
            },
            { status: 400 }
          );
        }
        const settings = await updateSettingsRecord({
          pinHash: hashPin(newPin.trim()),
          pinEnabled: true,
        });
        return NextResponse.json({ ok: true, settings });
      }

      // Empty newPin => disable PIN/Biometric lock and unlock immediately
      const settings = await updateSettingsRecord({
        pinHash: null,
        pinEnabled: false,
        biometricsEnabled: false,
      });
      return NextResponse.json({ ok: true, settings });
    }

    return NextResponse.json({ error: 'Azione non valida' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auth PIN error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
