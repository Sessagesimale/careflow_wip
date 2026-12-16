'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Shell, ShoppingBag, Sparkles } from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { AppLanguage, AquariumItemDTO, AquariumStateDTO } from '@/lib/types';

interface LivingAquariumProps {
  language: AppLanguage;
  state: AquariumStateDTO;
  items: AquariumItemDTO[];
  onOpenShop: () => void;
}

export default function LivingAquarium({
  language,
  state,
  items,
  onOpenShop,
}: LivingAquariumProps) {
  const t = getDictionary(language);
  const [ripplePos, setRipplePos] = useState<{ x: number; y: number; key: number } | null>(null);

  const placedFish = items.filter(
    (i) => i.placed && (i.category === 'FISH' || i.category === 'LIMITED')
  );
  const placedDecor = items.filter(
    (i) => i.placed && (i.category === 'CORAL' || i.category === 'PLANT')
  );

  const tankLabel =
    state.tankLevel >= 3
      ? t.aquarium.tank3
      : state.tankLevel === 2
      ? t.aquarium.tank2
      : t.aquarium.tank1;

  const tankHeightClass =
    state.tankLevel >= 3 ? 'h-56' : state.tankLevel === 2 ? 'h-48' : 'h-44';

  const handleTapTank = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setRipplePos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      key: Date.now(),
    });
  };

  return (
    <div className="overflow-hidden rounded-3xl border border-[#DCE8EB] bg-white shadow-sm">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F3F8F6] px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[#1F2D27]">{t.aquarium.title}</span>
            <span className="rounded-full bg-[#4A7C59]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#4A7C59]">
              {tankLabel}
            </span>
          </div>
          <p className="text-[11px] text-[#5C6B63]">{t.aquarium.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-2xl bg-white px-3 py-1.5 shadow-2xs border border-[#E5DFD5]">
            <Shell className="h-4 w-4 text-[#D97757]" />
            <span className="text-sm font-bold text-[#1F2D27]">{state.pearls}</span>
            <span className="text-[11px] text-[#5C6B63]">{t.common.pearls}</span>
          </div>

          <button
            type="button"
            onClick={onOpenShop}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#D97757] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#C46546] active:scale-95"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {t.aquarium.openShop}
          </button>
        </div>
      </div>

      {/* Interactive Animated Lagoon Canvas */}
      <div
        onClick={handleTapTank}
        className={`relative w-full ${tankHeightClass} cursor-pointer select-none overflow-hidden bg-gradient-to-b from-[#BCE4F2] via-[#7EC4DC] to-[#3B82A6] transition-all duration-500`}
      >
        {/* Dappled sunbeams */}
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            background:
              'radial-gradient(circle at 25% 0%, rgba(255,255,255,0.85), transparent 55%), radial-gradient(circle at 75% 0%, rgba(255,255,255,0.6), transparent 50%)',
          }}
        />

        {/* Floating ambient micro-bubbles */}
        {[18, 38, 62, 82].map((leftPct, idx) => (
          <span
            key={leftPct}
            style={{
              left: `${leftPct}%`,
              bottom: '22px',
              animationDelay: `${idx * 1.3}s`,
            }}
            className="animate-bubble pointer-events-none absolute h-2.5 w-2.5 rounded-full border border-white/70 bg-white/35"
          />
        ))}

        {/* Interactive Water Ripple on Tap */}
        {ripplePos && (
          <motion.span
            key={ripplePos.key}
            initial={{ scale: 0.2, opacity: 0.8 }}
            animate={{ scale: 3.2, opacity: 0 }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            style={{ left: ripplePos.x - 16, top: ripplePos.y - 16 }}
            className="pointer-events-none absolute h-8 w-8 rounded-full border-2 border-white/80"
          />
        )}

        {/* Soft organic sandy seabed */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 rounded-t-[40%] bg-gradient-to-t from-[#E8D5B7] to-[#F3E6CE] shadow-inner" />

        {/* Swaying Corals & Plants */}
        {placedDecor.map((item, idx) => (
          <motion.div
            key={item.id}
            animate={{ rotate: [-4, 4, -4] }}
            transition={{
              duration: 3.8 + idx * 0.6,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            style={{ left: `${item.posX}%`, bottom: '10px' }}
            className="absolute -translate-x-1/2 text-3xl drop-shadow-sm"
            title={language === 'it' ? item.nameIt : item.nameEn}
          >
            {item.emoji}
          </motion.div>
        ))}

        {/* Swimming Fish & Limited Marine Guests */}
        {placedFish.map((fish, idx) => {
          const spanX = idx % 2 === 0 ? [0, 56, 0, -45, 0] : [0, -52, 0, 44, 0];
          const spanY = idx % 2 === 0 ? [0, -8, 4, -5, 0] : [0, 7, -6, 4, 0];
          return (
            <motion.div
              key={fish.id}
              animate={{ x: spanX, y: spanY }}
              transition={{
                duration: 11 + idx * 2.5,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              style={{
                left: `${fish.posX}%`,
                top: `${Math.min(62, Math.max(18, fish.posY))}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 text-3xl drop-shadow-md"
              title={language === 'it' ? fish.nameIt : fish.nameEn}
            >
              {fish.emoji}
            </motion.div>
          );
        })}

        {/* Bottom Subtle Badge */}
        <div className="absolute bottom-2 left-3 inline-flex items-center gap-1 rounded-full bg-[#1F2D27]/30 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
          <Sparkles className="h-3 w-3 text-[#F7DC6F]" />
          {t.aquarium.streakLabel}: {state.streakDays} • +10 {t.common.pearls}/dose
        </div>
      </div>
    </div>
  );
}
