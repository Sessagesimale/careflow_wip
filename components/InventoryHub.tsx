'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Box,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  PackageCheck,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { getDictionary } from '@/lib/i18n';
import {
  AppLanguage,
  MedicationRuleDTO,
  StockBatchDTO,
  StockSimulationResult,
  VendorLinkDTO,
} from '@/lib/types';

interface InventoryHubProps {
  language: AppLanguage;
  todayKey: string;
  rules: MedicationRuleDTO[];
  batches: StockBatchDTO[];
  vendorLinks: VendorLinkDTO[];
  simulations: StockSimulationResult[];
  onRefresh: () => Promise<void>;
}

export default function InventoryHub({
  language,
  todayKey,
  rules,
  batches,
  vendorLinks,
  simulations,
  onRefresh,
}: InventoryHubProps) {
  const t = getDictionary(language);

  const [addingForGroup, setAddingForGroup] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<'IN_HAND' | 'SCHEDULED_DELIVERY'>('IN_HAND');
  const [batchUnits, setBatchUnits] = useState<number>(20);
  const [expectedDate, setExpectedDate] = useState<string>(todayKey);
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [pricePaid, setPricePaid] = useState<string>('');
  const [vendorName, setVendorName] = useState<string>('');

  const [addingVendorGroup, setAddingVendorGroup] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('Redcare');
  const [productUrl, setProductUrl] = useState('');
  const [vendorPrice, setVendorPrice] = useState('');
  const [compareOpenGroup, setCompareOpenGroup] = useState<string | null>(null);

  const handleCreateBatch = async (rule: MedicationRuleDTO) => {
    await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'ADD_BATCH',
        ruleGroupId: rule.groupId,
        ruleId: rule.id,
        status: batchStatus,
        units: batchUnits,
        expectedDeliveryDate: batchStatus === 'SCHEDULED_DELIVERY' ? expectedDate : null,
        expirationDate: expiryDate || null,
        purchasePriceEur: pricePaid ? Number(pricePaid) : rule.packPriceEur,
        vendorName: vendorName || null,
      }),
    });
    setAddingForGroup(null);
    await onRefresh();
  };

  const handleConfirmDelivery = async (batchId: string) => {
    await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'CONFIRM_DELIVERY', batchId }),
    });
    await onRefresh();
  };

  const handleDeleteBatch = async (batchId: string) => {
    await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'DELETE_BATCH', batchId }),
    });
    await onRefresh();
  };

  const handleAddVendor = async (rule: MedicationRuleDTO) => {
    if (!productUrl.trim()) return;
    await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'ADD_VENDOR',
        ruleGroupId: rule.groupId,
        ruleId: rule.id,
        storeName,
        productUrl: productUrl.trim(),
        purchasePriceEur: vendorPrice ? Number(vendorPrice) : null,
      }),
    });
    setAddingVendorGroup(null);
    setProductUrl('');
    setVendorPrice('');
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-[#E5DFD5] bg-white p-5 shadow-2xs">
        <h2 className="text-lg font-bold text-[#1F2D27]">{t.inventory.title}</h2>
        <p className="mt-0.5 text-xs text-[#5C6B63]">{t.inventory.subtitle}</p>
      </div>

      {rules.map((rule) => {
        const sim = simulations.find((s) => s.ruleGroupId === rule.groupId);
        const ruleBatches = batches
          .filter((b) => b.ruleGroupId === rule.groupId && b.remainingUnits > 0)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const links = vendorLinks.filter((v) => v.ruleGroupId === rule.groupId);
        const encodedQuery = encodeURIComponent(rule.name);

        return (
          <div
            key={rule.id}
            className="overflow-hidden rounded-3xl border border-[#E5DFD5] bg-white shadow-2xs"
          >
            {/* Medication Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0ECE4] px-5 py-4">
              <div className="flex items-center gap-3">
                <span
                  style={{ backgroundColor: rule.color }}
                  className="h-3.5 w-3.5 rounded-full"
                />
                <div>
                  <h3 className="text-base font-bold text-[#1F2D27]">{rule.name}</h3>
                  <p className="text-xs text-[#5C6B63]">
                    {rule.dosageStrength ? `${rule.dosageStrength} • ` : ''}
                    {rule.unitsPerPack} {rule.dosageForm}/conf. • €{rule.packPriceEur.toFixed(2)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {sim?.isLowStockAlert && (
                  <span className="rounded-full bg-[#D97757]/15 px-2.5 py-1 text-[11px] font-bold text-[#B84E2F]">
                    ⚠️ {t.inventory.lowStockBadge}
                  </span>
                )}
                {sim && sim.expiringBatches.length > 0 && (
                  <span className="rounded-full bg-[#E9A84C]/20 px-2.5 py-1 text-[11px] font-bold text-[#9A6316]">
                    ⏳{' '}
                    {sim.expiringBatches[0].isExpired
                      ? t.inventory.expiredBadge
                      : `${t.inventory.expiryWarningBadge} (${sim.expiringBatches[0].daysUntilExpiry}g)`}
                  </span>
                )}
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Delivery Coverage Gap Warning Banner */}
              {sim?.hasDeliveryGap && (
                <div className="rounded-2xl border border-[#D97757] bg-[#FFF3EE] p-3.5 text-xs text-[#9C3B1F]">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97757]" />
                    {t.inventory.gapWarningTitle}
                  </div>
                  <p className="mt-1">
                    {t.inventory.gapWarningDesc}{' '}
                    <strong>
                      ({sim.deliveryGapDate} • mancano {sim.deliveryGapShortfallUnits}{' '}
                      {rule.dosageForm})
                    </strong>
                  </p>
                </div>
              )}

              {/* Combined FIFO Stock Metrics */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-2xl bg-[#FAF8F5] p-3">
                  <div className="text-[11px] text-[#5C6B63]">{t.inventory.inHand}</div>
                  <div className="mt-0.5 text-lg font-bold text-[#1F2D27]">
                    {sim?.inHandUnits ?? 0}
                  </div>
                  <div className="text-[10px] text-[#6E7D75]">{rule.dosageForm}</div>
                </div>

                <div className="rounded-2xl bg-[#EBF5F9] p-3">
                  <div className="text-[11px] text-[#2E6F95]">{t.inventory.incoming}</div>
                  <div className="mt-0.5 text-lg font-bold text-[#256385]">
                    +{sim?.scheduledDeliveryUnits ?? 0}
                  </div>
                  <div className="text-[10px] text-[#2E6F95]">
                    {sim?.nextDeliveryDate || '—'}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F1F7F3] p-3">
                  <div className="text-[11px] text-[#4A7C59]">{t.inventory.combined}</div>
                  <div className="mt-0.5 text-lg font-bold text-[#2F573B]">
                    {sim?.combinedUnits ?? 0}
                  </div>
                  <div className="text-[10px] text-[#4A7C59]">
                    {sim?.estimatedDepletionDate
                      ? `fino al ${sim.estimatedDepletionDate}`
                      : rule.macroFrequency === 'AS_NEEDED'
                      ? 'PRN'
                      : 'oltre 12m'}
                  </div>
                </div>
              </div>

              {/* Active FIFO Batches List */}
              <div className="space-y-2">
                {ruleBatches.map((batch, idx) => {
                  const isOldestFifo =
                    batch.status === 'IN_HAND' &&
                    ruleBatches.findIndex((x) => x.status === 'IN_HAND') === idx;

                  return (
                    <div
                      key={batch.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                        batch.status === 'SCHEDULED_DELIVERY'
                          ? 'border-[#3B82A6]/35 bg-[#F4FAFD]'
                          : 'border-[#E5DFD5] bg-[#FAF8F5]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {batch.status === 'SCHEDULED_DELIVERY' ? (
                          <Truck className="h-4 w-4 text-[#3B82A6]" />
                        ) : (
                          <Box className="h-4 w-4 text-[#4A7C59]" />
                        )}
                        <div>
                          <div className="font-semibold text-[#1F2D27]">
                            {batch.remainingUnits} / {batch.initialUnits} {rule.dosageForm}
                            {isOldestFifo && (
                              <span className="ml-2 rounded-full bg-[#4A7C59] px-2 py-0.5 text-[10px] text-white">
                                FIFO #1 in uso
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#5C6B63]">
                            {batch.status === 'SCHEDULED_DELIVERY'
                              ? `Consegna prevista: ${batch.expectedDeliveryDate}`
                              : batch.expirationDate
                              ? `Scadenza scatola: ${batch.expirationDate}`
                              : 'Nessuna scadenza indicata'}
                            {batch.vendorName ? ` • ${batch.vendorName}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {batch.status === 'SCHEDULED_DELIVERY' && (
                          <button
                            type="button"
                            onClick={() => handleConfirmDelivery(batch.id)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#4A7C59] px-3 py-1.5 text-[11px] font-semibold text-white shadow-2xs hover:bg-[#3D684A]"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            {t.inventory.confirmDeliveryBtn}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteBatch(batch.id)}
                          className="rounded-lg p-1.5 text-[#8A948E] hover:bg-white hover:text-[#D97757]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Batch Toggle Form */}
              {addingForGroup === rule.groupId ? (
                <div className="rounded-2xl border border-[#4A7C59]/40 bg-[#F5FAF7] p-4 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setBatchStatus('IN_HAND')}
                      className={`rounded-xl py-2 font-semibold ${
                        batchStatus === 'IN_HAND'
                          ? 'bg-[#4A7C59] text-white'
                          : 'bg-white text-[#5C6B63]'
                      }`}
                    >
                      {t.inventory.batchTypeInHand}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchStatus('SCHEDULED_DELIVERY')}
                      className={`rounded-xl py-2 font-semibold ${
                        batchStatus === 'SCHEDULED_DELIVERY'
                          ? 'bg-[#3B82A6] text-white'
                          : 'bg-white text-[#5C6B63]'
                      }`}
                    >
                      {t.inventory.batchTypeDelivery}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#46534C]">
                        {t.inventory.unitsLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={batchUnits}
                        onChange={(e) => setBatchUnits(Number(e.target.value) || 1)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                      />
                    </div>

                    {batchStatus === 'SCHEDULED_DELIVERY' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#256385]">
                          {t.inventory.expectedDateLabel}
                        </label>
                        <input
                          type="date"
                          value={expectedDate}
                          onChange={(e) => setExpectedDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-[#46534C]">
                        {t.inventory.expiryDateLabel}
                      </label>
                      <input
                        type="date"
                        value={expiryDate}
                        onChange={(e) => setExpiryDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#46534C]">
                        {t.inventory.pricePaidLabel}
                      </label>
                      <input
                        type="number"
                        step={0.1}
                        placeholder={String(rule.packPriceEur)}
                        value={pricePaid}
                        onChange={(e) => setPricePaid(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#46534C]">
                        Farmacia / Negozio
                      </label>
                      <input
                        type="text"
                        placeholder="Es. Redcare, Dr. Max"
                        value={vendorName}
                        onChange={(e) => setVendorName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingForGroup(null)}
                      className="rounded-xl px-3 py-1.5 text-[#5C6B63]"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCreateBatch(rule)}
                      className="rounded-xl bg-[#4A7C59] px-4 py-1.5 font-semibold text-white"
                    >
                      {t.common.save}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBatchUnits(rule.unitsPerPack);
                    setAddingForGroup(rule.groupId);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#4A7C59] py-2.5 text-xs font-semibold text-[#4A7C59] hover:bg-[#4A7C59]/5"
                >
                  <Plus className="h-4 w-4" />
                  {t.inventory.addBatchBtn}
                </button>
              )}

              {/* Preferred Vendor Links & Online Price Comparison */}
              <div className="border-t border-[#F0ECE4] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#46534C]">
                    <ShoppingCart className="mr-1.5 inline h-3.5 w-3.5 text-[#D97757]" />
                    {t.inventory.vendorsTitle}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCompareOpenGroup((g) => (g === rule.groupId ? null : rule.groupId))
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#FFF2EC] px-3 py-1.5 text-[11px] font-semibold text-[#C85A39]"
                    >
                      <Search className="h-3 w-3" />
                      {t.inventory.compareOnlineBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAddingVendorGroup((g) => (g === rule.groupId ? null : rule.groupId))
                      }
                      className="rounded-xl border border-[#E5DFD5] px-2.5 py-1.5 text-[11px] font-semibold text-[#46534C]"
                    >
                      {t.inventory.addVendorBtn}
                    </button>
                  </div>
                </div>

                {/* Multi-store pre-filled price comparison shelf */}
                {compareOpenGroup === rule.groupId && (
                  <div className="mt-2.5 flex flex-wrap gap-2 rounded-2xl bg-[#FAF8F5] p-3 text-xs">
                    {[
                      {
                        name: 'Redcare',
                        url: `https://www.redcare.it/search?query=${encodedQuery}`,
                      },
                      {
                        name: 'Dr. Max',
                        url: `https://www.drmax.it/catalogsearch/result/?q=${encodedQuery}`,
                      },
                      {
                        name: 'Farmasave',
                        url: `https://www.farmasave.it/catalogsearch/result/?q=${encodedQuery}`,
                      },
                      {
                        name: 'Amazon Farmacia',
                        url: `https://www.amazon.it/s?k=${encodedQuery}`,
                      },
                      {
                        name: 'Trovaprezzi Salute',
                        url: `https://www.trovaprezzi.it/prezzo_salute-e-bellezza_${encodedQuery}.aspx`,
                      },
                    ].map((s) => (
                      <a
                        key={s.name}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C5] bg-white px-3 py-1.5 font-medium text-[#1F2D27] hover:border-[#4A7C59]"
                      >
                        {s.name}
                        <ExternalLink className="h-3 w-3 text-[#5C6B63]" />
                      </a>
                    ))}
                  </div>
                )}

                {links.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {links.map((vl) => (
                      <a
                        key={vl.id}
                        href={vl.productUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD5] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1F2D27] hover:border-[#4A7C59]"
                      >
                        <span>{vl.storeName}</span>
                        {vl.lastPaidPriceEur && (
                          <span className="font-bold text-[#4A7C59]">
                            €{vl.lastPaidPriceEur.toFixed(2)}
                          </span>
                        )}
                        <ExternalLink className="h-3 w-3 text-[#5C6B63]" />
                      </a>
                    ))}
                  </div>
                )}

                {addingVendorGroup === rule.groupId && (
                  <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-2xl border border-[#E5DFD5] bg-[#FAF8F5] p-3 text-xs sm:grid-cols-4">
                    <input
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="Negozio (es. Redcare)"
                      className="rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5"
                    />
                    <input
                      type="url"
                      value={productUrl}
                      onChange={(e) => setProductUrl(e.target.value)}
                      placeholder="https://..."
                      className="rounded-xl border border-[#D8D0C5] bg-white px-2.5 py-1.5 sm:col-span-2"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        step={0.1}
                        value={vendorPrice}
                        onChange={(e) => setVendorPrice(e.target.value)}
                        placeholder="€"
                        className="w-16 rounded-xl border border-[#D8D0C5] bg-white px-2 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddVendor(rule)}
                        className="flex-1 rounded-xl bg-[#4A7C59] px-3 py-1.5 font-semibold text-white"
                      >
                        {t.common.save}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
