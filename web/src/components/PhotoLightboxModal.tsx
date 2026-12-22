import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Download, Minus, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/cn';

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const TOGGLE_SCALE = 2.4;
const LONG_PRESS_MS = 520;

export async function downloadPhoto(url: string, filename: string): Promise<void> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    toast.success('Photo saved');
  } catch {
    // Fallback if cross-origin fetch is blocked by storage CORS headers.
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.message('Opened photo to save');
  }
}

export function buildDownloadFilename(name: string, variant: 'flatlay' | 'original', url: string): string {
  const safeBase =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'dolaby-item';
  const extMatch = url.split('?')[0].match(/\.(webp|png|jpe?g)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
  return `${safeBase}-${variant}.${ext}`;
}

interface PhotoLightboxModalProps {
  open: boolean;
  src: string | null;
  alt: string;
  filename: string;
  isFlatLay: boolean;
  onClose: () => void;
}

export function PhotoLightboxModal({
  open,
  src,
  alt,
  filename,
  isFlatLay,
  onClose,
}: PhotoLightboxModalProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const movedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (!open) return;
    resetZoom();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(MAX_SCALE, Math.round((s + 0.5) * 10) / 10));
      } else if (e.key === '-') {
        setScale((s) => {
          const next = Math.max(MIN_SCALE, Math.round((s - 0.5) * 10) / 10);
          if (next === 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [open, onClose, resetZoom]);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPress, []);

  if (!open || !src) return null;

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    movedRef.current = false;
    longPressFiredRef.current = false;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      void downloadPhoto(src, filename);
    }, LONG_PRESS_MS);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 8) {
      movedRef.current = true;
      clearLongPress();
    }
    if (scale > 1) {
      setOffset({ x: start.ox + dx, y: start.oy + dy });
    }
  };

  const handlePointerUp = () => {
    clearLongPress();
    const wasTap = !movedRef.current && !longPressFiredRef.current;
    dragStartRef.current = null;
    if (wasTap) {
      if (scale > 1) {
        resetZoom();
      } else {
        setScale(TOGGLE_SCALE);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    setScale((prev) => {
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round((prev + delta) * 100) / 100));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className={cn(
        'fixed inset-0 z-[100] flex flex-col',
        isFlatLay ? 'bg-white' : 'bg-[#12100E]'
      )}
    >
      {/* Top toolbar */}
      <div className="safe-pt-header absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <button
          type="button"
          onClick={() => void downloadPhoto(src, filename)}
          aria-label="Download photo"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#12100E]/80 px-3.5 text-[12px] font-semibold text-white shadow-md backdrop-blur-md transition hover:bg-[#12100E] active:scale-95"
        >
          <Download className="h-4 w-4" />
          <span>Download</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={scale <= MIN_SCALE}
            onClick={() =>
              setScale((s) => {
                const next = Math.max(MIN_SCALE, Math.round((s - 0.5) * 10) / 10);
                if (next === 1) setOffset({ x: 0, y: 0 });
                return next;
              })
            }
            aria-label="Zoom out"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#12100E]/80 text-white shadow-md backdrop-blur-md transition hover:bg-[#12100E] active:scale-95 disabled:opacity-40"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={scale >= MAX_SCALE}
            onClick={() => setScale((s) => Math.min(MAX_SCALE, Math.round((s + 0.5) * 10) / 10))}
            aria-label="Zoom in"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#12100E]/80 text-white shadow-md backdrop-blur-md transition hover:bg-[#12100E] active:scale-95 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close zoom view"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#12100E]/80 text-white shadow-md backdrop-blur-md transition hover:bg-[#12100E] active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Interactive zoom canvas */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          clearLongPress();
          dragStartRef.current = null;
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          'flex h-full w-full touch-none select-none items-center justify-center overflow-hidden p-4',
          scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        )}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition: dragStartRef.current ? 'none' : 'transform 180ms ease-out',
          }}
          className="max-h-full max-w-full object-contain"
        />
      </div>

      {/* Subtle hint pill */}
      <div className="pointer-events-none safe-pb-dock absolute inset-x-0 bottom-4 flex justify-center">
        <span className="rounded-full bg-[#12100E]/70 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
          {scale > 1 ? `${Math.round(scale * 100)}% · Tap to reset` : 'Tap to zoom · Hold to download'}
        </span>
      </div>
    </div>
  );
}
