import {
  Camera,
  CloudOff,
  Globe,
  Grid2x2,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { motion } from 'motion/react';
import { BrandMark } from './BrandMark';
import { cn } from '../lib/cn';
import { LANG_SHORT_LABELS } from '../lib/i18n';
import type { AppTab } from '../lib/types';
import { useAuthStore } from '../store/useAuthStore';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';

export function DesktopRail() {
  const {
    activeTab,
    setActiveTab,
    setSnapOpen,
    setProfileOpen,
    lang,
    toggleLang,
    resolvedTheme,
    setTheme,
    isOnline,
    isSyncing,
    t,
  } = useUiStore();

  const user = useAuthStore((s) => s.user);
  const account = useAuthStore((s) => s.account);
  const itemsCount = useWardrobeStore((s) => s.items.length);
  const syncAll = useWardrobeStore((s) => s.syncAll);

  const navItems: Array<{ tab: AppTab; label: string; Icon: typeof Camera; count?: number }> = [
    { tab: 'studio', label: t('nav.studio'), Icon: Camera },
    { tab: 'closet', label: t('nav.closet'), Icon: Grid2x2, count: itemsCount },
    { tab: 'insights', label: t('nav.insights'), Icon: TrendingUp },
  ];

  const initial = (user?.name || user?.email || 'D').slice(0, 1).toUpperCase();

  return (
    <aside
      aria-label="Desktop navigation rail"
      className="fixed inset-y-0 start-0 z-40 hidden w-[236px] flex-col border-e border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-xl lg:flex xl:w-[252px]"
    >
      {/* Brand Lockup */}
      <div className="flex items-center gap-3 px-5 pb-4 pt-6">
        <BrandMark size={38} className="rounded-2xl" />
        <div className="min-w-0">
          <p className="truncate text-[18px] font-bold leading-tight tracking-tight text-[var(--ink-primary)]">
            {t('app.name')}
          </p>
          <p className="truncate text-[11px] font-medium text-[var(--ink-tertiary)]">
            {t('app.tagline')}
          </p>
        </div>
      </div>

      {/* Primary CTA */}
      <div className="px-4 pb-5">
        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => setSnapOpen(true)}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] px-4 py-3 text-[13px] font-semibold text-[var(--accent-ink)] shadow-[0_8px_20px_-8px_rgba(28,25,23,0.45)] transition hover:opacity-95 dark:shadow-[0_10px_24px_-8px_rgba(0,0,0,0.75)]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          <Camera className="h-4 w-4" strokeWidth={2} />
          <span>{t('nav.addSnap')}</span>
        </motion.button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 px-3">
        {navItems.map(({ tab, label, Icon, count }) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex w-full items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 text-start text-[14px] font-medium transition',
                active
                  ? 'text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-muted)]/60 hover:text-[var(--ink-primary)]'
              )}
            >
              {active && (
                <motion.span
                  layoutId="dolaby-rail-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  className="absolute inset-0 rounded-2xl bg-[var(--bg-muted)]"
                />
              )}
              <span className="relative z-10 flex items-center gap-3">
                <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.75} />
                <span>{label}</span>
              </span>
              {typeof count === 'number' && count > 0 && (
                <span className="tabular-nums relative z-10 rounded-full bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-tertiary)]">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Compact Footer Controls */}
      <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-3.5">
        {/* Sync / Offline Row */}
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-[11px]">
          {!isOnline ? (
            <span className="flex items-center gap-1.5 font-medium text-[var(--accent-amber)]">
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('common.offline')}</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 font-medium text-[var(--ink-secondary)]">
              <span
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  isSyncing ? 'animate-pulse bg-[var(--accent-warm)]' : 'bg-[var(--accent-sage)]'
                )}
              />
              <span>{isSyncing ? t('common.syncing') : t('common.synced')}</span>
            </span>
          )}
          {isOnline && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void syncAll({ silent: true })}
              aria-label={t('profile.syncNow')}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition hover:bg-[var(--bg-muted)] hover:text-[var(--ink-primary)] disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
            </button>
          )}
        </div>

        {/* Theme & Language Compact Switchers */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            aria-label={t('profile.appearance')}
            className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[12px] font-semibold text-[var(--ink-primary)] transition hover:bg-[var(--bg-muted)] active:scale-95"
          >
            {resolvedTheme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span>{t('profile.light')}</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span>{t('profile.dark')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleLang}
            aria-label={t('profile.language')}
            className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[12px] font-semibold text-[var(--ink-primary)] transition hover:bg-[var(--bg-muted)] active:scale-95"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{LANG_SHORT_LABELS[lang]}</span>
          </button>
        </div>

        {/* Profile Footer Button */}
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          aria-label={t('nav.profile')}
          className="flex w-full items-center gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-start transition hover:bg-[var(--bg-muted)] active:scale-[0.98]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-primary)] text-[13px] font-semibold text-[var(--accent-ink)]">
            {account?.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={user?.name || 'Profile'}
                className="h-full w-full object-cover"
              />
            ) : (
              initial
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
              {user?.name || t('nav.profile')}
            </p>
            <p className="truncate text-[11px] text-[var(--ink-tertiary)]" dir="ltr">
              {user?.email || ''}
            </p>
          </div>
        </button>
      </div>
    </aside>
  );
}
