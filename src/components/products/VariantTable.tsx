import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, ImageIcon, MoreVertical, Edit2, Copy } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { SizeCombobox } from './SizeCombobox';
import { ColorCombobox } from './ColorCombobox';
import { VariantModal } from './VariantModal';
import type { VariantItem } from '../../types/product';
import { resolveImageUrl, handleImageError } from '../../utils/imageUrl';
import { parseSizeStockJson, getUnsizedStock } from '../../utils/sizeMatrix';


interface VariantTableProps {
  variants: VariantItem[];
  onChange: (variants: VariantItem[]) => void;
  productName: string;
  availableSizes?: { id: number; name: string }[];
  availableColors?: { id: number; name: string; hexCode?: string | null }[];
  // Catalog gallery photos available for direct variant assignment
  catalogImages?: string[];
  onSizeCreated?: (newSize: { id: number; name: string }) => void;
  onColorCreated?: (newColor: { id: number; name: string; hexCode?: string | null }) => void;
  // Callback to handle direct Ctrl+V clipboard paste on this variant row
  onVariantPaste?: (variantKey: string, e: React.ClipboardEvent) => void;
  dark?: boolean;
}

export const VariantTable: React.FC<VariantTableProps> = ({
  variants,
  onChange,
  productName,
  availableSizes = [],
  availableColors = [],
  catalogImages = [],
  onSizeCreated = () => {},
  onColorCreated = () => {},
  onVariantPaste,
  dark = true,
}) => {
  // Cleaned up: Floating popover states removed as image selection is handled inside VariantModal

  // Dedicated Modal State for adding/editing variant records
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeModalVariant, setActiveModalVariant] = useState<VariantItem | null>(null);

  /**
   * Helper to lookup color hex code for dot/pill swatch
   */
  const getColorHex = (colorName: string) => {
    const match = availableColors.find(
      (c) => c.name.toLowerCase() === colorName.trim().toLowerCase()
    );
    return match?.hexCode || null;
  };

  /**
   * Open modal to create a fresh variant with auto-generated sequential SKU
   */
  const handleOpenAddModal = () => {
    const next = variants.length + 1;
    const cleanPrefix = (productName || 'PROD')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'PROD';
    const paddedIndex = String(next).padStart(4, '0');

    setActiveModalVariant({
      key: `var-${Date.now()}-${next}`,
      size: '',
      color: '',
      sku: `${cleanPrefix}-${paddedIndex}`,
      barcode: '',
      costPrice: 0,
      retailPrice: 0,
      wholesalePrice: 0,
      comparePrice: 0,
      stock: 0,
      imageUrl: '',
      imageUrls: [],
      imageIndexes: [],
    });
    setIsModalOpen(true);
  };

  /**
   * Duplicate existing variant with new sequential SKU and unique key
   */
  const duplicateVariant = (variant: VariantItem) => {
    const next = variants.length + 1;
    const cleanPrefix = (productName || 'PROD')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'PROD';
    const paddedIndex = String(next).padStart(4, '0');
    const duplicated: VariantItem = {
      ...variant,
      id: undefined,
      key: `var-${Date.now()}-${next}`,
      sku: `${cleanPrefix}-${paddedIndex}`,
    };
    onChange([...variants, duplicated]);
  };

  /**
   * Open modal to edit existing variant details
   */
  const handleOpenEditModal = (variant: VariantItem) => {
    setActiveModalVariant({ ...variant });
    setIsModalOpen(true);
  };

  /**
   * Save modal changes back to the main variants list (Checks both database ID and client Key)
   */
  const handleSaveModalVariant = (savedVariant: VariantItem) => {
    const existsIndex = variants.findIndex(v => 
      (savedVariant.id && v.id && Number(v.id) === Number(savedVariant.id)) || 
      (savedVariant.key && v.key && String(v.key) === String(savedVariant.key))
    );

    let nextVariants: VariantItem[];

    if (existsIndex > -1) {
      nextVariants = variants.map((item, idx) => {
        if (idx === existsIndex) {
          return {
            ...item,
            ...savedVariant,
            id: savedVariant.id ? Number(savedVariant.id) : item.id,
          };
        }
        return item;
      });
    } else {
      nextVariants = [...variants, savedVariant];
    }

    // Trigger parent form update with fresh immutable array
    onChange(nextVariants);
    setIsModalOpen(false);
  };

  const removeVariant = (key: string) => {
    if (variants.length <= 1) return;
    onChange(variants.filter(v => v.key !== key));
  };

  const updateField = (key: string, field: keyof VariantItem, value: any) => {
    onChange(variants.map(v => (v.key === key ? { ...v, [field]: value } : v)));
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.select();
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-zinc-800 p-3 sm:p-4 bg-slate-50/50 dark:bg-zinc-950/40">
      <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-zinc-800">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Variant &amp; Multi-Price Matrix</h4>
          <p className="text-[10px] text-slate-500 dark:text-zinc-400">Configure Barcodes, Retail (POS) and Wholesale pricing</p>
        </div>
        {/* Opens VariantModal to input new variant details cleanly */}
        <Button 
          size="sm" 
          type="button" 
          onClick={handleOpenAddModal} 
          className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
        >
          <Plus className="size-3.5" /> Add Variant
        </Button>
      </div>

      {/* ── Mobile / Tablet Adaptive Variant Card Layout (< 1024px) ── */}
      <div className="block lg:hidden space-y-3">
        {variants.length === 0 ? (
          <div className="p-6 text-center text-slate-400 text-xs rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            No variants added yet. Click <span className="font-semibold text-emerald-600">+ Add Variant</span> to configure options.
          </div>
        ) : (
          variants.map((v, index) => {
            const displayImg = (v.imageUrls && v.imageUrls[0]) || v.imageUrl;
            const resolvedPhoto = displayImg ? resolveImageUrl(displayImg) : null;

            return (
              <div
                key={v.key}
                className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 sm:p-3.5 shadow-xs space-y-3 transition-shadow hover:shadow-sm"
              >
                {/* Card Header: Index, Photo thumbnail, Size chip, Color dot/pill, Action buttons */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-bold text-slate-400 shrink-0">#{index + 1}</span>

                    {/* Photo Thumbnail */}
                    <div
                      onClick={() => handleOpenEditModal(v)}
                      className="size-9 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 overflow-hidden flex items-center justify-center shrink-0 cursor-pointer hover:border-emerald-500 transition-colors"
                      title="Edit variant photo & details"
                    >
                      {resolvedPhoto ? (
                        <img
                          src={resolvedPhoto}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={handleImageError}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="size-4 text-slate-400" />
                      )}
                    </div>

                    {/* Size Chip & Color Pill */}
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {v.size ? (
                        v.size.split(',').map((s, sIdx) => (
                          <span
                            key={sIdx}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[11px] font-mono font-bold text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700"
                          >
                            {s.trim()}
                          </span>
                        ))
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[10px] text-slate-400 font-medium">
                          No Size
                        </span>
                      )}

                      {v.color ? (
                        v.color.split(',').map((c, cIdx) => {
                          const hex = getColorHex(c);
                          return (
                            <span
                              key={cIdx}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[11px] font-semibold text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700"
                            >
                              {hex && (
                                <span
                                  className="size-2 rounded-full border border-black/10 shrink-0"
                                  style={{ backgroundColor: hex }}
                                />
                              )}
                              {c.trim()}
                            </span>
                          );
                        })
                      ) : (
                        <span className="text-[10px] text-slate-400">No Color</span>
                      )}
                    </div>
                  </div>

                  {/* Quick Action Touch Targets: Edit, Duplicate, Delete */}
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenEditModal(v)}
                      className="size-8 p-0 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-emerald-600 cursor-pointer"
                      title="Edit variant details"
                    >
                      <Edit2 className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => duplicateVariant(v)}
                      className="size-8 p-0 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-blue-600 cursor-pointer"
                      title="Duplicate variant"
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeVariant(v.key)}
                      disabled={variants.length <= 1}
                      className="size-8 p-0 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                      title="Delete variant"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Stacking Inputs using responsive flex/grid: grid grid-cols-2 gap-2.5 */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      SKU
                    </label>
                    <Input
                      value={v.sku || ''}
                      onChange={(e) => updateField(v.key, 'sku', e.target.value)}
                      onFocus={handleFocus}
                      placeholder="SKU"
                      className="h-9 text-xs font-mono bg-slate-50/50 dark:bg-zinc-950/50"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Barcode
                    </label>
                    <Input
                      value={v.barcode || ''}
                      onChange={(e) => updateField(v.key, 'barcode', e.target.value)}
                      onFocus={handleFocus}
                      placeholder="Barcode"
                      className="h-9 text-xs font-mono bg-slate-50/50 dark:bg-zinc-950/50"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Wholesale Price (Rs.)
                    </label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={v.wholesalePrice ?? 0}
                      onChange={(e) => updateField(v.key, 'wholesalePrice', Number(e.target.value) || 0)}
                      onFocus={handleFocus}
                      placeholder="0.00"
                      className="h-9 text-xs font-mono font-bold text-amber-600 dark:text-amber-400 bg-amber-50/30 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Retail Price (Rs.)
                    </label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={v.retailPrice ?? 0}
                      onChange={(e) => updateField(v.key, 'retailPrice', Number(e.target.value) || 0)}
                      onFocus={handleFocus}
                      placeholder="0.00"
                      className="h-9 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50"
                    />
                  </div>
                </div>

                {/* Card Footer: Cost & Warehouse Stock info */}
                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-slate-500 dark:text-zinc-400 font-mono">
                    Cost: <strong className={
                      (Number(v.wholesalePrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.wholesalePrice || 0)) ||
                      (Number(v.retailPrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.retailPrice || 0))
                        ? "text-amber-600 dark:text-amber-400 font-bold"
                        : "text-slate-700 dark:text-zinc-300"
                    }>
                      {((Number(v.wholesalePrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.wholesalePrice || 0)) ||
                        (Number(v.retailPrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.retailPrice || 0))) && '⚠️ '}
                      Rs. {Number(v.costPrice || 0).toLocaleString()}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 dark:text-zinc-400">Stock:</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                        (v.stock || 0) > 0
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                      }`}
                    >
                      {v.stock || 0}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ── Desktop Viewport (>= 1024px) Standard Tabular Matrix ── */}
      <div className="hidden lg:block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] uppercase font-semibold text-slate-500 dark:text-zinc-400 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50">
              <th className="p-2 text-center w-8">#</th>
              <th className="p-2 text-center w-12">Photo</th>
              <th className="p-2 text-left">Variant (Click to Edit)</th>
              <th className="p-2 text-left">SKU</th>
              <th className="p-2 text-left">Barcode</th>
              <th className="p-2 text-right">Cost (Rs)</th>
              <th className="p-2 text-right">Wholesale (Rs)</th>
              <th className="p-2 text-right">Retail (Rs)</th>
              <th className="p-2 text-center">Stock</th>
              <th className="p-2 text-center w-14">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
            {variants.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-5 text-center text-slate-400 text-xs">
                  No variants added yet. Click <span className="font-semibold text-emerald-600">+ Add Variant</span> to configure options.
                </td>
              </tr>
            ) : (
              variants.map((v, index) => {
                const displayImg = (v.imageUrls && v.imageUrls[0]) || v.imageUrl;
                const resolvedPhoto = displayImg ? resolveImageUrl(displayImg) : null;

                return (
                  <tr key={v.key} className="hover:bg-slate-50/80 dark:hover:bg-zinc-900/40 transition-colors">
                    {/* Index */}
                    <td className="p-2 text-center font-mono text-[11px] font-bold text-slate-400">
                      #{index + 1}
                    </td>

                    {/* Photo Preview */}
                    <td className="p-2 text-center">
                      <div 
                        onClick={() => handleOpenEditModal(v)}
                        className="size-8 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 overflow-hidden flex items-center justify-center mx-auto cursor-pointer hover:border-emerald-500 transition-colors"
                      >
                        {resolvedPhoto ? (
                          <img 
                            src={resolvedPhoto} 
                            alt="" 
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={handleImageError}
                            className="w-full h-full object-cover" 
                          />
                        ) : (
                          <ImageIcon className="size-3.5 text-slate-400" />
                        )}
                      </div>
                    </td>

                    {/* Variant Name Badges (Clicking triggers Edit Modal) */}
                    <td className="p-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(v)}
                        className="font-bold text-slate-800 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 flex flex-wrap items-center gap-1 transition-colors group cursor-pointer text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {v.size ? (
                            v.size.split(',').map((s, sIdx) => (
                              <span key={sIdx} className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[10.5px] font-mono font-medium border border-slate-200/60 dark:border-zinc-700/60">
                                {s.trim()}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 text-[10px]">No Size</span>
                          )}
                        </div>
                        <span className="text-slate-300 dark:text-zinc-600">/</span>
                        <div className="flex flex-wrap items-center gap-1">
                          {v.color ? (
                            v.color.split(',').map((c, cIdx) => (
                              <span key={cIdx} className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[10.5px] font-medium border border-slate-200/60 dark:border-zinc-700/60">
                                {c.trim()}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 text-[10px]">No Color</span>
                          )}
                        </div>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 opacity-0 group-hover:opacity-100 transition-opacity ml-1">
                          (Edit)
                        </span>
                      </button>
                    </td>

                    {/* SKU */}
                    <td className="p-2 font-mono text-[11px] text-slate-600 dark:text-zinc-300">
                      {v.sku || '-'}
                    </td>

                    {/* Barcode */}
                    <td className="p-2 font-mono text-[11px] text-slate-500">
                      {v.barcode || '-'}
                    </td>

                    {/* Cost Price */}
                    <td className={`p-2 text-right font-mono ${
                      (Number(v.wholesalePrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.wholesalePrice || 0)) ||
                      (Number(v.retailPrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.retailPrice || 0))
                        ? 'text-amber-600 dark:text-amber-400 font-bold bg-amber-50/50 dark:bg-amber-950/20'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}>
                      {((Number(v.wholesalePrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.wholesalePrice || 0)) ||
                        (Number(v.retailPrice || 0) > 0 && Number(v.costPrice || 0) > Number(v.retailPrice || 0))) && (
                        <span title="Warning: Cost exceeds selling price — check for typo" className="mr-1 inline-block">⚠️</span>
                      )}
                      Rs. {Number(v.costPrice || 0).toLocaleString()}
                    </td>

                    {/* Wholesale Price */}
                    <td className="p-2 text-right font-semibold text-amber-600 dark:text-amber-400 font-mono">
                      Rs. {Number(v.wholesalePrice || 0).toLocaleString()}
                    </td>

                    {/* Retail Price */}
                    <td className="p-2 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                      Rs. {Number(v.retailPrice || 0).toLocaleString()}
                    </td>

                    {/* Stock & Size-Wise Pills */}
                    <td className="p-2 text-center">
                      {(() => {
                        const sizeEntries = parseSizeStockJson(v.sizeStockJson);
                        const hasMultiPrice = sizeEntries.some(
                          (e) =>
                            (e.wholesalePrice !== null && e.wholesalePrice !== undefined && e.wholesalePrice > 0) ||
                            (e.retailPrice !== null && e.retailPrice !== undefined && e.retailPrice > 0)
                        );
                        return (
                          <div className="flex flex-col items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                              (v.stock || 0) > 0 
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400' 
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                            }`}>
                              {v.stock || 0}
                            </span>
                            {sizeEntries.length > 0 && (() => {
                              const unsized = getUnsizedStock(v.stock || 0, sizeEntries);
                              return (
                                <div className="flex flex-wrap justify-center gap-0.5 max-w-[180px]">
                                  {sizeEntries.map((se) => (
                                    <span
                                      key={se.size}
                                      className={`px-1 py-0 rounded text-[9px] font-mono border ${
                                        se.stock > 0
                                          ? 'bg-emerald-50/70 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50'
                                          : 'bg-rose-50/70 text-rose-600 border-rose-200/70 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/50'
                                      }`}
                                    >
                                      {se.size}:{se.stock}
                                    </span>
                                  ))}
                                  {unsized > 0 && (
                                    <span className="px-1 py-0 rounded text-[9px] font-mono font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60">
                                      +{unsized} Unsized
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                            {hasMultiPrice && (
                              <span className="px-1.5 py-0 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 text-[9px] font-semibold">
                                Multi-Price
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Action Column with Shadcn 3-Dots Dropdown Menu */}
                    <td className="p-2 text-center">
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <Button 
                            type="button"
                            variant="ghost" 
                            size="sm" 
                            className="size-7 p-0 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer"
                          >
                            <MoreVertical className="size-4" />
                            <span className="sr-only">Actions</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-36 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xl rounded-xl p-1 z-50">
                          <DropdownMenuItem
                            onClick={() => handleOpenEditModal(v)}
                            className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium cursor-pointer rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200"
                          >
                            <Edit2 className="size-3.5 text-slate-500" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => duplicateVariant(v)}
                            className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium cursor-pointer rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200"
                          >
                            <Copy className="size-3.5 text-slate-500" />
                            Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => removeVariant(v.key)}
                            disabled={variants.length <= 1}
                            className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium cursor-pointer rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400"
                          >
                            <Trash2 className="size-3.5" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Render the Dedicated Variant Modal Dialog */}
      <VariantModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveModalVariant}
        variant={activeModalVariant}
        availableSizes={availableSizes}
        availableColors={availableColors}
        catalogImages={catalogImages}
        onSizeCreated={onSizeCreated}
        onColorCreated={onColorCreated}
        dark={dark}
      />
    </div>
  );
};