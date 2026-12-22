import { CloudOff, Moon, RefreshCw, Sun } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { LANG_SHORT_LABELS } from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';
import { useAuthStore } from '../store/useAuthStore';
import { useWardrobeStore } from '../store/useWardrobeStore';

export function AppHeader() {
  const {
    activeTab,
    lang,
    toggleLang,
    resolvedTheme,
    setTheme,
    isOnline,
    isSyncing,
    setProfileOpen,
    t,
  } = useUiStore();
  const user = useAuthStore((s) => s.user);
  const account = useAuthStore((s) => s.account);
  const syncAll = useWardrobeStore((s) => s.syncAll);

  const pageTitle =
    activeTab === 'studio'
      ? t('app.name')
      : activeTab === 'closet'
        ? t('nav.closet')
        : t('nav.insights');

  const initial = (user?.name || user?.email || 'D').slice(0, 1).toUpperCase();

  return (
    <header className="safe-pt-header sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/88 px-4 pb-2.5 backdrop-blur-xl md:hidden">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size={30} />
          <div className="min-w-0">
            <h1 className="truncate text-[17px] font-semibold leading-tight tracking-tight text-[var(--ink-primary)]">
              {pageTitle}
            </h1>
            {!isOnline ? (
              <p className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent-amber)]">
                <CloudOff className="h-3 w-3 shrink-0" />
                <span className="truncate">{t('common.offline')}</span>
              </p>
            ) : isSyncing ? (
              <p className="flex items-center gap-1 text-[11px] font-medium text-[var(--ink-tertiary)]">
                <RefreshCw className="h-2.5 w-2.5 animate-spin shrink-0" />
                <span>{t('common.syncing')}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            aria-label={t('profile.language')}
            className="flex h-10 min-w-[40px] items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-[12px] font-semibold text-[var(--ink-primary)] transition active:scale-95"
          >
            {LANG_SHORT_LABELS[lang]}
          </button>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            aria-label={t('profile.appearance')}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition active:scale-95"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-[18px] w-[18px]" />
            ) : (
              <Moon className="h-[18px] w-[18px]" />
            )}
          </button>

          {isOnline && (
            <button
              type="button"
              onClick={() => void syncAll({ silent: true })}
              aria-label={t('profile.syncNow')}
              className="hidden h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] transition active:scale-95 sm:flex"
            >
              <RefreshCw className={isSyncing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            aria-label={t('nav.profile')}
            className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-primary)] text-[13px] font-semibold text-[var(--accent-ink)] transition active:scale-95"
          >
            {account?.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={user?.name || 'Profile'}
                className="h-full w-full object-cover"
              />
            ) : (
              initial
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
