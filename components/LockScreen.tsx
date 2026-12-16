'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { startAuthentication } from '@simplewebauthn/browser';
import { Delete, Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { AppLanguage } from '@/lib/types';

interface LockScreenProps {
  language: AppLanguage;
  biometricsEnabled: boolean;
  onUnlocked: () => void;
}

export default function LockScreen({
  language,
  biometricsEnabled,
  onUnlocked,
}: LockScreenProps) {
  const t = getDictionary(language);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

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

        {/* PIN Dots */}
        <div className="my-6 flex items-center justify-center gap-3">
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

        {error && (
          <p className="mb-4 rounded-xl bg-[#D97757]/15 px-3 py-2 text-xs font-medium text-[#A8482B]">
            {error}
          </p>
        )}

        {/* Tactile iOS Numpad */}
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="flex h-14 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-xl font-semibold text-[#1F2D27] shadow-xs active:scale-95 active:bg-[#4A7C59]/10"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={!biometricsEnabled || verifying}
            onClick={handleBiometricUnlock}
            className="flex h-14 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-[#E3F2F7] text-[#2E6F95] disabled:opacity-35"
            title={t.lock.unlockBio}
          >
            <Fingerprint className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="flex h-14 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-xl font-semibold text-[#1F2D27] shadow-xs active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="flex h-14 items-center justify-center rounded-2xl border border-[#E5DFD5] bg-white text-[#5C6B63] active:scale-95"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          disabled={pin.length < 4 || verifying}
          onClick={() => handleVerifyPin(pin)}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#4A7C59] py-3.5 text-sm font-semibold text-white shadow-md disabled:opacity-40"
        >
          <Lock className="h-4 w-4" />
          {t.lock.unlockPin}
        </button>

        {biometricsEnabled && (
          <button
            type="button"
            onClick={handleBiometricUnlock}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#3B82A6]/30 bg-white py-2.5 text-xs font-semibold text-[#3B82A6]"
          >
            <Fingerprint className="h-4 w-4" />
            {t.lock.unlockBio}
          </button>
        )}
      </motion.div>
    </div>
  );
}
