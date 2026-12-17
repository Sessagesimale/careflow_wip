import { NextRequest, NextResponse } from 'next/server';
import { updateSettingsRecord } from '@/lib/dataStore';
import { hashPin, hashRecoveryPhrase, isValidPinFormat } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const patch: Parameters<typeof updateSettingsRecord>[0] = {};

    if (body.language === 'it' || body.language === 'en') patch.language = body.language;
    if (typeof body.countryCode === 'string' && body.countryCode.length === 2) {
      patch.countryCode = body.countryCode.toUpperCase();
    }
    if (typeof body.homeTimezone === 'string' && body.homeTimezone) {
      patch.homeTimezone = body.homeTimezone;
    }
    if (body.timezoneBehavior === 'LOCAL_WALL_CLOCK' || body.timezoneBehavior === 'HOME_TIMEZONE') {
      patch.timezoneBehavior = body.timezoneBehavior;
    }
    if (typeof body.onboardingCompleted === 'boolean') {
      patch.onboardingCompleted = body.onboardingCompleted;
    }
    if (typeof body.autoLockMinutes === 'number') {
      patch.autoLockMinutes = body.autoLockMinutes;
    }
    if (body.symptomMode === 'PASSIVE_MANUAL' || body.symptomMode === 'GUIDED_EVENING_CHECKIN') {
      patch.symptomMode = body.symptomMode;
    }
    if (typeof body.eveningCheckinTime === 'string') {
      patch.eveningCheckinTime = body.eveningCheckinTime;
    }
    if (typeof body.geminiScannerEnabled === 'boolean') {
      patch.geminiScannerEnabled = body.geminiScannerEnabled;
    }
    if (typeof body.geminiApiKey === 'string') {
      patch.geminiApiKey = body.geminiApiKey.trim() || null;
    }
    if (typeof body.biometricsEnabled === 'boolean') {
      patch.biometricsEnabled = body.biometricsEnabled;
    }
    if (typeof body.recoveryHint === 'string') {
      patch.recoveryHint = body.recoveryHint.trim() || null;
    }
    if (typeof body.recoveryPhrase === 'string' && body.recoveryPhrase.trim().length > 0) {
      if (body.recoveryPhrase.trim().length < 3) {
        return NextResponse.json(
          { error: 'La parola o risposta di recupero deve avere almeno 3 caratteri.' },
          { status: 400 }
        );
      }
      patch.recoveryHash = hashRecoveryPhrase(body.recoveryPhrase);
    }
    if (typeof body.newPin === 'string' && body.newPin.length > 0) {
      if (!isValidPinFormat(body.newPin)) {
        return NextResponse.json(
          { error: 'Il PIN deve contenere da 4 a 6 cifre numeriche.' },
          { status: 400 }
        );
      }
      patch.pinHash = hashPin(body.newPin);
      patch.pinEnabled = true;
    } else if (body.disablePin === true) {
      patch.pinEnabled = false;
      patch.pinHash = null;
    }

    const settings = await updateSettingsRecord(patch);
    return NextResponse.json({ settings });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Settings update failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
