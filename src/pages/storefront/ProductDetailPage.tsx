import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { get } from '../../lib/api';
import type { ProductItem, ProductVariant } from '../../types/product';
import { formatCurrency, getProductImageUrl, FALLBACK_IMAGE, handleImageError } from '../../lib/utils';
import { openProductWhatsAppInquiry } from '../../utils/whatsapp';
import {
  type SizeStockEntry,
  parseSizeStockJson,
  expandSizeRange,
  resolveEffectiveSizePrice,
  sortSizeLabels,
  expandColorList,
  resolveColorHex,
  getUnsizedStock,
} from '../../utils/sizeMatrix';
import { useAuth } from '../../contexts/AuthContext';
import { usePriceTier } from '../../utils/priceTier';
import { StorefrontProductCard } from '../../components/storefront/StorefrontProductCard';
import { ShareProductModal } from '../../components/storefront/ShareProductModal';
import { toast } from 'react-toastify';
import {
  ChevronRight,
  ChevronLeft,
  MessageSquare,
  Share2,
  Check,
  ShieldCheck,
  Scissors,
  Truck,
  RotateCcw,
  Sparkles,
  Loader2,
  Layers,
  ArrowLeft,
  ShoppingBag,
  Building2,
  Tag,
  Copy,
  ZoomIn,
  ZoomOut,
  X,
  Plus,
  Trash2,
} from 'lucide-react';

export interface StorefrontOrderItem {
  id: string; // `${color}__${size}`
  color: string;
  size: string;
  qty: number;
  unitPrice: number;
  availStock: number;
  hasCustomSizeStock: boolean;
  variantId?: number;
}

