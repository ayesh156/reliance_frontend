import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { get, post, put } from '../lib/api';
import { toast } from 'react-toastify';
import { CategoryCombobox } from '../components/products/CategoryCombobox';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ImageUpload } from '../components/ui/image-upload';
import { VariantTable } from '../components/products/VariantTable';
import type { ProductItem, VariantItem } from '../types/product';
import { compressAndConvertToWebP } from '../utils/imageCompressor';
import { validateProductForm } from '../utils/validators';
import { normalizeImageUrl, resolveImageUrl, isGoogleDriveUrl, handleImageError } from '../utils/imageUrl';

import {
  ArrowLeft,
  Save,
  Loader2,
  Package,
  Layers,
  ImageIcon,
  X,
  Tag,
  Check,
  Grid,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '../components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../components/ui/dialog';

/**
 * Test & Preload External Image Address (Google, Facebook, CDN)
 * Verifies the image loads successfully before pushing to catalog preview.
 * Google Drive CDN links bypass strict Image() preloading since script-based contexts block it,
 * falling back to permissive rendering.
 */
const verifyAndPreloadImage = (url: string): Promise<boolean> => {
  const normalized = normalizeImageUrl(url);
  if (isGoogleDriveUrl(normalized)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const img = new Image();
    let isHandled = false;
    const timeout = setTimeout(() => {
      if (!isHandled) {
        isHandled = true;
        resolve(true);
      }
    }, 4000);
    img.onload = () => {
      if (!isHandled) {
        isHandled = true;
        clearTimeout(timeout);
        resolve(true);
      }
    };
    img.onerror = () => {
      if (!isHandled) {
        isHandled = true;
        clearTimeout(timeout);
        resolve(false);
      }
    };
    img.src = normalized;
  });
};

