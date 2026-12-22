import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Drawer } from 'vaul';
import {
  Archive,
  ArchiveRestore,
  Camera,
  Check,
  Droplets,
  Edit3,
  Loader2,
  Maximize2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { GarmentVisual } from './GarmentVisual';
import {
  buildDownloadFilename,
  downloadPhoto,
  PhotoLightboxModal,
} from './PhotoLightboxModal';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import { removeImageBackground } from '../lib/backgroundRemoval';
import { parseSelectedSeasons, toggleSeasonSelection } from '../lib/colorDetect';
import {
  getColorHex,
  ITEM_CONDITIONS,
  ITEM_SEASONS,
  QUICK_CATEGORIES,
  QUICK_COLORS,
  QUICK_FABRICS,
} from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import { buildUploadFileName, compressAndStripImage } from '../lib/imageCompress';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { Item, UpdateItemPayload } from '../lib/types';

interface ItemInspectorPanelProps {
  item: Item;
  onClose: () => void;
  variant?: 'drawer' | 'panel' | 'slideover';
}

export function ItemInspectorPanel({
  item,
  onClose,
  variant = 'drawer',
}: ItemInspectorPanelProps) {
  const { lang, isOnline, t } = useUiStore();
  const { wearLogs, updateItem, setItemStatus, deleteItem, uploadItemPhoto, pollItemPhoto, logWear } =
    useWardrobeStore();

  const [photoView, setPhotoView] = useState<'flatlay' | 'original'>('flatlay');
  const [zoomOpen, setZoomOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wearing, setWearing] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollingStopRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const activePhotoUrl =
    photoView === 'original'
      ? (item.originalPhotoUrl ?? item.photoUrl ?? null)
      : (item.photoUrl ?? item.originalPhotoUrl ?? null);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPress, []);

  // Edit form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [color, setColor] = useState('');
  const [season, setSeason] = useState('All Season');
  const [fabric, setFabric] = useState('');
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [condition, setCondition] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    pollingStopRef.current = false;
    setPhotoView(item.photoUrl ? 'flatlay' : 'original');
    setName(item.name);
    setCategory(item.category);
    setSubCategory(item.subCategory ?? '');
    setColor(item.color);
    setSeason(item.season);
    setFabric(item.fabric);
    setBrand(item.brand ?? '');
    setSize(item.size ?? '');
    setPurchasePrice(item.purchasePrice != null ? String(item.purchasePrice) : '');
    setPurchaseDate(item.purchaseDate ?? '');
    setCondition(item.condition ?? '');
    setNotes(item.notes ?? '');
    setEditing(false);
    setConfirmDelete(false);
    return () => {
      pollingStopRef.current = true;
    };
  }, [item.id]);

  // Resume polling if inspector opens on a processing item
  useEffect(() => {
    if (item.photoStatus !== 'processing' || !isOnline) return;
    pollingStopRef.current = false;
    void pollItemPhoto(item.id, undefined, {
      shouldStop: () => pollingStopRef.current,
    });
    return () => {
      pollingStopRef.current = true;
    };
  }, [item.id, item.photoStatus, isOnline, pollItemPhoto]);

  // Escape key closes desktop panel / slideover
  useEffect(() => {
    if (variant === 'drawer') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editing) {
          setEditing(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant, editing, onClose]);

  const usage = useMemo(() => {
    let count = 0;
    let lastWornOn: string | null = null;
    for (const log of wearLogs) {
      if (log.itemIds.includes(item.id)) {
        count += 1;
        if (!lastWornOn || log.wornOn > lastWornOn) lastWornOn = log.wornOn;
      }
    }
    return { count, lastWornOn };
  }, [item.id, wearLogs]);

  const cpw = useMemo(() => {
    if (item.purchasePrice == null || !Number.isFinite(item.purchasePrice)) return null;
    if (usage.count === 0) return item.purchasePrice;
    return Math.round((item.purchasePrice / usage.count) * 100) / 100;
  }, [item.purchasePrice, usage.count]);

  const handlePhotoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isOnline) {
      toast.error(t('snap.offlineError'));
      return;
    }

    setUploadingPhoto(true);
    try {
      const compressed = await compressAndStripImage(file);
      // Free ($0) on-device AI background removal so replaced photos get clean studio cutouts too.
      const cutOutBlob = await removeImageBackground(compressed.blob);
      const uploadBlob = cutOutBlob ?? compressed.blob;
      const uploadExt = cutOutBlob ? 'png' : compressed.extension;
      const filename = buildUploadFileName(file.name, uploadExt);
      const uploaded = await uploadItemPhoto(item.id, uploadBlob, filename, cutOutBlob ? compressed.blob : undefined);
      URL.revokeObjectURL(compressed.previewUrl);

      if (uploaded.photoStatus === 'processing') {
        pollingStopRef.current = false;
        const finalItem = await pollItemPhoto(item.id, undefined, {
          shouldStop: () => pollingStopRef.current,
        });
        if (finalItem?.photoStatus === 'ready') {
          setPhotoView('flatlay');
          toast.success(t('item.photoReady'));
        } else if (finalItem?.photoStatus === 'failed') {
          toast.error(t('item.photoFailedMsg'));
        }
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('item.photoFailedMsg'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleWear = async () => {
    if (!isOnline) {
      toast.error(t('error.offline'));
      return;
    }
    setWearing(true);
    try {
      await logWear({ itemIds: [item.id] });
      toast.success(t('item.wornToast'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setWearing(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedPrice = purchasePrice.trim() === '' ? null : Number(purchasePrice);
      const patch: UpdateItemPayload = {
        name: name.trim(),
        category: category.trim(),
        subCategory: subCategory.trim() || null,
        color: color.trim(),
        season: season.trim(),
        fabric: fabric.trim(),
        brand: brand.trim() || null,
        size: size.trim() || null,
        purchasePrice: parsedPrice !== null && Number.isFinite(parsedPrice) ? parsedPrice : null,
        purchaseDate: purchaseDate.trim() || null,
        condition: condition.trim() || null,
        notes: notes.trim() || null,
      };
      await updateItem(item.id, patch);
      setEditing(false);
      toast.success(t('item.updated'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async () => {
    try {
      const nextArchived = !item.isArchived;
      await updateItem(item.id, { isArchived: nextArchived });
      toast.success(nextArchived ? t('item.archivedToast') : t('item.restoredToast'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await deleteItem(item.id);
      onClose();
      toast.success(t('item.deletedToast'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    }
  };

  const hasBothPhotos = Boolean(item.originalPhotoUrl && item.photoUrl);

  return (
    <>
      <div
        className={cn(
          'flex shrink-0 items-center justify-between gap-2 px-5 pb-2.5',
          variant === 'drawer' ? 'pt-3' : 'border-b border-[var(--border-subtle)] pt-4'
        )}
      >
        <div className="min-w-0">
          {variant === 'drawer' ? (
            <Drawer.Title className="truncate text-[18px] font-semibold text-[var(--ink-primary)]">
              {item.name}
            </Drawer.Title>
          ) : (
            <h2 className="truncate text-[18px] font-semibold text-[var(--ink-primary)]">
              {item.name}
            </h2>
          )}
          <p className="truncate text-[12px] text-[var(--ink-secondary)]">
            {item.brand ? `${item.brand} · ` : ''}
            {translateDynamic(lang, 'cat', item.category)}
            {item.isArchived ? ` · ${t('common.archived')}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className={cn(
          'overflow-y-auto px-5 pt-3',
          variant === 'drawer' ? 'safe-pb-dock pb-8' : 'flex-1 pb-5'
        )}
      >
        {!editing ? (
          <div className="space-y-4">
            {/* Photo stage */}
            <div className="relative">
              <div
                role={activePhotoUrl ? 'button' : undefined}
                tabIndex={activePhotoUrl ? 0 : undefined}
                aria-label={activePhotoUrl ? 'Tap to zoom, press and hold to download' : undefined}
                onPointerDown={(e) => {
                  if (!activePhotoUrl) return;
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  longPressFiredRef.current = false;
                  pressOriginRef.current = { x: e.clientX, y: e.clientY };
                  clearLongPress();
                  longPressTimerRef.current = setTimeout(() => {
                    longPressFiredRef.current = true;
                    void downloadPhoto(
                      activePhotoUrl,
                      buildDownloadFilename(item.name, photoView, activePhotoUrl)
                    );
                  }, 520);
                }}
                onPointerMove={(e) => {
                  const origin = pressOriginRef.current;
                  if (!origin) return;
                  if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) {
                    clearLongPress();
                  }
                }}
                onPointerUp={() => {
                  clearLongPress();
                  pressOriginRef.current = null;
                }}
                onPointerCancel={() => {
                  clearLongPress();
                  pressOriginRef.current = null;
                }}
                onClick={() => {
                  if (!activePhotoUrl || longPressFiredRef.current) {
                    longPressFiredRef.current = false;
                    return;
                  }
                  setZoomOpen(true);
                }}
                onKeyDown={(e) => {
                  if (activePhotoUrl && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setZoomOpen(true);
                  }
                }}
                onContextMenu={(e) => {
                  if (activePhotoUrl) e.preventDefault();
                }}
                className={cn(
                  'select-none',
                  activePhotoUrl && 'cursor-zoom-in'
                )}
              >
                <GarmentVisual
                  item={item}
                  variant={photoView}
                  className={cn(
                    'w-full rounded-[24px]',
                    variant === 'panel' ? 'aspect-[4/3.7]' : 'aspect-[4/4.2]'
                  )}
                />
              </div>

              {activePhotoUrl && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomOpen(true);
                  }}
                  aria-label="Zoom photo"
                  className="dock-surface absolute start-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-primary)] transition active:scale-95"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              )}

              <PhotoLightboxModal
                open={zoomOpen}
                src={activePhotoUrl}
                alt={item.name}
                filename={
                  activePhotoUrl
                    ? buildDownloadFilename(item.name, photoView, activePhotoUrl)
                    : 'dolaby-item.webp'
                }
                isFlatLay={photoView === 'flatlay'}
                onClose={() => setZoomOpen(false)}
              />

              {hasBothPhotos && (
                <div className="absolute inset-x-0 bottom-3 flex justify-center">
                  <div className="dock-surface flex items-center gap-0.5 rounded-full p-1">
                    <button
                      type="button"
                      onClick={() => setPhotoView('flatlay')}
                      className={cn(
                        'rounded-full px-3 py-1 text-[11px] font-semibold transition',
                        photoView === 'flatlay'
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : 'text-[var(--ink-secondary)]'
                      )}
                    >
                      {t('item.flatLay')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoView('original')}
                      className={cn(
                        'rounded-full px-3 py-1 text-[11px] font-semibold transition',
                        photoView === 'original'
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : 'text-[var(--ink-secondary)]'
                      )}
                    >
                      {t('item.original')}
                    </button>
                  </div>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handlePhotoFile(e)}
              />

              <button
                type="button"
                disabled={uploadingPhoto || !isOnline}
                onClick={() => fileInputRef.current?.click()}
                className="dock-surface absolute end-3 top-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[var(--ink-primary)] transition active:scale-95 disabled:opacity-50"
              >
                {uploadingPhoto || item.photoStatus === 'processing' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('closet.processingBadge')}</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-3.5 w-3.5" />
                    <span>
                      {item.photoUrl || item.originalPhotoUrl
                        ? t('item.replacePhoto')
                        : t('item.addPhoto')}
                    </span>
                  </>
                )}
              </button>
            </div>

            {item.photoStatus === 'processing' && (
              <div className="flex items-center gap-2 rounded-2xl bg-[var(--accent-warm-soft)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--accent-warm)]">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span>{t('item.processingPhoto')}</span>
              </div>
            )}

            {/* Primary actions */}
            <div className="flex items-center gap-2">
              {item.status !== 'dirty' ? (
                <button
                  type="button"
                  disabled={wearing || !isOnline}
                  onClick={() => void handleWear()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] py-3 text-[14px] font-semibold text-[var(--accent-ink)] transition active:scale-[0.98] disabled:opacity-60"
                >
                  {wearing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{t('item.wearThis')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={togglingStatus}
                  onClick={async () => {
                    setTogglingStatus(true);
                    try {
                      await setItemStatus(item.id, 'clean');
                      toast.success(t('item.markedClean'));
                    } catch (err) {
                      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
                    } finally {
                      setTogglingStatus(false);
                    }
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-[var(--accent-sage)]/40 bg-[var(--accent-sage-soft)] py-3 text-[14px] font-semibold text-[var(--accent-sage)] transition active:scale-[0.98] disabled:opacity-60"
                >
                  {togglingStatus ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  <span>{t('item.markClean')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={t('common.edit')}
                className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-95"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>

            {/* Lightweight 1-tap Mark dirty toggle (only shown when item is clean) */}
            {item.status !== 'dirty' && (
              <button
                type="button"
                disabled={togglingStatus}
                onClick={async () => {
                  setTogglingStatus(true);
                  try {
                    await setItemStatus(item.id, 'dirty');
                    toast.success(t('item.markedDirty'));
                  } catch (err) {
                    toast.error(err instanceof ApiError ? err.message : t('error.generic'));
                  } finally {
                    setTogglingStatus(false);
                  }
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-2.5 text-[13px] font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] active:scale-[0.98] disabled:opacity-60"
              >
                {togglingStatus ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Droplets className="h-4 w-4" />
                )}
                <span>{t('item.markDirty')}</span>
              </button>
            )}

            {/* Ownership KPIs */}
            <div className="grid grid-cols-3 gap-2">
              <div className="studio-frame rounded-2xl p-3 text-center">
                <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                  {t('item.wearCount')}
                </p>
                <p className="tabular-nums mt-0.5 text-[18px] font-bold text-[var(--ink-primary)]">
                  {usage.count}
                </p>
              </div>
              <div className="studio-frame rounded-2xl p-3 text-center">
                <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                  {t('item.costPerWear')}
                </p>
                <p className="tabular-nums mt-0.5 text-[18px] font-bold text-[var(--accent-sage)]">
                  {cpw !== null ? t('common.currency', { value: cpw.toFixed(0) }) : '—'}
                </p>
              </div>
              <div className="studio-frame rounded-2xl p-3 text-center">
                <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                  {t('item.price')}
                </p>
                <p className="tabular-nums mt-0.5 text-[18px] font-bold text-[var(--ink-primary)]">
                  {item.purchasePrice != null
                    ? t('common.currency', { value: item.purchasePrice.toFixed(0) })
                    : '—'}
                </p>
              </div>
            </div>

            {/* Spec rows */}
            <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4">
              {([
                {
                  label: t('item.color'),
                  value: (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded-full border border-black/15"
                        style={{ backgroundColor: getColorHex(item.color) }}
                      />
                      {translateDynamic(lang, 'color', item.color)}
                    </span>
                  ),
                },
                { label: t('item.season'), value: translateDynamic(lang, 'season', item.season) },
                { label: t('item.fabric'), value: translateDynamic(lang, 'fabric', item.fabric) },
                item.subCategory ? { label: t('item.subCategory'), value: item.subCategory } : null,
                item.size ? { label: t('item.size'), value: item.size } : null,
                item.condition
                  ? { label: t('item.condition'), value: translateDynamic(lang, 'condition', item.condition) }
                  : null,
                item.purchaseDate ? { label: t('item.purchaseDate'), value: item.purchaseDate } : null,
              ] as Array<{ label: string; value: React.ReactNode } | null>)
                .filter((row): row is { label: string; value: React.ReactNode } => row !== null)
                .map((row) => (
                  <div key={row.label} className="flex items-center justify-between py-2.5 text-[13px]">
                    <span className="text-[var(--ink-secondary)]">{row.label}</span>
                    <span className="font-medium text-[var(--ink-primary)]">{row.value}</span>
                  </div>
                ))}
            </div>

            {item.notes && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[13px] text-[var(--ink-secondary)]">
                {item.notes}
              </div>
            )}

            {/* Archive & Delete */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleToggleArchive()}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-2.5 text-[13px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-[0.98]"
              >
                {item.isArchived ? (
                  <>
                    <ArchiveRestore className="h-4 w-4" />
                    <span>{t('common.unarchive')}</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-4 w-4" />
                    <span>{t('common.archive')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleDelete()}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-[13px] font-semibold transition active:scale-[0.98]',
                  confirmDelete
                    ? 'bg-[var(--accent-danger)] text-white'
                    : 'border border-[var(--accent-danger)]/25 bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]'
                )}
              >
                <Trash2 className="h-4 w-4" />
                <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.name')}</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.category')}</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                >
                  {!QUICK_CATEGORIES.includes(category as (typeof QUICK_CATEGORIES)[number]) && (
                    <option value={category}>{category}</option>
                  )}
                  {QUICK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {translateDynamic(lang, 'cat', c)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.color')}</span>
                <select
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                >
                  {!QUICK_COLORS.includes(color as (typeof QUICK_COLORS)[number]) && (
                    <option value={color}>{color}</option>
                  )}
                  {QUICK_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {translateDynamic(lang, 'color', c)}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.season')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {ITEM_SEASONS.map((s) => {
                    const selected = parseSelectedSeasons(season).includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSeason((prev) => toggleSeasonSelection(prev, s))}
                        className={cn(
                          'rounded-full border px-2.5 py-1 text-[12px] font-semibold transition active:scale-95',
                          selected
                            ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                        )}
                      >
                        {translateDynamic(lang, 'season', s)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.fabric')}</span>
                <select
                  value={fabric}
                  onChange={(e) => setFabric(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                >
                  {!QUICK_FABRICS.includes(fabric as (typeof QUICK_FABRICS)[number]) && (
                    <option value={fabric}>{fabric}</option>
                  )}
                  {QUICK_FABRICS.map((f) => (
                    <option key={f} value={f}>
                      {translateDynamic(lang, 'fabric', f)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.brand')}</span>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.size')}</span>
                <input
                  type="text"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.price')}</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.condition')}</span>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                >
                  <option value="">{t('common.none')}</option>
                  {ITEM_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {translateDynamic(lang, 'condition', c)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.subCategory')}</span>
                <input
                  type="text"
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.purchaseDate')}</span>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[var(--ink-secondary)]">{t('item.notes')}</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[14px] outline-none focus:border-[var(--ink-primary)]"
              />
            </label>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-3 text-[14px] font-semibold"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] py-3 text-[14px] font-semibold text-[var(--accent-ink)] disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                <span>{t('common.save')}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

export function ItemDetailSheet() {
  const isDesktop = useIsDesktop();
  const { activeTab, selectedItemId, openItem, lang, t } = useUiStore();
  const { items, archivedItems } = useWardrobeStore();

  const item: Item | null = useMemo(() => {
    if (selectedItemId === null) return null;
    return (
      items.find((i) => i.id === selectedItemId) ??
      archivedItems.find((i) => i.id === selectedItemId) ??
      null
    );
  }, [selectedItemId, items, archivedItems]);

  // On desktop inside ClosetView, the split-pane inspector is rendered inline beside the grid.
  if (isDesktop && activeTab === 'closet') {
    return null;
  }

  // On desktop outside ClosetView (Studio/Insights), render a sleek end-side slide-over inspector.
  if (isDesktop) {
    const enterX = lang === 'ar' || lang === 'ar-EG' ? '-100%' : '100%';
    return (
      <AnimatePresence>
        {item && (
          <div className="fixed inset-0 z-50">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => openItem(null)}
              className="fixed inset-0 bg-black/35 backdrop-blur-[2px] dark:bg-black/60"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label={t('closet.inspectorTitle')}
              initial={{ x: enterX }}
              animate={{ x: 0 }}
              exit={{ x: enterX }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="fixed inset-y-0 end-0 z-10 flex w-full max-w-[400px] flex-col border-s border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
            >
              <ItemInspectorPanel
                item={item}
                onClose={() => openItem(null)}
                variant="slideover"
              />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    );
  }

  // Mobile: preserve M4 Vaul bottom drawer experience
  return (
    <Drawer.Root
      open={selectedItemId !== null && item !== null}
      onOpenChange={(open) => {
        if (!open) openItem(null);
      }}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-lg flex-col rounded-t-[30px] border-t outline-none"
        >
          <div className="mx-auto mt-3 h-1.5 w-11 shrink-0 rounded-full bg-[var(--border-strong)]" />
          {item && (
            <ItemInspectorPanel
              item={item}
              onClose={() => openItem(null)}
              variant="drawer"
            />
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
