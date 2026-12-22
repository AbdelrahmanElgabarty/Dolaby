import type { ThemeMode } from './types';

export const THEME_STORAGE_KEY = 'dolaby.theme';

export function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Storage restricted
  }
  return 'system';
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function setThemeDomAttributes(resolved: 'light' | 'dark'): void {
  const root = document.documentElement;
  const bg = resolved === 'dark' ? '#12100E' : '#FAF8F5';
  root.classList.toggle('dark', resolved === 'dark');
  root.setAttribute('data-theme', resolved);
  root.style.backgroundColor = bg;
  root.style.colorScheme = resolved;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((meta) => meta.setAttribute('content', bg));
}

export function applyThemeToDom(mode: ThemeMode): 'light' | 'dark' {
  const resolved = resolveTheme(mode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const prev = root.getAttribute('data-theme');
    const isChanging = prev !== null && prev !== resolved;

    if (isChanging) {
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const docWithVT = document as Document & {
        startViewTransition?: (cb: () => void) => { finished: Promise<void> };
      };

      if (!reducedMotion && typeof docWithVT.startViewTransition === 'function') {
        root.classList.add('theme-switching');
        const vt = docWithVT.startViewTransition(() => {
          setThemeDomAttributes(resolved);
        });
        void vt.finished.finally(() => {
          root.classList.remove('theme-switching');
        });
      } else {
        // Fallback: freeze per-element transitions for 1 frame so everything switches in unison.
        root.classList.add('theme-switching');
        setThemeDomAttributes(resolved);
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            root.classList.remove('theme-switching');
          });
        });
      }
    } else {
      setThemeDomAttributes(resolved);
    }
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Storage restricted
  }
  return resolved;
}