export const ProductDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [product, setProduct] = useState<ProductItem | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Gallery & Interactive Zoom Lightbox state
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Desktop Daraz/Amazon-Style Hover Auto-Zoom (Magnifier) State
  const [isHoverZoomed, setIsHoverZoomed] = useState(false);
  const [hoverZoomOrigin, setHoverZoomOrigin] = useState({ x: 50, y: 50 });

  // Single-pick variant selection + explicit "+ Add to List" order items builder
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [orderItems, setOrderItems] = useState<StorefrontOrderItem[]>([]);
  const [qtyValue, setQtyValue] = useState<string>('1');
  const effectiveQty = useMemo(() => Math.max(1, parseInt(qtyValue, 10) || 1), [qtyValue]);

  // Robust Mobile-safe Quantity Handlers
  const handleQtyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '') {
      setQtyValue('');
      return;
    }
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      setQtyValue(String(parsed));
    }
  };

  const handleQtyBlur = () => {
    const parsed = parseInt(qtyValue, 10);
    if (isNaN(parsed) || parsed < 1) {
      setQtyValue('1');
    } else {
      setQtyValue(String(parsed));
    }
  };

  const handleDecrement = () => {
    const cur = parseInt(qtyValue, 10) || 1;
    setQtyValue(String(Math.max(1, cur - 1)));
  };

  const handleIncrement = () => {
    const cur = parseInt(qtyValue, 10) || 1;
    setQtyValue(String(cur + 1));
  };

  // Sharing & feedback
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // ── Pricing Tier Mode Enforcement with Global Persistence ──
  const { isWholesale: isWholesaleMode, appendTier } = usePriceTier();

  // 1. Fetch Product by ID or slug
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    const fetchProduct = async () => {
      try {
        const data = await get<ProductItem>(`/products/${id}`);
        if (data && data.id) {
          setProduct(data);
          // Set initial variant selections (expand individual color & individual size cleanly)
          if (Array.isArray(data.variants) && data.variants.length > 0) {
            const first = data.variants[0];
            const entries = parseSizeStockJson(first.sizeStockJson);
            let initialSz = first.size || '';
            if (entries.length > 0) {
              const firstInStock = entries.find((e) => e.stock > 0) || entries[0];
              initialSz = firstInStock.size;
            } else {
              const expanded = expandSizeRange(first.size, first.sizeStep ?? 2);
              initialSz = expanded[0] || first.size || '';
            }
            const expandedColors = expandColorList(first.color);
            const initialClr = expandedColors[0] || first.color || 'Original';
            setSelectedColor(initialClr);
            setSelectedSize(initialSz);
            setOrderItems([]);
          }
        } else {
          setError('Product not found or currently unavailable.');
        }
      } catch (err: any) {
        console.error('Failed to fetch product:', err);
        setError('Failed to load product details.');
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [id]);

  // 2. Fetch Catalog for Related Products
  useEffect(() => {
    if (!product) return;
    const fetchRelated = async () => {
      try {
        const all = await get<ProductItem[]>('/products');
        if (Array.isArray(all)) {
          // Exclude current product, prioritize same category
          const filtered = all
            .filter((p) => p.id !== product.id)
            .sort((a, b) => {
              const aSameCat = a.categoryId === product.categoryId ? -1 : 1;
              const bSameCat = b.categoryId === product.categoryId ? -1 : 1;
              return aSameCat - bSameCat;
            })
            .slice(0, 8);
          setRelatedProducts(filtered);
        }
      } catch {
        // Silent fallback
      }
    };
    fetchRelated();
  }, [product?.id, product?.categoryId]);

  // Aggregate all gallery images
  const galleryImages = useMemo(() => {
    if (!product) return [FALLBACK_IMAGE];
    const urls: string[] = [];
    const seen = new Set<string>();

    const addImg = (rawUrl?: string | null) => {
      if (!rawUrl) return;
      const resolved = getProductImageUrl(rawUrl);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        urls.push(resolved);
      }
    };

    // 1. Product Images relation
    if (Array.isArray(product.images) && product.images.length > 0) {
      product.images.forEach((img) => addImg(img.imageUrl));
    }

    // 2. Variants custom images
    if (Array.isArray(product.variants)) {
      product.variants.forEach((v) => addImg(v.imageUrl));
    }

    // 3. Fallback product image field
    if (product.image) addImg(product.image);

    return urls.length > 0 ? urls : [FALLBACK_IMAGE];
  }, [product]);

  // Unique individual sizes & expanded individual colors (splitting comma/slash strings)
  const { availableSizes, availableColors, sizeStockSummaryMap } = useMemo(() => {
    if (!product?.variants) {
      return {
        availableSizes: [] as string[],
        availableColors: [] as string[],
        sizeStockSummaryMap: new Map<string, { stock: number; hasCustomStock: boolean }>(),
      };
    }
    const szs = new Set<string>();
    const clsMap = new Map<string, string>();
    const stockSummary = new Map<string, { stock: number; hasCustomStock: boolean }>();

    product.variants.forEach((v) => {
      expandColorList(v.color).forEach((c) => {
        if (!clsMap.has(c.toLowerCase())) clsMap.set(c.toLowerCase(), c);
      });
    });

    const colorScopedVariants = selectedColor
      ? product.variants.filter((v) => {
          const vColors = expandColorList(v.color).map((c) => c.toLowerCase());
          return vColors.length === 0 || vColors.includes(selectedColor.toLowerCase());
        })
      : product.variants;
    const variantsForSizes = colorScopedVariants.length > 0 ? colorScopedVariants : product.variants;

    variantsForSizes.forEach((v) => {
      const entries = parseSizeStockJson(v.sizeStockJson);
      if (entries.length > 0) {
        entries.forEach((e) => {
          szs.add(e.size);
          const prev = stockSummary.get(e.size);
          stockSummary.set(e.size, {
            stock: (prev?.stock || 0) + e.stock,
            hasCustomStock: true,
          });
        });
      } else {
        const expanded = expandSizeRange(v.size, v.sizeStep ?? 2);
        expanded.forEach((sz) => {
          szs.add(sz);
          const prev = stockSummary.get(sz);
          stockSummary.set(sz, {
            stock: (prev?.stock || 0) + (v.stock || 0),
            hasCustomStock: prev?.hasCustomStock || false,
          });
        });
      }
    });

    return {
      availableSizes: sortSizeLabels(Array.from(szs)),
      availableColors: Array.from(clsMap.values()),
      sizeStockSummaryMap: stockSummary,
    };
  }, [product, selectedColor]);

  /**
   * Resolves the best matching ProductVariant for a specific (color, size) pair.
   */
  const findVariantForColorAndSize = React.useCallback(
    (targetColor: string, targetSize: string): ProductVariant | undefined => {
      if (!product?.variants || product.variants.length === 0) return undefined;
      const variantSupportsSize = (v: ProductVariant, sz: string) => {
        if (!sz) return true;
        if (v.size === sz) return true;
        const entries = parseSizeStockJson(v.sizeStockJson);
        if (entries.some((e) => e.size === sz)) return true;
        return expandSizeRange(v.size, v.sizeStep ?? 2).includes(sz);
      };
      const variantSupportsColor = (v: ProductVariant, clr: string) => {
        if (!clr) return true;
        const expanded = expandColorList(v.color).map((c) => c.toLowerCase());
        return expanded.includes(clr.toLowerCase());
      };

      return (
        product.variants.find((v) => variantSupportsSize(v, targetSize) && variantSupportsColor(v, targetColor)) ||
        (targetSize ? product.variants.find((v) => variantSupportsSize(v, targetSize)) : undefined) ||
        (targetColor ? product.variants.find((v) => variantSupportsColor(v, targetColor)) : undefined) ||
        product.variants[0]
      );
    },
    [product]
  );

  // Active matching variant
  const activeVariant: ProductVariant | undefined = useMemo(
    () => findVariantForColorAndSize(selectedColor, selectedSize),
    [findVariantForColorAndSize, selectedColor, selectedSize]
  );

  // When variant changes, auto-switch gallery image if variant has its own image
  useEffect(() => {
    if (activeVariant?.imageUrl) {
      const resolved = getProductImageUrl(activeVariant.imageUrl);
      const idx = galleryImages.findIndex((url) => url === resolved);
      if (idx !== -1) {
        setActiveImageIndex(idx);
      }
    }
  }, [activeVariant, galleryImages]);

  // Active pricing based on mode (resolves per-size price & stock when sizeStockJson is configured)
  const activeSizeEntries = useMemo(
    () => parseSizeStockJson(activeVariant?.sizeStockJson),
    [activeVariant?.sizeStockJson]
  );
  const selectedSizeEntry: SizeStockEntry | undefined = useMemo(
    () => activeSizeEntries.find((e) => e.size === selectedSize),
    [activeSizeEntries, selectedSize]
  );

  const retailPrice = resolveEffectiveSizePrice(
    selectedSizeEntry,
    { wholesalePrice: activeVariant?.wholesalePrice || 0, retailPrice: activeVariant?.retailPrice || 0 },
    'RETAIL'
  );
  const wholesalePrice = resolveEffectiveSizePrice(
    selectedSizeEntry,
    { wholesalePrice: activeVariant?.wholesalePrice || 0, retailPrice: activeVariant?.retailPrice || 0 },
    'WHOLESALE'
  ) || retailPrice;
  const unsizedStock = useMemo(
    () => (activeSizeEntries.length > 0 ? getUnsizedStock(activeVariant?.stock || 0, activeSizeEntries) : 0),
    [activeSizeEntries, activeVariant?.stock]
  );
  const activeStock = activeSizeEntries.length > 0
    ? (selectedSizeEntry?.stock ?? 0) + unsizedStock
    : (activeVariant?.stock || 0);
  const totalCatalogStock = product?.variants?.reduce((sum, v) => sum + (v.stock || 0), 0) || 0;

  // Clamp quantity input cleanly whenever switching to a size with lower available stock
  useEffect(() => {
    const parsed = parseInt(qtyValue, 10);
    if (activeStock > 0 && Number.isFinite(parsed) && parsed > activeStock) {
      setQtyValue(String(activeStock));
    }
  }, [activeStock, selectedSize]);

  // Interactive Zoom Lightbox Controls
  const handleZoomIn = () => {
    setZoomScale((prev) => Math.min(4, +(prev + 0.5).toFixed(1)));
  };

  const handleZoomOut = () => {
    setZoomScale((prev) => {
      const next = Math.max(1, +(prev - 0.5).toFixed(1));
      if (next === 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleToggleZoom = () => {
    if (zoomScale > 1) {
      handleResetZoom();
    } else {
      setZoomScale(2);
    }
  };

  const handlePrevImage = () => {
    setActiveImageIndex((prev) => (prev === 0 ? galleryImages.length - 1 : prev - 1));
    handleResetZoom();
  };

  const handleNextImage = () => {
    setActiveImageIndex((prev) => (prev === galleryImages.length - 1 ? 0 : prev + 1));
    handleResetZoom();
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoomScale <= 1) return;
    setIsPanning(true);
    setPanStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
  };

  const handleMouseMoveCanvas = (e: React.MouseEvent) => {
    if (!isPanning || zoomScale <= 1) return;
    setPanOffset({
      x: e.clientX - panStart.x,
      y: e.clientY - panStart.y,
    });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  // Desktop Hover Auto-Zoom (Magnifier) Handlers (md: 768px and above)
  const handleImageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (window.innerWidth < 768) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setHoverZoomOrigin({ x, y });
    if (!isHoverZoomed) {
      setIsHoverZoomed(true);
    }
  };

  const handleImageMouseLeave = () => {
    setIsHoverZoomed(false);
    setHoverZoomOrigin({ x: 50, y: 50 });
  };

  // Touch handlers for mobile pan & zoom interaction
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && zoomScale > 1) {
      e.stopPropagation();
      setIsPanning(true);
      setPanStart({
        x: e.touches[0].clientX - panOffset.x,
        y: e.touches[0].clientY - panOffset.y,
      });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isPanning && e.touches.length === 1 && zoomScale > 1) {
      e.stopPropagation();
      setPanOffset({
        x: e.touches[0].clientX - panStart.x,
        y: e.touches[0].clientY - panStart.y,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isPanning) {
      e.stopPropagation();
      setIsPanning(false);
    }
  };

  // Lock body scroll and register keyboard shortcuts when lightbox is open
  useEffect(() => {
    if (!isLightboxOpen) return;
    const originalBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLightboxOpen(false);
        handleResetZoom();
      } else if (e.key === 'ArrowLeft') {
        setActiveImageIndex((prev) => (prev === 0 ? galleryImages.length - 1 : prev - 1));
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
      } else if (e.key === 'ArrowRight') {
        setActiveImageIndex((prev) => (prev === galleryImages.length - 1 ? 0 : prev + 1));
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
      } else if (e.key === '+' || e.key === '=') {
        setZoomScale((prev) => Math.min(4, +(prev + 0.5).toFixed(1)));
      } else if (e.key === '-') {
        setZoomScale((prev) => {
          const next = Math.max(1, +(prev - 0.5).toFixed(1));
          if (next === 1) setPanOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalBodyOverflow || 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLightboxOpen, galleryImages.length]);

  const activePrice = isWholesaleMode ? wholesalePrice : retailPrice;

  /**
   * Computes remaining available stock for the currently picked (Color, Size),
   * subtracting any quantities of the same variant/size already added to `orderItems`.
   */
  const remainingActiveStock = useMemo(() => {
    if (activeStock <= 0) return 0;
    const alreadyAdded = orderItems
      .filter((it) => {
        if (it.variantId !== activeVariant?.id) return false;
        return activeSizeEntries.length > 0 ? it.size === selectedSize : true;
      })
      .reduce((sum, it) => sum + it.qty, 0);
    return Math.max(0, activeStock - alreadyAdded);
  }, [activeStock, orderItems, activeVariant?.id, activeSizeEntries.length, selectedSize]);

  const totalAddedQty = useMemo(
    () => orderItems.reduce((sum, it) => sum + it.qty, 0),
    [orderItems]
  );
  const orderGrandTotal = useMemo(
    () => orderItems.reduce((sum, it) => sum + it.qty * it.unitPrice, 0),
    [orderItems]
  );

  /**
   * Adds the currently selected (Color, Size, Qty) to `orderItems` with smart deduplication
   * and stock-cap clamping, then resets the quick qty input back to 1.
   */
  const handleAddToOrderList = () => {
    const clr = selectedColor || 'Original';
    const sz = selectedSize || activeVariant?.size || 'Standard';
    if (activeStock <= 0 || remainingActiveStock <= 0) {
      toast.warn(`No remaining stock available for ${clr} • Size ${sz}`);
      return;
    }

    const addQty = Math.min(effectiveQty, remainingActiveStock);
    const idKey = `${clr}__${sz}`;
    const existing = orderItems.find((it) => it.id === idKey);

    if (existing) {
      const newQty = existing.qty + addQty;
      setOrderItems((prev) =>
        prev.map((it) => (it.id === idKey ? { ...it, qty: newQty, unitPrice: activePrice } : it))
      );
      toast.success(`Updated ${clr} • Size ${sz} (Qty: ${newQty})`);
    } else {
      setOrderItems((prev) => [
        ...prev,
        {
          id: idKey,
          color: clr,
          size: sz,
          qty: addQty,
          unitPrice: activePrice,
          availStock: activeStock,
          hasCustomSizeStock: activeSizeEntries.length > 0,
          variantId: activeVariant?.id,
        },
      ]);
      toast.success(`Added ${clr} • Size ${sz} (${addQty} ${addQty === 1 ? 'pc' : 'pcs'})`);
    }

    setQtyValue('1');
  };

  /**
   * Updates quantity of an existing row in `orderItems`, removing it if decremented below 1,
   * and clamping cleanly to available stock.
   */
  const handleUpdateOrderItemQty = (itemId: string, nextQty: number) => {
    if (nextQty < 1) {
      setOrderItems((prev) => prev.filter((it) => it.id !== itemId));
      return;
    }
    const target = orderItems.find((it) => it.id === itemId);
    if (!target) return;

    let capped = Math.floor(nextQty);
    if (target.availStock > 0) {
      const siblingSum = orderItems
        .filter((it) => {
          if (it.id === itemId) return false;
          if (it.variantId !== target.variantId) return false;
          return target.hasCustomSizeStock ? it.size === target.size : true;
        })
        .reduce((sum, it) => sum + it.qty, 0);
      const maxAllowed = Math.max(1, target.availStock - siblingSum);
      capped = Math.min(capped, maxAllowed);
    }

    setOrderItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, qty: capped } : it)));
  };

  const handleRemoveOrderItem = (itemId: string) => {
    setOrderItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  // WhatsApp Inquiry CTA Action: uses `orderItems` list if populated, otherwise current single selection
  const handleWhatsAppInquiry = () => {
    if (!product) return;
    const tier = isWholesaleMode ? 'wholesale' : 'retail';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const productUrl = `${origin}/product/${product.id}${isWholesaleMode ? '?tier=w' : '?tier=r'}`;
    const hasList = orderItems.length > 0;
    const qty = hasList ? totalAddedQty : Math.max(1, parseInt(qtyValue, 10) || 1);
    const variantWithSelectedSize = activeVariant
      ? {
          ...activeVariant,
          size: selectedSize || activeVariant.size,
          color: selectedColor || activeVariant.color,
          retailPrice,
          wholesalePrice,
        }
      : undefined;
    const itemsPayload = hasList
      ? orderItems.map((it) => ({
          color: it.color,
          size: it.size,
          qty: it.qty,
          unitPrice: it.unitPrice,
        }))
      : [
          {
            color: selectedColor || activeVariant?.color || 'Original',
            size: selectedSize || activeVariant?.size || 'Standard',
            qty,
            unitPrice: activePrice,
          },
        ];
    openProductWhatsAppInquiry(product, variantWithSelectedSize, tier, productUrl, '94711350123', qty, itemsPayload);
  };

  // Share Link Action
  const handleCopyLink = async () => {
    if (!product) return;

    if (user) {
      setShareModalOpen(true);
      return;
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/product/${product.id}${isWholesaleMode ? '?tier=w' : '?tier=r'}`;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedLink(true);
      toast.success(isWholesaleMode ? 'Wholesale price product link copied!' : 'Retail price product link copied!');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Failed to copy product link');
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center bg-[#f8f8f6] dark:bg-[#09090b] text-zinc-600 dark:text-zinc-400">
        <Loader2 className="w-8 h-8 animate-spin text-zinc-400 mb-3" />
        <p className="text-xs uppercase tracking-widest font-mono">
          Loading Reliance Product Atelier...
        </p>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 bg-[#f8f8f6] dark:bg-[#09090b] text-center">
        <ShoppingBag className="w-12 h-12 text-zinc-400 mb-4" />
        <h2 className="font-serif text-xl font-bold uppercase tracking-wide text-zinc-900 dark:text-white mb-2">
          {error || 'Product Not Found'}
        </h2>
        <p className="text-xs text-zinc-500 max-w-sm mb-6">
          The requested garment might have been archived or is temporarily out of runway catalog circulation.
        </p>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs uppercase tracking-widest font-semibold rounded-sm hover:opacity-90 transition-opacity"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Shop</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f8f6] dark:bg-[#09090b] text-[#09090b] dark:text-[#f8f8f6] transition-colors duration-300">
      {/* ── Breadcrumbs Bar ── */}
      <div className="border-b border-[#e5e5e0] dark:border-zinc-900 bg-white/50 dark:bg-zinc-950/40 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between text-xs font-mono">
          <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 truncate">
            <Link to={appendTier('/')} className="hover:text-zinc-950 dark:hover:text-white transition-colors">
              Home
            </Link>
            <ChevronRight className="w-3 h-3 shrink-0" />
            <Link to={appendTier('/shop')} className="hover:text-zinc-950 dark:hover:text-white transition-colors">
              Shop
            </Link>
            <ChevronRight className="w-3 h-3 shrink-0" />
            {product.category?.name && (
              <>
                <span className="text-zinc-600 dark:text-zinc-400 truncate">
                  {product.category.name}
                </span>
                <ChevronRight className="w-3 h-3 shrink-0" />
              </>
            )}
            <span className="text-zinc-900 dark:text-zinc-100 font-semibold truncate">
              {product.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-4">
            {isWholesaleMode && (
              <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-amber-500/95 text-white font-mono shadow-xs">
                Wholesale Pricing Active
              </span>
            )}
            <button
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] uppercase tracking-wider rounded border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition-colors"
              title="Share / Copy Link"
            >
              {copiedLink ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── Main Product Display Area ── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          
          {/* ── Left Column: Multi-Image Interactive Gallery (5/12 cols) ── */}
          <div className="lg:col-span-6 flex flex-col-reverse sm:flex-row gap-3 sm:gap-4">
            {/* Thumbnail Strip */}
            {galleryImages.length > 1 && (
              <div className="flex sm:flex-col gap-2 overflow-x-auto sm:overflow-y-auto max-h-[560px] pb-2 sm:pb-0 scrollbar-thin">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setActiveImageIndex(idx);
                      handleImageMouseLeave();
                    }}
                    className={`relative w-14 h-16 sm:w-16 sm:h-20 shrink-0 rounded-sm overflow-hidden border transition-all bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center p-1 ${
                      activeImageIndex === idx
                        ? 'border-zinc-950 dark:border-white ring-1 ring-zinc-950 dark:ring-white shadow-md'
                        : 'border-zinc-200 dark:border-zinc-800 opacity-70 hover:opacity-100 hover:border-zinc-400'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt={`${product.name} - ${idx + 1}`}
                      className="w-full h-full object-contain"
                      onError={handleImageError}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Main Crisp Preview with Desktop Hover Magnifier & Lightbox Trigger */}
            <div
              className="relative aspect-[3/4] flex-1 w-full rounded-sm overflow-hidden bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 shadow-md group flex items-center justify-center cursor-zoom-in p-2 sm:p-4"
              onMouseMove={handleImageMouseMove}
              onMouseLeave={handleImageMouseLeave}
              onClick={() => {
                setIsLightboxOpen(true);
                handleResetZoom();
              }}
            >
              <img
                src={galleryImages[activeImageIndex] || FALLBACK_IMAGE}
                alt={product.name}
                className={`w-full h-full object-contain pointer-events-none transition-transform will-change-transform ${
                  isHoverZoomed
                    ? 'scale-[2] duration-75 ease-out'
                    : 'scale-100 duration-300 ease-out group-hover:scale-[1.02]'
                }`}
                style={{
                  transformOrigin: isHoverZoomed
                    ? `${hoverZoomOrigin.x}% ${hoverZoomOrigin.y}%`
                    : 'center center',
                }}
                onError={handleImageError}
              />

              {/* SKU Badge */}
              <div className="absolute top-3 left-3 pointer-events-none">
                <span className="text-[9px] uppercase tracking-widest font-mono px-2 py-0.5 rounded-full bg-white/95 text-zinc-900 border border-zinc-200 dark:bg-zinc-950/85 dark:text-zinc-200 dark:border-zinc-800 backdrop-blur-sm shadow-sm font-semibold">
                  {activeVariant?.sku || product.searchKey || `SKU #${product.id}`}
                </span>
              </div>

              {/* Stock Warning Badge */}
              {activeStock > 0 && activeStock <= 15 && (
                <div className="absolute top-3 right-3 pointer-events-none">
                  <span className="text-[9px] uppercase tracking-widest font-mono px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-400 dark:border-emerald-800 backdrop-blur-sm shadow-sm font-bold">
                    Only {activeStock} Left
                  </span>
                </div>
              )}

              {/* Zoom & Expand Action Pill */}
              <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 z-10">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsLightboxOpen(true);
                    handleResetZoom();
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-zinc-950/90 hover:bg-zinc-950 text-white dark:bg-white/95 dark:hover:bg-white dark:text-zinc-950 text-[10px] font-mono uppercase tracking-wider backdrop-blur-sm shadow-md transition-all group-hover:scale-105 cursor-pointer"
                  title="Click to Zoom & Inspect Garment"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Zoom &amp; Inspect</span>
                  <span className="sm:hidden">Zoom</span>
                </button>
              </div>
            </div>
          </div>

          {/* ── Right Column: Product Info, Variant Selectors & CTAs (6/12 cols) ── */}
          <div className="lg:col-span-6 space-y-6">
            
            {/* Header / Category / Brand */}
            <div>
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.25em] text-zinc-500 font-mono mb-2">
                <span>{product.category?.name || "Men's Apparel"}</span>
                <span>•</span>
                <span>Reliance Branded Clothing</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#09090b] dark:text-white uppercase leading-snug">
                {product.name}
              </h1>
              {product.searchKey && (
                <div className="mt-1 text-xs font-mono text-zinc-500 dark:text-zinc-400">
                  Style Code / Model: <span className="font-semibold text-zinc-900 dark:text-zinc-200">{product.searchKey}</span>
                </div>
              )}
            </div>

            {/* ── Price Section (Strictly Enforces Wholesale vs. Retail Tier Mode) ── */}
            <div className="p-4 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/60 backdrop-blur-md shadow-sm">
              <div className="flex items-baseline gap-3">
                {isWholesaleMode ? (
                  // WHOLESALE MODE: Show ONLY Wholesale Price
                  <div>
                    <span className="text-[9px] uppercase tracking-[0.2em] font-mono text-amber-600 dark:text-amber-400 font-bold mb-0.5 flex items-center gap-1.5">
                      <Building2 className="w-3 h-3" />
                      WHOLESALE PRICE
                    </span>
                    <div className="text-2xl sm:text-3xl font-bold font-mono text-amber-700 dark:text-amber-400 tracking-tight">
                      {formatCurrency(wholesalePrice)}
                    </div>
                  </div>
                ) : (
                  // RETAIL MODE: Show ONLY Retail Price
                  <div>
                    <span className="text-[9px] uppercase tracking-[0.2em] font-mono text-zinc-500 font-semibold mb-0.5 flex items-center gap-1.5">
                      <Tag className="w-3 h-3 text-zinc-400" />
                      RETAIL PRICE
                    </span>
                    <div className="text-2xl sm:text-3xl font-bold font-mono text-zinc-950 dark:text-white tracking-tight">
                      {formatCurrency(retailPrice)}
                    </div>
                  </div>
                )}
              </div>

              {/* Stock Status Pill (flex-wrap prevents right-edge clipping on mobile) */}
              <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-zinc-500 shrink-0">Inventory Status:</span>
                {activeStock > 0 ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    <span>In Stock ({activeStock} available)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                    <span className="size-1.5 rounded-full bg-rose-500 shrink-0" />
                    <span>Currently Out of Stock</span>
                  </span>
                )}
              </div>
            </div>

            {/* ── Interactive Variant Selectors ── */}
            <div className="space-y-4 pt-2">
              {/* Single-Pick Size Selector Pills */}
              {availableSizes.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 font-mono">
                      Select Size:{' '}
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {selectedSize || 'Any'}
                      </span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {availableSizes.map((size) => {
                      const isSelected = selectedSize === size;
                      const sizeInfo = sizeStockSummaryMap.get(size);
                      const sizeStock = sizeInfo?.stock ?? 0;
                      const hasStockForSize = sizeStock > 0 || unsizedStock > 0;

                      return (
                        <button
                          key={size}
                          type="button"
                          onClick={() => {
                            setSelectedSize(size);
                            setQtyValue('1');
                          }}
                          title={hasStockForSize ? `Size ${size} (${sizeStock} available)` : `Size ${size} — Out of Stock`}
                          className={`min-w-[44px] h-10 px-3 text-xs font-mono uppercase tracking-wider rounded-sm border transition-all flex items-center justify-center gap-1 font-bold cursor-pointer ${
                            isSelected
                              ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white shadow-md'
                              : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600'
                          } ${!hasStockForSize ? 'opacity-40 line-through' : ''}`}
                        >
                          <span>{size}</span>
                          {!hasStockForSize && (
                            <span className="text-[9px] font-normal no-underline">Out</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Single-Pick Individual Color Selector Pills */}
              {availableColors.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 font-mono">
                      Select Color:{' '}
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {selectedColor || 'Original'}
                      </span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {availableColors.map((color) => {
                      const isSelected = selectedColor === color;
                      return (
                        <button
                          key={color}
                          type="button"
                          onClick={() => {
                            setSelectedColor(color);
                            setQtyValue('1');
                          }}
                          className={`min-h-[40px] px-3.5 text-xs font-mono rounded-sm border transition-all flex items-center gap-2 font-medium cursor-pointer ${
                            isSelected
                              ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white shadow-md'
                              : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                            style={{ backgroundColor: resolveColorHex(color) }}
                          />
                          <span>{color}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity Counter + "+ Add" List Builder Button */}
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 font-mono block mb-2">
                  Quantity (Pcs):
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-2xs">
                    <button
                      type="button"
                      onClick={handleDecrement}
                      disabled={effectiveQty <= 1}
                      className="w-9 h-9 flex items-center justify-center text-sm font-bold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer active:scale-95 transition-all"
                      aria-label="Decrease Quantity"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      min={1}
                      max={remainingActiveStock > 0 ? remainingActiveStock : 999}
                      value={qtyValue}
                      onChange={handleQtyChange}
                      onBlur={handleQtyBlur}
                      onFocus={(e) => e.target.select()}
                      className="w-14 h-9 text-center text-xs font-mono font-bold bg-transparent border-x border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label="Enter Quantity"
                      placeholder="1"
                    />
                    <button
                      type="button"
                      onClick={handleIncrement}
                      disabled={remainingActiveStock > 0 && effectiveQty >= remainingActiveStock}
                      className="w-9 h-9 flex items-center justify-center text-sm font-bold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer active:scale-95 transition-all"
                      aria-label="Increase Quantity"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddToOrderList}
                    disabled={remainingActiveStock <= 0}
                    className="h-9 px-3.5 rounded bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-all"
                    title="Add selected color, size & quantity to your order list"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>

                  <span className="text-[11px] text-zinc-500 font-mono">
                    Total: <strong className="text-zinc-900 dark:text-white font-mono">{formatCurrency(activePrice * effectiveQty)}</strong>
                  </span>
                </div>
              </div>

              {/* Selected Order Items Card (visible when 1+ items added via "+ Add") */}
              {orderItems.length > 0 && (
                <div className="rounded-sm border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 overflow-hidden shadow-xs">
                  <div className="flex items-center justify-between px-3 py-2 bg-zinc-100/80 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
                      Selected Order Items ({totalAddedQty} {totalAddedQty === 1 ? 'pc' : 'pcs'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setOrderItems([])}
                      className="text-[10px] font-mono font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {orderItems.map((it) => (
                      <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 font-mono text-[11px] font-bold">
                              <span
                                className="w-2 h-2 rounded-full border border-white/30 shrink-0"
                                style={{ backgroundColor: resolveColorHex(it.color) }}
                              />
                              <span>{it.color}</span>
                            </span>
                            <span className="px-1.5 py-0.5 rounded-sm bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-mono text-[11px] font-bold">
                              Size {it.size}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-zinc-500 mt-0.5">
                            {formatCurrency(it.unitPrice)} each
                          </div>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          <div className="inline-flex items-center rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => handleUpdateOrderItemQty(it.id, it.qty - 1)}
                              className="w-7 h-7 flex items-center justify-center text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              value={it.qty}
                              onChange={(e) => handleUpdateOrderItemQty(it.id, parseInt(e.target.value, 10) || 1)}
                              className="w-10 h-7 text-center text-xs font-mono font-bold bg-transparent border-x border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateOrderItemQty(it.id, it.qty + 1)}
                              className="w-7 h-7 flex items-center justify-center text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <div className="text-right min-w-[70px] font-mono text-xs font-bold text-zinc-900 dark:text-white">
                            {formatCurrency(it.qty * it.unitPrice)}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveOrderItem(it.id)}
                            className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                            title={`Remove ${it.color} • Size ${it.size}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 text-xs font-mono">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      Total Quantity: <strong className="text-zinc-900 dark:text-white">{totalAddedQty} pcs</strong>
                    </span>
                    <span className="text-zinc-900 dark:text-white font-bold">
                      Estimated Total: {formatCurrency(orderGrandTotal)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* ── Action Buttons: WhatsApp Primary CTA + Copy Link ── */}
            <div className="pt-4 space-y-3">
              {/* Primary CTA: Inquire / Order on WhatsApp */}
              <button
                type="button"
                onClick={handleWhatsAppInquiry}
                className="w-full py-3.5 px-4 sm:px-6 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] sm:text-xs uppercase tracking-[0.14em] sm:tracking-[0.2em] shadow-lg shadow-emerald-600/20 hover:shadow-emerald-600/30 flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer text-center"
              >
                <MessageSquare className="w-4 h-4 fill-white shrink-0" />
                <span>
                  {orderItems.length > 0
                    ? `Inquire / Order on WhatsApp (${totalAddedQty} pcs • ${formatCurrency(orderGrandTotal)})`
                    : 'Inquire / Order on WhatsApp'}
                </span>
              </button>

              {/* Secondary CTA: Copy Share Link */}
              <button
                type="button"
                onClick={handleCopyLink}
                className="w-full py-3 px-6 rounded border border-zinc-300 hover:border-zinc-950 dark:border-zinc-800 dark:hover:border-white bg-white hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-900 dark:text-white font-semibold text-xs uppercase tracking-[0.2em] shadow-xs flex items-center justify-center gap-2 transition-all"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Product Link Copied!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4" />
                    <span>Share / Copy Product Link</span>
                  </>
                )}
              </button>
            </div>

            {/* Product Details & Specifications */}
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              <h4 className="font-serif text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-zinc-200">
                Atelier Craftsmanship &amp; Garment Details
              </h4>
              <p>
                {product.description ||
                  'Crafted with premium Sri Lankan industrial stitching, reinforced bar-tacks, and bespoke finishing. Designed for durability and refined masculine style.'}
              </p>

              {/* Pillars */}
              <div className="grid grid-cols-2 gap-3 pt-2 font-mono text-[11px]">
                <div className="flex items-center gap-2">
                  <Scissors className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Master Tailored Fit</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Quality Inspected</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Islandwide Delivery</span>
                </div>
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Wholesale &amp; Retail</span>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* ── AliExpress-Inspired "Related / Similar Products" Grid ── */}
        <section className="mt-16 sm:mt-24 pt-10 border-t border-[#e5e5e0] dark:border-zinc-900">
          <div className="flex items-end justify-between mb-8">
            <div>
              <span className="text-[10px] uppercase tracking-[0.3em] text-zinc-500 font-mono block mb-1">
                Explore More From The Runway
              </span>
              <h3 className="font-serif text-xl sm:text-2xl font-bold uppercase tracking-wide text-[#09090b] dark:text-white">
                Related &amp; Similar Styles
              </h3>
            </div>
            <Link
              to={appendTier('/shop')}
              className="text-xs uppercase tracking-widest font-mono text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white flex items-center gap-1 transition-colors"
            >
              <span>View All</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {relatedProducts.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {relatedProducts.map((relProduct) => (
                <StorefrontProductCard
                  key={relProduct.id}
                  product={relProduct}
                  priceTier={isWholesaleMode ? 'wholesale' : 'retail'}
                />
              ))}
            </div>
          ) : (
            <div className="text-center py-12 text-xs font-mono text-zinc-500">
              No additional similar products available at this time.
            </div>
          )}
        </section>
      </div>

      {/* ── Interactive Image Zoom Lightbox Modal ── */}
      {isLightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col select-none animate-in fade-in-0 duration-200 touch-none"
          style={{ touchAction: 'none' }}
          tabIndex={0}
        >
          {/* Top Header & Zoom Controls Bar */}
          <div className="relative z-10 flex items-center justify-between px-3 sm:px-6 py-3 bg-black/60 border-b border-zinc-800">
            <div className="flex items-center gap-2 sm:gap-3 text-white min-w-0">
              <span className="font-serif text-xs sm:text-sm font-semibold uppercase tracking-wider truncate max-w-[140px] sm:max-w-xs">
                {product.name}
              </span>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
                {activeImageIndex + 1} / {galleryImages.length}
              </span>
            </div>

            {/* Center Zoom Controls */}
            <div className="flex items-center gap-1 sm:gap-1.5 bg-zinc-900/90 border border-zinc-800 px-2 py-1 rounded-full shadow-lg shrink-0">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomScale <= 1}
                className="p-1 sm:p-1.5 text-zinc-300 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-300 rounded-full hover:bg-zinc-800 transition-colors"
                title="Zoom Out (-)"
                aria-label="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>

              <button
                type="button"
                onClick={handleResetZoom}
                className="px-1.5 sm:px-2 py-0.5 text-[11px] sm:text-xs font-mono font-bold text-zinc-200 hover:text-white hover:bg-zinc-800 rounded transition-colors min-w-[42px] text-center"
                title="Reset Zoom (0)"
              >
                {Math.round(zoomScale * 100)}%
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomScale >= 4}
                className="p-1 sm:p-1.5 text-zinc-300 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-300 rounded-full hover:bg-zinc-800 transition-colors"
                title="Zoom In (+)"
                aria-label="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>

              <div className="h-3.5 w-px bg-zinc-700 mx-0.5" />

              <button
                type="button"
                onClick={handleResetZoom}
                className="p-1 sm:p-1.5 text-zinc-300 hover:text-white rounded-full hover:bg-zinc-800 transition-colors"
                title="Reset Zoom (100%)"
                aria-label="Reset Zoom"
              >
                <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>

            {/* Right Close Button */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsLightboxOpen(false);
                  handleResetZoom();
                }}
                className="p-1.5 sm:p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-full transition-colors"
                title="Close Lightbox (Esc)"
                aria-label="Close Lightbox"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Main Zoomable Image Canvas Area */}
          <div
            className="relative flex-1 w-full h-full overflow-hidden flex items-center justify-center cursor-default p-2 sm:p-4 touch-none"
            style={{ touchAction: 'none' }}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMoveCanvas}
            onMouseUp={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onDoubleClick={handleToggleZoom}
          >
            <img
              src={galleryImages[activeImageIndex] || FALLBACK_IMAGE}
              alt={product.name}
              draggable={false}
              className={`max-h-[80vh] max-w-[90vw] object-contain transition-transform duration-100 ease-out select-none touch-none ${
                zoomScale > 1
                  ? isPanning
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : 'cursor-zoom-in'
              }`}
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
                transformOrigin: 'center center',
                touchAction: 'none',
              }}
              onError={handleImageError}
            />

            {/* Prev / Next Nav Arrows */}
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevImage();
                  }}
                  className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 p-2 sm:p-3 rounded-full bg-zinc-900/80 hover:bg-zinc-850 text-white border border-zinc-700/60 shadow-xl transition-all hover:scale-105"
                  title="Previous Photo (Left Arrow)"
                  aria-label="Previous Photo"
                >
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextImage();
                  }}
                  className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 p-2 sm:p-3 rounded-full bg-zinc-900/80 hover:bg-zinc-850 text-white border border-zinc-700/60 shadow-xl transition-all hover:scale-105"
                  title="Next Photo (Right Arrow)"
                  aria-label="Next Photo"
                >
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              </>
            )}

            {/* Mobile / Desktop Hint badge */}
            {zoomScale === 1 && (
              <div className="absolute bottom-3 sm:bottom-4 pointer-events-none px-3 py-1 rounded-full bg-black/70 text-zinc-400 text-[10px] sm:text-[11px] font-mono border border-zinc-800">
                Click controls or Double-click to zoom • Scroll wheel supported
              </div>
            )}
          </div>

          {/* Bottom Thumbnail Strip */}
          {galleryImages.length > 1 && (
            <div className="relative z-10 px-4 py-2.5 bg-black/60 border-t border-zinc-800 flex items-center justify-center gap-2 overflow-x-auto">
              {galleryImages.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setActiveImageIndex(idx);
                    handleResetZoom();
                  }}
                  className={`w-11 h-13 sm:w-13 sm:h-16 rounded overflow-hidden border transition-all shrink-0 bg-zinc-900 p-0.5 ${
                    activeImageIndex === idx
                      ? 'border-white scale-105 ring-2 ring-white/50 shadow-md'
                      : 'border-zinc-700 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={img}
                    alt=""
                    className="w-full h-full object-contain"
                    onError={handleImageError}
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Authenticated Pricing Share Dialog */}
      {shareModalOpen && (
        <ShareProductModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          product={product}
        />
      )}
    </div>
  );
};
