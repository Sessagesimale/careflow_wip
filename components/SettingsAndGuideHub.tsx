'use client';

import React, { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import {
  Bell,
  BookOpen,
  Check,
  Database,
  Download,
  Fingerprint,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';
import { getDictionary, SUPPORTED_COUNTRIES } from '@/lib/i18n';
import { UserSettingsDTO } from '@/lib/types';

interface SettingsAndGuideHubProps {
  settings: UserSettingsDTO;
  vapidPublicKey: string;
  onRefresh: () => Promise<void>;
  onLockNow: () => void;
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function SettingsAndGuideHub({
  settings,
  vapidPublicKey,
  onRefresh,
  onLockNow,
}: SettingsAndGuideHubProps) {
  const lang = settings.language;
  const t = getDictionary(lang);

  const [newPin, setNewPin] = useState('');
  const [recoveryHintInput, setRecoveryHintInput] = useState(settings.recoveryHint || '');
  const [recoveryPhraseInput, setRecoveryPhraseInput] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testingGemini, setTestingGemini] = useState(false);

  const updateSetting = async (patch: Record<string, unknown>) => {
    setStatusMsg(null);
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatusMsg(`⚠️ ${json.error || 'Errore'}`);
      return;
    }
    setStatusMsg(lang === 'it' ? '✓ Impostazioni salvate.' : '✓ Settings saved.');
    await onRefresh();
  };

  const handleRegisterFaceId = async () => {
    setStatusMsg(null);
    try {
      const optRes = await fetch('/api/auth/webauthn/register');
      const options = await optRes.json();
      if (!optRes.ok) throw new Error(options.error || 'WebAuthn non disponibile');
      const attResp = await startRegistration({ optionsJSON: options });
      const verifyRes = await fetch('/api/auth/webauthn/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attResp),
      });
      if (!verifyRes.ok) throw new Error('Registrazione biometrica non riuscita');
      setStatusMsg(
        lang === 'it'
          ? '✓ Face ID / Touch ID registrato con successo!'
          : '✓ Face ID / Touch ID registered!'
      );
      await onRefresh();
    } catch (e) {
      setStatusMsg(`⚠️ ${e instanceof Error ? e.message : 'Face ID non supportato in questo contesto'}`);
    }
  };

  const handleEnablePush = async () => {
    setStatusMsg(null);
    try {
      if (!('serviceWorker' in navigator) || !('Notification' in window)) {
        throw new Error(
          lang === 'it'
            ? 'Su iPhone aggiungi prima CareFlow alla schermata Home per sbloccare Web Push.'
            : 'On iPhone, add CareFlow to your Home Screen first to unlock Web Push.'
        );
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        throw new Error(lang === 'it' ? 'Permesso notifiche negato.' : 'Notification permission denied.');
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (vapidPublicKey && reg.pushManager) {
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sub.toJSON()),
        });
      }
      setStatusMsg(
        lang === 'it'
          ? '✓ Notifiche Push e Service Worker attivi su questo dispositivo!'
          : '✓ Push Notifications & Service Worker enabled!'
      );
    } catch (e) {
      setStatusMsg(`⚠️ ${e instanceof Error ? e.message : 'Errore attivazione Push'}`);
    }
  };

  const handleTestPush = async () => {
    setStatusMsg(null);
    try {
      const res = await fetch('/api/push/subscribe', { method: 'PUT' });
      const json = await res.json();
      if ('serviceWorker' in navigator && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.showNotification('CareFlow • Promemoria di Prova', {
          body:
            lang === 'it'
              ? 'Notifica iOS attiva! Azioni rapide: [✅ Presa ora] [⏰ +30 minuti]'
              : 'iOS Push active! Quick actions ready.',
          icon: '/icon.svg',
        });
      }
      setStatusMsg(`✓ ${json.message || 'Notifica di prova inviata!'}`);
    } catch (e) {
      setStatusMsg(`⚠️ ${e instanceof Error ? e.message : 'Errore test push'}`);
    }
  };

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ai/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'TEST_CONNECTION',
          apiKeyOverride: geminiKeyInput || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (geminiKeyInput.trim()) {
        await updateSetting({
          geminiApiKey: geminiKeyInput.trim(),
          geminiScannerEnabled: true,
        });
        setGeminiKeyInput('');
      }
      setStatusMsg('✓ Connessione a Gemini 2.5 Flash verificata e attiva!');
    } catch (e) {
      setStatusMsg(`⚠️ ${e instanceof Error ? e.message : 'Errore test Gemini'}`);
    } finally {
      setTestingGemini(false);
    }
  };

  const handleRestoreJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Errore ripristino');
      setStatusMsg(
        lang === 'it'
          ? '✓ Backup ripristinato integralmente con successo!'
          : '✓ Full backup restored successfully!'
      );
      await onRefresh();
    } catch (err) {
      setStatusMsg(`⚠️ ${err instanceof Error ? err.message : 'File JSON non valido'}`);
    }
  };

  return (
    <div className="space-y-4">
      {statusMsg && (
        <div className="rounded-2xl border border-[#4A7C59]/35 bg-[#F1F8F4] px-4 py-3 text-xs font-semibold text-[#2B5237]">
          {statusMsg}
        </div>
      )}

      {/* 1. Language, Country & Timezone */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
            <Globe className="h-4 w-4 text-[#4A7C59]" />
            {t.settings.langCountryTitle}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#5C6B63]">
            <Database className="h-3 w-3" />
            {settings.storageDriver === 'postgresql' ? 'Supabase PostgreSQL' : 'Local Store'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#46534C]">
              {t.settings.languageLabel}
            </label>
            <select
              value={settings.language}
              onChange={(e) => updateSetting({ language: e.target.value })}
              className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2.5 text-sm font-medium"
            >
              <option value="it">🇮🇹 Italiano (Predefinito)</option>
              <option value="en">🇬🇧 English</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#46534C]">
              {t.settings.countryLabel}
            </label>
            <select
              value={settings.countryCode}
              onChange={(e) => updateSetting({ countryCode: e.target.value })}
              className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2.5 text-sm font-medium"
            >
              {SUPPORTED_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {lang === 'it' ? c.nameIt : c.nameEn} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#46534C]">
            {t.settings.timezoneLabel}
          </label>
          <select
            value={settings.timezoneBehavior}
            onChange={(e) => updateSetting({ timezoneBehavior: e.target.value })}
            className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2.5 text-xs font-medium"
          >
            <option value="LOCAL_WALL_CLOCK">{t.settings.tzLocal}</option>
            <option value="HOME_TIMEZONE">
              {t.settings.tzHome} ({settings.homeTimezone})
            </option>
          </select>
        </div>
      </div>

      {/* 2. Security: PIN & Face ID / WebAuthn */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
            <Shield className="h-4 w-4 text-[#4A7C59]" />
            {t.settings.securityTitle}
          </div>
          {(settings.pinEnabled || settings.biometricsEnabled) && (
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-1 rounded-xl bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1F2D27] border border-[#D8D0C5]"
            >
              <Lock className="h-3.5 w-3.5" />
              {t.lock.lockNow}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={settings.pinEnabled ? 'Nuovo PIN (4-6 cifre)' : 'Imposta PIN (4-6 cifre)'}
              className="flex-1 rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={newPin.length < 4}
              onClick={() => {
                updateSetting({ newPin });
                setNewPin('');
              }}
              className="rounded-2xl bg-[#4A7C59] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              {t.common.save}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={settings.autoLockMinutes}
              onChange={(e) => updateSetting({ autoLockMinutes: Number(e.target.value) })}
              className="flex-1 rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-xs"
            >
              <option value={1}>Auto-lock: 1 min</option>
              <option value={5}>Auto-lock: 5 min</option>
              <option value={15}>Auto-lock: 15 min</option>
              <option value={30}>Auto-lock: 30 min</option>
            </select>
            {settings.pinEnabled && (
              <button
                type="button"
                onClick={() => updateSetting({ disablePin: true })}
                className="rounded-2xl border border-[#D97757]/40 px-3 py-2 text-xs font-semibold text-[#B84E2F]"
              >
                Rimuovi PIN
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleRegisterFaceId}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#3B82A6]/40 bg-[#F2F9FC] py-2.5 text-xs font-semibold text-[#256385]"
        >
          <Fingerprint className="h-4 w-4" />
          {t.settings.registerFaceIdBtn}{' '}
          {settings.biometricsEnabled ? `(${t.common.enabled} ✓)` : ''}
        </button>

        {/* Recovery Phrase Setup for Forgotten PIN */}
        <div className="rounded-2xl border border-[#E5DFD5] bg-[#FAF8F5] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#1F2D27]">
              <KeyRound className="mr-1.5 inline h-3.5 w-3.5 text-[#D97757]" />
              {lang === 'it'
                ? 'Recupero PIN dimenticato (Parola Segreta)'
                : 'Forgotten PIN Recovery Phrase'}
            </span>
            {settings.hasRecoveryConfigured && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#4A7C59]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#356343]">
                <Check className="h-3 w-3" />
                {lang === 'it' ? 'Configurata' : 'Configured'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#5C6B63]">
            {lang === 'it'
              ? 'Se dimentichi il PIN potrai sbloccare e crearne uno nuovo dalla schermata di blocco usando questa parola segreta oppure la password privata del sito Vercel (ACCESS_PASSWORD).'
              : 'If you forget your PIN, you can reset it from the lock screen using this recovery phrase or your site ACCESS_PASSWORD.'}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={recoveryHintInput}
              onChange={(e) => setRecoveryHintInput(e.target.value)}
              placeholder={
                lang === 'it' ? 'Indizio (es. Nome del mio gatto)' : 'Hint (e.g. First pet name)'
              }
              className="rounded-xl border border-[#D8D0C5] bg-white px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="password"
                value={recoveryPhraseInput}
                onChange={(e) => setRecoveryPhraseInput(e.target.value)}
                placeholder={
                  settings.hasRecoveryConfigured
                    ? lang === 'it'
                      ? 'Nuova parola segreta...'
                      : 'New recovery phrase...'
                    : lang === 'it'
                    ? 'Parola segreta (min 3 car.)'
                    : 'Secret answer (min 3 chars)'
                }
                className="flex-1 rounded-xl border border-[#D8D0C5] bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={recoveryPhraseInput.trim().length < 3}
                onClick={() => {
                  updateSetting({
                    recoveryHint: recoveryHintInput.trim(),
                    recoveryPhrase: recoveryPhraseInput.trim(),
                  });
                  setRecoveryPhraseInput('');
                }}
                className="rounded-xl bg-[#D97757] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                {t.common.save}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Symptom Mode & Native iOS Push */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#1F2D27]">{t.settings.symptomModeTitle}</h3>
          <select
            value={settings.symptomMode}
            onChange={(e) => updateSetting({ symptomMode: e.target.value })}
            className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2.5 text-xs font-medium"
          >
            <option value="PASSIVE_MANUAL">{t.settings.symptomPassive}</option>
            <option value="GUIDED_EVENING_CHECKIN">{t.settings.symptomEvening}</option>
          </select>
          {settings.symptomMode === 'GUIDED_EVENING_CHECKIN' && (
            <input
              type="time"
              value={settings.eveningCheckinTime}
              onChange={(e) => updateSetting({ eveningCheckinTime: e.target.value })}
              className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3 py-2 text-xs"
            />
          )}
        </div>

        <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
            <Bell className="h-4 w-4 text-[#D97757]" />
            {t.settings.pushTitle}
          </div>
          <button
            type="button"
            onClick={handleEnablePush}
            className="w-full rounded-2xl bg-[#4A7C59] py-2.5 text-xs font-semibold text-white"
          >
            {t.settings.enablePushBtn}
          </button>
          <button
            type="button"
            onClick={handleTestPush}
            className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] py-2 text-xs font-semibold text-[#46534C]"
          >
            {t.settings.testPushBtn}
          </button>
        </div>
      </div>

      {/* 4. Optional Gemini AI Prescription Scanner + Step-by-Step Guide */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1F2D27]">
            <Sparkles className="h-4 w-4 text-[#3B82A6]" />
            {t.settings.aiScannerTitle}
          </div>
          <input
            type="checkbox"
            checked={settings.geminiScannerEnabled}
            onChange={(e) => updateSetting({ geminiScannerEnabled: e.target.checked })}
            className="h-4 w-4 accent-[#4A7C59]"
          />
        </div>
        <p className="text-xs text-[#5C6B63]">{t.settings.aiScannerSub}</p>

        <div className="rounded-2xl bg-[#FAF8F5] p-3.5 text-xs text-[#46534C] space-y-1">
          <div className="font-bold text-[#1F2D27]">
            Come ottenere una chiave gratuita Google Gemini in 60 secondi:
          </div>
          <p>1. Apri Safari su <strong>aistudio.google.com/apikey</strong> e accedi col tuo account Google.</p>
          <p>2. Tocca <strong>&quot;Create API Key&quot;</strong> (il piano gratuito include Gemini 2.5 Flash).</p>
          <p>3. Incolla la chiave qui sotto e tocca Verifica per sbloccare &quot;Crea regola da foglio scritto&quot;.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1">
            <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-[#8A948E]" />
            <input
              type="password"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              placeholder={
                settings.geminiApiKeyMasked
                  ? `Chiave salvata: ${settings.geminiApiKeyMasked}`
                  : 'Incolla Gemini API Key (AIza...)'
              }
              className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={testingGemini}
            onClick={handleTestGemini}
            className="rounded-2xl bg-[#3B82A6] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {testingGemini ? '...' : t.settings.testGeminiBtn}
          </button>
        </div>
      </div>

      {/* 5. Full Data Portability: JSON Backup & Restore */}
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#1F2D27]">{t.settings.backupTitle}</h3>
        <div className="flex flex-wrap gap-2.5">
          <a
            href="/api/backup"
            className="inline-flex items-center gap-2 rounded-2xl bg-[#4A7C59] px-4 py-2.5 text-xs font-semibold text-white"
          >
            <Download className="h-4 w-4" />
            {t.settings.exportJsonBtn}
          </a>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-4 py-2.5 text-xs font-semibold text-[#1F2D27]">
            <Upload className="h-4 w-4 text-[#D97757]" />
            {t.settings.importJsonBtn}
            <input type="file" accept="application/json" onChange={handleRestoreJson} className="hidden" />
          </label>
        </div>
      </div>

      {/* 6. Built-In Complete App Guide ("Come funziona CareFlow") */}
      <div className="rounded-3xl border border-[#DCE8E0] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-[#1F2D27]">
          <BookOpen className="h-5 w-5 text-[#4A7C59]" />
          {t.settings.guideTitle}
        </div>

        <div className="space-y-2 text-xs text-[#46534C]">
          <details className="rounded-2xl bg-[#FAF8F5] p-3.5" open>
            <summary className="cursor-pointer font-bold text-[#1F2D27]">
              📱 1. Installazione su iPhone (iOS 16.4+) e Notifiche Push
            </summary>
            <p className="mt-1.5 leading-relaxed">
              Apri CareFlow in Safari su iPhone, tocca <strong>Condividi → Aggiungi alla schermata Home</strong>.
              Aprendo l’app dall’icona sulla Home, CareFlow funziona a schermo intero e riceve notifiche Web Push native con azioni rapide (<em>Presa ora</em>, <em>+30 min</em>, <em>Scegli orario</em>).
            </p>
          </details>

          <details className="rounded-2xl bg-[#FAF8F5] p-3.5">
            <summary className="cursor-pointer font-bold text-[#1F2D27]">
              🗓️ 2. Terapie già iniziate nel passato, future, cicliche e PRN
            </summary>
            <p className="mt-1.5 leading-relaxed">
              Se inserisci una <strong>data di inizio passata</strong> per un ciclo (es. 15 giorni ON / 15 OFF iniziato 13 giorni fa), CareFlow calcola matematicamente che oggi sei al giorno 14/15 ON senza generare falsi allarmi mancati nei giorni passati. Se la data è <strong>futura</strong>, la terapia appare tra le &quot;Programmate&quot; ed entra già nel simulatore costi e scorte. I farmaci <strong>Al bisogno (PRN)</strong> non hanno sveglie ma controllano dose massima giornaliera e ore minime di sicurezza.
            </p>
          </details>

          <details className="rounded-2xl bg-[#FAF8F5] p-3.5">
            <summary className="cursor-pointer font-bold text-[#1F2D27]">
              📦 3. Scorte FIFO, Ordini Online in Consegna & Scadenze
            </summary>
            <p className="mt-1.5 leading-relaxed">
              Ogni dose confermata scala automaticamente dalla confezione più vecchia in casa (<strong>FIFO</strong>). Puoi registrare anche ordini online in arrivo: CareFlow somma le scorte dalla data di consegna prevista e ti avvisa subito se c’è un <strong>rischio scoperto prima della consegna</strong> o se una scatola scade entro 30 giorni.
            </p>
          </details>

          <details className="rounded-2xl bg-[#FAF8F5] p-3.5">
            <summary className="cursor-pointer font-bold text-[#1F2D27]">
              💶 4. Simulatore 3/6/12 Mesi, Ordini Cumulativi & Calendario .ics / webcal
            </summary>
            <p className="mt-1.5 leading-relaxed">
              Nella scheda <strong>Previsioni</strong> vedi la spesa mensile esatta (inclusi i mesi OFF a costo €0), il consigliere che raggruppa gli ordini vicini in un’unica spedizione/visita in farmacia, e il link <code>webcal://</code> per sincronizzare dosi e riordini con Apple Calendar, Google Calendar e Outlook.
            </p>
          </details>

          <details className="rounded-2xl bg-[#FAF8F5] p-3.5">
            <summary className="cursor-pointer font-bold text-[#1F2D27]">
              🐠 5. Acquario Vivente Non-Punitivo & Report Medico
            </summary>
            <p className="mt-1.5 leading-relaxed">
              Ogni dose confermata regala <strong>+10 Perle</strong> (+20 completando la giornata) per far crescere la tua laguna corallina. Saltare una dose <strong>non toglie mai Perle né danneggia i pesci</strong>. Nel <strong>Diario</strong> ogni rettifica retroattiva viene certificata nell’Audit Log ed è esportabile in PDF per il medico.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}
