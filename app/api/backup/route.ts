import { NextRequest, NextResponse } from 'next/server';
import { exportFullBackupJson, restoreFullBackupJson } from '@/lib/dataStore';

export async function GET() {
  try {
    const backup = await exportFullBackupJson();
    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="careflow-backup-${backup.exportedAt.slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Backup export failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    await restoreFullBackupJson(body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Backup restore failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
