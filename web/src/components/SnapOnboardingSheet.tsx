import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Drawer } from 'vaul';
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import { removeImageBackground } from '../lib/backgroundRemoval';
import {
  detectDominantColorName,
  parseSelectedSeasons,
  toggleSeasonSelection,
} from '../lib/colorDetect';
import {
  getColorHex,
  ITEM_SEASONS,
  QUICK_CATEGORIES,
  QUICK_COLORS,
  QUICK_FABRICS,
} from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import {
  buildUploadFileName,
  compressAndStripImage,
  filterAcceptedImageFiles,
} from '../lib/imageCompress';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';

type DraftStage = 'compressing' | 'uploading' | 'processing' | 'ready' | 'failed';

interface SnapDraft {
  localId: string;
  itemId?: number;
  previewUrl: string;
  processedUrl?: string;
  stage: DraftStage;
  name: string;
  category: string;
  subCategory: string;
  color: string;
  season: string;
  fabric: string;
  brand: string;
  price: string;
}

const SNAP_CATEGORIES = [
  'shirt',
  't shirt',
  'sweater',
  'hoodie',
  'jeans',
  'trousers',
  'chinos',
  'dress',
  'blazer',
  'jacket',
  'coat',
  'sneakers',
  'dress shoes',
  'loafers',
  'accessory',
] as const;

const SNAP_COLORS = ['black', 'white', 'grey', 'navy', 'beige', 'brown', 'blue', 'green', 'red'] as const;
const SNAP_FABRICS = ['cotton', 'linen', 'wool', 'denim', 'leather', 'polyester'] as const;

function normalizePlaceholder(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const low = value.trim().toLowerCase();
  if (['unknown', 'unspecified', 'other', 'tbd', 'n/a', 'none', ''].includes(low)) return fallback;
  return low;
}

