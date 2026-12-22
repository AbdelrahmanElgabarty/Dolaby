import { cn } from '../lib/cn';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 28, className }: BrandMarkProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] shadow-xs',
        className
      )}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        width={Math.round(size * 0.68)}
        height={Math.round(size * 0.68)}
        fill="none"
      >
        <path
          d="M16 7.5c0-1.6 1.2-2.7 2.8-2.7 1.5 0 2.7 1.1 2.7 2.5 0 1.4-1 2.2-2.2 2.9L16 12v2.2"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16 14.2 6 22.1c-.9.7-.4 2.2.8 2.2h18.4c1.2 0 1.7-1.5.8-2.2l-10-7.9Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="27.2" r="1.2" fill="var(--accent-warm)" />
      </svg>
    </span>
  );
}
