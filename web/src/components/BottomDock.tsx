import { Camera, Grid2x2, Plus, TrendingUp, User } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/cn';
import type { AppTab } from '../lib/types';
import { useUiStore } from '../store/useUiStore';

export function BottomDock() {
  const { activeTab, setActiveTab, setSnapOpen, setProfileOpen, t } = useUiStore();

  const NavItem = ({
    tab,
    label,
    Icon,
  }: {
    tab: AppTab;
    label: string;
    Icon: typeof Camera;
  }) => {
    const active = activeTab === tab;
    return (
      <button
        type="button"
        onClick={() => setActiveTab(tab)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition',
          active
            ? 'text-[var(--ink-primary)]'
            : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]'
        )}
      >
        {active && (
          <motion.span
            layoutId="dolaby-dock-pill"
            initial={false}
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            className="absolute inset-x-1 inset-y-1 rounded-2xl bg-[var(--bg-muted)]"
          />
        )}
        <Icon className="relative z-10 h-[19px] w-[19px]" strokeWidth={active ? 2.25 : 1.75} />
        <span className="relative z-10 leading-none">{label}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="safe-pb-dock pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 md:hidden"
    >
      <div className="dock-surface pointer-events-auto mx-auto flex max-w-md items-center justify-between gap-1 rounded-[26px] px-2 py-1.5">
        <NavItem tab="studio" label={t('nav.studio')} Icon={Camera} />
        <NavItem tab="closet" label={t('nav.closet')} Icon={Grid2x2} />

        <div className="flex shrink-0 flex-col items-center px-1.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => setSnapOpen(true)}
            aria-label={t('nav.snap')}
            className="relative -mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] shadow-[0_10px_24px_-6px_rgba(28,25,23,0.45)] ring-4 ring-[var(--bg-canvas)] transition dark:shadow-[0_10px_28px_-4px_rgba(0,0,0,0.75)]"
          >
            <Plus className="h-6 w-6" strokeWidth={2.4} />
          </motion.button>
          <span className="mt-0.5 text-[10px] font-semibold leading-none text-[var(--ink-secondary)]">
            {t('nav.snap')}
          </span>
        </div>

        <NavItem tab="insights" label={t('nav.insights')} Icon={TrendingUp} />

        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="relative flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium text-[var(--ink-tertiary)] transition hover:text-[var(--ink-secondary)] active:scale-95"
        >
          <User className="h-[19px] w-[19px]" strokeWidth={1.75} />
          <span className="leading-none">{t('nav.profile')}</span>
        </button>
      </div>
    </nav>
  );
}