export const ProductFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { theme } = useTheme();
  const dark = theme === 'dark';

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [sizes, setSizes] = useState<{ id: number; name: string }[]>([]);
  const [colors, setColors] = useState<{ id: number; name: string; hexCode?: string | null }[]>([]);

  // Form Fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [categoryId, setCategoryId] = useState<number>(0);
  const [images, setImages] = useState<string[]>([]);
  const [variants, setVariants] = useState<VariantItem[]>([]);
  // Controls the full-catalog gallery modal when images overflow
  const [isGalleryModalOpen, setIsGalleryModalOpen] = useState(false);

  // Cost Price Typo Prevention Guard Modal States
  const [costTypoFlaggedVariants, setCostTypoFlaggedVariants] = useState<Array<{
    sku: string;
    size: string;
    color: string;
    costPrice: number;
    wholesalePrice: number;
    retailPrice: number;
  }>>([]);
  const [isCostTypoModalOpen, setIsCostTypoModalOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const fetchInitialData = async () => {
      setLoading(true);
      try {
        const [catRes, sizeRes, colorRes] = await Promise.all([
          get<{ id: number; name: string }[]>('/attributes/categories'),
          get<{ id: number; name: string }[]>('/attributes/sizes'),
          get<{ id: number; name: string; hexCode?: string | null }[]>('/attributes/colors'),
        ]);
        const loadedCategories = catRes || [];
        if (isMounted) {
          setCategories(loadedCategories);
          setSizes(sizeRes || []);
          setColors(colorRes || []);
        }

        if (isEdit && id) {
          const prodRes = await get<ProductItem>(`/products/${id}`);
          if (isMounted && prodRes) {
            setName(prodRes.name || '');
            setDescription(prodRes.description || '');
            setSearchKey(prodRes.searchKey || '');
            setCategoryId(prodRes.categoryId || prodRes.category?.id || loadedCategories[0]?.id || 0);

            // Load strictly WEB catalog images (not exclusive variant images) into main images state
            const webCatalogImages = (prodRes.images || [])
              .filter(img => img.isWebImage || img.tag === 'WEB' || !img.variantId)
              .map(img => img.imageUrl?.trim())
              .filter(Boolean);
            const loadedImages = Array.from(new Set(webCatalogImages));
            setImages(loadedImages);

            setVariants(
              (prodRes.variants || []).map(v => {
                const variantImgs = (prodRes.images || [])
                  .filter(img => img.variantId === v.id)
                  .map(img => img.imageUrl?.trim())
                  .filter(Boolean);

                const variantIndexes = variantImgs
                  .map(url => loadedImages.indexOf(url))
                  .filter(idx => idx !== -1);

                return {
                  id: v.id,
                  key: `var-${v.id || Date.now()}`,
                  size: v.size || 'FREE',
                  color: v.color || 'Default',
                  sku: v.sku || '',
                  barcode: v.barcode || '',
                  costPrice: Number(v.costPrice) || 0,
                  retailPrice: Number(v.retailPrice) || 0,
                  wholesalePrice: Number(v.wholesalePrice) || 0,
                  comparePrice: v.comparePrice ? Number(v.comparePrice) : undefined,
                  stock: Number(v.stock) || 0,
                  sizeStockJson: v.sizeStockJson || null,
                  sizeStep: v.sizeStep || 2,
                  imageUrl: variantImgs[0] || undefined,
                  imageUrls: variantImgs,
                  imageIndexes: variantIndexes,
                };
              })
            );
          }
        } else if (isMounted) {
          if (loadedCategories.length > 0) {
            setCategoryId(loadedCategories[0].id);
          }
          setVariants([
            {
              key: 'var-default',
              size: 'FREE',
              color: 'Default',
              sku: `SKU-${Date.now().toString().slice(-6)}`,
              barcode: '',
              costPrice: 0,
              retailPrice: 0,
              wholesalePrice: 0,
              stock: 0,
              sizeStockJson: null,
              sizeStep: 2,
              imageUrl: undefined,
              imageUrls: [],
              imageIndexes: [],
            },
          ]);
        }
      } catch (err: any) {
        if (isMounted) {
          toast.error(err.message || 'Cannot reach API server (Check backend:5000)');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchInitialData();
    return () => { isMounted = false; };
  }, [id, isEdit]);

  const fetchAttributes = async () => {
    try {
      const catRes = await get<{ id: number; name: string }[]>('/attributes/categories');
      if (catRes) setCategories(catRes);
    } catch { /* silent */ }
  };

  /**
   * Remove image from catalog gallery and cleanly detach from any variant's image list
   */
  const handleRemoveImage = (targetIndex: number) => {
    const removedImageUrl = images[targetIndex];
    const nextImages = images.filter((_, i) => i !== targetIndex);
    setImages(nextImages);

    if (removedImageUrl) {
      setVariants(prevVariants =>
        prevVariants.map(v => {
          const nextUrls = (v.imageUrls || []).filter(u => u !== removedImageUrl);
          const nextIndexes = nextUrls
            .map(u => nextImages.indexOf(u))
            .filter(idx => idx !== -1);

          return {
            ...v,
            imageUrl: nextUrls[0] || undefined,
            imageUrls: nextUrls,
            imageIndexes: nextIndexes,
          };
        })
      );
    }
  };

  /**
   * Dedicated Scoped Image Upload Handler
   * Sends the exact intended scope ('WEB' or 'VARIANT' with specific variantId).
   * Properly handles the API response to remove error toast notification.
   * Updates local state without duplicating the image visually.
   */
  const handleScopedImageUpload = async (
    filesOrUrls: (File | string)[],
    scope: 'WEB' | 'VARIANT',
    targetVariantId?: number,
    targetVariantKey?: string
  ) => {
    if (!filesOrUrls || filesOrUrls.length === 0) return;

    const toastId = toast.loading(
      scope === 'VARIANT' ? 'Uploading variant image...' : 'Uploading catalog image...'
    );

    try {
      if (isEdit && id) {
        const formData = new FormData();
        formData.append('scope', scope);
        formData.append('isWebImage', scope === 'WEB' ? 'true' : 'false');
        formData.append('tag', scope === 'WEB' ? 'WEB' : 'VARIANT');
        if (scope === 'VARIANT' && targetVariantId) {
          formData.append('variantId', String(targetVariantId));
        }

        const rawUrls: string[] = [];
        for (let i = 0; i < filesOrUrls.length; i++) {
          const item = filesOrUrls[i];
          if (typeof item === 'string') {
            if (item.startsWith('data:')) {
              const mimeType = item.substring(item.indexOf(':') + 1, item.indexOf(';')) || 'image/webp';
              const byteString = atob(item.split(',')[1]);
              const ab = new ArrayBuffer(byteString.length);
              const ia = new Uint8Array(ab);
              for (let j = 0; j < byteString.length; j++) ia[j] = byteString.charCodeAt(j);
              const ext = mimeType.includes('webp') ? 'webp' : 'jpg';
              formData.append('imageFiles', new Blob([ab], { type: mimeType }), `upload-${Date.now()}-${i}.${ext}`);
            } else {
              rawUrls.push(item);
            }
          } else if (typeof item === 'object' && item !== null) {
            formData.append('imageFiles', item as Blob);
          }
        }
        if (rawUrls.length > 0) {
          formData.append('imageUrls', JSON.stringify(rawUrls));
        }

        const res: any = await post(`/products/${id}/images`, formData);

        toast.update(toastId, {
          render: scope === 'VARIANT' ? 'Variant image saved!' : 'Catalog image saved!',
          type: 'success',
          isLoading: false,
          autoClose: 2000,
        });

        const uploadedList: string[] = res?.images?.map((img: any) => img.imageUrl) || (res?.imageUrl ? [res.imageUrl] : []);

        if (scope === 'WEB') {
          // Update WEB catalog images state without duplicating into variants
          setImages(prev => Array.from(new Set([...prev, ...uploadedList])));
        } else if (scope === 'VARIANT') {
          // Update ONLY the intended variant without duplicating as a WEB image visually
          setVariants(prev =>
            prev.map(v => {
              if ((targetVariantId && v.id === targetVariantId) || (targetVariantKey && v.key === targetVariantKey)) {
                const nextUrls = Array.from(new Set([...(v.imageUrls || []), ...uploadedList]));
                return {
                  ...v,
                  imageUrl: nextUrls[0] || v.imageUrl,
                  imageUrls: nextUrls,
                };
              }
              return v;
            })
          );
        }
      } else {
        toast.dismiss(toastId);
        const resolvedStrings = filesOrUrls.filter((f): f is string => typeof f === 'string');
        if (scope === 'WEB') {
          setImages(prev => [...prev, ...resolvedStrings]);
        } else if (scope === 'VARIANT') {
          setVariants(prev =>
            prev.map(v => {
              if (v.key === targetVariantKey) {
                const nextUrls = [...(v.imageUrls || []), ...resolvedStrings];
                return {
                  ...v,
                  imageUrl: nextUrls[0] || v.imageUrl,
                  imageUrls: nextUrls,
                };
              }
              return v;
            })
          );
        }
      }
    } catch (err: any) {
      toast.update(toastId, {
        render: err.message || 'Failed to upload image',
        type: 'error',
        isLoading: false,
        autoClose: 3500,
      });
    }
  };

  const executeSaveProduct = async () => {
    setSaving(true);
    try {
      const data = {
        name: name.trim(),
        description: description.trim(),
        searchKey: searchKey.trim(),
        categoryId: Number(categoryId),
      };

      const formData = new FormData();
      formData.append('name', data.name);
      formData.append('description', data.description);
      formData.append('searchKey', data.searchKey);
      formData.append('categoryId', String(Number(data.categoryId)));

      const sanitizedVariants = variants.map(v => ({
        ...v,
        stock: v.stock !== undefined && v.stock !== null && String(v.stock).trim() !== ''
          ? Math.max(0, parseInt(String(v.stock), 10) || 0)
          : 0,
        ...(v.unsizedStock !== undefined ? { unsizedStock: v.unsizedStock } : {}),
        sizeStockJson: v.sizeStockJson || null,
        sizeStep: v.sizeStep || 2,
      }));
      formData.append('variants', JSON.stringify(sanitizedVariants));

      const existingUrls: string[] = [];
      const deduplicatedImages = Array.from(new Set(images.map(img => img.trim())));

      deduplicatedImages.forEach((img, i) => {
        if (img.startsWith('data:')) {
          const mimeType = img.substring(img.indexOf(':') + 1, img.indexOf(';')) || 'image/webp';
          const byteString = atob(img.split(',')[1]);
          const ab = new ArrayBuffer(byteString.length);
          const ia = new Uint8Array(ab);
          for (let j = 0; j < byteString.length; j++) ia[j] = byteString.charCodeAt(j);

          const extension = mimeType.includes('webp') ? 'webp' : 'jpg';
          formData.append('imageFiles', new Blob([ab], { type: mimeType }), `prod-pasted-${Date.now()}-${i}.${extension}`);
        } else if (img.startsWith('http://') || img.startsWith('https://') || (!img.startsWith('blob:') && img.trim())) {
          existingUrls.push(img.trim());
        }
      });
      formData.append('imageUrls', JSON.stringify(Array.from(new Set(existingUrls))));

      let createdRes: any = null;
      if (isEdit) {
        createdRes = await put(`/products/${id}`, formData);
        toast.success('Product updated successfully!');
      } else {
        createdRes = await post('/products', formData);
        toast.success('Product created successfully!');
      }

      const createdId = createdRes?.data?.id || createdRes?.id || createdRes?.product?.id;
      if (createdId) {
        sessionStorage.setItem('NEWLY_CREATED_PRODUCT_ID', String(createdId));
      }

      const searchParams = new URLSearchParams(window.location.search);
      const returnTo = searchParams.get('returnTo') || searchParams.get('returnUrl');
      if (returnTo) {
        let targetUrl = returnTo;
        if (createdId && !targetUrl.includes('newlyCreatedProductId')) {
          const sep = targetUrl.includes('?') ? '&' : '?';
          targetUrl = `${targetUrl}${sep}newlyCreatedProductId=${createdId}`;
        }
        navigate(targetUrl);
      } else {
        navigate('/system/products');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const formValidation = validateProductForm(name, categoryId, variants.length);
    if (!formValidation.isValid) {
      toast.error(formValidation.error);
      return;
    }

    const skus = variants.map(v => v.sku.trim().toLowerCase()).filter(Boolean);
    const duplicateSku = skus.find((item, index) => skus.indexOf(item) !== index);
    if (duplicateSku) {
      toast.error(`Duplicate SKU "${duplicateSku.toUpperCase()}" found. Each variant must have a unique SKU.`);
      return;
    }

    const barcodes = variants.map(v => v.barcode?.trim()).filter(Boolean);
    const duplicateBarcode = barcodes.find((item, index) => barcodes.indexOf(item) !== index);
    if (duplicateBarcode) {
      toast.error(`Duplicate Barcode "${duplicateBarcode}" found. Each variant must have a unique Barcode.`);
      return;
    }

    // ⭐ Pre-Save Confirmation Guard:
    // Check if ANY variant has costPrice > wholesalePrice (when wholesalePrice > 0)
    // or costPrice > retailPrice (when retailPrice > 0)
    const flagged = variants
      .filter(v => {
        const c = Number(v.costPrice || 0);
        const w = Number(v.wholesalePrice || 0);
        const r = Number(v.retailPrice || 0);
        return (w > 0 && c > w) || (r > 0 && c > r);
      })
      .map(v => ({
        sku: v.sku || 'N/A',
        size: v.size || 'FREE',
        color: v.color || 'Default',
        costPrice: Number(v.costPrice || 0),
        wholesalePrice: Number(v.wholesalePrice || 0),
        retailPrice: Number(v.retailPrice || 0),
      }));

    if (flagged.length > 0) {
      setCostTypoFlaggedVariants(flagged);
      setIsCostTypoModalOpen(true);
      return;
    }

    await executeSaveProduct();
  };

  /**
   * Handle Smart Clipboard Paste Event for Catalog Gallery (Web images)
   */
  const handleClipboardPaste = async (e: React.ClipboardEvent) => {
    const pastedText = e.clipboardData?.getData('text')?.trim();
    if (pastedText && /^https?:\/\/.+/i.test(pastedText)) {
      const normalizedUrl = normalizeImageUrl(pastedText);

      if (images.includes(normalizedUrl)) {
        toast.warn('This image link is already added to the catalog');
        return;
      }

      e.preventDefault();
      const toastId = toast.loading('Verifying web image link...');

      const isValid = await verifyAndPreloadImage(normalizedUrl);
      if (isValid) {
        setImages(prev => {
          const filtered = isGoogleDriveUrl(normalizedUrl) ? prev.filter(img => !img.startsWith('data:')) : prev;
          return [...filtered, normalizedUrl];
        });
        toast.update(toastId, {
          render: isGoogleDriveUrl(normalizedUrl) 
            ? 'Google Drive CDN image linked (Zero disk storage)!' 
            : 'Web image link added successfully (Storage saved)!',
          type: 'success',
          isLoading: false,
          autoClose: 2500,
        });
      } else {
        toast.update(toastId, {
          render: 'Could not load image from this URL. Please check the address.',
          type: 'error',
          isLoading: false,
          autoClose: 3500,
        });
      }
      return;
    }

    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (!blob) continue;

        const toastId = toast.loading('Optimizing pasted image to WebP...');
        try {
          const optimizedFile = await compressAndConvertToWebP(blob, 1200, 0.82);
          const reader = new FileReader();
          reader.onloadend = () => {
            const resultUrl = reader.result as string;
            if (resultUrl) {
              setImages(prev => [...prev, resultUrl]);
              toast.update(toastId, {
                render: `Pasted & compressed (${Math.round(optimizedFile.size / 1024)} KB WebP)!`,
                type: 'success',
                isLoading: false,
                autoClose: 2500,
              });
            }
          };
          reader.readAsDataURL(optimizedFile);
        } catch (err: any) {
          toast.update(toastId, {
            render: 'Failed to process pasted image',
            type: 'error',
            isLoading: false,
            autoClose: 3000,
          });
        }
      }
    }
  };

  /**
   * Handle Smart Variant-Specific Direct Clipboard Paste
   * Assigns photo strictly to the targeted variant without adding to WEB catalog images
   */
  const handleVariantDirectPaste = async (variantKey: string, e: React.ClipboardEvent) => {
    const pastedText = e.clipboardData?.getData('text')?.trim();
    if (pastedText && /^https?:\/\/.+/i.test(pastedText)) {
      e.preventDefault();
      e.stopPropagation();

      const normalizedUrl = normalizeImageUrl(pastedText);
      const toastId = toast.loading('Assigning web image address to variant...');
      const isValid = await verifyAndPreloadImage(normalizedUrl);

      if (isValid) {
        setVariants(prev =>
          prev.map(v => {
            if (v.key === variantKey) {
              const existing = v.imageUrls || (v.imageUrl ? [v.imageUrl] : []);
              const cleanedExisting = isGoogleDriveUrl(normalizedUrl)
                ? existing.filter(u => !u.startsWith('data:'))
                : existing;
              const nextUrls = cleanedExisting.includes(normalizedUrl)
                ? cleanedExisting
                : [normalizedUrl, ...cleanedExisting];
              return {
                ...v,
                imageUrl: nextUrls[0],
                imageUrls: nextUrls,
              };
            }
            return v;
          })
        );

        toast.update(toastId, {
          render: isGoogleDriveUrl(normalizedUrl) 
            ? 'Google Drive image assigned to variant (Zero disk storage)!' 
            : 'Web image assigned to variant (Storage saved)!',
          type: 'success',
          isLoading: false,
          autoClose: 2500,
        });
      } else {
        toast.update(toastId, {
          render: 'Could not load image from this URL address.',
          type: 'error',
          isLoading: false,
          autoClose: 3500,
        });
      }
      return;
    }

    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault();
        e.stopPropagation();
        const blob = item.getAsFile();
        if (!blob) continue;

        const toastId = toast.loading('Compressing and assigning variant image...');
        try {
          const optimizedFile = await compressAndConvertToWebP(blob, 1200, 0.82);
          const reader = new FileReader();
          reader.onloadend = () => {
            const resultUrl = reader.result as string;
            if (resultUrl) {
              setVariants(prev =>
                prev.map(v => {
                  if (v.key === variantKey) {
                    const nextUrls = [...(v.imageUrls || []), resultUrl];
                    return {
                      ...v,
                      imageUrl: nextUrls[0],
                      imageUrls: nextUrls,
                    };
                  }
                  return v;
                })
              );

              toast.update(toastId, {
                render: `Variant image pasted & optimized (${Math.round(optimizedFile.size / 1024)} KB WebP)!`,
                type: 'success',
                isLoading: false,
                autoClose: 2500,
              });
            }
          };
          reader.readAsDataURL(optimizedFile);
        } catch (err: any) {
          toast.update(toastId, {
            render: 'Failed to paste variant image',
            type: 'error',
            isLoading: false,
            autoClose: 3000,
          });
        }
      }
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-2">
        <Loader2 className="size-8 animate-spin text-emerald-500" />
        <p className="text-xs text-slate-500 dark:text-zinc-400">Loading catalog record...</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 w-full pb-24 lg:pb-12">
      {/* Top Bar Navigation: Title & Back Navigation Only (Actions relocated to footer) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              const params = new URLSearchParams(window.location.search);
              const returnTarget = params.get('returnTo') || params.get('returnUrl');
              navigate(returnTarget || '/system/products');
            }}
            className="h-9 w-9 rounded-xl cursor-pointer"
            title="Return to products catalog"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {isEdit ? `Edit: ${name || 'Product'}` : 'Add New Garment Item'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Configure barcode SKUs, wholesale/retail prices, tags, and variants
            </p>
          </div>
        </div>
      </div>

      {/* Main Tabs Container */}
      <div className="space-y-6">
        {/* Section 1: General Info */}
        <div className="rounded-2xl border p-4 sm:p-6 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 space-y-3.5 sm:space-y-4 shadow-sm">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-zinc-800">
            <Package className="size-4 text-emerald-500" />
            <h3 className="text-sm font-bold">General Information</h3>
          </div>
          {/* Fluid Form Grid: Product Title spans full, Category & Search tags sit side-by-side on ~534px tablet viewports */}
          <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            <div className="xs:col-span-2 lg:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold">Product Title *</label>
              <Input
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Slim-Fit Linen Casual Shirt"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold">Category *</label>
              <CategoryCombobox
                categories={categories}
                value={categoryId}
                onChange={setCategoryId}
                onCategoryCreated={(newCat) => setCategories(prev => [...prev, newCat])}
                dark={dark}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold">POS Keyword Search Tags</label>
              <Input
                value={searchKey}
                onChange={e => setSearchKey(e.target.value)}
                placeholder="linen, casual, button-down, formal"
              />
            </div>

            <div className="xs:col-span-2 lg:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold">Description</label>
              <Input
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Material specs, washing instructions, and fit details"
              />
            </div>
          </div>
        </div>

          {/* Professional Compact 1-Row Media Gallery with Horizontal Flow & Collapse Protection */}
     <div 
                  tabIndex={0}
                  onPaste={handleClipboardPaste}
                  className="rounded-2xl border p-5 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 space-y-3.5 shadow-sm focus:border-emerald-500/50 focus:ring-2 focus:ring-emerald-500/10 outline-none transition-all"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                        <div className="flex items-center gap-2">
                          <ImageIcon className="size-4 text-emerald-500" />
                          <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-200">
                            Catalog Images &amp; Previews ({images.length})
                          </h3>
                        </div>
                        <span className="text-[10px] text-slate-400 font-medium bg-slate-100 dark:bg-zinc-800 px-2.5 py-1 rounded-md">
                          Tip: Click here &amp; press <kbd className="font-mono font-bold text-emerald-600 dark:text-emerald-400">Ctrl + V</kbd> to paste Web/FB photos
                        </span>
                    </div>
                    
                    {/* Enterprise Fluid 1-Row Responsive Grid: Edge-to-Edge with Zero Scrollbar & Equal Heights */}
                    <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 gap-2 sm:gap-3 w-full items-center">
                        {(() => {
                            // Responsive breakpoint slot computation (Mobile: 4 cols, Tablet: 5-6 cols, Desktop: 7-8 cols)
                            const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
                            const isTablet = typeof window !== 'undefined' && window.innerWidth >= 640 && window.innerWidth < 1024;
                            const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024 && window.innerWidth < 1280;
                            
                            const maxGridCapacity = isMobile ? 4 : isTablet ? 6 : isDesktop ? 7 : 8;
                            const hasOverflow = (images.length + 1) > maxGridCapacity;
                            const maxPreviewCount = hasOverflow ? Math.max(1, maxGridCapacity - 2) : images.length;
                            
                            const visibleImages = images.slice(0, maxPreviewCount);
                            const overflowCount = images.length - visibleImages.length;

                            return (
                              <>
                                {visibleImages.map((img, idx) => {
                                    const resolvedUrl = resolveImageUrl(img);

                                    const assignedVariants = variants
                                      .map((v, i) => ({ variant: v, index: i }))
                                      .filter(({ variant }) => (variant.imageUrls || []).includes(img) || variant.imageUrl === img);

                                    const isAssigned = assignedVariants.length > 0;
                                    const firstAssigned = isAssigned ? assignedVariants[0] : null;

                                    return (
                                      <div 
                                        key={idx} 
                                        className="relative aspect-square w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 group bg-slate-50 dark:bg-zinc-900 shadow-xs hover:border-emerald-500/60 transition-colors"
                                      >
                                        <img
                                          src={resolvedUrl}
                                          alt=""
                                          loading="lazy"
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover absolute inset-0 z-0 transition-transform duration-200 group-hover:scale-105"
                                          onError={(e) => {
                                            e.currentTarget.style.display = 'none';
                                          }}
                                        />
                                        {resolvedUrl.startsWith('http') && (
                                          <span className="absolute bottom-1 right-1 z-10 px-1 py-0.5 rounded bg-black/75 text-white font-mono text-[7px] font-bold">
                                            WEB
                                          </span>
                                        )}
                                        
                                       {/* Top Action Bar: Clean Minimalist Controls (Guaranteed Mobile Fit) */}
                                        <div className="relative z-10 p-1 flex items-center justify-between">
                                          <DropdownMenu modal={false}>
                                            <DropdownMenuTrigger asChild>
                                              <button
                                                type="button"
                                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold shadow-xs backdrop-blur-md transition-all cursor-pointer ${
                                                  isAssigned
                                                    ? 'bg-emerald-600 text-white border border-emerald-400/30'
                                                    : 'bg-black/60 hover:bg-black/80 text-white/90'
                                                }`}
                                                title="Assign image to variant"
                                              >
                                                <Tag className="w-2.5 h-2.5 shrink-0 hidden sm:inline-block" />
                                                <span>
                                                  {isAssigned 
                                                    ? assignedVariants.length === 1 
                                                      ? `#${firstAssigned!.index + 1}` 
                                                      : `${assignedVariants.length}V`
                                                    : 'Tag'}
                                                </span>
                                              </button>
                                            </DropdownMenuTrigger>

                                            <DropdownMenuContent align="start" className="w-52 text-xs p-1 z-50">
                                              <div className="px-2 py-1 text-[9px] uppercase font-bold text-slate-400">
                                                Assign Image To Variant
                                              </div>
                                              
                                              <DropdownMenuItem
                                                onClick={() => {
                                                  setVariants(prev =>
                                                    prev.map(v => {
                                                      const newUrls = (v.imageUrls || []).filter(u => u !== img);
                                                      return {
                                                        ...v,
                                                        imageUrl: newUrls[0] || (v.imageUrl === img ? undefined : v.imageUrl),
                                                        imageUrls: newUrls,
                                                        imageIndexes: newUrls.map(u => images.indexOf(u)).filter(i => i !== -1),
                                                      };
                                                    })
                                                  );
                                                }}
                                                className="text-xs cursor-pointer flex items-center justify-between"
                                              >
                                                <span>General Photo (Unassign)</span>
                                                {!isAssigned && <Check className="size-3 text-emerald-500" />}
                                              </DropdownMenuItem>

                                              <DropdownMenuSeparator />

                                              {variants.map((v, i) => {
                                                const hasThisImg = (v.imageUrls || []).includes(img) || v.imageUrl === img;
                                                return (
                                                  <DropdownMenuItem
                                                    key={v.key}
                                                    onClick={() => {
                                                      // Tagging image strictly links to this variant without duplicating or forcing to WEB index 0

                                                      setVariants(prev =>
                                                        prev.map((item, itemIdx) => {
                                                          if (itemIdx === i) {
                                                            const existing = item.imageUrls || (item.imageUrl ? [item.imageUrl] : []);
                                                            const isCurrentlyAssigned = existing.includes(img) || item.imageUrl === img;
                                                            
                                                            // Toggle assignment cleanly
                                                            const nextUrls = isCurrentlyAssigned
                                                              ? existing.filter(u => u !== img)
                                                              : [img, ...existing.filter(u => u !== img)];

                                                            return {
                                                              ...item,
                                                              imageUrl: nextUrls[0] || undefined,
                                                              imageUrls: nextUrls,
                                                              imageIndexes: nextUrls.map(u => images.indexOf(u)).filter(idx => idx !== -1),
                                                            };
                                                          }
                                                          return item;
                                                        })
                                                      );
                                                    }}
                                                    className={`text-xs cursor-pointer flex items-center justify-between ${
                                                      hasThisImg ? 'font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20' : ''
                                                    }`}
                                                  >
                                                    <div className="flex items-center gap-1.5 truncate">
                                                      <span className="font-mono text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-zinc-800">
                                                        #{i + 1}
                                                      </span>
                                                      <span className="truncate text-[11px]">
                                                        {v.size || 'FREE'} / {v.color || 'Def'}
                                                      </span>
                                                    </div>
                                                    {hasThisImg && <Check className="size-3 text-emerald-500 shrink-0" />}
                                                  </DropdownMenuItem>
                                                );
                                              })}
                                            </DropdownMenuContent>
                                          </DropdownMenu>

                                          {/* Delete Image Button */}
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveImage(idx)}
                                            className="p-1 rounded-full bg-black/60 hover:bg-rose-600 text-white shadow-xs transition-colors cursor-pointer"
                                            title="Delete image"
                                          >
                                            <X className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                                          </button>
                                        </div>

                                        {/* Bottom Variant Indicator: Clean & Overlap-Free */}
                                        {firstAssigned && (
                                          <div className="absolute bottom-0 inset-x-0 z-10 px-1.5 py-0.5 bg-gradient-to-t from-black/90 to-transparent text-[9px] text-white font-mono flex items-center justify-between leading-none">
                                            <span className="truncate">
                                              #{firstAssigned!.index + 1}
                                            </span>
                                            <span className="opacity-90 font-sans text-[8px] truncate">
                                              {firstAssigned.variant.size}
                                            </span>
                                          </div>
                                        )}
                                      </div>
                                    );
                                })}

                                {/* Overflow Collapse Card (+N More Trigger Button) */}
                                {hasOverflow && (
                                  <button
                                    type="button"
                                    onClick={() => setIsGalleryModalOpen(true)}
                                    className="relative aspect-square w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-900 dark:bg-zinc-900 text-white flex flex-col items-center justify-center gap-1 cursor-pointer hover:border-emerald-500 hover:scale-102 transition-all shadow-md group p-1"
                                    title="Click to view full image gallery"
                                  >
                                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/10 group-hover:bg-emerald-500/20 flex items-center justify-center transition-colors">
                                      <Grid className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
                                    </div>
                                    <span className="font-bold font-mono text-[11px] sm:text-xs tracking-tight">
                                      +{overflowCount} More
                                    </span>
                                    <span className="text-[8px] text-slate-400 font-medium hidden sm:inline-block">
                                      View All
                                    </span>
                                  </button>
                                )}

                                {/* Responsive Multi-file Uploader Card: Detailed on Desktop, Compact on Mobile */}
                                <div className="relative aspect-square w-full rounded-2xl overflow-hidden border-2 border-dashed border-slate-200 dark:border-zinc-800 hover:border-emerald-500 transition-colors flex items-center justify-center bg-slate-50 dark:bg-zinc-900/50 group cursor-pointer">
                                  {/* Hidden native input for seamless multi-upload */}
                                  <ImageUpload
                                      value={undefined}
                                      onChange={(val?: string) => { 
                                        if (val) handleScopedImageUpload([val], 'WEB'); 
                                      }}
                                      onMultipleChange={(newImgs: string[]) => {
                                        if (newImgs && newImgs.length > 0) {
                                          handleScopedImageUpload(newImgs, 'WEB');
                                        }
                                      }}
                                      dark={dark}
                                      className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
                                  />
                                  
                                  {/* Visual Upload Trigger: Adapts gracefully between mobile icon & rich desktop guidance */}
                                  <div className="flex flex-col items-center justify-center p-1 sm:p-2 text-center select-none pointer-events-none z-10 w-full">
                                    <div className="w-6 h-6 sm:w-7 sm:h-7 xl:w-8 xl:h-8 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center group-hover:scale-110 transition-transform mb-0.5 sm:mb-1">
                                      <ImageIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 group-hover:text-emerald-500 transition-colors" />
                                    </div>
                                    
                                    {/* Mobile/Tablet view: simple compact label */}
                                    <div className="xl:hidden flex flex-col items-center leading-none">
                                      <span className="text-[9px] sm:text-[10px] font-bold text-slate-600 dark:text-zinc-300">
                                        Upload
                                      </span>
                                      <span className="text-[7px] sm:text-[8px] text-slate-400 mt-0.5 hidden sm:inline-block">
                                        Photos
                                      </span>
                                    </div>

                                    {/* Desktop view (xl+): Detailed rich text guidance matching original format */}
                                    <div className="hidden xl:flex flex-col items-center text-center px-1">
                                      <span className="text-[10px] font-semibold text-slate-600 dark:text-zinc-300 leading-tight">
                                        Click to upload or drag & drop
                                      </span>
                                      <span className="text-[8px] text-slate-400 dark:text-zinc-500 mt-0.5 leading-none">
                                        PNG, JPG or WEBP
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </>
                            );
                        })()}
                    </div>
                </div>

        {/* Variants Matrix */}
        <div className="rounded-2xl border p-6 bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 pb-1">
            <Layers className="size-4 text-emerald-500" />
            <h3 className="text-sm font-bold">Pricing, Inventory &amp; Barcode Matrix ({variants.length})</h3>
          </div>
          <VariantTable
            variants={variants}
            onChange={setVariants}
            productName={name}
            availableSizes={sizes}
            availableColors={colors}
            catalogImages={images}
            onSizeCreated={(newSize) => setSizes(prev => [...prev, newSize])}
            onColorCreated={(newColor) => setColors(prev => [...prev, newColor])}
            onVariantPaste={handleVariantDirectPaste}
            dark={dark}
          />
        </div>
      </div>

      {/**
       * Mobile & Tablet Sticky Action Bar (< 1024px)
       * Placed inside a fixed bottom drawer for instant thumb access on handheld devices.
       * Bottom padding on the parent form (pb-24 lg:pb-8) prevents content overlap.
       */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 bg-white dark:bg-zinc-900 border-t border-slate-200 dark:border-zinc-800 shadow-md z-50 flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const returnUrl = new URLSearchParams(window.location.search).get('returnUrl');
            navigate(returnUrl || '/system/products');
          }}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={saving}
          className="gap-2 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Publish Product'}
        </Button>
      </div>

      {/**
       * Desktop Form Action Footer (>= 1024px)
       * Flows naturally at the end of the form wrapper without sticky fixed positioning.
       */}
      <div className="hidden lg:flex items-center justify-end gap-2 pt-6 border-t border-slate-200 dark:border-zinc-800">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const returnUrl = new URLSearchParams(window.location.search).get('returnUrl');
            navigate(returnUrl || '/system/products');
          }}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={saving}
          className="gap-2 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Publish Product'}
        </Button>
      </div>

      {/* Full Media Gallery Modal: Hardened 2-Layer Responsive Architecture (Zero Vertical Squashing) */}
      <Dialog open={isGalleryModalOpen} onOpenChange={setIsGalleryModalOpen}>
        <DialogContent className="w-[95vw] sm:max-w-3xl md:max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 shadow-2xl">
          {/* Header section with shrink-0 protection */}
          <DialogHeader className="pb-3 border-b shrink-0 border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Grid className="size-4 text-emerald-500" />
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Full Product Media Gallery ({images.length} Photos)
              </DialogTitle>
            </div>
            <DialogDescription className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">
              Manage, tag variants, and delete images across your entire catalog collection.
            </DialogDescription>
          </DialogHeader>

          {/* Layer 1: Dedicated Viewport Layer (min-h-0 prevents flexbox vertical auto-shrinking) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-2 px-1 sm:px-2 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-zinc-700">
            {/* Layer 2: Independent CSS Grid Layer (Enforces true aspect-square height and mobile spacing) */}
            <div className="grid grid-cols-2 min-[420px]:grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-4">
              {images.map((img, idx) => {
                const resolvedUrl = resolveImageUrl(img);

                const assignedVariants = variants
                  .map((v, i) => ({ variant: v, index: i }))
                  .filter(({ variant }) => (variant.imageUrls || []).includes(img) || variant.imageUrl === img);

                const isAssigned = assignedVariants.length > 0;
                const firstAssigned = isAssigned ? assignedVariants[0] : null;

                return (
                  <div 
                    key={idx} 
                    className="relative aspect-square w-full rounded-xl sm:rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 group shadow-xs hover:border-emerald-500/80 transition-colors"
                  >
                    <img
                      src={resolvedUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={handleImageError}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />

                    {/* Top Action Controls: High contrast & scaled for mobile */}
                    <div className="absolute top-1.5 inset-x-1.5 sm:top-2 sm:inset-x-2 flex items-center justify-between z-10 pointer-events-none">
                      <span className="font-mono text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-md bg-black/75 text-white font-bold backdrop-blur-xs leading-none">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(idx)}
                        className="p-1 sm:p-1.5 rounded-full bg-black/65 hover:bg-rose-600 text-white shadow-xs transition-colors cursor-pointer pointer-events-auto"
                        title="Delete Image"
                      >
                        <X className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                      </button>
                    </div>

                    {/* Bottom Variant Status Badge */}
                    <div className="absolute bottom-0 inset-x-0 p-1 sm:p-1.5 bg-gradient-to-t from-black/90 via-black/50 to-transparent z-10 flex items-center justify-between text-[8px] sm:text-[9px] text-white font-mono leading-tight">
                      <span className="truncate max-w-[65%]">
                        {isAssigned ? (assignedVariants.length === 1 ? '1 Assigned' : `${assignedVariants.length} Vars`) : 'General'}
                      </span>
                      {firstAssigned && (
                        <span className="opacity-95 font-sans text-[8px] font-bold truncate">
                          {firstAssigned.variant.size}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Modal Footer with shrink-0 protection */}
          <div className="pt-3 border-t shrink-0 border-slate-100 dark:border-zinc-800 flex items-center justify-between">
            <span className="text-[11px] sm:text-xs text-slate-500 font-medium">
              Total images in catalog: <strong className="text-slate-800 dark:text-zinc-200">{images.length}</strong>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsGalleryModalOpen(false)}
              className="h-8 text-xs px-3 cursor-pointer"
            >
              Done / Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ⚠️ Cost Price Typo Confirmation Alert Modal */}
      <Dialog open={isCostTypoModalOpen} onOpenChange={setIsCostTypoModalOpen}>
        <DialogContent className="max-w-lg w-[94vw] p-5 sm:p-6 rounded-2xl bg-white dark:bg-zinc-950 border border-amber-300 dark:border-amber-700 shadow-2xl">
          <DialogHeader className="space-y-2">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <div className="size-10 rounded-full bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center shrink-0">
                <AlertTriangle className="size-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-100">
                  Cost Price Exceeds Selling Price Alert
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 dark:text-zinc-400">
                  Potential typo detected. The entered unit cost price is higher than wholesale/retail prices.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="my-3 space-y-2">
            <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              The following variant(s) have a <strong className="text-rose-600 dark:text-rose-400">Cost Price exceeding their selling prices</strong>. Please verify if an extra zero was entered accidentally to protect COGS and Net Profit reports:
            </p>

            <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800/80">
              {costTypoFlaggedVariants.map((item, idx) => (
                <div key={idx} className="p-2.5 bg-slate-50/70 dark:bg-zinc-900/50 text-xs flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-800 dark:text-zinc-200">{item.sku}</span>
                    <span className="text-[11px] font-medium text-slate-500">
                      Size: {item.size} • Color: {item.color}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                    <div className="p-1 rounded bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200/60 dark:border-rose-900/40">
                      <span className="text-[9px] uppercase block font-sans font-semibold">Cost Price</span>
                      Rs. {item.costPrice.toLocaleString()}
                    </div>
                    <div className="p-1 rounded bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200/60 dark:border-amber-900/40">
                      <span className="text-[9px] uppercase block font-sans font-semibold">Wholesale</span>
                      Rs. {item.wholesalePrice.toLocaleString()}
                    </div>
                    <div className="p-1 rounded bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-900/40">
                      <span className="text-[9px] uppercase block font-sans font-semibold">Retail</span>
                      Rs. {item.retailPrice.toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-slate-100 dark:border-zinc-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                setIsCostTypoModalOpen(false);
                await executeSaveProduct();
              }}
              disabled={saving}
              className="text-xs border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-400 hover:text-slate-900 cursor-pointer"
            >
              Save Anyway
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setIsCostTypoModalOpen(false)}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer shadow-sm"
            >
              Go Back & Fix
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
};