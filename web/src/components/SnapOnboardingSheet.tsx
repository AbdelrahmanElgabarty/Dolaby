import { useRef, useState, type ChangeEvent } from 'react';
import { Drawer } from 'vaul';
import { Camera, Check, ImagePlus, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import {
  getColorHex,
  ITEM_SEASONS,
  QUICK_CATEGORIES,
  QUICK_COLORS,
  QUICK_FABRICS,
} from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import { buildUploadFileName, compressAndStripImage } from '../lib/imageCompress';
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
  const { snapOpen, setSnapOpen, lang, isOnline, t } = useUiStore();
  const { createItem, uploadItemPhoto, pollItemPhoto, updateItem, deleteItem } = useWardrobeStore();

  const [drafts, setDrafts] = useState<SnapDraft[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [confirming, setConfirming] = useState(false);

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const stopRefs = useRef<Map<string, boolean>>(new Map());

  const activeDraft = drafts[activeIndex] ?? null;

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

      patchDraft(localId, (d) => ({
        ...d,
        previewUrl: compressed.previewUrl,
        stage: 'uploading',
      }));
      URL.revokeObjectURL(initialPreview);

      // Placeholder tags allow Gemini auto-tagger on backend worker to populate real fields.
      const created = await createItem({
        name: lang === 'ar' ? 'قطعة جديدة' : 'New Garment',
        category: 'unknown',
        color: 'unknown',
        season: 'unknown',
        fabric: 'unknown',
      });

      patchDraft(localId, (d) => ({ ...d, itemId: created.id }));

      const filename = buildUploadFileName(file.name, compressed.extension);
      const uploaded = await uploadItemPhoto(created.id, compressed.blob, filename);

      patchDraft(localId, (d) => ({
        ...d,
        stage: uploaded.photoStatus === 'processing' ? 'processing' : uploaded.photoStatus === 'ready' ? 'ready' : 'failed',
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

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    if (!isOnline) {
      toast.error(t('snap.offlineError'));
      return;
    }

    const startIndex = drafts.length;
    setActiveIndex(startIndex);
    // Process sequentially to stay gentle on mobile & laptop CPUs
    void (async () => {
      for (const file of files) {
        await processFile(file);
      }
    })();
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
      const finalName =
        activeDraft.name.trim() || `${colorLabel} ${catLabel}`;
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
          setTimeout(() => cameraRef.current?.click(), 120);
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

          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={handleFilesSelected}
          />
          <input
            ref={galleryRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFilesSelected}
          />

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

                {/* Quick tag inputs & chips */}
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
                    <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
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
                    <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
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
                      <select
                        value={activeDraft.season}
                        onChange={(e) =>
                          patchDraft(activeDraft.localId, (d) => ({ ...d, season: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] outline-none"
                      >
                        {ITEM_SEASONS.map((s) => (
                          <option key={s} value={s}>
                            {translateDynamic(lang, 'season', s)}
                          </option>
                        ))}
                      </select>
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
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] outline-none"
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
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] outline-none"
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
                      className="tabular-nums w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] outline-none"
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDiscard()}
                    aria-label={t('snap.discard')}
                    className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-2xl border border-[var(--accent-danger)]/25 bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]"
                  >
                    <Trash2 className="h-4.5 w-4.5" />
                  </button>
                  <button
                    type="button"
                    disabled={confirming || activeDraft.stage === 'compressing' || activeDraft.stage === 'uploading'}
                    onClick={() => void handleConfirm(false)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-3 text-[13px] font-semibold text-[var(--ink-primary)] disabled:opacity-50"
                  >
                    {confirming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    <span>{t('snap.confirmAndDone')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={confirming || activeDraft.stage === 'compressing' || activeDraft.stage === 'uploading'}
                    onClick={() => void handleConfirm(true)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent-primary)] py-3 text-[13px] font-semibold text-[var(--accent-ink)] disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                    <span>{t('snap.confirmAndNext')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
