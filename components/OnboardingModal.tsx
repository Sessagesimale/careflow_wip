'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { startRegistration } from '@simplewebauthn/browser';
import {
  Check,
  Fingerprint,
  Globe,
  Lock,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { getDictionary, SUPPORTED_COUNTRIES } from '@/lib/i18n';
import { AppLanguage } from '@/lib/types';

interface OnboardingModalProps {
  initialLanguage: AppLanguage;
  initialCountry: string;
  onComplete: () => Promise<void>;
}

export default function OnboardingModal({
  initialLanguage,
  initialCountry,
  onComplete,
}: OnboardingModalProps) {
  const [step, setStep] = useState(1);
  const [lang, setLang] = useState<AppLanguage>(initialLanguage || 'it');
  const [countryCode, setCountryCode] = useState<string>(initialCountry || 'IT');
  const [pin, setPin] = useState('');
  const [recoveryHint, setRecoveryHint] = useState('');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [wantBiometrics, setWantBiometrics] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = getDictionary(lang);

  const handleFinish = async () => {
    setError(null);
    if (pin && !/^\d{4,6}$/.test(pin)) {
      setError(
        lang === 'it'
          ? 'Il PIN deve contenere da 4 a 6 cifre numeriche (o lascialo vuoto).'
          : 'PIN must be 4 to 6 numeric digits (or leave empty).'
      );
      return;
    }

    setSaving(true);
    try {
      const clientTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome';
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: lang,
          countryCode,
          homeTimezone: clientTz,
          onboardingCompleted: true,
          ...(pin ? { newPin: pin } : {}),
          ...(recoveryHint.trim() ? { recoveryHint: recoveryHint.trim() } : {}),
          ...(recoveryPhrase.trim() ? { recoveryPhrase: recoveryPhrase.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Errore salvataggio');

      if (wantBiometrics && typeof window !== 'undefined' && window.PublicKeyCredential) {
        try {
          const optRes = await fetch('/api/auth/webauthn/register');
          if (optRes.ok) {
            const options = await optRes.json();
            const attResp = await startRegistration({ optionsJSON: options });
            await fetch('/api/auth/webauthn/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(attResp),
            });
          }
        } catch {
          // Biometrics can also be configured later in Settings if dismissed
        }
      }

      await onComplete();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2D27]/55 p-4 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E5DFD5] bg-[#FAF8F5] shadow-2xl"
      >
        <div className="bg-gradient-to-r from-[#4A7C59] to-[#3B82A6] p-6 text-white">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-medium">
              <Sparkles className="h-3.5 w-3.5" />
              CareFlow iOS 16.4+
            </span>
            <span className="text-xs font-medium opacity-85">Passo {step} / 4</span>
          </div>
          <h2 className="mt-3 text-2xl font-bold tracking-tight">{t.onboarding.welcomeTitle}</h2>
          <p className="mt-1 text-xs text-white/90">{t.onboarding.welcomeDesc}</p>
        </div>

        <div className="p-6">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="s1"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-2 text-[#4A7C59]">
                  <Globe className="h-5 w-5" />
                  <h3 className="font-semibold">{t.onboarding.step1Title}</h3>
                </div>
                <p className="text-sm text-[#5C6B63]">{t.onboarding.step1Desc}</p>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setLang('it')}
                    className={`flex flex-col items-center rounded-2xl border-2 p-4 transition ${
                      lang === 'it'
                        ? 'border-[#4A7C59] bg-[#4A7C59]/10 font-semibold text-[#1F2D27]'
                        : 'border-[#E5DFD5] bg-white text-[#5C6B63]'
                    }`}
                  >
                    <span className="text-2xl">🇮🇹</span>
                    <span className="mt-1.5 text-sm">Italiano</span>
                    <span className="text-[11px] text-[#4A7C59]">Predefinito</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`flex flex-col items-center rounded-2xl border-2 p-4 transition ${
                      lang === 'en'
                        ? 'border-[#4A7C59] bg-[#4A7C59]/10 font-semibold text-[#1F2D27]'
                        : 'border-[#E5DFD5] bg-white text-[#5C6B63]'
                    }`}
                  >
                    <span className="text-2xl">🇬🇧</span>
                    <span className="mt-1.5 text-sm">English</span>
                    <span className="text-[11px] text-[#5C6B63]">Full UI</span>
                  </button>
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="s2"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                className="space-y-4"
              >
                <h3 className="font-semibold text-[#4A7C59]">{t.onboarding.step2Title}</h3>
                <p className="text-sm text-[#5C6B63]">{t.onboarding.step2Desc}</p>

                <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
                  {SUPPORTED_COUNTRIES.map((c) => {
                    const selected = countryCode === c.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => setCountryCode(c.code)}
                        className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left text-sm transition ${
                          selected
                            ? 'border-[#4A7C59] bg-[#4A7C59]/12 font-semibold text-[#1F2D27]'
                            : 'border-[#E5DFD5] bg-white text-[#46534C]'
                        }`}
                      >
                        <span className="text-lg">{c.flag}</span>
                        <span className="truncate">{lang === 'it' ? c.nameIt : c.nameEn}</span>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="s3"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-2 text-[#4A7C59]">
                  <ShieldCheck className="h-5 w-5" />
                  <h3 className="font-semibold">{t.onboarding.step3Title}</h3>
                </div>
                <p className="text-sm text-[#5C6B63]">{t.onboarding.step3Desc}</p>

                <div className="rounded-2xl border border-[#E5DFD5] bg-white p-4 space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#5C6B63]">
                    <Lock className="mr-1 inline h-3.5 w-3.5" />
                    {t.onboarding.pinLabel}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={t.onboarding.pinPlaceholder}
                    className="w-full rounded-xl border border-[#D8D0C5] bg-[#FAF8F5] px-4 py-2.5 text-center text-lg tracking-[0.35em] focus:border-[#4A7C59] focus:outline-none"
                  />

                  {pin.length >= 4 && (
                    <div className="space-y-2 rounded-xl border border-[#E5DFD5] bg-[#FAF8F5] p-3">
                      <p className="text-[11px] font-semibold text-[#4A7C59]">
                        {lang === 'it'
                          ? 'Parola segreta di recupero (se dimentichi il PIN)'
                          : 'Recovery phrase (in case you forget your PIN)'}
                      </p>
                      <input
                        type="text"
                        value={recoveryHint}
                        onChange={(e) => setRecoveryHint(e.target.value)}
                        placeholder={
                          lang === 'it'
                            ? 'Indizio (es. Nome del mio primo gatto)'
                            : 'Hint (e.g. First pet name)'
                        }
                        className="w-full rounded-lg border border-[#D8D0C5] bg-white px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={recoveryPhrase}
                        onChange={(e) => setRecoveryPhrase(e.target.value)}
                        placeholder={
                          lang === 'it'
                            ? 'Risposta segreta (es. Micio)'
                            : 'Secret answer'
                        }
                        className="w-full rounded-lg border border-[#D8D0C5] bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                  )}

                  <label className="flex cursor-pointer items-center gap-3 pt-1 text-sm text-[#1F2D27]">
                    <input
                      type="checkbox"
                      checked={wantBiometrics}
                      onChange={(e) => setWantBiometrics(e.target.checked)}
                      className="h-4 w-4 rounded accent-[#4A7C59]"
                    />
                    <Fingerprint className="h-4 w-4 text-[#3B82A6]" />
                    <span>{t.onboarding.enableBiometrics}</span>
                  </label>
                </div>
                <p className="text-xs text-[#6E7D75]">{t.onboarding.skipSecurity}</p>
              </motion.div>
            )}

            {step === 4 && (
              <motion.div
                key="s4"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-2 text-[#4A7C59]">
                  <Smartphone className="h-5 w-5" />
                  <h3 className="font-semibold">{t.onboarding.step4Title}</h3>
                </div>
                <p className="text-sm text-[#5C6B63]">{t.onboarding.step4Desc}</p>

                <div className="space-y-2.5 rounded-2xl border border-[#DCE8E0] bg-white p-4 text-sm">
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#3B82A6]/15 text-[#3B82A6]">
                      <Share className="h-4 w-4" />
                    </span>
                    <p className="text-xs leading-relaxed text-[#2C3A33]">{t.onboarding.iosStep1}</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#4A7C59]/15 text-[#4A7C59]">
                      <PlusSquare className="h-4 w-4" />
                    </span>
                    <p className="text-xs leading-relaxed text-[#2C3A33]">{t.onboarding.iosStep2}</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#D97757]/15 text-[#D97757]">
                      <Check className="h-4 w-4" />
                    </span>
                    <p className="text-xs leading-relaxed text-[#2C3A33]">{t.onboarding.iosStep3}</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <div className="mt-4 rounded-2xl bg-[#D97757]/15 px-3.5 py-2.5 text-xs font-medium text-[#A8482B]">
              {error}
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="rounded-2xl border border-[#D8D0C5] px-4 py-2.5 text-sm font-medium text-[#46534C] hover:bg-white"
              >
                {t.common.back}
              </button>
            ) : (
              <div />
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="rounded-2xl bg-[#4A7C59] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#3D684A]"
              >
                {t.common.next}
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className="rounded-2xl bg-[#D97757] px-6 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-[#C56748] disabled:opacity-50"
              >
                {saving ? t.common.loading : t.common.finish}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
