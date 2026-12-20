/**
 * Shared Size-Wise Inventory, Even-Step Size Range, Per-Size Dynamic Pricing,
 * and Pack/Set Distribution Engine (Frontend).
 */

export interface SizeStockEntry {
  size: string;                   // e.g. "28", "30", "32", "34", "36", "38", "40"
  stock: number;                  // non-negative integer stock for this specific size
  wholesalePrice?: number | null; // optional per-size wholesale price override (null/undefined = inherit variant wholesalePrice)
  retailPrice?: number | null;    // optional per-size retail price override (null/undefined = inherit variant retailPrice)
  costPrice?: number | null;      // optional per-size cost price override (null/undefined = inherit variant costPrice)
}

export type SizeBreakdownMap = Record<string, number>;

export interface VariantPriceContext {
  wholesalePrice: number;
  retailPrice: number;
  costPrice?: number;
}

export interface PackBreakdownResult {
  breakdown: SizeBreakdownMap;
  totalQty: number;
  cappedSizes: string[];
}

/**
 * Expands a size label into an ordered list of individual sizes.
 * - Numeric hyphenated ranges ("28-40", "28 - 36"): expands strictly by step (default 2).
 * - Comma-separated values ("38, 40, 44" or "S, M, L, XL"): trims and returns each non-empty token.
 * - Single numeric/text size ("32" or "XL"): returns ["32"] or ["XL"].
 */
export function expandSizeRange(sizeLabel?: string | null, step = 2): string[] {
  const raw = String(sizeLabel ?? '').trim();
  if (!raw) return [];

  const safeStep = Number.isFinite(step) && step >= 1 ? Math.floor(step) : 2;

  const rangeMatch = raw.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start && (end - start) <= 200) {
      const sizes: string[] = [];
      for (let s = start; s <= end; s += safeStep) {
        sizes.push(String(s));
      }
      return sizes;
    }
  }

  if (raw.includes(',')) {
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  return [raw];
}

/**
 * Sorts size strings naturally (numeric sizes ascending first, then alpha sizes).
 */
export function sortSizeLabels(sizes: string[]): string[] {
  const alphaOrder: Record<string, number> = {
    XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, '2XL': 6, '3XL': 7, '4XL': 8, '5XL': 9,
  };
  return [...sizes].sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    if (Number.isFinite(na)) return -1;
    if (Number.isFinite(nb)) return 1;
    const oa = alphaOrder[a.toUpperCase()];
    const ob = alphaOrder[b.toUpperCase()];
    if (oa !== undefined && ob !== undefined) return oa - ob;
    return a.localeCompare(b);
  });
}

/**
 * Safely parses `ProductVariant.sizeStockJson` into normalized `SizeStockEntry[]`.
 */
export function parseSizeStockJson(raw?: string | null): SizeStockEntry[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized: SizeStockEntry[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const size = String(item.size ?? '').trim();
      if (!size || seen.has(size)) continue;
      seen.add(size);
      const stockNum = Math.max(0, Math.floor(Number(item.stock) || 0));
      const sanitizePrice = (v: unknown): number | null => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : null;
      };
      normalized.push({
        size,
        stock: stockNum,
        wholesalePrice: sanitizePrice(item.wholesalePrice),
        retailPrice: sanitizePrice(item.retailPrice),
        costPrice: sanitizePrice(item.costPrice),
      });
    }
    return normalized;
  } catch {
    return [];
  }
}

/**
 * Serializes `SizeStockEntry[]` cleanly, or returns `null` if empty.
 */
