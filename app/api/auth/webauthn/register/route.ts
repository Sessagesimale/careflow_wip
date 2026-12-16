import { NextRequest, NextResponse } from 'next/server';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  getRawSettingsRecord,
  listWebAuthnCredentials,
  saveWebAuthnCredential,
  updateSettingsRecord,
} from '@/lib/dataStore';

function getRpConfig(req: NextRequest) {
  const hostHeader = req.headers.get('host') || 'localhost:3000';
  const rpID = hostHeader.split(':')[0] || 'localhost';
  const proto = req.headers.get('x-forwarded-proto') || (rpID === 'localhost' ? 'http' : 'https');
  const origin = `${proto}://${hostHeader}`;
  return { rpName: 'CareFlow Salute & Terapie', rpID, origin };
}

export async function GET(req: NextRequest) {
  try {
    const { rpName, rpID } = getRpConfig(req);
    const existingCreds = await listWebAuthnCredentials();

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: 'careflow-owner',
      userDisplayName: 'Utente CareFlow',
      attestationType: 'none',
      excludeCredentials: existingCreds.map((c) => ({
        id: c.credentialId,
        transports: ['internal'],
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
    });

    await updateSettingsRecord({ currentWebAuthnChallenge: options.challenge });
    return NextResponse.json(options);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebAuthn registration options failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { rpID, origin } = getRpConfig(req);
    const rawSettings = await getRawSettingsRecord();

    if (!rawSettings.currentWebAuthnChallenge) {
      return NextResponse.json({ error: 'Challenge WebAuthn scaduta o assente.' }, { status: 400 });
    }

    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge: rawSettings.currentWebAuthnChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ verified: false, error: 'Verifica Face ID fallita.' }, { status: 400 });
    }

    const { credential } = verification.registrationInfo;
    const pubKeyBase64 = Buffer.from(credential.publicKey).toString('base64url');

    await saveWebAuthnCredential({
      credentialId: credential.id,
      publicKey: pubKeyBase64,
      counter: credential.counter,
      transportsJson: JSON.stringify(credential.transports || ['internal']),
      deviceName: 'iPhone Face ID / Touch ID',
    });

    return NextResponse.json({ verified: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebAuthn registration verification failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
