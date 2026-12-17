import { NextRequest, NextResponse } from 'next/server';

export const config = {
  matcher: [
    /*
     * Protegge tutte le rotte tranne asset statici PWA e il cron Vercel
     * (che usa già Authorization: Bearer CRON_SECRET).
     */
    '/((?!_next/static|_next/image|_vercel|favicon.ico|manifest.json|icon.svg|sw.js|api/cron/notifications).*)',
  ],
};

export function middleware(req: NextRequest) {
  const requiredPassword = process.env.ACCESS_PASSWORD?.trim();
  if (!requiredPassword) {
    return NextResponse.next();
  }

  const requiredUser = process.env.ACCESS_USERNAME?.trim() || 'careflow';
  const authHeader = req.headers.get('authorization');

  if (authHeader && authHeader.startsWith('Basic ')) {
    try {
      const base64 = authHeader.slice(6);
      const decoded = atob(base64);
      const sepIndex = decoded.indexOf(':');
      if (sepIndex !== -1) {
        const user = decoded.slice(0, sepIndex);
        const pass = decoded.slice(sepIndex + 1);
        if (user === requiredUser && pass === requiredPassword) {
          return NextResponse.next();
        }
      }
    } catch {
      // Malformed header -> fall through to 401
    }
  }

  return new NextResponse('Accesso riservato CareFlow', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="CareFlow Private Access", charset="UTF-8"',
    },
  });
}
