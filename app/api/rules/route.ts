import { NextRequest, NextResponse } from 'next/server';
import { createOrVersionRule, toggleRulePauseOrArchive } from '@/lib/dataStore';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rule = await createOrVersionRule(body);
    return NextResponse.json({ rule });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Rule save error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { ruleId, op, pausedUntil } = body as {
      ruleId: string;
      op: 'PAUSE' | 'RESUME' | 'DELETE';
      pausedUntil?: string | null;
    };
    if (!ruleId) {
      return NextResponse.json({ error: 'ruleId obbligatorio' }, { status: 400 });
    }
    if (op === 'PAUSE') {
      await toggleRulePauseOrArchive(ruleId, { type: 'PAUSE', pausedUntil });
    } else if (op === 'RESUME') {
      await toggleRulePauseOrArchive(ruleId, { type: 'RESUME' });
    } else if (op === 'DELETE') {
      await toggleRulePauseOrArchive(ruleId, { type: 'DELETE' });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Rule update error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