export function SnapOnboardingSheet() {
  const isDesktop = useIsDesktop();
  const { snapOpen, setSnapOpen, lang, isOnline, t } = useUiStore();
  const { createItem, uploadItemPhoto, pollItemPhoto, updateItem, deleteItem } = useWardrobeStore();

  const [drafts, setDrafts] = useState<SnapDraft[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const stopRefs = useRef<Map<string, boolean>>(new Map());

  const activeDraft = drafts[activeIndex] ?? null;

  useEffect(() => {
    if (!snapOpen) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  }, [snapOpen]);

  useEffect(() => {
    if (!snapOpen || !isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSnapOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snapOpen, isDesktop, setSnapOpen]);

  const patchDraft = (localId: string, updater: (prev: SnapDraft) => SnapDraft) => {
    setDrafts((prev) => prev.map((d) => (d.localId === localId ? updater(d) : d)));
  };

  const processFile = async (file: File) => {
    const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const initialPreview = URL.createObjectURL(file);

    const newDraft: SnapDraft = {
      localId,
      previewUrl: initialPreview,
      stage: 'compressing',
      name: '',
      category: 'shirt',
      subCategory: '',
      color: 'black',
      season: 'All Season',
      fabric: 'cotton',
      brand: '',
      price: '',
    };

    setDrafts((prev) => [...prev, newDraft]);
    stopRefs.current.set(localId, false);

    try {
      const compressed = await compressAndStripImage(file, {
        maxDimension: 1400,
        quality: 0.84,
      });

      // Free ($0) on-device AI background removal: strips messy rooms, chairs, and rugs.
      const cutOutBlob = await removeImageBackground(compressed.blob);
      const uploadBlob = cutOutBlob ?? compressed.blob;
      const uploadExt = cutOutBlob ? 'png' : compressed.extension;
      const uploadPreview = cutOutBlob ? URL.createObjectURL(cutOutBlob) : compressed.previewUrl;

      // Detect garment color from the cutout itself (not the room background!).
      const detectedColor = await detectDominantColorName(uploadBlob);

      patchDraft(localId, (d) => ({
        ...d,
        previewUrl: uploadPreview,
        ...(detectedColor ? { color: detectedColor.toLowerCase() } : {}),
        stage: 'uploading',
      }));
      URL.revokeObjectURL(initialPreview);
      if (cutOutBlob) URL.revokeObjectURL(compressed.previewUrl);

      // Placeholder tags allow Gemini auto-tagger on backend worker to populate real fields.
      const created = await createItem({
        name: lang === 'ar-EG' ? 'حتة جديدة' : lang === 'ar' ? 'قطعة جديدة' : 'New Garment',
        category: 'unknown',
        color: detectedColor ? detectedColor.toLowerCase() : 'unknown',
        season: 'unknown',
        fabric: 'unknown',
      });

      patchDraft(localId, (d) => ({ ...d, itemId: created.id }));

      const filename = buildUploadFileName(file.name, uploadExt);
      const uploaded = await uploadItemPhoto(created.id, uploadBlob, filename, cutOutBlob ? compressed.blob : undefined);

      patchDraft(localId, (d) => ({
        ...d,
        stage:
          uploaded.photoStatus === 'processing'
            ? 'processing'
            : uploaded.photoStatus === 'ready'
              ? 'ready'
              : 'failed',
        processedUrl: uploaded.photoUrl ?? uploaded.originalPhotoUrl ?? d.previewUrl,
      }));

      if (uploaded.photoStatus === 'processing') {
        const finalItem = await pollItemPhoto(
          created.id,
          (latest) => {
            patchDraft(localId, (d) => ({
              ...d,
              processedUrl: latest.photoUrl ?? latest.originalPhotoUrl ?? d.processedUrl,
            }));
          },
          {
            shouldStop: () => stopRefs.current.get(localId) === true,
          }
        );

        if (stopRefs.current.get(localId)) return;

        if (finalItem) {
          patchDraft(localId, (d) => ({
            ...d,
            stage: finalItem.photoStatus === 'ready' ? 'ready' : 'failed',
            processedUrl: finalItem.photoUrl ?? finalItem.originalPhotoUrl ?? d.previewUrl,
            category: normalizePlaceholder(finalItem.category, d.category),
            subCategory: finalItem.subCategory ?? d.subCategory,
            color: normalizePlaceholder(finalItem.color, d.color),
            fabric: normalizePlaceholder(finalItem.fabric, d.fabric),
            season:
              finalItem.season && finalItem.season.toLowerCase() !== 'unknown'
                ? finalItem.season
                : d.season,
          }));
        } else {
          patchDraft(localId, (d) => ({ ...d, stage: 'ready' }));
        }
      }
    } catch (err) {
      patchDraft(localId, (d) => ({ ...d, stage: 'failed' }));
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    }
  };

  const enqueueFiles = (fileList: ArrayLike<File>) => {
    const { accepted, rejectedCount } = filterAcceptedImageFiles(fileList);
    if (rejectedCount > 0) {
      toast.warning(t('snap.unsupportedFile'));
    }
    if (accepted.length === 0) return;
    if (!isOnline) {
      toast.error(t('snap.offlineError'));
      return;
    }

    const startIndex = drafts.length;
    setActiveIndex(startIndex);
    // Process sequentially to stay gentle on mobile & laptop CPUs
    void (async () => {
      for (const file of accepted) {
        await processFile(file);
      }
    })();
  };

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    enqueueFiles(files);
  };

  const handleDragEnter = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer?.types?.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      enqueueFiles(e.dataTransfer.files);
    }
  };

  const removeDraft = (localId: string, revoke = true) => {
    stopRefs.current.set(localId, true);
    setDrafts((prev) => {
      const target = prev.find((d) => d.localId === localId);
      if (revoke && target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const next = prev.filter((d) => d.localId !== localId);
      setActiveIndex((idx) => Math.max(0, Math.min(idx, next.length - 1)));
      return next;
    });
  };

  const handleDiscard = async () => {
    if (!activeDraft) return;
    const target = activeDraft;
    if (target.itemId) {
      try {
        await deleteItem(target.itemId);
      } catch {
        // Ignore if already removed
      }
    }
    removeDraft(target.localId);
    toast.success(t('snap.discardedToast'));
  };

  const handleConfirm = async (snapNext: boolean) => {
    if (!activeDraft) return;
    setConfirming(true);
    try {
      const colorLabel = translateDynamic(lang, 'color', activeDraft.color);
      const catLabel = translateDynamic(lang, 'cat', activeDraft.category);
      const finalName = activeDraft.name.trim() || `${colorLabel} ${catLabel}`;
      const priceVal = activeDraft.price.trim() === '' ? null : Number(activeDraft.price);

      if (activeDraft.itemId) {
        await updateItem(activeDraft.itemId, {
          name: finalName,
          category: activeDraft.category,
          subCategory: activeDraft.subCategory.trim() || null,
          color: activeDraft.color,
          season: activeDraft.season,
          fabric: activeDraft.fabric,
          brand: activeDraft.brand.trim() || null,
          purchasePrice: priceVal !== null && Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : null,
        });
      } else {
        await createItem({
          name: finalName,
          category: activeDraft.category,
          subCategory: activeDraft.subCategory.trim() || undefined,
          color: activeDraft.color,
          season: activeDraft.season,
          fabric: activeDraft.fabric,
          brand: activeDraft.brand.trim() || undefined,
          purchasePrice: priceVal !== null && Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : undefined,
        });
      }

      toast.success(t('snap.confirmedToast'));
      const remaining = drafts.length - 1;
      removeDraft(activeDraft.localId);

      if (remaining === 0) {
        if (snapNext) {
          setTimeout(() => (isDesktop ? galleryRef.current?.click() : cameraRef.current?.click()), 120);
        } else {
          setSnapOpen(false);
        }
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setConfirming(false);
    }
  };

  const getShortStageLabel = (stage: DraftStage) => {
    switch (stage) {
      case 'compressing':
        return t('snap.stageOptimizing');
      case 'uploading':
        return t('snap.stageUploading');
      case 'processing':
        return t('snap.stageTagging');
      case 'ready':
        return t('snap.stageReady');
      case 'failed':
        return t('snap.stageFailed');
    }
  };

  const stageLabel = activeDraft
    ? activeDraft.stage === 'compressing'
      ? t('snap.compressing')
      : activeDraft.stage === 'uploading'
        ? t('snap.uploading')
        : activeDraft.stage === 'processing'
          ? t('snap.processing')
          : activeDraft.stage === 'ready'
            ? t('snap.ready')
            : t('snap.failed')
    : '';

  const hiddenInputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={handleFilesSelected}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handleFilesSelected}
      />
    </>
  );

  const editorFields = activeDraft && (
    <div className="space-y-3">
      <input
        type="text"
        value={activeDraft.name}
        onChange={(e) =>
          patchDraft(activeDraft.localId, (d) => ({ ...d, name: e.target.value }))
        }
        placeholder={t('snap.namePlaceholder')}
        className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
      />

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
          {t('item.category')}
        </p>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap">
          {SNAP_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() =>
                patchDraft(activeDraft.localId, (d) => ({ ...d, category: cat }))
              }
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-medium transition',
                activeDraft.category === cat
                  ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
              )}
            >
              {translateDynamic(lang, 'cat', cat)}
            </button>
          ))}
          {!QUICK_CATEGORIES.includes(
            activeDraft.category as (typeof QUICK_CATEGORIES)[number]
          ) && (
            <span className="shrink-0 rounded-full border border-[var(--ink-primary)] bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--accent-ink)]">
              {activeDraft.category}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
          {t('item.color')}
        </p>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap">
          {SNAP_COLORS.map((col) => (
            <button
              key={col}
              type="button"
              onClick={() =>
                patchDraft(activeDraft.localId, (d) => ({ ...d, color: col }))
              }
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-medium transition',
                activeDraft.color === col
                  ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)]'
              )}
            >
              <span
                className="h-3 w-3 rounded-full border border-black/15"
                style={{ backgroundColor: getColorHex(col) }}
              />
              {translateDynamic(lang, 'color', col)}
            </button>
          ))}
          {!QUICK_COLORS.includes(
            activeDraft.color as (typeof QUICK_COLORS)[number]
          ) && (
            <span className="shrink-0 rounded-full border border-[var(--ink-primary)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[12px] font-medium">
              {activeDraft.color}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
            {t('item.season')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ITEM_SEASONS.map((s) => {
              const selected = parseSelectedSeasons(activeDraft.season).includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    patchDraft(activeDraft.localId, (d) => ({
                      ...d,
                      season: toggleSeasonSelection(d.season, s),
                    }))
                  }
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition active:scale-95',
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
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
            {t('item.fabric')}
          </p>
          <select
            value={activeDraft.fabric}
            onChange={(e) =>
              patchDraft(activeDraft.localId, (d) => ({ ...d, fabric: e.target.value }))
            }
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] outline-none focus:border-[var(--ink-primary)]"
          >
            {SNAP_FABRICS.map((f) => (
              <option key={f} value={f}>
                {translateDynamic(lang, 'fabric', f)}
              </option>
            ))}
            {!QUICK_FABRICS.includes(
              activeDraft.fabric as (typeof QUICK_FABRICS)[number]
            ) && <option value={activeDraft.fabric}>{activeDraft.fabric}</option>}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <input
          type="text"
          value={activeDraft.brand}
          onChange={(e) =>
            patchDraft(activeDraft.localId, (d) => ({ ...d, brand: e.target.value }))
          }
          placeholder={t('snap.brandPlaceholder')}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] outline-none focus:border-[var(--ink-primary)]"
        />
        <input
          type="number"
          min="0"
          step="0.01"
          value={activeDraft.price}
          onChange={(e) =>
            patchDraft(activeDraft.localId, (d) => ({ ...d, price: e.target.value }))
          }
          placeholder={t('snap.pricePlaceholder')}
          className="tabular-nums w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] outline-none focus:border-[var(--ink-primary)]"
        />
      </div>
    </div>
  );

  const actionRow = activeDraft && (
    <div className="flex items-center gap-2 pt-2">
      <button
        type="button"
        onClick={() => void handleDiscard()}
        aria-label={t('snap.discard')}
        className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-2xl border border-[var(--accent-danger)]/25 bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] transition hover:opacity-90"
      >
        <Trash2 className="h-4.5 w-4.5" />
      </button>
      <button
        type="button"
        disabled={
          confirming || activeDraft.stage === 'compressing' || activeDraft.stage === 'uploading'
        }
        onClick={() => void handleConfirm(false)}
        className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-3 text-[13px] font-semibold text-[var(--ink-primary)] disabled:opacity-50"
      >
        {confirming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        <span>{t('snap.confirmAndDone')}</span>
      </button>
      <button
        type="button"
        disabled={
          confirming || activeDraft.stage === 'compressing' || activeDraft.stage === 'uploading'
        }
        onClick={() => void handleConfirm(true)}
        className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent-primary)] py-3 text-[13px] font-semibold text-[var(--accent-ink)] disabled:opacity-50"
      >
        <Camera className="h-4 w-4" />
        <span>{t('snap.confirmAndNext')}</span>
      </button>
    </div>
  );

  // DESKTOP: Centered Studio Modal with Batch Drag-and-Drop Dropzone + Auto-Tag Preview Cards
  if (isDesktop) {
    return (
      <AnimatePresence>
        {snapOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSnapOpen(false)}
              className="fixed inset-0 bg-black/45 backdrop-blur-xs dark:bg-black/68"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t('snap.title')}
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className="relative z-10 flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[30px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
            >
              {hiddenInputs}

              {/* Modal Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 pb-4 pt-5">
                <div>
                  <h2 className="text-[20px] font-semibold text-[var(--ink-primary)]">
                    {t('snap.title')}
                  </h2>
                  <p className="text-[12px] text-[var(--ink-secondary)]">{t('snap.subtitle')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSnapOpen(false)}
                  aria-label={t('common.close')}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {!activeDraft ? (
                  <div className="space-y-5">
                    {/* Empty-State Drag-and-Drop Zone */}
                    <div
                      data-testid="snap-dropzone"
                      className={cn(
                        'flex flex-col items-center justify-center rounded-[28px] border-2 border-dashed px-8 py-14 text-center transition',
                        isDragging
                          ? 'border-[var(--accent-warm)] bg-[var(--accent-warm-soft)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-studio)]/70 hover:border-[var(--ink-secondary)]'
                      )}
                    >
                      <div
                        className={cn(
                          'mb-5 flex h-16 w-16 items-center justify-center rounded-full transition',
                          isDragging
                            ? 'scale-105 bg-[var(--accent-warm)] text-white'
                            : 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                        )}
                      >
                        <UploadCloud className="h-7 w-7" />
                      </div>
                      <h3 className="text-[18px] font-semibold text-[var(--ink-primary)]">
                        {isDragging ? t('snap.dropzoneActive') : t('snap.dropzoneTitle')}
                      </h3>
                      <p className="mt-1.5 max-w-md text-[13px] text-[var(--ink-secondary)]">
                        {t('snap.dropHint')}
                      </p>
                      <p className="mt-2 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-tertiary)]">
                        {t('snap.dropzoneFormats')}
                      </p>

                      <div className="mt-6 flex items-center gap-3">
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => galleryRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent-primary)] px-6 py-3 text-[14px] font-semibold text-[var(--accent-ink)] transition hover:opacity-95 active:scale-[0.98] disabled:opacity-50"
                        >
                          <ImagePlus className="h-4.5 w-4.5" />
                          <span>{t('snap.chooseFiles')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => cameraRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-[14px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-[0.98] disabled:opacity-50"
                        >
                          <Camera className="h-4.5 w-4.5" />
                          <span>{t('snap.cameraCta')}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-2 text-[12px] text-[var(--ink-tertiary)]">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-sage)]" />
                      <span>{t('snap.privacyNote')}</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Two-column review workspace */}
                    <div className="grid grid-cols-12 items-start gap-6">
                      {/* Start side: active preview + mini dropzone */}
                      <div className="col-span-5 space-y-3">
                        <div className="studio-image-matte relative aspect-[4/4.2] w-full overflow-hidden rounded-[26px] border border-[var(--border-subtle)]">
                          <img
                            src={activeDraft.processedUrl || activeDraft.previewUrl}
                            alt=""
                            className={cn(
                              'h-full w-full rounded-xl transition',
                              activeDraft.processedUrl ? 'object-contain' : 'object-cover'
                            )}
                          />
                          <div
                            className={cn(
                              'dock-surface absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-[12px] font-medium',
                              activeDraft.stage === 'failed'
                                ? 'text-[var(--accent-amber)]'
                                : activeDraft.stage === 'ready'
                                  ? 'text-[var(--accent-sage)]'
                                  : 'text-[var(--ink-primary)]'
                            )}
                          >
                            <span className="flex items-center gap-2 truncate">
                              {activeDraft.stage === 'ready' ? (
                                <Check className="h-3.5 w-3.5 shrink-0" />
                              ) : activeDraft.stage === 'failed' ? null : (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                              )}
                              <span className="truncate">{stageLabel}</span>
                            </span>
                          </div>
                        </div>

                        {/* Append more drop strip */}
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => galleryRef.current?.click()}
                          className={cn(
                            'flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed py-3 text-[12px] font-semibold transition disabled:opacity-50',
                            isDragging
                              ? 'border-[var(--accent-warm)] bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]'
                              : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--ink-primary)] hover:text-[var(--ink-primary)]'
                          )}
                        >
                          <UploadCloud className="h-4 w-4" />
                          <span>{isDragging ? t('snap.dropzoneActive') : t('snap.addMore')}</span>
                        </button>
                      </div>

                      {/* End side: AI auto-tag quick editor + actions */}
                      <div className="col-span-7 flex flex-col justify-between space-y-4">
                        {editorFields}
                        {actionRow}
                      </div>
                    </div>

                    {/* Batch Queue AI Auto-Tag Preview Cards */}
                    <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
                          {t('snap.queueTitle', { count: drafts.length })}
                        </p>
                        <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                          {t('snap.queueCount', { current: activeIndex + 1, total: drafts.length })}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5 xl:grid-cols-4">
                        {drafts.map((d, idx) => {
                          const isSelected = idx === activeIndex;
                          const stageColor =
                            d.stage === 'ready'
                              ? 'bg-[var(--accent-sage-soft)] text-[var(--accent-sage)]'
                              : d.stage === 'failed'
                                ? 'bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]'
                                : 'bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]';
                          return (
                            <button
                              key={d.localId}
                              type="button"
                              onClick={() => setActiveIndex(idx)}
                              className={cn(
                                'flex items-center gap-2.5 rounded-2xl border p-2 text-start transition',
                                isSelected
                                  ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                              )}
                            >
                              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-studio)]">
                                <img
                                  src={d.processedUrl || d.previewUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                                {(d.stage === 'compressing' ||
                                  d.stage === 'uploading' ||
                                  d.stage === 'processing') && (
                                  <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="truncate text-[12px] font-semibold text-[var(--ink-primary)]">
                                  {d.name || translateDynamic(lang, 'cat', d.category)}
                                </p>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full border border-black/15"
                                    style={{ backgroundColor: getColorHex(d.color) }}
                                  />
                                  <span
                                    className={cn(
                                      'truncate rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                                      stageColor
                                    )}
                                  >
                                    {getShortStageLabel(d.stage)}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    );
  }

  // MOBILE: Preserve M4 Vaul Drawer batch camera experience
  return (
    <Drawer.Root open={snapOpen} onOpenChange={setSnapOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-lg flex-col rounded-t-[30px] border-t outline-none"
        >
          <div className="mx-auto mt-3 h-1.5 w-11 shrink-0 rounded-full bg-[var(--border-strong)]" />

          <div className="flex items-center justify-between gap-2 px-5 pb-3 pt-3">
            <div>
              <Drawer.Title className="text-[19px] font-semibold text-[var(--ink-primary)]">
                {t('snap.title')}
              </Drawer.Title>
              <p className="text-[12px] text-[var(--ink-secondary)]">{t('snap.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => setSnapOpen(false)}
              aria-label={t('common.close')}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {hiddenInputs}

          <div className="safe-pb-dock overflow-y-auto px-5 pb-8">
            {!activeDraft ? (
              <div className="space-y-4 py-4">
                <div className="studio-frame flex flex-col items-center rounded-[28px] px-6 py-10 text-center">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)]">
                    <Camera className="h-7 w-7" />
                  </div>
                  <p className="max-w-xs text-[14px] leading-relaxed text-[var(--ink-secondary)]">
                    {t('snap.dropHint')}
                  </p>
                  <div className="mt-6 flex w-full flex-col gap-2.5">
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => cameraRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] py-3.5 text-[15px] font-semibold text-[var(--accent-ink)] transition active:scale-[0.98] disabled:opacity-50"
                    >
                      <Camera className="h-4.5 w-4.5" />
                      <span>{t('snap.cameraCta')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => galleryRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-3.5 text-[14px] font-semibold text-[var(--ink-primary)] transition active:scale-[0.98] disabled:opacity-50"
                    >
                      <ImagePlus className="h-4.5 w-4.5" />
                      <span>{t('snap.galleryCta')}</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 text-center text-[12px] text-[var(--ink-tertiary)]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-sage)]" />
                  <span>{t('snap.privacyNote')}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {drafts.length > 1 && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-1">
                      {drafts.map((d, idx) => (
                        <button
                          key={d.localId}
                          type="button"
                          onClick={() => setActiveIndex(idx)}
                          className={cn(
                            'relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 transition',
                            idx === activeIndex
                              ? 'border-[var(--ink-primary)]'
                              : 'border-transparent opacity-65'
                          )}
                        >
                          <img
                            src={d.processedUrl || d.previewUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                          {(d.stage === 'compressing' ||
                            d.stage === 'uploading' ||
                            d.stage === 'processing') && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                              <Loader2 className="h-4 w-4 animate-spin text-white" />
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                    <span className="tabular-nums shrink-0 text-[12px] font-medium text-[var(--ink-secondary)]">
                      {t('snap.queueCount', { current: activeIndex + 1, total: drafts.length })}
                    </span>
                  </div>
                )}

                {/* Preview & status */}
                <div className="studio-image-matte relative aspect-[4/3.6] w-full overflow-hidden rounded-[26px] border border-[var(--border-subtle)]">
                  <img
                    src={activeDraft.processedUrl || activeDraft.previewUrl}
                    alt=""
                    className={cn(
                      'h-full w-full rounded-xl transition',
                      activeDraft.processedUrl ? 'object-contain' : 'object-cover'
                    )}
                  />
                  <div
                    className={cn(
                      'dock-surface absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-[12px] font-medium',
                      activeDraft.stage === 'failed'
                        ? 'text-[var(--accent-amber)]'
                        : activeDraft.stage === 'ready'
                          ? 'text-[var(--accent-sage)]'
                          : 'text-[var(--ink-primary)]'
                    )}
                  >
                    <span className="flex items-center gap-2 truncate">
                      {activeDraft.stage === 'ready' ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : activeDraft.stage === 'failed' ? null : (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      )}
                      <span className="truncate">{stageLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => galleryRef.current?.click()}
                      className="shrink-0 text-[11px] font-semibold text-[var(--ink-secondary)] underline-offset-2 hover:underline"
                    >
                      +
                    </button>
                  </div>
                </div>

                {editorFields}
                {actionRow}
              </div>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
