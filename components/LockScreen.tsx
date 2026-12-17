'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { startAuthentication } from '@simplewebauthn/browser';
import { ArrowLeft, Delete, Fingerprint, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { AppLanguage } from '@/lib/types';

interface LockScreenProps {
  language: AppLanguage;
  pinEnabled: boolean;
  biometricsEnabled: boolean;
  hasRecoveryConfigured?: boolean;
  recoveryHint?: string | null;
  hasServerAccessPassword?: boolean;
  onUnlocked: () => void;
  onPinReset?: () => Promise<void>;
}

export default function LockScreen({
  language,
  pinEnabled,
  biometricsEnabled,
  hasRecoveryConfigured,
  recoveryHint,
  hasServerAccessPassword,
  onUnlocked,
  onPinReset,
}: LockScreenProps) {
  const t = getDictionary(language);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Forgotten PIN / Biometric Recovery state
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoverySecret, setRecoverySecret] = useState('');
  const [newPin, setNewPin] = useState('');

  const requiresSecret = Boolean(hasRecoveryConfigured || hasServerAccessPassword);

  const handleDigit = (d: string) => {
    setError(null);
    if (pin.length < 6) {
      setPin((p) => p + d);
    }
  };

  const handleVerifyPin = async (candidatePin = pin) => {
    if (candidatePin.length < 4) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'VERIFY', pin: candidatePin }),
      });
      if (res.ok) {
        onUnlocked();
      } else {
        setError(t.lock.wrongPin);
        setPin('');
      }
    } catch {
      setError(t.lock.wrongPin);
    } finally {
      setVerifying(false);
    }
  };

  const handleBiometricUnlock = async () => {
    setError(null);
    setVerifying(true);
    try {
      const optRes = await fetch('/api/auth/webauthn/authenticate');
      const options = await optRes.json();
      if (!optRes.ok) throw new Error(options.error || 'Face ID non disponibile');
      const authResp = await startAuthentication({ optionsJSON: options });
      const verifyRes = await fetch('/api/auth/webauthn/authenticate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authResp),
      });
      if (verifyRes.ok) {
        onUnlocked();
      } else {
        throw new Error('Autenticazione biometrica non riuscita');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Face ID annullato');
    } finally {
      setVerifying(false);
    }
  };

  const handleResetForgottenPin = async (disableLockCompletely = false) => {
    setError(null);
    if (requiresSecret && !recoverySecret.trim()) {
      setError(
        language === 'it'
          ? 'Inserisci la parola segreta di recupero oppure la password master.'
          : 'Enter your recovery phrase or master password.'
      );
      return;
    }
    if (!disableLockCompletely && !/^\d{4,6}$/.test(newPin)) {
      setError(
        language === 'it'
          ? 'Inserisci un nuovo PIN da 4 a 6 cifre (oppure scegli "Rimuovi blocco").'
          : 'Enter a new 4–6 digit PIN (or choose "Remove lock").'
      );
      return;
    }

    setVerifying(true);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RESET_FORGOTTEN',
          recoverySecret: recoverySecret.trim(),
          newPin: disableLockCompletely ? '' : newPin,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Impossibile reimpostare l’accesso');
      }
      if (onPinReset) {
        await onPinReset();
      } else {
        onUnlocked();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore recupero accesso');
    } finally {
      setVerifying(false);
    }
  };

  if (recoveryMode) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAF8F5] px-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm rounded-3xl border border-[#E5DFD5] bg-white p-6 shadow-xl"
        >
          <button
            type="button"
            onClick={() => {
              setRecoveryMode(false);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C6B63] hover:text-[#1F2D27]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {language === 'it' ? 'Torna allo sblocco' : 'Back to unlock'}
          </button>

          <div className="mt-3 flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#D97757]/15 text-[#D97757]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#1F2D27]">
                {language === 'it' ? 'Recupero Accesso / PIN' : 'Account & PIN Recovery'}
              </h2>
              <p className="text-[11px] text-[#5C6B63]">
                {language === 'it'
                  ? 'Le tue terapie, scorte e Perle resteranno intatte.'
                  : 'All your therapies, stock, and Pearls will remain intact.'}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3.5">
            {recoveryHint && (
              <div className="rounded-2xl bg-[#F3F8F5] border border-[#DCE8E0] px-3.5 py-2.5 text-xs text-[#2D5238]">
                <span className="font-bold">
                  {language === 'it' ? 'Indizio salvato: ' : 'Saved hint: '}
                </span>
                {recoveryHint}
              </div>
            )}

            {requiresSecret ? (
              <div>
                <label className="block text-xs font-semibold text-[#46534C]">
                  {language === 'it'
                    ? hasRecoveryConfigured
                      ? 'Parola segreta di recupero (o password master)'
                      : 'Password master di recupero'
                    : 'Recovery phrase or master password'}
                </label>
                <input
                  type="password"
                  value={recoverySecret}
                  onChange={(e) => setRecoverySecret(e.target.value)}
                  placeholder={
                    language === 'it'
                      ? 'Inserisci parola di recupero...'
                      : 'Enter recovery phrase...'
                  }
                  className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3.5 py-2.5 text-sm focus:border-[#4A7C59] focus:outline-none"
                />
              </div>
            ) : (
              <div className="rounded-2xl bg-[#FFF6EE] border border-[#E5DFD5] px-3.5 py-2.5 text-xs text-[#7D4E24]">
                {language === 'it'
                  ? 'Puoi impostare subito un nuovo PIN o rimuovere il blocco qui sotto.'
                  : 'You can set a new PIN or remove the lock directly below.'}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#46534C]">
                {language === 'it' ? 'Nuovo PIN (4–6 cifre)' : 'New PIN (4–6 digits)'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Es. 2580"
                className="mt-1 w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] px-3.5 py-2.5 text-center text-base tracking-[0.3em] focus:border-[#4A7C59] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-xl bg-[#D97757]/15 px-3 py-2 text-xs font-medium text-[#A8482B]">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={verifying}
              onClick={() => handleResetForgottenPin(false)}
              className="w-full rounded-2xl bg-[#4A7C59] py-3 text-xs font-bold text-white shadow-sm hover:bg-[#3D684A] disabled:opacity-50"
            >
              {verifying
                ? t.common.loading
                : language === 'it'
                ? 'Salva Nuovo PIN e Sblocca'
                : 'Save New PIN & Unlock'}
            </button>

            <button
              type="button"
              disabled={verifying}
              onClick={() => handleResetForgottenPin(true)}
              className="w-full rounded-2xl border border-[#D8D0C5] bg-[#FAF8F5] py-2.5 text-xs font-semibold text-[#5C6B63] hover:text-[#1F2D27] disabled:opacity-50"
            >
              {language === 'it'
                ? 'Rimuovi blocco ed entra nell’app'
                : 'Remove lock and enter app'}
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAF8F5] px-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-xs text-center"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#4A7C59]/15 text-[#4A7C59]">
          <ShieldCheck className="h-8 w-8" />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-[#1F2D27]">{t.lock.title}</h1>
        <p className="mt-1 text-xs text-[#5C6B63]">{t.lock.subtitle}</p>

        {error && (
          <p className="mt-4 rounded-xl bg-[#D97757]/15 px-3 py-2 text-xs font-medium text-[#A8482B]">
            {error}
          </p>
        )}

        {/* Primary Face ID / Touch ID Button when biometricsEnabled */}
        {biometricsEnabled && (
          <button
            type="button"
            disabled={verifying}
            onClick={handleBiometricUnlock}
            className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#3B82A6] py-4 text-sm font-bold text-white shadow-md transition active:scale-95 disabled:opacity-50"
          >
            <Fingerprint className="h-5 w-5" />
            {t.lock.unlockBio}
          </button>
        )}

        {/* Tactile PIN Numpad when PIN is enabled */}
        {pinEnabled && (
          <>
            <div className="my-5 flex items-center justify-center gap-3">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className={`h-3.5 w-3.5 rounded-full border transition-all ${
                    idx < pin.length
                      ? 'scale-110 border-[#4A7C59] bg-[#4A7C59]'
                      : 'border-[#C9C1B6] bg-white'
                  }`}
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleDigit(digit)}
                  className="flex h-13 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-xl font-semibold text-[#1F2D27] shadow-xs active:scale-95 active:bg-[#4A7C59]/10"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={!biometricsEnabled || verifying}
                onClick={handleBiometricUnlock}
                className="flex h-13 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-[#E3F2F7] text-[#2E6F95] disabled:opacity-35"
                title={t.lock.unlockBio}
              >
                <Fingerprint className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="flex h-13 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-xl font-semibold text-[#1F2D27] shadow-xs active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPin((p) => p.slice(0, -1))}
                className="flex h-13 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-[#5C6B63] active:scale-95"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            <button
              type="button"
              disabled={pin.length < 4 || verifying}
              onClick={() => handleVerifyPin(pin)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#4A7C59] py-3.5 text-sm font-semibold text-white shadow-md disabled:opacity-40"
            >
              <Lock className="h-4 w-4" />
              {t.lock.unlockPin}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => {
            setError(null);
            setRecoveryMode(true);
          }}
          className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D97757] underline-offset-2 hover:underline"
        >
          <KeyRound className="h-3.5 w-3.5" />
          {language === 'it'
            ? pinEnabled
              ? 'PIN dimenticato? Reimposta accesso'
              : 'Problemi con Face ID? Reimposta accesso'
            : 'Forgot PIN or Face ID issue? Reset access'}
        </button>
      </motion.div>
    </div>
  );
}
