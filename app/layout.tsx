import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CareFlow — Terapie Intelligenti, Scorte FIFO & Acquario Vivente',
  description:
    'PWA iOS 16.4+ per la gestione di terapie cicliche, intermittenti, scorte FIFO, simulazione costi e acquario vivente.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'CareFlow',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#FAF8F5',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body className="min-h-screen bg-[#FAF8F5] text-[#1F2D27] antialiased selection:bg-[#4A7C59]/20">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
