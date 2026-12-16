import { NextRequest, NextResponse } from 'next/server';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import {
  getRawSettingsRecord,
  listWebAuthnCredentials,
  updateSettingsRecord,
  updateWebAuthnCounter,
} from '@/lib/dataStore';

function getRpConfig(req: NextRequest) {
  const hostHeader = req.headers.get('host') || 'localhost:3000';
  const rpID = hostHeader.split(':')[0] || 'localhost';
  const proto = req.headers.get('x-forwarded-proto') || (rpID === 'localhost' ? 'http' : 'https');
  const origin = `${proto}://${hostHeader}`;
  return { rpID, origin };
}

export async function GET(req: NextRequest) {
  try {
    const { rpID } = getRpConfig(req);
    const creds = await listWebAuthnCredentials();
    if (creds.length === 0) {
      return NextResponse.json(
        { error: 'Nessuna credenziale Face ID / Touch ID registrata su questo dispositivo.' },
        { status: 404 }
      );
    }

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: creds.map((c) => ({
        id: c.credentialId,
        transports: ['internal'],
      })),
    });

    await updateSettingsRecord({ currentWebAuthnChallenge: options.challenge });
    return NextResponse.json(options);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebAuthn auth options error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { rpID, origin } = getRpConfig(req);
    const rawSettings = await getRawSettingsRecord();
    const creds = await listWebAuthnCredentials();

    if (!rawSettings.currentWebAuthnChallenge) {
      return NextResponse.json({ error: 'Challenge mancante' }, { status: 400 });
    }

    const matched = creds.find((c) => c.credentialId === body.id);
    if (!matched) {
      return NextResponse.json({ error: 'Credenziale biometrica sconosciuta' }, { status: 404 });
    }

    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge: rawSettings.currentWebAuthnChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: matched.credentialId,
        publicKey: new Uint8Array(Buffer.from(matched.publicKey, 'base64url')),
        counter: matched.counter,
        transports: ['internal'],
      },
      requireUserVerification: true,
    });

    if (!verification.verified) {
      return NextResponse.json({ verified: false }, { status: 401 });
    }

    await updateWebAuthnCounter(matched.credentialId, verification.authenticationInfo.newCounter);
    return NextResponse.json({ verified: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebAuthn auth verification error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