export function serializeSizeStockJson(entries: SizeStockEntry[]): string | null {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const cleaned = entries
    .map((e) => ({
      size: String(e.size ?? '').trim(),
      stock: Math.max(0, Math.floor(Number(e.stock) || 0)),
      wholesalePrice: e.wholesalePrice && Number(e.wholesalePrice) > 0 ? Number(e.wholesalePrice) : null,
      retailPrice: e.retailPrice && Number(e.retailPrice) > 0 ? Number(e.retailPrice) : null,
      costPrice: e.costPrice && Number(e.costPrice) > 0 ? Number(e.costPrice) : null,
    }))
    .filter((e) => e.size.length > 0);
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

/**
 * Safely parses `sizeBreakdownJson` into a normalized `{ [size]: positiveInt }` map.
 */
export function parseSizeBreakdownJson(raw?: string | SizeBreakdownMap | null): SizeBreakdownMap {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: SizeBreakdownMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const size = String(k).trim();
      const qty = Math.floor(Number(v) || 0);
      if (size && qty > 0) {
        out[size] = qty;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Serializes a `SizeBreakdownMap` (keeping only positive integer quantities), or returns `null` if empty.
 */
export function serializeSizeBreakdownJson(map?: SizeBreakdownMap | null): string | null {
  if (!map || typeof map !== 'object') return null;
  const cleaned: SizeBreakdownMap = {};
  for (const size of sortSizeLabels(Object.keys(map))) {
    const qty = Math.floor(Number(map[size]) || 0);
    if (size.trim() && qty > 0) {
      cleaned[size.trim()] = qty;
    }
  }
  return Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : null;
}

/**
 * Computes total stock across all `SizeStockEntry` items.
 */
export function sumSizeStocks(entries: SizeStockEntry[]): number {
  return entries.reduce((sum, e) => sum + Math.max(0, Math.floor(Number(e.stock) || 0)), 0);
}

/**
 * Computes total quantity across a `SizeBreakdownMap`.
 */
export function sumSizeBreakdown(map?: SizeBreakdownMap | null): number {
  if (!map) return 0;
  return Object.values(map).reduce((sum, q) => sum + Math.max(0, Math.floor(Number(q) || 0)), 0);
}

/**
 * Resolves the effective unit price for a specific size entry and tier,
 * falling back to the variant's base price when no override (> 0) is set.
 */
export function resolveEffectiveSizePrice(
  entry: SizeStockEntry | undefined,
  variant: VariantPriceContext,
  tier: 'WHOLESALE' | 'RETAIL'
): number {
  if (tier === 'WHOLESALE') {
    if (entry?.wholesalePrice && Number(entry.wholesalePrice) > 0) {
      return Number(entry.wholesalePrice);
    }
    return Number(variant.wholesalePrice) || 0;
  }
  if (entry?.retailPrice && Number(entry.retailPrice) > 0) {
    return Number(entry.retailPrice);
  }
  return Number(variant.retailPrice) || 0;
}

/**
 * Returns the min/max price range across all sizes of a variant for the given tier.
 */
export function getVariantPriceRange(
  entries: SizeStockEntry[],
  variant: VariantPriceContext,
  tier: 'WHOLESALE' | 'RETAIL'
): { min: number; max: number; hasCustomPrices: boolean } {
  const basePrice = tier === 'WHOLESALE' ? Number(variant.wholesalePrice) || 0 : Number(variant.retailPrice) || 0;
  if (!entries.length) {
    return { min: basePrice, max: basePrice, hasCustomPrices: false };
  }
  const prices = entries.map((e) => resolveEffectiveSizePrice(e, variant, tier));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const hasCustomPrices = entries.some((e) =>
    tier === 'WHOLESALE'
      ? e.wholesalePrice !== null && e.wholesalePrice !== undefined && Number(e.wholesalePrice) > 0
      : e.retailPrice !== null && e.retailPrice !== undefined && Number(e.retailPrice) > 0
  );
  return { min, max, hasCustomPrices };
}

/**
 * Sorts `SizeStockEntry[]` in ascending natural size order (numeric ascending first,
 * then standard apparel order XS, S, M, L, XL, XXL, ...).
 */
export function sortSizeStockEntries(entries: SizeStockEntry[]): SizeStockEntry[] {
  const orderedLabels = sortSizeLabels(entries.map((e) => e.size));
  const bySize = new Map(entries.map((e) => [e.size, e]));
  return orderedLabels.map((sz) => bySize.get(sz)!).filter(Boolean);
}

/**
 * Maximum number of smallest sizes included in standard wholesale Full Set (25) / Half Set (15) packs.
 */
export const STANDARD_PACK_SIZE_LIMIT = 5;

/**
 * Selects up to `maxSizes` (default 5) smallest sizes from `entries` in ascending order.
 * Larger sizes beyond the first 5 (e.g. 38, 40) are excluded so standard packs default them to 0.
 */
export function getStandardPackSizeSet(
  entries: SizeStockEntry[],
  maxSizes = STANDARD_PACK_SIZE_LIMIT
): Set<string> {
  const sorted = sortSizeStockEntries(entries);
  const limit = Math.max(0, Math.floor(Number(maxSizes) || 0));
  return new Set(sorted.slice(0, limit).map((e) => e.size));
}

/**
 * Builds a uniform pack breakdown (e.g. Full Set = 5/size, Half Set = 3/size).
 * Caps each size at `entry.stock` when `!isReturnMode`; never caps when `isReturnMode === true`.
 * When `allowedSizes` is provided, only sizes in that set are populated (others remain 0/omitted).
 */
export function buildPackBreakdown(
  entries: SizeStockEntry[],
  perSizeQty: number,
  isReturnMode = false,
  allowedSizes?: Set<string>
): PackBreakdownResult {
  const qty = Math.max(0, Math.floor(Number(perSizeQty) || 0));
  const breakdown: SizeBreakdownMap = {};
  const cappedSizes: string[] = [];

  for (const entry of entries) {
    if (qty <= 0) continue;
    if (allowedSizes && !allowedSizes.has(entry.size)) continue;
    if (!isReturnMode && qty > entry.stock) {
      if (entry.stock > 0) {
        breakdown[entry.size] = entry.stock;
      }
      cappedSizes.push(entry.size);
    } else {
      breakdown[entry.size] = qty;
    }
  }

  return {
    breakdown,
    totalQty: sumSizeBreakdown(breakdown),
    cappedSizes,
  };
}

/**
 * Evenly distributes a target total quantity across sizes (e.g. 25 across 5 sizes -> 5 each).
 * When `!isReturnMode`, respects per-size `entry.stock` caps and redistributes remainder if possible.
 */
export function distributeTotalAcrossSizes(
  entries: SizeStockEntry[],
  targetTotal: number,
  isReturnMode = false
): PackBreakdownResult {
  const total = Math.max(0, Math.floor(Number(targetTotal) || 0));
  const breakdown: SizeBreakdownMap = {};
  const cappedSizes: string[] = [];
  if (total === 0 || entries.length === 0) {
    return { breakdown, totalQty: 0, cappedSizes };
  }

  const n = entries.length;
  const baseEach = Math.floor(total / n);
  let remainder = total % n;

  for (const entry of entries) {
    let desired = baseEach + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder--;
    if (!isReturnMode && desired > entry.stock) {
      desired = entry.stock;
      cappedSizes.push(entry.size);
    }
    if (desired > 0) {
      breakdown[entry.size] = desired;
    }
  }

  let allocated = sumSizeBreakdown(breakdown);
  if (!isReturnMode && allocated < total) {
    let remainingToPlace = total - allocated;
    for (const entry of entries) {
      if (remainingToPlace <= 0) break;
      const current = breakdown[entry.size] || 0;
      const spare = Math.max(0, entry.stock - current);
      if (spare > 0) {
        const add = Math.min(spare, remainingToPlace);
        breakdown[entry.size] = current + add;
        remainingToPlace -= add;
      }
    }
  }

  allocated = sumSizeBreakdown(breakdown);
  return {
    breakdown,
    totalQty: allocated,
    cappedSizes: Array.from(new Set(cappedSizes)),
  };
}

/**
 * Formats a SizeBreakdownMap as a compact string: "28:5, 30:5, 32:5, 34:5, 36:5" or "28(5), 30(5)".
 */
export function formatSizeBreakdownCompact(map?: SizeBreakdownMap | null, parensStyle = false): string {
  if (!map) return '';
  const keys = sortSizeLabels(Object.keys(map)).filter((k) => (map[k] || 0) > 0);
  if (keys.length === 0) return '';
  return keys
    .map((k) => (parensStyle ? `${k}(${map[k]})` : `${k}:${map[k]}`))
    .join(', ');
}

/**
 * Splits comma-separated or slash-separated color strings (e.g. "Blue, BEIGE, Charcoal Gray")
 * into clean, deduplicated Title-Case individual color names.
 */
export function expandColorList(rawColor?: string | null): string[] {
  const raw = String(rawColor ?? '').trim();
  if (!raw) return [];

  const tokens = raw
    .split(/[,/]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const token of tokens) {
    const titleCased = token
      .split(/\s+/)
      .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
      .join(' ');
    const key = titleCased.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(titleCased);
    }
  }

  return result;
}

/**
 * Maps common denim & apparel color names to clean CSS hex swatch colors.
 */
export function resolveColorHex(colorName?: string | null): string {
  const c = String(colorName ?? '').trim().toLowerCase();
  if (!c) return '#a1a1aa';
  if (c.includes('jet black') || c === 'black') return '#18181b';
  if (c.includes('white') || c.includes('ivory') || c.includes('cream')) return '#ffffff';
  if (c.includes('sky blue') || c.includes('light blue') || c.includes('ice')) return '#60a5fa';
  if (c.includes('dark blue') || c.includes('indigo')) return '#1e3a8a';
  if (c.includes('navy')) return '#0f172a';
  if (c.includes('blue') || c.includes('denim')) return '#1d4ed8';
  if (c.includes('beige') || c.includes('sand') || c.includes('oat')) return '#d6c3a5';
  if (c.includes('khaki') || c.includes('tan') || c.includes('camel')) return '#c2a67d';
  if (c.includes('charcoal')) return '#374151';
  if (c.includes('ash') || c.includes('silver')) return '#9ca3af';
  if (c.includes('grey') || c.includes('gray')) return '#6b7280';
  if (c.includes('olive')) return '#556b2f';
  if (c.includes('green') || c.includes('emerald')) return '#15803d';
  if (c.includes('maroon') || c.includes('burgundy') || c.includes('wine')) return '#7f1d1d';
  if (c.includes('red')) return '#dc2626';
  if (c.includes('brown') || c.includes('coffee') || c.includes('chocolate')) return '#78350f';
  if (c.includes('yellow') || c.includes('mustard')) return '#ca8a04';
  if (c.includes('pink') || c.includes('rose')) return '#ec4899';
  return '#a1a1aa';
}

/**
 * Computes remaining unsynced per-size quantities:
 * `remaining[sz] = Math.max(0, (cut[sz] || 0) - (synced[sz] || 0))`.
 */
export function computeRemainingSizeBreakdown(
  cutBreakdown?: SizeBreakdownMap | null,
  syncedBreakdown?: SizeBreakdownMap | null
): SizeBreakdownMap {
  const cut = parseSizeBreakdownJson(cutBreakdown);
  const synced = parseSizeBreakdownJson(syncedBreakdown);
  const out: SizeBreakdownMap = {};
  for (const sz of sortSizeLabels(Object.keys(cut))) {
    const rem = Math.max(0, (cut[sz] || 0) - (synced[sz] || 0));
    if (rem > 0) {
      out[sz] = rem;
    }
  }
  return out;
}

/**
 * Proportionally distributes `targetQty` across `remainingSizes` using
 * largest-remainder integer rounding so the resulting sum equals `targetQty` exactly.
 */
export function distributeProportionalSizes(
  remainingSizes: SizeBreakdownMap,
  targetQty: number
): SizeBreakdownMap {
  const totalTarget = Math.max(0, Math.floor(Number(targetQty) || 0));
  const keys = sortSizeLabels(Object.keys(remainingSizes)).filter((k) => (remainingSizes[k] || 0) > 0);
  if (totalTarget === 0 || keys.length === 0) return {};

  const totalRemaining = keys.reduce((s, k) => s + (remainingSizes[k] || 0), 0);
  if (totalRemaining <= 0) return {};

  const exactShares = keys.map((sz) => {
    const exact = (totalTarget * (remainingSizes[sz] || 0)) / totalRemaining;
    const floored = Math.floor(exact);
    return { sz, floored, remainder: exact - floored };
  });

  const allocated = exactShares.reduce((s, x) => s + x.floored, 0);
  let leftover = totalTarget - allocated;

  const byRemainder = [...exactShares].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < byRemainder.length && leftover > 0; i++) {
    byRemainder[i].floored += 1;
    leftover -= 1;
  }

  const out: SizeBreakdownMap = {};
  for (const item of exactShares) {
    if (item.floored > 0) {
      out[item.sz] = item.floored;
    }
  }
  return out;
}

/**
 * Evenly splits a total piece count across an ordered list of size labels.
 */
export function splitTotalAcrossSizes(sizes: string[], targetTotal: number): SizeBreakdownMap {
  const total = Math.max(0, Math.floor(Number(targetTotal) || 0));
  if (total === 0 || sizes.length === 0) return {};
  const base = Math.floor(total / sizes.length);
  let rem = total % sizes.length;
  const out: SizeBreakdownMap = {};
  for (const sz of sizes) {
    const qty = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem--;
    if (qty > 0) out[sz] = qty;
  }
  return out;
}

/**
 * Computes the General / Unsized bulk stock on a ProductVariant:
 * `unsizedStock = Math.max(0, Math.round(Number(totalStock || 0)) - sumSizeStocks(entries))`.
 */
export function getUnsizedStock(totalStock: number, entries: SizeStockEntry[]): number {
  return Math.max(0, Math.round(Number(totalStock || 0)) - sumSizeStocks(entries));
}

/**
 * Merges incoming size-tracked stock into `existingEntries` WITHOUT ever auto-distributing
 * existing unsized bulk stock into fake per-size numbers.
 */
export function mergeIncomingSizeStock(
  existingEntries: SizeStockEntry[],
  incomingBreakdown: SizeBreakdownMap,
  sizeLabel?: string | null,
  sizeStep = 2
): SizeStockEntry[] {
  const cleanedIncoming = parseSizeBreakdownJson(incomingBreakdown);
  const incomingKeys = Object.keys(cleanedIncoming);
  if (incomingKeys.length === 0) {
    return existingEntries.map((e) => ({ ...e }));
  }

  let next: SizeStockEntry[];
  if (existingEntries.length > 0) {
    next = existingEntries.map((e) => ({ ...e }));
  } else {
    const baseSizes = expandSizeRange(sizeLabel, sizeStep);
    const allInitSizes = sortSizeLabels(Array.from(new Set([...baseSizes, ...incomingKeys])));
    next = allInitSizes.map((sz) => ({
      size: sz,
      stock: 0,
      wholesalePrice: null,
      retailPrice: null,
      costPrice: null,
    }));
  }

  const bySize = new Map(next.map((e) => [e.size, e]));
  for (const sz of incomingKeys) {
    const add = cleanedIncoming[sz] || 0;
    if (add <= 0) continue;
    const target = bySize.get(sz);
    if (target) {
      target.stock += add;
    } else {
      const created: SizeStockEntry = {
        size: sz,
        stock: add,
        wholesalePrice: null,
        retailPrice: null,
        costPrice: null,
      };
      next.push(created);
      bySize.set(sz, created);
    }
  }

  const orderedSizes = sortSizeLabels(next.map((e) => e.size));
  return orderedSizes.map((sz) => bySize.get(sz)!);
}
