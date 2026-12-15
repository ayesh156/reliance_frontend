import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, ImageIcon, Check, RefreshCw, UploadCloud, AlertTriangle, Info, Layers, Plus, Sparkles, DollarSign } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { SizeCombobox } from './SizeCombobox';
import { ColorCombobox } from './ColorCombobox';
import type { VariantItem } from '../../types/product';
import { sanitizePrice, calculateAdjustedStock } from '../../utils/validators';
import { resolveImageUrl, normalizeImageUrl, isGoogleDriveUrl, handleImageError } from '../../utils/imageUrl';
import {
  type SizeStockEntry,
  expandSizeRange,
  parseSizeStockJson,
  serializeSizeStockJson,
  sumSizeStocks,
  sortSizeLabels,
  getUnsizedStock,
} from '../../utils/sizeMatrix';

interface VariantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (variant: VariantItem) => void;
  variant: VariantItem | null;
  availableSizes?: { id: number; name: string }[];
  availableColors?: { id: number; name: string; hexCode?: string | null }[];
  catalogImages?: string[];
  onSizeCreated?: (newSize: { id: number; name: string }) => void;
  onColorCreated?: (newColor: { id: number; name: string; hexCode?: string | null }) => void;
  dark?: boolean;
}

export const VariantModal: React.FC<VariantModalProps> = ({
  isOpen,
  onClose,
  onSave,
  variant,
  availableSizes = [],
  availableColors = [],
  catalogImages = [],
  onSizeCreated = () => {},
  onColorCreated = () => {},
  dark = true,
}) => {
  const [formData, setFormData] = useState<VariantItem | null>(null);
  // Stock adjustment (+/-) පාලනය සහ දෝෂ හඳුනාගැනීමේ states
  const [stockAdjustment, setStockAdjustment] = useState<string>('');
  const [stockError, setStockError] = useState<string | null>(null);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const popoverRef = useRef<HTMLDivElement>(null);

  // Size-Wise Stock & Per-Size Dynamic Pricing Matrix state
  const [sizeEntries, setSizeEntries] = useState<SizeStockEntry[]>([]);
  const [unsizedStock, setUnsizedStock] = useState<number>(0);
  const [sizeStep, setSizeStep] = useState<number>(2);
  const [showPerSizePrices, setShowPerSizePrices] = useState<boolean>(false);
  const [rangeFrom, setRangeFrom] = useState<string>('28');
  const [rangeTo, setRangeTo] = useState<string>('36');
  const [setAllInput, setSetAllInput] = useState<string>('');
  const [distributeTotalInput, setDistributeTotalInput] = useState<string>('');
  const [newSizeInput, setNewSizeInput] = useState<string>('');

  useEffect(() => {
    if (variant) {
      setStockAdjustment('');
      setStockError(null);
      setUrlInput('');
      const parsedEntries = parseSizeStockJson(variant.sizeStockJson);
      const totalVariantStock = Math.max(0, parseInt(String(variant.stock || 0), 10) || 0);
      const computedUnsized = parsedEntries.length > 0 ? getUnsizedStock(totalVariantStock, parsedEntries) : 0;
      setSizeEntries(parsedEntries);
      setUnsizedStock(computedUnsized);
      setSizeStep(variant.sizeStep && variant.sizeStep >= 1 ? variant.sizeStep : 2);
      setShowPerSizePrices(
        parsedEntries.some(
          (e) =>
            (e.wholesalePrice !== null && e.wholesalePrice !== undefined && e.wholesalePrice > 0) ||
            (e.retailPrice !== null && e.retailPrice !== undefined && e.retailPrice > 0)
        )
      );
      setSetAllInput('');
      setDistributeTotalInput('');
      setNewSizeInput('');

      // Pre-fill range inputs if size is hyphenated like "28-40"
      const rangeMatch = String(variant.size || '').trim().match(/^(\d+)\s*[-–—]\s*(\d+)$/);
      if (rangeMatch) {
        setRangeFrom(rangeMatch[1]);
        setRangeTo(rangeMatch[2]);
      }

      // Database ID සහ Numeric අගයන් sanitize කර තහවුරු කර ගැනීම
      setFormData({
        ...variant,
        id: variant.id ? Number(variant.id) : undefined,
        costPrice: sanitizePrice(variant.costPrice),
        wholesalePrice: sanitizePrice(variant.wholesalePrice),
        retailPrice: sanitizePrice(variant.retailPrice),
        comparePrice: variant.comparePrice ? sanitizePrice(variant.comparePrice) : 0,
        stock: totalVariantStock,
        unsizedStock: computedUnsized,
        sizeStockJson: variant.sizeStockJson || null,
        sizeStep: variant.sizeStep || 2,
      });
    }
  }, [variant]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowImagePicker(false);
      }
    };
    if (showImagePicker) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showImagePicker]);

  if (!isOpen || !formData) return null;

  const updateField = (field: keyof VariantItem, value: any) => {
    setFormData(prev => (prev ? { ...prev, [field]: value } : null));
  };

  /**
   * Synchronizes `sizeEntries` and `unsizedStock` with `formData.stock` and `formData.sizeStockJson`
   * so total variant stock always equals `sumSizeStocks(sizeEntries) + unsizedStock`.
   */
  const syncSizeEntries = (nextEntries: SizeStockEntry[], nextUnsizedOverride?: number) => {
    setSizeEntries(nextEntries);
    const activeUnsized = nextUnsizedOverride !== undefined ? Math.max(0, nextUnsizedOverride) : unsizedStock;
    const total = sumSizeStocks(nextEntries) + activeUnsized;
    const serialized = serializeSizeStockJson(nextEntries);
    setFormData(prev => (prev ? {
      ...prev,
      stock: nextEntries.length > 0 ? total : prev.stock,
      unsizedStock: activeUnsized,
      sizeStockJson: serialized,
      sizeStep,
    } : null));
  };

  /**
   * Explicit manual action: splits current `unsizedStock` evenly into `sizeEntries`
   * ONLY when the user clicks "Split into Sizes".
   */
  const handleSplitUnsizedIntoSizes = () => {
    if (sizeEntries.length === 0 || unsizedStock <= 0) return;
    const total = unsizedStock;
    const base = Math.floor(total / sizeEntries.length);
    let rem = total % sizeEntries.length;
    const next = sizeEntries.map((e) => {
      const add = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      return { ...e, stock: e.stock + add };
    });
    setUnsizedStock(0);
    syncSizeEntries(next, 0);
  };

  /**
   * Generates even-step sizes from a range (e.g. 28-40 step 2) or legacy size label,
   * optionally distributing existing stock evenly across generated sizes.
   */
  const handleGenerateSizeMatrix = (labelOverride?: string, distributeExistingStock = false) => {
    const label = labelOverride ?? `${rangeFrom.trim()}-${rangeTo.trim()}`;
    const expanded = expandSizeRange(label, sizeStep);
    if (expanded.length === 0) return;

    const existingMap = new Map(sizeEntries.map(e => [e.size, e]));
    const currentTotal = Math.max(0, Number(formData?.stock || 0));
    const baseEach = distributeExistingStock && currentTotal > 0 ? Math.floor(currentTotal / expanded.length) : 0;
    let rem = distributeExistingStock && currentTotal > 0 ? currentTotal % expanded.length : 0;

    const nextEntries: SizeStockEntry[] = expanded.map((sz) => {
      const prev = existingMap.get(sz);
      let stockVal = prev ? prev.stock : 0;
      if (distributeExistingStock && !prev) {
        stockVal = baseEach + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
      }
      return {
        size: sz,
        stock: stockVal,
        wholesalePrice: prev?.wholesalePrice ?? null,
        retailPrice: prev?.retailPrice ?? null,
        costPrice: prev?.costPrice ?? null,
      };
    });

    if (!labelOverride && formData) {
      updateField('size', `${rangeFrom.trim()}-${rangeTo.trim()}`);
    }
    syncSizeEntries(nextEntries);
  };

  const handleSetAllSizeStock = () => {
    const val = Math.max(0, parseInt(setAllInput, 10) || 0);
    if (sizeEntries.length === 0) return;
    syncSizeEntries(sizeEntries.map(e => ({ ...e, stock: val })));
  };

  const handleDistributeTotalStock = () => {
    const total = Math.max(0, parseInt(distributeTotalInput, 10) || 0);
    if (sizeEntries.length === 0) return;
    const base = Math.floor(total / sizeEntries.length);
    let rem = total % sizeEntries.length;
    syncSizeEntries(sizeEntries.map(e => {
      const add = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      return { ...e, stock: add };
    }));
  };

  const handleAddSingleSize = () => {
    const trimmed = newSizeInput.trim();
    if (!trimmed) return;
    if (sizeEntries.some(e => e.size.toLowerCase() === trimmed.toLowerCase())) {
      setNewSizeInput('');
      return;
    }
    const next = [...sizeEntries, { size: trimmed, stock: 0, wholesalePrice: null, retailPrice: null, costPrice: null }];
    const order = sortSizeLabels(next.map(e => e.size));
    const sorted = order.map(sz => next.find(e => e.size === sz)!);
    setNewSizeInput('');
    syncSizeEntries(sorted);
  };

  const handleApplyUrl = (inputUrl: string) => {
    if (!inputUrl.trim()) return;
    const normalized = normalizeImageUrl(inputUrl.trim());
    updateField('imageUrl', normalized);
    updateField('imageUrls', [normalized]);
    setUrlInput('');
    setShowImagePicker(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData) {
      onSave(formData);
      onClose();
    }
  };

  const displayImg = (formData.imageUrls && formData.imageUrls[0]) || formData.imageUrl;
  const resolvedPhotoSrc = displayImg ? resolveImageUrl(displayImg) : null;

  return createPortal(
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in-0 duration-200"
      onPaste={(e) => {
        const text = e.clipboardData?.getData('text')?.trim();
        if (text && /^https?:\/\/.+/i.test(text)) {
          e.preventDefault();
          e.stopPropagation();
          handleApplyUrl(text);
        }
      }}
    >
      <div className="bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800/80">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              {variant?.sku ? `Edit Variant (${variant.sku})` : 'Add New Product Variant'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Configure inventory attributes, barcodes, and multi-tier pricing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Modal Form Container - Scrollable for mobile/tablet & rich size matrix */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Creative Identity Matrix: Left Large Image Card + Right Form Grid (Size, Color, SKU, Barcode) */}
          <div className="flex items-stretch gap-3.5">
            {/* Left Column: Large Image Card (Heights matching right fields perfectly) */}
            <div className="relative shrink-0 flex flex-col">
              <button
                type="button"
                onClick={() => setShowImagePicker(prev => !prev)}
                className="w-28 sm:w-32 h-full min-h-[125px] rounded-2xl border-2 border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/80 flex flex-col items-center justify-center overflow-hidden hover:border-emerald-500 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20 transition-all group relative cursor-pointer shadow-xs"
                title="Click to assign variant photo"
              >
                {resolvedPhotoSrc ? (
                  <>
                    <img 
                      src={resolvedPhotoSrc} 
                      alt="" 
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={handleImageError}
                      className="w-full h-full object-cover" 
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-[10px] font-bold">
                      Change Photo
                    </div>
                  </>
                ) : (
                  <div className="p-2 text-center flex flex-col items-center">
                    <div className="size-8 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center mb-1 group-hover:scale-110 transition-transform">
                      <ImageIcon className="size-4 text-slate-400 group-hover:text-emerald-500" />
                    </div>
                    <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300">Add Photo</span>
                    <span className="text-[8px] text-slate-400">Click or paste</span>
                  </div>
                )}
              </button>

              {/* Photo Picker Popover Dropdown */}
              {showImagePicker && (
                <div
                  ref={popoverRef}
                  className="absolute top-full left-0 mt-2 z-50 p-2.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl w-64 space-y-2 animate-in fade-in-0 zoom-in-95"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold pb-1.5 border-b border-slate-100 dark:border-zinc-800">
                    <span>Select Photo / Drive Link</span>
                    {resolvedPhotoSrc && (
                      <button
                        type="button"
                        onClick={() => {
                          updateField('imageUrl', undefined);
                          updateField('imageUrls', []);
                          setShowImagePicker(false);
                        }}
                        className="text-rose-500 text-[10px] hover:underline cursor-pointer"
                      >
                        Clear Photo
                      </button>
                    )}
                  </div>

                  {/* Direct Google Drive URL input */}
                  <div className="flex items-center gap-1">
                    <Input
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleApplyUrl(urlInput);
                        }
                      }}
                      placeholder="Paste Google Drive link..."
                      className="h-7 text-[10px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleApplyUrl(urlInput)}
                      className="h-7 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    >
                      Set
                    </Button>
                  </div>

                  {catalogImages.length === 0 ? (
                    <p className="text-[10px] text-slate-400 text-center py-2">No catalog photos available</p>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pr-1">
                      {catalogImages.map((imgUrl, i) => {
                        const src = resolveImageUrl(imgUrl);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              const normalized = normalizeImageUrl(imgUrl);
                              updateField('imageUrl', normalized);
                              updateField('imageUrls', [normalized]);
                              setShowImagePicker(false);
                            }}
                            className="aspect-square rounded-lg border overflow-hidden hover:border-emerald-500 transition-all cursor-pointer hover:scale-105"
                          >
                            <img 
                              src={src} 
                              alt="" 
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={handleImageError}
                              className="w-full h-full object-cover" 
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: 2-Row Parallel Grid (Size, Color, SKU, Barcode) */}
            <div className="flex-1 space-y-2.5">
              {/* Row 1: Size & Color */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                    Size
                  </label>
                  <SizeCombobox
                    sizes={availableSizes}
                    value={formData.size || ''}
                    onChange={val => updateField('size', val)}
                    onSizeCreated={onSizeCreated}
                    dark={dark}
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                    Color
                  </label>
                  <ColorCombobox
                    colors={availableColors}
                    value={formData.color || ''}
                    onChange={val => updateField('color', val)}
                    onColorCreated={onColorCreated}
                    dark={dark}
                  />
                </div>
              </div>

              {/* Row 2: SKU & Barcode */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                    SKU *
                  </label>
                  <Input
                    value={formData.sku}
                    onChange={e => updateField('sku', e.target.value)}
                    placeholder="PROD-0001"
                    className="h-8 font-mono text-xs w-full"
                    required
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                    Barcode (EAN)
                  </label>
                  <Input
                    value={formData.barcode || ''}
                    onChange={e => updateField('barcode', e.target.value)}
                    placeholder="Scan or enter barcode"
                    className="h-8 font-mono text-xs w-full"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Professional Pricing Matrix (Cost -> Wholesale -> Retail -> Compare) */}
          {(() => {
            const costVal = Number(formData.costPrice || 0);
            const wsVal = Number(formData.wholesalePrice || 0);
            const rtVal = Number(formData.retailPrice || 0);
            const isCostExceedsWs = wsVal > 0 && costVal > wsVal;
            const isCostExceedsRt = rtVal > 0 && costVal > rtVal;
            const hasTypoWarning = isCostExceedsWs || isCostExceedsRt;

            return (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
                  {/* 1. Cost Price */}
                  <div>
                    <label className={`text-[10px] font-semibold block mb-1 ${hasTypoWarning ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-500 dark:text-zinc-400'}`}>
                      Cost (Rs) {hasTypoWarning && '⚠️'}
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={formData.costPrice === 0 ? '' : formData.costPrice}
                      onChange={e => updateField('costPrice', sanitizePrice(e.target.value))}
                      placeholder="0"
                      className={`h-8 text-right text-xs transition-colors ${
                        hasTypoWarning
                          ? 'border-amber-500 dark:border-amber-400 bg-amber-50/50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-bold focus-visible:ring-amber-500'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    />
                  </div>

                  {/* 2. Wholesale Price */}
                  <div>
                    <label className="text-[10px] font-bold text-amber-600 block mb-1">
                      Wholesale (Rs)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={formData.wholesalePrice === 0 ? '' : formData.wholesalePrice}
                      onChange={e => updateField('wholesalePrice', sanitizePrice(e.target.value))}
                      placeholder="0"
                      className="h-8 text-amber-600 font-semibold text-right text-xs"
                    />
                  </div>

                  {/* 3. Retail Price (POS) */}
                  <div>
                    <label className="text-[10px] font-bold text-emerald-600 block mb-1">
                      Retail (Rs) *
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={formData.retailPrice === 0 ? '' : formData.retailPrice}
                      onChange={e => updateField('retailPrice', sanitizePrice(e.target.value))}
                      placeholder="0"
                      className="h-8 text-emerald-600 font-bold text-right text-xs"
                      required
                    />
                  </div>

                  {/* 4. Compare Price */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-400 block mb-1">
                      Compare (Rs)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={!formData.comparePrice ? '' : formData.comparePrice}
                      onChange={e => updateField('comparePrice', sanitizePrice(e.target.value))}
                      placeholder="Old"
                      className="h-8 opacity-80 text-right text-xs"
                    />
                  </div>
                </div>

                {/* Inline Typo Prevention Warning Badge */}
                {hasTypoWarning && (
                  <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 text-amber-800 dark:text-amber-200 text-xs animate-in fade-in duration-200">
                    <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                    <div className="leading-tight">
                      <span className="font-bold">Warning: Cost Price (Rs. {costVal.toLocaleString()})</span> exceeds{' '}
                      {isCostExceedsWs && (
                        <span className="font-semibold text-amber-900 dark:text-amber-100">
                          Wholesale Price (Rs. {wsVal.toLocaleString()})
                        </span>
                      )}
                      {isCostExceedsWs && isCostExceedsRt && ' and '}
                      {isCostExceedsRt && (
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                          Retail Price (Rs. {rtVal.toLocaleString()})
                        </span>
                      )}
                      {' — check for extra zero / typo before saving.'}
                    </div>
                  </div>
                )}

                {costVal === 0 && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-50 dark:bg-zinc-800/40 text-[11px] text-slate-500 dark:text-zinc-400">
                    <Info className="size-3 shrink-0 text-slate-400" />
                    <span>Cost price is Rs. 0. Enter unit purchase cost for accurate COGS profit reporting.</span>
                  </div>
                )}
              </>
            );
          })()}

          {/* Stock Display & Adjustment Matrix (or Size-Wise Stock & Per-Size Pricing Matrix) */}
          <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-3">
            {/* Even-Step Size Range Generator & Legacy Split Bar */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-2.5 sm:p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Layers className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-[11px] font-bold text-slate-800 dark:text-zinc-200">
                    Size-Wise Stock &amp; Per-Size Pricing Matrix
                  </span>
                </div>
                {sizeEntries.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                    {unsizedStock > 0
                      ? `Total: ${sumSizeStocks(sizeEntries) + unsizedStock} pcs (${sumSizeStocks(sizeEntries)} Sized + ${unsizedStock} Unsized)`
                      : `Total: ${sumSizeStocks(sizeEntries)} pcs across ${sizeEntries.length} sizes`}
                  </span>
                )}
              </div>

              {/* General / Unsized Stock (Legacy Bulk) Banner — editable & separate from size-tracked stock */}
              {sizeEntries.length > 0 && unsizedStock > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-2.5 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50">
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      General / Unsized Stock (Legacy Bulk)
                    </div>
                    <p className="text-[10px] text-amber-700/90 dark:text-amber-300/80">
                      Existing stock not yet counted by size — kept separate from size-tracked stock
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1 bg-white dark:bg-zinc-950 border border-amber-300 dark:border-amber-800 rounded-md px-2 py-0.5">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400">Qty:</span>
                      <input
                        type="number"
                        min={0}
                        value={unsizedStock}
                        onChange={(e) => {
                          const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                          setUnsizedStock(val);
                          syncSizeEntries(sizeEntries, val);
                        }}
                        className="w-16 h-6 text-center font-mono text-xs font-bold bg-transparent text-amber-700 dark:text-amber-300 focus:outline-none"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleSplitUnsizedIntoSizes}
                      className="h-7 text-[10px] font-bold border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                    >
                      Split into Sizes
                    </Button>
                  </div>
                </div>
              )}

              {/* Legacy one-click split button when variant has a range size (e.g. 28-36) but sizeStockJson is not yet initialized */}
              {sizeEntries.length === 0 && expandSizeRange(formData.size, sizeStep).length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50">
                  <span className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
                    Detected size range <strong className="font-mono">{formData.size}</strong> ({expandSizeRange(formData.size, sizeStep).join(', ')})
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleGenerateSizeMatrix(formData.size, true)}
                    className="h-7 text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                  >
                    <Sparkles className="size-3" />
                    Split into Size-Wise Stock ({expandSizeRange(formData.size, sizeStep).join(', ')})
                  </Button>
                </div>
              )}

              {/* Range Generator Controls: From -> To + Step */}
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-16">
                  <label className="text-[9px] font-semibold text-slate-500 dark:text-zinc-400 block mb-0.5">From</label>
                  <Input
                    value={rangeFrom}
                    onChange={e => setRangeFrom(e.target.value)}
                    placeholder="28"
                    className="h-7 text-xs font-mono text-center"
                  />
                </div>
                <span className="text-slate-400 text-xs pb-1.5">→</span>
                <div className="w-16">
                  <label className="text-[9px] font-semibold text-slate-500 dark:text-zinc-400 block mb-0.5">To</label>
                  <Input
                    value={rangeTo}
                    onChange={e => setRangeTo(e.target.value)}
                    placeholder="40"
                    className="h-7 text-xs font-mono text-center"
                  />
                </div>
                <div className="w-14">
                  <label className="text-[9px] font-semibold text-slate-500 dark:text-zinc-400 block mb-0.5">Step</label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={sizeStep}
                    onChange={e => setSizeStep(Math.max(1, parseInt(e.target.value, 10) || 2))}
                    className="h-7 text-xs font-mono text-center"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleGenerateSizeMatrix(undefined, sizeEntries.length === 0)}
                  className="h-7 text-[11px] px-2.5 cursor-pointer"
                >
                  Generate Sizes
                </Button>

                {sizeEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPerSizePrices(p => !p)}
                    className={`ml-auto h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors cursor-pointer ${
                      showPerSizePrices
                        ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-300'
                        : 'bg-white border-slate-200 text-slate-600 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <DollarSign className="size-3" />
                    Custom Price per Size
                  </button>
                )}
              </div>

              {/* Quick Action Bar + Size Cards Grid */}
              {sizeEntries.length > 0 && (
                <div className="space-y-2.5 pt-1.5 border-t border-slate-200/70 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        value={setAllInput}
                        onChange={e => setSetAllInput(e.target.value)}
                        placeholder="Qty"
                        className="h-7 w-14 text-xs font-mono text-center"
                      />
                      <Button type="button" size="sm" variant="outline" onClick={handleSetAllSizeStock} className="h-7 text-[10px] px-2 cursor-pointer">
                        Set All
                      </Button>
                    </div>

                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        value={distributeTotalInput}
                        onChange={e => setDistributeTotalInput(e.target.value)}
                        placeholder="Total"
                        className="h-7 w-16 text-xs font-mono text-center"
                      />
                      <Button type="button" size="sm" variant="outline" onClick={handleDistributeTotalStock} className="h-7 text-[10px] px-2 cursor-pointer">
                        Distribute
                      </Button>
                    </div>

                    <div className="flex items-center gap-1 ml-auto">
                      <Input
                        value={newSizeInput}
                        onChange={e => setNewSizeInput(e.target.value)}
                        placeholder="Size (e.g. 42)"
                        className="h-7 w-24 text-xs font-mono"
                      />
                      <Button type="button" size="sm" variant="outline" onClick={handleAddSingleSize} className="h-7 text-[10px] px-2 gap-0.5 cursor-pointer">
                        <Plus className="size-3" /> Add
                      </Button>
                    </div>
                  </div>

                  {/* Interactive Size Cards Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {sizeEntries.map((entry, idx) => {
                      const hasStock = entry.stock > 0;
                      return (
                        <div
                          key={entry.size}
                          className={`rounded-xl border p-2 space-y-1.5 transition-colors ${
                            hasStock
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                              : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 font-mono text-[11px] font-bold text-slate-800 dark:text-zinc-100">
                              {entry.size}
                            </span>
                            {sizeEntries.length > 1 && (
                              <button
                                type="button"
                                onClick={() => syncSizeEntries(sizeEntries.filter((_, i) => i !== idx))}
                                className="text-slate-400 hover:text-rose-500 p-0.5 cursor-pointer"
                                title={`Remove size ${entry.size}`}
                              >
                                <X className="size-3" />
                              </button>
                            )}
                          </div>

                          <div>
                            <label className="text-[9px] font-semibold text-slate-500 dark:text-zinc-400 block">Stock</label>
                            <Input
                              type="number"
                              min={0}
                              step={1}
                              value={entry.stock === 0 ? '' : entry.stock}
                              onChange={e => {
                                const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0);
                                const next = sizeEntries.map((item, i) => (i === idx ? { ...item, stock: val } : item));
                                syncSizeEntries(next);
                              }}
                              placeholder="0"
                              className={`h-7 text-center font-mono text-xs font-bold ${
                                hasStock ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                              }`}
                            />
                          </div>

                          {showPerSizePrices && (
                            <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-200/60 dark:border-zinc-800">
                              <div>
                                <label className="text-[8px] font-bold text-amber-600 block">W.Sale</label>
                                <Input
                                  type="number"
                                  min={0}
                                  value={entry.wholesalePrice ?? ''}
                                  onChange={e => {
                                    const raw = e.target.value;
                                    const val = raw === '' ? null : Math.max(0, Number(raw) || 0);
                                    const next = sizeEntries.map((item, i) => (i === idx ? { ...item, wholesalePrice: val } : item));
                                    syncSizeEntries(next);
                                  }}
                                  placeholder={`${formData.wholesalePrice || 0}`}
                                  className="h-6 px-1 text-[10px] font-mono text-right"
                                />
                              </div>
                              <div>
                                <label className="text-[8px] font-bold text-emerald-600 block">Retail</label>
                                <Input
                                  type="number"
                                  min={0}
                                  value={entry.retailPrice ?? ''}
                                  onChange={e => {
                                    const raw = e.target.value;
                                    const val = raw === '' ? null : Math.max(0, Number(raw) || 0);
                                    const next = sizeEntries.map((item, i) => (i === idx ? { ...item, retailPrice: val } : item));
                                    syncSizeEntries(next);
                                  }}
                                  placeholder={`${formData.retailPrice || 0}`}
                                  className="h-6 px-1 text-[10px] font-mono text-right"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {sizeEntries.length === 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                {/* Current / Base Stock (Editable, non-mandatory, defaults to 0, min 0) */}
                <div>
                  <label className="text-[10px] font-bold text-slate-700 dark:text-zinc-300 block mb-1">
                    Stock Units (Optional)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.stock === 0 ? '' : (formData.stock ?? '')}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const parsed = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                      updateField('stock', parsed);
                      if (stockAdjustment) {
                        const res = calculateAdjustedStock(parsed, stockAdjustment);
                        setStockError(res.isValid ? null : res.error || 'Invalid stock calculation');
                      }
                    }}
                    placeholder="0"
                    className="h-8 font-bold text-center text-xs bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100"
                  />
                </div>

                {/* Adjust Stock Input (+10 or -5) */}
                <div>
                  <label className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 block mb-1">
                    Adjust Stock (+ / -)
                  </label>
                  <Input
                    type="text"
                    placeholder="+10 OR -5"
                    value={stockAdjustment}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (/^[+-]?\d*$/.test(val)) {
                        setStockAdjustment(val);
                        const res = calculateAdjustedStock(formData.stock, val);
                        setStockError(res.isValid ? null : res.error || 'Invalid stock calculation');
                      }
                    }}
                    className={`h-8 font-mono text-center text-xs ${
                      stockError ? 'border-rose-500 focus-visible:ring-rose-500' : 'border-indigo-200 dark:border-indigo-900/60'
                    }`}
                  />
                </div>

                {/* New Total Stock Preview */}
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 block mb-1">
                    New Total Stock
                  </label>
                  <div className="h-8 px-2 flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 font-bold font-mono text-xs text-slate-800 dark:text-zinc-200">
                    {calculateAdjustedStock(formData.stock, stockAdjustment).finalStock}
                  </div>
                </div>
              </div>
            )}

            {/* Negative Stock Validation Error Alert */}
            {stockError && sizeEntries.length === 0 && (
              <p className="text-[11px] font-medium text-rose-500 mt-1.5 animate-in fade-in-0">
                ⚠️ {stockError}
              </p>
            )}
          </div>

          {/* Modal Footer - Professional Dynamic Add / Update Action with Payload Sanitization */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
            <Button 
              type="button" 
              variant="outline" 
              size="sm" 
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }} 
              className="h-8 text-xs cursor-pointer"
            >
              Cancel
            </Button>
            {(() => {
              const isEditMode = Boolean(formData?.id || (variant?.sku && variant.sku === formData?.sku));
              return (
                <Button 
                  type="button" 
                  size="sm" 
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!formData) return;

                    const hasSizeMatrix = sizeEntries.length > 0;
                    const baseStock = hasSizeMatrix
                      ? sumSizeStocks(sizeEntries) + unsizedStock
                      : (formData.stock !== undefined && formData.stock !== null && !isNaN(Number(formData.stock)) ? Math.max(0, Number(formData.stock)) : 0);
                    const stockCalc = !hasSizeMatrix && stockAdjustment.trim() ? calculateAdjustedStock(baseStock, stockAdjustment) : { finalStock: baseStock, isValid: true };
                    if (!stockCalc.isValid) {
                      setStockError(stockCalc.error || 'Invalid stock calculation');
                      return;
                    }

                    // Strict validated payload to prevent database crash
                    const sanitizedVariant: VariantItem = {
                      ...formData,
                      id: formData.id ? Number(formData.id) : undefined,
                      sku: formData.sku?.trim() || `SKU-${Date.now().toString().slice(-4)}`,
                      barcode: formData.barcode?.trim() || '',
                      costPrice: sanitizePrice(formData.costPrice),
                      wholesalePrice: sanitizePrice(formData.wholesalePrice),
                      retailPrice: sanitizePrice(formData.retailPrice),
                      comparePrice: formData.comparePrice ? sanitizePrice(formData.comparePrice) : 0,
                      stock: Math.max(0, Number(stockCalc.finalStock) || 0),
                      unsizedStock: hasSizeMatrix ? unsizedStock : undefined,
                      sizeStockJson: hasSizeMatrix ? serializeSizeStockJson(sizeEntries) : null,
                      sizeStep,
                    };

                    onSave(sanitizedVariant);
                    onClose();
                  }} 
                  className={`h-8 text-xs gap-1.5 text-white cursor-pointer ${
                    isEditMode 
                      ? 'bg-blue-600 hover:bg-blue-700' 
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isEditMode ? (
                    <>
                      <RefreshCw className="size-3.5" /> Update Variant
                    </>
                  ) : (
                    <>
                      <Check className="size-3.5" /> Add Variant
                    </>
                  )}
                </Button>
              );
            })()}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};