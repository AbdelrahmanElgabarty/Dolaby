import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/cn';
import { getColorHex, getSlotOfCategory, isLightSwatch } from '../lib/constants';
import type { Item, OutfitSlot } from '../lib/types';

interface GarmentVisualProps {
  item: Pick<Item, 'name' | 'category' | 'color' | 'photoUrl' | 'thumbnailUrl' | 'originalPhotoUrl' | 'photoStatus'>;
  variant?: 'flatlay' | 'thumb' | 'original';
  className?: string;
  showProcessing?: boolean;
}

function SlotSilhouette({ slot, colorHex }: { slot: OutfitSlot; colorHex: string }) {
  const light = isLightSwatch(colorHex);
  const stroke = light ? 'rgba(28, 25, 23, 0.35)' : 'rgba(255, 255, 255, 0.18)';

  return (
    <svg
      viewBox="0 0 120 120"
      className="h-[62%] w-[62%] drop-shadow-[0_6px_12px_rgba(28,25,23,0.12)]"
      fill="none"
      aria-hidden="true"
    >
      {slot === 'top' && (
        <path
          d="M36 22 48 16c4 6 20 6 24 0l12 6 20 20-14 14-8-8v52H38V48l-8 8-14-14 20-20Z"
          fill={colorHex}
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      )}
      {slot === 'bottom' && (
        <path
          d="M34 18h52l6 84H68l-8-52-8 52H28l6-84Z"
          fill={colorHex}
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      )}
      {slot === 'full' && (
        <path
          d="M44 16h32l8 22-8 8 18 58H26l18-58-8-8 8-22Z"
          fill={colorHex}
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      )}
      {slot === 'outerwear' && (
        <g>
          <path
            d="M32 22 48 16l12 18 12-18 16 6 18 24-12 12-8-10v54H34V48l-8 10-12-12 18-24Z"
            fill={colorHex}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M60 34v68" stroke={stroke} strokeWidth="2.2" />
        </g>
      )}
      {slot === 'shoes' && (
        <path
          d="M22 72V44l18 10c12 8 28 12 46 14 10 1 16 7 16 14v8H18v-10c0-4 2-6 4-8Z"
          fill={colorHex}
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      )}
      {slot === 'accessory' && (
        <g>
          <circle
            cx="60"
            cy="64"
            r="26"
            fill={colorHex}
            stroke={stroke}
            strokeWidth="2.5"
          />
          <path d="M46 38v-16h28v16" stroke={stroke} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

export function GarmentVisual({
  item,
  variant = 'flatlay',
  className,
  showProcessing = true,
}: GarmentVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const src =
    variant === 'original'
      ? item.originalPhotoUrl || item.photoUrl || item.thumbnailUrl
      : variant === 'thumb'
        ? item.thumbnailUrl || item.photoUrl || item.originalPhotoUrl
        : item.photoUrl || item.thumbnailUrl || item.originalPhotoUrl;

  const hasPhoto = Boolean(src) && !imgFailed;
  const colorHex = getColorHex(item.color);
  const slot = getSlotOfCategory(item.category);

  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden rounded-2xl',
        hasPhoto ? 'studio-image-matte' : 'studio-frame',
        className
      )}
    >
      {hasPhoto ? (
        <img
          src={src!}
          alt={item.name}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={cn(
            'h-full w-full rounded-xl transition-opacity duration-200',
            variant === 'original' ? 'object-cover' : 'object-contain'
          )}
        />
      ) : (
        <div className="relative flex h-full w-full items-center justify-center bg-[var(--bg-studio)]">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage: `radial-gradient(circle at 50% 42%, ${colorHex} 0%, transparent 68%)`,
            }}
          />
          <SlotSilhouette slot={slot} colorHex={colorHex} />
        </div>
      )}

      {showProcessing && item.photoStatus === 'processing' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-canvas)]/60 backdrop-blur-[2px]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-primary)]" />
        </div>
      )}
    </div>
  );
}
