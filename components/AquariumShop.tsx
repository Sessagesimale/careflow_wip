'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, Eye, EyeOff, Shell, Sparkles, X } from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import { diffDays, todayDateKeyInTimezone } from '@/lib/ruleEngine';
import { AppLanguage, AquariumItemDTO, AquariumStateDTO } from '@/lib/types';

interface AquariumShopProps {
  language: AppLanguage;
  state: AquariumStateDTO;
  items: AquariumItemDTO[];
  onClose: () => void;
  onUpdated: (state: AquariumStateDTO, items: AquariumItemDTO[]) => void;
}

export default function AquariumShop({
  language,
  state,
  items,
  onClose,
  onUpdated,
}: AquariumShopProps) {
  const t = getDictionary(language);
  const [tab, setTab] = useState<'ALL' | 'TANK' | 'FISH' | 'DECOR' | 'LIMITED'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const todayKey = todayDateKeyInTimezone();

  const filtered = items.filter((item) => {
    if (tab === 'ALL') return true;
    if (tab === 'TANK') return item.category === 'TANK';
    if (tab === 'FISH') return item.category === 'FISH';
    if (tab === 'DECOR') return item.category === 'CORAL' || item.category === 'PLANT';
    if (tab === 'LIMITED') return item.isLimited || item.category === 'LIMITED';
    return true;
  });

  const handleAction = async (op: 'UNLOCK' | 'TOGGLE_PLACE', itemId: string) => {
    setBusyId(itemId);
    setError(null);
    try {
      const res = await fetch('/api/aquarium/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op, itemId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Errore negozio');
      onUpdated(json.aquariumState, json.aquariumItems);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Errore');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1F2D27]/50 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#E5DFD5] bg-[#FAF8F5] shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between bg-gradient-to-r from-[#3B82A6] to-[#4A7C59] px-5 py-4 text-white">
          <div>
            <h2 className="text-lg font-bold">{t.aquarium.shopTitle}</h2>
            <p className="text-xs text-white/85">{t.aquarium.shopSubtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-2xl bg-white/20 px-3 py-1.5 text-sm font-bold">
              <Shell className="h-4 w-4 text-[#FFE29A]" />
              {state.pearls}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-white/20 p-1.5 hover:bg-white/30"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex shrink-0 flex-wrap gap-2 border-b border-[#E5DFD5] bg-white px-4 py-3 text-xs font-semibold">
          {[
            { id: 'ALL', label: language === 'it' ? 'Tutti' : 'All' },
            { id: 'LIMITED', label: `✨ ${t.aquarium.tabLimited}` },
            { id: 'TANK', label: t.aquarium.tabTanks },
            { id: 'FISH', label: t.aquarium.tabFish },
            { id: 'DECOR', label: t.aquarium.tabDecor },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setTab(c.id as typeof tab)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 transition ${
                tab === c.id
                  ? 'bg-[#4A7C59] text-white'
                  : 'bg-[#FAF8F5] text-[#5C6B63] hover:bg-[#EFECE6]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-4 mt-3 rounded-2xl bg-[#D97757]/15 px-3.5 py-2 text-xs font-medium text-[#A8482B]">
            {error}
          </div>
        )}

        {/* Item Grid */}
        <div className="grid grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2">
          {filtered.map((item) => {
            const daysLeft = item.limitedEndsAt
              ? Math.max(1, diffDays(todayKey, item.limitedEndsAt.slice(0, 10)))
              : null;
            const canAfford = state.pearls >= item.pricePearls;

            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-3xl border p-4 transition ${
                  item.isLimited
                    ? 'border-[#D97757]/40 bg-gradient-to-br from-white to-[#FFF5F0]'
                    : 'border-[#E5DFD5] bg-white'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF8F5] text-3xl shadow-2xs">
                      {item.emoji}
                    </span>
                    {item.isLimited && daysLeft !== null && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#D97757]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#C05638]">
                        <Clock className="h-3 w-3" />
                        {t.aquarium.endsIn} {daysLeft}g
                      </span>
                    )}
                  </div>

                  <h3 className="mt-3 text-sm font-bold text-[#1F2D27]">
                    {language === 'it' ? item.nameIt : item.nameEn}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#5C6B63]">
                    {language === 'it' ? item.descriptionIt : item.descriptionEn}
                  </p>
                </div>

                <div className="mt-4 pt-2 border-t border-[#F0ECE4]">
                  {!item.unlocked ? (
                    <button
                      type="button"
                      disabled={!canAfford || busyId === item.id}
                      onClick={() => handleAction('UNLOCK', item.id)}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-2xl py-2 text-xs font-semibold transition ${
                        canAfford
                          ? 'bg-[#4A7C59] text-white hover:bg-[#3D684A]'
                          : 'bg-[#E5DFD5] text-[#7D8781]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {canAfford
                        ? `${t.aquarium.buy} • ${item.pricePearls} ${t.common.pearls}`
                        : `${item.pricePearls} ${t.common.pearls} (${t.aquarium.notEnoughPearls})`}
                    </button>
                  ) : item.category === 'TANK' ? (
                    <div className="flex items-center justify-center rounded-2xl bg-[#4A7C59]/12 py-2 text-xs font-semibold text-[#4A7C59]">
                      ✓ {t.aquarium.unlocked}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleAction('TOGGLE_PLACE', item.id)}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-2xl py-2 text-xs font-semibold transition ${
                        item.placed
                          ? 'border border-[#4A7C59] bg-[#4A7C59]/10 text-[#4A7C59]'
                          : 'bg-[#3B82A6] text-white'
                      }`}
                    >
                      {item.placed ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          {t.aquarium.hideFromTank}
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          {t.aquarium.placeInTank}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}
